import {
  RETENTION_PERIOD_MS,
  mapAdmissionRowToFrontend,
  mapDbTeamToFrontend,
  mapFrontendCtuToDb,
  mapFrontendTeamToDb,
  mapRotationIndexToFrontendTeam,
  normalizeSubmitAdmissionResponse
} from '../constants';
import type {
  Admission,
  AvailableConsultantRow,
  CTUTeam,
  ClinicalRosterEntry,
  DbTeamCode,
  RotationStateSnapshot,
  SubmitAdmissionResult,
  UserRole
} from '../types';
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigError } from './supabase';

export class UncertainSubmissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UncertainSubmissionError';
  }
}

export interface SubmitAdmissionInput {
  mrn: string;
  clinicalIndication: string;
  isCdu: boolean;
  manualCtu: CTUTeam | null;
  isSafetyAdmission: boolean;
}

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

  // Postgres/PostgREST codes (e.g., 23505 duplicate, P0001 raise exception, 42501 RLS) are deterministic rejections
  if (code) {
    return false;
  }

  return false;
};

export const canManageRosterRole = (role: UserRole | null): boolean =>
  role === 'mega_admin' || role === 'admin' || role === 'specialist' || role === 'resident';

export const clinicalService = {
  assertConnected(): void {
    if (!isSupabaseConfigured) {
      throw new Error(
        supabaseConfigError ??
          'Unable to connect to the clinical database. Please check configuration and try again.'
      );
    }
  },

  async fetchAuthorizedAdmissions(
    role: UserRole,
    consultantTeam: DbTeamCode | null
  ): Promise<Admission[]> {
    clinicalService.assertConnected();

    if (role === 'consultant' && !consultantTeam) {
      return [];
    }

    const client = getSupabaseClient();
    const cutoffIso = new Date(Date.now() - RETENTION_PERIOD_MS).toISOString();

    const { data, error } = await client
      .from('admissions')
      .select('*')
      .gte('created_at', cutoffIso)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(error.message || 'Failed to load admissions from Supabase.');
    }

    return (data ?? []).map(mapAdmissionRowToFrontend);
  },

  async fetchAuthorizedRoster(): Promise<ClinicalRosterEntry[]> {
    clinicalService.assertConnected();
    const client = getSupabaseClient();

    const { data, error } = await client.from('consultant_roster').select('*');

    if (error) {
      throw new Error(error.message || 'Failed to load consultant roster from Supabase.');
    }

    return (data ?? []).map((row) => ({
      team: mapDbTeamToFrontend(row.team),
      dbTeam: row.team,
      consultantName: row.consultant_name ?? null,
      consultantUserId: row.consultant_user_id ?? null,
      updatedAt: row.updated_at
    }));
  },

  async fetchRotationState(role: UserRole): Promise<RotationStateSnapshot | null> {
    clinicalService.assertConnected();

    if (role === 'consultant') {
      return null;
    }

    const client = getSupabaseClient();
    const { data, error } = await client
      .from('rotation_state')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      throw new Error(error.message || 'Failed to retrieve authoritative CTU rotation state.');
    }

    if (!data) {
      throw new Error('Authoritative CTU rotation state is currently unavailable.');
    }

    const nextTeam = mapRotationIndexToFrontendTeam(data.next_ctu_index);
    if (!nextTeam) {
      throw new Error('Invalid CTU rotation index returned by database.');
    }

    return {
      nextTeam,
      nextCtuIndex: data.next_ctu_index,
      updatedAt: data.updated_at
    };
  },

  async fetchAvailableConsultants(role: UserRole): Promise<AvailableConsultantRow[]> {
    clinicalService.assertConnected();

    if (!canManageRosterRole(role)) {
      return [];
    }

    const client = getSupabaseClient();
    const { data, error } = await client.rpc('get_available_consultants');

    if (error) {
      throw new Error(error.message || 'Failed to load available consultants.');
    }

    return Array.isArray(data) ? data : [];
  },

  async submitAdmission(input: SubmitAdmissionInput): Promise<SubmitAdmissionResult> {
    clinicalService.assertConnected();
    const client = getSupabaseClient();

    const p_manual_ctu =
      input.isCdu || !input.manualCtu ? null : mapFrontendCtuToDb(input.manualCtu);

    try {
      const { data, error } = await client.rpc('submit_admission', {
        p_mrn: input.mrn.trim(),
        p_clinical_indication: input.clinicalIndication.trim(),
        p_is_cdu: input.isCdu,
        p_manual_ctu,
        p_is_safety_admission: input.isSafetyAdmission
      });

      if (error) {
        if (isUncertainNetworkMessage(error.message ?? '', error.code)) {
          throw new UncertainSubmissionError(
            'A network error interrupted the admission request. Please refresh and verify the Patient Dashboard before retrying.'
          );
        }
        throw new Error(error.message || 'Failed to register patient admission.');
      }

      if (!data || typeof data !== 'object') {
        throw new UncertainSubmissionError(
          'The server response was incomplete. Please verify the Patient Dashboard before retrying.'
        );
      }

      const rawResponse = data as Record<string, unknown>;
      if (rawResponse.success === false) {
        const failureMsg =
          typeof rawResponse.message === 'string' && rawResponse.message.trim()
            ? rawResponse.message
            : 'Unable to register patient admission.';
        throw new Error(failureMsg);
      }

      return normalizeSubmitAdmissionResponse(data);
    } catch (err) {
      if (err instanceof UncertainSubmissionError) {
        throw err;
      }
      if (err instanceof TypeError || (err instanceof Error && isUncertainNetworkMessage(err.message))) {
        throw new UncertainSubmissionError(
          'A connection error interrupted the admission request. Please verify the Patient Dashboard before retrying.'
        );
      }
      throw err instanceof Error ? err : new Error('Failed to register patient admission.');
    }
  },

  async assignConsultant(
    team: CTUTeam | 'CDU',
    consultantUserId: string | null
  ): Promise<string> {
    clinicalService.assertConnected();
    const client = getSupabaseClient();

    const { data, error } = await client.rpc('assign_consultant', {
      p_team: mapFrontendTeamToDb(team),
      p_consultant_id: consultantUserId || null
    });

    if (error) {
      throw new Error(error.message || 'Failed to update consultant assignment.');
    }

    return typeof data === 'string' && data.trim()
      ? data
      : 'Consultant assignment updated.';
  }
};
