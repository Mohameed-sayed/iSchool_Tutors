import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Lock, LogOut, Mail, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AuthStatus } from '../hooks/useAuth';
import { MIN_PASSWORD_LENGTH } from '../utils/passwordRecovery';

interface LoginScreenProps {
  status: AuthStatus;
  deniedEmail: string | null;
  authError: string | null;
  authNotice: string | null;
  onSignIn: (email: string, password: string) => Promise<{ error: string | null }>;
  onSignOut: () => Promise<void>;
  onRequestReset: (email: string) => Promise<{ error: string | null }>;
  onUpdatePassword: (password: string, confirm: string) => Promise<{ error: string | null }>;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  status,
  deniedEmail,
  authError,
  authNotice,
  onSignIn,
  onSignOut,
  onRequestReset,
  onUpdatePassword,
}) => {
  const [mode, setMode] = useState<'signin' | 'forgot'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    setLocalError(null);
    const res = await onSignIn(email, password);
    if (res.error) setLocalError(res.error);
    setSubmitting(false);
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setLocalError(null);
    const res = await onRequestReset(email);
    if (res.error) setLocalError(res.error);
    setSubmitting(false);
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setLocalError(null);
    const res = await onUpdatePassword(password, confirmPassword);
    if (res.error) setLocalError(res.error);
    else {
      setPassword('');
      setConfirmPassword('');
    }
    setSubmitting(false);
  };

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-4">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-8 py-8 shadow-sm">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#056FEC] border-t-transparent" />
          <p className="text-xs font-semibold text-slate-600">Verifying Admin session...</p>
        </div>
      </div>
    );
  }

  const errorText = localError ?? authError;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        <div className="border-b border-slate-100 bg-slate-50 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 border border-blue-100 p-1.5">
              <img src="/ischool-logo.svg" alt="iSchool" className="h-full w-full object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-base font-extrabold tracking-tight text-[#056FEC]">iSchool</span>
                <span className="text-sm font-bold text-[#1F2A55]">Tutor–School Board</span>
              </div>
              <p className="text-[11px] font-medium text-slate-500">
                Authorized Admin Access Only (Single-Role Model)
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4 text-xs">
          {status === 'unconfigured' ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="space-y-1">
                  <div className="font-bold">Supabase Configuration Required</div>
                  <p className="text-[11px] leading-relaxed">
                    Add <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">VITE_SUPABASE_URL</code> and{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">VITE_SUPABASE_ANON_KEY</code> to your{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">.env</code> file, run{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">supabase/schema.sql</code> in your
                    Supabase SQL Editor, and disable public signups in Supabase Auth settings.
                  </p>
                </div>
              </div>
            </div>
          ) : status === 'unauthorized' ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-900">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div className="space-y-1">
                  <div className="font-bold">Access Denied</div>
                  <p className="text-[11px] leading-relaxed">
                    {deniedEmail ? (
                      <>
                        The account <span className="font-bold">{deniedEmail}</span> is not on the authorized Admin
                        allowlist (maximum 5 team members).
                      </>
                    ) : (
                      'Your account is not authorized to access this application.'
                    )}
                  </p>
                  {authError && (
                    <p className="text-[11px] font-mono text-rose-700 pt-1">{authError}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1F2A55] px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 transition"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out & Switch Account
              </button>
            </div>
          ) : status === 'recovery' ? (
            <form noValidate onSubmit={(e) => void handlePasswordUpdate(e)} className="space-y-4">
              <div className="flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] text-[#043FAD]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#056FEC]" />
                <span>Set a new Admin password to finish account recovery.</span>
              </div>

              {errorText && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-rose-700 font-medium">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{errorText}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-[#1F2A55] mb-1">New Password</label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="password"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#1F2A55] mb-1">Confirm Password</label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="password"
                    required
                    minLength={MIN_PASSWORD_LENGTH}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter the new password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#056FEC] px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#043FAD] disabled:opacity-60 transition"
              >
                <Lock className="h-3.5 w-3.5" />
                {submitting ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
          ) : mode === 'forgot' ? (
            <form noValidate onSubmit={(e) => void handleResetRequest(e)} className="space-y-4">
              <div className="flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] text-[#043FAD]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#056FEC]" />
                <span>Enter the provisioned Admin email to receive a recovery link.</span>
              </div>

              {errorText && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-rose-700 font-medium">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{errorText}</span>
                </div>
              )}

              {authNotice && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-emerald-800 font-medium">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{authNotice}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-[#1F2A55] mb-1">Admin Email</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@ischooltech.com"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#056FEC] px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#043FAD] disabled:opacity-60 transition"
              >
                <Lock className="h-3.5 w-3.5" />
                {submitting ? 'Sending Recovery Link...' : 'Send Recovery Link'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setLocalError(null);
                }}
                className="w-full text-center text-[11px] font-bold text-[#056FEC] hover:underline"
              >
                Back to Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[11px] text-[#043FAD]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#056FEC]" />
                <span>
                  Sign in with your provisioned Admin account. Self-registration is disabled.
                </span>
              </div>

              {errorText && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-rose-700 font-medium">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{errorText}</span>
                </div>
              )}

              {authNotice && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-emerald-800 font-medium">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{authNotice}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-[#1F2A55] mb-1">Admin Email</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@ischooltech.com"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#1F2A55] mb-1">Password</label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#056FEC] px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#043FAD] disabled:opacity-60 transition"
              >
                <Lock className="h-3.5 w-3.5" />
                {submitting ? 'Signing In...' : 'Sign In as Admin'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('forgot');
                  setLocalError(null);
                  setPassword('');
                }}
                className="w-full text-center text-[11px] font-bold text-[#056FEC] hover:underline"
              >
                Forgot Password?
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
