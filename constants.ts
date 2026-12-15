
import {
  Admission,
  AdmissionRow,
  ApprovalStatus,
  CTUTeam,
  DbCtuTeamCode,
  DbTeamCode,
  SelfRegistrationRole,
  SubmitAdmissionResult,
  SubmitAdmissionRpcResponse,
  UserRole
} from './types';

export const CTU_ORDER: CTUTeam[] = [
  CTUTeam.A,
  CTUTeam.B,
  CTUTeam.C,
  CTUTeam.D,
  CTUTeam.E
];

export const STORAGE_KEYS = {
  ADMISSIONS: 'ctu_admissions_data',
  NEXT_CTU_INDEX: 'ctu_next_assignment_index',
  CTU_CONSULTANTS: 'ctu_consultants_assignments',
  CDU_CONSULTANT: 'cdu_consultant_assignment'
};

export const CTU_CONSULTANTS: string[] = [
  'Dr. Akhtar',
  'Dr. Safar',
  'Dr. Bakr',
  'Dr. Reem',
  'Dr. Anazy',
  'Dr. Amri',
  'Dr. Hassan',
  'Dr. Ahmed',
  'Dr. Othman',
  'Dr. Binnassar',
  'Dr. Mubarak',
  'Dr. Farooq',
  'Dr. Barakat',
  'Dr. Sami'
];

// 2 days in milliseconds (2 * 24 * 60 * 60 * 1000)
export const RETENTION_PERIOD_MS = 172800000;

// ============================================================================
// Phase 6 Database-to-Frontend Mapping Constants & Helpers
// ============================================================================

export const DB_CTU_TEAM_CODES: readonly DbCtuTeamCode[] = ['A', 'B', 'C', 'D', 'E'] as const;

export const DB_TEAM_CODES: readonly DbTeamCode[] = ['A', 'B', 'C', 'D', 'E', 'CDU'] as const;

export const SELF_REGISTRATION_ROLES: readonly SelfRegistrationRole[] = [
  'resident',
  'specialist',
  'consultant'
] as const;

export const USER_ROLES: readonly UserRole[] = [
  'mega_admin',
  'admin',
  'consultant',
  'specialist',
  'resident'
] as const;

export const APPROVAL_STATUSES: readonly ApprovalStatus[] = [
  'pending',
  'approved',
  'rejected',
  'suspended'
] as const;

export const DB_TO_FRONTEND_TEAM: Record<DbTeamCode, CTUTeam | 'CDU'> = {
  A: CTUTeam.A,
  B: CTUTeam.B,
  C: CTUTeam.C,
  D: CTUTeam.D,
  E: CTUTeam.E,
  CDU: 'CDU'
};

export const FRONTEND_TO_DB_TEAM: Record<CTUTeam | 'CDU', DbTeamCode> = {
  [CTUTeam.A]: 'A',
  [CTUTeam.B]: 'B',
  [CTUTeam.C]: 'C',
  [CTUTeam.D]: 'D',
  [CTUTeam.E]: 'E',
  CDU: 'CDU'
};

export const mapDbTeamToFrontend = (team: DbTeamCode | CTUTeam | string): CTUTeam | 'CDU' => {
  if (team in DB_TO_FRONTEND_TEAM) {
    return DB_TO_FRONTEND_TEAM[team as DbTeamCode];
  }

  if (team === 'CDU' || CTU_ORDER.includes(team as CTUTeam)) {
    return team as CTUTeam | 'CDU';
  }

  throw new Error(`Unsupported database team code: "${team}"`);
};

export const mapFrontendTeamToDb = (team: CTUTeam | 'CDU' | DbTeamCode): DbTeamCode => {
  if (team in FRONTEND_TO_DB_TEAM) {
    return FRONTEND_TO_DB_TEAM[team as CTUTeam | 'CDU'];
  }

  if ((DB_TEAM_CODES as readonly string[]).includes(team)) {
    return team as DbTeamCode;
  }

  throw new Error(`Unsupported frontend team value: "${team}"`);
};

export const mapFrontendCtuToDb = (team: CTUTeam | DbCtuTeamCode): DbCtuTeamCode => {
  const mapped = mapFrontendTeamToDb(team);
  if (mapped === 'CDU') {
    throw new Error('CDU cannot be mapped to a CTU A-E database team code.');
  }
  return mapped;
};

/**
 * Pure display lookup mapping rotation_state.next_ctu_index (0..4) to CTU-A..CTU-E.
 * Never calculates or advances authoritative rotation state on the client.
 */
export const mapRotationIndexToFrontendTeam = (index: number): CTUTeam | null => {
  if (!Number.isInteger(index) || index < 0 || index >= CTU_ORDER.length) {
    return null;
  }
  return CTU_ORDER[index];
};

export const mapAdmissionRowToFrontend = (row: AdmissionRow): Admission => ({
  id: row.id,
  mrn: row.mrn,
  reason: row.clinical_indication,
  assignedCTU: mapDbTeamToFrontend(row.assigned_ctu),
  admissionType: row.admission_type,
  isReadmission: Boolean(row.is_readmission),
  isSafetyAdmission: Boolean(row.is_safety_admission),
  consultantName: row.consultant_name ?? null,
  createdAt: row.created_at
});

export const normalizeSubmitAdmissionResponse = (
  payload: SubmitAdmissionRpcResponse
): SubmitAdmissionResult => {
  if ('admission' in payload && payload.admission) {
    return {
      kind: 'full',
      message: payload.message,
      admission: mapAdmissionRowToFrontend(payload.admission)
    };
  }

  return {
    kind: 'message_only',
    message: payload.message
  };
};
