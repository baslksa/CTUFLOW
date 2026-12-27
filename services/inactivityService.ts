import {
  INACTIVITY_CHANNEL_NAME,
  INACTIVITY_MAX_FUTURE_SKEW_MS,
  INACTIVITY_METADATA_VERSION,
  INACTIVITY_STORAGE_KEY,
  INACTIVITY_TIMEOUT_MS,
  INACTIVITY_WARNING_DURATION_MS
} from '../constants';

/**
 * Local-only correlation identifier derived from Supabase user.id + JWT session_id claim.
 * NEVER used as proof of authentication or authorization (server-side RLS/RPCs remain authoritative).
 */
export interface SessionIdentity {
  userId: string;
  sessionId: string;
}

export interface PersistedSessionActivity {
  version: number;
  userId: string;
  sessionId: string;
  lastActivityAt: number;
  expiresAt: number;
  updatedAt: number;
}

export type ActivityMetadataStatus =
  | 'valid'
  | 'missing'
  | 'corrupted'
  | 'session_mismatch'
  | 'expired'
  | 'storage_unavailable';

export interface ActivityMetadataValidationResult {
  status: ActivityMetadataStatus;
  record: PersistedSessionActivity | null;
  reason?: string;
}

export interface FreshLoginRecordResult {
  ok: boolean;
  status: 'valid' | 'invalid_identity' | 'storage_unavailable';
  record: PersistedSessionActivity | null;
}

export interface ActivityStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface BroadcastChannelLike {
  postMessage: (message: unknown) => void;
  addEventListener?: (type: 'message', listener: (event: MessageEvent) => void) => void;
  removeEventListener?: (type: 'message', listener: (event: MessageEvent) => void) => void;
  onmessage?: ((event: MessageEvent) => void) | null;
  close: () => void;
}

export interface EventTargetLike {
  addEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ) => void;
  removeEventListener: (
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions
  ) => void;
}

export interface DocumentTargetLike extends EventTargetLike {
  visibilityState?: string;
}

export type InactivityBroadcastMessage =
  | {
      type: 'ACTIVITY';
      version: number;
      userId: string;
      sessionId: string;
      lastActivityAt: number;
      expiresAt: number;
    }
  | {
      type: 'INACTIVITY_LOGOUT';
      version: number;
      userId: string;
      sessionId: string;
      expiredAt: number;
    }
  | {
      type: 'MANUAL_LOGOUT';
      version: number;
      userId: string;
      sessionId: string;
    };

export interface WarningStateUpdate {
  warningVisible: boolean;
  remainingSeconds: number;
  expiresAt: number;
}

export interface CreateInactivityMonitorOptions {
  identity: SessionIdentity;
  timeoutMs?: number;
  warningDurationMs?: number;
  maxFutureSkewMs?: number;
  throttleMs?: number;
  now?: () => number;
  storage?: ActivityStorageLike | null;
  storageKey?: string;
  channelName?: string;
  createBroadcastChannel?: (name: string) => BroadcastChannelLike | null;
  windowTarget?: EventTargetLike | null;
  documentTarget?: DocumentTargetLike | null;
  onWarningStateChange: (state: WarningStateUpdate) => void;
  onTimeout: (expiredAt: number, identity: SessionIdentity) => void;
  onExternalLogout?: (reason: 'inactivity' | 'manual', identity: SessionIdentity) => void;
  onInvalidMetadata?: (
    status: Exclude<ActivityMetadataStatus, 'valid' | 'expired'>,
    identity: SessionIdentity
  ) => void;
}

export interface InactivityMonitor {
  start: () => void;
  continueSession: () => boolean;
  notifyManualSignOut: () => void;
  evaluateExpiration: () => void;
  destroy: () => void;
  getExpiresAt: () => number;
  getIdentity: () => SessionIdentity;
}

const ALLOWED_METADATA_KEYS = new Set([
  'version',
  'userId',
  'sessionId',
  'lastActivityAt',
  'expiresAt',
  'updatedAt'
]);

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

const isValidIdentifierString = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > 256) return false;
  if (value.trim() !== value) return false;
  if (/\s/.test(value) || CONTROL_CHAR_PATTERN.test(value)) return false;
  return true;
};

export const isValidSessionIdentity = (
  identity: SessionIdentity | null | undefined
): identity is SessionIdentity =>
  Boolean(
    identity &&
      isValidIdentifierString(identity.userId) &&
      isValidIdentifierString(identity.sessionId)
  );

