import React, { useEffect, useState } from 'react';
import { CTU_ORDER, mapDbTeamToFrontend } from '../constants';
import { useAuth } from '../contexts/AuthContext';
import { useClinical } from '../contexts/ClinicalContext';
import {
  UncertainAdminMutationError,
  adminService,
  isAdminRole
} from '../services/adminService';
import { Admission, CTUTeam } from '../types';

interface CorrectAdmissionModalProps {
  admission: Admission | null;
  onClose: () => void;
  onCorrected: (message: string) => void;
}

const UNIT_OPTIONS: Array<CTUTeam | 'CDU'> = [...CTU_ORDER, 'CDU'];

const CorrectAdmissionModal: React.FC<CorrectAdmissionModalProps> = ({
  admission,
  onClose,
  onCorrected
}) => {
  const { authorizedRole, verifyAuthorizationBeforeAction } = useAuth();
  const { refreshClinicalData } = useClinical();

  const [mrn, setMrn] = useState('');
  const [clinicalIndication, setClinicalIndication] = useState('');
  const [assignedUnit, setAssignedUnit] = useState<CTUTeam | 'CDU'>(CTUTeam.A);
  const [isReadmission, setIsReadmission] = useState(false);
  const [isSafetyAdmission, setIsSafetyAdmission] = useState(false);
  const [correctionReason, setCorrectionReason] = useState('');

  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uncertainWarning, setUncertainWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!admission) return;
    const normalizedUnit = mapDbTeamToFrontend(admission.assignedCTU);
    setMrn(admission.mrn);
    setClinicalIndication(admission.reason);
    setAssignedUnit(normalizedUnit);
    setIsReadmission(normalizedUnit === 'CDU' ? false : Boolean(admission.isReadmission));
    setIsSafetyAdmission(Boolean(admission.isSafetyAdmission));
    setCorrectionReason('');
    setConfirming(false);
    setSubmitting(false);
    setError(null);
    setUncertainWarning(null);
  }, [admission]);

  if (!admission || !isAdminRole(authorizedRole)) {
    return null;
  }

  const handleUnitChange = (nextUnit: CTUTeam | 'CDU') => {
    setAssignedUnit(nextUnit);
    if (nextUnit === 'CDU') {
      setIsReadmission(false);
    }
  };

  const handleReviewClick = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setUncertainWarning(null);

    if (!mrn.trim() || !clinicalIndication.trim()) {
      setError('MRN and clinical indication are required.');
      return;
    }

    if (assignedUnit === 'CDU' && isReadmission) {
      setError('CDU admissions cannot be classified as readmissions.');
      return;
    }

    if (!correctionReason.trim()) {
      setError('Please enter a reason for this admission correction.');
      return;
    }

    setConfirming(true);
  };

  const handleConfirmSubmit = async () => {
    if (submitting) return;
    setError(null);
    setUncertainWarning(null);
    setSubmitting(true);

    try {
      const authCheck = await verifyAuthorizationBeforeAction();
      if (!authCheck.authorized || !isAdminRole(authCheck.role)) {
        setError(authCheck.error ?? 'Administrator privileges are required to correct admissions.');
        setConfirming(false);
        return;
      }

      const message = await adminService.correctAdmission({
        admissionId: admission.id,
        mrn: mrn.trim(),
        clinicalIndication: clinicalIndication.trim(),
        assignedUnit,
        isReadmission: assignedUnit === 'CDU' ? false : isReadmission,
        isSafetyAdmission,
        correctionReason: correctionReason.trim()
      });

      await refreshClinicalData({ silent: true });
      onCorrected(message);
    } catch (err) {
      if (err instanceof UncertainAdminMutationError) {
        setUncertainWarning(err.message);
        setConfirming(false);
        void refreshClinicalData({ silent: true });
      } else {
        setError(
          err instanceof Error ? err.message : 'Unable to save admission correction.'
        );
        setConfirming(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="correct-admission-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-[2rem] shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden my-8">
        <div className="h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-500"></div>

        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="inline-flex px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] bg-slate-100 text-slate-700 border border-slate-200">
                Administrative Correction
              </span>
              <h3 id="correct-admission-title" className="mt-2 text-2xl font-black text-slate-900 tracking-tight">
                Correct Admission Record
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Correcting an admission does not advance or reset the routine CTU rotation.
              </p>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label="Close modal"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors disabled:opacity-50"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {uncertainWarning && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-sm font-semibold text-amber-900">
              {uncertainWarning}
            </div>
          )}

          {error && (
            <div className="p-4 bg-red-50 border border-red-100 rounded-2xl text-sm font-bold text-red-700">
              {error}
            </div>
          )}

          {!confirming ? (
            <form onSubmit={handleReviewClick} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="correct-mrn" className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                    Patient MRN
                  </label>
                  <input
                    id="correct-mrn"
                    type="text"
                    value={mrn}
                    onChange={(e) => setMrn(e.target.value)}
                    disabled={submitting}
                    className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none font-bold text-slate-900"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="correct-unit" className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                    Assigned Unit
                  </label>
                  <select
                    id="correct-unit"
                    value={assignedUnit}
                    onChange={(e) => handleUnitChange(e.target.value as CTUTeam | 'CDU')}
                    disabled={submitting}
                    className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none font-bold text-slate-900"
                  >
                    {UNIT_OPTIONS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="correct-indication" className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Clinical Indication
                </label>
                <textarea
                  id="correct-indication"
                  rows={3}
                  value={clinicalIndication}
                  onChange={(e) => setClinicalIndication(e.target.value)}
                  disabled={submitting}
                  className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none font-medium text-slate-800 resize-none"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`flex items-center justify-between p-3.5 rounded-xl border-2 transition-all ${
                    assignedUnit === 'CDU'
                      ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                      : isReadmission
                      ? 'bg-amber-50 border-amber-300 text-amber-900 cursor-pointer'
                      : 'bg-slate-50 border-slate-100 text-slate-700 cursor-pointer'
                  }`}
                >
                  <span className="text-xs font-bold">7-Day Readmission</span>
                  <input
                    type="checkbox"
                    checked={assignedUnit === 'CDU' ? false : isReadmission}
                    disabled={submitting || assignedUnit === 'CDU'}
                    onChange={(e) => setIsReadmission(e.target.checked)}
                    className="h-4 w-4 accent-amber-600"
                  />
                </label>

                <label
                  className={`flex items-center justify-between p-3.5 rounded-xl border-2 cursor-pointer transition-all ${
                    isSafetyAdmission
                      ? 'bg-red-50 border-red-300 text-red-800'
                      : 'bg-slate-50 border-slate-100 text-slate-700'
                  }`}
                >
                  <span className="text-xs font-bold">Safety Admission</span>
                  <input
                    type="checkbox"
                    checked={isSafetyAdmission}
                    disabled={submitting}
                    onChange={(e) => setIsSafetyAdmission(e.target.checked)}
                    className="h-4 w-4 accent-red-600"
                  />
                </label>
              </div>

              {assignedUnit === 'CDU' && (
                <p className="text-xs font-semibold text-teal-700 ml-1">
                  CDU admissions cannot be classified as readmissions.
                </p>
              )}

              <div className="space-y-1.5">
                <label htmlFor="correct-reason" className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Correction Reason (Required for Audit Log)
                </label>
                <textarea
                  id="correct-reason"
                  rows={2}
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="Describe why this admission record is being corrected..."
                  disabled={submitting}
                  className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none font-medium text-slate-800 resize-none"
                  required
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-5 py-3 rounded-xl text-xs font-bold uppercase tracking-wider bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-3 rounded-xl text-xs font-black uppercase tracking-wider bg-slate-900 hover:bg-slate-800 text-white shadow-md transition-all"
                >
                  Review Correction
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-2">
                <p className="text-xs font-black uppercase tracking-wider text-amber-800">
                  Confirm Admission Correction
                </p>
                <p className="text-xs text-amber-900">
                  Please verify the updated values below. This change will be recorded in the audit log.
                </p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="font-bold text-slate-500">MRN:</span>
                  <span className="font-mono font-bold text-slate-900">{mrn.trim()}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-bold text-slate-500">Assigned Unit:</span>
                  <span className="font-black text-slate-900">{assignedUnit}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-bold text-slate-500">7-Day Readmission:</span>
                  <span className="font-bold text-slate-900">
                    {assignedUnit === 'CDU' ? 'No (CDU)' : isReadmission ? 'Yes' : 'No'}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="font-bold text-slate-500">Safety Admission:</span>
                  <span className="font-bold text-slate-900">
                    {isSafetyAdmission ? 'Yes' : 'No'}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200">
                  <span className="font-bold text-slate-500 block">Indication:</span>
                  <p className="mt-1 text-slate-800">{clinicalIndication.trim()}</p>
                </div>
                <div className="pt-2 border-t border-slate-200">
                  <span className="font-bold text-slate-500 block">Correction Reason:</span>
                  <p className="mt-1 text-slate-800 font-semibold">{correctionReason.trim()}</p>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirming(false)}
                  className="px-5 py-3 rounded-xl text-xs font-bold uppercase tracking-wider bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors disabled:opacity-50"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmSubmit()}
                  className="px-6 py-3 rounded-xl text-xs font-black uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white shadow-md transition-all disabled:opacity-60"
                >
                  {submitting ? 'Saving Correction...' : 'Confirm Correction'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CorrectAdmissionModal;
