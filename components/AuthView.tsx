import React, { useEffect, useState } from 'react';
import { DB_TO_FRONTEND_TEAM, PASSWORD_MIN_LENGTH } from '../constants';
import { useAuth } from '../contexts/AuthContext';
import { authService } from '../services/authService';
import {
  doPasswordsMatch,
  evaluatePasswordPolicy,
  validateNewPassword,
  type PasswordPolicyEvaluation
} from '../services/passwordPolicy';
import type { DbTeamCode, SelfRegistrationRole } from '../types';

export type AuthScreenMode =
  | 'sign_in'
  | 'sign_up'
  | 'forgot_password'
  | 'resend_verification'
  | 'recovery';

interface AuthViewProps {
  initialMode?: AuthScreenMode;
}

const TEAM_OPTIONS: Array<{ value: DbTeamCode; label: string }> = [
  { value: 'A', label: DB_TO_FRONTEND_TEAM.A },
  { value: 'B', label: DB_TO_FRONTEND_TEAM.B },
  { value: 'C', label: DB_TO_FRONTEND_TEAM.C },
  { value: 'D', label: DB_TO_FRONTEND_TEAM.D },
  { value: 'E', label: DB_TO_FRONTEND_TEAM.E },
  { value: 'CDU', label: DB_TO_FRONTEND_TEAM.CDU }
];

const ROLE_OPTIONS: Array<{ value: SelfRegistrationRole; label: string }> = [
  { value: 'resident', label: 'Resident' },
  { value: 'specialist', label: 'Specialist' },
  { value: 'consultant', label: 'Consultant' }
];

const EyeIcon: React.FC<{ visible: boolean }> = ({ visible }) =>
  visible ? (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
      />
    </svg>
  ) : (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
      />
    </svg>
  );

const RequirementItem: React.FC<{
  met: boolean;
  failed: boolean;
  label: string;
}> = ({ met, failed, label }) => (
  <li
    className={`flex items-start space-x-2 text-xs font-medium ${
      met ? 'text-emerald-700' : failed ? 'text-red-700' : 'text-slate-500'
    }`}
  >
    <span className="mt-0.5 flex-shrink-0" aria-hidden="true">
      {met ? (
        <svg className="h-3.5 w-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.75} d="M5 13l4 4L19 7" />
        </svg>
      ) : failed ? (
        <svg className="h-3.5 w-3.5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.75} d="M6 18L18 6M6 6l12 12" />
        </svg>
      ) : (
        <svg className="h-3.5 w-3.5 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <circle cx="12" cy="12" r="8" strokeWidth={2.25} />
        </svg>
      )}
    </span>
    <span>{label}</span>
  </li>
);

const PasswordRequirementsFeedback: React.FC<{
  id: string;
  evaluation: PasswordPolicyEvaluation;
}> = ({ id, evaluation }) => {
  const { hasInput, minLength, notWhitespaceOnly, withinMaxBytes, notCommonOrRepeated } =
    evaluation.checks;
  const showByteLimitWarning = hasInput && (!withinMaxBytes || evaluation.utf8ByteLength > 60);

  return (
    <div
      id={id}
      aria-live="polite"
      className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2"
    >
      <ul className="space-y-1.5">
        <RequirementItem
          met={minLength && notWhitespaceOnly}
          failed={hasInput && (!minLength || !notWhitespaceOnly)}
          label={
            hasInput && !notWhitespaceOnly
              ? 'Cannot contain only spaces or whitespace'
              : `At least ${evaluation.minLength} characters (${evaluation.charCount}/${evaluation.minLength})`
          }
        />
        <RequirementItem
          met={notCommonOrRepeated}
          failed={hasInput && notWhitespaceOnly && !notCommonOrRepeated}
          label="Not a common or single repeated password"
        />
        <RequirementItem
          met={hasInput && withinMaxBytes}
          failed={hasInput && !withinMaxBytes}
          label={
            showByteLimitWarning
              ? `Maximum ${evaluation.maxUtf8Bytes} UTF-8 bytes (${evaluation.utf8ByteLength}/${evaluation.maxUtf8Bytes})`
              : `Up to ${evaluation.maxUtf8Bytes} UTF-8 bytes`
          }
        />
      </ul>
      <p className="text-[11px] text-slate-500 leading-snug">
        Spaces and passphrases are allowed. Uppercase, numbers, and symbols are optional.
      </p>
    </div>
  );
};

