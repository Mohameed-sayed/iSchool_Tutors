/**
 * Build-time application mode selection (Batch 5.9.4.2).
 * Pure module — must never import Supabase, Auth, or RPC adapters.
 */

export type AppMode = 'production' | 'preview-fixtures';

/**
 * Stable Vite/Vercel publish directory (Batch 5.9.4.4).
 * Independent of application mode — Preview and Production both emit here.
 */
export const BUILD_OUTPUT_DIRECTORY = 'dist' as const;

export class AppModeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppModeError';
  }
}

export interface ModeEnv {
  VITE_APP_MODE?: string;
  VERCEL_ENV?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

function hasSupabasePublicConfig(env: ModeEnv): boolean {
  const url = env.VITE_SUPABASE_URL?.trim() ?? '';
  const key = env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
  return Boolean(url && key && url.startsWith('http') && !url.includes('your-project-ref'));
}

export function assertProductionSupabaseConfig(env: ModeEnv): void {
  const url = env.VITE_SUPABASE_URL?.trim() ?? '';
  const key = env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';
  if (!url || !key) {
    throw new AppModeError(
      'Production mode requires VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    );
  }
  if (!url.startsWith('http') || url.includes('your-project-ref')) {
    throw new AppModeError('VITE_SUPABASE_URL is missing or structurally invalid.');
  }
  if (key.length < 20) {
    throw new AppModeError('VITE_SUPABASE_ANON_KEY is structurally invalid.');
  }
}

/**
 * Resolve application mode with fail-closed Vercel rules.
 * Local (no VERCEL_ENV): explicit VITE_APP_MODE, else production when public Supabase
 * config is present, else preview-fixtures for credential-free local UI.
 */
export function resolveAppMode(env: ModeEnv): AppMode {
  const vercelEnv = env.VERCEL_ENV?.trim();
  const raw = (env.VITE_APP_MODE ?? '').trim();

  if (vercelEnv === 'preview') {
    if (raw !== 'preview-fixtures') {
      throw new AppModeError(
        'Vercel Preview builds require VITE_APP_MODE=preview-fixtures (got ' +
          (raw || '<missing>') +
          ').',
      );
    }
    return 'preview-fixtures';
  }

  if (vercelEnv === 'production') {
    if (raw !== 'production') {
      throw new AppModeError(
        'Vercel Production builds require VITE_APP_MODE=production (got ' +
          (raw || '<missing>') +
          ').',
      );
    }
    assertProductionSupabaseConfig(env);
    return 'production';
  }

  // Local / unknown non-Vercel environments (including VERCEL_ENV=development).
  if (raw === 'production') {
    assertProductionSupabaseConfig(env);
    return 'production';
  }
  if (raw === 'preview-fixtures') {
    return 'preview-fixtures';
  }
  if (raw) {
    throw new AppModeError(
      `Unsupported VITE_APP_MODE="${raw}". Use "production" or "preview-fixtures".`,
    );
  }

  // Explicit local default for existing developer workflow.
  return hasSupabasePublicConfig(env) ? 'production' : 'preview-fixtures';
}

export function isPreviewFixturesMode(mode: AppMode): boolean {
  return mode === 'preview-fixtures';
}

export function entryModuleForMode(mode: AppMode): string {
  return mode === 'preview-fixtures'
    ? '/src/preview/previewMain.tsx'
    : '/src/production/productionMain.tsx';
}
