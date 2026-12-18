/**
 * School Mode persistence adapter (Batch 5.9).
 * RPC-only writes — never direct table DML on schools / school_mode_periods.
 * Preserves supportedModes NULL (unknown) vs explicit Online / Offline / Both.
 */
import type { School, SchoolModePeriod, SessionStatus } from '../types/index.ts';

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
  warnings?: string[];
}

export interface WorkforceRpcClient {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
}

export const SCHOOL_MODE_RPC = {
  loadWorkforce: 'load_workforce_config',
  load: 'load_school_mode_config',
  save: 'save_school_mode_config',
} as const;

/** Verified write RPC for school mode periods (Batch 5.9 draft). */
export const SCHOOL_MODE_PERIOD_WRITE_RPC = SCHOOL_MODE_RPC.save;

export const SCHOOL_MODE_CONCURRENCY_NOTICE =
  'Another Admin updated this school’s delivery-mode configuration. Your unsaved edits are still here. Reload the latest saved configuration to continue, or keep editing and save again after reconciling.';

export const SCHOOL_MODE_RELOAD_REPLACES_NOTICE =
  'Reloading replaces unsaved School Mode edits with the latest server configuration.';

export type SchoolModePersistenceErrorCode = PersistenceErrorCode;

export interface SchoolModeConfig {
  schoolId: string;
  /** null/undefined = unknown / not configured. Never use []. */
  supportedModes: SessionStatus[] | null;
  version: number;
  periods: SchoolModePeriod[];
}

export interface SchoolModePeriodDraft {
  id: string;
  mode: SessionStatus;
  startsOn: string;
  endsOn: string;
  note?: string;
  groupId?: string;
  /** Required for updates of existing periods; omit for new periods. */
  expectedVersion?: number;
}

export interface SchoolModeDeletion {
  id: string;
  expectedVersion: number;
}

export interface SaveSchoolModeInput {
  schoolId: string;
  expectedVersion: number;
  /** null = explicitly unknown; never send []. */
  supportedModes: SessionStatus[] | null;
  periods: SchoolModePeriodDraft[];
  deletions?: SchoolModeDeletion[];
}

const VALID_MODES: SessionStatus[] = ['Online', 'Offline'];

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

function fail<T = never>(
  code: SchoolModePersistenceErrorCode,
  errors: string[],
  extra?: Partial<PersistenceResult<T>>,
): PersistenceResult<T> {
  return { ok: false, confirmed: false, code, errors, ...extra };
}

function ok<T>(value: T): PersistenceResult<T> {
  return { ok: true, confirmed: true, errors: [], value };
}

export function isIsoDateOnly(value: string | undefined | null): boolean {
  if (!value) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Inclusive date-range overlap (same convention as SQL daterange(..., '[]')). */
export function inclusiveDateRangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/** Adjacent allowed when A's exclusive next day equals B's start. */
export function areInclusivePeriodsAdjacent(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  if (inclusiveDateRangesOverlap(aStart, aEnd, bStart, bEnd)) return false;
  const nextDay = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + 1));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  };
  return nextDay(aEnd) === bStart || nextDay(bEnd) === aStart;
}

export function normalizeSupportedModesInput(
  modes: SessionStatus[] | null | undefined,
): SessionStatus[] | null {
  if (modes == null) return null;
  const unique = VALID_MODES.filter((mode) => modes.includes(mode));
  return unique.length > 0 ? unique : null;
}

export function validateSupportedModesSelection(
  modes: SessionStatus[] | null | undefined,
): string | null {
  if (modes == null) return null;
  if (modes.length === 0) {
    return 'Select Online and/or Offline, or leave configuration as Not configured. Empty selection is invalid.';
  }
  if (modes.some((mode) => mode !== 'Online' && mode !== 'Offline')) {
    return 'Supported modes must be Online and/or Offline.';
  }
  return null;
}

export function periodStatusLabel(
  startsOn: string,
  endsOn: string,
  today = new Date().toISOString().slice(0, 10),
): 'historical' | 'current' | 'future' {
  if (endsOn < today) return 'historical';
  if (startsOn > today) return 'future';
  return 'current';
}

export function validatePeriodDraft(
  draft: SchoolModePeriodDraft,
  supportedModes: SessionStatus[] | null,
  others: SchoolModePeriodDraft[],
): string[] {
  const errors: string[] = [];
  if (!draft.id.trim()) errors.push('Period id is required.');
  if (draft.mode !== 'Online' && draft.mode !== 'Offline') {
    errors.push('Period mode must be Online or Offline.');
  }
  if (supportedModes == null) {
    errors.push('Configure supported modes before adding operating periods.');
  } else if (!supportedModes.includes(draft.mode)) {
    errors.push(`Period mode ${draft.mode} is not in the school’s supported modes.`);
  }
  if (!isIsoDateOnly(draft.startsOn) || !isIsoDateOnly(draft.endsOn)) {
    errors.push('Period dates must be YYYY-MM-DD.');
  } else if (draft.startsOn > draft.endsOn) {
    errors.push('Start date must be on or before end date.');
  } else {
    for (const other of others) {
      if (other.id === draft.id) continue;
      if (other.mode !== draft.mode) continue;
      if (
        isIsoDateOnly(other.startsOn) &&
        isIsoDateOnly(other.endsOn) &&
        inclusiveDateRangesOverlap(draft.startsOn, draft.endsOn, other.startsOn, other.endsOn)
      ) {
        errors.push(`Overlaps same-mode period ${other.id} (inclusive bounds).`);
      }
    }
  }
  return errors;
}

