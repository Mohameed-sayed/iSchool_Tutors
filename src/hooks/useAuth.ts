import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { initialAuthCallback, isSupabaseConfigured, supabase } from '../lib/supabase';
import type { AdminUser } from '../types';
import {
  PASSWORD_RECOVERY_REDIRECT,
  clearAuthCallbackFromUrl,
  validateNewPassword,
  validateRecoveryEmail,
} from '../utils/passwordRecovery';
import { clearLocalBoardCache } from '../utils/storage';

export type AuthStatus =
  | 'loading'
  | 'unconfigured'
  | 'signed_out'
  | 'recovery'
  | 'unauthorized'
  | 'authenticated';

interface VerifyAdminRpcRow {
  authorized: boolean;
  user_id: string | null;
  email: string | null;
  display_name: string | null;
}

function isExpiredSession(session: Session | null): boolean {
  if (!session?.expires_at) return false;
  // Treat token within 10s of expiry as expired if not refreshed
  return session.expires_at * 1000 <= Date.now() - 10_000;
}

function isJwtExpiredError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt') ||
    lower.includes('token is expired') ||
    lower.includes('session_not_found') ||
    lower.includes('refresh_token_not_found')
  );
}

export function useAuth() {
  const [status, setStatus] = useState<AuthStatus>(
    isSupabaseConfigured ? 'loading' : 'unconfigured'
  );
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [deniedEmail, setDeniedEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(
    initialAuthCallback.callbackError ? 'This recovery link is invalid or expired.' : null
  );
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Track auth signal asynchronously outside onAuthStateChange callback
  const [authEventSeq, setAuthEventSeq] = useState(0);
  const latestSessionRef = useRef<Session | null | undefined>(undefined);
  const inFlightVerifyRef = useRef<Promise<void> | null>(null);
  const verifyEpochRef = useRef(0);
  const recoveryPendingRef = useRef(initialAuthCallback.recovery);

  const transitionSignedOut = useCallback((message: string | null = null) => {
    recoveryPendingRef.current = false;
    clearLocalBoardCache();
    setAdmin(null);
    setDeniedEmail(null);
    setAuthError(message);
    setStatus(isSupabaseConfigured ? 'signed_out' : 'unconfigured');
  }, []);

  const enterRecovery = useCallback((session: Session | null) => {
    latestSessionRef.current = session;
    clearLocalBoardCache();
    setAdmin(null);
    setDeniedEmail(null);
    setAuthNotice(null);
    clearAuthCallbackFromUrl();
    if (!session) {
      recoveryPendingRef.current = false;
      setAuthError('This recovery link is invalid or expired.');
      setStatus('signed_out');
      return;
    }
    recoveryPendingRef.current = true;
    setAuthError(null);
    setStatus('recovery');
  }, []);

  const verifySession = useCallback(async () => {
    const client = supabase;
    if (!client) {
      setStatus('unconfigured');
      setAdmin(null);
      return;
    }

    if (inFlightVerifyRef.current) {
      return inFlightVerifyRef.current;
    }

    const epoch = ++verifyEpochRef.current;

    const run = async () => {
      try {
        let session = latestSessionRef.current;
        if (session === undefined) {
          const {
            data: { session: fetchedSession },
            error: sessionErr,
          } = await client.auth.getSession();

          if (epoch !== verifyEpochRef.current) return;

          if (sessionErr) {
            transitionSignedOut(sessionErr.message);
            return;
          }
          session = fetchedSession;
        }

        if (recoveryPendingRef.current) {
          enterRecovery(session);
          return;
        }

        if (!session) {
          transitionSignedOut(null);
          return;
        }

        if (isExpiredSession(session)) {
          await client.auth.signOut().catch(() => undefined);
          if (epoch !== verifyEpochRef.current) return;
          transitionSignedOut('Your session has expired. Please sign in again.');
          return;
        }

        // Validate JWT with Supabase Auth server before calling database RPCs
        const {
          data: { user },
          error: userErr,
        } = await client.auth.getUser();

        if (epoch !== verifyEpochRef.current) return;

        if (userErr || !user) {
          await client.auth.signOut().catch(() => undefined);
          if (epoch !== verifyEpochRef.current) return;
          transitionSignedOut(
            userErr && !isJwtExpiredError(userErr.message)
              ? userErr.message
              : 'Your session has expired. Please sign in again.'
          );
          return;
        }

        const { data, error: rpcError } = await client.rpc('verify_admin_access');
        if (epoch !== verifyEpochRef.current) return;

        if (rpcError) {
          if (isJwtExpiredError(rpcError.message)) {
            await client.auth.signOut().catch(() => undefined);
            if (epoch !== verifyEpochRef.current) return;
            transitionSignedOut('Your session has expired. Please sign in again.');
            return;
          }
          clearLocalBoardCache();
          setAuthError(rpcError.message);
          setAdmin(null);
          setDeniedEmail(user.email ?? null);
          setStatus('unauthorized');
          return;
        }

        const row = (Array.isArray(data) ? data[0] : data) as VerifyAdminRpcRow | undefined;
        if (!row || !row.authorized || !row.user_id) {
          clearLocalBoardCache();
          setAuthError(null);
          setAdmin(null);
          setDeniedEmail(user.email ?? null);
          setStatus('unauthorized');
          return;
        }

        setAuthError(null);
        setDeniedEmail(null);
        setAdmin({
          id: row.user_id,
          email: row.email ?? user.email ?? '',
          displayName: row.display_name,
          role: 'ADMIN',
        });
        setStatus('authenticated');
      } finally {
        inFlightVerifyRef.current = null;
      }
    };

    const promise = run();
    inFlightVerifyRef.current = promise;
    return promise;
  }, [enterRecovery, transitionSignedOut]);

  useEffect(() => {
    if (!supabase) {
      setStatus('unconfigured');
      return;
    }

    // Synchronous listener only updates refs/state; async verification runs in effect below
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      latestSessionRef.current = session;

      if (event === 'SIGNED_OUT') {
        verifyEpochRef.current++;
        transitionSignedOut(null);
        return;
      }

      if (!session) {
        if (recoveryPendingRef.current) return;
        verifyEpochRef.current++;
        transitionSignedOut(null);
        return;
      }

      if (event === 'PASSWORD_RECOVERY' || recoveryPendingRef.current) {
        enterRecovery(session);
        return;
      }

      if (
        event === 'INITIAL_SESSION' ||
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED'
      ) {
        setAuthEventSeq((n) => n + 1);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [enterRecovery, transitionSignedOut]);

  useEffect(() => {
    if (!supabase || !recoveryPendingRef.current) return;
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled || !recoveryPendingRef.current) return;
      enterRecovery(data.session);
    });
    return () => {
      cancelled = true;
    };
  }, [enterRecovery]);

  useEffect(() => {
    if (!supabase || authEventSeq === 0) return;
    const timer = window.setTimeout(() => {
      void verifySession();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authEventSeq, verifySession]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      if (!supabase) {
        return { error: 'Supabase is not configured.' };
      }
      setAuthError(null);
      setAuthNotice(null);
      setDeniedEmail(null);

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (error) {
        setAuthError(error.message);
        return { error: error.message };
      }

      latestSessionRef.current = data.session;
      await verifySession();
      return { error: null };
    },
    [verifySession]
  );

  const signOut = useCallback(async () => {
    verifyEpochRef.current++;
    latestSessionRef.current = null;
    setAuthNotice(null);
    transitionSignedOut(null);
    if (supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    }
  }, [transitionSignedOut]);

  const requestPasswordReset = useCallback(async (email: string): Promise<{ error: string | null }> => {
    if (!supabase) {
      return { error: 'Supabase is not configured.' };
    }
    const validationError = validateRecoveryEmail(email);
    if (validationError) {
      setAuthError(validationError);
      return { error: validationError };
    }

    setAuthError(null);
    setAuthNotice(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: PASSWORD_RECOVERY_REDIRECT,
    });
    if (error) {
      setAuthError(error.message);
      return { error: error.message };
    }

    const notice = 'If that email is registered, a recovery link was sent. Check the inbox and open the link on this app.';
    setAuthNotice(notice);
    return { error: null };
  }, []);

  const updateRecoveryPassword = useCallback(
    async (password: string, confirm: string): Promise<{ error: string | null }> => {
      if (!supabase) {
        return { error: 'Supabase is not configured.' };
      }
      const validationError = validateNewPassword(password, confirm);
      if (validationError) {
        setAuthError(validationError);
        return { error: validationError };
      }

      setAuthError(null);
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setAuthError(error.message);
        return { error: error.message };
      }

      recoveryPendingRef.current = false;
      verifyEpochRef.current++;
      latestSessionRef.current = null;
      await supabase.auth.signOut().catch(() => undefined);
      clearLocalBoardCache();
      setAdmin(null);
      setDeniedEmail(null);
      setAuthError(null);
      setAuthNotice('Password updated. Sign in with your new password.');
      setStatus('signed_out');
      return { error: null };
    },
    []
  );

  return {
    status,
    admin,
    deniedEmail,
    authError,
    authNotice,
    signIn,
    signOut,
    requestPasswordReset,
    updateRecoveryPassword,
    refreshAuth: verifySession,
  };
}
