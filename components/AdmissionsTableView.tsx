import React, { useEffect, useMemo, useState } from 'react';
import { db, isFirebaseConfigured } from '../services/firebase';
import { storageService } from '../services/storageService';
import { 
  collection, 
  getDocs, 
  orderBy, 
  query 
} from 'firebase/firestore';

import { CTUTeam, Admission } from '../types';
import { CTU_ORDER } from '../constants';

const AdmissionsTableView: React.FC = () => {
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [filter, setFilter] = useState<string>('All');

  useEffect(() => {
    const loadAdmissions = async () => {
      if (!isFirebaseConfigured || !db) {
        setAdmissions(storageService.getAdmissions());
        return;
      }

      try {
        const q = query(
          collection(db, 'admissions'),
          orderBy('createdAt', 'desc')
        );

        const snap = await getDocs(q);

        const data = snap.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })) as Admission[];

        setAdmissions(data);
      } catch (error) {
        console.error('Failed to load admissions from Firestore', error);
        setAdmissions(storageService.getAdmissions());
      }
    };

    loadAdmissions();
  }, []);

  const isCduRecord = (admission: Admission) =>
    admission.admissionType === 'CDU' || admission.assignedCTU === 'CDU';

  const ctuAdmissions = useMemo(
    () => admissions.filter(a => !isCduRecord(a)),
    [admissions]
  );

  const cduAdmissions = useMemo(
    () => admissions.filter(a => isCduRecord(a)),
    [admissions]
  );

  const stats = useMemo(() => {
    const counts = CTU_ORDER.reduce((acc, team) => {
      acc[team] = ctuAdmissions.filter(a => a.assignedCTU === team).length;
      return acc;
    }, {} as Record<CTUTeam, number>);
    
    return {
      total: ctuAdmissions.length,
      ...counts
    };
  }, [ctuAdmissions]);

  const filteredAdmissions = useMemo(() => {
    if (filter === 'All') return ctuAdmissions;
    return ctuAdmissions.filter(a => a.assignedCTU === filter);
  }, [ctuAdmissions, filter]);

  const formatDate = (value: any) => {
    if (!value) return '-';

    // Firestore Timestamp → Date
    if (typeof value?.toDate === 'function') {
      return value.toDate().toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }

    return new Date(value).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getTeamColorClasses = (team: CTUTeam | 'CDU') => {
    switch (team) {
      case CTUTeam.A: return 'bg-blue-50 text-blue-600 border-blue-100';
      case CTUTeam.B: return 'bg-indigo-50 text-indigo-600 border-indigo-100';
      case CTUTeam.C: return 'bg-emerald-50 text-emerald-600 border-emerald-100';
      case CTUTeam.D: return 'bg-amber-50 text-amber-600 border-amber-100';
      case CTUTeam.E: return 'bg-purple-50 text-purple-600 border-purple-100';
      case 'CDU': return 'bg-cyan-50 text-teal-700 border-cyan-200';
      default: return 'bg-slate-50 text-slate-600 border-slate-100';
    }
  };

  return (
    <div className="space-y-10">
      <section>
        <div className="flex items-center justify-between mb-6">
          <div className="flex flex-col">
            <h3 className="text-xl font-black text-slate-900 tracking-tight">Assignment Distribution</h3>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
              Active Admissions (Last 48 Hours)
            </p>
          </div>
          <div className="flex items-center space-x-2 px-3 py-1.5 bg-amber-50 text-amber-600 text-[9px] font-black uppercase tracking-widest rounded-lg border border-amber-100">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
            </span>
            <span>Records Auto-Clear After 48h</span>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="relative overflow-hidden bg-slate-900 text-white p-5 rounded-2xl shadow-xl shadow-slate-200 group">
            <div className="absolute top-0 right-0 w-16 h-16 bg-white/5 rounded-full -mr-8 -mt-8 transition-transform group-hover:scale-150 duration-500"></div>
            <p className="text-[10px] uppercase font-bold text-slate-400 tracking-[0.2em] mb-1">Total Census</p>
            <p className="text-3xl font-black">{stats.total}</p>
          </div>
          {CTU_ORDER.map(team => (
            <div key={team} className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm hover:border-emerald-200 transition-colors">
              <p className="text-[10px] uppercase font-bold text-slate-400 tracking-[0.2em] mb-1">{team.split('-')[1]}</p>
              <div className="flex items-end space-x-2">
                <p className="text-3xl font-black text-slate-900">{stats[team as CTUTeam]}</p>
                <div className="mb-1 w-full h-1.5 bg-slate-50 rounded-full overflow-hidden">
                  <div 
                    className={`h-full transition-all duration-1000 ${getTeamColorClasses(team as CTUTeam).split(' ')[1].replace('text-', 'bg-')}`} 
                    style={{ width: `${stats.total > 0 ? (stats[team as CTUTeam] / stats.total) * 100 : 0}%` }}
                  ></div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/50 overflow-hidden">
        <div className="p-6 bg-slate-50/50 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-center gap-6">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 bg-slate-900 rounded-xl flex items-center justify-center shadow-lg shadow-slate-200">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
              </svg>
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-900">Patient Dashboard</h3>
              <p className="text-xs font-medium text-slate-400">Chronological Admission Record</p>
            </div>
          </div>
          
          <div className="flex items-center space-x-3 w-full sm:w-auto">
            <label htmlFor="team-filter" className="text-[10px] font-black uppercase tracking-widest text-slate-400">Filter Unit:</label>
            <div className="relative w-full sm:w-48">
              <select
                id="team-filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="appearance-none w-full bg-white border-2 border-slate-200 hover:border-emerald-400 text-slate-900 font-bold px-4 py-2.5 rounded-xl text-sm outline-none transition-all shadow-sm focus:ring-4 focus:ring-emerald-50"
              >
                <option value="All">All Active Units</option>
                {CTU_ORDER.map(team => (
                  <option key={team} value={team}>{team}</option>
                ))}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-400">
                <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
              </div>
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
                      {Boolean(admission.isSafetyAdmission) && (
                        <span className="mt-1 inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-50 text-red-600 border border-red-100">
                          Safety Admission
                        </span>
                      )}
                    </td>
                    <td className="px-8 py-5 text-sm font-medium text-slate-600 max-w-md">
                      <div className="line-clamp-1 group-hover:line-clamp-none transition-all">
                        {admission.reason}
                      </div>
                    </td>
                    <td className="px-8 py-5 text-center">
                      <span className={`inline-flex items-center px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider border ${getTeamColorClasses(admission.assignedCTU)}`}>
                        {admission.assignedCTU}
                      </span>
                    </td>
                    <td className="px-8 py-5 whitespace-nowrap text-right text-xs font-bold text-slate-400">
                      {formatDate(admission.createdAt)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="px-8 py-24 text-center">
                    <div className="flex flex-col items-center justify-center">
                      <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-slate-200" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                      </div>
                      <p className="text-slate-400 font-bold tracking-widest uppercase text-[10px]">No Recent Admissions</p>
                      <p className="text-slate-300 text-[10px] mt-1">Records are only kept for 48 hours.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Clinical Decision Unit (CDU) Admissions Section */}
      <section aria-label="CDU Admissions" className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col">
            <h3 className="text-xl font-black text-slate-900 tracking-tight">Clinical Decision Unit (CDU)</h3>
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">
              Independent Short-Stay Admissions (Last 48 Hours)
            </p>
          </div>
          <div className="bg-white border border-cyan-200 px-5 py-3 rounded-2xl shadow-sm flex items-center space-x-4 self-start sm:self-auto">
            <div>
              <p className="text-[10px] uppercase font-bold text-teal-700 tracking-[0.2em]">CDU Census</p>
              <p data-testid="cdu-count" className="text-2xl font-black text-slate-900 leading-tight">{cduAdmissions.length}</p>
            </div>
            <span className="inline-flex items-center px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider border bg-cyan-50 text-teal-700 border-cyan-200">
              CDU
            </span>
          </div>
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
                        {Boolean(admission.isSafetyAdmission) && (
                          <span className="mt-1 inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-50 text-red-600 border border-red-100">
                            Safety Admission
                          </span>
                        )}
                      </td>
                      <td className="px-8 py-5 text-sm font-medium text-slate-600 max-w-md">
                        <div className="line-clamp-1 group-hover:line-clamp-none transition-all">
                          {admission.reason}
                        </div>
                      </td>
                      <td className="px-8 py-5 text-center">
                        <span className={`inline-flex items-center px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider border ${getTeamColorClasses('CDU')}`}>
                          CDU
                        </span>
                      </td>
                      <td className="px-8 py-5 whitespace-nowrap text-right text-xs font-bold text-slate-400">
                        {formatDate(admission.createdAt)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="px-8 py-16 text-center">
                      <div className="flex flex-col items-center justify-center">
                        <div className="w-14 h-14 bg-cyan-50 rounded-full flex items-center justify-center mb-3">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-cyan-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M2 4v16M2 8h18a2 2 0 012 2v10M2 17h20M6 8v9" />
                          </svg>
                        </div>
                        <p className="text-slate-400 font-bold tracking-widest uppercase text-[10px]">No Active CDU Admissions</p>
                        <p className="text-slate-300 text-[10px] mt-1">Records are only kept for 48 hours.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};

export default AdmissionsTableView;
