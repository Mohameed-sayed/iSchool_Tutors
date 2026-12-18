/**
 * Workforce persistence adapter.
 * - Memory-store helpers: contract/unit tests (no Production I/O).
 * - RPC helpers: authenticated Admin load/save against verified Production RPCs.
 * All workforce writes go through RPCs — never direct table DML.
 */
import type {
  BoardState,
  ScheduleException,
  TutorSchedule,
  VacationPeriod,
  Weekday,
  WeeklyWorkingDay,
} from '../types/index.ts';
import { WEEKDAYS } from '../types/index.ts';
import { validateException, validateScheduleDraft, validateVacation, type ScheduleDraft } from './tutorScheduleConfig.ts';
import { normalizeOptionalReason, type ConfirmedWorkforceSave } from './workforceSaveUi.ts';
import {
  mapRpcSchoolModeConfig,
  type SchoolModeConfig,
} from './schoolModePersistence.ts';

export { normalizeOptionalReason } from './workforceSaveUi.ts';
export type { ConfirmedWorkforceSave } from './workforceSaveUi.ts';

export const SESSION_ONLY_SAVE_NOTICE =
  'Schedule draft saved in this session only. Supabase is not configured, so this is not a Production save.';

export const PRODUCTION_SAVE_NOTICE = 'Schedule configuration saved to the database.';

export const CONCURRENCY_CONFLICT_NOTICE =
  'Another Admin updated this tutor’s saved configuration. Your unsaved edits are still here. Reload the latest saved configuration to continue, or keep editing and save again after reconciling.';

export const WORKFORCE_RPC = {
  load: 'load_workforce_config',
  saveSchedule: 'save_tutor_schedule',
  saveVacations: 'save_tutor_vacations',
  saveExceptions: 'save_tutor_schedule_exceptions',
  saveCombined: 'save_tutor_workforce_config',
} as const;

/** School mode period writes go through save_school_mode_config (Batch 5.9). Never direct DML. */
export const SCHOOL_MODE_PERIOD_WRITE_RPC = 'save_school_mode_config' as const;

export type PersistenceErrorCode =
  | 'UNAUTHORIZED'
  | 'VALIDATION'
  | 'CONCURRENCY_CONFLICT'
  | 'NOT_FOUND'
  | 'AUDIT_FAILED'
  | 'SCHEDULE_PERIOD_CONFLICT'
  | 'PERIOD_OVERLAP'
  | 'AUDIT_OR_WRITE_FAILED'
  | 'NETWORK'
  | 'UNEXPECTED';

export interface PersistenceResult<T> {
  ok: boolean;
  confirmed: boolean;
  code?: PersistenceErrorCode;
  errors: string[];
  value?: T;
  operation?: string;
  rolledBack?: boolean;
  /** Non-fatal notices after a confirmed write (e.g. post-save reload failed). */
  warnings?: string[];
}

/**
 * After the combined save RPC confirms success, prefer an authoritative reload.
 * Reload / telemetry failures must not convert a committed write into a failed save.
 */
export function resolveConfirmedWorkforceAfterSave(input: {
  tutorId: string;
  scheduleId: string;
  committed: ConfirmedWorkforceSave;
  reloaded: PersistenceResult<WorkforceSnapshot> | null;
  reloadErrorMessage?: string;
}): { confirmed: ConfirmedWorkforceSave; warnings: string[] } {
  const warnings: string[] = [];
  if (!input.reloaded || !input.reloaded.ok || !input.reloaded.value) {
    warnings.push(
      input.reloadErrorMessage ||
        'Configuration was saved, but reloading the latest server versions failed. Refresh the Workforce board to sync versions.',
    );
    return { confirmed: input.committed, warnings };
  }
  const snapshot = input.reloaded.value;
  return {
    confirmed: {
      schedule:
        snapshot.schedules.find((row) => row.id === input.scheduleId) ??
        snapshot.schedules.find((row) => row.tutorId === input.tutorId) ??
        input.committed.schedule,
      vacations: snapshot.vacations.filter((row) => row.tutorId === input.tutorId),
      exceptions: snapshot.exceptions.filter((row) => row.tutorId === input.tutorId),
    },
    warnings,
  };
}

/** Minimal Supabase-compatible client for RPC calls (mockable in tests). */
export interface WorkforceRpcClient {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
}

export interface TutorScheduleRow {
  id: string;
  tutor_id: string;
  employment_type: TutorSchedule['employmentType'];
  timezone: string | null;
  effective_from: string;
  effective_to: string | null;
  working_days: WeeklyWorkingDay[];
  rest_days: Weekday[] | null;
  version: number;
}

export interface WorkforceSnapshot {
  schedules: TutorSchedule[];
  vacations: VacationPeriod[];
  exceptions: ScheduleException[];
  /** Present when Batch 5.9 load_workforce_config extension is applied. */
  schoolModes?: SchoolModeConfig[];
}

export interface ScheduleSavePayload {
  id: string;
  tutorId: string;
  employmentType: TutorSchedule['employmentType'];
  timezone?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  workingDays: WeeklyWorkingDay[];
  restDays?: Weekday[];
  expectedVersion?: number;
}

interface StoredSchedule extends TutorSchedule {
  version: number;
}

interface StoredVacation extends VacationPeriod {
  version: number;
}

interface StoredException extends ScheduleException {
  version: number;
}

export interface AuditRecord {
  tableName: 'tutor_schedules' | 'tutor_vacations' | 'tutor_schedule_exceptions';
  recordId: string;
  tutorId: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  adminIdentity: string;
  createdAt: string;
}

