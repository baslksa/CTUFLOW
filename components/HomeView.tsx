
import React, { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { CTU_ORDER, RETENTION_PERIOD_MS } from '../constants';
import { db, isFirebaseConfigured } from '../services/firebase';
import { storageService } from '../services/storageService';
import { Admission, CTUTeam, ViewState } from '../types';

interface HomeViewProps {
  onNavigate: (view: ViewState) => void;
}

interface OverviewState {
  ctuCount: number;
  cduCount: number;
  safetyCount: number;
  nextTeam: CTUTeam;
  nextConsultant: string;
}

const isCduRecord = (admission: Admission): boolean =>
  admission.admissionType === 'CDU' || admission.assignedCTU === 'CDU';

const getTimestampMs = (value: unknown): number => {
  if (!value) return 0;
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  const ms = new Date(value as string | number | Date).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const getTeamTextColorClass = (team: CTUTeam): string => {
  switch (team) {
    case CTUTeam.A:
      return 'text-blue-600';
    case CTUTeam.B:
      return 'text-indigo-600';
    case CTUTeam.C:
      return 'text-emerald-600';
    case CTUTeam.D:
      return 'text-amber-600';
    case CTUTeam.E:
      return 'text-purple-600';
    default:
      return 'text-slate-900';
  }
};

const HomeView: React.FC<HomeViewProps> = ({ onNavigate }) => {
  const [overview, setOverview] = useState<OverviewState>(() => {
    const admissions = storageService.getAdmissions();
    const nextIdx = storageService.getNextCTUIndex();
    const nextTeam = CTU_ORDER[nextIdx] ?? CTUTeam.A;
    const consultants = storageService.getConsultants();

    return {
      ctuCount: admissions.filter((a) => !isCduRecord(a)).length,
      cduCount: admissions.filter((a) => isCduRecord(a)).length,
      safetyCount: admissions.filter((a) => Boolean(a.isSafetyAdmission)).length,
      nextTeam,
      nextConsultant: consultants[nextTeam] || '',
    };
  });

  const loadOverview = useCallback(async () => {
    const consultants = storageService.getConsultants();

    if (!isFirebaseConfigured || !db) {
      const admissions = storageService.getAdmissions();
      const nextIdx = storageService.getNextCTUIndex();
      const nextTeam = CTU_ORDER[nextIdx] ?? CTUTeam.A;

      setOverview({
        ctuCount: admissions.filter((a) => !isCduRecord(a)).length,
        cduCount: admissions.filter((a) => isCduRecord(a)).length,
        safetyCount: admissions.filter((a) => Boolean(a.isSafetyAdmission)).length,
        nextTeam,
        nextConsultant: consultants[nextTeam] || '',
      });
      return;
    }

    try {
      const q = query(collection(db, 'admissions'), orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      const now = Date.now();
      const activeAdmissions = snap.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }) as Admission)
        .filter((a) => {
          const ts = getTimestampMs(a.createdAt);
          return ts > 0 && now - ts < RETENTION_PERIOD_MS;
        });

      let nextIdx = 0;
      const rotSnap = await getDocs(
        query(collection(db, 'admissions'), orderBy('createdAt', 'desc'), limit(25))
      );
      if (!rotSnap.empty) {
        const lastNonManual = rotSnap.docs
          .map((d) => d.data() as { assignedCTU?: string; isManualOverride?: boolean; admissionType?: string })
          .find((d) => d.isManualOverride === false && d.admissionType !== 'CDU' && d.assignedCTU !== 'CDU');
        if (lastNonManual) {
          const lastCTU = lastNonManual.assignedCTU?.replace('CTU-', '');
          const lastIdx = lastCTU ? CTU_ORDER.indexOf(`CTU-${lastCTU}` as CTUTeam) : -1;
          nextIdx = lastIdx >= 0 ? (lastIdx + 1) % CTU_ORDER.length : 0;
        }
      }

      const nextTeam = CTU_ORDER[nextIdx] ?? CTUTeam.A;
      setOverview({
        ctuCount: activeAdmissions.filter((a) => !isCduRecord(a)).length,
        cduCount: activeAdmissions.filter((a) => isCduRecord(a)).length,
        safetyCount: activeAdmissions.filter((a) => Boolean(a.isSafetyAdmission)).length,
        nextTeam,
        nextConsultant: consultants[nextTeam] || '',
      });
    } catch (error) {
      console.error('Failed to load admission overview from Firestore', error);
      const admissions = storageService.getAdmissions();
      const nextIdx = storageService.getNextCTUIndex();
      const nextTeam = CTU_ORDER[nextIdx] ?? CTUTeam.A;

      setOverview({
        ctuCount: admissions.filter((a) => !isCduRecord(a)).length,
        cduCount: admissions.filter((a) => isCduRecord(a)).length,
        safetyCount: admissions.filter((a) => Boolean(a.isSafetyAdmission)).length,
        nextTeam,
        nextConsultant: consultants[nextTeam] || '',
      });
    }
  }, []);

  useEffect(() => {
    loadOverview();

    const handleRefresh = () => {
      loadOverview();
    };
    window.addEventListener('storage', handleRefresh);
    window.addEventListener('focus', handleRefresh);
    return () => {
      window.removeEventListener('storage', handleRefresh);
      window.removeEventListener('focus', handleRefresh);
    };
  }, [loadOverview]);

  return (
    <div className="flex flex-col items-center justify-center space-y-8 py-6">
      <div className="text-center max-w-2xl px-4">
        <h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
          <span className="block text-slate-900">Hospital</span>
          <span className="block mt-2 text-transparent bg-clip-text bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600">
            Flow Coordination
          </span>
        </h2>
      </div>

      {/* Admission Overview */}
      <section aria-label="Admissions Overview" className="w-full max-w-5xl px-4">
        <h3 className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-400 mb-3">
          ADMISSIONS IN THE LAST 48 HOURS
        </h3>

        <div className="grid grid-cols-3 gap-2.5 sm:gap-5">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 py-4 sm:px-6 sm:py-5">
            <p data-testid="home-ctu-count" className="text-2xl sm:text-3xl font-black text-blue-600 leading-none">
              {overview.ctuCount}
            </p>
            <p className="mt-2 text-[11px] sm:text-xs font-semibold text-slate-500">
              CTU Admissions
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 py-4 sm:px-6 sm:py-5">
            <p data-testid="home-cdu-count" className="text-2xl sm:text-3xl font-black text-teal-600 leading-none">
              {overview.cduCount}
            </p>
            <p className="mt-2 text-[11px] sm:text-xs font-semibold text-slate-500">
              CDU Admissions
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 py-4 sm:px-6 sm:py-5">
            <p data-testid="home-safety-count" className="text-2xl sm:text-3xl font-black text-red-600 leading-none">
              {overview.safetyCount}
            </p>
            <p className="mt-2 text-[11px] sm:text-xs font-semibold text-slate-500">
              Safety Admissions
            </p>
          </div>
        </div>

        {/* Next Routine Admission Bar */}
        <div
          data-testid="next-routine-admission"
          className="mt-3 sm:mt-4 bg-white border border-slate-200 rounded-2xl shadow-sm px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="text-xs sm:text-sm font-semibold text-slate-500">
            Next routine admission
          </span>
          <span className="text-xs sm:text-sm font-extrabold">
            <span className={getTeamTextColorClass(overview.nextTeam)}>
              {overview.nextTeam}
            </span>
            <span className="text-slate-300 mx-1.5">&middot;</span>
            <span className="text-slate-900">
              {overview.nextConsultant || 'Consultant not assigned'}
            </span>
          </span>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-5xl px-4">
        {/* Add Patient Card */}
        <button
          onClick={() => onNavigate('ADD_PATIENT')}
          className="relative overflow-hidden flex flex-col items-start p-10 bg-white border border-slate-200 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_20px_50px_rgba(16,185,129,0.1)] hover:border-emerald-200 transition-all duration-300 group text-left"
        >
          <div className="absolute top-0 right-0 -mt-4 -mr-4 w-24 h-24 bg-emerald-50 rounded-full blur-2xl group-hover:bg-emerald-100 transition-colors"></div>
          
          <div className="relative w-14 h-14 bg-gradient-to-br from-emerald-500 to-teal-600 rounded-2xl flex items-center justify-center mb-6 shadow-lg shadow-emerald-200 group-hover:scale-110 group-hover:-rotate-3 transition-transform duration-300">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
          </div>
          
          <div className="relative">
            <span className="text-2xl font-bold text-slate-900 block mb-2">Add a New Patient</span>
            <p className="text-slate-500 font-medium leading-relaxed">
              Admit a new patient to the next CTU team.
            </p>
          </div>
          
          <div className="mt-8 flex items-center text-emerald-600 font-bold text-sm uppercase tracking-wider group-hover:translate-x-1 transition-transform">
            Start Registration
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 ml-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </div>
        </button>

        {/* View Admissions Card */}
        <button
          onClick={() => onNavigate('VIEW_ADMISSIONS')}
          className="relative overflow-hidden flex flex-col items-start p-10 bg-white border border-slate-200 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_20px_50px_rgba(79,70,229,0.1)] hover:border-indigo-200 transition-all duration-300 group text-left"
        >
          <div className="absolute top-0 right-0 -mt-4 -mr-4 w-24 h-24 bg-indigo-50 rounded-full blur-2xl group-hover:bg-indigo-100 transition-colors"></div>

          <div className="relative w-14 h-14 bg-gradient-to-br from-indigo-500 to-blue-600 rounded-2xl flex items-center justify-center mb-6 shadow-lg shadow-indigo-200 group-hover:scale-110 group-hover:rotate-3 transition-transform duration-300">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
            </svg>
          </div>
          
          <div className="relative">
            <span className="text-2xl font-bold text-slate-900 block mb-2">View Admissions</span>
            <p className="text-slate-500 font-medium leading-relaxed">
              View admitted patients and their assigned teams.
            </p>
          </div>

          <div className="mt-8 flex items-center text-indigo-600 font-bold text-sm uppercase tracking-wider group-hover:translate-x-1 transition-transform">
            View Admissions
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 ml-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </div>
        </button>
      </div>

      {/* Subtle Logo Watermark */}
      <div className="mt-2 flex flex-col items-center justify-center grayscale opacity-20 pointer-events-none transition-opacity hover:opacity-40">
         <img 
            src="https://ksmc.med.sa/web/images/logo.png" 
            alt="Institution Logo" 
            className="h-24 w-auto object-contain sm:h-32"
            onError={(e) => {
              const img = e.currentTarget;
              if (!img.dataset.fallbackAttempted) {
                img.dataset.fallbackAttempted = "true";
                img.src = "https://upload.wikimedia.org/wikipedia/en/5/53/King_Saud_Medical_City_Logo.png";
              } else {
                img.style.display = "none";
              }
            }}
         />
      </div>
    </div>
  );
};

export default HomeView;
