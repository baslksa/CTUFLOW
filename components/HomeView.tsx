
import React from 'react';
import { ViewState } from '../types';

interface HomeViewProps {
  onNavigate: (view: ViewState) => void;
}

const HomeView: React.FC<HomeViewProps> = ({ onNavigate }) => {
  return (
    <div className="flex flex-col items-center justify-center space-y-12 py-12">
      <div className="text-center max-w-2xl px-4">
        <h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
          <span className="block text-slate-900">Hospital</span>
          <span className="block mt-2 text-transparent bg-clip-text bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600">
            Flow Coordination
          </span>
        </h2>
        <p className="mt-6 text-xl text-slate-500 leading-relaxed font-medium">
          Smart, automated assignments to balance workloads and simplify patient flow.
        </p>
      </div>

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
              Register a patient and instantly assign them to the next available CTU team in the cycle.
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
              Check team workloads, view total admissions, and find patient clinical summaries.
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
      <div className="mt-4 flex flex-col items-center justify-center grayscale opacity-20 pointer-events-none transition-opacity hover:opacity-40">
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
