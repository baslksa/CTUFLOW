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
  detectFreshEmailVerificationInUrl,
  detectRecoveryInUrl,
  isEmailVerified,
  isValidUserRole,
  parseAuthCallbackError,
  REMOTE_SIGNOUT_UNCONFIRMED_ADVISORY,
  waitForFreshAuthInitialization,
  type AuthCallbackError,
  type SignOutResult
} from '../services/authService';
import {
  INACTIVITY_LOGOUT_MESSAGE,
  SESSION_IDENTITY_UNAVAILABLE_MESSAGE,
  SESSION_REAUTH_REQUIRED_MESSAGE,
  SESSION_STORAGE_UNAVAILABLE_MESSAGE
} from '../constants';
import {
  clearPersistedActivity,
  createInactivityMonitor,
  extractSessionIdentity,
  isSameSessionIdentity,
  recordFreshLoginActivity,
  validatePersistedActivity,
  type ActivityMetadataStatus,
  type InactivityMonitor,
  type SessionIdentity
} from '../services/inactivityService';
import {
  hasPersistedAuthSession,
  isAuthStorageWriteBlocked,
  isSupabaseConfigured,
  supabaseConfigError
} from '../services/supabase';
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

export type SignOutReason =
  | 'manual'
  | 'inactivity'
  | 'session_invalid'
  | 'session_identity_unavailable'
  | 'storage_unavailable';

export interface SignOutOptions {
  reason?: SignOutReason;
  expectedIdentity?: SessionIdentity | null;
  expectedAuthSeq?: number;
  expectedSessionEpoch?: number;
}

interface CommittedAuthorizationSummary {
  status: AccountStatus;
  role: UserRole | null;
  team: DbTeamCode | null;
}

const hasAuthIdentityChanged = (
  prevUserId: string | null,
  prevIdentity: SessionIdentity | null,
  nextUserId: string | null,
  nextIdentity: SessionIdentity | null
): boolean =>
  prevUserId !== nextUserId ||
  (prevIdentity?.sessionId ?? null) !== (nextIdentity?.sessionId ?? null);

const getNoticeForSignOutReason = (
  reason: SignOutReason
): { title: string; message: string | null } => {
  switch (reason) {
    case 'inactivity':
      return {
        title: 'Session Timed Out',
        message: INACTIVITY_LOGOUT_MESSAGE
      };
    case 'session_invalid':
      return {
        title: 'Sign-In Required',
        message: SESSION_REAUTH_REQUIRED_MESSAGE
      };
    case 'session_identity_unavailable':
      return {
        title: 'Sign-In Required',
        message: SESSION_IDENTITY_UNAVAILABLE_MESSAGE
      };
    case 'storage_unavailable':
      return {
        title: 'Storage Unavailable',
        message: SESSION_STORAGE_UNAVAILABLE_MESSAGE
      };
    case 'manual':
    default:
      return {
        title: 'Session Timed Out',
        message: null
      };
  }
};

