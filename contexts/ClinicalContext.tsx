import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import {
  canManageRosterRole,
  clinicalService
} from '../services/clinicalService';
import type {
  Admission,
  AvailableConsultantRow,
  ClinicalRosterEntry,
  RotationStateSnapshot
} from '../types';
import { useAuth } from './AuthContext';

export interface ClinicalContextValue {
  admissions: Admission[];
  roster: ClinicalRosterEntry[];
  rotationState: RotationStateSnapshot | null;
  availableConsultants: AvailableConsultantRow[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  rotationError: string | null;
  rosterError: string | null;
  lastUpdatedAt: number | null;
  refreshClinicalData: (options?: { silent?: boolean }) => Promise<void>;
  clearClinicalData: () => void;
}

const ClinicalContext = createContext<ClinicalContextValue | undefined>(undefined);

export const ClinicalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    accountStatus,
    user,
    authorizedRole,
    authorizedTeam,
    verifyAuthorizationBeforeAction
  } = useAuth();

  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [roster, setRoster] = useState<ClinicalRosterEntry[]>([]);
  const [rotationState, setRotationState] = useState<RotationStateSnapshot | null>(null);
  const [availableConsultants, setAvailableConsultants] = useState<AvailableConsultantRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [rotationError, setRotationError] = useState<string | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);

  const fetchSeqRef = useRef<number>(0);
  const activeIdentityKey =
    accountStatus === 'approved_active' && user?.id && authorizedRole
      ? `${user.id}|${authorizedRole}|${authorizedTeam ?? ''}`
      : null;
  const activeIdentityRef = useRef<string | null>(activeIdentityKey);
  activeIdentityRef.current = activeIdentityKey;

  const clearClinicalData = useCallback(() => {
    fetchSeqRef.current += 1;
    setAdmissions([]);
    setRoster([]);
    setRotationState(null);
    setAvailableConsultants([]);
    setError(null);
    setRotationError(null);
    setRosterError(null);
    setLastUpdatedAt(null);
    setLoading(false);
    setRefreshing(false);
  }, []);

  const refreshClinicalData = useCallback(
    async (options?: { silent?: boolean }) => {
      const identityAtStart = activeIdentityRef.current;
      if (
        accountStatus !== 'approved_active' ||
        !user?.id ||
        !authorizedRole ||
        !identityAtStart
      ) {
        clearClinicalData();
        return;
      }

      const seq = ++fetchSeqRef.current;
      if (options?.silent) {
        setRefreshing(true);
      } else {
        setLoading((prev) => prev || lastUpdatedAt === null);
        setRefreshing(true);
      }
      setError(null);
      setRotationError(null);
      setRosterError(null);

      // Revalidate authorization before loading clinical state
      const authCheck = await verifyAuthorizationBeforeAction();
      if (seq !== fetchSeqRef.current || activeIdentityRef.current !== identityAtStart) {
        return;
      }

      if (!authCheck.authorized || !authCheck.role) {
        clearClinicalData();
        setError(authCheck.error ?? 'Authorization could not be verified.');
        return;
      }

      const effectiveRole = authCheck.role;
      const effectiveTeam = authCheck.team;
      const canManageRoster = canManageRosterRole(effectiveRole);

      const [admissionsResult, rosterResult, rotationResult, consultantsResult] =
        await Promise.allSettled([
          clinicalService.fetchAuthorizedAdmissions(effectiveRole, effectiveTeam),
          clinicalService.fetchAuthorizedRoster(),
          effectiveRole !== 'consultant'
            ? clinicalService.fetchRotationState(effectiveRole)
            : Promise.resolve(null),
          canManageRoster
            ? clinicalService.fetchAvailableConsultants(effectiveRole)
            : Promise.resolve([])
        ]);

      // Ignore stale responses if a newer refresh ran or user/role/team changed
      if (seq !== fetchSeqRef.current || activeIdentityRef.current !== identityAtStart) {
        return;
      }

      if (admissionsResult.status === 'fulfilled') {
        setAdmissions(admissionsResult.value);
      } else {
        setAdmissions([]);
        setError(
          admissionsResult.reason instanceof Error
            ? admissionsResult.reason.message
            : 'Unable to connect to Supabase to load admissions.'
        );
      }

      if (rosterResult.status === 'fulfilled') {
        setRoster(rosterResult.value);
      } else {
        setRoster([]);
        setRosterError(
          rosterResult.reason instanceof Error
            ? rosterResult.reason.message
            : 'Unable to load consultant roster.'
        );
      }

      if (effectiveRole !== 'consultant') {
        if (rotationResult.status === 'fulfilled') {
          setRotationState(rotationResult.value);
        } else {
          setRotationState(null);
          setRotationError(
            rotationResult.reason instanceof Error
              ? rotationResult.reason.message
              : 'Unable to load CTU rotation state.'
          );
        }
      } else {
        setRotationState(null);
      }

      if (canManageRoster) {
        if (consultantsResult.status === 'fulfilled') {
          setAvailableConsultants(consultantsResult.value);
        } else {
          setAvailableConsultants([]);
          setRosterError((prev) =>
            prev ??
            (consultantsResult.reason instanceof Error
              ? consultantsResult.reason.message
              : 'Unable to load available consultants.')
          );
        }
      } else {
        setAvailableConsultants([]);
      }

      if (admissionsResult.status === 'fulfilled') {
        setLastUpdatedAt(Date.now());
      }
      setLoading(false);
      setRefreshing(false);
    },
    [
      accountStatus,
      authorizedRole,
      clearClinicalData,
      lastUpdatedAt,
      user?.id,
      verifyAuthorizationBeforeAction
    ]
  );

  // Immediately clear clinical state & re-fetch whenever identity, role, or consultant team changes
  useEffect(() => {
    if (!activeIdentityKey) {
      clearClinicalData();
      return;
    }

    setAdmissions([]);
    setRoster([]);
    setRotationState(null);
    setAvailableConsultants([]);
    setError(null);
    setRotationError(null);
    setRosterError(null);
    setLastUpdatedAt(null);
    setLoading(true);

    void refreshClinicalData({ silent: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdentityKey]);

  // Refresh on window focus and visibility restoration (with throttle to prevent bursts)
  const lastFocusRefreshRef = useRef<number>(0);
  useEffect(() => {
    if (!activeIdentityKey) return;

    const triggerFocusRefresh = () => {
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < 2500) return;
      lastFocusRefreshRef.current = now;
      void refreshClinicalData({ silent: true });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerFocusRefresh();
      }
    };

    window.addEventListener('focus', triggerFocusRefresh);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('focus', triggerFocusRefresh);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [activeIdentityKey, refreshClinicalData]);

  const value = useMemo<ClinicalContextValue>(
    () => ({
      admissions,
      roster,
      rotationState,
      availableConsultants,
      loading,
      refreshing,
      error,
      rotationError,
      rosterError,
      lastUpdatedAt,
      refreshClinicalData,
      clearClinicalData
    }),
    [
      admissions,
      roster,
      rotationState,
      availableConsultants,
      loading,
      refreshing,
      error,
      rotationError,
      rosterError,
      lastUpdatedAt,
      refreshClinicalData,
      clearClinicalData
    ]
  );

  return <ClinicalContext.Provider value={value}>{children}</ClinicalContext.Provider>;
};

export const useClinical = (): ClinicalContextValue => {
  const ctx = useContext(ClinicalContext);
  if (!ctx) {
    throw new Error('useClinical must be used within a ClinicalProvider.');
  }
  return ctx;
};
