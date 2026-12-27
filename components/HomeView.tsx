import React, { useMemo } from 'react';
import { CTU_ORDER, mapDbTeamToFrontend } from '../constants';
import { useAuth } from '../contexts/AuthContext';
import { useClinical } from '../contexts/ClinicalContext';
import { Admission, CTUTeam, ViewState } from '../types';

interface HomeViewProps {
  onNavigate: (view: ViewState) => void;
}

const isCduRecord = (admission: Admission): boolean =>
  admission.admissionType === 'CDU' || admission.assignedCTU === 'CDU';

const getTeamTextColorClass = (team: CTUTeam | 'CDU'): string => {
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
    case 'CDU':
      return 'text-teal-700';
    default:
      return 'text-slate-900';
  }
};

const getTeamBadgeClasses = (team: CTUTeam | 'CDU'): string => {
  switch (team) {
    case CTUTeam.A:
      return 'bg-blue-50 text-blue-600 border-blue-200';
    case CTUTeam.B:
      return 'bg-indigo-50 text-indigo-600 border-indigo-200';
    case CTUTeam.C:
      return 'bg-emerald-50 text-emerald-600 border-emerald-200';
    case CTUTeam.D:
      return 'bg-amber-50 text-amber-600 border-amber-200';
    case CTUTeam.E:
      return 'bg-purple-50 text-purple-600 border-purple-200';
    case 'CDU':
      return 'bg-cyan-50 text-teal-800 border-cyan-200';
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200';
  }
};

