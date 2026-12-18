import type { AuthChangeEvent, Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  DB_TEAM_CODES,
  SESSION_IDENTITY_UNAVAILABLE_MESSAGE,
  SESSION_STORAGE_UNAVAILABLE_MESSAGE,
  USER_ROLES
} from '../constants';
import type {
  Database,
  DbTeamCode,
  ProfileRow,
  RegistrationMetadata,
  SelfRegistrationRole,
  UserRole
} from '../types';
import {
  allowAuthStorageWrites,
  authStorageController,
  type ControlledAuthStorageController,
  type StoredAuthSnapshot,
  getSupabaseClient,
  isSupabaseConfigured,
  supabase
} from './supabase';
import {
  clearPersistedActivity,
  extractSessionIdFromAccessToken,
  extractSessionIdentity,
  isSameSessionIdentity,
  recordFreshLoginActivity,
  type SessionIdentity
} from './inactivityService';
import { validateNewPassword } from './passwordPolicy';
import {
  SafeAuthError,
  mapAuthCallbackErrorMessage,
  toSafeAuthError
} from './authErrorMapper';

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  requestedRole: SelfRegistrationRole;
  requestedTeam: DbTeamCode | null;
}

export interface AuthorizationSnapshot {
  profile: ProfileRow | null;
  authorizedRole: UserRole | null;
  authorizedTeam: DbTeamCode | null;
}

export interface AuthCallbackError {
  error: string | null;
  errorCode: string | null;
  errorDescription: string | null;
  typeHint: 'signup' | 'recovery' | null;
  message: string;
}

export interface SignOutResult {
  remoteRevoked: boolean;
  localCleared: boolean;
  advisory: string | null;
  skippedDueToSessionChange?: boolean;
}

export interface ExecuteSignOutOptions {
  globalTimeoutMs?: number;
  localTimeoutMs?: number;
  expectedIdentity?: SessionIdentity | null;
}

export const DEFAULT_SIGNOUT_GLOBAL_TIMEOUT_MS = 5000;
export const DEFAULT_SIGNOUT_LOCAL_TIMEOUT_MS = 1500;

export const REMOTE_SIGNOUT_UNCONFIRMED_ADVISORY =
  'You have been signed out of this device and your local session has been cleared. However, remote server session revocation could not be confirmed due to a network issue or timeout. Any previously issued tokens or sessions on other devices may remain active until they expire.';

const extractIdentityFromStoredSnapshot = (
  snapshot: StoredAuthSnapshot | null
): SessionIdentity | null => {
  if (!snapshot?.userId || !snapshot.accessToken) {
    return null;
  }
  const sessionId = extractSessionIdFromAccessToken(snapshot.accessToken);
  if (!sessionId) {
    return null;
  }
  return {
    userId: snapshot.userId,
    sessionId
  };
};