export const isSameSessionIdentity = (
  a: SessionIdentity | null | undefined,
  b: SessionIdentity | null | undefined
): boolean =>
  Boolean(
    a &&
      b &&
      a.userId === b.userId &&
      a.sessionId === b.sessionId
  );

const decodeBase64UrlUtf8 = (segment: string): string | null => {
  if (!segment || !BASE64URL_PATTERN.test(segment)) {
    return null;
  }
  const remainder = segment.length % 4;
  if (remainder === 1) {
    return null;
  }
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = remainder === 0 ? normalized : normalized + '='.repeat(4 - remainder);

  try {
    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      if (typeof TextDecoder === 'function') {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      }
      return binary;
    }

    if (typeof Buffer !== 'undefined') {
      return Buffer.from(padded, 'base64').toString('utf8');
    }

    return null;
  } catch {
    return null;
  }
};

/**
 * Decodes the Supabase access token's `session_id` JWT claim strictly for local session
 * correlation (inactivity tracking and multi-tab isolation). NEVER trusts this claim for
 * authentication or authorization decisions.
 */
export const extractSessionIdFromAccessToken = (accessToken: unknown): string | null => {
  if (typeof accessToken !== 'string' || accessToken.length === 0) {
    return null;
  }

  const parts = accessToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return null;
  }

  const decodedPayload = decodeBase64UrlUtf8(parts[1]);
  if (!decodedPayload) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(decodedPayload);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const payload = parsed as Record<string, unknown>;
    return isValidIdentifierString(payload.session_id) ? payload.session_id : null;
  } catch {
    return null;
  }
};

export const extractSessionIdentity = (
  session: { user?: { id?: string | null } | null; access_token?: string | null } | null | undefined
): SessionIdentity | null => {
  const userId = session?.user?.id;
  if (!isValidIdentifierString(userId)) {
    return null;
  }
  const sessionId = extractSessionIdFromAccessToken(session?.access_token);
  if (!sessionId) {
    return null;
  }
  return { userId, sessionId };
};

const getDefaultLocalStorage = (): ActivityStorageLike | null => {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const getDefaultBroadcastChannelFactory = (): ((name: string) => BroadcastChannelLike | null) => {
  return (name: string) => {
    if (typeof globalThis.BroadcastChannel !== 'function') {
      return null;
    }
    try {
      return new globalThis.BroadcastChannel(name);
    } catch {
      return null;
    }
  };
};

export interface ValidateMetadataOptions {
  timeoutMs?: number;
  maxFutureSkewMs?: number;
  now?: () => number;
  storage?: ActivityStorageLike | null;
  storageKey?: string;
}

const isPositiveFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * Strictly validates a parsed inactivity metadata payload against:
 * - exact v2 schema (no extra fields, no missing fields, no legacy records lacking sessionId)
 * - finite positive timestamps
 * - valid timestamp ordering
 * - exact consistency with configured timeout duration
 * - rejection of implausible future timestamps
 * - matching (userId, sessionId)
 * - expiration against current timestamp
 */
export const validateParsedActivityRecord = (
  parsed: unknown,
  expectedIdentity: SessionIdentity,
  options?: {
    timeoutMs?: number;
    maxFutureSkewMs?: number;
    now?: number;
  }
): ActivityMetadataValidationResult => {
  if (!isValidSessionIdentity(expectedIdentity)) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Expected session identity is invalid.'
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata must be a JSON object.'
    };
  }

  const record = parsed as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.length !== ALLOWED_METADATA_KEYS.size ||
    keys.some((key) => !ALLOWED_METADATA_KEYS.has(key))
  ) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata schema does not match the required format.'
    };
  }

  if (record.version !== INACTIVITY_METADATA_VERSION) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata version is invalid or legacy.'
    };
  }

  if (!isValidIdentifierString(record.userId) || !isValidIdentifierString(record.sessionId)) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata is missing valid session identifiers.'
    };
  }

  if (
    !isPositiveFiniteNumber(record.lastActivityAt) ||
    !isPositiveFiniteNumber(record.expiresAt) ||
    !isPositiveFiniteNumber(record.updatedAt)
  ) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata contains non-finite or non-positive timestamps.'
    };
  }

  const timeoutMs = Math.max(100, options?.timeoutMs ?? INACTIVITY_TIMEOUT_MS);
  const maxFutureSkewMs = Math.max(0, options?.maxFutureSkewMs ?? INACTIVITY_MAX_FUTURE_SKEW_MS);
  const currentNow = options?.now ?? Date.now();

  if (
    record.lastActivityAt > record.updatedAt ||
    record.expiresAt <= record.lastActivityAt ||
    record.updatedAt > record.expiresAt
  ) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata timestamp ordering is invalid.'
    };
  }

  if (record.expiresAt - record.lastActivityAt !== timeoutMs) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata duration does not match the configured inactivity timeout.'
    };
  }

  if (
    record.lastActivityAt > currentNow + maxFutureSkewMs ||
    record.updatedAt > currentNow + maxFutureSkewMs ||
    record.expiresAt > currentNow + timeoutMs + maxFutureSkewMs
  ) {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata contains an implausible future timestamp.'
    };
  }

  const normalized: PersistedSessionActivity = {
    version: INACTIVITY_METADATA_VERSION,
    userId: record.userId,
    sessionId: record.sessionId,
    lastActivityAt: record.lastActivityAt,
    expiresAt: record.expiresAt,
    updatedAt: record.updatedAt
  };

  if (
    normalized.userId !== expectedIdentity.userId ||
    normalized.sessionId !== expectedIdentity.sessionId
  ) {
    return {
      status: 'session_mismatch',
      record: null,
      reason: 'Activity metadata belongs to a different user or authentication session.'
    };
  }

  if (currentNow >= normalized.expiresAt) {
    return {
      status: 'expired',
      record: normalized,
      reason: 'Session inactivity deadline has elapsed.'
    };
  }

  return {
    status: 'valid',
    record: normalized
  };
};