const HomeView: React.FC<HomeViewProps> = ({ onNavigate }) => {
  const { authorizedRole, authorizedTeam } = useAuth();
  const {
    admissions,
    roster,
    rotationState,
    loading,
    refreshing,
    error,
    rotationError,
    rosterError,
    refreshClinicalData
  } = useClinical();

  const isConsultant = authorizedRole === 'consultant';

  const counts = useMemo(() => {
    const ctuCount = admissions.filter((a) => !isCduRecord(a)).length;
    const cduCount = admissions.filter((a) => isCduRecord(a)).length;
    const safetyCount = admissions.filter((a) => Boolean(a.isSafetyAdmission)).length;
    return { ctuCount, cduCount, safetyCount };
  }, [admissions]);

  const rosterByTeam = useMemo(() => {
    const map = new Map<CTUTeam | 'CDU', string | null>();
    for (const entry of roster) {
      map.set(entry.team, entry.consultantName);
    }
    return map;
  }, [roster]);

  const nextTeam = rotationState?.nextTeam ?? null;
  const nextConsultant = nextTeam ? rosterByTeam.get(nextTeam) ?? null : null;

  const consultantFrontendTeam = authorizedTeam ? mapDbTeamToFrontend(authorizedTeam) : null;
  const consultantRosterName = consultantFrontendTeam
    ? rosterByTeam.get(consultantFrontendTeam) ?? null
    : null;

  const rosterTeams: Array<CTUTeam | 'CDU'> = [...CTU_ORDER, 'CDU'];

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

      {/* Role-Scoped Overview Section */}
      {!isConsultant ? (
        <section aria-label="Admissions Overview" className="w-full max-w-5xl px-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">
              ADMISSIONS IN THE LAST 48 HOURS
            </h3>
            <button
              type="button"
              onClick={() => void refreshClinicalData({ silent: true })}
              disabled={refreshing}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-all shadow-sm disabled:opacity-50"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-emerald-600' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>

          {error ? (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-red-700">
                  Connection Error
                </p>
                <p className="text-sm font-medium text-red-700 mt-1">{error}</p>
              </div>
              <button
                type="button"
                onClick={() => void refreshClinicalData()}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider transition-colors self-start sm:self-auto"
              >
                Retry
              </button>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-3 gap-2.5 sm:gap-5">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 py-4 sm:px-6 sm:py-5 animate-pulse"
                >
                  <div className="h-8 w-12 bg-slate-200 rounded-lg"></div>
                  <div className="mt-3 h-3 w-24 bg-slate-100 rounded"></div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5 sm:gap-5">
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 py-4 sm:px-6 sm:py-5">
                <p data-testid="home-ctu-count" className="text-2xl sm:text-3xl font-black text-blue-600 leading-none">
                  {counts.ctuCount}
                </p>
                <p className="mt-2 text-[11px] sm:text-xs font-semibold text-slate-500">
                  CTU Admissions
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 py-4 sm:px-6 sm:py-5">
                <p data-testid="home-cdu-count" className="text-2xl sm:text-3xl font-black text-teal-600 leading-none">
                  {counts.cduCount}
                </p>
                <p className="mt-2 text-[11px] sm:text-xs font-semibold text-slate-500">
                  CDU Admissions
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm px-3.5 py-4 sm:px-6 sm:py-5">
                <p data-testid="home-safety-count" className="text-2xl sm:text-3xl font-black text-red-600 leading-none">
                  {counts.safetyCount}
                </p>
                <p className="mt-2 text-[11px] sm:text-xs font-semibold text-slate-500">
                  Safety Admissions
                </p>
              </div>
            </div>
          )}

          {/* Next Routine Admission Bar */}
          <div
            data-testid="next-routine-admission"
            className="bg-white border border-slate-200 rounded-2xl shadow-sm px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-2"
          >
            <span className="text-xs sm:text-sm font-semibold text-slate-500">
              Next routine admission
            </span>
            {loading && !rotationState && !rotationError ? (
              <span className="text-xs sm:text-sm font-bold text-slate-400">Loading...</span>
            ) : rotationError || !nextTeam ? (
              <span className="text-xs sm:text-sm font-bold text-red-600">
                Rotation state unavailable
              </span>
            ) : (
              <span className="text-xs sm:text-sm font-extrabold">
                <span className={getTeamTextColorClass(nextTeam)}>{nextTeam}</span>
                <span className="text-slate-300 mx-1.5">&middot;</span>
                <span className="text-slate-900">
                  {nextConsultant || 'Consultant not assigned'}
                </span>
              </span>
            )}
          </div>

          {/* Current Consultant Roster Summary */}
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                Active Consultant Roster
              </p>
            </div>
            {rosterError ? (
              <p className="text-xs font-bold text-red-600">{rosterError}</p>
            ) : loading && roster.length === 0 ? (
              <p className="text-xs font-semibold text-slate-400">Loading roster...</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {rosterTeams.map((team) => {
                  const assignedName = rosterByTeam.get(team);
                  return (
                    <div
                      key={team}
                      className="flex flex-col p-2.5 rounded-xl bg-slate-50/70 border border-slate-100"
                    >
                      <span
                        className={`self-start px-2 py-0.5 rounded-md text-[10px] font-black border ${getTeamBadgeClasses(team)}`}
                      >
                        {team}
                      </span>
                      <p className="mt-1.5 text-xs font-bold text-slate-800 truncate" title={assignedName ?? 'Unassigned'}>
                        {assignedName || 'Unassigned'}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : (
        <section aria-label="Consultant Team Overview" className="w-full max-w-5xl px-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">
              ASSIGNED TEAM OVERVIEW
            </h3>
            <button
              type="button"
              onClick={() => void refreshClinicalData({ silent: true })}
              disabled={refreshing}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-all shadow-sm disabled:opacity-50"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-emerald-600' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>

          {error ? (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-red-700">
                  Connection Error
                </p>
                <p className="text-sm font-medium text-red-700 mt-1">{error}</p>
              </div>
              <button
                type="button"
                onClick={() => void refreshClinicalData()}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider transition-colors self-start sm:self-auto"
              >
                Retry
              </button>
            </div>
          ) : consultantFrontendTeam ? (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center space-x-3.5">
                <span
                  className={`px-3 py-1.5 rounded-xl text-xs font-black border ${getTeamBadgeClasses(consultantFrontendTeam)}`}
                >
                  {consultantFrontendTeam}
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Assigned Consultant Roster
                  </p>
                  <p className="text-sm font-extrabold text-slate-900 mt-0.5">
                    {consultantRosterName || 'Assigned Consultant'}
                  </p>
                </div>
              </div>

              <div className="sm:text-right">
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                  Team 48h Admissions
                </p>
                <p className="text-2xl font-black text-slate-900 mt-0.5">
                  {loading ? '...' : admissions.length}
                </p>
              </div>
            </div>
          ) : (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
              <p className="text-xs font-black uppercase tracking-wider text-amber-800">
                No Active Team Assignment
              </p>
              <p className="text-sm font-medium text-amber-900 mt-1">
                You are not currently assigned to a CTU or CDU team on the roster. You may register new admissions, and team patient lists remain unavailable until assigned.
              </p>
            </div>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-5xl px-4">
        {/* Add Patient Card */}
        <button
          type="button"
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
          type="button"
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
              {isConsultant
                ? consultantFrontendTeam
                  ? `View admitted patients assigned to ${consultantFrontendTeam}.`
                  : 'View admissions when assigned to a CTU or CDU team.'
                : 'View admitted patients and their assigned teams.'}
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
              img.dataset.fallbackAttempted = 'true';
              img.src = 'https://upload.wikimedia.org/wikipedia/en/5/53/King_Saud_Medical_City_Logo.png';
            } else {
              img.style.display = 'none';
            }
          }}
        />
      </div>
    </div>
  );
};

export default HomeView;
