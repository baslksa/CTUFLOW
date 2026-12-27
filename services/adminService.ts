import { mapFrontendCtuToDb, mapFrontendTeamToDb } from '../constants';
import type {
  AdmissionReportResponse,
  AuditLogRow,
  CTUTeam,
  CorrectAdmissionArgs,
  DbCtuTeamCode,
  DbTeamCode,
  ManageAccountStatusArgs,
  ManageAdminRoleArgs,
  ProfileRow,
  RegistrationRequestRow,
  ResetCtuRotationArgs,
  ReviewRegistrationArgs,
  UserRole
} from '../types';
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigError } from './supabase';

export class UncertainAdminMutationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UncertainAdminMutationError';
  }
}

export const isAdminRole = (role: UserRole | null | undefined): role is 'admin' | 'mega_admin' =>
  role === 'admin' || role === 'mega_admin';

export const isMegaAdminRole = (role: UserRole | null | undefined): role is 'mega_admin' =>
  role === 'mega_admin';

const isUncertainNetworkMessage = (message: string, code?: string | null): boolean => {
  const normalized = message.toLowerCase();
  if (
    normalized.includes('failed to fetch') ||
    normalized.includes('networkerror') ||
    normalized.includes('load failed') ||
    normalized.includes('network request failed') ||
    normalized.includes('fetch') ||
    normalized.includes('timeout') ||
    normalized.includes('econn') ||
    normalized.includes('502') ||
    normalized.includes('503') ||
    normalized.includes('504') ||
    normalized.includes('gateway') ||
    normalized.includes('service unavailable')
  ) {
    return true;
  }

  if (code) {
    return false;
  }

  return false;
};

const wrapMutationError = (err: unknown, fallbackMessage: string, contextLabel: string): Error => {
  if (err instanceof UncertainAdminMutationError) {
    return err;
  }
  if (err instanceof TypeError || (err instanceof Error && isUncertainNetworkMessage(err.message))) {
    return new UncertainAdminMutationError(
      `A network error interrupted ${contextLabel}. Please refresh and verify current records before retrying.`
    );
  }
  return err instanceof Error ? err : new Error(fallbackMessage);
};

