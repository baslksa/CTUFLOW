import React from 'react';

interface SessionTimeoutModalProps {
  isOpen: boolean;
  remainingSeconds: number;
  signingOut?: boolean;
  onContinue: () => void;
  onSignOut: () => void;
}

const SessionTimeoutModal: React.FC<SessionTimeoutModalProps> = ({
  isOpen,
  remainingSeconds,
  signingOut = false,
  onContinue,
  onSignOut
}) => {
  if (!isOpen) {
    return null;
  }

  const displaySeconds = Math.max(0, Math.floor(remainingSeconds));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-expiring-title"
      aria-describedby="session-expiring-description"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-[2.5rem] shadow-2xl shadow-slate-900/20 border border-slate-200 w-full max-w-md overflow-hidden my-8">
        <div className="h-2 bg-gradient-to-r from-amber-400 via-orange-400 to-red-500"></div>

        <div className="p-8 sm:p-10 space-y-6">
          <div className="flex items-start space-x-4">
            <div className="w-12 h-12 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-center flex-shrink-0">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-6 w-6 text-amber-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.2}
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </div>
            <div>
              <span className="inline-flex px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] bg-amber-50 text-amber-700 border border-amber-200">
                Security Notice
              </span>
              <h2
                id="session-expiring-title"
                className="mt-2 text-2xl font-black text-slate-900 tracking-tight"
              >
                Session Expiring
              </h2>
            </div>
          </div>

          <p
            id="session-expiring-description"
            className="text-sm text-slate-600 leading-relaxed"
          >
            For your security, you will be automatically signed out due to inactivity.
          </p>

          <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl text-center">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
              Automatic Sign-Out In
            </p>
            <p className="mt-1.5 text-4xl font-black text-slate-900 tabular-nums tracking-tight">
              {displaySeconds}
              <span className="text-base font-bold text-slate-500 ml-1.5">
                {displaySeconds === 1 ? 'second' : 'seconds'}
              </span>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              disabled={signingOut}
              onClick={onContinue}
              className="flex-1 py-3.5 px-5 rounded-2xl font-black text-xs uppercase tracking-wider bg-slate-900 hover:bg-emerald-600 text-white transition-all shadow-md shadow-slate-200 disabled:opacity-60"
            >
              Continue Session
            </button>

            <button
              type="button"
              disabled={signingOut}
              onClick={onSignOut}
              className="flex-1 py-3.5 px-5 rounded-2xl font-bold text-xs uppercase tracking-wider bg-slate-100 hover:bg-red-50 text-slate-700 hover:text-red-700 border border-slate-200 hover:border-red-200 transition-all disabled:opacity-60"
            >
              {signingOut ? 'Signing Out...' : 'Sign Out'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SessionTimeoutModal;