export function mapRpcSchoolModePeriod(raw: unknown, fallbackSchoolId?: string): SchoolModePeriod | null {
  const row = asRecord(raw);
  if (!row) return null;
  const id = asString(row.id);
  const schoolId = asString(row.schoolId) ?? fallbackSchoolId;
  const mode = asString(row.mode);
  const startsOn = asString(row.startsOn);
  const endsOn = asString(row.endsOn);
  if (!id || !schoolId || !startsOn || !endsOn) return null;
  if (mode !== 'Online' && mode !== 'Offline') return null;
  const period: SchoolModePeriod = {
    id,
    schoolId,
    mode,
    startsOn,
    endsOn,
  };
  const note = asString(row.note);
  if (note !== undefined) period.note = note;
  const groupId = asString(row.groupId);
  if (groupId) period.groupId = groupId;
  const version = asNumber(row.version);
  if (version !== undefined) period.version = version;
  return period;
}

/**
 * Maps RPC supportedModes. JSON null → null (unknown). Never converts null to [].
 */
export function mapRpcSupportedModes(raw: unknown): SessionStatus[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) return null;
  const modes = VALID_MODES.filter((mode) => raw.includes(mode));
  return modes.length > 0 ? modes : null;
}

export function mapRpcSchoolModeConfig(raw: unknown): SchoolModeConfig | null {
  const row = asRecord(raw);
  if (!row) return null;
  const schoolId = asString(row.schoolId);
  const version = asNumber(row.version);
  if (!schoolId || version === undefined) return null;

  // Preserve JSON null: key present with null ⇒ unknown.
  let supportedModes: SessionStatus[] | null = null;
  if (Object.prototype.hasOwnProperty.call(row, 'supportedModes')) {
    supportedModes = mapRpcSupportedModes(row.supportedModes);
  }

  const periods = Array.isArray(row.periods)
    ? row.periods
        .map((item) => mapRpcSchoolModePeriod(item, schoolId))
        .filter((item): item is SchoolModePeriod => item !== null)
    : [];

  return { schoolId, supportedModes, version, periods };
}

