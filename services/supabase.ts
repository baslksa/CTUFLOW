import { createClient, type SupabaseClient, type SupportedStorage } from '@supabase/supabase-js';
import type { Database } from '../types';

export interface AuthStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  length?: number;
  key?: (index: number) => string | null;
}

export interface StoredAuthSnapshot {
  userId: string | null;
  accessToken: string | null;
}

export interface ControlledAuthStorageController {
  storageKey: string | null;
  storage: SupportedStorage;
  beginSignOutWriteBlock: () => number;
  allowWrites: () => number;
  isWriteBlocked: () => boolean;
  getEpoch: () => number;
  clearManagedAuthStorage: (expectedEpoch?: number) => string[];
  hasStoredAuthSession: () => boolean;
  readStoredAuthSnapshot: () => StoredAuthSnapshot | null;
  getTrackedKeys: () => string[];
  createLogoutAbortController: () => AbortController;
  clearLogoutAbortController: (controller: AbortController) => void;
  fetchWithSignOutAbort: typeof fetch;
}

export const deriveSupabaseAuthStorageKey = (url: string): string | null => {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const prefix = parsed.hostname.split('.')[0]?.trim();
    return prefix ? `sb-${prefix}-auth-token` : null;
  } catch {
    return null;
  }
};

const getDefaultBrowserLocalStorage = (): AuthStorageLike | null => {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export const createControlledAuthStorage = (options?: {
  baseStorage?: AuthStorageLike | null;
  storageKey?: string | null;
  baseFetch?: typeof fetch;
}): ControlledAuthStorageController => {
  const managedStorageKey = options?.storageKey ?? null;
  const resolveBackingStorage = (): AuthStorageLike | null =>
    options && 'baseStorage' in options
      ? (options.baseStorage ?? null)
      : getDefaultBrowserLocalStorage();

  const trackedKeys = new Set<string>();
  let writeBlocked = false;
  let storageEpoch = 0;
  let activeLogoutAbortController: AbortController | null = null;

  const createLogoutAbortController = (): AbortController => {
    const controller = new AbortController();
    activeLogoutAbortController = controller;
    return controller;
  };

  const clearLogoutAbortController = (controller: AbortController): void => {
    if (activeLogoutAbortController === controller) {
      activeLogoutAbortController = null;
    }
  };

  const fetchWithSignOutAbort: typeof fetch = (input, init) => {
    const baseFetch = options?.baseFetch ?? globalThis.fetch.bind(globalThis);
    const requestUrl =
      typeof input === 'string'
        ? input
        : input instanceof Request
          ? input.url
          : input.toString();

    const activeAbort = activeLogoutAbortController;
    if (!activeAbort || !requestUrl.includes('/auth/v1/logout')) {
      return baseFetch(input, init);
    }

    const upstreamSignal = init?.signal;
    if (!upstreamSignal) {
      return baseFetch(input, { ...init, signal: activeAbort.signal });
    }

    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
      return baseFetch(input, {
        ...init,
        signal: AbortSignal.any([upstreamSignal, activeAbort.signal])
      });
    }

    const combined = new AbortController();
    const abortCombined = () => combined.abort();
    if (upstreamSignal.aborted || activeAbort.signal.aborted) {
      combined.abort();
    } else {
      upstreamSignal.addEventListener('abort', abortCombined, { once: true });
      activeAbort.signal.addEventListener('abort', abortCombined, { once: true });
    }
    return baseFetch(input, { ...init, signal: combined.signal });
  };

  const isManagedKey = (key: string): boolean => {
    if (trackedKeys.has(key)) return true;
    if (
      managedStorageKey &&
      (key === managedStorageKey || key.startsWith(`${managedStorageKey}-`))
    ) {
      return true;
    }
    return false;
  };

  const storage: SupportedStorage = {
    getItem: (key: string): string | null => {
      trackedKeys.add(key);
      const backing = resolveBackingStorage();
      if (!backing) return null;
      try {
        return backing.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key: string, value: string): void => {
      trackedKeys.add(key);
      const backing = resolveBackingStorage();
      if (!backing) return;
      if (writeBlocked && isManagedKey(key)) {
        try {
          backing.removeItem(key);
        } catch {
          // Ignore storage removal errors during sign-out barrier
        }
        return;
      }
      try {
        backing.setItem(key, value);
      } catch {
        // Ignore storage write errors (e.g., private browsing quota restrictions)
      }
    },
    removeItem: (key: string): void => {
      trackedKeys.add(key);
      const backing = resolveBackingStorage();
      if (!backing) return;
      try {
        backing.removeItem(key);
      } catch {
        // Ignore storage removal errors
      }
    }
  };

  const beginSignOutWriteBlock = (): number => {
    storageEpoch += 1;
    writeBlocked = true;
    return storageEpoch;
  };

  const allowWrites = (): number => {
    storageEpoch += 1;
    writeBlocked = false;
    return storageEpoch;
  };

  const clearManagedAuthStorage = (expectedEpoch?: number): string[] => {
    if (expectedEpoch !== undefined && expectedEpoch !== storageEpoch) {
      return [];
    }

    const keysToRemove = new Set<string>(trackedKeys);
    if (managedStorageKey) {
      keysToRemove.add(managedStorageKey);
      keysToRemove.add(`${managedStorageKey}-user`);
      keysToRemove.add(`${managedStorageKey}-code-verifier`);
    }

    const backing = resolveBackingStorage();
    if (!backing) {
      return [];
    }

    // Scan only for keys belonging strictly to CTUFLOW's Supabase auth storage prefix
    if (
      managedStorageKey &&
      typeof backing.length === 'number' &&
      typeof backing.key === 'function'
    ) {
      try {
        for (let i = 0; i < backing.length; i += 1) {
          const existingKey = backing.key(i);
          if (existingKey && isManagedKey(existingKey)) {
            keysToRemove.add(existingKey);
          }
        }
      } catch {
        // Fallback to tracked + derived key set if key enumeration fails
      }
    }

    const removed: string[] = [];
    for (const key of keysToRemove) {
      if (!isManagedKey(key)) continue;
      try {
        backing.removeItem(key);
        removed.push(key);
      } catch {
        // Continue clearing remaining CTUFLOW auth keys even if one fails
      }
    }

    return removed;
  };

  const getCandidateAuthTokenKeys = (): Set<string> => {
    const candidateKeys = new Set<string>();
    if (managedStorageKey) {
      candidateKeys.add(managedStorageKey);
    }
    for (const key of trackedKeys) {
      if (key.endsWith('-auth-token')) {
        candidateKeys.add(key);
      }
    }
    return candidateKeys;
  };

  const hasStoredAuthSession = (): boolean => {
    const backing = resolveBackingStorage();
    if (!backing) return false;

    for (const key of getCandidateAuthTokenKeys()) {
      try {
        if (backing.getItem(key) !== null) {
          return true;
        }
      } catch {
        // Ignore storage read errors
      }
    }
    return false;
  };

  const readStoredAuthSnapshot = (): StoredAuthSnapshot | null => {
    const backing = resolveBackingStorage();
    if (!backing) return null;

    for (const key of getCandidateAuthTokenKeys()) {
      try {
        const raw = backing.getItem(key);
        if (!raw) continue;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          continue;
        }
        const record = parsed as Record<string, unknown>;
        const nestedSession =
          record.currentSession && typeof record.currentSession === 'object' && !Array.isArray(record.currentSession)
            ? (record.currentSession as Record<string, unknown>)
            : null;
        const accessTokenCandidate =
          typeof record.access_token === 'string'
            ? record.access_token
            : typeof nestedSession?.access_token === 'string'
              ? nestedSession.access_token
              : null;
        const userRecord =
          record.user && typeof record.user === 'object' && !Array.isArray(record.user)
            ? (record.user as Record<string, unknown>)
            : nestedSession?.user &&
                typeof nestedSession.user === 'object' &&
                !Array.isArray(nestedSession.user)
              ? (nestedSession.user as Record<string, unknown>)
              : null;
        const userIdCandidate =
          typeof userRecord?.id === 'string' && userRecord.id.length > 0
            ? userRecord.id
            : null;

        if (accessTokenCandidate || userIdCandidate) {
          return {
            userId: userIdCandidate,
            accessToken: accessTokenCandidate
          };
        }
      } catch {
        // Ignore parse/read errors for individual candidate keys
      }
    }
    return null;
  };

  return {
    storageKey: managedStorageKey,
    storage,
    beginSignOutWriteBlock,
    allowWrites,
    isWriteBlocked: () => writeBlocked,
    getEpoch: () => storageEpoch,
    clearManagedAuthStorage,
    hasStoredAuthSession,
    readStoredAuthSnapshot,
    getTrackedKeys: () => Array.from(trackedKeys),
    createLogoutAbortController,
    clearLogoutAbortController,
    fetchWithSignOutAbort
  };
};