export interface MemoryWorkforceStore {
  authorizedAdmin: boolean;
  tutorIds: Set<string>;
  schedules: Map<string, StoredSchedule>;
  vacations: Map<string, StoredVacation>;
  exceptions: Map<string, StoredException>;
  audit: AuditRecord[];
  failNextAudit: boolean;
}

const WEEKDAY_SET = new Set<string>(WEEKDAYS);

function cloneStore(store: MemoryWorkforceStore): MemoryWorkforceStore {
  return {
    authorizedAdmin: store.authorizedAdmin,
    tutorIds: new Set(store.tutorIds),
    schedules: new Map([...store.schedules.entries()].map(([id, row]) => [id, structuredClone(row)])),
    vacations: new Map([...store.vacations.entries()].map(([id, row]) => [id, structuredClone(row)])),
    exceptions: new Map([...store.exceptions.entries()].map(([id, row]) => [id, structuredClone(row)])),
    audit: store.audit.map((row) => structuredClone(row)),
    failNextAudit: store.failNextAudit,
  };
}

function restoreStore(target: MemoryWorkforceStore, snapshot: MemoryWorkforceStore): void {
  target.authorizedAdmin = snapshot.authorizedAdmin;
  target.tutorIds = snapshot.tutorIds;
  target.schedules = snapshot.schedules;
  target.vacations = snapshot.vacations;
  target.exceptions = snapshot.exceptions;
  target.audit = snapshot.audit;
  target.failNextAudit = snapshot.failNextAudit;
}

function fail<T>(code: PersistenceErrorCode, errors: string[]): PersistenceResult<T> {
  return { ok: false, confirmed: false, code, errors };
}

function ok<T>(value: T): PersistenceResult<T> {
  return { ok: true, confirmed: true, errors: [], value };
}

export function restDaysFromSql(value: Weekday[] | null | undefined): Weekday[] | undefined {
  if (value == null) return undefined;
  return [...value];
}

export function restDaysToSql(value: Weekday[] | undefined): Weekday[] | null {
  if (value === undefined) return null;
  return [...value];
}

export function scheduleRowToTutorSchedule(row: TutorScheduleRow): TutorSchedule {
  const schedule: TutorSchedule = {
    id: row.id,
    tutorId: row.tutor_id,
    employmentType: row.employment_type,
    timezone: row.timezone ?? undefined,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to ?? undefined,
    workingDays: row.working_days,
    version: row.version,
  };
  const restDays = restDaysFromSql(row.rest_days);
  if (restDays !== undefined) schedule.restDays = restDays;
  return schedule;
}

export function tutorScheduleToRow(schedule: TutorSchedule): TutorScheduleRow {
  return {
    id: schedule.id,
    tutor_id: schedule.tutorId,
    employment_type: schedule.employmentType,
    timezone: schedule.timezone ?? null,
    effective_from: schedule.effectiveFrom,
    effective_to: schedule.effectiveTo ?? null,
    working_days: schedule.workingDays,
    rest_days: restDaysToSql(schedule.restDays),
    version: schedule.version ?? 1,
  };
}

export function restDaysAuditValue(value: Weekday[] | undefined): string {
  if (value === undefined) return 'UNKNOWN';
  if (value.length === 0) return '[]';
  return value.join(',');
}

function draftFromPayload(payload: ScheduleSavePayload): ScheduleDraft {
  return {
    employmentType: payload.employmentType,
    restDays: payload.restDays ?? [],
    workingDays: payload.workingDays,
    effectiveFrom: payload.effectiveFrom,
    timezone: payload.timezone,
  };
}

export function validateScheduleSave(payload: ScheduleSavePayload, tutorIds: Set<string>): string[] {
  const errors: string[] = [];
  if (!payload.tutorId || !tutorIds.has(payload.tutorId)) {
    errors.push('Tutor identity is missing or unknown.');
  }
  if (payload.restDays) {
    for (const day of payload.restDays) {
      if (!WEEKDAY_SET.has(day)) errors.push(`Unknown weekly rest day: ${day}.`);
    }
  }
  errors.push(...validateScheduleDraft(draftFromPayload(payload)).errors);
  if (payload.effectiveTo && payload.effectiveTo < payload.effectiveFrom) {
    errors.push('Schedule effective end date must be on or after the start date.');
  }
  return errors;
}

export function periodsOverlap(
  leftFrom: string,
  leftTo: string | undefined,
  rightFrom: string,
  rightTo: string | undefined,
): boolean {
  const leftEnd = leftTo ?? '9999-12-31';
  const rightEnd = rightTo ?? '9999-12-31';
  return leftFrom <= rightEnd && rightFrom <= leftEnd;
}

export function findOverlappingSchedule(
  schedules: Iterable<TutorSchedule>,
  candidate: Pick<TutorSchedule, 'id' | 'tutorId' | 'effectiveFrom' | 'effectiveTo'>,
): TutorSchedule | undefined {
  return [...schedules].find(
    (item) =>
      item.tutorId === candidate.tutorId &&
      item.id !== candidate.id &&
      periodsOverlap(item.effectiveFrom, item.effectiveTo, candidate.effectiveFrom, candidate.effectiveTo),
  );
}

export function requireAuthorizedAdmin(authorizedAdmin: boolean): PersistenceResult<true> {
  if (!authorizedAdmin) return fail('UNAUTHORIZED', ['Admin access required.']);
  return ok(true);
}