const AuthView: React.FC<AuthViewProps> = ({ initialMode = 'sign_in' }) => {
  const {
    authLinkError,
    clearAuthLinkError,
    signOutAdvisory,
    clearSignOutAdvisory,
    inactivityNotice,
    inactivityNoticeTitle,
    clearInactivityNotice,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    clearPasswordRecovery,
    refreshAuthorization,
    signingOut,
    signOut
  } = useAuth();

  const [mode, setMode] = useState<AuthScreenMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [requestedRole, setRequestedRole] = useState<SelfRegistrationRole>('resident');
  const [requestedTeam, setRequestedTeam] = useState<DbTeamCode | ''>('');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const switchMode = (nextMode: AuthScreenMode) => {
    setMode(nextMode);
    setError(null);
    setInfoMessage(null);
    clearAuthLinkError();
    clearSignOutAdvisory();
    clearInactivityNotice();
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    if (nextMode !== 'sign_up') {
      setPendingVerificationEmail(null);
    }
  };

  const handleRoleChange = (nextRole: SelfRegistrationRole) => {
    setRequestedRole(nextRole);
    if (nextRole !== 'consultant') {
      setRequestedTeam('');
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    clearAuthLinkError();
    clearSignOutAdvisory();
    clearInactivityNotice();

    if (!email.trim() || !password) {
      setError('Please enter your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      await authService.signIn(email, password);
      setPassword('');
      setShowPassword(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    clearAuthLinkError();
    clearSignOutAdvisory();
    clearInactivityNotice();

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      setError('Please enter your full name.');
      return;
    }

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    const passwordCheck = validateNewPassword(password);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error ?? 'Password does not meet security requirements.');
      return;
    }

    if (!doPasswordsMatch(password, confirmPassword)) {
      setError('Passwords do not match.');
      return;
    }

    if (requestedRole === 'consultant' && !requestedTeam) {
      setError('Please select your CTU.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await authService.signUp({
        email: trimmedEmail,
        password,
        fullName: trimmedName,
        requestedRole,
        requestedTeam: requestedRole === 'consultant' ? (requestedTeam as DbTeamCode) : null
      });

      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);

      if (result.needsEmailVerification && !result.session) {
        setPendingVerificationEmail(trimmedEmail);
        setInfoMessage(
          'Account created. Please verify your email address using the link we sent, then wait for administrator approval.'
        );
      } else {
        setInfoMessage(
          'Account created. Email verification and administrator approval are required before accessing clinical tools.'
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create account. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingVerificationEmail) return;
    setError(null);
    setInfoMessage(null);
    setResending(true);

    try {
      await authService.resendVerificationEmail(pendingVerificationEmail);
      setInfoMessage(`Verification email resent to ${pendingVerificationEmail}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to resend verification email.'
      );
    } finally {
      setResending(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    clearAuthLinkError();
    clearSignOutAdvisory();
    clearInactivityNotice();

    if (!email.trim() || !email.trim().includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      await authService.requestPasswordReset(email);
      setInfoMessage(
        'If an account exists for that email address, a password reset link has been sent.'
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to request password reset.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerificationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    clearAuthLinkError();
    clearSignOutAdvisory();
    clearInactivityNotice();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      await authService.resendVerificationEmail(trimmedEmail);
      setInfoMessage(
        `Verification email sent to ${trimmedEmail}. Please check your inbox and follow the new link.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to resend verification email.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const passwordCheck = validateNewPassword(password);
    if (!passwordCheck.valid) {
      setError(passwordCheck.error ?? 'Password does not meet security requirements.');
      return;
    }

    if (!doPasswordsMatch(password, confirmPassword)) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await authService.updatePassword(password);
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);
      clearPasswordRecovery();
      await refreshAuthorization();
      setInfoMessage('Your password has been updated.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update password.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const passwordEvaluation = evaluatePasswordPolicy(password);
  const confirmHasInput = confirmPassword.length > 0;
  const confirmMatches = confirmHasInput && doPasswordsMatch(password, confirmPassword);
  const confirmMismatch = confirmHasInput && !confirmMatches;

  if (mode === 'sign_up' && pendingVerificationEmail) {
    return (
      <div className="max-w-md mx-auto py-6">
        <div className="bg-white rounded-[2.5rem] shadow-2xl shadow-slate-200/60 border border-slate-200 overflow-hidden">
          <div className="h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-500"></div>
          <div className="p-8 sm:p-10 space-y-6">
            <div className="flex items-center space-x-4">
              <div className="w-12 h-12 bg-emerald-500 rounded-2xl flex items-center justify-center shadow-lg shadow-emerald-200 flex-shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              </div>
              <div>
                <h2 className="text-2xl font-black text-slate-900 tracking-tight leading-none">
                  Verify Your Email
                </h2>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400 mt-1.5">
                  Registration Received
                </p>
              </div>
            </div>

            {infoMessage && (
              <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-2xl text-sm font-medium text-emerald-900">
                {infoMessage}
              </div>
            )}

            {error && (
              <div className="p-4 bg-red-50 border border-red-100 rounded-2xl text-sm font-bold text-red-700">
                {error}
              </div>
            )}

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 text-sm text-slate-600">
              <p>
                A verification email has been sent to{' '}
                <span className="font-bold text-slate-900">{pendingVerificationEmail}</span>.
              </p>
              <p className="text-xs text-slate-500">
                After verifying your email address, an administrator must approve your account before you can access clinical tools.
              </p>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                disabled={resending}
                onClick={handleResendVerification}
                className="w-full py-3.5 px-5 rounded-2xl font-bold text-sm bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-all disabled:opacity-60"
              >
                {resending ? 'Sending...' : 'Resend Verification Email'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('sign_in')}
                className="w-full py-3.5 px-5 rounded-2xl font-bold text-xs uppercase tracking-[0.2em] bg-slate-900 hover:bg-slate-800 text-white transition-all"
              >
                Back to Sign In
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto py-4">
      <div className="bg-white rounded-[2.5rem] shadow-2xl shadow-slate-200/60 border border-slate-200 overflow-hidden">
        <div className="h-2 bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-500"></div>

        <div className="p-6 sm:p-10">
          <div className="text-center mb-8">
            <h2 className="text-3xl font-black text-slate-900 tracking-tight">
              {mode === 'sign_in' && 'Physician Sign In'}
              {mode === 'sign_up' && 'Create Account'}
              {mode === 'forgot_password' && 'Reset Password'}
              {mode === 'resend_verification' && 'Resend Verification'}
              {mode === 'recovery' && 'Set New Password'}
            </h2>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400 mt-2">
              CTUFLOW Clinical Access Portal
            </p>
          </div>

          {(mode === 'sign_in' || mode === 'sign_up') && (
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100 rounded-2xl mb-8">
              <button
                type="button"
                onClick={() => switchMode('sign_in')}
                className={`py-2.5 px-4 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                  mode === 'sign_in'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('sign_up')}
                className={`py-2.5 px-4 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                  mode === 'sign_up'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {inactivityNotice && mode !== 'recovery' && (
            <div className="mb-6 p-4 bg-slate-50 border border-slate-300 rounded-2xl space-y-2">
              <div className="flex items-start space-x-3">
                <div className="bg-slate-200 p-1.5 rounded-xl flex-shrink-0">
                  <svg className="h-4 w-4 text-slate-700" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-black uppercase tracking-wider text-slate-900">
                    {inactivityNoticeTitle}
                  </p>
                  <p className="text-sm font-semibold text-slate-700 leading-relaxed">
                    {inactivityNotice}
                  </p>
                </div>
              </div>
              <div className="pl-9">
                <button
                  type="button"
                  onClick={clearInactivityNotice}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 hover:text-slate-950"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {signOutAdvisory && mode !== 'recovery' && (
            <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-2">
              <div className="flex items-start space-x-3">
                <div className="bg-amber-100 p-1.5 rounded-xl flex-shrink-0">
                  <svg className="h-4 w-4 text-amber-700" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-black uppercase tracking-wider text-amber-900">
                    Local Sign-Out Notice
                  </p>
                  <p className="text-sm font-medium text-amber-800 leading-relaxed">
                    {signOutAdvisory}
                  </p>
                </div>
              </div>
              <div className="pl-9">
                <button
                  type="button"
                  onClick={clearSignOutAdvisory}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-amber-800 hover:text-amber-950"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {authLinkError && mode !== 'recovery' && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-2xl space-y-3">
              <div className="flex items-start space-x-3">
                <div className="bg-red-100 p-1.5 rounded-xl flex-shrink-0">
                  <svg className="h-4 w-4 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-black uppercase tracking-wider text-red-800">
                    Authentication Link Issue
                  </p>
                  <p className="text-sm font-semibold text-red-700">{authLinkError.message}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pl-9">
                {authLinkError.typeHint !== 'recovery' && (
                  <button
                    type="button"
                    onClick={() => switchMode('resend_verification')}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 transition-colors"
                  >
                    Resend Verification Email
                  </button>
                )}
                {authLinkError.typeHint !== 'signup' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot_password')}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 transition-colors"
                  >
                    Reset Password
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearAuthLinkError}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-red-700 hover:text-red-900"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-2xl flex items-start space-x-3">
              <div className="bg-red-100 p-1.5 rounded-xl flex-shrink-0">
                <svg className="h-4 w-4 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <p className="text-sm font-bold text-red-700">{error}</p>
            </div>
          )}

          {infoMessage && (
            <div className="mb-6 p-4 bg-emerald-50 border border-emerald-100 rounded-2xl text-sm font-semibold text-emerald-900">
              {infoMessage}
            </div>
          )}

          {mode === 'sign_in' && (
            <form onSubmit={handleSignInSubmit} className="space-y-6">
              <div className="space-y-2">
                <label htmlFor="signin-email" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Email Address
                </label>
                <input
                  id="signin-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="physician@hospital.org"
                  className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-semibold text-slate-900"
                  required
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between ml-1">
                  <label htmlFor="signin-password" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot_password')}
                    className="text-xs font-bold text-emerald-600 hover:text-emerald-700"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="signin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full px-4 py-3.5 pr-12 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-semibold text-slate-900"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600"
                  >
                    <EyeIcon visible={showPassword} />
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || signingOut}
                className="group relative w-full overflow-hidden bg-slate-900 text-white py-4 px-6 rounded-2xl font-black text-sm uppercase tracking-[0.2em] hover:bg-slate-800 transition-all shadow-xl shadow-slate-200 active:scale-[0.98] disabled:opacity-60"
              >
                <div className="absolute inset-0 bg-gradient-to-r from-emerald-600 to-teal-600 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                <span className="relative flex items-center justify-center">
                  {signingOut ? 'Signing Out...' : submitting ? 'Signing In...' : 'Sign In'}
                </span>
              </button>
            </form>
          )}

          {mode === 'sign_up' && (
            <form onSubmit={handleSignUpSubmit} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="signup-fullname" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Full Name
                </label>
                <input
                  id="signup-fullname"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Full Name"
                  className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-semibold text-slate-900"
                  required
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="signup-email" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Email Address
                </label>
                <input
                  id="signup-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="physician@hospital.org"
                  className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-semibold text-slate-900"
                  required
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="signup-role" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Professional Role
                </label>
                <select
                  id="signup-role"
                  value={requestedRole}
                  onChange={(e) => handleRoleChange(e.target.value as SelfRegistrationRole)}
                  className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-bold text-slate-800"
                >
                  {ROLE_OPTIONS.map((roleOpt) => (
                    <option key={roleOpt.value} value={roleOpt.value}>
                      {roleOpt.label}
                    </option>
                  ))}
                </select>
              </div>

              {requestedRole === 'consultant' && (
                <div className="space-y-2">
                  <label htmlFor="signup-team" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                    Please select your CTU
                  </label>
                  <select
                    id="signup-team"
                    value={requestedTeam}
                    onChange={(e) => setRequestedTeam(e.target.value as DbTeamCode | '')}
                    className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-bold text-slate-800"
                    required
                  >
                    <option value="">Select CTU Team</option>
                    {TEAM_OPTIONS.map((teamOpt) => (
                      <option key={teamOpt.value} value={teamOpt.value}>
                        {teamOpt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <label htmlFor="signup-password" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    aria-describedby="signup-password-requirements"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={`Minimum ${PASSWORD_MIN_LENGTH} characters`}
                    className="w-full px-4 py-3.5 pr-12 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-semibold text-slate-900"
                    required
                    minLength={PASSWORD_MIN_LENGTH}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600"
                  >
                    <EyeIcon visible={showPassword} />
                  </button>
                </div>
                <PasswordRequirementsFeedback
                  id="signup-password-requirements"
                  evaluation={passwordEvaluation}
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="signup-confirm-password" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    id="signup-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    aria-describedby={confirmHasInput ? 'signup-confirm-feedback' : undefined}
                    aria-invalid={confirmMismatch || undefined}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    className={`w-full px-4 py-3.5 pr-12 bg-slate-50 border-2 rounded-2xl focus:bg-white focus:ring-4 outline-none transition-all font-semibold text-slate-900 ${
                      confirmMismatch
                        ? 'border-red-300 focus:ring-red-100 focus:border-red-400'
                        : confirmMatches
                          ? 'border-emerald-300 focus:ring-emerald-100 focus:border-emerald-400'
                          : 'border-slate-100 focus:ring-emerald-100 focus:border-emerald-400'
                    }`}
                    required
                    minLength={PASSWORD_MIN_LENGTH}
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showConfirmPassword}
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600"
                  >
                    <EyeIcon visible={showConfirmPassword} />
                  </button>
                </div>
                {confirmHasInput && (
                  <p
                    id="signup-confirm-feedback"
                    role="status"
                    aria-live="polite"
                    className={`text-xs font-semibold ml-1 ${
                      confirmMismatch ? 'text-red-600' : 'text-emerald-700'
                    }`}
                  >
                    {confirmMismatch ? 'Passwords do not match.' : 'Passwords match.'}
                  </p>
                )}
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs text-slate-600 leading-relaxed">
                New accounts require <span className="font-bold text-slate-800">email verification</span> and{' '}
                <span className="font-bold text-slate-800">administrator approval</span> before accessing clinical admissions data.
              </div>

              <button
                type="submit"
                disabled={submitting || signingOut}
                className="group relative w-full overflow-hidden bg-slate-900 text-white py-4 px-6 rounded-2xl font-black text-sm uppercase tracking-[0.2em] hover:bg-slate-800 transition-all shadow-xl shadow-slate-200 active:scale-[0.98] disabled:opacity-60"
              >
                <div className="absolute inset-0 bg-gradient-to-r from-emerald-600 to-teal-600 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                <span className="relative flex items-center justify-center">
                  {signingOut
                    ? 'Signing Out...'
                    : submitting
                      ? 'Creating Account...'
                      : 'Create Account'}
                </span>
              </button>
            </form>
          )}

          {mode === 'forgot_password' && (
            <form onSubmit={handleForgotPasswordSubmit} className="space-y-6">
              <p className="text-sm text-slate-500">
                Enter your registered email address and we will send you instructions to reset your password.
              </p>

              <div className="space-y-2">
                <label htmlFor="reset-email" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Email Address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="physician@hospital.org"
                  className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-semibold text-slate-900"
                  required
                />
              </div>

              <div className="space-y-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="group relative w-full overflow-hidden bg-slate-900 text-white py-4 px-6 rounded-2xl font-black text-sm uppercase tracking-[0.2em] hover:bg-slate-800 transition-all shadow-xl shadow-slate-200 disabled:opacity-60"
                >
                  <div className="absolute inset-0 bg-gradient-to-r from-emerald-600 to-teal-600 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                  <span className="relative">
                    {submitting ? 'Sending Reset Link...' : 'Send Reset Link'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => switchMode('sign_in')}
                  className="w-full py-3 text-xs font-bold uppercase tracking-wider text-slate-500 hover:text-slate-800"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          )}

          {mode === 'resend_verification' && (
            <form onSubmit={handleResendVerificationSubmit} className="space-y-6">
              <p className="text-sm text-slate-500">
                Enter the email address used for your registration and we will send a new verification link.
              </p>

              <div className="space-y-2">
                <label htmlFor="resend-email" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Email Address
                </label>
                <input
                  id="resend-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="physician@hospital.org"
                  className="w-full px-4 py-3.5 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-semibold text-slate-900"
                  required
                />
              </div>

              <div className="space-y-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="group relative w-full overflow-hidden bg-slate-900 text-white py-4 px-6 rounded-2xl font-black text-sm uppercase tracking-[0.2em] hover:bg-slate-800 transition-all shadow-xl shadow-slate-200 disabled:opacity-60"
                >
                  <div className="absolute inset-0 bg-gradient-to-r from-emerald-600 to-teal-600 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                  <span className="relative">
                    {submitting ? 'Sending Verification...' : 'Resend Verification Email'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => switchMode('sign_in')}
                  className="w-full py-3 text-xs font-bold uppercase tracking-wider text-slate-500 hover:text-slate-800"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          )}

          {mode === 'recovery' && (
            <form onSubmit={handleRecoverySubmit} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="recovery-password" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="recovery-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    aria-describedby="recovery-password-requirements"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={`Minimum ${PASSWORD_MIN_LENGTH} characters`}
                    className="w-full px-4 py-3.5 pr-12 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:bg-white focus:ring-4 focus:ring-emerald-100 focus:border-emerald-400 outline-none transition-all font-semibold text-slate-900"
                    required
                    minLength={PASSWORD_MIN_LENGTH}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600"
                  >
                    <EyeIcon visible={showPassword} />
                  </button>
                </div>
                <PasswordRequirementsFeedback
                  id="recovery-password-requirements"
                  evaluation={passwordEvaluation}
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="recovery-confirm-password" className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 block ml-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    id="recovery-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    aria-describedby={confirmHasInput ? 'recovery-confirm-feedback' : undefined}
                    aria-invalid={confirmMismatch || undefined}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className={`w-full px-4 py-3.5 pr-12 bg-slate-50 border-2 rounded-2xl focus:bg-white focus:ring-4 outline-none transition-all font-semibold text-slate-900 ${
                      confirmMismatch
                        ? 'border-red-300 focus:ring-red-100 focus:border-red-400'
                        : confirmMatches
                          ? 'border-emerald-300 focus:ring-emerald-100 focus:border-emerald-400'
                          : 'border-slate-100 focus:ring-emerald-100 focus:border-emerald-400'
                    }`}
                    required
                    minLength={PASSWORD_MIN_LENGTH}
                  />
                  <button
                    type="button"
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showConfirmPassword}
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600"
                  >
                    <EyeIcon visible={showConfirmPassword} />
                  </button>
                </div>
                {confirmHasInput && (
                  <p
                    id="recovery-confirm-feedback"
                    role="status"
                    aria-live="polite"
                    className={`text-xs font-semibold ml-1 ${
                      confirmMismatch ? 'text-red-600' : 'text-emerald-700'
                    }`}
                  >
                    {confirmMismatch ? 'Passwords do not match.' : 'Passwords match.'}
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="group relative w-full overflow-hidden bg-slate-900 text-white py-4 px-6 rounded-2xl font-black text-sm uppercase tracking-[0.2em] hover:bg-slate-800 transition-all shadow-xl shadow-slate-200 disabled:opacity-60"
                >
                  <div className="absolute inset-0 bg-gradient-to-r from-emerald-600 to-teal-600 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                  <span className="relative">
                    {submitting ? 'Updating Password...' : 'Update Password'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={submitting || signingOut}
                  onClick={() => void signOut()}
                  className="w-full py-3 text-xs font-bold uppercase tracking-wider text-slate-500 hover:text-slate-800 disabled:opacity-50"
                >
                  {signingOut ? 'Signing Out...' : 'Cancel & Sign Out'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default AuthView;
