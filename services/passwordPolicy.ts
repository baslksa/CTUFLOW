import { PASSWORD_MAX_UTF8_BYTES, PASSWORD_MIN_LENGTH } from '../constants';

/**
 * Small, documented client-side blocklist of frequently used or easily guessed passwords.
 *
 * Because the ctuflow-dev Supabase Free plan does not provide server-side leaked-password
 * protection (HaveIBeenPwned), this list rejects a minimal set of obvious weak choices
 * without enforcing rigid character-class rules that hurt passphrase usability.
 *
 * Entries are lowercase strictly for read-only comparison; user passwords are never
 * trimmed, lowercased, normalized, or truncated.
 */
export const COMMON_WEAK_PASSWORDS: ReadonlySet<string> = new Set([
  // Numeric sequences & keyboard walks
  '123456789',
  '1234567890',
  '0123456789',
  '987654321',
  '9876543210',
  '0987654321',
  '123123123',
  '111222333',
  'qwerty123',
  'qwerty1234',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm12',
  '1q2w3e4r5t',
  '1qaz2wsx3e',
  'qazwsxedc',
  'abcd12345',
  'abcdefghi',
  'abcdefghij',

  // Common generic passwords
  'password1',
  'password12',
  'password123',
  'password1234',
  'password!',
  'p@ssword1',
  'p@ssw0rd1',
  'passw0rd1',
  'passw0rd123',
  'letmein12',
  'letmein123',
  'welcome12',
  'welcome123',
  'admin1234',
  'admin12345',
  'administrator',
  'changeme1',
  'changeme123',
  'temp12345',
  'default123',
  'iloveyou1',
  'iloveyou12',
  'iloveyou123',
  'monkey123',
  'dragon123',
  'football1',
  'baseball1',
  'sunshine1',
  'princess1',
  'superman1',
  'shadow123',
  'master123',
  'trustno12',
  'starwars1',
  'michael12',

  // Predictable clinical / app-specific defaults
  'hospital1',
  'hospital123',
  'medical12',
  'medical123',
  'clinical1',
  'clinical123',
  'doctor123',
  'physician1',
  'ctuflow12',
  'ctuflow123'
]);

export interface PasswordPolicyChecks {
  hasInput: boolean;
  minLength: boolean;
  notWhitespaceOnly: boolean;
  withinMaxBytes: boolean;
  notCommonOrRepeated: boolean;
}

export interface PasswordPolicyEvaluation {
  isValid: boolean;
  minLength: number;
  maxUtf8Bytes: number;
  charCount: number;
  utf8ByteLength: number;
  checks: PasswordPolicyChecks;
  error: string | null;
  errors: string[];
}

export interface PasswordValidationResult {
  valid: boolean;
  error: string | null;
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

/**
 * Counts Unicode code points (matches Go's utf8.RuneCountInString used by Supabase Auth).
 */
export const getPasswordCharCount = (password: string): number => Array.from(password).length;

/**
 * Computes exact UTF-8 byte length (important for bcrypt's 72-byte boundary).
 */
export const getPasswordUtf8ByteLength = (password: string): number => {
  if (textEncoder) {
    return textEncoder.encode(password).length;
  }
  let bytes = 0;
  for (const ch of password) {
    const codePoint = ch.codePointAt(0) ?? 0;
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
};

/**
 * Returns true if a non-empty password consists solely of a single repeated Unicode character.
 */
export const isRepeatedSingleCharacter = (password: string): boolean => {
  const chars = Array.from(password);
  if (chars.length === 0) return false;
  const first = chars[0];
  return chars.every((ch) => ch === first);
};

/**
 * Read-only lookup against the documented common weak password list.
 * Never alters the password value itself.
 */
export const isCommonWeakPassword = (password: string): boolean =>
  COMMON_WEAK_PASSWORDS.has(password.toLowerCase()) ||
  COMMON_WEAK_PASSWORDS.has(password.trim().toLowerCase());

/**
 * Evaluates a password intended for registration or password recovery.
 * Never trims, normalizes, or truncates the input value.
 * Do NOT use for sign-in so existing accounts remain able to authenticate.
 */
export const evaluatePasswordPolicy = (password: string): PasswordPolicyEvaluation => {
  const value = typeof password === 'string' ? password : '';
  const hasInput = value.length > 0;
  const charCount = getPasswordCharCount(value);
  const utf8ByteLength = getPasswordUtf8ByteLength(value);

  const notWhitespaceOnly = hasInput && value.trim().length > 0;
  const minLength = charCount >= PASSWORD_MIN_LENGTH;
  const withinMaxBytes = utf8ByteLength <= PASSWORD_MAX_UTF8_BYTES;
  const notRepeated = hasInput && !isRepeatedSingleCharacter(value);
  const notCommon = hasInput && !isCommonWeakPassword(value);
  const notCommonOrRepeated = hasInput && notRepeated && notCommon;

  const errors: string[] = [];

  if (!hasInput) {
    errors.push(`Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`);
  } else {
    if (!notWhitespaceOnly) {
      errors.push('Password cannot contain only spaces or whitespace.');
    }
    if (!minLength) {
      errors.push(`Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`);
    }
    if (!withinMaxBytes) {
      errors.push(
        `Password must be ${PASSWORD_MAX_UTF8_BYTES} bytes or fewer (shorter if using non-English characters or emojis).`
      );
    }
    if (notWhitespaceOnly && !notRepeated) {
      errors.push('Password cannot consist of a single repeated character.');
    } else if (notWhitespaceOnly && !notCommon) {
      errors.push(
        'This password is too common. Please choose a less predictable password or passphrase.'
      );
    }
  }

  return {
    isValid: errors.length === 0,
    minLength: PASSWORD_MIN_LENGTH,
    maxUtf8Bytes: PASSWORD_MAX_UTF8_BYTES,
    charCount,
    utf8ByteLength,
    checks: {
      hasInput,
      minLength,
      notWhitespaceOnly,
      withinMaxBytes,
      notCommonOrRepeated
    },
    error: errors[0] ?? null,
    errors
  };
};

/**
 * Validates a password for account creation or password recovery.
 * Returns a single actionable error message or { valid: true, error: null }.
 */
export const validateNewPassword = (password: string): PasswordValidationResult => {
  const evaluation = evaluatePasswordPolicy(password);
  return {
    valid: evaluation.isValid,
    error: evaluation.error
  };
};

/**
 * Exact equality check for password confirmation (never trims either input).
 */
export const doPasswordsMatch = (password: string, confirmPassword: string): boolean =>
  password === confirmPassword;