export const validatePersistedActivity = (
  expectedIdentity: SessionIdentity,
  options?: ValidateMetadataOptions
): ActivityMetadataValidationResult => {
  const storage =
    options && 'storage' in options ? (options.storage ?? null) : getDefaultLocalStorage();
  if (!storage) {
    return {
      status: 'storage_unavailable',
      record: null,
      reason: 'Browser localStorage is unavailable.'
    };
  }

  const storageKey = options?.storageKey ?? INACTIVITY_STORAGE_KEY;
  let raw: string | null;
  try {
    raw = storage.getItem(storageKey);
  } catch {
    return {
      status: 'storage_unavailable',
      record: null,
      reason: 'Unable to read session activity metadata from storage.'
    };
  }

  if (raw === null) {
    return {
      status: 'missing',
      record: null,
      reason: 'No persisted inactivity metadata found for this session.'
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'corrupted',
      record: null,
      reason: 'Activity metadata JSON could not be parsed.'
    };
  }

  return validateParsedActivityRecord(parsed, expectedIdentity, {
    timeoutMs: options?.timeoutMs,
    maxFutureSkewMs: options?.maxFutureSkewMs,
    now: (options?.now ?? Date.now)()
  });
};

export const writePersistedActivity = (
  record: PersistedSessionActivity,
  storage: ActivityStorageLike | null = getDefaultLocalStorage(),
  storageKey: string = INACTIVITY_STORAGE_KEY
): boolean => {
  if (!storage) return false;
  if (!isValidIdentifierString(record.userId) || !isValidIdentifierString(record.sessionId)) {
    return false;
  }
  try {
    // Store strictly non-sensitive session activity metadata (no PHI, no emails, no tokens)
    const sanitized: PersistedSessionActivity = {
      version: INACTIVITY_METADATA_VERSION,
      userId: record.userId,
      sessionId: record.sessionId,
      lastActivityAt: record.lastActivityAt,
      expiresAt: record.expiresAt,
      updatedAt: record.updatedAt
    };
    storage.setItem(storageKey, JSON.stringify(sanitized));
    return true;
  } catch {
    return false;
  }
};

/**
 * Strictly session-scoped metadata cleanup. Refuses to delete metadata unless the
 * stored record belongs to BOTH expectedIdentity.userId AND expectedIdentity.sessionId.
 */
