import React, { useMemo, useState } from 'react';
import { CTU_ORDER, mapDbTeamToFrontend } from '../constants';
import { useAuth } from '../contexts/AuthContext';
import { useClinical } from '../contexts/ClinicalContext';
import { isAdminRole } from '../services/adminService';
import { Admission, CTUTeam } from '../types';
import CorrectAdmissionModal from './CorrectAdmissionModal';

const AdmissionsTableView: React.FC = () => {
  const { authorizedRole, authorizedTeam } = useAuth();
  const {
    admissions,
    loading,
    refreshing,
    error,
    refreshClinicalData
  } = useClinical();

  const [filter, setFilter] = useState<string>('All');
  const [editingAdmission, setEditingAdmission] = useState<Admission | null>(null);
  const [correctionSuccess, setCorrectionSuccess] = useState<string | null>(null);

  const isConsultant = authorizedRole === 'consultant';
  const isAdmin = isAdminRole(authorizedRole);
  const consultantFrontendTeam = authorizedTeam ? mapDbTeamToFrontend(authorizedTeam) : null;

  const isCduRecord = (admission: Admission) =>
    admission.admissionType === 'CDU' || admission.assignedCTU === 'CDU';

  const ctuAdmissions = useMemo(
    () => admissions.filter((a) => !isCduRecord(a)),
    [admissions]
  );

  const cduAdmissions = useMemo(
    () => admissions.filter((a) => isCduRecord(a)),
    [admissions]
  );

  const stats = useMemo(() => {
    const counts = CTU_ORDER.reduce((acc, team) => {
      acc[team] = ctuAdmissions.filter((a) => a.assignedCTU === team).length;
      return acc;
    }, {} as Record<CTUTeam, number>);

    return {
      total: ctuAdmissions.length,
      ...counts
    };
  }, [ctuAdmissions]);

  const filteredAdmissions = useMemo(() => {
    if (isConsultant || filter === 'All') return ctuAdmissions;
    return ctuAdmissions.filter((a) => a.assignedCTU === filter);
  }, [ctuAdmissions, filter, isConsultant]);

  const formatDate = (value: string) => {
    if (!value) return '-';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '-';
    return parsed.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const getTeamColorClasses = (team: CTUTeam | 'CDU') => {
    switch (team) {
      case CTUTeam.A:
        return 'bg-blue-50 text-blue-600 border-blue-100';
      case CTUTeam.B:
        return 'bg-indigo-50 text-indigo-600 border-indigo-100';
      case CTUTeam.C:
        return 'bg-emerald-50 text-emerald-600 border-emerald-100';
      case CTUTeam.D:
        return 'bg-amber-50 text-amber-600 border-amber-100';
      case CTUTeam.E:
        return 'bg-purple-50 text-purple-600 border-purple-100';
      case 'CDU':
        return 'bg-cyan-50 text-teal-700 border-cyan-200';
      default:
        return 'bg-slate-50 text-slate-600 border-slate-100';
    }
  };

  if (error) {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <div className="bg-white border border-red-200 rounded-3xl shadow-xl p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 flex items-center justify-center text-red-600">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h3 className="text-xl font-black text-slate-900">Unable to Load Admissions</h3>
          <p className="text-sm font-medium text-red-700">{error}</p>
          <button
            type="button"
            onClick={() => void refreshClinicalData()}
            className="px-6 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black uppercase tracking-[0.2em] transition-all"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (loading && admissions.length === 0) {
    return (
      <div className="max-w-md mx-auto py-16">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-10 text-center space-y-4">
          <div className="w-10 h-10 mx-auto rounded-full border-4 border-slate-200 border-t-emerald-600 animate-spin"></div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-500">
            Loading Admissions
          </p>
        </div>
      </div>
    );
  }

  if (isConsultant && !consultantFrontendTeam) {
    return (
      <div className="max-w-xl mx-auto py-8">
        <div className="bg-white border border-amber-200 rounded-3xl shadow-lg p-8 text-center space-y-3">
          <span className="inline-flex px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] bg-amber-50 text-amber-700 border border-amber-200">
            No Assigned Team
          </span>
          <h3 className="text-xl font-black text-slate-900">Patient List Unavailable</h3>
          <p className="text-sm text-slate-600">
            You are not currently assigned to a CTU or CDU team on the consultant roster. You may register new patients, and your team&apos;s admissions will appear here once assigned.
          </p>
        </div>
      </div>
    );
  }

  const showCtuSection = !isConsultant || consultantFrontendTeam !== 'CDU';
  const showCduSection = !isConsultant || consultantFrontendTeam === 'CDU';

  return (
    <div className="space-y-10">
      {correctionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-emerald-900">{correctionSuccess}</p>
          <button
            type="button"
            onClick={() => setCorrectionSuccess(null)}
            className="text-xs font-black uppercase tracking-wider text-emerald-700 hover:text-emerald-900"
          >
            Dismiss
          </button>
        </div>
      )}

      {!isConsultant && (
        <section>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="flex flex-col">
              <h3 className="text-xl font-black text-slate-900 tracking-tight">
                Assignment Distribution
              </h3>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
                Active Admissions (Last 48 Hours)
              </p>
            </div>
            <div className="flex items-center gap-3 self-start sm:self-auto">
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
              <div className="flex items-center space-x-2 px-3 py-1.5 bg-amber-50 text-amber-600 text-[9px] font-black uppercase tracking-widest rounded-lg border border-amber-100">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                </span>
                <span>48-Hour Active Window</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="relative overflow-hidden bg-slate-900 text-white p-5 rounded-2xl shadow-xl shadow-slate-200 group">
              <div className="absolute top-0 right-0 w-16 h-16 bg-white/5 rounded-full -mr-8 -mt-8 transition-transform group-hover:scale-150 duration-500"></div>
              <p className="text-[10px] uppercase font-bold text-slate-400 tracking-[0.2em] mb-1">
                Total Census
              </p>
              <p className="text-3xl font-black">{stats.total}</p>
            </div>
            {CTU_ORDER.map((team) => (
              <div
                key={team}
                className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm hover:border-emerald-200 transition-colors"
              >
                <p className="text-[10px] uppercase font-bold text-slate-400 tracking-[0.2em] mb-1">
                  {team.split('-')[1]}
                </p>
                <div className="flex items-end space-x-2">
                  <p className="text-3xl font-black text-slate-900">{stats[team as CTUTeam]}</p>
                  <div className="mb-1 w-full h-1.5 bg-slate-50 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-1000 ${getTeamColorClasses(team as CTUTeam)
                        .split(' ')[1]
                        .replace('text-', 'bg-')}`}
                      style={{
                        width: `${stats.total > 0 ? (stats[team as CTUTeam] / stats.total) * 100 : 0}%`
                      }}
                    ></div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {showCtuSection && (
        <section className="bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/50 overflow-hidden">
          <div className="p-6 bg-slate-50/50 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-6">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 bg-slate-900 rounded-xl flex items-center justify-center shadow-lg shadow-slate-200">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {isConsultant && consultantFrontendTeam
                    ? `${consultantFrontendTeam} Admissions`
                    : 'Patient Dashboard'}
                </h3>
                <p className="text-xs font-medium text-slate-400">
                  Chronological Admission Record (Last 48 Hours)
                </p>
              </div>
            </div>

            {!isConsultant ? (
              <div className="flex items-center space-x-3 w-full sm:w-auto">
                <label htmlFor="team-filter" className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  Filter Unit:
                </label>
                <div className="relative w-full sm:w-48">
                  <select
                    id="team-filter"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    className="appearance-none w-full bg-white border-2 border-slate-200 hover:border-emerald-400 text-slate-900 font-bold px-4 py-2.5 rounded-xl text-sm outline-none transition-all shadow-sm focus:ring-4 focus:ring-emerald-50"
                  >
                    <option value="All">All Active Units</option>
                    {CTU_ORDER.map((team) => (
                      <option key={team} value={team}>
                        {team}
                      </option>
                    ))}
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-400">
                    <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
                      <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z" />
                    </svg>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void refreshClinicalData({ silent: true })}
                disabled={refreshing}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-all shadow-sm disabled:opacity-50"
              >
                <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-400 text-[10px] uppercase tracking-[0.2em] font-black">
                  <th className="px-8 py-4 border-b border-slate-100">MRN</th>
                  <th className="px-8 py-4 border-b border-slate-100">Indication</th>
                  <th className="px-8 py-4 border-b border-slate-100 text-center">Unit Assignment</th>
                  <th className="px-8 py-4 border-b border-slate-100 text-right">Registered</th>
                  {isAdmin && (
                    <th className="px-6 py-4 border-b border-slate-100 text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAdmissions.length > 0 ? (
                  filteredAdmissions.map((admission) => (
                    <tr key={admission.id} className="hover:bg-slate-50/50 transition-colors group">
                      <td className="px-8 py-5 whitespace-nowrap">
                        <div className="font-mono text-sm font-bold text-slate-900">
                          {admission.mrn}
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {Boolean(admission.isSafetyAdmission) && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-50 text-red-600 border border-red-100">
                              Safety Admission
                            </span>
                          )}
                          {Boolean(admission.isReadmission) && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-100">
                              7-Day Readmission
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-8 py-5 text-sm font-medium text-slate-600 max-w-md">
                        <div className="line-clamp-1 group-hover:line-clamp-none transition-all">
                          {admission.reason}
                        </div>
                      </td>
                      <td className="px-8 py-5 text-center">
                        <span
                          className={`inline-flex items-center px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider border ${getTeamColorClasses(
                            admission.assignedCTU
                          )}`}
                        >
                          {admission.assignedCTU}
                        </span>
                        {admission.consultantName && (
                          <p className="mt-1 text-[11px] font-semibold text-slate-500">
                            {admission.consultantName}
                          </p>
                        )}
                      </td>
                      <td className="px-8 py-5 whitespace-nowrap text-right text-xs font-bold text-slate-400">
                        {formatDate(admission.createdAt)}
                      </td>
                      {isAdmin && (
                        <td className="px-6 py-5 whitespace-nowrap text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectionSuccess(null);
                              setEditingAdmission(admission);
                            }}
                            className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-100 hover:bg-slate-900 text-slate-700 hover:text-white transition-colors"
                          >
                            Correct
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={isAdmin ? 5 : 4} className="px-8 py-24 text-center">
                      <div className="flex flex-col items-center justify-center">
                        <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-slate-200" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                        </div>
                        <p className="text-slate-400 font-bold tracking-widest uppercase text-[10px]">
                          No Recent Admissions
                        </p>
                        <p className="text-slate-300 text-[10px] mt-1">
                          Showing admissions from the last 48 hours.
                        </p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Clinical Decision Unit (CDU) Admissions Section */}
      {showCduSection && (
        <section aria-label="CDU Admissions" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-col">
              <h3 className="text-xl font-black text-slate-900 tracking-tight">
                Clinical Decision Unit (CDU)
              </h3>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
                Independent Short-Stay Admissions (Last 48 Hours)
              </p>
            </div>
            {!isConsultant ? (
              <div className="bg-white border border-cyan-200 px-5 py-3 rounded-2xl shadow-sm flex items-center space-x-4 self-start sm:self-auto">
                <div>
                  <p className="text-[10px] uppercase font-bold text-teal-700 tracking-[0.2em]">
                    CDU Census
                  </p>
                  <p data-testid="cdu-count" className="text-2xl font-black text-slate-900 leading-tight">
                    {cduAdmissions.length}
                  </p>
                </div>
                <span className="inline-flex items-center px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider border bg-cyan-50 text-teal-700 border-cyan-200">
                  CDU
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void refreshClinicalData({ silent: true })}
                disabled={refreshing}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-white border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-all shadow-sm disabled:opacity-50 self-start sm:self-auto"
              >
                <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/50 overflow-hidden">
            <div className="p-6 bg-slate-50/50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-cyan-600 rounded-xl flex items-center justify-center shadow-lg shadow-cyan-100">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M2 4v16M2 8h18a2 2 0 012 2v10M2 17h20M6 8v9" />
                  </svg>
                </div>
                <div>
                  <h4 className="text-lg font-black text-slate-900">CDU Admissions</h4>
                  <p className="text-xs font-medium text-slate-400">Short-Stay Admission Record</p>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-400 text-[10px] uppercase tracking-[0.2em] font-black">
                    <th className="px-8 py-4 border-b border-slate-100">MRN</th>
                    <th className="px-8 py-4 border-b border-slate-100">Indication</th>
                    <th className="px-8 py-4 border-b border-slate-100 text-center">Unit Assignment</th>
                    <th className="px-8 py-4 border-b border-slate-100 text-right">Registered</th>
                    {isAdmin && (
                      <th className="px-6 py-4 border-b border-slate-100 text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cduAdmissions.length > 0 ? (
                    cduAdmissions.map((admission) => (
                      <tr key={admission.id} className="hover:bg-slate-50/50 transition-colors group">
                        <td className="px-8 py-5 whitespace-nowrap">
                          <div className="font-mono text-sm font-bold text-slate-900">
                            {admission.mrn}
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-1">
                            {Boolean(admission.isSafetyAdmission) && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-50 text-red-600 border border-red-100">
                                Safety Admission
                              </span>
                            )}
                            {Boolean(admission.isReadmission) && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-100">
                                7-Day Readmission
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-8 py-5 text-sm font-medium text-slate-600 max-w-md">
                          <div className="line-clamp-1 group-hover:line-clamp-none transition-all">
                            {admission.reason}
                          </div>
                        </td>
                        <td className="px-8 py-5 text-center">
                          <span
                            className={`inline-flex items-center px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider border ${getTeamColorClasses(
                              'CDU'
                            )}`}
                          >
                            CDU
                          </span>
                          {admission.consultantName && (
                            <p className="mt-1 text-[11px] font-semibold text-slate-500">
                              {admission.consultantName}
                            </p>
                          )}
                        </td>
                        <td className="px-8 py-5 whitespace-nowrap text-right text-xs font-bold text-slate-400">
                          {formatDate(admission.createdAt)}
                        </td>
                        {isAdmin && (
                          <td className="px-6 py-5 whitespace-nowrap text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectionSuccess(null);
                                setEditingAdmission(admission);
                              }}
                              className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-100 hover:bg-slate-900 text-slate-700 hover:text-white transition-colors"
                            >
                              Correct
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={isAdmin ? 5 : 4} className="px-8 py-16 text-center">
                        <div className="flex flex-col items-center justify-center">
                          <div className="w-14 h-14 bg-cyan-50 rounded-full flex items-center justify-center mb-3">
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-cyan-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M2 4v16M2 8h18a2 2 0 012 2v10M2 17h20M6 8v9" />
                            </svg>
                          </div>
                          <p className="text-slate-400 font-bold tracking-widest uppercase text-[10px]">
                            No Active CDU Admissions
                          </p>
                          <p className="text-slate-300 text-[10px] mt-1">
                            Showing admissions from the last 48 hours.
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {isAdmin && (
        <CorrectAdmissionModal
          admission={editingAdmission}
          onClose={() => setEditingAdmission(null)}
          onCorrected={(msg) => {
            setEditingAdmission(null);
            setCorrectionSuccess(msg);
          }}
        />
      )}
    </div>
  );
};

export default AdmissionsTableView;
