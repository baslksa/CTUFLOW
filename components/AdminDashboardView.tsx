import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CTU_ORDER,
  DB_TEAM_CODES,
  mapDbTeamToFrontend
} from '../constants';
import { useAuth } from '../contexts/AuthContext';
import { useClinical } from '../contexts/ClinicalContext';
import {
  UncertainAdminMutationError,
  adminService,
  isAdminRole,
  isMegaAdminRole
} from '../services/adminService';
import { formatRoleLabel } from '../services/authService';
import {
  RIYADH_TIMEZONE,
  buildReportCsvContent,
  buildReportCsvFilename,
  computeTeamGrandTotals,
  generateAdmissionReportExcelBuffer,
  getReportPresetDateRange,
  normalizeReportTeams,
  triggerBrowserFileDownload,
  validateReportDateRange
} from '../services/reportService';
import {
  CTUTeam,
  type AdminTab,
  type AdmissionReportResponse,
  type AdmissionReportTeamEntry,
  type AuditLogRow,
  type DbTeamCode,
  type ProfileRow,
  type RegistrationRequestRow,
  type ReportPeriodPreset,
  type SelfRegistrationRole,
  type UserRole
} from '../types';

const formatRiyadhTimestamp = (value: string | null | undefined): string => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '-';
  return parsed.toLocaleString('en-US', {
    timeZone: RIYADH_TIMEZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const TEAM_DROPDOWN_OPTIONS: Array<{ value: DbTeamCode; label: string }> = [
  { value: 'A', label: 'CTU-A' },
  { value: 'B', label: 'CTU-B' },
  { value: 'C', label: 'CTU-C' },
  { value: 'D', label: 'CTU-D' },
  { value: 'E', label: 'CTU-E' },
  { value: 'CDU', label: 'CDU' }
];

const APPROVAL_ROLE_OPTIONS: Array<{ value: SelfRegistrationRole; label: string }> = [
  { value: 'resident', label: 'Resident' },
  { value: 'specialist', label: 'Specialist' },
  { value: 'consultant', label: 'Consultant' }
];

const MEGA_ADMIN_ASSIGNABLE_ROLES: Array<{ value: Exclude<UserRole, 'mega_admin'>; label: string }> = [
  { value: 'admin', label: 'Admin' },
  { value: 'consultant', label: 'Consultant' },
  { value: 'specialist', label: 'Specialist' },
  { value: 'resident', label: 'Resident' }
];

const TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'approvals', label: 'Registration Approvals' },
  { id: 'accounts', label: 'Account Management' },
  { id: 'rotation', label: 'CTU Rotation' },
  { id: 'reports', label: 'Admission Reports' },
  { id: 'audit_logs', label: 'Audit Logs' }
];