export const adminService = {
  assertConnected(): void {
    if (!isSupabaseConfigured) {
      throw new Error(
        supabaseConfigError ??
          'Unable to connect to Supabase administrative services. Please verify configuration.'
      );
    }
  },

  async fetchRegistrationRequests(): Promise<RegistrationRequestRow[]> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    const { data, error } = await client.rpc('get_registration_requests');
    if (error) {
      throw new Error(error.message || 'Failed to load pending registration requests.');
    }

    return Array.isArray(data) ? data : [];
  },

  async reviewRegistration(params: {
    userId: string;
    approve: boolean;
    approvedRole?: UserRole | null;
    approvedTeam?: DbTeamCode | null;
  }): Promise<string> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    const rpcArgs: ReviewRegistrationArgs = {
      p_user_id: params.userId,
      p_approve: params.approve,
      p_approved_role: params.approvedRole ?? null,
      p_approved_team: params.approvedTeam ?? null
    };

    try {
      const { data, error } = await client.rpc('review_registration', rpcArgs);
      if (error) {
        if (isUncertainNetworkMessage(error.message ?? '', error.code)) {
          throw new UncertainAdminMutationError(
            'A network error interrupted the registration review. Please refresh and verify pending approvals before retrying.'
          );
        }
        throw new Error(error.message || 'Failed to review registration request.');
      }

      return typeof data === 'string' && data.trim()
        ? data
        : params.approve
        ? 'Registration approved.'
        : 'Registration declined.';
    } catch (err) {
      throw wrapMutationError(err, 'Failed to review registration request.', 'registration review');
    }
  },

  async fetchProfiles(): Promise<ProfileRow[]> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    const { data, error } = await client
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(error.message || 'Failed to load physician accounts.');
    }

    return data ?? [];
  },

  async manageAccountStatus(params: {
    userId: string;
    activate: boolean;
    reason: string;
  }): Promise<string> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    const trimmedReason = params.reason.trim();
    if (!trimmedReason) {
      throw new Error('A reason is required to change account status.');
    }

    const rpcArgs: ManageAccountStatusArgs = {
      p_user_id: params.userId,
      p_activate: params.activate,
      p_reason: trimmedReason
    };

    try {
      const { data, error } = await client.rpc('manage_account_status', rpcArgs);
      if (error) {
        if (isUncertainNetworkMessage(error.message ?? '', error.code)) {
          throw new UncertainAdminMutationError(
            'A network error interrupted the account status change. Please refresh accounts before retrying.'
          );
        }
        throw new Error(error.message || 'Failed to update account status.');
      }

      return typeof data === 'string' && data.trim()
        ? data
        : params.activate
        ? 'Account reactivated.'
        : 'Account suspended.';
    } catch (err) {
      throw wrapMutationError(err, 'Failed to update account status.', 'account status update');
    }
  },

  async manageAdminRole(params: {
    userId: string;
    newRole: Exclude<UserRole, 'mega_admin'>;
    reason: string;
  }): Promise<string> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    const trimmedReason = params.reason.trim();
    if (!trimmedReason) {
      throw new Error('A reason is required to change an account role.');
    }

    const rpcArgs: ManageAdminRoleArgs = {
      p_user_id: params.userId,
      p_new_role: params.newRole,
      p_reason: trimmedReason
    };

    try {
      const { data, error } = await client.rpc('manage_admin_role', rpcArgs);
      if (error) {
        if (isUncertainNetworkMessage(error.message ?? '', error.code)) {
          throw new UncertainAdminMutationError(
            'A network error interrupted the role update. Please refresh accounts before retrying.'
          );
        }
        throw new Error(error.message || 'Failed to update administrator role.');
      }

      return typeof data === 'string' && data.trim()
        ? data
        : 'Account role updated.';
    } catch (err) {
      throw wrapMutationError(err, 'Failed to update administrator role.', 'role update');
    }
  },

  async resetCtuRotation(params: {
    nextTeam: CTUTeam | DbCtuTeamCode;
    reason: string;
  }): Promise<string> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    const trimmedReason = params.reason.trim();
    if (!trimmedReason) {
      throw new Error('A reason is required to reset CTU rotation.');
    }

    const rpcArgs: ResetCtuRotationArgs = {
      p_next_team: mapFrontendCtuToDb(params.nextTeam),
      p_reason: trimmedReason
    };

    try {
      const { data, error } = await client.rpc('reset_ctu_rotation', rpcArgs);
      if (error) {
        if (isUncertainNetworkMessage(error.message ?? '', error.code)) {
          throw new UncertainAdminMutationError(
            'A network error interrupted the rotation reset. Please refresh the rotation state before retrying.'
          );
        }
        throw new Error(error.message || 'Failed to reset CTU rotation.');
      }

      return typeof data === 'string' && data.trim()
        ? data
        : 'CTU rotation reset successfully.';
    } catch (err) {
      throw wrapMutationError(err, 'Failed to reset CTU rotation.', 'rotation reset');
    }
  },

  async correctAdmission(params: {
    admissionId: string;
    mrn: string;
    clinicalIndication: string;
    assignedUnit: CTUTeam | 'CDU' | DbTeamCode;
    isReadmission: boolean;
    isSafetyAdmission: boolean;
    correctionReason: string;
  }): Promise<string> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    const trimmedMrn = params.mrn.trim();
    const trimmedIndication = params.clinicalIndication.trim();
    const trimmedReason = params.correctionReason.trim();
    const dbTeam = mapFrontendTeamToDb(params.assignedUnit);

    if (!trimmedMrn || !trimmedIndication) {
      throw new Error('MRN and clinical indication are required.');
    }
    if (!trimmedReason) {
      throw new Error('A correction reason is required.');
    }
    if (dbTeam === 'CDU' && params.isReadmission) {
      throw new Error('CDU admissions cannot be classified as readmissions.');
    }

    const rpcArgs: CorrectAdmissionArgs = {
      p_admission_id: params.admissionId,
      p_mrn: trimmedMrn,
      p_clinical_indication: trimmedIndication,
      p_assigned_ctu: dbTeam,
      p_is_readmission: dbTeam === 'CDU' ? false : Boolean(params.isReadmission),
      p_is_safety_admission: Boolean(params.isSafetyAdmission),
      p_correction_reason: trimmedReason
    };

    try {
      const { data, error } = await client.rpc('correct_admission', rpcArgs);
      if (error) {
        if (isUncertainNetworkMessage(error.message ?? '', error.code)) {
          throw new UncertainAdminMutationError(
            'A network error interrupted the admission correction. Please refresh the admissions list before retrying.'
          );
        }
        throw new Error(error.message || 'Failed to correct admission.');
      }

      return typeof data === 'string' && data.trim()
        ? data
        : 'Admission corrected successfully.';
    } catch (err) {
      throw wrapMutationError(err, 'Failed to correct admission.', 'admission correction');
    }
  },

  async getAdmissionReport(startDate: string, endDate: string): Promise<AdmissionReportResponse> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    if (!startDate || !endDate) {
      throw new Error('Start date and end date are required.');
    }
    if (startDate > endDate) {
      throw new Error('Start date cannot be after end date.');
    }

    const { data, error } = await client.rpc('get_admission_report', {
      p_start_date: startDate,
      p_end_date: endDate
    });

    if (error) {
      throw new Error(error.message || 'Failed to generate admission report.');
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Report service returned an invalid response.');
    }

    return data;
  },

  async fetchAuditLogs(limitCount: number = 100): Promise<AuditLogRow[]> {
    adminService.assertConnected();
    const client = getSupabaseClient();

    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limitCount);

    if (error) {
      throw new Error(error.message || 'Failed to load audit logs.');
    }

    return data ?? [];
  }
};
