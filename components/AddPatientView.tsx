import { db } from "../services/firebase";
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

import { Admission, CTUTeam } from "../types";
import { CTU_ORDER } from "../constants";

const AddPatientView: React.FC = () => {
  const [mrn, setMrn] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<Admission | null>(null);
  const [nextIndex, setNextIndex] = useState<number>(0);
  useEffect(() => {
  refreshNextIndex();
}, []);


  // Returns the next CTU index based on the most recent admission in Firestore
  const getNextIndexFromFirestore = async (): Promise<number> => {
    const q = query(
      collection(db, "admissions"),
      orderBy("createdAt", "desc"),
      limit(1)
    );

    const snap = await getDocs(q);

    // If no admissions yet -> start from first team
    if (snap.empty) return 0;

    const last = snap.docs[0].data() as any;
    const lastCTU = (last?.assignedCTU as string | undefined) ?? undefined;

    const lastIdx = lastCTU ? CTU_ORDER.indexOf(lastCTU as any) : -1;

    // If lastCTU not found in CTU_ORDER, fallback to 0
    return lastIdx >= 0 ? (lastIdx + 1) % CTU_ORDER.length : 0;
  };

  // Refresh UI "Next Up" indicator from Firestore (persistent rotation across users)
  const refreshNextIndex = async () => {
    try {
      const idx = await getNextIndexFromFirestore();
      setNextIndex(idx);
    } catch (e) {
      console.error("refreshNextIndex failed", e);
      setNextIndex(0);
    }
  };

  // Run once on page load to sync rotation
  useEffect(() => {
    refreshNextIndex();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

      // IMPORTANT: compute assignment from Firestore (not local state)
      const idx = await getNextIndexFromFirestore();
      const assignedCTU = CTU_ORDER[idx];

      await addDoc(collection(db, "admissions"), {
        mrn: mrnValue,
        reason: reasonValue,
        assignedCTU,
        createdAt: serverTimestamp(),
      });

      setSuccess({
        mrn: mrnValue,
        reason: reasonValue,
        assignedCTU,
      } as any);

      setMrn("");
      setReason("");

      // Refresh "Next Up" after save
      refreshNextIndex();
    } catch (err: any) {
      console.error(err);
      setError("Failed to save admission");
    }
  };

  const getTeamShortName = (team: CTUTeam) => team.split("-")[1];

  return (
    <div className="max-w-2xl mx-auto py-4">
      <div className="bg-white rounded-[2.5rem] shadow-2xl shadow-slate-200/60 border border-slate-200 overflow-hidden">
        <div className="h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-500"></div>

        <div className="p-8 sm:p-12">
          <div className="flex items-center space-x-5 mb-10">
            <div className="w-14 h-14 bg-emerald-500 rounded-2xl flex items-center justify-center shadow-lg shadow-emerald-200">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-8 w-8 text-white"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                  d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z"
                />
              </svg>
            </div>
            <div>
              <h2 className="text-3xl font-black text-slate-900 tracking-tight leading-none">
                Registration
              </h2>
              <p className="text-slate-400 font-bold uppercase tracking-[0.2em] text-[10px] mt-2">
                New Patient Admission Form
              </p>
            </div>
          </div>

          {success && (
            <div className="mb-10 p-6 bg-emerald-50 border border-emerald-100 rounded-3xl animate-[fadeIn_0.5s_ease-out]">
              <div className="flex items-start">
                <div className="flex-shrink-0 bg-emerald-500 rounded-full p-1 shadow-lg shadow-emerald-200">
                  <svg
                    className="h-5 w-5 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={3}
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                </div>
                <div className="ml-4">
                  <p className="text-sm font-black text-emerald-900 uppercase tracking-widest">
                    Admission Confirmed
                  </p>
                  <div className="mt-3 bg-white/60 backdrop-blur-sm p-4 rounded-2xl border border-emerald-200/50">
                    <p className="text-xs text-slate-600 font-bold uppercase tracking-wider mb-1">
                      Assigned Unit
                    </p>
                    <p className="text-3xl font-black text-emerald-600">
                      {success.assignedCTU}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-8 p-4 bg-red-50 border border-red-100 rounded-2xl flex items-center space-x-3">
              <div className="bg-red-100 p-2 rounded-xl">
                <svg
                  className="h-5 w-5 text-red-600"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.5}
                    d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </div>
              <p className="text-sm font-bold text-red-700">{error}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-8">
            <div className="space-y-2">
              <label
                htmlFor="mrn"
                className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1"
              >
                Patient MRN
              </label>
              <div className="relative group">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <span className="text-slate-400 font-bold group-focus-within:text-emerald-500 transition-colors">
                    #
                  </span>
                </div>
                <input
                  type="text"
                  id="mrn"
                  value={mrn}
                  onChange={(e) => setMrn(e.target.value)}
                  placeholder="Enter Medical Record Number"
                  className="w-full pl-10 pr-4 py-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-bold text-slate-900 text-lg placeholder:text-slate-300 placeholder:font-medium"
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="reason"
                className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1"
              >
                Clinical Indication
              </label>
              <textarea
                id="reason"
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Brief summary of clinical reason for admission..."
                className="w-full px-5 py-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-medium text-slate-700 resize-none placeholder:text-slate-300"
                required
              />
            </div>

            <button
              type="submit"
              className="group relative w-full overflow-hidden bg-slate-900 text-white py-5 px-6 rounded-2xl font-black text-sm uppercase tracking-[0.2em] hover:bg-slate-800 transition-all shadow-xl shadow-slate-200 active:scale-[0.98]"
            >
              <div className="absolute inset-0 bg-gradient-to-r from-emerald-600 to-teal-600 opacity-0 group-hover:opacity-100 transition-opacity"></div>
              <span className="relative flex items-center justify-center">
                Submit & Auto-Assign
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-5 w-5 ml-2 group-hover:translate-x-1 transition-transform"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={3}
                    d="M13 7l5 5m0 0l-5 5m5-5H6"
                  />
                </svg>
              </span>
            </button>
          </form>
        </div>
      </div>

      <div className="mt-10 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col items-center">
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-400 mb-4">
          Team Assignment Rotation
        </p>
        <div className="flex items-center space-x-4">
          {CTU_ORDER.map((team, idx) => {
            const isNext = idx === nextIndex;
            return (
              <React.Fragment key={team}>
                <div className="relative flex flex-col items-center">
                  <div
                    className={`
                      w-10 h-10 rounded-xl flex items-center justify-center text-xs font-black transition-all duration-500
                      ${
                        isNext
                          ? "bg-emerald-600 text-white shadow-lg shadow-emerald-200 scale-110 border-2 border-emerald-400"
                          : "bg-slate-50 text-slate-400 border border-slate-200 grayscale opacity-60"
                      }
                    `}
                  >
                    {getTeamShortName(team)}
                    {isNext && (
                      <span className="absolute -top-1 -right-1 flex h-3 w-3">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
                      </span>
                    )}
                  </div>
                  {isNext && (
                    <span className="absolute -bottom-5 text-[8px] font-black text-emerald-600 uppercase tracking-widest whitespace-nowrap animate-pulse">
                      Next Up
                    </span>
                  )}
                </div>

                {idx < CTU_ORDER.length - 1 && (
                  <svg
                    className={`h-3 w-3 ${
                      isNext ? "text-emerald-300" : "text-slate-200"
                    }`}
                    fill="currentColor"
                    viewBox="0 0 20 20"
                  >
                    <path
                      fillRule="evenodd"
                      d="M10.293 3.293a1 1 0 011.414 0l6 6a1 1 0 010 1.414l-6 6a1 1 0 01-1.414-1.414L14.586 11H3a1 1 0 110-2h11.586l-4.293-4.293a1 1 0 010-1.414z"
                      clipRule="evenodd"
                    />
                  </svg>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default AddPatientView;