const raceWithTimeout = async <T>(
  operation: Promise<T>,
  timeoutMs: number
): Promise<{ timedOut: boolean; value?: T }> => {
  if (timeoutMs <= 0) {
    return { timedOut: true };
  }

  let timerId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<{ timedOut: true }>((resolve) => {
    timerId = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
  });

  try {
    const outcome = await Promise.race([
      operation.then((value) => ({ timedOut: false as const, value })),
      timeoutPromise
    ]);
    return outcome;
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
};

export const executeSecureSignOut = async (
  client: SupabaseClient<Database> | null,
  storageController: ControlledAuthStorageController = authStorageController,
  options?: ExecuteSignOutOptions
): Promise<SignOutResult> => {
  const storedIdentity = extractIdentityFromStoredSnapshot(
    storageController.readStoredAuthSnapshot()
  );
  const expectedIdentity = options?.expectedIdentity;

  // Never allow a delayed sign-out callback from session S1 to revoke or wipe a newer session S2
  if (
    expectedIdentity &&
    storedIdentity &&
    !isSameSessionIdentity(expectedIdentity, storedIdentity)
  ) {
    return {
      remoteRevoked: false,
      localCleared: false,
      advisory: null,
      skippedDueToSessionChange: true
    };
  }

  const terminatingIdentity = expectedIdentity ?? storedIdentity;
  const signOutEpoch = storageController.beginSignOutWriteBlock();

  if (!client) {
    storageController.clearManagedAuthStorage(signOutEpoch);
    if (terminatingIdentity && storageController.getEpoch() === signOutEpoch) {
      clearPersistedActivity(terminatingIdentity);
    }
    return {
      remoteRevoked: true,
      localCleared: !storageController.hasStoredAuthSession(),
      advisory: null
    };
  }

  const globalTimeoutMs = options?.globalTimeoutMs ?? DEFAULT_SIGNOUT_GLOBAL_TIMEOUT_MS;
  const localTimeoutMs = options?.localTimeoutMs ?? DEFAULT_SIGNOUT_LOCAL_TIMEOUT_MS;

  let remoteRevoked = false;
  const logoutAbortController = storageController.createLogoutAbortController();

  try {
    const globalOutcome = await raceWithTimeout(
      client.auth.signOut({ scope: 'global' }),
      globalTimeoutMs
    );
    if (globalOutcome.timedOut) {
      logoutAbortController.abort();
    } else if (!globalOutcome.value?.error) {
      remoteRevoked = true;
    }
  } catch {
    logoutAbortController.abort();
    remoteRevoked = false;
  } finally {
    storageController.clearLogoutAbortController(logoutAbortController);
  }

  if (!remoteRevoked) {
    // Clear local CTUFLOW auth keys immediately so subsequent reads cannot resurrect the session
    storageController.clearManagedAuthStorage(signOutEpoch);

    // Best-effort SDK local teardown (emits SIGNED_OUT & clears in-memory state when lock is free)
    const localAbortController = storageController.createLogoutAbortController();
    try {
      const localOutcome = await raceWithTimeout(
        client.auth.signOut({ scope: 'local' }),
        localTimeoutMs
      );
      if (localOutcome.timedOut) {
        localAbortController.abort();
      }
    } catch {
      localAbortController.abort();
    } finally {
      storageController.clearLogoutAbortController(localAbortController);
    }
  }

  // Scoped cleanup of CTUFLOW auth storage keys (guarded by epoch so newer login isn't wiped)
  storageController.clearManagedAuthStorage(signOutEpoch);

  const supersededByNewAuth = storageController.getEpoch() !== signOutEpoch;
  if (!supersededByNewAuth && terminatingIdentity) {
    clearPersistedActivity(terminatingIdentity);
  }

  return {
    remoteRevoked,
    localCleared: supersededByNewAuth ? true : !storageController.hasStoredAuthSession(),
    advisory: remoteRevoked ? null : REMOTE_SIGNOUT_UNCONFIRMED_ADVISORY
  };
};

let activeSignOutPromise: Promise<SignOutResult> | null = null;
let freshAuthInitCount = 0;
let freshAuthInitPromise: Promise<void> | null = null;
let resolveFreshAuthInit: (() => void) | null = null;

const beginFreshAuthInitialization = (): (() => void) => {
  freshAuthInitCount += 1;
  if (!freshAuthInitPromise) {
    freshAuthInitPromise = new Promise<void>((resolve) => {
      resolveFreshAuthInit = resolve;
    });
  }
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    freshAuthInitCount = Math.max(0, freshAuthInitCount - 1);
    if (freshAuthInitCount === 0 && resolveFreshAuthInit) {
      const done = resolveFreshAuthInit;
      freshAuthInitPromise = null;
      resolveFreshAuthInit = null;
      done();
    }
  };
};

export const waitForFreshAuthInitialization = (): Promise<void> =>
  freshAuthInitPromise ?? Promise.resolve();

