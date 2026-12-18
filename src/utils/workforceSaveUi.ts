/**
 * Editor-facing workforce save UX helpers.
 * Kept separate from the RPC adapter so TutorScheduleEditor stays adapter-free.
 */
import type { ScheduleException, TutorSchedule, VacationPeriod } from '../types/index.ts';

export const SESSION_ONLY_SAVE_NOTICE =
  'Schedule draft saved in this session only. Supabase is not configured, so this is not a Production save.';

export const PRODUCTION_SAVE_NOTICE = 'Schedule configuration saved to the database.';

export const CONCURRENCY_CONFLICT_NOTICE =
  'Another Admin updated this tutor’s saved configuration. Your unsaved edits are still here. Reload the latest saved configuration to continue, or keep editing after reconciling.';

export type ConfirmedWorkforceSave = {
  schedule: TutorSchedule;
  vacations: VacationPeriod[];
  exceptions: ScheduleException[];
};

/** Minimal save result shape shared with the board store / adapter. */
export type WorkforceSaveUiResult = {
  ok: boolean;
  confirmed: boolean;
  code?: string;
  errors: string[];
  warnings?: string[];
  value?: ConfirmedWorkforceSave;
};

/** Trim reason text; empty becomes undefined so serializers can store SQL NULL via NULLIF. */
export function normalizeOptionalReason(value: string | undefined | null): string | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Editor-facing interpretation of a save outcome.
 * A confirmed commit is always success, even when secondary warnings exist.
 */
export function interpretWorkforceSaveUiOutcome(
  result: WorkforceSaveUiResult | void | null,
): {
  kind: 'success' | 'session_only' | 'conflict' | 'failure' | 'legacy_void';
  message: string | null;
  error: string | null;
  warning: string | null;
  clearDirty: boolean;
} {
  if (!result) {
    return {
      kind: 'legacy_void',
      message: SESSION_ONLY_SAVE_NOTICE,
      error: null,
      warning: null,
      clearDirty: true,
    };
  }
  if (result.ok && result.confirmed) {
    return {
      kind: 'success',
      message: PRODUCTION_SAVE_NOTICE,
      error: null,
      warning: result.warnings?.[0] ?? null,
      clearDirty: true,
    };
  }
  if (result.ok && !result.confirmed) {
    return {
      kind: 'session_only',
      message: SESSION_ONLY_SAVE_NOTICE,
      error: null,
      warning: null,
      clearDirty: true,
    };
  }
  if (result.code === 'CONCURRENCY_CONFLICT') {
    return {
      kind: 'conflict',
      message: null,
      error: CONCURRENCY_CONFLICT_NOTICE,
      warning: null,
      clearDirty: false,
    };
  }
  return {
    kind: 'failure',
    message: null,
    error: result.errors[0] ?? failureFallback(result.code),
    warning: null,
    clearDirty: false,
  };
}

function failureFallback(code: string | undefined): string {
  if (code === 'UNAUTHORIZED') return 'Admin access is required to save workforce configuration.';
  if (code === 'NETWORK') return 'Network error while saving workforce configuration. Your edits were not saved.';
  return 'Workforce save failed. Your edits were not saved.';
}
