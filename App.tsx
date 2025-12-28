
import React, { useState } from 'react';
import Layout from './components/Layout';
import HomeView from './components/HomeView';
import AddPatientView from './components/AddPatientView';
import AdmissionsTableView from './components/AdmissionsTableView';
import { ViewState } from './types';
import { db } from "./services/firebase";


const App: React.FC = () => {
  console.log("Firestore DB:", db);

  const [currentView, setCurrentView] = useState<ViewState>('HOME');

  const renderView = () => {
    switch (currentView) {
      case 'HOME':
        return <HomeView onNavigate={setCurrentView} />;
      case 'ADD_PATIENT':
        return <AddPatientView />;
      case 'VIEW_ADMISSIONS':
        return <AdmissionsTableView />;
      default:
        return <HomeView onNavigate={setCurrentView} />;
    }
  };

  return (
    <Layout currentView={currentView} onNavigate={setCurrentView}>
      {renderView()}
    </Layout>
  );
};

export default App;