export function saveSuccessNotice(input: { sessionOnly: boolean; confirmed: boolean }): string | null {
  if (input.sessionOnly) return SESSION_ONLY_SAVE_NOTICE;
  if (!input.confirmed) return null;
  return PRODUCTION_SAVE_NOTICE;
}

export function mergeRemoteWorkforcePreservingUnsavedEdits(
  local: BoardState,
  remote: WorkforceSnapshot,
  dirtyTutorIds: Iterable<string>,
): BoardState {
  const dirty = new Set(dirtyTutorIds);
  const keepLocal = <T extends { tutorId: string }>(remoteRows: T[] | undefined, localRows: T[] | undefined): T[] => [
    ...(remoteRows ?? []).filter((item) => !dirty.has(item.tutorId)),
    ...(localRows ?? []).filter((item) => dirty.has(item.tutorId)),
  ];
  return {
    ...local,
    schedules: keepLocal(remote.schedules, local.schedules),
    vacations: keepLocal(remote.vacations, local.vacations),
    scheduleExceptions: keepLocal(remote.exceptions, local.scheduleExceptions),
  };
}

export function shouldRefetchWorkforce(changedTables: string[]): boolean {
  return changedTables.some((table) =>
    table === 'tutor_schedules' || table === 'tutor_vacations' || table === 'tutor_schedule_exceptions',
  );
}

export function createMemoryWorkforceStore(tutorIds: string[], authorizedAdmin = true): MemoryWorkforceStore {
  return {
    authorizedAdmin,
    tutorIds: new Set(tutorIds),
    schedules: new Map(),
    vacations: new Map(),
    exceptions: new Map(),
    audit: [],
    failNextAudit: false,
  };
}

function writeAudit(
  store: MemoryWorkforceStore,
  record: Omit<AuditRecord, 'createdAt'>,
): void {
  if (store.failNextAudit) {
    store.failNextAudit = false;
    throw new Error('AUDIT_FAILED');
  }
  store.audit.push({ ...record, createdAt: new Date().toISOString() });
}

function scheduleAuditValues(schedule: TutorSchedule): Record<string, unknown> {
  return {
    tutorId: schedule.tutorId,
    employmentType: schedule.employmentType,
    effectiveFrom: schedule.effectiveFrom,
    effectiveTo: schedule.effectiveTo ?? null,
    workingDays: schedule.workingDays,
    restDays: schedule.restDays === undefined ? null : schedule.restDays,
  };
}

export function loadWorkforceConfig(store: MemoryWorkforceStore): PersistenceResult<WorkforceSnapshot> {
  const auth = requireAuthorizedAdmin(store.authorizedAdmin);
  if (!auth.ok) return fail(auth.code ?? 'UNAUTHORIZED', auth.errors);
  return ok({
    schedules: [...store.schedules.values()].map((row) => scheduleRowToTutorSchedule(tutorScheduleToRow(row))),
    vacations: [...store.vacations.values()],
    exceptions: [...store.exceptions.values()],
  });
}

export function saveTutorSchedule(
  store: MemoryWorkforceStore,
  payload: ScheduleSavePayload,
  adminIdentity: string,
): PersistenceResult<TutorSchedule> {
  const snapshot = cloneStore(store);
  try {
    const auth = requireAuthorizedAdmin(store.authorizedAdmin);
    if (!auth.ok) return fail(auth.code ?? 'UNAUTHORIZED', auth.errors);

    const errors = validateScheduleSave(payload, store.tutorIds);
    const overlap = findOverlappingSchedule(store.schedules.values(), {
      id: payload.id,
      tutorId: payload.tutorId,
      effectiveFrom: payload.effectiveFrom,
      effectiveTo: payload.effectiveTo,
    });
    if (overlap) {
      return fail('SCHEDULE_PERIOD_CONFLICT', ['Schedule effective period overlaps another schedule for this tutor.']);
    }
    if (errors.length > 0) return fail('VALIDATION', errors);

    const existing = store.schedules.get(payload.id);
    if (existing) {
      if (payload.expectedVersion === undefined || existing.version !== payload.expectedVersion) {
        return fail('CONCURRENCY_CONFLICT', ['This schedule was updated by another Admin. Reload and reconcile.']);
      }
    } else if (payload.expectedVersion !== undefined) {
      return fail('CONCURRENCY_CONFLICT', ['This schedule was updated by another Admin. Reload and reconcile.']);
    }

    const next: StoredSchedule = {
      id: payload.id,
      tutorId: payload.tutorId,
      employmentType: payload.employmentType,
      timezone: payload.timezone,
      effectiveFrom: payload.effectiveFrom,
      effectiveTo: payload.effectiveTo,
      workingDays: payload.workingDays,
      version: existing ? existing.version + 1 : 1,
    };
    if ('restDays' in payload) {
      if (payload.restDays !== undefined) next.restDays = [...payload.restDays];
    } else if (existing?.restDays !== undefined) {
      next.restDays = [...existing.restDays];
    }

    store.schedules.set(next.id, next);
    writeAudit(store, {
      tableName: 'tutor_schedules',
      recordId: next.id,
      tutorId: next.tutorId,
      operation: existing ? 'UPDATE' : 'INSERT',
      previousValues: existing ? scheduleAuditValues(existing) : null,
      newValues: scheduleAuditValues(next),
      adminIdentity,
    });
    return ok(scheduleRowToTutorSchedule(tutorScheduleToRow(next)));
  } catch (error) {
    restoreStore(store, snapshot);
    if (error instanceof Error && error.message === 'AUDIT_FAILED') {
      return fail('AUDIT_FAILED', ['Schedule change rolled back because audit logging failed.']);
    }
    restoreStore(store, snapshot);
    throw error;
  }
}

