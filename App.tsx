import React from 'react';
import AccountStatusGate from './components/AccountStatusGate';
import Layout from './components/Layout';
import { mapDbTeamToFrontend } from './constants';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { formatRoleLabel } from './services/authService';

const TemporaryAuthenticatedWorkspace: React.FC = () => {
  const { profile, user, authorizedRole, authorizedTeam, signOut } = useAuth();

  const displayName = profile?.full_name || user?.email || 'Authenticated Physician';
  const roleLabel = formatRoleLabel(authorizedRole);
  const assignedTeamLabel = authorizedTeam ? mapDbTeamToFrontend(authorizedTeam) : null;

  return (
    <div className="max-w-xl mx-auto py-8">
      <div className="bg-white rounded-[2.5rem] shadow-2xl shadow-slate-200/60 border border-slate-200 overflow-hidden">
        <div className="h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-500"></div>

        <div className="p-8 sm:p-10 space-y-6">
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] border bg-emerald-50 text-emerald-700 border-emerald-200">
              Authenticated Session
            </span>
            <h2 className="mt-4 text-3xl font-black text-slate-900 tracking-tight">
              Welcome to CTUFLOW
            </h2>
            <p className="mt-2 text-sm font-medium text-slate-500">
              Clinical workspace integration in progress.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                Full Name
              </p>
              <p className="mt-1 text-base font-bold text-slate-900">{displayName}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200/70">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                  Authorized Role
                </p>
                <p className="mt-1 text-sm font-extrabold text-emerald-700">{roleLabel}</p>
              </div>

              {(authorizedTeam || authorizedRole === 'consultant') && (
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                    Assigned Team
                  </p>
                  <p className="mt-1 text-sm font-extrabold text-slate-900">
                    {assignedTeamLabel ?? 'Unassigned'}
                  </p>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full py-4 px-6 rounded-2xl font-black text-xs uppercase tracking-[0.2em] bg-slate-900 hover:bg-slate-800 text-white transition-all shadow-lg shadow-slate-200"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
};

const AppShell: React.FC = () => {
  const { accountStatus, profile, authorizedRole, signOut } = useAuth();
  const isApproved = accountStatus === 'approved_active';

  return (
    <Layout
      showBackToMenu={false}
      userName={isApproved ? profile?.full_name ?? null : null}
      roleLabel={isApproved ? formatRoleLabel(authorizedRole) : null}
      onSignOut={isApproved ? () => void signOut() : undefined}
    >
      <AccountStatusGate>
        <TemporaryAuthenticatedWorkspace />
      </AccountStatusGate>
    </Layout>
  );
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
};

export default App;