export const clearPersistedActivity = (
  expectedIdentity: SessionIdentity,
  storage: ActivityStorageLike | null = getDefaultLocalStorage(),
  storageKey: string = INACTIVITY_STORAGE_KEY
): boolean => {
  if (!storage || !isValidSessionIdentity(expectedIdentity)) {
    return false;
  }

  try {
    const raw = storage.getItem(storageKey);
    if (raw === null) {
      return true;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Do not blindly remove unrecognized/corrupted records during another session's cleanup
      return false;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return false;
    }
    const record = parsed as Record<string, unknown>;
    if (
      record.userId !== expectedIdentity.userId ||
      record.sessionId !== expectedIdentity.sessionId
    ) {
      return false;
    }
    storage.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
};

export const recordFreshLoginActivity = (
  identity: SessionIdentity,
  options?: {
    timeoutMs?: number;
    now?: () => number;
    storage?: ActivityStorageLike | null;
    storageKey?: string;
    channelName?: string;
    createBroadcastChannel?: (name: string) => BroadcastChannelLike | null;
  }
): FreshLoginRecordResult => {
  if (!isValidSessionIdentity(identity)) {
    return {
      ok: false,
      status: 'invalid_identity',
      record: null
    };
  }

  const timeoutMs = Math.max(100, options?.timeoutMs ?? INACTIVITY_TIMEOUT_MS);
  const nowFn = options?.now ?? Date.now;
  const storage =
    options && 'storage' in options ? (options.storage ?? null) : getDefaultLocalStorage();
  const storageKey = options?.storageKey ?? INACTIVITY_STORAGE_KEY;
  const channelName = options?.channelName ?? INACTIVITY_CHANNEL_NAME;
  const channelFactory = options?.createBroadcastChannel ?? getDefaultBroadcastChannelFactory();

  const currentNow = nowFn();
  const record: PersistedSessionActivity = {
    version: INACTIVITY_METADATA_VERSION,
    userId: identity.userId,
    sessionId: identity.sessionId,
    lastActivityAt: currentNow,
    expiresAt: currentNow + timeoutMs,
    updatedAt: currentNow
  };

  const persisted = writePersistedActivity(record, storage, storageKey);
  if (!persisted) {
    return {
      ok: false,
      status: 'storage_unavailable',
      record: null
    };
  }

  const channel = channelFactory(channelName);
  if (channel) {
    try {
      const msg: InactivityBroadcastMessage = {
        type: 'ACTIVITY',
        version: INACTIVITY_METADATA_VERSION,
        userId: identity.userId,
        sessionId: identity.sessionId,
        lastActivityAt: record.lastActivityAt,
        expiresAt: record.expiresAt
      };
      channel.postMessage(msg);
    } catch {
      // Ignore broadcast failures
    } finally {
      try {
        channel.close();
      } catch {
        // Ignore close failures
      }
    }
  }

  return {
    ok: true,
    status: 'valid',
    record
  };
};

const isInactivityBroadcastMessage = (
  payload: unknown
): payload is InactivityBroadcastMessage => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const msg = payload as Record<string, unknown>;
  if (msg.version !== INACTIVITY_METADATA_VERSION) return false;
  if (!isValidIdentifierString(msg.userId) || !isValidIdentifierString(msg.sessionId)) {
    return false;
  }
  if (msg.type === 'ACTIVITY') {
    return (
      isPositiveFiniteNumber(msg.lastActivityAt) &&
      isPositiveFiniteNumber(msg.expiresAt)
    );
  }
  if (msg.type === 'INACTIVITY_LOGOUT') {
    return isPositiveFiniteNumber(msg.expiredAt);
  }
  if (msg.type === 'MANUAL_LOGOUT') {
    return true;
  }
  return false;
};

const matchesRemovedRecordIdentity = (
  oldValue: string | null,
  expectedIdentity: SessionIdentity
): boolean => {
  if (!oldValue) return false;
  try {
    const parsed: unknown = JSON.parse(oldValue);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return false;
    }
    const record = parsed as Record<string, unknown>;
    return (
      record.userId === expectedIdentity.userId &&
      record.sessionId === expectedIdentity.sessionId
    );
  } catch {
    return false;
  }
};