export interface VersionedDeletion {
  id: string;
  expectedVersion: number;
}

export function buildVersionedDeletions<T extends { id: string; version?: number }>(
  current: T[],
  nextIds: Iterable<string>,
): VersionedDeletion[] | { error: string } {
  const keep = new Set(nextIds);
  const deletions: VersionedDeletion[] = [];
  for (const row of current) {
    if (keep.has(row.id)) continue;
    if (row.version === undefined) {
      return { error: `Existing row ${row.id} is missing a version token required for deletion.` };
    }
    deletions.push({ id: row.id, expectedVersion: row.version });
  }
  return deletions;
}

export function saveTutorVacations(
  store: MemoryWorkforceStore,
  tutorId: string,
  vacations: Array<VacationPeriod & { expectedVersion?: number }>,
  adminIdentity: string,
  deletions: VersionedDeletion[] = [],
): PersistenceResult<VacationPeriod[]> {
  const snapshot = cloneStore(store);
  try {
    const auth = requireAuthorizedAdmin(store.authorizedAdmin);
    if (!auth.ok) return fail(auth.code ?? 'UNAUTHORIZED', auth.errors);
    if (!store.tutorIds.has(tutorId)) return fail('NOT_FOUND', ['Tutor identity is missing or unknown.']);

    const errors = vacations.flatMap((vacation) => {
      const next = [...validateVacation(vacation).errors];
      if (vacation.tutorId !== tutorId) next.push('Vacation tutor identity does not match the requested tutor.');
      return next;
    });
    if (errors.length > 0) return fail('VALIDATION', errors);

    const keepIds = new Set(vacations.map((item) => item.id));
    const deletionById = new Map(deletions.map((item) => [item.id, item]));
    for (const deletion of deletions) {
      if (keepIds.has(deletion.id)) {
        return fail('VALIDATION', ['A vacation cannot be kept and deleted in the same save.']);
      }
      if (!deletion.id || deletion.expectedVersion === undefined) {
        return fail('VALIDATION', ['Every vacation deletion needs an id and expectedVersion.']);
      }
    }

    const current = [...store.vacations.values()].filter((item) => item.tutorId === tutorId);
    for (const row of current) {
      const incoming = vacations.find((item) => item.id === row.id);
      if (incoming) {
        if (incoming.expectedVersion === undefined || incoming.expectedVersion !== row.version) {
          restoreStore(store, snapshot);
          return fail('CONCURRENCY_CONFLICT', ['This vacation was updated by another Admin. Reload and reconcile.']);
        }
        continue;
      }
      const deletion = deletionById.get(row.id);
      if (!deletion) {
        restoreStore(store, snapshot);
        return fail('VALIDATION', [`Existing vacation ${row.id} must be kept with expectedVersion or listed in deletions.`]);
      }
      if (deletion.expectedVersion !== row.version) {
        restoreStore(store, snapshot);
        return fail('CONCURRENCY_CONFLICT', ['This vacation was updated by another Admin. Reload and reconcile.']);
      }
    }

    for (const deletion of deletions) {
      const existing = store.vacations.get(deletion.id);
      if (!existing || existing.tutorId !== tutorId || existing.version !== deletion.expectedVersion) {
        restoreStore(store, snapshot);
        return fail('CONCURRENCY_CONFLICT', ['This vacation was updated by another Admin. Reload and reconcile.']);
      }
      store.vacations.delete(deletion.id);
      writeAudit(store, {
        tableName: 'tutor_vacations',
        recordId: deletion.id,
        tutorId,
        operation: 'DELETE',
        previousValues: { ...existing },
        newValues: null,
        adminIdentity,
      });
    }

    const saved: VacationPeriod[] = [];
    for (const vacation of vacations) {
      const existing = store.vacations.get(vacation.id);
      if (!existing && vacation.expectedVersion !== undefined) {
        restoreStore(store, snapshot);
        return fail('CONCURRENCY_CONFLICT', ['This vacation was updated by another Admin. Reload and reconcile.']);
      }
      const next: StoredVacation = {
        ...vacation,
        version: existing ? existing.version + 1 : 1,
      };
      store.vacations.set(next.id, next);
      writeAudit(store, {
        tableName: 'tutor_vacations',
        recordId: next.id,
        tutorId,
        operation: existing ? 'UPDATE' : 'INSERT',
        previousValues: existing ? { ...existing } : null,
        newValues: { ...next },
        adminIdentity,
      });
      saved.push(next);
    }
    return ok(saved);
  } catch (error) {
    restoreStore(store, snapshot);
    if (error instanceof Error && error.message === 'AUDIT_FAILED') {
      return fail('AUDIT_FAILED', ['Vacation change rolled back because audit logging failed.']);
    }
    throw error;
  }
}

