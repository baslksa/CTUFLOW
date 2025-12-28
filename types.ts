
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
}

export type ViewState = 'HOME' | 'ADD_PATIENT' | 'VIEW_ADMISSIONS';
