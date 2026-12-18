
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

// 2 days in milliseconds (2 * 24 * 60 * 60 * 1000)
export const RETENTION_PERIOD_MS = 172800000;

// Password policy configuration (Phase G3.3.2 — aligned with ctuflow-dev Email provider)
export const PASSWORD_MIN_LENGTH = 9;
export const PASSWORD_MAX_UTF8_BYTES = 72; // Standard bcrypt UTF-8 byte boundary (verify >72B behavior on backend)

// Session inactivity timeout & warning configuration (Phase G3.2 / G3.2.1)
export const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
export const INACTIVITY_WARNING_DURATION_MS = 60 * 1000; // 60 seconds
export const INACTIVITY_WARNING_THRESHOLD_MS =
  INACTIVITY_TIMEOUT_MS - INACTIVITY_WARNING_DURATION_MS; // 29 minutes
export const INACTIVITY_METADATA_VERSION = 2;
export const INACTIVITY_MAX_FUTURE_SKEW_MS = 5 * 1000; // 5 seconds clock-skew allowance
export const INACTIVITY_STORAGE_KEY = 'ctuflow-session-activity';
export const INACTIVITY_CHANNEL_NAME = 'ctuflow-session-activity';
export const INACTIVITY_LOGOUT_MESSAGE =
  'You have been signed out due to 30 minutes of inactivity. Please sign in again to continue.';
export const SESSION_REAUTH_REQUIRED_MESSAGE =
  'Your session could not be verified and you have been signed out for security. Please sign in again to continue.';
export const SESSION_IDENTITY_UNAVAILABLE_MESSAGE =
  'Your authentication session identity could not be verified safely. Please sign in again to continue.';
export const SESSION_STORAGE_UNAVAILABLE_MESSAGE =
  'Browser session storage is unavailable, so automatic inactivity protection cannot be maintained. Please enable storage and sign in again.';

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
