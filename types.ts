
export enum CTUTeam {
  A = 'CTU-A',
  B = 'CTU-B',
  C = 'CTU-C',
  D = 'CTU-D',
  E = 'CTU-E'
}

export type AdmissionClassification = 'CTU' | 'CDU';

export interface Admission {
  id: string;
  mrn: string;
  reason: string;
  assignedCTU: CTUTeam | 'CDU';
  admissionType?: AdmissionClassification;
  isReadmission?: boolean;
  consultantName?: string | null;
  createdAt: string;
  isSafetyAdmission?: boolean;
}

export type CTUConsultantsMap = Record<CTUTeam, string>;

export type ViewState = 'HOME' | 'ADD_PATIENT' | 'VIEW_ADMISSIONS' | 'ADMIN_DASHBOARD';

export type AdminTab =
  | 'approvals'
  | 'accounts'
  | 'rotation'
  | 'reports'
  | 'audit_logs';

// ============================================================================
// Phase 6 Supabase Domain, Schema & RPC Contracts
// ============================================================================

export type UserRole =
  | 'mega_admin'
  | 'admin'
  | 'consultant'
  | 'specialist'
  | 'resident';

export type SelfRegistrationRole = 'consultant' | 'specialist' | 'resident';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export type DbCtuTeamCode = 'A' | 'B' | 'C' | 'D' | 'E';

export type DbTeamCode = DbCtuTeamCode | 'CDU';

export type DbAdmissionType = 'CTU' | 'CDU';

export type RotationIndex = 0 | 1 | 2 | 3 | 4;

export type RegistrationMetadata =
  | {
      full_name: string;
      requested_role: 'consultant';
      requested_team: DbTeamCode;
    }
  | {
      full_name: string;
      requested_role: 'specialist' | 'resident';
      requested_team?: null;
    };

export type ProfileRow = {
  id: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  requested_role: SelfRegistrationRole | null;
  requested_team: DbTeamCode | null;
  approval_status: ApprovalStatus;
  approved_at: string | null;
  approved_by: string | null;
};

export type AdmissionRow = {
  id: string;
  mrn: string;
  clinical_indication: string;
  assigned_ctu: DbTeamCode;
  admission_type: DbAdmissionType;
  is_readmission: boolean;
  is_safety_admission: boolean;
  consultant_name: string | null;
  created_at: string;
  created_by: string;
};

export type RotationStateRow = {
  id: number;
  next_ctu_index: number;
  updated_at: string;
};

export type ConsultantRosterRow = {
  team: DbTeamCode;
  consultant_name: string | null;
  consultant_user_id: string | null;
  updated_at: string;
  updated_by: string | null;
};

export type AuditLogRow = {
  id: string;
  actor_id: string | null;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
};

export type RegistrationRequestRow = {
  user_id: string;
  full_name: string;
  email: string;
  requested_role: SelfRegistrationRole;
  requested_team: DbTeamCode | null;
  email_verified: boolean;
  registered_at: string;
};

export type AvailableConsultantRow = {
  user_id: string;
  full_name: string;
  assigned_team: DbTeamCode | null;
};

export type ReviewRegistrationArgs = {
  p_user_id: string;
  p_approve: boolean;
  p_approved_role?: UserRole | null;
  p_approved_team?: DbTeamCode | null;
};

export type AssignConsultantArgs = {
  p_team: DbTeamCode;
  p_consultant_id: string | null;
};

export type SubmitAdmissionArgs = {
  p_mrn: string;
  p_clinical_indication: string;
  p_is_cdu?: boolean;
  p_manual_ctu?: DbCtuTeamCode | null;
  p_is_safety_admission?: boolean;
};

export type SubmitAdmissionFullResponse = {
  success: true;
  message: string;
  admission: AdmissionRow;
};

export type SubmitAdmissionRestrictedResponse = {
  success: true;
  message: string;
};

export type SubmitAdmissionRpcResponse =
  | SubmitAdmissionFullResponse
  | SubmitAdmissionRestrictedResponse;

export type SubmitAdmissionResult =
  | {
      kind: 'full';
      message: string;
      admission: Admission;
    }
  | {
      kind: 'message_only';
      message: string;
    };

export type ResetCtuRotationArgs = {
  p_next_team: DbCtuTeamCode;
  p_reason: string;
};