const mapInvalidStatusToSignOutReason = (
  status: Exclude<ActivityMetadataStatus, 'valid'>
): SignOutReason => {
  if (status === 'expired') return 'inactivity';
  if (status === 'storage_unavailable') return 'storage_unavailable';
  return 'session_invalid';
};

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  authorizedRole: UserRole | null;
  authorizedTeam: DbTeamCode | null;
  loading: boolean;
  signingOut: boolean;
  accountStatus: AccountStatus;
  errorMessage: string | null;
  authLinkError: AuthCallbackError | null;
  signOutAdvisory: string | null;
  inactivityNotice: string | null;
  inactivityNoticeTitle: string;
  sessionWarningVisible: boolean;
  sessionWarningRemainingSeconds: number;
  pendingVerificationEmail: string | null;
  setPendingVerificationEmail: (email: string | null) => void;
  clearAuthLinkError: () => void;
  clearSignOutAdvisory: () => void;
  clearInactivityNotice: () => void;
  clearPasswordRecovery: () => void;
  continueSession: () => void;
  refreshAuthorization: () => Promise<void>;
  verifyAuthorizationBeforeAction: () => Promise<VerifyAuthorizationResult>;
  signOut: (options?: SignOutOptions) => Promise<SignOutResult>;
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
  const [signOutAdvisory, setSignOutAdvisory] = useState<string | null>(null);
  const [inactivityNotice, setInactivityNotice] = useState<string | null>(null);
  const [inactivityNoticeTitle, setInactivityNoticeTitle] = useState<string>('Session Timed Out');
  const [sessionWarningVisible, setSessionWarningVisible] = useState<boolean>(false);
  const [sessionWarningRemainingSeconds, setSessionWarningRemainingSeconds] = useState<number>(0);
  const [signingOut, setSigningOut] = useState<boolean>(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() =>
    detectRecoveryInUrl()
  );

  // Discards superseded resolveAuthorization() responses (routine revalidation)
  const authRequestIdRef = useRef<number>(0);
  // Incremented ONLY on genuine sign-out, session loss, account switch, or session_id change
  const sessionEpochRef = useRef<number>(0);
  // Monotonic ordering across all DB authorization snapshots (prevents stale overrides)
  const authSnapshotSeqRef = useRef<number>(0);
  const latestCommittedSnapshotSeqRef = useRef<number>(0);
  const latestCommittedAuthRef = useRef<CommittedAuthorizationSummary | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const currentIdentityRef = useRef<SessionIdentity | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const signingOutRef = useRef<boolean>(false);
  const signOutPromiseRef = useRef<Promise<SignOutResult> | null>(null);
  const hasSignedOutOnceRef = useRef<boolean>(false);
  const inactivityMonitorRef = useRef<InactivityMonitor | null>(null);
  // One-time marker captured strictly from URL before parameter cleanup for authentic email verification links
  const freshEmailVerificationCallbackRef = useRef<boolean>(
    detectFreshEmailVerificationInUrl()
  );
  // Authoritative synchronous ref preventing stale closures across recovery transitions & background events
  const isPasswordRecoveryRef = useRef<boolean>(isPasswordRecovery);

  const bumpSessionEpoch = useCallback(() => {
    sessionEpochRef.current += 1;
    // Advance committed snapshot watermark so pre-transition DB reads can never commit later
    latestCommittedSnapshotSeqRef.current = ++authSnapshotSeqRef.current;
    latestCommittedAuthRef.current = null;
  }, []);

  const setPasswordRecoveryMode = useCallback((active: boolean) => {
    isPasswordRecoveryRef.current = active;
    setIsPasswordRecovery(active);
  }, []);

  const clearAuthLinkError = useCallback(() => {
    setAuthLinkError(null);
  }, []);

  const clearSignOutAdvisory = useCallback(() => {
    setSignOutAdvisory(null);
  }, []);

  const clearInactivityNotice = useCallback(() => {
    setInactivityNotice(null);
  }, []);

  const clearAuthorizationState = useCallback(() => {
    latestCommittedAuthRef.current = null;
    setProfile(null);
    setAuthorizedRole(null);
    setAuthorizedTeam(null);
  }, []);

  const signOut = useCallback(
    async (options?: SignOutOptions): Promise<SignOutResult> => {
      // Discard delayed sign-out requests targeting an earlier session or stale request epoch
      if (
        options?.expectedIdentity &&
        currentIdentityRef.current &&
        !isSameSessionIdentity(options.expectedIdentity, currentIdentityRef.current)
      ) {
        return {
          remoteRevoked: false,
          localCleared: false,
          advisory: null,
          skippedDueToSessionChange: true
        };
      }

      if (
        options?.expectedAuthSeq !== undefined &&
        options.expectedAuthSeq !== authRequestIdRef.current
      ) {
        return {
          remoteRevoked: false,
          localCleared: false,
          advisory: null,
          skippedDueToSessionChange: true
        };
      }

      if (
        options?.expectedSessionEpoch !== undefined &&
        options.expectedSessionEpoch !== sessionEpochRef.current
      ) {
        return {
          remoteRevoked: false,
          localCleared: false,
          advisory: null,
          skippedDueToSessionChange: true
        };
      }

      const reason: SignOutReason = options?.reason ?? 'manual';
      const notice = getNoticeForSignOutReason(reason);

      if (signOutPromiseRef.current) {
        if (notice.message) {
          setInactivityNoticeTitle(notice.title);
          setInactivityNotice(notice.message);
        }
        return signOutPromiseRef.current;
      }

      const terminatingIdentity =
        options?.expectedIdentity ??
        currentIdentityRef.current ??
        extractSessionIdentity(sessionRef.current);

      const activeMonitor = inactivityMonitorRef.current;
      inactivityMonitorRef.current = null;
      if (activeMonitor) {
        if (
          reason === 'manual' &&
          (!terminatingIdentity ||
            isSameSessionIdentity(activeMonitor.getIdentity(), terminatingIdentity))
        ) {
          activeMonitor.notifyManualSignOut();
        } else {
          activeMonitor.destroy();
          if (terminatingIdentity) {
            clearPersistedActivity(terminatingIdentity);
          }
        }
      } else if (terminatingIdentity) {
        clearPersistedActivity(terminatingIdentity);
      }

      freshEmailVerificationCallbackRef.current = false;
      hasSignedOutOnceRef.current = true;
      bumpSessionEpoch();
      const signOutSeq = ++authRequestIdRef.current;
      signingOutRef.current = true;
      setSigningOut(true);
      setSessionWarningVisible(false);
      setSessionWarningRemainingSeconds(0);
      currentUserIdRef.current = null;
      currentIdentityRef.current = null;
      sessionRef.current = null;
      setSession(null);
      setUser(null);
      clearAuthorizationState();
      setPendingVerificationEmail(null);
      setPasswordRecoveryMode(false);
      setAuthLinkError(null);
      setSignOutAdvisory(null);
      setInactivityNoticeTitle(notice.title);
      setInactivityNotice(notice.message);
      setErrorMessage(null);
      setAccountStatus(isSupabaseConfigured ? 'signed_out' : 'config_unavailable');
      setLoading(false);
      cleanHandledAuthUrlParams();

      const pendingSignOut = (async (): Promise<SignOutResult> => {
        try {
          const result = await authService.signOut({
            expectedIdentity: terminatingIdentity
          });
          if (authRequestIdRef.current === signOutSeq && result.advisory) {
            setSignOutAdvisory(result.advisory);
          }
          return result;
        } catch (err) {
          console.error('Sign out error:', err);
          const fallbackResult: SignOutResult = {
            remoteRevoked: false,
            localCleared: !hasPersistedAuthSession(),
            advisory: REMOTE_SIGNOUT_UNCONFIRMED_ADVISORY
          };
          if (authRequestIdRef.current === signOutSeq) {
            setSignOutAdvisory(fallbackResult.advisory);
          }
          return fallbackResult;
        } finally {
          if (signOutPromiseRef.current === pendingSignOut) {
            signingOutRef.current = false;
            signOutPromiseRef.current = null;
            setSigningOut(false);
          }
        }
      })();

      signOutPromiseRef.current = pendingSignOut;
      return pendingSignOut;
    },
    [bumpSessionEpoch, clearAuthorizationState, setPasswordRecoveryMode]
  );

  const continueSession = useCallback(() => {
    inactivityMonitorRef.current?.continueSession();
  }, []);

  const tryConsumeFreshEmailVerificationActivity = useCallback(
    (targetSession: Session): boolean => {
      if (!freshEmailVerificationCallbackRef.current) {
        return true;
      }
      if (!targetSession.user || !isEmailVerified(targetSession.user)) {
        return true;
      }
      const identity = extractSessionIdentity(targetSession);
      if (!identity) {
        freshEmailVerificationCallbackRef.current = false;
        return false;
      }
      freshEmailVerificationCallbackRef.current = false;
      const existing = validatePersistedActivity(identity);
      // Only initialize on missing or another session's leftover record; never extend an existing valid/expired/corrupt record for this session
      if (existing.status === 'missing' || existing.status === 'session_mismatch') {
        const result = recordFreshLoginActivity(identity);
        return result.ok;
      }
      return existing.status !== 'storage_unavailable';
    },
    []
  );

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

      // Wait for any in-flight signIn / signUp / updatePassword initialization to persist fresh metadata
      await waitForFreshAuthInitialization();

      if (requestId !== authRequestIdRef.current || isAuthStorageWriteBlocked()) {
        return;
      }

      if (!targetSession || !targetSession.user) {
        if (currentUserIdRef.current !== null || currentIdentityRef.current !== null) {
          bumpSessionEpoch();
          currentUserIdRef.current = null;
          currentIdentityRef.current = null;
          sessionRef.current = null;
        }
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

      const sessionIdentity = extractSessionIdentity(targetSession);
      if (!sessionIdentity) {
        void signOut({
          reason: 'session_identity_unavailable',
          expectedAuthSeq: requestId
        });
        return;
      }

      if (
        hasAuthIdentityChanged(
          currentUserIdRef.current,
          currentIdentityRef.current,
          activeUser.id,
          sessionIdentity
        )
      ) {
        bumpSessionEpoch();
      }
      const resolveSessionEpoch = sessionEpochRef.current;
      currentUserIdRef.current = activeUser.id;
      currentIdentityRef.current = sessionIdentity;
      sessionRef.current = targetSession;

      if (!tryConsumeFreshEmailVerificationActivity(targetSession)) {
        void signOut({
          reason: 'storage_unavailable',
          expectedIdentity: sessionIdentity,
          expectedAuthSeq: requestId,
          expectedSessionEpoch: resolveSessionEpoch
        });
        return;
      }

      const metadataCheck = validatePersistedActivity(sessionIdentity);
      if (metadataCheck.status === 'expired') {
        void signOut({
          reason: 'inactivity',
          expectedIdentity: sessionIdentity,
          expectedAuthSeq: requestId,
          expectedSessionEpoch: resolveSessionEpoch
        });
        return;
      }

      setLoading(true);
      setErrorMessage(null);

      const snapshotSeq = ++authSnapshotSeqRef.current;

      try {
        const snapshot = await authService.fetchAuthorizationSnapshot(activeUser.id);

        if (
          requestId !== authRequestIdRef.current ||
          sessionEpochRef.current !== resolveSessionEpoch ||
          isAuthStorageWriteBlocked() ||
          !currentIdentityRef.current ||
          !isSameSessionIdentity(currentIdentityRef.current, sessionIdentity)
        ) {
          return;
        }

        // Discard superseded DB snapshot so it can never override a newer confirmed permission change
        if (snapshotSeq < latestCommittedSnapshotSeqRef.current) {
          return;
        }

        const fetchedProfile = snapshot.profile;

        if (!fetchedProfile) {
          clearAuthorizationState();
          latestCommittedSnapshotSeqRef.current = snapshotSeq;
          latestCommittedAuthRef.current = {
            status: 'missing_profile',
            role: null,
            team: null
          };
          setAccountStatus('missing_profile');
          setLoading(false);
          return;
        }

        // Store non-authoritative metadata separately from resolved DB authorization
        setProfile(fetchedProfile);

        if (fetchedProfile.approval_status === 'pending') {
          latestCommittedSnapshotSeqRef.current = snapshotSeq;
          latestCommittedAuthRef.current = {
            status: 'pending_approval',
            role: null,
            team: null
          };
          setAuthorizedRole(null);
          setAuthorizedTeam(null);
          setAccountStatus('pending_approval');
          setLoading(false);
          return;
        }

        if (fetchedProfile.approval_status === 'rejected') {
          latestCommittedSnapshotSeqRef.current = snapshotSeq;
          latestCommittedAuthRef.current = {
            status: 'rejected',
            role: null,
            team: null
          };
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
          latestCommittedSnapshotSeqRef.current = snapshotSeq;
          latestCommittedAuthRef.current = {
            status: 'suspended',
            role: null,
            team: null
          };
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
          // Strict inactivity metadata integrity gate before granting ANY clinical/admin access
          const postFetchCheck = validatePersistedActivity(sessionIdentity);
          if (postFetchCheck.status !== 'valid') {
            void signOut({
              reason: mapInvalidStatusToSignOutReason(postFetchCheck.status),
              expectedIdentity: sessionIdentity,
              expectedAuthSeq: requestId,
              expectedSessionEpoch: resolveSessionEpoch
            });
            return;
          }

          const resolvedTeam =
            snapshot.authorizedRole === 'consultant' ? snapshot.authorizedTeam : null;
          latestCommittedSnapshotSeqRef.current = snapshotSeq;
          latestCommittedAuthRef.current = {
            status: 'approved_active',
            role: snapshot.authorizedRole,
            team: resolvedTeam
          };
          setAuthorizedRole(snapshot.authorizedRole);
          setAuthorizedTeam(resolvedTeam);
          setAccountStatus('approved_active');
          setLoading(false);
          return;
        }

        // Role verification failed or mismatched — block access safely
        latestCommittedSnapshotSeqRef.current = snapshotSeq;
        latestCommittedAuthRef.current = {
          status: 'service_error',
          role: null,
          team: null
        };
        setAuthorizedRole(null);
        setAuthorizedTeam(null);
        setAccountStatus('service_error');
        setErrorMessage('Unable to verify account authorization with the database.');
        setLoading(false);
      } catch (err) {
        if (
          requestId !== authRequestIdRef.current ||
          sessionEpochRef.current !== resolveSessionEpoch ||
          isAuthStorageWriteBlocked() ||
          snapshotSeq < latestCommittedSnapshotSeqRef.current
        ) {
          return;
        }

        latestCommittedSnapshotSeqRef.current = snapshotSeq;
        latestCommittedAuthRef.current = {
          status: 'service_error',
          role: null,
          team: null
        };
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
    [bumpSessionEpoch, clearAuthorizationState, signOut, tryConsumeFreshEmailVerificationActivity]
  );

  const refreshAuthorization = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAccountStatus('config_unavailable');
      setErrorMessage(supabaseConfigError);
      setLoading(false);
      return;
    }

    if (signingOutRef.current || isAuthStorageWriteBlocked()) {
      return;
    }

    const refreshSeq = ++authRequestIdRef.current;
    setLoading(true);
    setErrorMessage(null);

    try {
      const latestSession = await authService.getSession();
      if (
        signingOutRef.current ||
        authRequestIdRef.current !== refreshSeq ||
        isAuthStorageWriteBlocked()
      ) {
        return;
      }
      const nextUserId = latestSession?.user?.id ?? null;
      const nextIdentity = extractSessionIdentity(latestSession);
      if (
        hasAuthIdentityChanged(
          currentUserIdRef.current,
          currentIdentityRef.current,
          nextUserId,
          nextIdentity
        )
      ) {
        bumpSessionEpoch();
        clearAuthorizationState();
      }
      sessionRef.current = latestSession;
      currentUserIdRef.current = nextUserId;
      currentIdentityRef.current = nextIdentity;
      setSession(latestSession);
      setUser(latestSession?.user ?? null);
      await resolveAuthorization(latestSession, isPasswordRecoveryRef.current);
    } catch (err) {
      if (
        signingOutRef.current ||
        authRequestIdRef.current !== refreshSeq ||
        isAuthStorageWriteBlocked()
      ) {
        return;
      }
      clearAuthorizationState();
      setAccountStatus('service_error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to refresh authentication status.'
      );
      setLoading(false);
    }
  }, [bumpSessionEpoch, clearAuthorizationState, resolveAuthorization]);

  const verifyAuthorizationBeforeAction = useCallback(async (): Promise<VerifyAuthorizationResult> => {
    if (!isSupabaseConfigured) {
      clearAuthorizationState();
      setAccountStatus('config_unavailable');
      const msg = supabaseConfigError ?? 'Supabase service is unavailable.';
      setErrorMessage(msg);
      return { authorized: false, role: null, team: null, error: msg };
    }

    if (signingOutRef.current || isAuthStorageWriteBlocked()) {
      return {
        authorized: false,
        role: null,
        team: null,
        error: 'Your session has ended. Please sign in again.'
      };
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

    // Bind verification strictly to sessionEpochRef (never to resolveAuthorization's request counter)
    const actionSessionEpoch = sessionEpochRef.current;
    const initialUserId = currentUserIdRef.current ?? sessionRef.current?.user?.id ?? null;
    const initialIdentity =
      currentIdentityRef.current ?? extractSessionIdentity(sessionRef.current);

    try {
      await waitForFreshAuthInitialization();
      const latestSession = await authService.getSession();
      if (
        signingOutRef.current ||
        sessionEpochRef.current !== actionSessionEpoch ||
        isAuthStorageWriteBlocked()
      ) {
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Your session has ended. Please sign in again.'
        };
      }

      if (!latestSession?.user) {
        bumpSessionEpoch();
        currentUserIdRef.current = null;
        currentIdentityRef.current = null;
        sessionRef.current = null;
        setSession(null);
        setUser(null);
        clearAuthorizationState();
        setAccountStatus('signed_out');
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Your session has expired. Please sign in again.'
        };
      }

      const sessionIdentity = extractSessionIdentity(latestSession);
      if (
        (initialUserId !== null && latestSession.user.id !== initialUserId) ||
        (initialIdentity !== null &&
          sessionIdentity !== null &&
          !isSameSessionIdentity(initialIdentity, sessionIdentity)) ||
        (initialIdentity !== null && sessionIdentity === null)
      ) {
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Your session has ended. Please sign in again.'
        };
      }

      sessionRef.current = latestSession;
      currentUserIdRef.current = latestSession.user.id;
      currentIdentityRef.current = sessionIdentity;
      setSession(latestSession);
      setUser(latestSession.user);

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

      if (!sessionIdentity) {
        void signOut({
          reason: 'session_identity_unavailable',
          expectedSessionEpoch: actionSessionEpoch
        });
        return {
          authorized: false,
          role: null,
          team: null,
          error: SESSION_IDENTITY_UNAVAILABLE_MESSAGE
        };
      }

      const metadataCheck = validatePersistedActivity(sessionIdentity);
      if (metadataCheck.status !== 'valid') {
        const reason = mapInvalidStatusToSignOutReason(metadataCheck.status);
        void signOut({
          reason,
          expectedIdentity: sessionIdentity,
          expectedSessionEpoch: actionSessionEpoch
        });
        return {
          authorized: false,
          role: null,
          team: null,
          error: getNoticeForSignOutReason(reason).message ?? SESSION_REAUTH_REQUIRED_MESSAGE
        };
      }

      const snapshotSeq = ++authSnapshotSeqRef.current;
      const snapshot = await authService.fetchAuthorizationSnapshot(latestSession.user.id);
      if (
        signingOutRef.current ||
        sessionEpochRef.current !== actionSessionEpoch ||
        isAuthStorageWriteBlocked() ||
        !currentIdentityRef.current ||
        !isSameSessionIdentity(currentIdentityRef.current, sessionIdentity)
      ) {
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Your session has ended. Please sign in again.'
        };
      }

      const fetchedProfile = snapshot.profile;
      let nextStatus: AccountStatus;
      let nextRole: UserRole | null = null;
      let nextTeam: DbTeamCode | null = null;
      let denialError: string | null = null;

      if (!fetchedProfile) {
        nextStatus = 'missing_profile';
        denialError = 'Account profile could not be verified.';
      } else if (fetchedProfile.approval_status === 'pending') {
        nextStatus = 'pending_approval';
        denialError = 'Account is pending administrator approval.';
      } else if (fetchedProfile.approval_status === 'rejected') {
        nextStatus = 'rejected';
        denialError = 'Account registration was declined.';
      } else if (fetchedProfile.approval_status === 'suspended' || !fetchedProfile.is_active) {
        nextStatus = 'suspended';
        denialError = 'Account is suspended or inactive.';
      } else if (
        fetchedProfile.approval_status === 'approved' &&
        fetchedProfile.is_active &&
        isValidUserRole(snapshot.authorizedRole) &&
        snapshot.authorizedRole === fetchedProfile.role
      ) {
        nextStatus = 'approved_active';
        nextRole = snapshot.authorizedRole;
        nextTeam = snapshot.authorizedRole === 'consultant' ? snapshot.authorizedTeam : null;
      } else {
        nextStatus = 'service_error';
        denialError = 'Unable to verify account authorization with the database.';
      }

      // Always re-verify inactivity metadata integrity before permitting any clinical action
      if (nextStatus === 'approved_active') {
        const postFetchCheck = validatePersistedActivity(sessionIdentity);
        if (postFetchCheck.status !== 'valid') {
          const reason = mapInvalidStatusToSignOutReason(postFetchCheck.status);
          void signOut({
            reason,
            expectedIdentity: sessionIdentity,
            expectedSessionEpoch: actionSessionEpoch
          });
          return {
            authorized: false,
            role: null,
            team: null,
            error: getNoticeForSignOutReason(reason).message ?? SESSION_REAUTH_REQUIRED_MESSAGE
          };
        }
      }

      // Prevent a stale snapshot from overriding a newer confirmed suspension, revocation, or reassignment
      if (snapshotSeq < latestCommittedSnapshotSeqRef.current) {
        const committed = latestCommittedAuthRef.current;
        if (
          committed &&
          committed.status === 'approved_active' &&
          nextStatus === 'approved_active' &&
          committed.role === nextRole &&
          committed.team === nextTeam
        ) {
          return {
            authorized: true,
            role: nextRole,
            team: nextTeam
          };
        }
        return {
          authorized: false,
          role: null,
          team: null,
          error: 'Your account permissions have changed. Please refresh and try again.'
        };
      }

      latestCommittedSnapshotSeqRef.current = snapshotSeq;
      latestCommittedAuthRef.current = {
        status: nextStatus,
        role: nextRole,
        team: nextTeam
      };

      if (!fetchedProfile) {
        clearAuthorizationState();
        setAccountStatus('missing_profile');
        return {
          authorized: false,
          role: null,
          team: null,
          error: denialError ?? 'Account profile could not be verified.'
        };
      }

      setProfile(fetchedProfile);
      setAuthorizedRole(nextRole);
      setAuthorizedTeam(nextTeam);
      setAccountStatus(nextStatus);

      if (nextStatus === 'approved_active' && nextRole) {
        return {
          authorized: true,
          role: nextRole,
          team: nextTeam
        };
      }

      if (nextStatus === 'service_error') {
        setErrorMessage(denialError ?? 'Unable to verify account authorization with the database.');
      }

      return {
        authorized: false,
        role: null,
        team: null,
        error: denialError ?? 'Authorization could not be verified.'
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to verify connection to Supabase.';
      return { authorized: false, role: null, team: null, error: msg };
    }
  }, [bumpSessionEpoch, clearAuthorizationState, signOut]);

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
    const initialMountSeq = authRequestIdRef.current;
    const initialSessionEpoch = sessionEpochRef.current;

    // 1. Initial session restoration
    authService
      .getSession()
      .then((initialSession) => {
        if (
          !isMounted ||
          authRequestIdRef.current !== initialMountSeq ||
          sessionEpochRef.current !== initialSessionEpoch ||
          isAuthStorageWriteBlocked()
        ) {
          return;
        }
        // Only clean handled auth parameters after Supabase session detection (initializePromise) finishes
        cleanHandledAuthUrlParams();
        if (
          initialSession?.user &&
          !isPasswordRecoveryRef.current &&
          isEmailVerified(initialSession.user)
        ) {
          const initialIdentity = extractSessionIdentity(initialSession);
          if (!initialIdentity) {
            void signOut({
              reason: 'session_identity_unavailable',
              expectedSessionEpoch: initialSessionEpoch
            });
            return;
          }
          currentIdentityRef.current = initialIdentity;
          if (!tryConsumeFreshEmailVerificationActivity(initialSession)) {
            void signOut({
              reason: 'storage_unavailable',
              expectedIdentity: initialIdentity,
              expectedSessionEpoch: initialSessionEpoch
            });
            return;
          }
          const initialCheck = validatePersistedActivity(initialIdentity);
          if (initialCheck.status === 'expired') {
            void signOut({
              reason: 'inactivity',
              expectedIdentity: initialIdentity,
              expectedSessionEpoch: initialSessionEpoch
            });
            return;
          }
        } else {
          currentIdentityRef.current = extractSessionIdentity(initialSession);
        }
        sessionRef.current = initialSession;
        currentUserIdRef.current = initialSession?.user?.id ?? null;
        setSession(initialSession);
        setUser(initialSession?.user ?? null);
        void resolveAuthorization(initialSession, isPasswordRecoveryRef.current);
      })
      .catch((err) => {
        if (
          !isMounted ||
          authRequestIdRef.current !== initialMountSeq ||
          sessionEpochRef.current !== initialSessionEpoch ||
          isAuthStorageWriteBlocked()
        ) {
          return;
        }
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

      if (event === 'SIGNED_OUT' || !nextSession) {
        const previousIdentity =
          currentIdentityRef.current ?? extractSessionIdentity(sessionRef.current);
        const activeMonitor = inactivityMonitorRef.current;
        inactivityMonitorRef.current = null;
        activeMonitor?.destroy();
        if (previousIdentity) {
          clearPersistedActivity(previousIdentity);
        }
        freshEmailVerificationCallbackRef.current = false;
        setSessionWarningVisible(false);
        setSessionWarningRemainingSeconds(0);
        bumpSessionEpoch();
        authRequestIdRef.current += 1;
        currentUserIdRef.current = null;
        currentIdentityRef.current = null;
        sessionRef.current = null;
        setSession(null);
        setUser(null);
        clearAuthorizationState();
        setPasswordRecoveryMode(false);
        setErrorMessage(null);
        setAccountStatus('signed_out');
        setLoading(false);
        cleanHandledAuthUrlParams();
        return;
      }

      // Discard stale or background auth events while sign-out cleanup / barrier is active
      if (isAuthStorageWriteBlocked()) {
        return;
      }

      if (
        currentUserIdRef.current === null &&
        (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')
      ) {
        return;
      }

      if (
        hasSignedOutOnceRef.current &&
        currentUserIdRef.current === null &&
        !hasPersistedAuthSession()
      ) {
        return;
      }

      const nextUserId = nextSession.user?.id ?? null;
      const nextIdentity = extractSessionIdentity(nextSession);
      const previousUserId = currentUserIdRef.current;
      const previousIdentity = currentIdentityRef.current;
      const userChanged = nextUserId !== previousUserId;
      const sessionChanged =
        (previousIdentity?.sessionId ?? null) !== (nextIdentity?.sessionId ?? null);
      const identityChanged = hasAuthIdentityChanged(
        previousUserId,
        previousIdentity,
        nextUserId,
        nextIdentity
      );
      const identityChangedFromActiveUser =
        previousUserId !== null && (userChanged || sessionChanged);

      if (identityChanged) {
        bumpSessionEpoch();
      }

      sessionRef.current = nextSession;
      currentUserIdRef.current = nextUserId;
      currentIdentityRef.current = nextIdentity;
      setSession(nextSession);
      setUser(nextSession.user ?? null);

      if (identityChanged) {
        clearAuthorizationState();
      }

      if (event === 'PASSWORD_RECOVERY') {
        setAuthLinkError(null);
        setSignOutAdvisory(null);
        setInactivityNotice(null);
        setSessionWarningVisible(false);
        setPasswordRecoveryMode(true);
        const recoverySeq = authRequestIdRef.current;
        window.setTimeout(() => {
          if (
            isMounted &&
            authRequestIdRef.current === recoverySeq &&
            !isAuthStorageWriteBlocked()
          ) {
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
        userChanged ||
        sessionChanged
      ) {
        if (event === 'SIGNED_IN' && nextSession.user && !isPasswordRecoveryRef.current) {
          setPendingVerificationEmail(null);
          setAuthLinkError(null);
          setSignOutAdvisory(null);
          setInactivityNotice(null);
        }
        const eventSeq = authRequestIdRef.current;
        window.setTimeout(() => {
          if (
            isMounted &&
            authRequestIdRef.current === eventSeq &&
            !isAuthStorageWriteBlocked()
          ) {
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
      if (signingOutRef.current || isAuthStorageWriteBlocked() || !sessionRef.current) return;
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

  // 4. Enforce automatic inactivity timeout across all five approved roles (excluding recovery/verification)
  //    Session identity is derived from user.id + JWT session_id claim (stable across token refreshes).
  const activeSessionIdentity = useMemo(
    () => extractSessionIdentity(session),
    [session]
  );
  const activeUserId = activeSessionIdentity?.userId ?? null;
  const activeSessionId = activeSessionIdentity?.sessionId ?? null;

  useEffect(() => {
    const shouldMonitorInactivity =
      isSupabaseConfigured &&
      accountStatus === 'approved_active' &&
      isValidUserRole(authorizedRole) &&
      !isPasswordRecovery &&
      !signingOut;

    if (!shouldMonitorInactivity) {
      if (inactivityMonitorRef.current) {
        inactivityMonitorRef.current.destroy();
        inactivityMonitorRef.current = null;
      }
      setSessionWarningVisible(false);
      setSessionWarningRemainingSeconds(0);
      return;
    }

    if (!activeUserId || !activeSessionId) {
      void signOut({ reason: 'session_identity_unavailable' });
      return;
    }

    const identity: SessionIdentity = {
      userId: activeUserId,
      sessionId: activeSessionId
    };

    const monitor = createInactivityMonitor({
      identity,
      onWarningStateChange: ({ warningVisible, remainingSeconds }) => {
        setSessionWarningVisible(warningVisible);
        setSessionWarningRemainingSeconds(remainingSeconds);
      },
      onTimeout: (_expiredAt, timedOutIdentity) => {
        void signOut({
          reason: 'inactivity',
          expectedIdentity: timedOutIdentity
        });
      },
      onExternalLogout: (reason, logoutIdentity) => {
        void signOut({
          reason,
          expectedIdentity: logoutIdentity
        });
      },
      onInvalidMetadata: (status, invalidIdentity) => {
        void signOut({
          reason: mapInvalidStatusToSignOutReason(status),
          expectedIdentity: invalidIdentity
        });
      }
    });

    inactivityMonitorRef.current = monitor;
    monitor.start();

    return () => {
      if (inactivityMonitorRef.current === monitor) {
        inactivityMonitorRef.current = null;
      }
      monitor.destroy();
      setSessionWarningVisible(false);
      setSessionWarningRemainingSeconds(0);
    };
  }, [
    accountStatus,
    activeSessionId,
    activeUserId,
    authorizedRole,
    isPasswordRecovery,
    signOut,
    signingOut
  ]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      authorizedRole,
      authorizedTeam,
      loading,
      signingOut,
      accountStatus,
      errorMessage,
      authLinkError,
      signOutAdvisory,
      inactivityNotice,
      inactivityNoticeTitle,
      sessionWarningVisible,
      sessionWarningRemainingSeconds,
      pendingVerificationEmail,
      setPendingVerificationEmail,
      clearAuthLinkError,
      clearSignOutAdvisory,
      clearInactivityNotice,
      clearPasswordRecovery,
      continueSession,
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
      signingOut,
      accountStatus,
      errorMessage,
      authLinkError,
      signOutAdvisory,
      inactivityNotice,
      inactivityNoticeTitle,
      sessionWarningVisible,
      sessionWarningRemainingSeconds,
      pendingVerificationEmail,
      clearAuthLinkError,
      clearSignOutAdvisory,
      clearInactivityNotice,
      clearPasswordRecovery,
      continueSession,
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