const rawUrl = import.meta.env.VITE_SUPABASE_URL;
const rawPublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const supabaseUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
const supabasePublishableKey =
  typeof rawPublishableKey === 'string' ? rawPublishableKey.trim() : '';

const derivedAuthStorageKey = deriveSupabaseAuthStorageKey(supabaseUrl);

export const authStorageController = createControlledAuthStorage({
  storageKey: derivedAuthStorageKey
});

export const beginSignOutAuthWriteBlock = (): number =>
  authStorageController.beginSignOutWriteBlock();

export const allowAuthStorageWrites = (): number =>
  authStorageController.allowWrites();

export const isAuthStorageWriteBlocked = (): boolean =>
  authStorageController.isWriteBlocked();

export const clearControlledAuthStorage = (expectedEpoch?: number): string[] =>
  authStorageController.clearManagedAuthStorage(expectedEpoch);

export const hasPersistedAuthSession = (): boolean =>
  authStorageController.hasStoredAuthSession();

const validateSupabaseConfig = (
  url: string,
  publishableKey: string
): { valid: boolean; error: string | null } => {
  if (!url && !publishableKey) {
    return {
      valid: false,
      error:
        'Supabase configuration is missing (VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY).'
    };
  }

  if (!url) {
    return {
      valid: false,
      error: 'Supabase URL is missing (VITE_SUPABASE_URL).'
    };
  }

  if (!publishableKey) {
    return {
      valid: false,
      error: 'Supabase publishable key is missing (VITE_SUPABASE_PUBLISHABLE_KEY).'
    };
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        error: 'Supabase URL must use http or https protocol.'
      };
    }
  } catch {
    return {
      valid: false,
      error: 'Supabase URL is invalid (VITE_SUPABASE_URL).'
    };
  }

  return { valid: true, error: null };
};

const validation = validateSupabaseConfig(supabaseUrl, supabasePublishableKey);

let supabaseClient: SupabaseClient<Database> | null = null;
let configError: string | null = validation.error;

if (validation.valid) {
  try {
    supabaseClient = createClient<Database>(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: authStorageController.storage,
        ...(derivedAuthStorageKey ? { storageKey: derivedAuthStorageKey } : {})
      },
      global: {
        fetch: authStorageController.fetchWithSignOutAbort
      }
    });
  } catch (err) {
    supabaseClient = null;
    configError =
      err instanceof Error
        ? `Failed to initialize Supabase client: ${err.message}`
        : 'Failed to initialize Supabase client.';
    console.warn(configError);
  }
} else if (configError) {
  console.warn(configError);
}

export const supabase: SupabaseClient<Database> | null = supabaseClient;
export const isSupabaseConfigured: boolean = supabaseClient !== null;
export const supabaseConfigError: string | null = configError;

export const getSupabaseClient = (): SupabaseClient<Database> => {
  if (!supabaseClient) {
    throw new Error(
      configError ?? 'Supabase client is unavailable. Please check your environment configuration.'
    );
  }
  return supabaseClient;
};
