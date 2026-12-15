import React, { useEffect, useState } from 'react';
import AccountStatusGate from './components/AccountStatusGate';
import AddPatientView from './components/AddPatientView';
import AdmissionsTableView from './components/AdmissionsTableView';
import HomeView from './components/HomeView';
import Layout from './components/Layout';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ClinicalProvider } from './contexts/ClinicalContext';
import { formatRoleLabel } from './services/authService';
import { ViewState } from './types';

const ClinicalWorkspace: React.FC<{
  currentView: ViewState;
  onNavigate: (view: ViewState) => void;
}> = ({ currentView, onNavigate }) => {
  switch (currentView) {
    case 'HOME':
      return <HomeView onNavigate={onNavigate} />;
    case 'ADD_PATIENT':
      return <AddPatientView />;
    case 'VIEW_ADMISSIONS':
      return <AdmissionsTableView />;
    default:
      return <HomeView onNavigate={onNavigate} />;
  }
};

const AppShell: React.FC = () => {
  const { accountStatus, profile, authorizedRole, user, signOut } = useAuth();
  const [currentView, setCurrentView] = useState<ViewState>('HOME');

  const isApproved = accountStatus === 'approved_active';

  // Reset navigation back to HOME whenever account signs out or identity changes
  useEffect(() => {
    if (!isApproved) {
      setCurrentView('HOME');
    }
  }, [isApproved, user?.id]);

  return (
    <Layout
      currentView={currentView}
      onNavigate={isApproved ? setCurrentView : undefined}
      showBackToMenu={isApproved}
      userName={isApproved ? profile?.full_name ?? user?.email ?? null : null}
      roleLabel={isApproved ? formatRoleLabel(authorizedRole) : null}
      onSignOut={isApproved ? () => void signOut() : undefined}
    >
      <AccountStatusGate>
        <ClinicalProvider>
          <ClinicalWorkspace currentView={currentView} onNavigate={setCurrentView} />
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
