import { PASSWORD_MIN_LENGTH } from '../constants';

export type AuthErrorContext =
  | 'sign_in'
  | 'sign_up'
  | 'password_reset'
  | 'resend_verification'
  | 'update_password'
  | 'session'
  | 'authorization'
  | 'config';

export class SafeAuthError extends Error {
  readonly isSafeUserMessage = true;
  readonly code: string | null;

  constructor(message: string, code: string | null = null) {
    super(message);
    this.name = 'SafeAuthError';
    this.code = code;
  }
}

export const AUTH_SERVICE_UNAVAILABLE_MESSAGE =
  'Authentication service is temporarily unavailable. Please try again later or contact your CTU administrator.';
export const AUTH_NETWORK_ERROR_MESSAGE =
  'Unable to reach the authentication service. Please check your connection and try again.';
export const AUTH_RATE_LIMIT_MESSAGE =
  'Too many attempts. Please wait a few minutes and try again.';
export const AUTH_EMAIL_RATE_LIMIT_MESSAGE =
  'Too many email requests have been sent. Please wait a few minutes before trying again.';
export const AUTH_SIGN_IN_FAILED_MESSAGE =
  'Unable to sign in. Please check your email address and password. If you recently registered, make sure your email address is verified.';
export const AUTH_SIGN_UP_GENERIC_ERROR_MESSAGE =
  'Unable to complete registration with these details. If you already have an account, please sign in or reset your password.';
export const AUTH_SIGN_UP_FALLBACK_MESSAGE =
  'Unable to create your account right now. Please try again later.';
export const AUTH_RESET_REQUEST_FAILED_MESSAGE =
  'Unable to process the password reset request right now. Please verify your email address and try again.';
export const AUTH_RESET_FALLBACK_MESSAGE =
  'Unable to request a password reset right now. Please try again later.';
export const AUTH_RESEND_REQUEST_FAILED_MESSAGE =
  'Unable to process the verification email request right now. Please verify your email address and try again.';
export const AUTH_RESEND_FALLBACK_MESSAGE =
  'Unable to send a verification email right now. Please try again later.';
export const AUTH_RESEND_GENERIC_CONFIRMATION_MESSAGE =
  'If an unverified account exists for that email address, a verification email has been sent. Please check your inbox.';
export const AUTH_INVALID_EMAIL_MESSAGE = 'Please enter a valid email address.';
export const AUTH_UPDATE_PASSWORD_SESSION_EXPIRED_MESSAGE =
  'Your password reset link or session has expired. Please request a new password reset link.';
export const AUTH_UPDATE_PASSWORD_SAME_MESSAGE =
  'Your new password must be different from your current password.';
export const AUTH_UPDATE_PASSWORD_FALLBACK_MESSAGE =
  'Unable to update your password right now. Please try again or request a new reset link.';
export const AUTH_SESSION_EXPIRED_MESSAGE =
  'Your session has expired. Please sign in again.';
export const AUTH_AUTHORIZATION_ERROR_MESSAGE =
  'Unable to verify your account authorization right now. Please try again shortly.';
export const AUTH_CAPTCHA_FAILED_MESSAGE =
  'Security verification failed. Please refresh the page and try again.';
export const AUTH_CALLBACK_GENERIC_ERROR_MESSAGE =
  'Authentication link verification failed. Please request a new verification email or password reset link.';
export const AUTH_CALLBACK_RECOVERY_EXPIRED_MESSAGE =
  'This password reset link is invalid or has expired. Please request a new password reset link.';
export const AUTH_CALLBACK_SIGNUP_EXPIRED_MESSAGE =
  'This email verification link is invalid or has expired. Please request a new verification email.';
export const AUTH_CALLBACK_EXPIRED_MESSAGE =
  'This authentication link is invalid or has expired. Please request a new verification email or password reset link.';

interface AuthErrorLike {
  code?: unknown;
  status?: unknown;
  name?: unknown;
  message?: unknown;
  reasons?: unknown;
}

const getStringProp = (obj: AuthErrorLike, key: 'code' | 'name' | 'message'): string => {
  const val = obj[key];
  return typeof val === 'string' ? val.trim() : '';
};

const getNumericStatus = (obj: AuthErrorLike): number | null =>
  typeof obj.status === 'number' && Number.isFinite(obj.status) ? obj.status : null;

const getWeakPasswordReasons = (obj: AuthErrorLike): string[] => {
  if (!Array.isArray(obj.reasons)) return [];
  return obj.reasons.filter((item): item is string => typeof item === 'string');
};

const isNetworkLikeError = (error: unknown, name: string, messageLower: string): boolean => {
  if (error instanceof TypeError) return true;
  if (name === 'AuthRetryableFetchError' || name === 'AbortError') return true;
  return (
    messageLower.includes('failed to fetch') ||
    messageLower.includes('networkerror') ||
    messageLower.includes('network request failed') ||
    messageLower.includes('load failed') ||
    messageLower.includes('fetch failed') ||
    messageLower.includes('request timeout') ||
    messageLower.includes('timed out') ||
    messageLower.includes('timeout') ||
    messageLower.includes('econnreset') ||
    messageLower.includes('econnrefused') ||
    messageLower.includes('enotfound')
  );
};

