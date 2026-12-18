import React, { useEffect, useState } from 'react';
import AccountStatusGate from './components/AccountStatusGate';
import AddPatientView from './components/AddPatientView';
import AdminDashboardView from './components/AdminDashboardView';
import AdmissionsTableView from './components/AdmissionsTableView';
import HomeView from './components/HomeView';
import Layout from './components/Layout';
import SessionTimeoutModal from './components/SessionTimeoutModal';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ClinicalProvider } from './contexts/ClinicalContext';
import { isAdminRole } from './services/adminService';
import { formatRoleLabel } from './services/authService';
import { ViewState } from './types';

const ClinicalWorkspace: React.FC<{
  currentView: ViewState;
  onNavigate: (view: ViewState) => void;
  canAccessAdmin: boolean;
}> = ({ currentView, onNavigate, canAccessAdmin }) => {
  switch (currentView) {
    case 'HOME':
      return <HomeView onNavigate={onNavigate} />;
    case 'ADD_PATIENT':
      return <AddPatientView />;
    case 'VIEW_ADMISSIONS':
      return <AdmissionsTableView />;
    case 'ADMIN_DASHBOARD':
      return canAccessAdmin ? <AdminDashboardView /> : <HomeView onNavigate={onNavigate} />;
    default:
      return <HomeView onNavigate={onNavigate} />;
  }
};

const AppShell: React.FC = () => {
  const {
    accountStatus,
    profile,
    authorizedRole,
    user,
    signingOut,
    sessionWarningVisible,
    sessionWarningRemainingSeconds,
    continueSession,
    signOut
  } = useAuth();
  const [currentView, setCurrentView] = useState<ViewState>('HOME');

  const isApproved = accountStatus === 'approved_active';
  const canAccessAdmin = isApproved && isAdminRole(authorizedRole);

  // Reset navigation back to HOME whenever account signs out, identity changes, or admin role is lost
  useEffect(() => {
    if (!isApproved) {
      setCurrentView('HOME');
      return;
    }
    if (currentView === 'ADMIN_DASHBOARD' && !canAccessAdmin) {
      setCurrentView('HOME');
    }
  }, [canAccessAdmin, currentView, isApproved, user?.id]);

  return (
    <Layout
      currentView={currentView}
      onNavigate={isApproved ? setCurrentView : undefined}
      showBackToMenu={isApproved}
      onOpenAdminDashboard={canAccessAdmin ? () => setCurrentView('ADMIN_DASHBOARD') : undefined}
      userName={isApproved ? profile?.full_name ?? user?.email ?? null : null}
      roleLabel={isApproved ? formatRoleLabel(authorizedRole) : null}
      signingOut={signingOut}
      onSignOut={isApproved ? () => void signOut() : undefined}
    >
      <AccountStatusGate>
        <ClinicalProvider>
          <ClinicalWorkspace
            currentView={currentView}
            onNavigate={setCurrentView}
            canAccessAdmin={canAccessAdmin}
          />
          <SessionTimeoutModal
            isOpen={isApproved && sessionWarningVisible}
            remainingSeconds={sessionWarningRemainingSeconds}
            signingOut={signingOut}
            onContinue={continueSession}
            onSignOut={() => void signOut({ reason: 'manual' })}
          />
        </ClinicalProvider>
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
