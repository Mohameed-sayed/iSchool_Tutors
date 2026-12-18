import type { BoardState, School, SchoolModePeriod, SessionStatus } from '../types/index.ts';
import {
  periodStatusLabel,
  validatePeriodDraft,
  validateSupportedModesSelection,
  type SchoolModePeriodDraft,
} from '../utils/schoolModePersistence.ts';
import { buildPreviewFixtureBoard } from './previewData.ts';

export type PreviewNotice = { kind: 'ok' | 'err' | 'info'; text: string };

export interface PreviewSchoolModeDraft {
  schoolId: string;
  supportedModes: SessionStatus[] | null;
  periods: SchoolModePeriodDraft[];
  expectedVersion: number;
  simulateConflict: boolean;
}

function cloneBoard(board: BoardState): BoardState {
  return structuredClone(board);
}

export function createInitialPreviewBoard(): BoardState {
  return cloneBoard(buildPreviewFixtureBoard());
}

export function draftFromSchool(school: School): PreviewSchoolModeDraft {
  return {
    schoolId: school.id,
    supportedModes: school.supportedModes == null ? null : [...school.supportedModes],
    periods: (school.modePeriods ?? []).map((p) => ({
      id: p.id,
      mode: p.mode,
      startsOn: p.startsOn,
      endsOn: p.endsOn,
      note: p.note ?? '',
      expectedVersion: p.version,
    })),
    expectedVersion: school.version ?? 1,
    simulateConflict: false,
  };
}

export function validatePreviewDraft(draft: PreviewSchoolModeDraft): string[] {
  const errors: string[] = [];
  const modesError = validateSupportedModesSelection(draft.supportedModes);
  if (modesError) errors.push(modesError);
  if (draft.supportedModes != null && draft.supportedModes.length === 0) {
    errors.push('Empty supported-mode selection is invalid.');
  }
  for (const period of draft.periods) {
    errors.push(...validatePeriodDraft(period, draft.supportedModes, draft.periods));
  }
  return errors;
}

export function applyPreviewSchoolModeSave(
  board: BoardState,
  draft: PreviewSchoolModeDraft,
): { ok: true; board: BoardState; school: School } | { ok: false; code: string; errors: string[] } {
  if (draft.simulateConflict) {
    return {
      ok: false,
      code: 'CONCURRENCY_CONFLICT',
      errors: ['Simulated OCC conflict — reload fixtures or clear the simulation toggle.'],
    };
  }
  const errors = validatePreviewDraft(draft);
  if (errors.length > 0) {
    return { ok: false, code: 'VALIDATION', errors };
  }

  const next = cloneBoard(board);
  const idx = next.schools.findIndex((s) => s.id === draft.schoolId);
  if (idx < 0) {
    return { ok: false, code: 'NOT_FOUND', errors: ['Preview school not found.'] };
  }

  const periods: SchoolModePeriod[] = draft.periods.map((p) => ({
    id: p.id,
    schoolId: draft.schoolId,
    mode: p.mode,
    startsOn: p.startsOn,
    endsOn: p.endsOn,
    note: p.note,
    version: (p.expectedVersion ?? 0) + 1,
  }));

  const school: School = {
    ...next.schools[idx]!,
    supportedModes: draft.supportedModes == null ? undefined : [...draft.supportedModes],
    modePeriods: periods,
    version: draft.expectedVersion + 1,
  };
  next.schools[idx] = school;
  return { ok: true, board: next, school };
}

export function previewPeriodLabels(periods: SchoolModePeriodDraft[], today = '2026-03-15') {
  return periods.map((p) => ({
    id: p.id,
    status: periodStatusLabel(p.startsOn, p.endsOn, today),
  }));
}