const isRateLimitError = (code: string, status: number | null, messageLower: string): boolean =>
  code === 'over_request_rate_limit' ||
  code === 'over_email_send_rate_limit' ||
  code === 'over_sms_send_rate_limit' ||
  status === 429 ||
  messageLower.includes('rate limit') ||
  messageLower.includes('too many requests') ||
  messageLower.includes('for security purposes');

const mapWeakPasswordMessage = (reasons: string[]): string => {
  if (reasons.includes('pwned')) {
    return 'This password has appeared in a known data breach. Please choose a different password or passphrase.';
  }
  if (reasons.includes('length')) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`;
  }
  if (reasons.includes('characters')) {
    return 'Password does not meet the required character rules. Please choose a stronger password.';
  }
  return 'Password does not meet security requirements. Please choose a stronger password or passphrase.';
};

const isServiceUnavailableStatus = (code: string, status: number | null): boolean =>
  code === 'email_provider_disabled' ||
  code === 'provider_disabled' ||
  code === 'signup_disabled' ||
  code === 'unexpected_failure' ||
  code === 'hook_timeout' ||
  code === 'hook_timeout_after_retry' ||
  (status !== null && status >= 500 && status < 600);

const isSessionInvalidCode = (code: string): boolean =>
  code === 'session_expired' ||
  code === 'session_not_found' ||
  code === 'bad_jwt' ||
  code === 'no_authorization' ||
  code === 'refresh_token_not_found' ||
  code === 'refresh_token_already_used' ||
  code === 'reauthentication_needed' ||
  code === 'reauthentication_not_valid' ||
  code === 'otp_expired';

/**
 * Maps Supabase Auth errors, network failures, and unexpected runtime errors
 * to safe, user-friendly messages without exposing internals or enabling
 * unnecessary account enumeration.
 *
 * Pre-sanitized SafeAuthError instances (e.g., local validation messages) pass
 * through unchanged.
 */
export const mapAuthError = (error: unknown, context: AuthErrorContext): string => {
  if (error instanceof SafeAuthError) {
    return error.message;
  }

  if (context === 'config') {
    return AUTH_SERVICE_UNAVAILABLE_MESSAGE;
  }

  const errObj: AuthErrorLike =
    error && typeof error === 'object' ? (error as AuthErrorLike) : {};
  const code = getStringProp(errObj, 'code').toLowerCase();
  const name = getStringProp(errObj, 'name');
  const rawMessage =
    typeof error === 'string' ? error : getStringProp(errObj, 'message');
  const messageLower = rawMessage.toLowerCase();
  const status = getNumericStatus(errObj);

  if (isNetworkLikeError(error, name, messageLower) || code === 'request_timeout') {
    return AUTH_NETWORK_ERROR_MESSAGE;
  }

  if (isRateLimitError(code, status, messageLower)) {
    return context === 'password_reset' ||
      context === 'resend_verification' ||
      context === 'sign_up' ||
      code === 'over_email_send_rate_limit'
      ? AUTH_EMAIL_RATE_LIMIT_MESSAGE
      : AUTH_RATE_LIMIT_MESSAGE;
  }

  if (code === 'captcha_failed') {
    return AUTH_CAPTCHA_FAILED_MESSAGE;
  }

  switch (context) {
    case 'sign_in': {
      if (isServiceUnavailableStatus(code, status)) {
        return AUTH_SERVICE_UNAVAILABLE_MESSAGE;
      }
      // Deliberately return the same message for invalid credentials, missing user,
      // unverified email, and pre-auth banned state to avoid account enumeration.
      if (
        code === 'invalid_credentials' ||
        code === 'user_not_found' ||
        code === 'email_not_confirmed' ||
        code === 'user_banned' ||
        messageLower.includes('invalid login credentials') ||
        messageLower.includes('email not confirmed') ||
        messageLower.includes('user is banned')
      ) {
        return AUTH_SIGN_IN_FAILED_MESSAGE;
      }
      if (code === 'email_address_invalid') {
        return AUTH_INVALID_EMAIL_MESSAGE;
      }
      return AUTH_SIGN_IN_FAILED_MESSAGE;
    }

    case 'sign_up': {
      if (name === 'AuthWeakPasswordError' || code === 'weak_password') {
        return mapWeakPasswordMessage(getWeakPasswordReasons(errObj));
      }
      if (
        code === 'user_already_exists' ||
        code === 'email_exists' ||
        code === 'identity_already_exists' ||
        code === 'email_address_not_authorized' ||
        messageLower.includes('already registered') ||
        messageLower.includes('already exists')
      ) {
        return AUTH_SIGN_UP_GENERIC_ERROR_MESSAGE;
      }
      if (code === 'email_address_invalid' || messageLower.includes('invalid email')) {
        return AUTH_INVALID_EMAIL_MESSAGE;
      }
      if (isServiceUnavailableStatus(code, status)) {
        return AUTH_SERVICE_UNAVAILABLE_MESSAGE;
      }
      return AUTH_SIGN_UP_FALLBACK_MESSAGE;
    }

    case 'password_reset': {
      if (code === 'email_address_invalid' || messageLower.includes('invalid email')) {
        return AUTH_INVALID_EMAIL_MESSAGE;
      }
      if (
        code === 'user_not_found' ||
        code === 'email_address_not_authorized' ||
        code === 'validation_failed'
      ) {
        return AUTH_RESET_REQUEST_FAILED_MESSAGE;
      }
      if (isServiceUnavailableStatus(code, status)) {
        return AUTH_SERVICE_UNAVAILABLE_MESSAGE;
      }
      return AUTH_RESET_FALLBACK_MESSAGE;
    }

    case 'resend_verification': {
      if (code === 'email_address_invalid' || messageLower.includes('invalid email')) {
        return AUTH_INVALID_EMAIL_MESSAGE;
      }
      if (
        code === 'user_not_found' ||
        code === 'user_already_exists' ||
        code === 'email_exists' ||
        code === 'email_address_not_authorized' ||
        code === 'validation_failed'
      ) {
        return AUTH_RESEND_REQUEST_FAILED_MESSAGE;
      }
      if (isServiceUnavailableStatus(code, status)) {
        return AUTH_SERVICE_UNAVAILABLE_MESSAGE;
      }
      return AUTH_RESEND_FALLBACK_MESSAGE;
    }

    case 'update_password': {
      if (name === 'AuthWeakPasswordError' || code === 'weak_password') {
        return mapWeakPasswordMessage(getWeakPasswordReasons(errObj));
      }
      if (code === 'same_password' || messageLower.includes('same password') || messageLower.includes('different from the old')) {
        return AUTH_UPDATE_PASSWORD_SAME_MESSAGE;
      }
      if (
        isSessionInvalidCode(code) ||
        messageLower.includes('session missing') ||
        messageLower.includes('expired')
      ) {
        return AUTH_UPDATE_PASSWORD_SESSION_EXPIRED_MESSAGE;
      }
      if (isServiceUnavailableStatus(code, status)) {
        return AUTH_SERVICE_UNAVAILABLE_MESSAGE;
      }
      return AUTH_UPDATE_PASSWORD_FALLBACK_MESSAGE;
    }

    case 'session': {
      if (isSessionInvalidCode(code)) {
        return AUTH_SESSION_EXPIRED_MESSAGE;
      }
      if (isServiceUnavailableStatus(code, status)) {
        return AUTH_SERVICE_UNAVAILABLE_MESSAGE;
      }
      return AUTH_AUTHORIZATION_ERROR_MESSAGE;
    }

    case 'authorization':
    default: {
      if (isSessionInvalidCode(code)) {
        return AUTH_SESSION_EXPIRED_MESSAGE;
      }
      if (isServiceUnavailableStatus(code, status)) {
        return AUTH_SERVICE_UNAVAILABLE_MESSAGE;
      }
      return AUTH_AUTHORIZATION_ERROR_MESSAGE;
    }
  }
};

/**
 * Wraps any thrown error into a SafeAuthError with a sanitized message for the given context.
 */
export const toSafeAuthError = (error: unknown, context: AuthErrorContext): SafeAuthError => {
  if (error instanceof SafeAuthError) {
    return error;
  }
  const code =
    error && typeof error === 'object' && typeof (error as AuthErrorLike).code === 'string'
      ? ((error as AuthErrorLike).code as string)
      : null;
  return new SafeAuthError(mapAuthError(error, context), code);
};

/**
 * Maps URL callback error codes/hints strictly to static, safe messages.
 * Never returns arbitrary URL-supplied error_description text.
 */
export const mapAuthCallbackErrorMessage = (params: {
  error?: string | null;
  errorCode?: string | null;
  typeHint?: 'signup' | 'recovery' | null;
}): string => {
  const code = (params.errorCode ?? '').trim().toLowerCase();
  const errorKey = (params.error ?? '').trim().toLowerCase();

  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
    return AUTH_EMAIL_RATE_LIMIT_MESSAGE;
  }

  if (
    code === 'otp_expired' ||
    code === 'flow_state_expired' ||
    code === 'flow_state_not_found' ||
    code === 'bad_code_verifier' ||
    code === 'bad_oauth_callback' ||
    code === 'bad_oauth_state' ||
    errorKey === 'access_denied'
  ) {
    if (params.typeHint === 'recovery') {
      return AUTH_CALLBACK_RECOVERY_EXPIRED_MESSAGE;
    }
    if (params.typeHint === 'signup') {
      return AUTH_CALLBACK_SIGNUP_EXPIRED_MESSAGE;
    }
    return AUTH_CALLBACK_EXPIRED_MESSAGE;
  }

  return AUTH_CALLBACK_GENERIC_ERROR_MESSAGE;
};
