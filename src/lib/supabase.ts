import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readAuthCallbackFlags } from '../utils/passwordRecovery';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('your-project-ref')
);

// Capture recovery/error flags before the client consumes and clears the callback URL.
export const initialAuthCallback =
  typeof window === 'undefined'
    ? { recovery: false, callbackError: false }
    : readAuthCallbackFlags(window.location.href);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
