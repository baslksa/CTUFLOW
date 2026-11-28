
export enum CTUTeam {
  A = 'CTU-A',
  B = 'CTU-B',
  C = 'CTU-C',
  D = 'CTU-D',
  E = 'CTU-E'
}

export interface Admission {
  id: string;
  mrn: string;
  reason: string;
  assignedCTU: CTUTeam;
  createdAt: string;
  isSafetyAdmission?: boolean;
}

export type CTUConsultantsMap = Record<CTUTeam, string>;

export type ViewState = 'HOME' | 'ADD_PATIENT' | 'VIEW_ADMISSIONS';
