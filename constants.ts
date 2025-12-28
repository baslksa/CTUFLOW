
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
  NEXT_CTU_INDEX: 'ctu_next_assignment_index'
};

// 2 days in milliseconds (2 * 24 * 60 * 60 * 1000)
export const RETENTION_PERIOD_MS = 172800000;