export function saveTutorScheduleExceptions(
  store: MemoryWorkforceStore,
  tutorId: string,
  exceptions: Array<ScheduleException & { expectedVersion?: number }>,
  adminIdentity: string,
  deletions: VersionedDeletion[] = [],
): PersistenceResult<ScheduleException[]> {
  const snapshot = cloneStore(store);
  try {
    const auth = requireAuthorizedAdmin(store.authorizedAdmin);
    if (!auth.ok) return fail(auth.code ?? 'UNAUTHORIZED', auth.errors);
    if (!store.tutorIds.has(tutorId)) return fail('NOT_FOUND', ['Tutor identity is missing or unknown.']);

    const errors = exceptions.flatMap((exception) => {
      const next = [...validateException(exception).errors];
      if (exception.tutorId !== tutorId) next.push('Exception tutor identity does not match the requested tutor.');
      return next;
    });
    if (errors.length > 0) return fail('VALIDATION', errors);

    const keepIds = new Set(exceptions.map((item) => item.id));
    const deletionById = new Map(deletions.map((item) => [item.id, item]));
    for (const deletion of deletions) {
      if (keepIds.has(deletion.id)) {
        return fail('VALIDATION', ['An exception cannot be kept and deleted in the same save.']);
      }
      if (!deletion.id || deletion.expectedVersion === undefined) {
        return fail('VALIDATION', ['Every exception deletion needs an id and expectedVersion.']);
      }
    }

    const current = [...store.exceptions.values()].filter((item) => item.tutorId === tutorId);
    for (const row of current) {
      const incoming = exceptions.find((item) => item.id === row.id);
      if (incoming) {
        if (incoming.expectedVersion === undefined || incoming.expectedVersion !== row.version) {
          restoreStore(store, snapshot);
          return fail('CONCURRENCY_CONFLICT', ['This exception was updated by another Admin. Reload and reconcile.']);
        }
        continue;
      }
      const deletion = deletionById.get(row.id);
      if (!deletion) {
        restoreStore(store, snapshot);
        return fail('VALIDATION', [`Existing exception ${row.id} must be kept with expectedVersion or listed in deletions.`]);
      }
      if (deletion.expectedVersion !== row.version) {
        restoreStore(store, snapshot);
        return fail('CONCURRENCY_CONFLICT', ['This exception was updated by another Admin. Reload and reconcile.']);
      }
    }

    for (const deletion of deletions) {
      const existing = store.exceptions.get(deletion.id);
      if (!existing || existing.tutorId !== tutorId || existing.version !== deletion.expectedVersion) {
        restoreStore(store, snapshot);
        return fail('CONCURRENCY_CONFLICT', ['This exception was updated by another Admin. Reload and reconcile.']);
      }
      store.exceptions.delete(deletion.id);
      writeAudit(store, {
        tableName: 'tutor_schedule_exceptions',
        recordId: deletion.id,
        tutorId,
        operation: 'DELETE',
        previousValues: { ...existing },
        newValues: null,
        adminIdentity,
      });
    }

    const saved: ScheduleException[] = [];
    for (const exception of exceptions) {
      const existing = store.exceptions.get(exception.id);
      if (!existing && exception.expectedVersion !== undefined) {
        restoreStore(store, snapshot);
        return fail('CONCURRENCY_CONFLICT', ['This exception was updated by another Admin. Reload and reconcile.']);
      }
      const next: StoredException = {
        ...exception,
        version: existing ? existing.version + 1 : 1,
      };
      store.exceptions.set(next.id, next);
      writeAudit(store, {
        tableName: 'tutor_schedule_exceptions',
        recordId: next.id,
        tutorId,
        operation: existing ? 'UPDATE' : 'INSERT',
        previousValues: existing ? { ...existing } : null,
        newValues: { ...next },
        adminIdentity,
      });
      saved.push(next);
    }
    return ok(saved);
  } catch (error) {
    restoreStore(store, snapshot);
    if (error instanceof Error && error.message === 'AUDIT_FAILED') {
      return fail('AUDIT_FAILED', ['Exception change rolled back because audit logging failed.']);
    }
    throw error;
  }
}

export function buildScheduleSavePayload(schedule: TutorSchedule): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: schedule.id,
    tutorId: schedule.tutorId,
    employmentType: schedule.employmentType,
    effectiveFrom: schedule.effectiveFrom,
    workingDays: schedule.workingDays,
  };
  if (schedule.timezone) payload.timezone = schedule.timezone;
  if (schedule.effectiveTo) payload.effectiveTo = schedule.effectiveTo;
  if (schedule.version !== undefined) payload.expectedVersion = schedule.version;
  if (schedule.restDays !== undefined) payload.restDays = [...schedule.restDays];
  return payload;
}

export function supportedModesFromSql(value: string[] | null | undefined): string[] | undefined {
  if (value == null) return undefined;
  return [...value];
}

export function recoverUnsavedDraftAfterConflict<T>(draft: T): { draft: T; reloadRequired: true } {
  return { draft, reloadRequired: true };
}

export function saveTutorWorkforceConfig(
  store: MemoryWorkforceStore,
  input: {
    schedule: ScheduleSavePayload;
    vacations: Array<VacationPeriod & { expectedVersion?: number }>;
    exceptions: Array<ScheduleException & { expectedVersion?: number }>;
    vacationDeletions?: VersionedDeletion[];
    exceptionDeletions?: VersionedDeletion[];
  },
  adminIdentity: string,
): PersistenceResult<{ schedule: TutorSchedule; vacations: VacationPeriod[]; exceptions: ScheduleException[] }> {
  const snapshot = cloneStore(store);
  const scheduleResult = saveTutorSchedule(store, input.schedule, adminIdentity);
  if (!scheduleResult.ok || !scheduleResult.value) {
    restoreStore(store, snapshot);
    return fail(scheduleResult.code ?? 'VALIDATION', scheduleResult.errors);
  }
  const vacationResult = saveTutorVacations(
    store,
    input.schedule.tutorId,
    input.vacations,
    adminIdentity,
    input.vacationDeletions ?? [],
  );
  if (!vacationResult.ok || !vacationResult.value) {
    restoreStore(store, snapshot);
    return fail(vacationResult.code ?? 'VALIDATION', vacationResult.errors);
  }
  const exceptionResult = saveTutorScheduleExceptions(
    store,
    input.schedule.tutorId,
    input.exceptions,
    adminIdentity,
    input.exceptionDeletions ?? [],
  );
  if (!exceptionResult.ok || !exceptionResult.value) {
    restoreStore(store, snapshot);
    return fail(exceptionResult.code ?? 'VALIDATION', exceptionResult.errors);
  }
  return ok({
    schedule: scheduleResult.value,
    vacations: vacationResult.value,
    exceptions: exceptionResult.value,
  });
}

