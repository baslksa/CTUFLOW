import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../types';

const rawUrl = import.meta.env.VITE_SUPABASE_URL;
const rawPublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const supabaseUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
const supabasePublishableKey =
  typeof rawPublishableKey === 'string' ? rawPublishableKey.trim() : '';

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
        detectSessionInUrl: true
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
