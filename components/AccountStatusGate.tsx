import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { authService } from '../services/authService';
import {
  AUTH_SERVICE_UNAVAILABLE_MESSAGE,
  mapAuthError
} from '../services/authErrorMapper';
import AuthView from './AuthView';

interface AccountStatusGateProps {
  children: React.ReactNode;
}

const StatusCard: React.FC<{
  badge: string;
  title: string;
  description: string;
  tone: 'amber' | 'red' | 'slate' | 'emerald';
  details?: string | null;
  onRefresh?: () => void;
  refreshLabel?: string;
  onResendVerification?: () => void;
  resending?: boolean;
  onSignOut?: () => void;
  signingOut?: boolean;
  actionFeedback?: string | null;
  actionError?: string | null;
}> = ({
  badge,
  title,
  description,
  tone,
  details,
  onRefresh,
  refreshLabel = 'Refresh Status',
  onResendVerification,
  resending = false,
  onSignOut,
  signingOut = false,
  actionFeedback,
  actionError
}) => {
  const toneStyles = {
    amber: {
      bar: 'from-amber-400 via-orange-400 to-amber-500',
      pill: 'bg-amber-50 text-amber-700 border-amber-200'
    },
    red: {
      bar: 'from-red-500 via-rose-500 to-red-600',
      pill: 'bg-red-50 text-red-700 border-red-200'
    },
    slate: {
      bar: 'from-slate-500 via-slate-600 to-slate-700',
      pill: 'bg-slate-100 text-slate-700 border-slate-200'
    },
    emerald: {
      bar: 'from-emerald-500 via-teal-500 to-blue-500',
      pill: 'bg-emerald-50 text-emerald-700 border-emerald-200'
    }
  }[tone];

  return (
    <div className="max-w-lg mx-auto py-8">
      <div className="bg-white rounded-[2.5rem] shadow-2xl shadow-slate-200/60 border border-slate-200 overflow-hidden">
        <div className={`h-2 bg-gradient-to-r ${toneStyles.bar}`}></div>
        <div className="p-8 sm:p-10 space-y-6">
          <div>
            <span
              className={`inline-flex items-center px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] border ${toneStyles.pill}`}
            >
              {badge}
            </span>
            <h2 className="mt-4 text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              {title}
            </h2>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">{description}</p>
          </div>

          {details && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium text-slate-600 break-words">
              {details}
            </div>
          )}

          {actionFeedback && (
            <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-2xl text-sm font-semibold text-emerald-900">
              {actionFeedback}
            </div>
          )}

          {actionError && (
            <div className="p-4 bg-red-50 border border-red-100 rounded-2xl text-sm font-bold text-red-700">
              {actionError}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            {onResendVerification && (
              <button
                type="button"
                disabled={resending}
                onClick={onResendVerification}
                className="flex-1 py-3.5 px-5 rounded-2xl font-bold text-xs uppercase tracking-wider bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-all disabled:opacity-60"
              >
                {resending ? 'Sending...' : 'Resend Verification'}
              </button>
            )}

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="flex-1 py-3.5 px-5 rounded-2xl font-bold text-xs uppercase tracking-wider bg-slate-900 hover:bg-slate-800 text-white transition-all shadow-md shadow-slate-200"
              >
                {refreshLabel}
              </button>
            )}

            {onSignOut && (
              <button
                type="button"
                disabled={signingOut}
                onClick={onSignOut}
                className="flex-1 py-3.5 px-5 rounded-2xl font-bold text-xs uppercase tracking-wider bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-all disabled:opacity-60"
              >
                {signingOut ? 'Signing Out...' : 'Sign Out'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const AccountStatusGate: React.FC<AccountStatusGateProps> = ({ children }) => {
  const {
    user,
    profile,
    authorizedRole,
    accountStatus,
    errorMessage,
    authLinkError,
    clearAuthLinkError,
    refreshAuthorization,
    signingOut,
    signOut
  } = useAuth();

  const [resending, setResending] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleResend = async () => {
    if (!user?.email) return;
    setResending(true);
    setActionFeedback(null);
    setActionError(null);
    clearAuthLinkError();
    try {
      await authService.resendVerificationEmail(user.email);
      setActionFeedback(`Verification email sent to ${user.email}.`);
    } catch (err) {
      setActionError(mapAuthError(err, 'resend_verification'));
    } finally {
      setResending(false);
    }
  };

  switch (accountStatus) {
    case 'loading':
      return (
        <div className="max-w-md mx-auto py-16">
          <div className="bg-white rounded-[2.5rem] shadow-xl shadow-slate-200/60 border border-slate-200 p-10 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full border-4 border-slate-200 border-t-emerald-600 animate-spin"></div>
            <p className="text-sm font-black uppercase tracking-[0.2em] text-slate-500">
              Verifying Session
            </p>
            <p className="text-xs text-slate-400">
              Checking account verification and clinical authorization status...
            </p>
          </div>
        </div>
      );

    case 'config_unavailable':
      return (
        <StatusCard
          badge="Service Unavailable"
          title="Authentication Service Unavailable"
          description="CTUFLOW is temporarily unable to connect to the authentication service. Access is blocked until service availability is restored."
          details={AUTH_SERVICE_UNAVAILABLE_MESSAGE}
          tone="red"
        />
      );

    case 'signed_out':
      return <AuthView initialMode="sign_in" />;

    case 'password_recovery':
      return <AuthView initialMode="recovery" />;

    case 'email_unverified':
      return (
        <StatusCard
          badge="Email Verification Required"
          title="Verify Your Email Address"
          description="Your account email must be verified before your registration can be reviewed or granted clinical access."
          details={user?.email ? `Signed in as ${user.email}` : null}
          tone="amber"
          onResendVerification={user?.email ? handleResend : undefined}
          resending={resending}
          onRefresh={() => void refreshAuthorization()}
          onSignOut={() => void signOut()}
          signingOut={signingOut}
          actionFeedback={actionFeedback}
          actionError={actionError ?? authLinkError?.message ?? null}
        />
      );

    case 'pending_approval':
      return (
        <StatusCard
          badge="Pending Approval"
          title="Administrator Approval Required"
          description="Your email is verified, and your registration is awaiting review by a hospital administrator. Clinical tools remain locked until approval is completed."
          details={
            profile?.full_name
              ? `Applicant: ${profile.full_name}${user?.email ? ` (${user.email})` : ''}`
              : user?.email ?? null
          }
          tone="amber"
          onRefresh={() => void refreshAuthorization()}
          onSignOut={() => void signOut()}
          signingOut={signingOut}
        />
      );

    case 'rejected':
      return (
        <StatusCard
          badge="Access Declined"
          title="Account Registration Declined"
          description="Your registration request was not approved by an administrator. Please contact your CTU administrator if you believe this is an error."
          details={user?.email ? `Account: ${user.email}` : null}
          tone="red"
          onSignOut={() => void signOut()}
          signingOut={signingOut}
        />
      );

    case 'suspended':
      return (
        <StatusCard
          badge="Account Suspended"
          title="Clinical Access Suspended"
          description="Your account is currently suspended or inactive and cannot access clinical records. Please contact a CTU administrator."
          details={user?.email ? `Account: ${user.email}` : null}
          tone="red"
          onSignOut={() => void signOut()}
          signingOut={signingOut}
        />
      );

    case 'missing_profile':
      return (
        <StatusCard
          badge="Profile Unavailable"
          title="Account Profile Not Found"
          description="No matching authorization profile was found for this account. Clinical access cannot proceed."
          details={user?.email ? `Account: ${user.email}` : null}
          tone="slate"
          onRefresh={() => void refreshAuthorization()}
          onSignOut={() => void signOut()}
          signingOut={signingOut}
        />
      );

    case 'service_error':
      return (
        <StatusCard
          badge="Connection Error"
          title="Unable to Verify Authorization"
          description="A network or service error prevented verifying your clinical authorization. Access remains restricted until connectivity is restored."
          details={errorMessage}
          tone="red"
          onRefresh={() => void refreshAuthorization()}
          refreshLabel="Retry Verification"
          onSignOut={() => void signOut()}
          signingOut={signingOut}
        />
      );

    case 'approved_active':
      if (
        profile?.approval_status === 'approved' &&
        profile.is_active &&
        authorizedRole
      ) {
        return <>{children}</>;
      }
      return (
        <StatusCard
          badge="Access Restricted"
          title="Authorization Incomplete"
          description="Your session could not be verified as active and approved."
          tone="red"
          onRefresh={() => void refreshAuthorization()}
          onSignOut={() => void signOut()}
          signingOut={signingOut}
        />
      );

    default:
      return <AuthView initialMode="sign_in" />;
  }
};

export default AccountStatusGate;