const AdminDashboardView: React.FC = () => {
  const { user, profile, authorizedRole, verifyAuthorizationBeforeAction } = useAuth();
  const {
    roster,
    rosterError,
    rotationState,
    rotationError,
    refreshClinicalData
  } = useClinical();

  const isAdmin = isAdminRole(authorizedRole);
  const isMegaAdmin = isMegaAdminRole(authorizedRole);

  const [activeTab, setActiveTab] = useState<AdminTab>('approvals');

  // Admin datasets (strictly isolated and cleared on identity/role change)
  const [requests, setRequests] = useState<RegistrationRequestRow[]>([]);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [report, setReport] = useState<AdmissionReportResponse | null>(null);

  const [loadingAdminData, setLoadingAdminData] = useState<boolean>(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [uncertainWarning, setUncertainWarning] = useState<string | null>(null);

  // Registration Approval state
  const [approvalSelections, setApprovalSelections] = useState<
    Record<string, { role: SelfRegistrationRole; team: DbTeamCode | '' }>
  >({});
  const [pendingDecision, setPendingDecision] = useState<{
    userId: string;
    approve: boolean;
  } | null>(null);
  const [submittingApproval, setSubmittingApproval] = useState<boolean>(false);

  // Account Management state
  const [accountSearch, setAccountSearch] = useState('');
  const [accountActionDraft, setAccountActionDraft] = useState<
    | { type: 'status'; profile: ProfileRow; activate: boolean }
    | { type: 'role'; profile: ProfileRow; newRole: Exclude<UserRole, 'mega_admin'> }
    | null
  >(null);
  const [accountActionReason, setAccountActionReason] = useState('');
  const [submittingAccountAction, setSubmittingAccountAction] = useState<boolean>(false);

  // Rotation Reset state
  const [resetTargetTeam, setResetTargetTeam] = useState<CTUTeam>(CTUTeam.A);
  const [resetReason, setResetReason] = useState('');
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [submittingReset, setSubmittingReset] = useState(false);

  // Reports state (Sunday–Saturday calendar weeks in Asia/Riyadh)
  const [reportPreset, setReportPreset] = useState<ReportPeriodPreset>('this_week');
  const [reportStartDate, setReportStartDate] = useState<string>(
    () => getReportPresetDateRange('this_week').startDate
  );
  const [reportEndDate, setReportEndDate] = useState<string>(
    () => getReportPresetDateRange('this_week').endDate
  );
  const [loadingReport, setLoadingReport] = useState<boolean>(false);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);

  // Audit logs UI state
  const [auditFilter, setAuditFilter] = useState('');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  const fetchSeqRef = useRef<number>(0);
  const reportSeqRef = useRef<number>(0);
  const identityKey = isAdmin && user?.id ? `${user.id}|${authorizedRole}` : null;
  const identityRef = useRef<string | null>(identityKey);
  identityRef.current = identityKey;

  const clearAdminState = useCallback(() => {
    fetchSeqRef.current += 1;
    reportSeqRef.current += 1;
    setRequests([]);
    setProfiles([]);
    setAuditLogs([]);
    setReport(null);
    setAdminError(null);
    setActionSuccess(null);
    setActionError(null);
    setUncertainWarning(null);
    setApprovalSelections({});
    setPendingDecision(null);
    setAccountActionDraft(null);
    setAccountActionReason('');
    setConfirmingReset(false);
    setResetReason('');
    setExpandedAuditId(null);
    setLoadingAdminData(false);
    setLoadingReport(false);
    setExportingExcel(false);
  }, []);

  const loadAdminOverviewData = useCallback(async () => {
    const startIdentity = identityRef.current;
    if (!startIdentity) {
      clearAdminState();
      return;
    }

    const seq = ++fetchSeqRef.current;
    setLoadingAdminData(true);
    setAdminError(null);

    const authCheck = await verifyAuthorizationBeforeAction();
    if (seq !== fetchSeqRef.current || identityRef.current !== startIdentity) {
      return;
    }

    if (!authCheck.authorized || !isAdminRole(authCheck.role)) {
      clearAdminState();
      setAdminError(authCheck.error ?? 'Administrator authorization could not be verified.');
      return;
    }

    const [reqRes, profRes, auditRes] = await Promise.allSettled([
      adminService.fetchRegistrationRequests(),
      adminService.fetchProfiles(),
      adminService.fetchAuditLogs(100)
    ]);

    if (seq !== fetchSeqRef.current || identityRef.current !== startIdentity) {
      return;
    }

    const errors: string[] = [];

    if (reqRes.status === 'fulfilled') {
      setRequests(reqRes.value);
      setApprovalSelections((prev) => {
        const next: Record<string, { role: SelfRegistrationRole; team: DbTeamCode | '' }> = {};
        for (const req of reqRes.value) {
          next[req.user_id] = prev[req.user_id] ?? {
            role: req.requested_role,
            team: req.requested_role === 'consultant' ? req.requested_team ?? '' : ''
          };
        }
        return next;
      });
    } else {
      setRequests([]);
      errors.push(
        reqRes.reason instanceof Error ? reqRes.reason.message : 'Failed to load registration requests.'
      );
    }

    if (profRes.status === 'fulfilled') {
      setProfiles(profRes.value);
    } else {
      setProfiles([]);
      errors.push(
        profRes.reason instanceof Error ? profRes.reason.message : 'Failed to load accounts.'
      );
    }

    if (auditRes.status === 'fulfilled') {
      setAuditLogs(auditRes.value);
    } else {
      setAuditLogs([]);
      errors.push(
        auditRes.reason instanceof Error ? auditRes.reason.message : 'Failed to load audit logs.'
      );
    }

    if (errors.length > 0) {
      setAdminError(errors.join(' '));
    }

    setLoadingAdminData(false);
  }, [clearAdminState, verifyAuthorizationBeforeAction]);

  // Clear state and load fresh admin datasets whenever identity or role changes
  useEffect(() => {
    if (!identityKey) {
      clearAdminState();
      return;
    }
    clearAdminState();
    void loadAdminOverviewData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identityKey]);

  const rosterByDbTeam = useMemo(() => {
    const map = new Map<DbTeamCode, { userId: string | null; name: string | null }>();
    for (const entry of roster) {
      map.set(entry.dbTeam, {
        userId: entry.consultantUserId,
        name: entry.consultantName
      });
    }
    return map;
  }, [roster]);

  const dateValidationError = useMemo(
    () => validateReportDateRange(reportStartDate, reportEndDate),
    [reportStartDate, reportEndDate]
  );

  const reportMatchesSelection = Boolean(
    report && report.start_date === reportStartDate && report.end_date === reportEndDate
  );

  const canExportReport = Boolean(
    isAdmin &&
      identityKey &&
      report &&
      !loadingReport &&
      !exportingExcel &&
      !dateValidationError &&
      reportMatchesSelection
  );

  const runReport = useCallback(
    async (startDate: string, endDate: string) => {
      const startIdentity = identityRef.current;
      if (!startIdentity) return;

      const validationMsg = validateReportDateRange(startDate, endDate);
      if (validationMsg) {
        setActionError(validationMsg);
        return;
      }

      const reportSeq = ++reportSeqRef.current;
      setLoadingReport(true);
      setActionError(null);

      try {
        const authCheck = await verifyAuthorizationBeforeAction();
        if (reportSeq !== reportSeqRef.current || identityRef.current !== startIdentity) return;
        if (!authCheck.authorized || !isAdminRole(authCheck.role)) {
          setReport(null);
          setActionError(authCheck.error ?? 'Administrator privileges required for reports.');
          return;
        }

        const result = await adminService.getAdmissionReport(startDate, endDate);
        if (reportSeq !== reportSeqRef.current || identityRef.current !== startIdentity) return;
        setReport(result);
      } catch (err) {
        if (reportSeq !== reportSeqRef.current || identityRef.current !== startIdentity) return;
        setReport(null);
        setActionError(err instanceof Error ? err.message : 'Failed to generate admission report.');
      } finally {
        if (reportSeq === reportSeqRef.current && identityRef.current === startIdentity) {
          setLoadingReport(false);
        }
      }
    },
    [verifyAuthorizationBeforeAction]
  );

  // Auto-load initial report when opening Reports tab for the first time
  useEffect(() => {
    if (
      activeTab === 'reports' &&
      !report &&
      !loadingReport &&
      !dateValidationError &&
      identityKey
    ) {
      void runReport(reportStartDate, reportEndDate);
    }
  }, [
    activeTab,
    dateValidationError,
    identityKey,
    loadingReport,
    report,
    reportEndDate,
    reportStartDate,
    runReport
  ]);

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto py-12">
        <div className="bg-white border border-red-200 rounded-3xl shadow-xl p-8 text-center space-y-3">
          <span className="inline-flex px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] bg-red-50 text-red-700 border border-red-200">
            Access Denied
          </span>
          <h2 className="text-2xl font-black text-slate-900">
            Administrator Privileges Required
          </h2>
          <p className="text-sm text-slate-600">
            This dashboard is restricted to authorized Admin and Mega Admin accounts.
          </p>
        </div>
      </div>
    );
  }

  const clearFeedbackBanners = () => {
    setActionSuccess(null);
    setActionError(null);
    setUncertainWarning(null);
  };

  // --- Registration Approval Handlers ---
  const handleConfirmRegistrationDecision = async (req: RegistrationRequestRow, approve: boolean) => {
    if (submittingApproval) return;
    clearFeedbackBanners();

    const selection = approvalSelections[req.user_id] ?? {
      role: req.requested_role,
      team: req.requested_team ?? ''
    };

    if (approve && !req.email_verified) {
      setActionError('Email verification must be completed before this account can be approved.');
      setPendingDecision(null);
      return;
    }

    if (approve && selection.role === 'consultant') {
      if (!selection.team) {
        setActionError('A CTU or CDU team assignment is required to approve a Consultant.');
        setPendingDecision(null);
        return;
      }
      if (rosterError) {
        setActionError('Cannot verify team availability because the consultant roster failed to load.');
        setPendingDecision(null);
        return;
      }
      const occupant = rosterByDbTeam.get(selection.team);
      if (occupant?.userId && occupant.userId !== req.user_id) {
        setActionError(
          `Team ${mapDbTeamToFrontend(selection.team)} is currently occupied by ${
            occupant.name ?? 'another consultant'
          }. Reassign or clear that team first.`
        );
        setPendingDecision(null);
        return;
      }
    }

    setSubmittingApproval(true);
    try {
      const authCheck = await verifyAuthorizationBeforeAction();
      if (!authCheck.authorized || !isAdminRole(authCheck.role)) {
        setActionError(authCheck.error ?? 'Administrator privileges required.');
        setPendingDecision(null);
        return;
      }

      const message = await adminService.reviewRegistration({
        userId: req.user_id,
        approve,
        approvedRole: approve ? selection.role : null,
        approvedTeam: approve && selection.role === 'consultant' ? (selection.team as DbTeamCode) : null
      });

      setActionSuccess(message);
      setPendingDecision(null);
      await Promise.all([loadAdminOverviewData(), refreshClinicalData({ silent: true })]);
    } catch (err) {
      if (err instanceof UncertainAdminMutationError) {
        setUncertainWarning(err.message);
        setPendingDecision(null);
        void loadAdminOverviewData();
        void refreshClinicalData({ silent: true });
      } else {
        setActionError(err instanceof Error ? err.message : 'Unable to process registration.');
      }
    } finally {
      setSubmittingApproval(false);
    }
  };

  // --- Account Management Handlers ---
  const canManageTargetStatus = (target: ProfileRow): boolean => {
    if (!user?.id || target.id === user.id) return false;
    if (target.role === 'mega_admin') return false;
    if (target.approval_status !== 'approved' && target.approval_status !== 'suspended') {
      return false;
    }
    if (isMegaAdmin) return true;
    // Standard Admin cannot suspend/reactivate another Admin or Mega Admin
    return target.role !== 'admin';
  };

  const canManageTargetRole = (target: ProfileRow): boolean => {
    if (!isMegaAdmin) return false;
    if (!user?.id || target.id === user.id) return false;
    if (target.role === 'mega_admin') return false;
    if (target.approval_status !== 'approved' && target.approval_status !== 'suspended') {
      return false;
    }
    return true;
  };

  const handleConfirmAccountAction = async () => {
    if (!accountActionDraft || submittingAccountAction) return;
    clearFeedbackBanners();

    if (!accountActionReason.trim()) {
      setActionError('A reason is required for this account action.');
      return;
    }

    setSubmittingAccountAction(true);
    try {
      const authCheck = await verifyAuthorizationBeforeAction();
      if (!authCheck.authorized || !isAdminRole(authCheck.role)) {
        setActionError(authCheck.error ?? 'Administrator privileges required.');
        return;
      }

      if (accountActionDraft.type === 'role') {
        if (!isMegaAdminRole(authCheck.role)) {
          setActionError('Only Mega Admin may promote or demote administrators.');
          return;
        }
        const message = await adminService.manageAdminRole({
          userId: accountActionDraft.profile.id,
          newRole: accountActionDraft.newRole,
          reason: accountActionReason.trim()
        });
        setActionSuccess(message);
      } else {
        const message = await adminService.manageAccountStatus({
          userId: accountActionDraft.profile.id,
          activate: accountActionDraft.activate,
          reason: accountActionReason.trim()
        });
        setActionSuccess(message);
      }

      setAccountActionDraft(null);
      setAccountActionReason('');
      await Promise.all([loadAdminOverviewData(), refreshClinicalData({ silent: true })]);
    } catch (err) {
      if (err instanceof UncertainAdminMutationError) {
        setUncertainWarning(err.message);
        setAccountActionDraft(null);
        void loadAdminOverviewData();
        void refreshClinicalData({ silent: true });
      } else {
        setActionError(err instanceof Error ? err.message : 'Unable to update account.');
      }
    } finally {
      setSubmittingAccountAction(false);
    }
  };

  // --- Rotation Reset Handler ---
  const handleConfirmRotationReset = async () => {
    if (submittingReset) return;
    clearFeedbackBanners();

    if (!resetReason.trim()) {
      setActionError('A reason is required to reset the CTU rotation.');
      return;
    }

    setSubmittingReset(true);
    try {
      const authCheck = await verifyAuthorizationBeforeAction();
      if (!authCheck.authorized || !isAdminRole(authCheck.role)) {
        setActionError(authCheck.error ?? 'Administrator privileges required.');
        return;
      }

      const message = await adminService.resetCtuRotation({
        nextTeam: resetTargetTeam,
        reason: resetReason.trim()
      });

      setActionSuccess(message);
      setResetReason('');
      setConfirmingReset(false);
      await Promise.all([loadAdminOverviewData(), refreshClinicalData({ silent: true })]);
    } catch (err) {
      if (err instanceof UncertainAdminMutationError) {
        setUncertainWarning(err.message);
        setConfirmingReset(false);
        void loadAdminOverviewData();
        void refreshClinicalData({ silent: true });
      } else {
        setActionError(err instanceof Error ? err.message : 'Unable to reset CTU rotation.');
        setConfirmingReset(false);
      }
    } finally {
      setSubmittingReset(false);
    }
  };

  // --- Reports Presets & Exports ---
  const applyReportPreset = (preset: ReportPeriodPreset) => {
    clearFeedbackBanners();
    setReportPreset(preset);
    if (preset === 'custom') {
      return;
    }
    const { startDate, endDate } = getReportPresetDateRange(preset);
    setReportStartDate(startDate);
    setReportEndDate(endDate);
    void runReport(startDate, endDate);
  };

  const normalizedReportTeams: AdmissionReportTeamEntry[] = useMemo(() => {
    if (!report) return [];
    return normalizeReportTeams(report);
  }, [report]);

  const reportGrandTotals = useMemo(
    () => computeTeamGrandTotals(normalizedReportTeams),
    [normalizedReportTeams]
  );

  const generatedByLabel = profile?.full_name ?? user?.email ?? 'Administrator';

  const handleExportCsv = async () => {
    if (!canExportReport || !report) return;
    const startIdentity = identityRef.current;
    clearFeedbackBanners();

    try {
      const authCheck = await verifyAuthorizationBeforeAction();
      if (identityRef.current !== startIdentity) return;
      if (!authCheck.authorized || !isAdminRole(authCheck.role)) {
        setActionError(authCheck.error ?? 'Administrator privileges required to export reports.');
        return;
      }

      const csvContent = buildReportCsvContent({
        report,
        authorizedRole: authCheck.role,
        selectedStartDate: reportStartDate,
        selectedEndDate: reportEndDate,
        generatedBy: generatedByLabel
      });

      triggerBrowserFileDownload(
        csvContent,
        'text/csv;charset=utf-8;',
        buildReportCsvFilename(report.start_date, report.end_date)
      );
    } catch (err) {
      if (identityRef.current !== startIdentity) return;
      setActionError(err instanceof Error ? err.message : 'Unable to export CSV report.');
    }
  };

  const handleExportExcel = async () => {
    if (!canExportReport || !report) return;
    const startIdentity = identityRef.current;
    clearFeedbackBanners();
    setExportingExcel(true);

    try {
      const authCheck = await verifyAuthorizationBeforeAction();
      if (identityRef.current !== startIdentity) return;
      if (!authCheck.authorized || !isAdminRole(authCheck.role)) {
        setActionError(authCheck.error ?? 'Administrator privileges required to export Excel reports.');
        return;
      }

      const { buffer, filename } = await generateAdmissionReportExcelBuffer({
        report,
        authorizedRole: authCheck.role,
        selectedStartDate: reportStartDate,
        selectedEndDate: reportEndDate,
        generatedBy: generatedByLabel
      });

      if (identityRef.current !== startIdentity) return;

      triggerBrowserFileDownload(
        buffer,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename
      );
    } catch (err) {
      if (identityRef.current !== startIdentity) return;
      setActionError(err instanceof Error ? err.message : 'Unable to export Excel workbook.');
    } finally {
      if (identityRef.current === startIdentity) {
        setExportingExcel(false);
      }
    }
  };

  // --- Filtered Lists ---
  const filteredProfiles = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        p.full_name.toLowerCase().includes(q) ||
        p.role.toLowerCase().includes(q) ||
        p.approval_status.toLowerCase().includes(q)
    );
  }, [accountSearch, profiles]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        log.actor_name.toLowerCase().includes(q) ||
        log.actor_role.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.entity_type.toLowerCase().includes(q) ||
        (log.entity_id ?? '').toLowerCase().includes(q)
    );
  }, [auditFilter, auditLogs]);

  return (
    <div className="max-w-6xl mx-auto py-4 space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="inline-flex px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] bg-slate-900 text-white">
              {isMegaAdmin ? 'Mega Admin Console' : 'Admin Console'}
            </span>
          </div>
          <h2 className="mt-2 text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
            Administrative Dashboard
          </h2>
          <p className="text-xs font-medium text-slate-500 mt-1">
            Physician approvals, account governance, rotation overrides, reports, and audit logs.
          </p>
        </div>

        <button
          type="button"
          disabled={loadingAdminData}
          onClick={() => void loadAdminOverviewData()}
          className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 border border-slate-200 hover:border-emerald-200 transition-all self-start sm:self-auto disabled:opacity-50"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className={`h-4 w-4 ${loadingAdminData ? 'animate-spin text-emerald-600' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          <span>{loadingAdminData ? 'Refreshing...' : 'Refresh All'}</span>
        </button>
      </div>

      {/* Feedback Banners */}
      {adminError && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm font-bold text-red-700">{adminError}</p>
          <button
            type="button"
            onClick={() => void loadAdminOverviewData()}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider self-start sm:self-auto"
          >
            Retry
          </button>
        </div>
      )}

      {uncertainWarning && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-sm font-semibold text-amber-900">
          {uncertainWarning}
        </div>
      )}

      {actionError && (
        <div className="p-4 bg-red-50 border border-red-100 rounded-2xl text-sm font-bold text-red-700">
          {actionError}
        </div>
      )}

      {actionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-sm font-bold text-emerald-900">
          {actionSuccess}
        </div>
      )}

      {/* Tab Navigation */}
      <div className="bg-white border border-slate-200 rounded-2xl p-1.5 shadow-sm flex flex-wrap gap-1.5">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                clearFeedbackBanners();
              }}
              className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                isActive
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === 'approvals' && requests.length > 0 && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    isActive
                      ? 'bg-emerald-500 text-white'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {requests.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Registration Approvals */}
      {activeTab === 'approvals' && (
        <section className="bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/40 overflow-hidden">
          <div className="p-6 bg-slate-50/60 border-b border-slate-200">
            <h3 className="text-lg font-black text-slate-900">Pending Registration Requests</h3>
            <p className="text-xs text-slate-500 mt-1">
              Verify applicant details before granting clinical access. Unverified emails and occupied consultant teams cannot be approved.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {loadingAdminData && requests.length === 0 ? (
              <div className="p-12 text-center text-xs font-bold uppercase tracking-widest text-slate-400">
                Loading pending requests...
              </div>
            ) : requests.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <p className="text-xs font-black uppercase tracking-widest text-slate-400">
                  No Pending Registration Requests
                </p>
                <p className="text-xs text-slate-400">
                  New physician self-registrations will appear here for review.
                </p>
              </div>
            ) : (
              requests.map((req) => {
                const selection = approvalSelections[req.user_id] ?? {
                  role: req.requested_role,
                  team: req.requested_team ?? ''
                };
                const occupant =
                  selection.role === 'consultant' && selection.team
                    ? rosterByDbTeam.get(selection.team)
                    : undefined;
                const hasTeamConflict = Boolean(
                  selection.role === 'consultant' &&
                    selection.team &&
                    occupant?.userId &&
                    occupant.userId !== req.user_id
                );
                const rosterBlocked = selection.role === 'consultant' && Boolean(rosterError);
                const canApprove =
                  req.email_verified &&
                  !hasTeamConflict &&
                  !rosterBlocked &&
                  (selection.role !== 'consultant' || Boolean(selection.team));
                const isConfirmingThis = pendingDecision?.userId === req.user_id;

                return (
                  <div key={req.user_id} className="p-6 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-base font-black text-slate-900">{req.full_name}</h4>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${
                              req.email_verified
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-red-50 text-red-700 border-red-200'
                            }`}
                          >
                            {req.email_verified ? 'Email Verified' : 'Email Unverified'}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-600">{req.email}</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                          <span>
                            Requested Role:{' '}
                            <strong className="text-slate-800">
                              {formatRoleLabel(req.requested_role)}
                            </strong>
                          </span>
                          {req.requested_team && (
                            <span>
                              Requested Team:{' '}
                              <strong className="text-slate-800">
                                {mapDbTeamToFrontend(req.requested_team)}
                              </strong>
                            </span>
                          )}
                          <span>Registered: {formatRiyadhTimestamp(req.registered_at)}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <select
                          aria-label={`Approved role for ${req.full_name}`}
                          value={selection.role}
                          disabled={submittingApproval}
                          onChange={(e) => {
                            const nextRole = e.target.value as SelfRegistrationRole;
                            setApprovalSelections((prev) => ({
                              ...prev,
                              [req.user_id]: {
                                role: nextRole,
                                team:
                                  nextRole === 'consultant'
                                    ? prev[req.user_id]?.team || req.requested_team || ''
                                    : ''
                              }
                            }));
                            setPendingDecision(null);
                          }}
                          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                        >
                          {APPROVAL_ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>

                        {selection.role === 'consultant' && (
                          <select
                            aria-label={`Approved team for ${req.full_name}`}
                            value={selection.team}
                            disabled={submittingApproval}
                            onChange={(e) => {
                              const nextTeam = e.target.value as DbTeamCode | '';
                              setApprovalSelections((prev) => ({
                                ...prev,
                                [req.user_id]: {
                                  ...selection,
                                  team: nextTeam
                                }
                              }));
                              setPendingDecision(null);
                            }}
                            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                          >
                            <option value="">Select CTU / CDU</option>
                            {TEAM_DROPDOWN_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        )}

                        {!isConfirmingThis && (
                          <>
                            <button
                              type="button"
                              disabled={!canApprove || submittingApproval}
                              onClick={() =>
                                setPendingDecision({ userId: req.user_id, approve: true })
                              }
                              className="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={submittingApproval}
                              onClick={() =>
                                setPendingDecision({ userId: req.user_id, approve: false })
                              }
                              className="px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 transition-all disabled:opacity-40"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {!req.email_verified && (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-900">
                        Approval disabled: email verification has not been completed for this applicant.
                      </div>
                    )}

                    {rosterBlocked && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700">
                        Approval disabled: unable to verify consultant roster availability.
                      </div>
                    )}

                    {hasTeamConflict && selection.team && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700">
                        Team conflict: {mapDbTeamToFrontend(selection.team)} is currently occupied by{' '}
                        {occupant?.name ?? 'another consultant'}. Unassign or reassign that team in the Consultant Roster before approving.
                      </div>
                    )}

                    {isConfirmingThis && pendingDecision && (
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-xs font-bold text-slate-800">
                          {pendingDecision.approve
                            ? `Confirm approving ${req.full_name} as ${formatRoleLabel(selection.role)}${
                                selection.role === 'consultant' && selection.team
                                  ? ` (${mapDbTeamToFrontend(selection.team)})`
                                  : ''
                              }?`
                            : `Confirm rejecting registration for ${req.full_name}?`}
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={submittingApproval}
                            onClick={() => setPendingDecision(null)}
                            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-600"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={submittingApproval}
                            onClick={() =>
                              void handleConfirmRegistrationDecision(req, pendingDecision.approve)
                            }
                            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider text-white ${
                              pendingDecision.approve
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : 'bg-red-600 hover:bg-red-700'
                            } disabled:opacity-50`}
                          >
                            {submittingApproval
                              ? 'Processing...'
                              : pendingDecision.approve
                              ? 'Confirm Approval'
                              : 'Confirm Rejection'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* Tab 2: Account Management */}
      {activeTab === 'accounts' && (
        <section className="space-y-6">
          {accountActionDraft && (
            <div className="bg-white border-2 border-slate-900 rounded-3xl shadow-xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="inline-flex px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
                    Confirmation Required
                  </span>
                  <h4 className="mt-2 text-lg font-black text-slate-900">
                    {accountActionDraft.type === 'role'
                      ? `Change Role for ${accountActionDraft.profile.full_name}`
                      : accountActionDraft.activate
                      ? `Reactivate ${accountActionDraft.profile.full_name}`
                      : `Suspend ${accountActionDraft.profile.full_name}`}
                  </h4>
                  <p className="text-xs text-slate-600 mt-1">
                    {accountActionDraft.type === 'role'
                      ? `New role: ${formatRoleLabel(accountActionDraft.newRole)}. (If changing to Consultant, assign a team in the Consultant Roster afterward.)`
                      : accountActionDraft.activate
                      ? 'This account will regain clinical access according to its role.'
                      : 'This account will immediately lose clinical access.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submittingAccountAction}
                  onClick={() => {
                    setAccountActionDraft(null);
                    setAccountActionReason('');
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="account-action-reason"
                  className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1"
                >
                  Reason (Required for Audit Log)
                </label>
                <textarea
                  id="account-action-reason"
                  rows={2}
                  value={accountActionReason}
                  onChange={(e) => setAccountActionReason(e.target.value)}
                  placeholder="Enter administrative justification..."
                  disabled={submittingAccountAction}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 resize-none"
                />
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  disabled={submittingAccountAction}
                  onClick={() => {
                    setAccountActionDraft(null);
                    setAccountActionReason('');
                  }}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider bg-slate-100 text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submittingAccountAction || !accountActionReason.trim()}
                  onClick={() => void handleConfirmAccountAction()}
                  className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-50"
                >
                  {submittingAccountAction ? 'Applying...' : 'Confirm Action'}
                </button>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/40 overflow-hidden">
            <div className="p-6 bg-slate-50/60 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900">Physician &amp; Admin Accounts</h3>
                <p className="text-xs text-slate-500 mt-1">
                  {isMegaAdmin
                    ? 'Manage account status and promote or demote eligible administrators.'
                    : 'Manage eligible physician account status. Admin promotion/demotion is restricted to Mega Admin.'}
                </p>
              </div>
              <input
                type="text"
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
                placeholder="Filter by name, role, status..."
                className="w-full sm:w-64 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:border-emerald-400"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-400 text-[10px] uppercase tracking-[0.2em] font-black">
                    <th className="px-6 py-3.5 border-b border-slate-100">Name</th>
                    <th className="px-6 py-3.5 border-b border-slate-100">Role</th>
                    <th className="px-6 py-3.5 border-b border-slate-100">Status</th>
                    <th className="px-6 py-3.5 border-b border-slate-100">Created</th>
                    <th className="px-6 py-3.5 border-b border-slate-100 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProfiles.map((p) => {
                    const isSelf = p.id === user?.id;
                    const allowStatus = canManageTargetStatus(p);
                    const allowRole = canManageTargetRole(p);
                    const isCurrentlyActive = p.approval_status === 'approved' && p.is_active;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/50">
                        <td className="px-6 py-4">
                          <div className="text-sm font-bold text-slate-900">
                            {p.full_name}
                            {isSelf && (
                              <span className="ml-2 px-2 py-0.5 rounded text-[10px] font-black bg-slate-100 text-slate-600">
                                You
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-xs font-extrabold text-slate-700">
                          {formatRoleLabel(p.role)}
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${
                              isCurrentlyActive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : p.approval_status === 'suspended' || !p.is_active
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : p.approval_status === 'pending'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {isCurrentlyActive
                              ? 'Active'
                              : p.approval_status === 'approved' && !p.is_active
                              ? 'Suspended'
                              : p.approval_status}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-xs font-medium text-slate-500">
                          {formatRiyadhTimestamp(p.created_at)}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            {allowStatus && (
                              <button
                                type="button"
                                onClick={() => {
                                  clearFeedbackBanners();
                                  setAccountActionReason('');
                                  setAccountActionDraft({
                                    type: 'status',
                                    profile: p,
                                    activate: !isCurrentlyActive
                                  });
                                }}
                                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                                  isCurrentlyActive
                                    ? 'bg-red-50 hover:bg-red-100 text-red-700 border-red-200'
                                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                }`}
                              >
                                {isCurrentlyActive ? 'Suspend' : 'Reactivate'}
                              </button>
                            )}

                            {allowRole && (
                              <select
                                aria-label={`Change role for ${p.full_name}`}
                                value={p.role}
                                onChange={(e) => {
                                  const nextRole = e.target.value as Exclude<UserRole, 'mega_admin'>;
                                  if (nextRole === p.role) return;
                                  clearFeedbackBanners();
                                  setAccountActionReason('');
                                  setAccountActionDraft({
                                    type: 'role',
                                    profile: p,
                                    newRole: nextRole
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-50 border border-slate-200 text-slate-800"
                              >
                                {MEGA_ADMIN_ASSIGNABLE_ROLES.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            )}

                            {!allowStatus && !allowRole && (
                              <span className="text-[11px] font-semibold text-slate-400">
                                {isSelf
                                  ? 'Protected (Self)'
                                  : p.role === 'mega_admin'
                                  ? 'Protected (Mega Admin)'
                                  : p.role === 'admin' && !isMegaAdmin
                                  ? 'Mega Admin Only'
                                  : 'Review in Approvals'}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Tab 3: CTU Rotation Reset */}
      {activeTab === 'rotation' && (
        <section className="max-w-2xl bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/40 p-6 sm:p-8 space-y-6">
          <div>
            <h3 className="text-lg font-black text-slate-900">CTU Rotation Override</h3>
            <p className="text-xs text-slate-500 mt-1">
              Set the authoritative next routine admission team (CTU-A through CTU-E). Requires a documented reason and confirmation.
            </p>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Current Authoritative Next Team
            </span>
            {rotationError ? (
              <span className="text-xs font-bold text-red-600">Rotation state unavailable</span>
            ) : (
              <span className="text-lg font-black text-emerald-700">
                {rotationState?.nextTeam ?? 'Loading...'}
              </span>
            )}
          </div>

          {!confirmingReset ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="reset-next-team"
                  className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1"
                >
                  Select Next Routine Team
                </label>
                <select
                  id="reset-next-team"
                  value={resetTargetTeam}
                  onChange={(e) => setResetTargetTeam(e.target.value as CTUTeam)}
                  className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-xl font-bold text-slate-800"
                >
                  {CTU_ORDER.map((team) => (
                    <option key={team} value={team}>
                      {team}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reset-reason"
                  className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1"
                >
                  Reset Reason (Required for Audit Log)
                </label>
                <textarea
                  id="reset-reason"
                  rows={3}
                  value={resetReason}
                  onChange={(e) => setResetReason(e.target.value)}
                  placeholder="Explain why the routine CTU rotation is being reset..."
                  className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-xl text-sm font-medium text-slate-800 resize-none"
                />
              </div>

              <button
                type="button"
                disabled={!resetReason.trim() || submittingReset}
                onClick={() => {
                  clearFeedbackBanners();
                  setConfirmingReset(true);
                }}
                className="px-6 py-3 rounded-xl text-xs font-black uppercase tracking-wider bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-50"
              >
                Review Rotation Reset
              </button>
            </div>
          ) : (
            <div className="p-5 bg-amber-50 border border-amber-200 rounded-2xl space-y-4">
              <p className="text-xs font-black uppercase tracking-wider text-amber-800">
                Confirm CTU Rotation Reset
              </p>
              <p className="text-sm font-semibold text-amber-950">
                Update next routine CTU from{' '}
                <strong>{rotationState?.nextTeam ?? 'Current'}</strong> to{' '}
                <strong>{resetTargetTeam}</strong>?
              </p>
              <p className="text-xs text-amber-900">
                Reason: <span className="font-semibold">{resetReason.trim()}</span>
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={submittingReset}
                  onClick={() => setConfirmingReset(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold bg-white border border-amber-300 text-amber-900"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={submittingReset}
                  onClick={() => void handleConfirmRotationReset()}
                  className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider bg-amber-700 hover:bg-amber-800 text-white disabled:opacity-50"
                >
                  {submittingReset ? 'Resetting...' : 'Confirm Rotation Reset'}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Tab 4: Admission Reports */}
      {activeTab === 'reports' && (
        <section className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-3xl shadow-sm p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900">Admission Reports</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Evaluated in <span className="font-bold text-slate-700">Asia/Riyadh</span> timezone. Calendar weeks run Sunday to Saturday.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'this_week', label: 'This Week' },
                    { id: 'last_week', label: 'Last Week' },
                    { id: 'this_month', label: 'This Month' },
                    { id: 'last_month', label: 'Last Month' },
                    { id: 'custom', label: 'Custom Date Range' }
                  ] as Array<{ id: ReportPeriodPreset; label: string }>
                ).map((presetOpt) => (
                  <button
                    key={presetOpt.id}
                    type="button"
                    disabled={loadingReport || exportingExcel}
                    onClick={() => applyReportPreset(presetOpt.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider border transition-colors disabled:opacity-50 ${
                      reportPreset === presetOpt.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {presetOpt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-600">Selected Reporting Period:</span>
              <span className="font-black text-slate-900">
                {reportStartDate || '—'} to {reportEndDate || '—'} ({RIYADH_TIMEZONE})
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
              <div className="lg:col-span-3 space-y-1.5">
                <label htmlFor="report-start" className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Start Date (Asia/Riyadh)
                </label>
                <input
                  id="report-start"
                  type="date"
                  value={reportStartDate}
                  max={reportEndDate || undefined}
                  onChange={(e) => {
                    clearFeedbackBanners();
                    setReportPreset('custom');
                    setReportStartDate(e.target.value);
                  }}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-800"
                />
              </div>

              <div className="lg:col-span-3 space-y-1.5">
                <label htmlFor="report-end" className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  End Date (Asia/Riyadh)
                </label>
                <input
                  id="report-end"
                  type="date"
                  value={reportEndDate}
                  min={reportStartDate || undefined}
                  onChange={(e) => {
                    clearFeedbackBanners();
                    setReportPreset('custom');
                    setReportEndDate(e.target.value);
                  }}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-800"
                />
              </div>

              <div className="lg:col-span-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={loadingReport || exportingExcel || Boolean(dateValidationError)}
                  onClick={() => void runReport(reportStartDate, reportEndDate)}
                  className="flex-1 min-w-[140px] px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                >
                  {loadingReport ? 'Generating...' : 'Generate Report'}
                </button>
                <button
                  type="button"
                  disabled={!canExportReport}
                  onClick={() => void handleExportCsv()}
                  className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  disabled={!canExportReport}
                  onClick={() => void handleExportExcel()}
                  className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {exportingExcel ? 'Preparing Excel...' : 'Download Excel (.xlsx)'}
                </button>
              </div>
            </div>

            {dateValidationError && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs font-bold text-red-700">
                {dateValidationError}
              </div>
            )}

            {!dateValidationError && report && !reportMatchesSelection && !loadingReport && (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl text-xs font-semibold text-amber-900">
                The selected date range ({reportStartDate} to {reportEndDate}) differs from the loaded report ({report.start_date} to {report.end_date}). Click <strong>Generate Report</strong> to load the updated period before exporting.
              </div>
            )}
          </div>

          {report && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                <div className="bg-slate-900 text-white p-4 rounded-2xl">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Total Admissions
                  </p>
                  <p className="text-2xl font-black mt-1">{report.summary.total_admissions}</p>
                </div>
                <div className="bg-white border border-slate-200 p-4 rounded-2xl">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    CTU Admissions
                  </p>
                  <p className="text-2xl font-black text-blue-600 mt-1">
                    {report.summary.ctu_admissions}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 p-4 rounded-2xl">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    CDU Admissions
                  </p>
                  <p className="text-2xl font-black text-teal-600 mt-1">
                    {report.summary.cdu_admissions}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 p-4 rounded-2xl">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Routine CTU
                  </p>
                  <p className="text-2xl font-black text-emerald-600 mt-1">
                    {report.summary.routine_ctu_admissions}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 p-4 rounded-2xl">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Safety Admissions
                  </p>
                  <p className="text-2xl font-black text-red-600 mt-1">
                    {report.summary.safety_admissions}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 p-4 rounded-2xl">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Readmissions (7d)
                  </p>
                  <p className="text-2xl font-black text-amber-600 mt-1">
                    {report.summary.readmissions}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/40 overflow-hidden">
                <div className="px-6 py-4 bg-slate-50/60 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-bold text-slate-700">
                    Team Distribution ({report.start_date} to {report.end_date})
                  </span>
                  <span>
                    Timezone: {report.timezone || RIYADH_TIMEZONE} &middot; Generated:{' '}
                    {formatRiyadhTimestamp(report.generated_at)}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-400 text-[10px] uppercase tracking-[0.2em] font-black">
                        <th className="px-6 py-3.5 border-b border-slate-100">Team</th>
                        <th className="px-6 py-3.5 border-b border-slate-100 text-right">Total</th>
                        <th className="px-6 py-3.5 border-b border-slate-100 text-right">Routine CTU</th>
                        <th className="px-6 py-3.5 border-b border-slate-100 text-right">Safety</th>
                        <th className="px-6 py-3.5 border-b border-slate-100 text-right">Readmissions (7d)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {normalizedReportTeams.map((entry) => (
                        <tr key={entry.team} className="hover:bg-slate-50/50">
                          <td className="px-6 py-3.5 text-sm font-black text-slate-900">
                            {mapDbTeamToFrontend(entry.team)}
                          </td>
                          <td className="px-6 py-3.5 text-sm font-bold text-slate-900 text-right">
                            {entry.total_admissions}
                          </td>
                          <td className="px-6 py-3.5 text-sm font-semibold text-slate-700 text-right">
                            {entry.routine_ctu_admissions}
                          </td>
                          <td className="px-6 py-3.5 text-sm font-semibold text-red-600 text-right">
                            {entry.safety_admissions}
                          </td>
                          <td className="px-6 py-3.5 text-sm font-semibold text-amber-700 text-right">
                            {entry.readmissions}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100/80 border-t-2 border-slate-300">
                        <td className="px-6 py-3.5 text-sm font-black text-slate-900">
                          Grand Total
                        </td>
                        <td className="px-6 py-3.5 text-sm font-black text-slate-900 text-right">
                          {reportGrandTotals.total_admissions}
                        </td>
                        <td className="px-6 py-3.5 text-sm font-black text-slate-800 text-right">
                          {reportGrandTotals.routine_ctu_admissions}
                        </td>
                        <td className="px-6 py-3.5 text-sm font-black text-red-600 text-right">
                          {reportGrandTotals.safety_admissions}
                        </td>
                        <td className="px-6 py-3.5 text-sm font-black text-amber-700 text-right">
                          {reportGrandTotals.readmissions}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Tab 5: Audit Logs */}
      {activeTab === 'audit_logs' && (
        <section className="bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/40 overflow-hidden">
          <div className="p-6 bg-slate-50/60 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-black text-slate-900">Administrative Audit Logs</h3>
              <p className="text-xs text-slate-500 mt-1">
                Read-only chronological record of clinical corrections, approvals, rotation resets, and account changes.
              </p>
            </div>
            <input
              type="text"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Search actor, action, entity..."
              className="w-full sm:w-64 px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:border-emerald-400"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-400 text-[10px] uppercase tracking-[0.2em] font-black">
                  <th className="px-6 py-3.5 border-b border-slate-100">Timestamp</th>
                  <th className="px-6 py-3.5 border-b border-slate-100">Actor</th>
                  <th className="px-6 py-3.5 border-b border-slate-100">Action</th>
                  <th className="px-6 py-3.5 border-b border-slate-100">Entity</th>
                  <th className="px-6 py-3.5 border-b border-slate-100 text-right">Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-xs font-bold uppercase tracking-widest text-slate-400">
                      No Audit Logs Found
                    </td>
                  </tr>
                ) : (
                  filteredAuditLogs.map((log) => {
                    const isExpanded = expandedAuditId === log.id;
                    return (
                      <React.Fragment key={log.id}>
                        <tr className="hover:bg-slate-50/50">
                          <td className="px-6 py-4 whitespace-nowrap text-xs font-semibold text-slate-500">
                            {formatRiyadhTimestamp(log.created_at)}
                          </td>
                          <td className="px-6 py-4">
                            <p className="text-xs font-bold text-slate-900">{log.actor_name}</p>
                            <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                              {formatRoleLabel(log.actor_role)}
                            </p>
                          </td>
                          <td className="px-6 py-4 text-xs font-black text-slate-800">
                            {log.action}
                          </td>
                          <td className="px-6 py-4 text-xs text-slate-600">
                            <span className="font-semibold text-slate-800">{log.entity_type}</span>
                            {log.entity_id && (
                              <span className="block font-mono text-[10px] text-slate-400">
                                {log.entity_id}
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-right">
                            {(log.old_data || log.new_data) ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAuditId((prev) => (prev === log.id ? null : log.id))
                                }
                                className="px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-100 hover:bg-slate-200 text-slate-700"
                              >
                                {isExpanded ? 'Hide Details' : 'View Details'}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">-</span>
                            )}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={5} className="px-6 py-4">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                <div>
                                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                                    Previous Values
                                  </p>
                                  <pre className="p-3 bg-white border border-slate-200 rounded-xl overflow-x-auto text-[11px] text-slate-700">
                                    {log.old_data ? JSON.stringify(log.old_data, null, 2) : 'None'}
                                  </pre>
                                </div>
                                <div>
                                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                                    New Values
                                  </p>
                                  <pre className="p-3 bg-white border border-slate-200 rounded-xl overflow-x-auto text-[11px] text-slate-700">
                                    {log.new_data ? JSON.stringify(log.new_data, null, 2) : 'None'}
                                  </pre>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default AdminDashboardView;