export const createInactivityMonitor = (
  options: CreateInactivityMonitorOptions
): InactivityMonitor => {
  const identity: SessionIdentity = {
    userId: options.identity.userId,
    sessionId: options.identity.sessionId
  };
  const {
    onWarningStateChange,
    onTimeout,
    onExternalLogout,
    onInvalidMetadata
  } = options;

  const timeoutMs = Math.max(100, options.timeoutMs ?? INACTIVITY_TIMEOUT_MS);
  const warningDurationMs = Math.min(
    timeoutMs,
    Math.max(50, options.warningDurationMs ?? INACTIVITY_WARNING_DURATION_MS)
  );
  const maxFutureSkewMs = Math.max(0, options.maxFutureSkewMs ?? INACTIVITY_MAX_FUTURE_SKEW_MS);
  const effectiveThrottleMs =
    options.throttleMs ??
    (timeoutMs < 10_000 ? 0 : 1000);

  const nowFn = options.now ?? Date.now;
  const storage =
    'storage' in options ? (options.storage ?? null) : getDefaultLocalStorage();
  const storageKey = options.storageKey ?? INACTIVITY_STORAGE_KEY;
  const channelName = options.channelName ?? INACTIVITY_CHANNEL_NAME;
  const channelFactory =
    options.createBroadcastChannel ?? getDefaultBroadcastChannelFactory();
  const windowTarget =
    'windowTarget' in options
      ? (options.windowTarget ?? null)
      : typeof window !== 'undefined'
        ? window
        : null;
  const documentTarget =
    'documentTarget' in options
      ? (options.documentTarget ?? null)
      : typeof document !== 'undefined'
        ? document
        : null;

  let started = false;
  let stopped = false;
  let lastActivityAt = nowFn();
  let expiresAt = lastActivityAt;
  let lastPersistedWriteAt = 0;
  let warningVisible = false;
  let lastReportedSecond = -1;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let channel: BroadcastChannelLike | null = null;

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const emitWarningState = (visible: boolean, remainingSeconds: number) => {
    if (visible !== warningVisible || (visible && remainingSeconds !== lastReportedSecond)) {
      warningVisible = visible;
      lastReportedSecond = visible ? remainingSeconds : -1;
      onWarningStateChange({
        warningVisible: visible,
        remainingSeconds,
        expiresAt
      });
    }
  };

  const postBroadcast = (message: InactivityBroadcastMessage) => {
    if (!channel) return;
    try {
      channel.postMessage(message);
    } catch {
      // Ignore broadcast channel errors
    }
  };

  const cleanupResources = () => {
    clearTimer();
    if (windowTarget) {
      windowTarget.removeEventListener('keydown', handleInteractionEvent);
      windowTarget.removeEventListener('mousedown', handleInteractionEvent);
      windowTarget.removeEventListener('pointerdown', handleInteractionEvent);
      windowTarget.removeEventListener('touchstart', handleInteractionEvent);
      windowTarget.removeEventListener('wheel', handleInteractionEvent);
      windowTarget.removeEventListener('focus', handleFocusOrVisibilityEvent);
      windowTarget.removeEventListener('storage', handleStorageEvent);
    }
    if (documentTarget) {
      documentTarget.removeEventListener('scroll', handleInteractionEvent, true);
      documentTarget.removeEventListener('visibilitychange', handleVisibilityChangeEvent);
    }
    if (channel) {
      if (channel.removeEventListener) {
        channel.removeEventListener('message', handleChannelMessage);
      } else {
        channel.onmessage = null;
      }
      try {
        channel.close();
      } catch {
        // Ignore close errors
      }
      channel = null;
    }
  };

  const triggerTimeout = () => {
    if (stopped) return;
    stopped = true;
    const deadline = expiresAt;
    emitWarningState(false, 0);
    postBroadcast({
      type: 'INACTIVITY_LOGOUT',
      version: INACTIVITY_METADATA_VERSION,
      userId: identity.userId,
      sessionId: identity.sessionId,
      expiredAt: deadline
    });
    clearPersistedActivity(identity, storage, storageKey);
    cleanupResources();
    onTimeout(deadline, identity);
  };

  const triggerExternalLogout = (reason: 'inactivity' | 'manual') => {
    if (stopped) return;
    stopped = true;
    emitWarningState(false, 0);
    clearPersistedActivity(identity, storage, storageKey);
    cleanupResources();
    onExternalLogout?.(reason, identity);
  };

  const triggerInvalidMetadata = (
    status: Exclude<ActivityMetadataStatus, 'valid' | 'expired'>
  ) => {
    if (stopped) return;
    stopped = true;
    emitWarningState(false, 0);
    cleanupResources();
    if (onInvalidMetadata) {
      onInvalidMetadata(status, identity);
    } else {
      onTimeout(nowFn(), identity);
    }
  };

  const isValidRemoteExtension = (
    remoteLastActivityAt: number,
    remoteExpiresAt: number,
    currentNow: number
  ): boolean => {
    if (
      !isPositiveFiniteNumber(remoteLastActivityAt) ||
      !isPositiveFiniteNumber(remoteExpiresAt)
    ) {
      return false;
    }
    if (remoteExpiresAt - remoteLastActivityAt !== timeoutMs) {
      return false;
    }
    if (
      remoteLastActivityAt > currentNow + maxFutureSkewMs ||
      remoteExpiresAt > currentNow + timeoutMs + maxFutureSkewMs
    ) {
      return false;
    }
    return remoteExpiresAt > currentNow;
  };

  const scheduleNextEvaluation = () => {
    if (stopped) return;
    clearTimer();

    const currentNow = nowFn();
    const warningAt = expiresAt - warningDurationMs;

    if (currentNow >= expiresAt) {
      triggerTimeout();
      return;
    }

    let delayMs: number;
    if (currentNow >= warningAt) {
      // Tick every second (aligned to second transitions) during warning countdown
      const remainingMs = expiresAt - currentNow;
      const msPastWholeSecond = remainingMs % 1000;
      delayMs = msPastWholeSecond > 0 ? msPastWholeSecond : Math.min(1000, remainingMs);
      delayMs = Math.max(25, Math.min(delayMs, remainingMs));
    } else {
      // Cap sleep intervals at 60s so OS sleep/background throttling recovers cleanly
      delayMs = Math.max(25, Math.min(warningAt - currentNow, 60_000));
    }

    timerId = setTimeout(() => {
      evaluateExpiration();
    }, delayMs);
  };

  const evaluateExpiration = () => {
    if (stopped) return;
    const currentNow = nowFn();
    const warningAt = expiresAt - warningDurationMs;

    if (currentNow >= expiresAt) {
      triggerTimeout();
      return;
    }

    if (currentNow >= warningAt) {
      const remainingSeconds = Math.max(1, Math.ceil((expiresAt - currentNow) / 1000));
      emitWarningState(true, remainingSeconds);
    } else {
      const fullWarningSeconds = Math.ceil(warningDurationMs / 1000);
      emitWarningState(false, fullWarningSeconds);
    }

    scheduleNextEvaluation();
  };

  const persistAndBroadcastActivity = (currentNow: number, forceBroadcast: boolean): boolean => {
    const newLastActivityAt = currentNow;
    const newExpiresAt = currentNow + timeoutMs;

    if (
      !forceBroadcast &&
      effectiveThrottleMs > 0 &&
      currentNow - lastPersistedWriteAt < effectiveThrottleMs
    ) {
      lastActivityAt = newLastActivityAt;
      expiresAt = newExpiresAt;
      return true;
    }

    const record: PersistedSessionActivity = {
      version: INACTIVITY_METADATA_VERSION,
      userId: identity.userId,
      sessionId: identity.sessionId,
      lastActivityAt: newLastActivityAt,
      expiresAt: newExpiresAt,
      updatedAt: currentNow
    };

    const written = writePersistedActivity(record, storage, storageKey);
    if (!written) {
      // Fail closed if persistence fails rather than silently disabling inactivity protection
      triggerInvalidMetadata('storage_unavailable');
      return false;
    }

    lastActivityAt = newLastActivityAt;
    expiresAt = newExpiresAt;
    lastPersistedWriteAt = currentNow;

    postBroadcast({
      type: 'ACTIVITY',
      version: INACTIVITY_METADATA_VERSION,
      userId: identity.userId,
      sessionId: identity.sessionId,
      lastActivityAt,
      expiresAt
    });
    return true;
  };

  const applyRemoteExtension = (
    remoteLastActivityAt: number,
    remoteExpiresAt: number
  ) => {
    if (stopped) return;
    const currentNow = nowFn();
    // Never allow an already-expired session or invalid/expired message to extend the session
    if (currentNow >= expiresAt) {
      triggerTimeout();
      return;
    }
    if (!isValidRemoteExtension(remoteLastActivityAt, remoteExpiresAt, currentNow)) {
      return;
    }
    if (remoteExpiresAt > expiresAt) {
      lastActivityAt = remoteLastActivityAt;
      expiresAt = remoteExpiresAt;
      lastPersistedWriteAt = currentNow;
      evaluateExpiration();
    }
  };

  const handleInteractionEvent = () => {
    if (stopped) return;
    const currentNow = nowFn();

    // Always enforce deadline before any interaction resets activity
    if (currentNow >= expiresAt) {
      triggerTimeout();
      return;
    }

    // Once the warning modal is displayed, incidental activity must NOT dismiss or extend it
    if (warningVisible || currentNow >= expiresAt - warningDurationMs) {
      evaluateExpiration();
      return;
    }

    if (persistAndBroadcastActivity(currentNow, false)) {
      scheduleNextEvaluation();
    }
  };

  const handleFocusOrVisibilityEvent = () => {
    if (stopped) return;
    // Focus/visibility changes NEVER reset the timer—only recheck persisted metadata & expiration
    const check = validatePersistedActivity(identity, {
      timeoutMs,
      maxFutureSkewMs,
      now: nowFn,
      storage,
      storageKey
    });
    if (check.status === 'expired') {
      if (check.record) {
        expiresAt = check.record.expiresAt;
        lastActivityAt = check.record.lastActivityAt;
      }
      triggerTimeout();
      return;
    }
    if (check.status !== 'valid') {
      triggerInvalidMetadata(check.status);
      return;
    }
    if (!check.record) {
      triggerInvalidMetadata('corrupted');
      return;
    }
    if (check.record.expiresAt > expiresAt) {
      lastActivityAt = check.record.lastActivityAt;
      expiresAt = check.record.expiresAt;
      lastPersistedWriteAt = check.record.updatedAt;
    }
    evaluateExpiration();
  };

  const handleVisibilityChangeEvent = () => {
    if (stopped) return;
    if (!documentTarget || documentTarget.visibilityState === 'visible') {
      handleFocusOrVisibilityEvent();
    }
  };

  const handleStorageEvent = (event: Event) => {
    if (stopped) return;
    const storageEvent = event as StorageEvent;
    if (storageEvent.key !== storageKey) return;

    const currentNow = nowFn();
    if (storageEvent.newValue === null) {
      // Only treat removal as logout for THIS session when oldValue explicitly matches (userId, sessionId)
      if (matchesRemovedRecordIdentity(storageEvent.oldValue, identity)) {
        let reason: 'inactivity' | 'manual' = 'manual';
        try {
          const oldParsed = JSON.parse(storageEvent.oldValue as string) as Partial<PersistedSessionActivity>;
          if (typeof oldParsed.expiresAt === 'number' && currentNow >= oldParsed.expiresAt) {
            reason = 'inactivity';
          }
        } catch {
          // Keep manual reason
        }
        triggerExternalLogout(reason);
        return;
      }

      // Guard against delayed S1 removal events: verify current storage state before reacting
      const currentState = validatePersistedActivity(identity, {
        timeoutMs,
        maxFutureSkewMs,
        now: nowFn,
        storage,
        storageKey
      });
      if (currentState.status === 'valid') {
        return;
      }
      if (currentState.status === 'expired') {
        triggerTimeout();
        return;
      }
      triggerInvalidMetadata(currentState.status);
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(storageEvent.newValue);
    } catch {
      // Confirm actual persisted state before failing closed on malformed event payload
      const currentState = validatePersistedActivity(identity, {
        timeoutMs,
        maxFutureSkewMs,
        now: nowFn,
        storage,
        storageKey
      });
      if (currentState.status !== 'valid') {
        if (currentState.status === 'expired') {
          triggerTimeout();
        } else {
          triggerInvalidMetadata(currentState.status);
        }
      }
      return;
    }

    const validation = validateParsedActivityRecord(parsed, identity, {
      timeoutMs,
      maxFutureSkewMs,
      now: currentNow
    });

    if (validation.status === 'session_mismatch') {
      // Ignore activity updates belonging to another user or authentication session
      return;
    }

    if (validation.status === 'expired' && validation.record) {
      expiresAt = validation.record.expiresAt;
      lastActivityAt = validation.record.lastActivityAt;
      triggerTimeout();
      return;
    }

    if (validation.status === 'corrupted') {
      // Re-verify persisted storage so a stale bogus event doesn't clobber a healthy record,
      // while actual persisted corruption fails closed immediately.
      const currentState = validatePersistedActivity(identity, {
        timeoutMs,
        maxFutureSkewMs,
        now: nowFn,
        storage,
        storageKey
      });
      if (currentState.status === 'valid') {
        return;
      }
      if (currentState.status === 'expired') {
        triggerTimeout();
        return;
      }
      triggerInvalidMetadata(currentState.status);
      return;
    }

    if (validation.status === 'valid' && validation.record) {
      applyRemoteExtension(validation.record.lastActivityAt, validation.record.expiresAt);
    }
  };

  const handleChannelMessage = (event: MessageEvent) => {
    if (stopped) return;
    const msg = event.data;
    if (
      !isInactivityBroadcastMessage(msg) ||
      msg.userId !== identity.userId ||
      msg.sessionId !== identity.sessionId
    ) {
      return;
    }

    if (msg.type === 'ACTIVITY') {
      applyRemoteExtension(msg.lastActivityAt, msg.expiresAt);
      return;
    }

    if (msg.type === 'INACTIVITY_LOGOUT') {
      triggerExternalLogout('inactivity');
      return;
    }

    if (msg.type === 'MANUAL_LOGOUT') {
      triggerExternalLogout('manual');
    }
  };

  const start = () => {
    if (started || stopped) return;
    started = true;

    if (!isValidSessionIdentity(identity)) {
      triggerInvalidMetadata('corrupted');
      return;
    }

    const validation = validatePersistedActivity(identity, {
      timeoutMs,
      maxFutureSkewMs,
      now: nowFn,
      storage,
      storageKey
    });

    // Fail closed on missing, corrupted, session_mismatch, storage_unavailable, or expired metadata.
    // Monitor NEVER initializes a fresh inactivity deadline.
    if (validation.status === 'expired') {
      if (validation.record) {
        expiresAt = validation.record.expiresAt;
        lastActivityAt = validation.record.lastActivityAt;
      }
      triggerTimeout();
      return;
    }

    if (validation.status !== 'valid') {
      triggerInvalidMetadata(validation.status);
      return;
    }
    if (!validation.record) {
      triggerInvalidMetadata('corrupted');
      return;
    }

    lastActivityAt = validation.record.lastActivityAt;
    expiresAt = validation.record.expiresAt;
    lastPersistedWriteAt = validation.record.updatedAt;

    channel = channelFactory(channelName);
    if (channel) {
      if (channel.addEventListener) {
        channel.addEventListener('message', handleChannelMessage);
      } else {
        channel.onmessage = handleChannelMessage;
      }
    }

    if (windowTarget) {
      windowTarget.addEventListener('keydown', handleInteractionEvent, { passive: true });
      windowTarget.addEventListener('mousedown', handleInteractionEvent, { passive: true });
      windowTarget.addEventListener('pointerdown', handleInteractionEvent, { passive: true });
      windowTarget.addEventListener('touchstart', handleInteractionEvent, { passive: true });
      windowTarget.addEventListener('wheel', handleInteractionEvent, { passive: true });
      windowTarget.addEventListener('focus', handleFocusOrVisibilityEvent);
      windowTarget.addEventListener('storage', handleStorageEvent);
    }

    if (documentTarget) {
      documentTarget.addEventListener('scroll', handleInteractionEvent, {
        capture: true,
        passive: true
      });
      documentTarget.addEventListener('visibilitychange', handleVisibilityChangeEvent);
    }

    evaluateExpiration();
  };

  const continueSession = (): boolean => {
    if (stopped) return false;
    const currentNow = nowFn();

    // Only allow continuing if the session has not already expired
    if (currentNow >= expiresAt) {
      triggerTimeout();
      return false;
    }

    // Re-validate persisted state before extending
    const currentState = validatePersistedActivity(identity, {
      timeoutMs,
      maxFutureSkewMs,
      now: nowFn,
      storage,
      storageKey
    });
    if (currentState.status === 'expired') {
      if (currentState.record) {
        expiresAt = currentState.record.expiresAt;
        lastActivityAt = currentState.record.lastActivityAt;
      }
      triggerTimeout();
      return false;
    }
    if (currentState.status !== 'valid') {
      triggerInvalidMetadata(currentState.status);
      return false;
    }

    if (!persistAndBroadcastActivity(currentNow, true)) {
      return false;
    }
    emitWarningState(false, Math.ceil(warningDurationMs / 1000));
    scheduleNextEvaluation();
    return true;
  };

  const notifyManualSignOut = () => {
    if (stopped) return;
    stopped = true;
    emitWarningState(false, 0);
    postBroadcast({
      type: 'MANUAL_LOGOUT',
      version: INACTIVITY_METADATA_VERSION,
      userId: identity.userId,
      sessionId: identity.sessionId
    });
    clearPersistedActivity(identity, storage, storageKey);
    cleanupResources();
  };

  const destroy = () => {
    if (stopped) return;
    stopped = true;
    cleanupResources();
  };

  return {
    start,
    continueSession,
    notifyManualSignOut,
    evaluateExpiration,
    destroy,
    getExpiresAt: () => expiresAt,
    getIdentity: () => ({ ...identity })
  };
};
