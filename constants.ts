
import { CTUTeam } from './types';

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
