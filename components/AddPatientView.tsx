import { db, isFirebaseConfigured } from "../services/firebase";
import { storageService } from "../services/storageService";
import {
  collection,
  addDoc,
  serverTimestamp,
  query,
  orderBy,
  limit,
  getDocs,
} from "firebase/firestore";

import React, { useEffect, useState } from "react";
import { Admission, CTUConsultantsMap, CTUTeam } from "../types";
import { CTU_CONSULTANTS, CTU_ORDER } from "../constants";

const AddPatientView: React.FC = () => {
  const [mrn, setMrn] = useState("");
  const [reason, setReason] = useState("");
  const [manualCTU, setManualCTU] = useState<string>("");
  const [isCduAdmission, setIsCduAdmission] = useState<boolean>(false);
  const [isSafetyAdmission, setIsSafetyAdmission] = useState<boolean>(false);
  const [consultants, setConsultants] = useState<CTUConsultantsMap>(() =>
    storageService.getConsultants()
  );
  const [cduConsultant, setCduConsultant] = useState<string>(() =>
    storageService.getCduConsultant()
  );

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<Admission | null>(null);
  const [nextIndex, setNextIndex] = useState<number>(0);

  // Returns the next CTU index based on the most recent CTU admission in Firestore (or localStorage fallback)
  const getNextIndexFromFirestore = async (): Promise<number> => {
    if (!isFirebaseConfigured || !db) {
      return storageService.getNextCTUIndex();
    }

    try {
      const q = query(
        collection(db, "admissions"),
        orderBy("createdAt", "desc"),
        limit(25)
      );

      const snap = await getDocs(q);

      if (snap.empty) return 0;

      const lastNonManual = snap.docs
        .map((d) => d.data() as { assignedCTU?: string; isManualOverride?: boolean; admissionType?: string })
        .find((d) => d.isManualOverride === false && d.admissionType !== "CDU" && d.assignedCTU !== "CDU");

      if (!lastNonManual) return 0;

      const lastCTU = (lastNonManual.assignedCTU as string | undefined)?.replace("CTU-", "");
      const lastIdx = lastCTU ? CTU_ORDER.indexOf(`CTU-${lastCTU}` as CTUTeam) : -1;

      return lastIdx >= 0 ? (lastIdx + 1) % CTU_ORDER.length : 0;
    } catch (e) {
      console.error("Error fetching rotation index:", e);
      return 0;
    }
  };

  const refreshNextIndex = async () => {
    try {
      const idx = await getNextIndexFromFirestore();
      setNextIndex(idx);
    } catch (e) {
      console.error("refreshNextIndex failed", e);
      setNextIndex(0);
    }
  };

  useEffect(() => {
    refreshNextIndex();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!mrn.trim() || !reason.trim()) {
      setError("Please fill in all required fields.");
      return;
    }

    try {
      const mrnValue = mrn.trim();
      const reasonValue = reason.trim();

      if (!isFirebaseConfigured || !db) {
        const result = storageService.addAdmission(
          mrnValue,
          reasonValue,
          isCduAdmission ? undefined : (manualCTU ? (manualCTU as CTUTeam) : undefined),
          isSafetyAdmission,
          isCduAdmission ? "CDU" : "CTU"
        );
        if (result.error) {
          setError(result.error);
          return;
        }
        setSuccess(result.admission);
        setMrn("");
        setReason("");
        setManualCTU("");
        setIsCduAdmission(false);
        setIsSafetyAdmission(false);
        refreshNextIndex();
        return;
      }

      const assignedCTU = isCduAdmission
        ? "CDU"
        : (manualCTU || CTU_ORDER[await getNextIndexFromFirestore()]);

      await addDoc(collection(db, "admissions"), {
        mrn: mrnValue,
        reason: reasonValue,
        assignedCTU,
        admissionType: isCduAdmission ? "CDU" : "CTU",
        isManualOverride: isCduAdmission ? false : Boolean(manualCTU),
        isSafetyAdmission: Boolean(isSafetyAdmission),
        createdAt: serverTimestamp(),
      });

      setSuccess({
        mrn: mrnValue,
        reason: reasonValue,
        assignedCTU,
        admissionType: isCduAdmission ? "CDU" : "CTU",
        isSafetyAdmission: Boolean(isSafetyAdmission),
      } as Admission);

      setMrn("");
      setReason("");
      setManualCTU("");
      setIsCduAdmission(false);
      setIsSafetyAdmission(false);
      refreshNextIndex();
    } catch (err: unknown) {
      console.error("Save error:", err);
      setError("Failed to save admission. Check console for details.");
    }
  };

  const handleConsultantChange = (team: CTUTeam, consultant: string) => {
    setConsultants((prev) => {
      const updated = { ...prev, [team]: consultant };
      storageService.saveConsultants(updated);
      return updated;
    });
  };

  const handleCduConsultantChange = (consultant: string) => {
    setCduConsultant(consultant);
    storageService.saveCduConsultant(consultant);
  };

  const getTeamCircleClasses = (team: CTUTeam) => {
    switch (team) {
      case CTUTeam.A:
        return "bg-blue-50 text-blue-600 border-blue-200";
      case CTUTeam.B:
        return "bg-indigo-50 text-indigo-600 border-indigo-200";
      case CTUTeam.C:
        return "bg-emerald-50 text-emerald-600 border-emerald-200";
      case CTUTeam.D:
        return "bg-amber-50 text-amber-600 border-amber-200";
      case CTUTeam.E:
        return "bg-purple-50 text-purple-600 border-purple-200";
      default:
        return "bg-slate-50 text-slate-600 border-slate-200";
    }
  };

  const getTeamShortName = (team: CTUTeam) => team.split("-")[1];

  return (
    <div className="max-w-6xl mx-auto py-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 order-1 bg-white rounded-[2.5rem] shadow-2xl shadow-slate-200/60 border border-slate-200 overflow-hidden">
          <div className="h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-500"></div>

        <div className="p-8 sm:p-12">
          <div className="flex items-center space-x-5 mb-10">
            <div className="w-14 h-14 bg-emerald-500 rounded-2xl flex items-center justify-center shadow-lg shadow-emerald-200">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
              </svg>
            </div>
            <div>
              <h2 className="text-3xl font-black text-slate-900 tracking-tight leading-none">Registration</h2>
              <p className="text-slate-400 font-bold uppercase tracking-[0.2em] text-[10px] mt-2">New Patient Admission Form</p>
            </div>
          </div>

          {success && (
            <div className={`mb-10 p-6 border rounded-3xl animate-[fadeIn_0.5s_ease-out] ${
              success.admissionType === "CDU" || success.assignedCTU === "CDU"
                ? "bg-cyan-50 border-cyan-100"
                : "bg-emerald-50 border-emerald-100"
            }`}>
              <div className="flex items-start">
                <div className={`flex-shrink-0 rounded-full p-1 shadow-lg ${
                  success.admissionType === "CDU" || success.assignedCTU === "CDU"
                    ? "bg-cyan-500 shadow-cyan-200"
                    : "bg-emerald-500 shadow-emerald-200"
                }`}>
                  <svg className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div className="ml-4">
                  <p className={`text-sm font-black uppercase tracking-widest ${
                    success.admissionType === "CDU" || success.assignedCTU === "CDU"
                      ? "text-teal-900"
                      : "text-emerald-900"
                  }`}>Admission Confirmed</p>
                  <div className={`mt-3 bg-white/60 backdrop-blur-sm p-4 rounded-2xl border ${
                    success.admissionType === "CDU" || success.assignedCTU === "CDU"
                      ? "border-cyan-200/50"
                      : "border-emerald-200/50"
                  }`}>
                    <p className="text-xs text-slate-600 font-bold uppercase tracking-wider mb-1">Assigned Unit</p>
                    <p className={`text-3xl font-black ${
                      success.admissionType === "CDU" || success.assignedCTU === "CDU"
                        ? "text-teal-700"
                        : "text-emerald-600"
                    }`}>{success.assignedCTU}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-8 p-4 bg-red-50 border border-red-100 rounded-2xl flex items-center space-x-3">
              <div className="bg-red-100 p-2 rounded-xl">
                <svg className="h-5 w-5 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <p className="text-sm font-bold text-red-700">{error}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-8">
            <div className="space-y-2">
              <label htmlFor="mrn" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">Patient MRN</label>
              <div className="relative group">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <span className="text-slate-400 font-bold group-focus-within:text-emerald-500 transition-colors">#</span>
                </div>
                <input
                  type="text"
                  id="mrn"
                  value={mrn}
                  onChange={(e) => setMrn(e.target.value)}
                  placeholder="Enter Medical Record Number"
                  className="w-full pl-10 pr-4 py-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-bold text-slate-900 text-lg"
                  required
                />
              </div>
            </div>
{/* Readmission Within 7 Days */}
{!isCduAdmission && (
<div className="space-y-2">
  <label className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
    Readmission Within 7 Days
  </label>

  <select
    value={manualCTU}
    onChange={(e) => setManualCTU(e.target.value)}
    className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-amber-200 focus:border-amber-400 outline-none transition-all font-bold text-slate-700"
  >
    <option value="">Routine Admission</option>
    <option value="CTU-A">CTU-A</option>
    <option value="CTU-B">CTU-B</option>
    <option value="CTU-C">CTU-C</option>
    <option value="CTU-D">CTU-D</option>
    <option value="CTU-E">CTU-E</option>

  </select>

  <p className="text-xs text-slate-400 ml-1">
    For readmissions within 7 days, select the patient's previous CTU.
  </p>
</div>
)}

            <div className="space-y-2">
              <label htmlFor="reason" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">Clinical Indication</label>
              <textarea
                id="reason"
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Brief summary of clinical reason for admission..."
                className="w-full px-5 py-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-medium text-slate-700 resize-none"
                required
              />
            </div>

            <div className="space-y-4">
              <button
                type="button"
                role="switch"
                aria-checked={isCduAdmission}
                onClick={() => setIsCduAdmission((prev) => !prev)}
                className={`w-full flex items-center justify-between px-5 py-4 rounded-2xl border-2 transition-all text-left cursor-pointer ${
                  isCduAdmission
                    ? "bg-cyan-50 border-cyan-300 text-teal-800"
                    : "bg-slate-50 border-slate-100 hover:border-slate-200 text-slate-700"
                }`}
              >
                <span className="flex items-center space-x-3">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className={`h-5 w-5 flex-shrink-0 transition-colors ${
                      isCduAdmission ? "text-cyan-600" : "text-slate-400"
                    }`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M2 4v16M2 8h18a2 2 0 012 2v10M2 17h20M6 8v9"
                    />
                  </svg>
                  <span className="text-sm font-bold">CDU Admission</span>
                </span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${
                    isCduAdmission ? "bg-cyan-500" : "bg-slate-200"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      isCduAdmission ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={isSafetyAdmission}
                onClick={() => setIsSafetyAdmission((prev) => !prev)}
                className={`w-full flex items-center justify-between px-5 py-4 rounded-2xl border-2 transition-all text-left cursor-pointer ${
                  isSafetyAdmission
                    ? "bg-red-50 border-red-300 text-red-700"
                    : "bg-slate-50 border-slate-100 hover:border-slate-200 text-slate-700"
                }`}
              >
                <span className="flex items-center space-x-3">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className={`h-5 w-5 flex-shrink-0 transition-colors ${
                      isSafetyAdmission ? "text-red-600" : "text-slate-400"
                    }`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zm0-14v4m0 4h.01"
                    />
                  </svg>
                  <span className="text-sm font-bold">Safety Admission</span>
                </span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${
                    isSafetyAdmission ? "bg-red-500" : "bg-slate-200"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      isSafetyAdmission ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </span>
              </button>
            </div>

            <button
              type="submit"
              className="group relative w-full overflow-hidden bg-slate-900 text-white py-5 px-6 rounded-2xl font-black text-sm uppercase tracking-[0.2em] hover:bg-slate-800 transition-all shadow-xl shadow-slate-200 active:scale-[0.98]"
            >
              <div className="absolute inset-0 bg-gradient-to-r from-emerald-600 to-teal-600 opacity-0 group-hover:opacity-100 transition-opacity"></div>
              <span className="relative flex items-center justify-center">
                {isCduAdmission ? "Confirm CDU Admission" : "Confirm Admission"}
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 ml-2 group-hover:translate-x-1 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </span>
            </button>
          </form>
        </div>
      </div>

      {/* Consultant Roster Panel */}
      <aside className="lg:col-span-5 lg:row-span-2 order-2 bg-white rounded-[2rem] shadow-xl shadow-slate-200/60 border border-slate-200 overflow-hidden">
        <div className="h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-500"></div>

        <div className="p-6 sm:p-8">
          <div className="flex items-center space-x-3.5 mb-6">
            <div className="w-11 h-11 bg-slate-900 rounded-xl flex items-center justify-center shadow-lg shadow-slate-200 flex-shrink-0">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-900 tracking-tight leading-none">Consultant Roster</h3>
              <p className="text-slate-400 font-bold uppercase tracking-[0.2em] text-[10px] mt-1.5">Active Team Roster</p>
            </div>
          </div>

          <div className="space-y-3.5">
            {CTU_ORDER.map((team) => (
              <div key={team} className="flex items-center space-x-3">
                <div
                  className={`w-10 h-10 rounded-full flex-shrink-0 flex items-center justify-center text-sm font-black border ${getTeamCircleClasses(team)}`}
                  title={team}
                >
                  {getTeamShortName(team)}
                </div>

                <div className="relative flex-1">
                  <select
                    aria-label={`${team} Consultant`}
                    value={consultants[team] || ""}
                    onChange={(e) => handleConsultantChange(team, e.target.value)}
                    className="appearance-none w-full bg-slate-50 border-2 border-slate-100 hover:border-slate-200 rounded-xl px-4 py-2.5 pr-9 text-sm font-bold text-slate-700 focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all cursor-pointer"
                  >
                    <option value="">Unassigned</option>
                    {CTU_CONSULTANTS.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400">
                    <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
                      <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z" />
                    </svg>
                  </div>
                </div>
              </div>
            ))}

            <div className="pt-3.5 border-t border-slate-100">
              <div className="flex items-center space-x-3">
                <div
                  className="px-2.5 h-10 rounded-xl flex-shrink-0 flex items-center justify-center text-xs font-black border bg-cyan-50 border-cyan-200 text-teal-800"
                  title="CDU"
                >
                  CDU
                </div>

                <div className="relative flex-1">
                  <select
                    aria-label="CDU Consultant"
                    value={cduConsultant}
                    onChange={(e) => handleCduConsultantChange(e.target.value)}
                    className="appearance-none w-full bg-slate-50 border-2 border-slate-100 hover:border-slate-200 rounded-xl px-4 py-2.5 pr-9 text-sm font-bold text-slate-700 focus:bg-white focus:ring-4 focus:ring-cyan-100 focus:border-cyan-400 outline-none transition-all cursor-pointer"
                  >
                    <option value="">Select Consultant</option>
                    {CTU_CONSULTANTS.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400">
                    <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
                      <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z" />
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div className="lg:col-span-7 order-3 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col items-center">
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-400 mb-4">Team Assignment Rotation</p>
        <div className="flex items-center space-x-4">
          {CTU_ORDER.map((team, idx) => {
            const isNext = idx === nextIndex;
            return (
              <React.Fragment key={team}>
                <div className="relative flex flex-col items-center">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-black transition-all duration-500 ${isNext ? "bg-emerald-600 text-white shadow-lg shadow-emerald-200 scale-110 border-2 border-emerald-400" : "bg-slate-50 text-slate-400 border border-slate-200 grayscale opacity-60"}`}>
                    {getTeamShortName(team)}
                    {isNext && (
                      <span className="absolute -top-1 -right-1 flex h-3 w-3">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
                      </span>
                    )}
                  </div>
                  {isNext && (
                    <span className="absolute -bottom-5 text-[8px] font-black text-emerald-600 uppercase tracking-widest whitespace-nowrap animate-pulse">Next Up</span>
                  )}
                </div>
                {idx < CTU_ORDER.length - 1 && (
                  <svg className={`h-3 w-3 ${isNext ? "text-emerald-300" : "text-slate-200"}`} fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10.293 3.293a1 1 0 011.414 0l6 6a1 1 0 010 1.414l-6 6a1 1 0 01-1.414-1.414L14.586 11H3a1 1 0 110-2h11.586l-4.293-4.293a1 1 0 010-1.414z" clipRule="evenodd" />
                  </svg>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
      </div>
    </div>
  );
};

export default AddPatientView;