export const isFreshAuthInitializationActive = (): boolean => freshAuthInitCount > 0;

const VALID_SELF_REGISTRATION_ROLES: readonly SelfRegistrationRole[] = [
  'resident',
  'specialist',
  'consultant'
];

const HANDLED_AUTH_SEARCH_KEYS = [
  'error',
  'error_code',
  'error_description',
  'type',
  'token_hash'
] as const;

const HANDLED_AUTH_HASH_KEYS = [
  'access_token',
  'refresh_token',
  'expires_in',
  'expires_at',
  'token_type',
  'provider_token',
  'provider_refresh_token',
  'type',
  'error',
  'error_code',
  'error_description'
] as const;

const getRedirectUrl = (): string | undefined => {
  if (typeof window === 'undefined') return undefined;
  return window.location.origin;
};

const extractAuthUrlParams = (href?: string): {
  searchParams: URLSearchParams;
  hashParams: URLSearchParams;
} | null => {
  const targetHref =
    href ?? (typeof window !== 'undefined' ? window.location.href : undefined);
  if (!targetHref) return null;

  try {
    const parsed = new URL(targetHref, 'https://example.invalid');
    const rawHash = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
    const hashParams = rawHash.includes('=')
      ? new URLSearchParams(rawHash)
      : new URLSearchParams();
    return {
      searchParams: parsed.searchParams,
      hashParams
    };
  } catch {
    return null;
  }
};

export const detectRecoveryInUrl = (href?: string): boolean => {
  const extracted = extractAuthUrlParams(href);
  if (!extracted) return false;

  const { searchParams, hashParams } = extracted;
  const hasError = Boolean(
    hashParams.get('error') ||
      hashParams.get('error_code') ||
      searchParams.get('error') ||
      searchParams.get('error_code')
  );
  if (hasError) return false;

  return hashParams.get('type') === 'recovery' || searchParams.get('type') === 'recovery';
};

/**
 * Returns true only when the URL contains an actual Supabase email-verification callback
 * credential alongside `type=signup` (never matches a bare `?type=signup` query string).
 */
export const detectFreshEmailVerificationInUrl = (href?: string): boolean => {
  const extracted = extractAuthUrlParams(href);
  if (!extracted) return false;

  const { searchParams, hashParams } = extracted;
  const hasError = Boolean(
    hashParams.get('error') ||
      hashParams.get('error_code') ||
      searchParams.get('error') ||
      searchParams.get('error_code')
  );
  if (hasError) return false;

  const isHashSignupCallback =
    hashParams.get('type') === 'signup' && Boolean(hashParams.get('access_token'));
  const isSearchSignupCallback =
    searchParams.get('type') === 'signup' &&
    Boolean(searchParams.get('token_hash') || searchParams.get('code'));

  return isHashSignupCallback || isSearchSignupCallback;
};

export const parseAuthCallbackError = (href?: string): AuthCallbackError | null => {
  const extracted = extractAuthUrlParams(href);
  if (!extracted) return null;

  const { searchParams, hashParams } = extracted;
  const error = hashParams.get('error') ?? searchParams.get('error');
  const errorCode = hashParams.get('error_code') ?? searchParams.get('error_code');
  const errorDescription =
    hashParams.get('error_description') ?? searchParams.get('error_description');

  if (!error && !errorCode && !errorDescription) {
    return null;
  }

  const rawType = (hashParams.get('type') ?? searchParams.get('type') ?? '').toLowerCase();
  const normalizedDesc = (errorDescription ?? '').replace(/\s+/g, ' ').trim();
  const descLower = normalizedDesc.toLowerCase();

  let typeHint: 'signup' | 'recovery' | null = null;
  if (rawType === 'recovery' || descLower.includes('recovery') || descLower.includes('reset')) {
    typeHint = 'recovery';
  } else if (
    rawType === 'signup' ||
    descLower.includes('signup') ||
    descLower.includes('confirmation') ||
    descLower.includes('verify')
  ) {
    typeHint = 'signup';
  }

  const message = mapAuthCallbackErrorMessage({
    error,
    errorCode:
      errorCode ??
      (descLower.includes('expired') || descLower.includes('invalid')
        ? 'otp_expired'
        : null),
    typeHint
  });

  // Never expose arbitrary URL-supplied error_description text in UI state or error banners
  return {
    error,
    errorCode,
    errorDescription: null,
    typeHint,
    message
  };
};

