
import React from 'react';
import { ViewState } from '../types';

interface LayoutProps {
  children: React.ReactNode;
  currentView?: ViewState;
  onNavigate?: (view: ViewState) => void;
  userName?: string | null;
  roleLabel?: string | null;
  signingOut?: boolean;
  onSignOut?: () => void;
  showBackToMenu?: boolean;
  onOpenAdminDashboard?: () => void;
}

const Layout: React.FC<LayoutProps> = ({
  children,
  currentView = 'HOME',
  onNavigate,
  userName,
  roleLabel,
  signingOut = false,
  onSignOut,
  showBackToMenu = true,
  onOpenAdminDashboard
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50/50">
      <header className="bg-white/90 backdrop-blur-md sticky top-0 z-50 border-b border-slate-200/60 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap justify-between items-center gap-3">
          <div
            className={`flex items-center space-x-4 group ${onNavigate ? 'cursor-pointer' : ''}`}
            onClick={() => onNavigate?.('HOME')}
          >
            <div className="relative">
              {/* Soft environmental glow */}
              <div className="absolute inset-0 bg-emerald-500/10 blur-xl rounded-full scale-150 group-hover:bg-emerald-500/20 transition-all duration-500"></div>

              {/* Penta-Flow Logo: Light Version */}
              <div className="relative w-11 h-11 bg-white rounded-xl flex items-center justify-center p-1.5 shadow-[0_4px_20px_rgba(0,0,0,0.05)] border border-slate-200 group-hover:scale-105 group-hover:border-emerald-200 transition-all duration-300">
                <svg
                  viewBox="0 0 100 100"
                  xmlns="http://www.w3.org/2000/svg"
                  className="w-full h-full text-emerald-600"
                >
                  <circle
                    cx="50" cy="50" r="36"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray="36 12"
                    strokeDashoffset="25"
                    className="text-emerald-600"
                  />
                  <circle
                    cx="50" cy="50" r="36"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray="36 12"
                    strokeDashoffset="73"
                    className="text-emerald-500 opacity-70"
                  />
                  <circle
                    cx="50" cy="50" r="36"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray="36 12"
                    strokeDashoffset="121"
                    className="text-emerald-400 opacity-50"
                  />
                  <circle
                    cx="50" cy="50" r="36"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray="36 12"
                    strokeDashoffset="169"
                    className="text-emerald-300 opacity-30"
                  />
                  <circle
                    cx="50" cy="50" r="36"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="14"
                    strokeLinecap="round"
                    strokeDasharray="36 12"
                    strokeDashoffset="217"
                    className="text-emerald-200 opacity-20"
                  />

                  <circle cx="50" cy="50" r="4" className="fill-slate-200" />
                </svg>
              </div>
            </div>

            <div className="flex flex-col">
              <h1 className="text-xl font-black tracking-tight text-slate-900 leading-tight">
                CTU<span className="text-emerald-600">FLOW</span>
              </h1>
              <div className="flex items-center space-x-1">
                <span className="h-1 w-1 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-[9px] uppercase tracking-[0.25em] text-slate-400 font-bold">
                  Clinical Admissions
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3">
            {onOpenAdminDashboard && (
              <button
                type="button"
                onClick={onOpenAdminDashboard}
                className={`flex items-center space-x-1.5 px-3.5 py-2 text-xs font-bold uppercase tracking-wider rounded-lg transition-all border shadow-sm ${
                  currentView === 'ADMIN_DASHBOARD'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 hover:bg-slate-900 text-slate-700 hover:text-white border-slate-200 hover:border-slate-900'
                }`}
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <span>Admin Dashboard</span>
              </button>
            )}

            {showBackToMenu && currentView !== 'HOME' && onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('HOME')}
                className="group flex items-center space-x-2 px-4 py-2 text-xs font-bold uppercase tracking-wider bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 rounded-lg transition-all border border-slate-200 hover:border-emerald-200 shadow-sm"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 group-hover:-translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                </svg>
                <span>Back to Menu</span>
              </button>
            )}

            {(userName || roleLabel || onSignOut) && (
              <div className="flex items-center space-x-3">
                {(userName || roleLabel) && (
                  <div className="text-right hidden sm:block">
                    {userName && (
                      <p className="text-xs font-bold text-slate-900 leading-tight max-w-[180px] truncate">
                        {userName}
                      </p>
                    )}
                    {roleLabel && (
                      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-600 mt-0.5">
                        {roleLabel}
                      </p>
                    )}
                  </div>
                )}

                {onSignOut && (
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={onSignOut}
                    className="px-3.5 py-2 text-xs font-bold uppercase tracking-wider bg-slate-50 hover:bg-red-50 text-slate-600 hover:text-red-700 rounded-lg transition-all border border-slate-200 hover:border-red-200 shadow-sm disabled:opacity-60"
                  >
                    {signingOut ? 'Signing Out...' : 'Sign Out'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="flex-grow max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>

      <footer className="bg-white border-t border-slate-200 py-12 text-center">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex flex-col items-center space-y-4">
            <div className="flex justify-center space-x-3">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/40"></span>
              <span className="h-1.5 w-1.5 rounded-full bg-blue-500/40"></span>
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500/40"></span>
            </div>

            <div className="space-y-1">
              <p className="text-slate-900 font-extrabold text-sm tracking-widest uppercase">
                CTU ADMISSIONS SYSTEM
              </p>
              <p className="text-slate-400 text-xs font-medium">
                Clinical Teaching Unit &bull; Flow Management Portal
              </p>
            </div>

            <div className="pt-6 border-t border-slate-100 w-24"></div>

            <p className="text-slate-400 text-[10px] font-bold uppercase tracking-[0.3em]">
              &copy; {new Date().getFullYear()} All rights reserved to Basil Alanazi — AxonFuture
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Layout;