// ---------------------------------------------------------------------------
// Production RPC adapter (Batch 5.8)
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function stringErrors(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === 'string' ? item : String(item)));
}

export function normalizeWorkforceRpcError(
  payload: unknown,
  fallback: PersistenceErrorCode = 'UNEXPECTED',
): PersistenceResult<never> {
  const row = asRecord(payload);
  const codeRaw = asString(row?.code);
  const allowed: PersistenceErrorCode[] = [
    'UNAUTHORIZED',
    'VALIDATION',
    'CONCURRENCY_CONFLICT',
    'NOT_FOUND',
    'AUDIT_FAILED',
    'SCHEDULE_PERIOD_CONFLICT',
    'PERIOD_OVERLAP',
    'AUDIT_OR_WRITE_FAILED',
    'NETWORK',
    'UNEXPECTED',
  ];
  const code = (allowed.includes(codeRaw as PersistenceErrorCode)
    ? (codeRaw as PersistenceErrorCode)
    : fallback);
  const errors = stringErrors(row?.errors);
  return {
    ok: false,
    confirmed: false,
    code,
    errors: errors.length > 0 ? errors : ['Workforce persistence request failed.'],
    operation: asString(row?.operation),
    rolledBack: row?.rolledBack === true,
  };
}

export function mapRpcScheduleToTutorSchedule(raw: unknown): TutorSchedule | null {
  const row = asRecord(raw);
  if (!row) return null;
  const id = asString(row.id);
  const tutorId = asString(row.tutorId);
  const employmentType = asString(row.employmentType);
  const effectiveFrom = asString(row.effectiveFrom);
  if (!id || !tutorId || !effectiveFrom) return null;
  if (employmentType !== 'Full Time' && employmentType !== 'Part Time') return null;
  const schedule: TutorSchedule = {
    id,
    tutorId,
    employmentType,
    effectiveFrom,
    workingDays: Array.isArray(row.workingDays) ? (row.workingDays as WeeklyWorkingDay[]) : [],
  };
  const timezone = asString(row.timezone);
  if (timezone) schedule.timezone = timezone;
  const effectiveTo = asString(row.effectiveTo);
  if (effectiveTo) schedule.effectiveTo = effectiveTo;
  const version = asNumber(row.version);
  if (version !== undefined) schedule.version = version;
  // Preserve omit vs explicit [] — only set restDays when the key is present and non-null.
  if (Object.prototype.hasOwnProperty.call(row, 'restDays') && row.restDays != null && Array.isArray(row.restDays)) {
    schedule.restDays = [...(row.restDays as Weekday[])];
  }
  return schedule;
}

export function mapRpcVacationToVacationPeriod(raw: unknown): VacationPeriod | null {
  const row = asRecord(raw);
  if (!row) return null;
  const id = asString(row.id);
  const tutorId = asString(row.tutorId);
  const startsOn = asString(row.startsOn);
  const endsOn = asString(row.endsOn);
  const kind = asString(row.kind);
  if (!id || !tutorId || !startsOn || !endsOn) return null;
  if (kind !== 'full_day' && kind !== 'partial_day') return null;
  const vacation: VacationPeriod = { id, tutorId, startsOn, endsOn, kind };
  const startTime = asString(row.startTime);
  const endTime = asString(row.endTime);
  const reason = asString(row.reason);
  if (startTime) vacation.startTime = startTime;
  if (endTime) vacation.endTime = endTime;
  if (reason) vacation.reason = reason;
  const version = asNumber(row.version);
  if (version !== undefined) vacation.version = version;
  return vacation;
}

export function mapRpcExceptionToScheduleException(raw: unknown): ScheduleException | null {
  const row = asRecord(raw);
  if (!row) return null;
  const id = asString(row.id);
  const tutorId = asString(row.tutorId);
  const onDate = asString(row.onDate);
  const kind = asString(row.kind);
  if (!id || !tutorId || !onDate || !kind) return null;
  if (kind !== 'unavailable' && kind !== 'extra' && kind !== 'replace_day' && kind !== 'partial_vacation') {
    return null;
  }
  const exception: ScheduleException = { id, tutorId, onDate, kind };
  const startTime = asString(row.startTime);
  const endTime = asString(row.endTime);
  const reason = asString(row.reason);
  if (startTime) exception.startTime = startTime;
  if (endTime) exception.endTime = endTime;
  if (reason) exception.reason = reason;
  const effectiveFrom = asString(row.effectiveFrom);
  const effectiveTo = asString(row.effectiveTo);
  if (effectiveFrom) exception.effectiveFrom = effectiveFrom;
  if (effectiveTo) exception.effectiveTo = effectiveTo;
  const version = asNumber(row.version);
  if (version !== undefined) exception.version = version;
  return exception;
}