export const buildCleanedAuthUrl = (href: string): string | null => {
  try {
    const url = new URL(href);
    let changed = false;

    for (const key of HANDLED_AUTH_SEARCH_KEYS) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }

    const rawHash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
    if (rawHash && rawHash.includes('=')) {
      const hashParams = new URLSearchParams(rawHash);
      let hashChanged = false;
      for (const key of HANDLED_AUTH_HASH_KEYS) {
        if (hashParams.has(key)) {
          hashParams.delete(key);
          hashChanged = true;
        }
      }
      if (hashChanged) {
        const remainingHash = hashParams.toString();
        url.hash = remainingHash ? `#${remainingHash}` : '';
        changed = true;
      }
    }

    if (!changed) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
};

export const cleanHandledAuthUrlParams = (): void => {
  if (typeof window === 'undefined') return;
  const cleanedPath = buildCleanedAuthUrl(window.location.href);
  if (cleanedPath !== null) {
    window.history.replaceState(window.history.state, '', cleanedPath);
  }
};

export const isValidUserRole = (value: unknown): value is UserRole =>
  typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);

export const isValidDbTeamCode = (value: unknown): value is DbTeamCode =>
  typeof value === 'string' && (DB_TEAM_CODES as readonly string[]).includes(value);

export const isEmailVerified = (user: User | null | undefined): boolean =>
  Boolean(user?.email_confirmed_at);

export const formatRoleLabel = (role: UserRole | string | null | undefined): string => {
  switch (role) {
    case 'mega_admin':
      return 'Mega Admin';
    case 'admin':
      return 'Admin';
    case 'consultant':
      return 'Consultant';
    case 'specialist':
      return 'Specialist';
    case 'resident':
      return 'Resident';
    default:
      return 'Unassigned';
  }
};