export function normalizeSchoolModeRpcError(
  payload: unknown,
  fallback: SchoolModePersistenceErrorCode = 'UNEXPECTED',
): PersistenceResult<never> {
  const row = asRecord(payload);
  const codeRaw = asString(row?.code);
  const allowed: SchoolModePersistenceErrorCode[] = [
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
  const code = allowed.includes(codeRaw as SchoolModePersistenceErrorCode)
    ? (codeRaw as SchoolModePersistenceErrorCode)
    : fallback;
  const errors =
    Array.isArray(row?.errors) && row.errors.length > 0
      ? (row.errors as unknown[]).map((item) => (typeof item === 'string' ? item : String(item)))
      : ['School mode persistence request failed.'];
  return {
    ok: false,
    confirmed: false,
    code,
    errors,
    operation: asString(row?.operation),
    rolledBack: row?.rolledBack === true,
  };
}

export function parseSchoolModeLoadResponse(data: unknown): PersistenceResult<SchoolModeConfig> {
  const row = asRecord(data);
  if (!row) return fail('UNEXPECTED', ['School mode load returned an unexpected response.']);
  if (row.ok === false) return normalizeSchoolModeRpcError(row, 'UNAUTHORIZED');
  if (row.ok !== true) return fail('UNEXPECTED', ['School mode load response missing ok=true.']);
  const config = mapRpcSchoolModeConfig(row.schoolMode);
  if (!config) return fail('UNEXPECTED', ['School mode payload was missing or malformed.']);
  return ok(config);
}

export function parseSchoolModesFromWorkforceLoad(data: unknown): PersistenceResult<SchoolModeConfig[]> {
  const row = asRecord(data);
  if (!row) return fail('UNEXPECTED', ['Workforce load returned an unexpected response.']);
  if (row.ok === false) return normalizeSchoolModeRpcError(row, 'UNAUTHORIZED');
  if (row.ok !== true) return fail('UNEXPECTED', ['Workforce load response missing ok=true.']);
  if (!Object.prototype.hasOwnProperty.call(row, 'schoolModes')) {
    return ok([]);
  }
  if (!Array.isArray(row.schoolModes)) {
    return fail('UNEXPECTED', ['schoolModes must be an array when present.']);
  }
  const configs = row.schoolModes
    .map(mapRpcSchoolModeConfig)
    .filter((item): item is SchoolModeConfig => item !== null);
  return ok(configs);
}

export function serializeSchoolModeSaveArgs(input: SaveSchoolModeInput): {
  p_school_id: string;
  p_expected_version: number;
  p_supported_modes: SessionStatus[] | null;
  p_periods: Record<string, unknown>[];
  p_deletions: Record<string, unknown>[];
} {
  if (input.supportedModes != null && input.supportedModes.length === 0) {
    throw new Error('REFUSING_EMPTY_SUPPORTED_MODES');
  }
  const modes =
    input.supportedModes == null ? null : VALID_MODES.filter((mode) => input.supportedModes!.includes(mode));

  return {
    p_school_id: input.schoolId,
    p_expected_version: input.expectedVersion,
    p_supported_modes: modes,
    p_periods: input.periods.map((period) => {
      const item: Record<string, unknown> = {
        id: period.id,
        mode: period.mode,
        startsOn: period.startsOn,
        endsOn: period.endsOn,
        note: period.note ?? '',
      };
      if (period.groupId) item.groupId = period.groupId;
      if (period.expectedVersion !== undefined) item.expectedVersion = period.expectedVersion;
      return item;
    }),
    p_deletions: (input.deletions ?? []).map((deletion) => ({
      id: deletion.id,
      expectedVersion: deletion.expectedVersion,
    })),
  };
}

export function applySchoolModeConfigToSchool(school: School, config: SchoolModeConfig): School {
  if (school.id !== config.schoolId) return school;
  return {
    ...school,
    // Preserve null as undefined on the School model (optional field = unknown).
    supportedModes: config.supportedModes == null ? undefined : [...config.supportedModes],
    modePeriods: config.periods.map((period) => ({ ...period })),
    version: config.version,
  };
}

export function mergeSchoolModesIntoSchools(
  schools: School[],
  configs: SchoolModeConfig[],
): School[] {
  const byId = new Map(configs.map((config) => [config.schoolId, config]));
  return schools.map((school) => {
    const config = byId.get(school.id);
    if (!config) {
      // Unknown / absent config: do not invent periods or empty mode arrays.
      return {
        ...school,
        modePeriods: school.modePeriods ? [...school.modePeriods] : undefined,
      };
    }
    return applySchoolModeConfigToSchool(school, config);
  });
}

/** Assignment modes are never rewritten from school mode configuration. */
export function assertAssignmentsUnchangedBySchoolMode(
  before: Array<{ id: string; deliveryMode?: SessionStatus; schoolId: string }>,
  after: Array<{ id: string; deliveryMode?: SessionStatus; schoolId: string }>,
): boolean {
  if (before.length !== after.length) return false;
  const afterById = new Map(after.map((row) => [row.id, row]));
  return before.every((row) => {
    const next = afterById.get(row.id);
    return next != null && next.schoolId === row.schoolId && next.deliveryMode === row.deliveryMode;
  });
}

export async function rpcLoadSchoolModeConfig(
  client: WorkforceRpcClient,
  schoolId: string,
): Promise<PersistenceResult<SchoolModeConfig>> {
  try {
    const { data, error } = await client.rpc(SCHOOL_MODE_RPC.load, { p_school_id: schoolId });
    if (error) {
      return fail('NETWORK', [error.message ?? 'School mode load RPC failed.']);
    }
    return parseSchoolModeLoadResponse(data);
  } catch (err) {
    return fail('NETWORK', [err instanceof Error ? err.message : 'School mode load failed.']);
  }
}

export async function rpcSaveSchoolModeConfig(
  client: WorkforceRpcClient,
  input: SaveSchoolModeInput,
): Promise<PersistenceResult<SchoolModeConfig>> {
  try {
    const args = serializeSchoolModeSaveArgs(input);
    const { data, error } = await client.rpc(SCHOOL_MODE_RPC.save, args);
    if (error) {
      return fail('NETWORK', [error.message ?? 'School mode save RPC failed.']);
    }
    const row = asRecord(data);
    if (!row) return fail('UNEXPECTED', ['School mode save returned an unexpected response.']);
    if (row.ok === false) return normalizeSchoolModeRpcError(row);
    if (row.ok !== true) return fail('UNEXPECTED', ['School mode save response missing ok=true.']);
    const config = mapRpcSchoolModeConfig(row.schoolMode);
    if (!config) return fail('UNEXPECTED', ['School mode save succeeded but payload was malformed.']);
    return ok(config);
  } catch (err) {
    if (err instanceof Error && err.message === 'REFUSING_EMPTY_SUPPORTED_MODES') {
      return fail('VALIDATION', [
        'supportedModes cannot be an empty array. Use null for unknown, or select Online and/or Offline.',
      ]);
    }
    return fail('NETWORK', [err instanceof Error ? err.message : 'School mode save failed.']);
  }
}