export function parseWorkforceLoadResponse(data: unknown): PersistenceResult<WorkforceSnapshot> {
  const row = asRecord(data);
  if (!row) return fail('UNEXPECTED', ['Workforce load returned an unexpected response.']);
  if (row.ok === false) return normalizeWorkforceRpcError(row, 'UNAUTHORIZED');
  if (row.ok !== true) return fail('UNEXPECTED', ['Workforce load response missing ok=true.']);

  const schedules = Array.isArray(row.schedules)
    ? row.schedules.map(mapRpcScheduleToTutorSchedule).filter((item): item is TutorSchedule => item !== null)
    : [];
  const vacations = Array.isArray(row.vacations)
    ? row.vacations.map(mapRpcVacationToVacationPeriod).filter((item): item is VacationPeriod => item !== null)
    : [];
  const exceptions = Array.isArray(row.exceptions)
    ? row.exceptions.map(mapRpcExceptionToScheduleException).filter((item): item is ScheduleException => item !== null)
    : [];

  const snapshot: WorkforceSnapshot = { schedules, vacations, exceptions };
  if (Object.prototype.hasOwnProperty.call(row, 'schoolModes') && Array.isArray(row.schoolModes)) {
    snapshot.schoolModes = row.schoolModes
      .map(mapRpcSchoolModeConfig)
      .filter((item): item is SchoolModeConfig => item !== null);
  }

  return ok(snapshot);
}

export function hydrateBoardWithWorkforce(
  board: BoardState,
  snapshot: WorkforceSnapshot,
): BoardState {
  return {
    ...board,
    schedules: snapshot.schedules.map((item) => ({ ...item })),
    vacations: snapshot.vacations.map((item) => ({ ...item })),
    scheduleExceptions: snapshot.exceptions.map((item) => ({ ...item })),
  };
}

export function serializeScheduleRpcPayload(schedule: TutorSchedule): {
  p_schedule: Record<string, unknown>;
  p_expected_version: number | null;
} {
  const p_schedule: Record<string, unknown> = {
    id: schedule.id,
    tutorId: schedule.tutorId,
    employmentType: schedule.employmentType,
    effectiveFrom: schedule.effectiveFrom,
    workingDays: schedule.workingDays,
  };
  if (schedule.timezone) p_schedule.timezone = schedule.timezone;
  if (schedule.effectiveTo) p_schedule.effectiveTo = schedule.effectiveTo;
  // Omit restDays when missing so SQL NULL stays distinct from explicit [].
  if (schedule.restDays !== undefined) p_schedule.restDays = [...schedule.restDays];
  return {
    p_schedule,
    p_expected_version: schedule.version ?? null,
  };
}

export function serializeVacationRpcItem(
  vacation: VacationPeriod,
  previousVersion?: number,
): Record<string, unknown> {
  const item: Record<string, unknown> = {
    id: vacation.id,
    tutorId: vacation.tutorId,
    startsOn: vacation.startsOn,
    endsOn: vacation.endsOn,
    kind: vacation.kind,
  };
  if (vacation.startTime) item.startTime = vacation.startTime;
  if (vacation.endTime) item.endTime = vacation.endTime;
  const reason = normalizeOptionalReason(vacation.reason);
  // Always send reason key on upsert so SQL NULLIF can clear previously stored reasons.
  item.reason = reason ?? '';
  const expected = vacation.version ?? previousVersion;
  if (expected !== undefined) item.expectedVersion = expected;
  return item;
}

export function serializeExceptionRpcItem(
  exception: ScheduleException,
  previousVersion?: number,
): Record<string, unknown> {
  const item: Record<string, unknown> = {
    id: exception.id,
    tutorId: exception.tutorId,
    onDate: exception.onDate,
    kind: exception.kind,
  };
  if (exception.startTime) item.startTime = exception.startTime;
  if (exception.endTime) item.endTime = exception.endTime;
  const reason = normalizeOptionalReason(exception.reason);
  item.reason = reason ?? '';
  if (exception.effectiveFrom) item.effectiveFrom = exception.effectiveFrom;
  if (exception.effectiveTo) item.effectiveTo = exception.effectiveTo;
  const expected = exception.version ?? previousVersion;
  if (expected !== undefined) item.expectedVersion = expected;
  return item;
}

export function buildCombinedWorkforceSaveArgs(input: {
  schedule: TutorSchedule;
  vacations: VacationPeriod[];
  exceptions: ScheduleException[];
  previousVacations: VacationPeriod[];
  previousExceptions: ScheduleException[];
}): PersistenceResult<{
  p_schedule: Record<string, unknown>;
  p_expected_version: number | null;
  p_vacations: Record<string, unknown>[];
  p_exceptions: Record<string, unknown>[];
  p_vacation_deletions: VersionedDeletion[];
  p_exception_deletions: VersionedDeletion[];
}> {
  const prevVacById = new Map(input.previousVacations.map((row) => [row.id, row]));
  const prevExcById = new Map(input.previousExceptions.map((row) => [row.id, row]));

  const vacationDeletions = buildVersionedDeletions(
    input.previousVacations,
    input.vacations.map((row) => row.id),
  );
  if ('error' in vacationDeletions) return fail('VALIDATION', [vacationDeletions.error]);

  const exceptionDeletions = buildVersionedDeletions(
    input.previousExceptions,
    input.exceptions.map((row) => row.id),
  );
  if ('error' in exceptionDeletions) return fail('VALIDATION', [exceptionDeletions.error]);

  const vacations = input.vacations.map((vacation) => {
    const previous = prevVacById.get(vacation.id);
    return serializeVacationRpcItem(vacation, previous?.version);
  });
  for (const vacation of vacations) {
    if (prevVacById.has(String(vacation.id)) && vacation.expectedVersion === undefined) {
      return fail('VALIDATION', [`Existing vacation ${String(vacation.id)} needs expectedVersion.`]);
    }
  }

  const exceptions = input.exceptions.map((exception) => {
    const previous = prevExcById.get(exception.id);
    return serializeExceptionRpcItem(exception, previous?.version);
  });
  for (const exception of exceptions) {
    if (prevExcById.has(String(exception.id)) && exception.expectedVersion === undefined) {
      return fail('VALIDATION', [`Existing exception ${String(exception.id)} needs expectedVersion.`]);
    }
  }

  const scheduleArgs = serializeScheduleRpcPayload(input.schedule);
  return ok({
    ...scheduleArgs,
    p_vacations: vacations,
    p_exceptions: exceptions,
    p_vacation_deletions: vacationDeletions,
    p_exception_deletions: exceptionDeletions,
  });
}

