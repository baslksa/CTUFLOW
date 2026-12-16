import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { DB_TEAM_CODES, USER_ROLES } from '../constants';
import type {
  DbTeamCode,
  ProfileRow,
  RegistrationMetadata,
  SelfRegistrationRole,
  UserRole
} from '../types';
import { getSupabaseClient, isSupabaseConfigured, supabase } from './supabase';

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

  let message: string;
  if (
    errorCode === 'otp_expired' ||
    descLower.includes('expired') ||
    descLower.includes('invalid')
  ) {
    if (typeHint === 'recovery') {
      message =
        'This password reset link is invalid or has expired. Please request a new password reset link.';
    } else if (typeHint === 'signup') {
      message =
        'This email verification link is invalid or has expired. Please request a new verification email.';
    } else {
      message =
        'This authentication link is invalid or has expired. Please request a new verification email or password reset link.';
    }
  } else if (normalizedDesc) {
    message = /[.!?]$/.test(normalizedDesc) ? normalizedDesc : `${normalizedDesc}.`;
  } else {
    message =
      'Authentication link verification failed. Please request a new verification email or password reset link.';
  }

  return {
    error,
    errorCode,
    errorDescription: normalizedDesc || null,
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

    const { data, error } = await supabase.auth.getSession();
    if (error) {
      throw new Error(error.message);
    }
    return data.session;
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
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim(),
      password
    });

    if (error) {
      throw new Error(error.message);
    }

    return {
      session: data.session,
      user: data.user
    };
  },

  async signUp(input: SignUpInput): Promise<{
    user: User | null;
    session: Session | null;
    needsEmailVerification: boolean;
  }> {
    const client = getSupabaseClient();
    const trimmedName = input.fullName.trim();
    const trimmedEmail = input.email.trim();

    if (!trimmedName) {
      throw new Error('Full name is required.');
    }

    if (!VALID_SELF_REGISTRATION_ROLES.includes(input.requestedRole)) {
      throw new Error('Selected role is not permitted for self-registration.');
    }

    let metadata: RegistrationMetadata;
    if (input.requestedRole === 'consultant') {
      if (!input.requestedTeam || !isValidDbTeamCode(input.requestedTeam)) {
        throw new Error('Please select your CTU team.');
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
      throw new Error(error.message);
    }

    const needsEmailVerification = !data.session || !isEmailVerified(data.user);

    return {
      user: data.user,
      session: data.session,
      needsEmailVerification
    };
  },

  async resendVerificationEmail(email: string): Promise<void> {
    const client = getSupabaseClient();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      throw new Error('Email address is required to resend verification.');
    }

    const { error } = await client.auth.resend({
      type: 'signup',
      email: trimmedEmail,
      options: {
        emailRedirectTo: getRedirectUrl()
      }
    });

    if (error) {
      throw new Error(error.message);
    }
  },

  async requestPasswordReset(email: string): Promise<void> {
    const client = getSupabaseClient();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      throw new Error('Please enter your email address.');
    }

    const { error } = await client.auth.resetPasswordForEmail(trimmedEmail, {
      redirectTo: getRedirectUrl()
    });

    if (error) {
      throw new Error(error.message);
    }
  },

  async updatePassword(newPassword: string): Promise<void> {
    const client = getSupabaseClient();
    const { error } = await client.auth.updateUser({
      password: newPassword
    });

    if (error) {
      throw new Error(error.message);
    }
  },

  async signOut(): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      return;
    }

    const { error } = await supabase.auth.signOut();
    if (error) {
      throw new Error(error.message);
    }
  },

  async getProfile(userId: string): Promise<ProfileRow | null> {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return data;
  },

  async getCurrentUserRole(): Promise<UserRole | null> {
    const client = getSupabaseClient();
    const { data, error } = await client.rpc('current_user_role');

    if (error) {
      throw new Error(error.message);
    }

    return isValidUserRole(data) ? data : null;
  },

  async getCurrentConsultantTeam(): Promise<DbTeamCode | null> {
    const client = getSupabaseClient();
    const { data, error } = await client.rpc('current_consultant_team');

    if (error) {
      throw new Error(error.message);
    }

    return isValidDbTeamCode(data) ? data : null;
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