export const authService = {
  async getSession(): Promise<Session | null> {
    if (!isSupabaseConfigured || !supabase) {
      return null;
    }

    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        throw toSafeAuthError(error, 'session');
      }
      return data.session;
    } catch (err) {
      throw toSafeAuthError(err, 'session');
    }
  },

  onAuthStateChange(
    callback: (event: AuthChangeEvent, session: Session | null) => void
  ): { unsubscribe: () => void } {
    if (!isSupabaseConfigured || !supabase) {
      return { unsubscribe: () => {} };
    }

    const { data } = supabase.auth.onAuthStateChange(callback);
    return {
      unsubscribe: () => data.subscription.unsubscribe()
    };
  },

  async signIn(email: string, password: string): Promise<{ session: Session | null; user: User | null }> {
    const client = getSupabaseClient();
    const finishFreshAuth = beginFreshAuthInitialization();
    try {
      if (activeSignOutPromise) {
        await activeSignOutPromise;
      }
      allowAuthStorageWrites();
      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password
      });

      if (error) {
        throw toSafeAuthError(error, 'sign_in');
      }

      if (data.session) {
        const identity = extractSessionIdentity(data.session);
        if (!identity) {
          await executeSecureSignOut(client, authStorageController, {
            expectedIdentity: null
          });
          throw new SafeAuthError(SESSION_IDENTITY_UNAVAILABLE_MESSAGE);
        }

        const activityResult = recordFreshLoginActivity(identity);
        if (!activityResult.ok) {
          await executeSecureSignOut(client, authStorageController, {
            expectedIdentity: identity
          });
          throw new SafeAuthError(SESSION_STORAGE_UNAVAILABLE_MESSAGE);
        }
      }

      return {
        session: data.session,
        user: data.user
      };
    } catch (err) {
      throw toSafeAuthError(err, 'sign_in');
    } finally {
      finishFreshAuth();
    }
  },

  async signUp(input: SignUpInput): Promise<{
    user: User | null;
    session: Session | null;
    needsEmailVerification: boolean;
  }> {
    const client = getSupabaseClient();
    const finishFreshAuth = beginFreshAuthInitialization();
    try {
      if (activeSignOutPromise) {
        await activeSignOutPromise;
      }
      allowAuthStorageWrites();
      const trimmedName = input.fullName.trim();
      const trimmedEmail = input.email.trim();

      if (!trimmedName) {
        throw new SafeAuthError('Full name is required.');
      }

      if (!VALID_SELF_REGISTRATION_ROLES.includes(input.requestedRole)) {
        throw new SafeAuthError('Selected role is not permitted for self-registration.');
      }

      const passwordCheck = validateNewPassword(input.password);
      if (!passwordCheck.valid) {
        throw new SafeAuthError(
          passwordCheck.error ?? 'Password does not meet security requirements.'
        );
      }

      let metadata: RegistrationMetadata;
      if (input.requestedRole === 'consultant') {
        if (!input.requestedTeam || !isValidDbTeamCode(input.requestedTeam)) {
          throw new SafeAuthError('Please select your CTU team.');
        }
        metadata = {
          full_name: trimmedName,
          requested_role: 'consultant',
          requested_team: input.requestedTeam
        };
      } else {
        metadata = {
          full_name: trimmedName,
          requested_role: input.requestedRole,
          requested_team: null
        };
      }

      const { data, error } = await client.auth.signUp({
        email: trimmedEmail,
        password: input.password,
        options: {
          data: metadata,
          emailRedirectTo: getRedirectUrl()
        }
      });

      if (error) {
        throw toSafeAuthError(error, 'sign_up');
      }

      const needsEmailVerification = !data.session || !isEmailVerified(data.user);
      if (!needsEmailVerification && data.session) {
        const identity = extractSessionIdentity(data.session);
        if (!identity) {
          await executeSecureSignOut(client, authStorageController, {
            expectedIdentity: null
          });
          throw new SafeAuthError(SESSION_IDENTITY_UNAVAILABLE_MESSAGE);
        }
        const activityResult = recordFreshLoginActivity(identity);
        if (!activityResult.ok) {
          await executeSecureSignOut(client, authStorageController, {
            expectedIdentity: identity
          });
          throw new SafeAuthError(SESSION_STORAGE_UNAVAILABLE_MESSAGE);
        }
      }

      return {
        user: data.user,
        session: data.session,
        needsEmailVerification
      };
    } catch (err) {
      throw toSafeAuthError(err, 'sign_up');
    } finally {
      finishFreshAuth();
    }
  },

  async resendVerificationEmail(email: string): Promise<void> {
    const client = getSupabaseClient();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      throw new SafeAuthError('Email address is required to resend verification.');
    }

    try {
      const { error } = await client.auth.resend({
        type: 'signup',
        email: trimmedEmail,
        options: {
          emailRedirectTo: getRedirectUrl()
        }
      });

      if (error) {
        throw toSafeAuthError(error, 'resend_verification');
      }
    } catch (err) {
      throw toSafeAuthError(err, 'resend_verification');
    }
  },

  async requestPasswordReset(email: string): Promise<void> {
    const client = getSupabaseClient();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      throw new SafeAuthError('Please enter your email address.');
    }

    try {
      const { error } = await client.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: getRedirectUrl()
      });

      if (error) {
        throw toSafeAuthError(error, 'password_reset');
      }
    } catch (err) {
      throw toSafeAuthError(err, 'password_reset');
    }
  },

  async updatePassword(newPassword: string): Promise<void> {
    const passwordCheck = validateNewPassword(newPassword);
    if (!passwordCheck.valid) {
      throw new SafeAuthError(
        passwordCheck.error ?? 'Password does not meet security requirements.'
      );
    }

    const client = getSupabaseClient();
    const finishFreshAuth = beginFreshAuthInitialization();
    try {
      const { error } = await client.auth.updateUser({
        password: newPassword
      });

      if (error) {
        throw toSafeAuthError(error, 'update_password');
      }

      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) {
        throw toSafeAuthError(sessionError, 'session');
      }

      if (sessionData.session) {
        const identity = extractSessionIdentity(sessionData.session);
        if (!identity) {
          await executeSecureSignOut(client, authStorageController, {
            expectedIdentity: null
          });
          throw new SafeAuthError(SESSION_IDENTITY_UNAVAILABLE_MESSAGE);
        }

        const activityResult = recordFreshLoginActivity(identity);
        if (!activityResult.ok) {
          await executeSecureSignOut(client, authStorageController, {
            expectedIdentity: identity
          });
          throw new SafeAuthError(SESSION_STORAGE_UNAVAILABLE_MESSAGE);
        }
      }
    } catch (err) {
      throw toSafeAuthError(err, 'update_password');
    } finally {
      finishFreshAuth();
    }
  },

  signOut(options?: ExecuteSignOutOptions): Promise<SignOutResult> {
    if (activeSignOutPromise) {
      return activeSignOutPromise;
    }

    if (options?.expectedIdentity) {
      const storedIdentity = extractIdentityFromStoredSnapshot(
        authStorageController.readStoredAuthSnapshot()
      );
      if (storedIdentity && !isSameSessionIdentity(options.expectedIdentity, storedIdentity)) {
        return Promise.resolve({
          remoteRevoked: false,
          localCleared: false,
          advisory: null,
          skippedDueToSessionChange: true
        });
      }
    }

    const pending = (!isSupabaseConfigured || !supabase
      ? executeSecureSignOut(null, authStorageController, options)
      : executeSecureSignOut(supabase, authStorageController, options)
    ).finally(() => {
      if (activeSignOutPromise === pending) {
        activeSignOutPromise = null;
      }
    });

    activeSignOutPromise = pending;
    return pending;
  },

  async getProfile(userId: string): Promise<ProfileRow | null> {
    const client = getSupabaseClient();
    try {
      const { data, error } = await client
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        throw toSafeAuthError(error, 'authorization');
      }

      return data;
    } catch (err) {
      throw toSafeAuthError(err, 'authorization');
    }
  },

  async getCurrentUserRole(): Promise<UserRole | null> {
    const client = getSupabaseClient();
    try {
      const { data, error } = await client.rpc('current_user_role');

      if (error) {
        throw toSafeAuthError(error, 'authorization');
      }

      return isValidUserRole(data) ? data : null;
    } catch (err) {
      throw toSafeAuthError(err, 'authorization');
    }
  },

  async getCurrentConsultantTeam(): Promise<DbTeamCode | null> {
    const client = getSupabaseClient();
    try {
      const { data, error } = await client.rpc('current_consultant_team');

      if (error) {
        throw toSafeAuthError(error, 'authorization');
      }

      return isValidDbTeamCode(data) ? data : null;
    } catch (err) {
      throw toSafeAuthError(err, 'authorization');
    }
  },

  async fetchAuthorizationSnapshot(userId: string): Promise<AuthorizationSnapshot> {
    const [profile, authorizedRole, authorizedTeam] = await Promise.all([
      authService.getProfile(userId),
      authService.getCurrentUserRole(),
      authService.getCurrentConsultantTeam()
    ]);

    return {
      profile,
      authorizedRole,
      authorizedTeam
    };
  }
};
