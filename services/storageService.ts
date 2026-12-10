
import { Admission, AdmissionClassification, CTUConsultantsMap, CTUTeam } from '../types';
import { STORAGE_KEYS, CTU_ORDER, RETENTION_PERIOD_MS } from '../constants';

const memoryStorage = new Map<string, string>();

const safeGetItem = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryStorage.get(key) ?? null;
  }
};

const safeSetItem = (key: string, value: string): void => {
  memoryStorage.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in restricted iframe environments
  }
};

const generateId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const createEmptyConsultants = (): CTUConsultantsMap => ({
  [CTUTeam.A]: '',
  [CTUTeam.B]: '',
  [CTUTeam.C]: '',
  [CTUTeam.D]: '',
  [CTUTeam.E]: '',
});

export const storageService = {
  getConsultants: (): CTUConsultantsMap => {
    const defaults = createEmptyConsultants();
    const data = safeGetItem(STORAGE_KEYS.CTU_CONSULTANTS);
    if (!data) return defaults;

    try {
      const parsed = JSON.parse(data);
      if (!parsed || typeof parsed !== 'object') return defaults;

      for (const team of CTU_ORDER) {
        if (typeof parsed[team] === 'string') {
          defaults[team] = parsed[team];
        }
      }
      return defaults;
    } catch {
      return defaults;
    }
  },

  saveConsultants: (consultants: CTUConsultantsMap): void => {
    safeSetItem(STORAGE_KEYS.CTU_CONSULTANTS, JSON.stringify(consultants));
  },

  getCduConsultant: (): string => {
    return safeGetItem(STORAGE_KEYS.CDU_CONSULTANT) ?? '';
  },

  saveCduConsultant: (consultant: string): void => {
    safeSetItem(STORAGE_KEYS.CDU_CONSULTANT, consultant);
  },

  getAdmissions: (): Admission[] => {
    const data = safeGetItem(STORAGE_KEYS.ADMISSIONS);
    if (!data) return [];

    let admissions: Admission[] = [];
    try {
      const parsed = JSON.parse(data);
      admissions = Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }

    const now = Date.now();

    // Prune logic: only keep admissions newer than 48 hours
    const filteredAdmissions = admissions.filter(admission => {
      const createdAt = new Date(admission.createdAt).getTime();
      return (now - createdAt) < RETENTION_PERIOD_MS;
    });

    // If we removed expired records, update the storage immediately
    if (filteredAdmissions.length !== admissions.length) {
      storageService.saveAdmissions(filteredAdmissions);
    }

    return filteredAdmissions;
  },

  saveAdmissions: (admissions: Admission[]) => {
    safeSetItem(STORAGE_KEYS.ADMISSIONS, JSON.stringify(admissions));
  },

  getNextCTUIndex: (): number => {
    const index = safeGetItem(STORAGE_KEYS.NEXT_CTU_INDEX);
    const parsed = index ? parseInt(index, 10) : 0;
    return Number.isFinite(parsed) && parsed >= 0 && parsed < CTU_ORDER.length ? parsed : 0;
  },

  setNextCTUIndex: (index: number) => {
    safeSetItem(STORAGE_KEYS.NEXT_CTU_INDEX, index.toString());
  },

  addAdmission: (
    mrn: string,
    reason: string,
    manualCTU?: CTUTeam,
    isSafetyAdmission: boolean = false,
    admissionType: AdmissionClassification = 'CTU'
  ): { admission: Admission; error?: string } => {
    // Note: getAdmissions() here will also prune old data before checking for unique MRN
    const admissions = storageService.getAdmissions();
    
    // Check for unique MRN among current (unexpired) patients
    if (admissions.some(a => a.mrn === mrn)) {
      return { admission: {} as Admission, error: 'Patient with this MRN already exists in current 48h cycle.' };
    }

    const isCdu = admissionType === 'CDU';
    const nextIndex = isCdu ? 0 : storageService.getNextCTUIndex();
    const assignedTeam = isCdu ? 'CDU' : (manualCTU || CTU_ORDER[nextIndex]);
    
    const newAdmission: Admission = {
      id: generateId(),
      mrn,
      reason,
      assignedCTU: assignedTeam,
      admissionType: isCdu ? 'CDU' : 'CTU',
      createdAt: new Date().toISOString(),
      isSafetyAdmission: Boolean(isSafetyAdmission),
    };

    const updatedAdmissions = [newAdmission, ...admissions];
    storageService.saveAdmissions(updatedAdmissions);
    
    // Update round-robin index only when auto-assigned to a CTU team
    if (!isCdu && !manualCTU) {
      const nextRoundIndex = (nextIndex + 1) % CTU_ORDER.length;
      storageService.setNextCTUIndex(nextRoundIndex);
    }

    return { admission: newAdmission };
  }
};
