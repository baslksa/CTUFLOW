
import { Admission, CTUTeam } from '../types';
import { STORAGE_KEYS, CTU_ORDER, RETENTION_PERIOD_MS } from '../constants';

export const storageService = {
  getAdmissions: (): Admission[] => {
    const data = localStorage.getItem(STORAGE_KEYS.ADMISSIONS);
    if (!data) return [];
    
    const admissions: Admission[] = JSON.parse(data);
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
    localStorage.setItem(STORAGE_KEYS.ADMISSIONS, JSON.stringify(admissions));
  },

  getNextCTUIndex: (): number => {
    const index = localStorage.getItem(STORAGE_KEYS.NEXT_CTU_INDEX);
    return index ? parseInt(index, 10) : 0;
  },

  setNextCTUIndex: (index: number) => {
    localStorage.setItem(STORAGE_KEYS.NEXT_CTU_INDEX, index.toString());
  },

  addAdmission: (mrn: string, reason: string): { admission: Admission; error?: string } => {
    // Note: getAdmissions() here will also prune old data before checking for unique MRN
    const admissions = storageService.getAdmissions();
    
    // Check for unique MRN among current (unexpired) patients
    if (admissions.some(a => a.mrn === mrn)) {
      return { admission: {} as Admission, error: 'Patient with this MRN already exists in current 48h cycle.' };
    }

    const nextIndex = storageService.getNextCTUIndex();
    const assignedTeam = CTU_ORDER[nextIndex];
    
    const newAdmission: Admission = {
      id: crypto.randomUUID(),
      mrn,
      reason,
      assignedCTU: assignedTeam,
      createdAt: new Date().toISOString(),
    };

    const updatedAdmissions = [newAdmission, ...admissions];
    storageService.saveAdmissions(updatedAdmissions);
    
    // Update round-robin index
    const nextRoundIndex = (nextIndex + 1) % CTU_ORDER.length;
    storageService.setNextCTUIndex(nextRoundIndex);

    return { admission: newAdmission };
  }
};