export function applyServerVersionsAfterSave(
  input: {
    schedule: TutorSchedule;
    vacations: VacationPeriod[];
    exceptions: ScheduleException[];
  },
  rpcBody: unknown,
): { schedule: TutorSchedule; vacations: VacationPeriod[]; exceptions: ScheduleException[] } {
  const row = asRecord(rpcBody);
  const scheduleBlock = asRecord(row?.schedule);
  const scheduleVersion = asNumber(scheduleBlock?.version);
  const schedule: TutorSchedule = {
    ...input.schedule,
    version: scheduleVersion ?? (input.schedule.version !== undefined ? input.schedule.version + 1 : 1),
  };

  // Combined save does not return full vacation/exception rows; bump versions locally after confirmed success.
  const vacations = input.vacations.map((vacation) => ({
    ...vacation,
    version: vacation.version !== undefined ? vacation.version + 1 : 1,
  }));
  const exceptions = input.exceptions.map((exception) => ({
    ...exception,
    version: exception.version !== undefined ? exception.version + 1 : 1,
  }));
  return { schedule, vacations, exceptions };
}

export function classifyWorkforceFailure(
  code: PersistenceErrorCode | undefined,
): 'validation' | 'authorization' | 'concurrency' | 'network' | 'unexpected' {
  if (code === 'VALIDATION' || code === 'SCHEDULE_PERIOD_CONFLICT') return 'validation';
  if (code === 'UNAUTHORIZED') return 'authorization';
  if (code === 'CONCURRENCY_CONFLICT') return 'concurrency';
  if (code === 'NETWORK') return 'network';
  return 'unexpected';
}

export function workforceFailureMessage(result: PersistenceResult<unknown>): string {
  const kind = classifyWorkforceFailure(result.code);
  if (kind === 'concurrency') return CONCURRENCY_CONFLICT_NOTICE;
  if (result.errors[0]) return result.errors[0];
  if (kind === 'authorization') return 'Admin access is required to save workforce configuration.';
  if (kind === 'network') return 'Network error while saving workforce configuration. Your edits were not saved.';
  return 'Workforce save failed. Your edits were not saved.';
}

export async function rpcLoadWorkforceConfig(
  client: WorkforceRpcClient,
): Promise<PersistenceResult<WorkforceSnapshot>> {
  try {
    const { data, error } = await client.rpc(WORKFORCE_RPC.load);
    if (error) {
      return fail('NETWORK', [error.message || 'Failed to load workforce configuration.']);
    }
    return parseWorkforceLoadResponse(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load workforce configuration.';
    return fail('NETWORK', [message]);
  }
}

export async function rpcSaveTutorWorkforceConfig(
  client: WorkforceRpcClient,
  input: {
    schedule: TutorSchedule;
    vacations: VacationPeriod[];
    exceptions: ScheduleException[];
    previousVacations: VacationPeriod[];
    previousExceptions: ScheduleException[];
  },
): Promise<PersistenceResult<{ schedule: TutorSchedule; vacations: VacationPeriod[]; exceptions: ScheduleException[] }>> {
  const args = buildCombinedWorkforceSaveArgs(input);
  if (!args.ok || !args.value) {
    return fail(args.code ?? 'VALIDATION', args.errors);
  }

  try {
    const { data, error } = await client.rpc(WORKFORCE_RPC.saveCombined, args.value);
    if (error) {
      return fail('NETWORK', [error.message || 'Failed to save workforce configuration.']);
    }
    const row = asRecord(data);
    if (!row) return fail('UNEXPECTED', ['Workforce save returned an unexpected response.']);
    if (row.ok !== true) {
      return normalizeWorkforceRpcError(row, 'VALIDATION');
    }
    return ok(applyServerVersionsAfterSave(input, data));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save workforce configuration.';
    return fail('NETWORK', [message]);
  }
}

/** Security guard for tests: workforce adapter must not issue table DML helpers. */
export function workforceAdapterUsesRpcOnly(source: string): boolean {
  // Ignore this helper's own pattern literals when scanning the module source.
  const scanned = source.replace(
    /export function workforceAdapterUsesRpcOnly[\s\S]*?\n\}/,
    '',
  );
  const forbidden = [
    /\.from\(\s*['"]tutor_schedules['"]\s*\)/,
    /\.from\(\s*['"]tutor_vacations['"]\s*\)/,
    /\.from\(\s*['"]tutor_schedule_exceptions['"]\s*\)/,
    /\.from\(\s*['"]school_mode_periods['"]\s*\)/,
    /service[_-]?role/i,
  ];
  if (forbidden.some((pattern) => pattern.test(scanned))) return false;
  return (
    scanned.includes(WORKFORCE_RPC.load) &&
    scanned.includes(WORKFORCE_RPC.saveCombined)
  );
}