export type ManageAccountStatusArgs = {
  p_user_id: string;
  p_activate: boolean;
  p_reason: string;
};

export type ManageAdminRoleArgs = {
  p_user_id: string;
  p_new_role: UserRole;
  p_reason: string;
};

export type CorrectAdmissionArgs = {
  p_admission_id: string;
  p_mrn: string;
  p_clinical_indication: string;
  p_assigned_ctu: DbTeamCode;
  p_is_readmission: boolean;
  p_is_safety_admission: boolean;
  p_correction_reason: string;
};

export type GetAdmissionReportArgs = {
  p_start_date: string;
  p_end_date: string;
};

export type AdmissionReportSummary = {
  total_admissions: number;
  ctu_admissions: number;
  cdu_admissions: number;
  routine_ctu_admissions: number;
  safety_admissions: number;
  readmissions: number;
};

export type ReportPeriodPreset =
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'custom';

export type AdmissionReportTeamEntry = {
  team: DbTeamCode;
  total_admissions: number;
  routine_ctu_admissions: number;
  safety_admissions: number;
  readmissions: number;
  consultant_name?: string | null;
};

export type AdmissionReportResponse = {
  start_date: string;
  end_date: string;
  timezone: string;
  generated_at: string;
  summary: AdmissionReportSummary;
  teams: AdmissionReportTeamEntry[];
};

export type ClinicalRosterEntry = {
  team: CTUTeam | 'CDU';
  dbTeam: DbTeamCode;
  consultantName: string | null;
  consultantUserId: string | null;
  updatedAt: string;
};

export type RotationStateSnapshot = {
  nextTeam: CTUTeam;
  nextCtuIndex: number;
  updatedAt: string;
};

export type VerifyAuthorizationResult = {
  authorized: boolean;
  role: UserRole | null;
  team: DbTeamCode | null;
  error?: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: Partial<ProfileRow> & Pick<ProfileRow, 'id' | 'full_name'>;
        Update: Partial<ProfileRow>;
        Relationships: [];
      };
      admissions: {
        Row: AdmissionRow;
        Insert: Partial<AdmissionRow> &
          Pick<AdmissionRow, 'mrn' | 'clinical_indication' | 'assigned_ctu' | 'admission_type' | 'created_by'>;
        Update: Partial<AdmissionRow>;
        Relationships: [];
      };
      rotation_state: {
        Row: RotationStateRow;
        Insert: Partial<RotationStateRow> & Pick<RotationStateRow, 'id' | 'next_ctu_index'>;
        Update: Partial<RotationStateRow>;
        Relationships: [];
      };
      consultant_roster: {
        Row: ConsultantRosterRow;
        Insert: Partial<ConsultantRosterRow> & Pick<ConsultantRosterRow, 'team'>;
        Update: Partial<ConsultantRosterRow>;
        Relationships: [];
      };
      audit_logs: {
        Row: AuditLogRow;
        Insert: Partial<AuditLogRow> &
          Pick<AuditLogRow, 'actor_name' | 'actor_role' | 'action' | 'entity_type'>;
        Update: Partial<AuditLogRow>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      current_user_role: {
        Args: Record<string, never>;
        Returns: UserRole | null;
      };
      current_consultant_team: {
        Args: Record<string, never>;
        Returns: DbTeamCode | null;
      };
      get_registration_requests: {
        Args: Record<string, never>;
        Returns: RegistrationRequestRow[];
      };
      review_registration: {
        Args: ReviewRegistrationArgs;
        Returns: string;
      };
      get_available_consultants: {
        Args: Record<string, never>;
        Returns: AvailableConsultantRow[];
      };
      assign_consultant: {
        Args: AssignConsultantArgs;
        Returns: string;
      };
      submit_admission: {
        Args: SubmitAdmissionArgs;
        Returns: SubmitAdmissionRpcResponse;
      };
      reset_ctu_rotation: {
        Args: ResetCtuRotationArgs;
        Returns: string;
      };
      manage_account_status: {
        Args: ManageAccountStatusArgs;
        Returns: string;
      };
      manage_admin_role: {
        Args: ManageAdminRoleArgs;
        Returns: string;
      };
      correct_admission: {
        Args: CorrectAdmissionArgs;
        Returns: string;
      };
      get_admission_report: {
        Args: GetAdmissionReportArgs;
        Returns: AdmissionReportResponse;
      };
    };
  };
};
