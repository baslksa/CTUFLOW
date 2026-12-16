import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  authService,
  cleanHandledAuthUrlParams,
  detectRecoveryInUrl,
  isEmailVerified,
  isValidUserRole,
  parseAuthCallbackError,
  type AuthCallbackError
} from '../services/authService';
import { isSupabaseConfigured, supabaseConfigError } from '../services/supabase';
import type { DbTeamCode, ProfileRow, UserRole, VerifyAuthorizationResult } from '../types';

export type AccountStatus =
  | 'loading'
  | 'config_unavailable'
  | 'signed_out'
  | 'password_recovery'
  | 'email_unverified'
  | 'pending_approval'
  | 'approved_active'
  | 'rejected'
  | 'suspended'
  | 'missing_profile'
  | 'service_error';

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  authorizedRole: UserRole | null;
  authorizedTeam: DbTeamCode | null;
  loading: boolean;
  accountStatus: AccountStatus;
  errorMessage: string | null;
  authLinkError: AuthCallbackError | null;
  pendingVerificationEmail: string | null;
  setPendingVerificationEmail: (email: string | null) => void;
  clearAuthLinkError: () => void;
  clearPasswordRecovery: () => void;
  refreshAuthorization: () => Promise<void>;
  verifyAuthorizationBeforeAction: () => Promise<VerifyAuthorizationResult>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [authorizedRole, setAuthorizedRole] = useState<UserRole | null>(null);
  const [authorizedTeam, setAuthorizedTeam] = useState<DbTeamCode | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [accountStatus, setAccountStatus] = useState<AccountStatus>(
    isSupabaseConfigured ? 'loading' : 'config_unavailable'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    isSupabaseConfigured ? null : supabaseConfigError
  );
  const [authLinkError, setAuthLinkError] = useState<AuthCallbackError | null>(() =>
    parseAuthCallbackError()
  );
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() =>
    detectRecoveryInUrl()
  );

  // Incremented on every session/user change or sign-out so stale async responses are discarded
  const authRequestIdRef = useRef<number>(0);
  const currentUserIdRef = useRef<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  // Authoritative synchronous ref preventing stale closures across recovery transitions & background events
  const isPasswordRecoveryRef = useRef<boolean>(isPasswordRecovery);

  const setPasswordRecoveryMode = useCallback((active: boolean) => {
    isPasswordRecoveryRef.current = active;
    setIsPasswordRecovery(active);
  }, []);

  const clearAuthLinkError = useCallback(() => {
    setAuthLinkError(null);
  }, []);

  const clearAuthorizationState = useCallback(() => {
    setProfile(null);
    setAuthorizedRole(null);
    setAuthorizedTeam(null);
  }, []);

  const resolveAuthorization = useCallback(
    async (targetSession: Session | null, recoveryMode: boolean) => {
      const requestId = ++authRequestIdRef.current;

      if (!isSupabaseConfigured) {
        clearAuthorizationState();
        setSession(null);
        setUser(null);
        setAccountStatus('config_unavailable');
        setErrorMessage(
          supabaseConfigError ?? 'Supabase authentication service is unavailable.'
        );
        setLoading(false);
        return;
      }

      if (!targetSession || !targetSession.user) {
        clearAuthorizationState();
        setAccountStatus('signed_out');
        setErrorMessage(null);
        setLoading(false);
        return;
      }

      if (recoveryMode) {
        clearAuthorizationState();
        setAccountStatus('password_recovery');
        setErrorMessage(null);
        setLoading(false);
        return;
      }

      const activeUser = targetSession.user;

      if (!isEmailVerified(activeUser)) {
        clearAuthorizationState();
        setAccountStatus('email_unverified');
        setErrorMessage(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setErrorMessage(null);

      try {
        const snapshot = await authService.fetchAuthorizationSnapshot(activeUser.id);

        if (requestId !== authRequestIdRef.current) {
          return;
        }

        const fetchedProfile = snapshot.profile;

        if (!fetchedProfile) {
          clearAuthorizationState();
          setAccountStatus('missing_profile');
          setLoading(false);
          return;
        }

        // Store non-authoritative metadata separately from resolved DB authorization
        setProfile(fetchedProfile);

        if (fetchedProfile.approval_status === 'pending') {
          setAuthorizedRole(null);
          setAuthorizedTeam(null);
          setAccountStatus('pending_approval');
          setLoading(false);
          return;
        }

        if (fetchedProfile.approval_status === 'rejected') {
          setAuthorizedRole(null);
          setAuthorizedTeam(null);
          setAccountStatus('rejected');
          setLoading(false);
          return;
        }

        if (
          fetchedProfile.approval_status === 'suspended' ||
          !fetchedProfile.is_active
        ) {
          setAuthorizedRole(null);
          setAuthorizedTeam(null);
          setAccountStatus('suspended');
          setLoading(false);
          return;
        }

        // Fail-closed: role authorization comes strictly from current_user_role() RPC + approved active profile
        if (
          fetchedProfile.approval_status === 'approved' &&
          fetchedProfile.is_active &&
          isValidUserRole(snapshot.authorizedRole) &&
          snapshot.authorizedRole === fetchedProfile.role
        ) {
          setAuthorizedRole(snapshot.authorizedRole);
          setAuthorizedTeam(
            snapshot.authorizedRole === 'consultant' ? snapshot.authorizedTeam : null
          );
          setAccountStatus('approved_active');
          setLoading(false);
          return;
        }

        // Role verification failed or mismatched — block access safely
        setAuthorizedRole(null);
        setAuthorizedTeam(null);
        setAccountStatus('service_error');
        setErrorMessage('Unable to verify account authorization with the database.');
        setLoading(false);
      } catch (err) {
        if (requestId !== authRequestIdRef.current) {
          return;
        }

        clearAuthorizationState();
        setAccountStatus('service_error');
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Unable to reach the authentication service.'
        );
        setLoading(false);
      }
    },
    [clearAuthorizationState]
  );

  const refreshAuthorization = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAccountStatus('config_unavailable');
      setErrorMessage(supabaseConfigError);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    try {
      const latestSession = await authService.getSession();
      sessionRef.current = latestSession;
      currentUserIdRef.current = latestSession?.user?.id ?? null;
      setSession(latestSession);
      setUser(latestSession?.user ?? null);
      await resolveAuthorization(latestSession, isPasswordRecoveryRef.current);
    } catch (err) {
      clearAuthorizationState();
      setAccountStatus('service_error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to refresh authentication status.'
      );
      setLoading(false);
    }
  }, [clearAuthorizationState, resolveAuthorization]);

  const verifyAuthorizationBeforeAction = useCallback(async (): Promise<VerifyAuthorizationResult> => {
    if (!isSupabaseConfigured) {
      clearAuthorizationState();
      setAccountStatus('config_unavailable');
      const msg = supabaseConfigError ?? 'Supabase service is unavailable.';
      setErrorMessage(msg);
      return { authorized: false, role: null, team: null, error: msg };
    }

    if (isPasswordRecoveryRef.current) {
      clearAuthorizationState();
      setAccountStatus('password_recovery');
      return {
        authorized: false,
        role: null,
        team: null,
        error: 'Please complete password recovery before performing clinical actions.'
      };
    }

    try {
      const latestSession = await authService.getSession();
      sessionRef.current = latestSession;
      currentUserIdRef.current = latestSession?.user?.id ?? null;
      setSession(latestSession);
      setUser(latestSession?.user ?? null);

      if (!latestSession?.user) {
        clearAuthorizationState();
        setAccountStatus('signed_out');
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Your session has expired. Please sign in again.'
        };
      }

      if (!isEmailVerified(latestSession.user)) {
        clearAuthorizationState();
        setAccountStatus('email_unverified');
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Email verification is required before performing clinical actions.'
        };
      }

      const snapshot = await authService.fetchAuthorizationSnapshot(latestSession.user.id);
      const fetchedProfile = snapshot.profile;

      if (!fetchedProfile) {
        clearAuthorizationState();
        setAccountStatus('missing_profile');
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Account profile could not be verified.'
        };
      }

      setProfile(fetchedProfile);

      if (fetchedProfile.approval_status === 'pending') {
        setAuthorizedRole(null);
        setAuthorizedTeam(null);
        setAccountStatus('pending_approval');
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Account is pending administrator approval.'
        };
      }

      if (fetchedProfile.approval_status === 'rejected') {
        setAuthorizedRole(null);
        setAuthorizedTeam(null);
        setAccountStatus('rejected');
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Account registration was declined.'
        };
      }

      if (fetchedProfile.approval_status === 'suspended' || !fetchedProfile.is_active) {
        setAuthorizedRole(null);
        setAuthorizedTeam(null);
        setAccountStatus('suspended');
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Account is suspended or inactive.'
        };
      }

      if (
        fetchedProfile.approval_status === 'approved' &&
        fetchedProfile.is_active &&
        isValidUserRole(snapshot.authorizedRole) &&
        snapshot.authorizedRole === fetchedProfile.role
      ) {
        const nextTeam =
          snapshot.authorizedRole === 'consultant' ? snapshot.authorizedTeam : null;
        setAuthorizedRole(snapshot.authorizedRole);
        setAuthorizedTeam(nextTeam);
        setAccountStatus('approved_active');
        return {
          authorized: true,
          role: snapshot.authorizedRole,
          team: nextTeam
        };
      }

      setAuthorizedRole(null);
      setAuthorizedTeam(null);
      setAccountStatus('service_error');
      const mismatchMsg = 'Unable to verify account authorization with the database.';
      setErrorMessage(mismatchMsg);
      return { authorized: false, role: null, team: null, error: mismatchMsg };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to verify connection to Supabase.';
      return { authorized: false, role: null, team: null, error: msg };
    }
  }, [clearAuthorizationState]);

  const signOut = useCallback(async () => {
    authRequestIdRef.current += 1;
    currentUserIdRef.current = null;
    sessionRef.current = null;
    setSession(null);
    setUser(null);
    clearAuthorizationState();
    setPendingVerificationEmail(null);
    setPasswordRecoveryMode(false);
    setAuthLinkError(null);
    setErrorMessage(null);
    setAccountStatus(isSupabaseConfigured ? 'signed_out' : 'config_unavailable');
    setLoading(false);
    cleanHandledAuthUrlParams();

    try {
      await authService.signOut();
    } catch (err) {
      console.error('Sign out error:', err);
    }
  }, [clearAuthorizationState, setPasswordRecoveryMode]);

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecoveryMode(false);
    setAuthLinkError(null);
    cleanHandledAuthUrlParams();
  }, [setPasswordRecoveryMode]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAccountStatus('config_unavailable');
      setErrorMessage(supabaseConfigError);
      setLoading(false);
      return;
    }

    let isMounted = true;

    // 1. Initial session restoration
    authService
      .getSession()
      .then((initialSession) => {
        if (!isMounted) return;
        // Only clean handled auth parameters after Supabase session detection (initializePromise) finishes
        cleanHandledAuthUrlParams();
        sessionRef.current = initialSession;
        currentUserIdRef.current = initialSession?.user?.id ?? null;
        setSession(initialSession);
        setUser(initialSession?.user ?? null);
        void resolveAuthorization(initialSession, isPasswordRecoveryRef.current);
      })
      .catch((err) => {
        if (!isMounted) return;
        cleanHandledAuthUrlParams();
        clearAuthorizationState();
        setAccountStatus('service_error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to restore authentication session.'
        );
        setLoading(false);
      });

    // 2. Listen to auth state changes without awaiting Supabase calls inside the callback
    const { unsubscribe } = authService.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;

      const nextUserId = nextSession?.user?.id ?? null;
      const previousUserId = currentUserIdRef.current;
      const userChanged = nextUserId !== previousUserId;
      const identityChangedFromActiveUser =
        previousUserId !== null && nextUserId !== previousUserId;

      sessionRef.current = nextSession;
      currentUserIdRef.current = nextUserId;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (event === 'SIGNED_OUT' || !nextSession) {
        authRequestIdRef.current += 1;
        clearAuthorizationState();
        setPasswordRecoveryMode(false);
        setErrorMessage(null);
        setAccountStatus('signed_out');
        setLoading(false);
        cleanHandledAuthUrlParams();
        return;
      }

      if (userChanged) {
        clearAuthorizationState();
      }

      if (event === 'PASSWORD_RECOVERY') {
        setAuthLinkError(null);
        setPasswordRecoveryMode(true);
        window.setTimeout(() => {
          if (isMounted) {
            cleanHandledAuthUrlParams();
            void resolveAuthorization(nextSession, isPasswordRecoveryRef.current);
          }
        }, 0);
        return;
      }

      // Exit recovery mode on identity change; preserve it across background events (TOKEN_REFRESHED, SIGNED_IN on focus, etc.)
      if (identityChangedFromActiveUser && isPasswordRecoveryRef.current) {
        setPasswordRecoveryMode(false);
      }

      if (
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED' ||
        userChanged
      ) {
        if (event === 'SIGNED_IN' && nextSession.user && !isPasswordRecoveryRef.current) {
          setPendingVerificationEmail(null);
          setAuthLinkError(null);
        }
        window.setTimeout(() => {
          if (isMounted) {
            void resolveAuthorization(nextSession, isPasswordRecoveryRef.current);
          }
        }, 0);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
    // Intentionally run once on mount; event handlers invoke latest resolveAuthorization
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 3. Revalidate authorization when window regains focus (throttled to avoid redundant bursts)
  const lastFocusCheckRef = useRef<number>(0);
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const handleFocusRevalidation = () => {
      if (!sessionRef.current) return;
      const now = Date.now();
      if (now - lastFocusCheckRef.current < 3000) return;
      lastFocusCheckRef.current = now;
      void resolveAuthorization(sessionRef.current, isPasswordRecoveryRef.current);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleFocusRevalidation();
      }
    };

    window.addEventListener('focus', handleFocusRevalidation);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('focus', handleFocusRevalidation);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [resolveAuthorization]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      authorizedRole,
      authorizedTeam,
      loading,
      accountStatus,
      errorMessage,
      authLinkError,
      pendingVerificationEmail,
      setPendingVerificationEmail,
      clearAuthLinkError,
      clearPasswordRecovery,
      refreshAuthorization,
      verifyAuthorizationBeforeAction,
      signOut
    }),
    [
      session,
      user,
      profile,
      authorizedRole,
      authorizedTeam,
      loading,
      accountStatus,
      errorMessage,
      authLinkError,
      pendingVerificationEmail,
      clearAuthLinkError,
      clearPasswordRecovery,
      refreshAuthorization,
      verifyAuthorizationBeforeAction,
      signOut
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
};
