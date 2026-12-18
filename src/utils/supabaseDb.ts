import { supabase } from '../lib/supabase';
import type {
  Assignment,
  AssignmentLifecycleStatus,
  AuditLogEntry,
  BoardState,
  School,
  SchoolGroup,
  SessionKind,
  SessionStatus,
  Tutor,
} from '../types';
import { normalizeDeliveryMode, normalizeLegacyAssignment, normalizeLegacySchool } from './workforceModel';

export class ConcurrencyConflictError extends Error {
  constructor(message = 'This record was updated by another Admin. Refresh and try again.') {
    super(message);
    this.name = 'ConcurrencyConflictError';
  }
}

export interface TutorRow {
  id: string;
  name: string;
  language: Tutor['language'];
  phone: string | null;
  notes: string;
  status: Tutor['status'];
  employment_type: string | null;
  availability_summary: string | null;
  version: number;
}

export interface SchoolRow {
  id: string;
  name: string;
  language: School['language'];
  session_status: School['sessionStatus'];
  supported_modes?: string[] | null;
  government: string;
  address: string;
  location_url: string;
  start_date: string;
  num_students: number;
  grades: string;
  needed_tutors: number;
  education_owner: string;
  pm_comments: string;
  status: School['status'];
  groups: SchoolGroup[] | null;
  contact_num: string | null;
  timetable: string | null;
  version: number;
}

export interface AssignmentRow {
  id: string;
  tutor_id: string;
  school_id: string;
  group_id: string | null;
  role: Assignment['role'];
  dates: string[];
  note: string;
  needs_review: boolean;
  raw_source_text: string | null;
  version: number;
  delivery_mode?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  timezone?: string | null;
  session_kind?: string | null;
  lifecycle_status?: string | null;
  effective_from?: string | null;
  effective_to?: string | null;
}

interface AuditLogRow {
  id: string;
  user_id: string | null;
  user_email: string | null;
  operation: AuditLogEntry['operation'];
  table_name: AuditLogEntry['tableName'];
  record_id: string;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: string;
}

function getClient() {
  if (!supabase) {
    throw new Error('Supabase client is not configured.');
  }
  return supabase;
}

export function rowToTutor(r: TutorRow): Tutor {
  return {
    id: r.id,
    name: r.name,
    language: r.language,
    phone: r.phone ?? undefined,
    notes: r.notes ?? '',
    status: r.status,
    employmentType: r.employment_type ?? undefined,
    availabilitySummary: r.availability_summary ?? undefined,
    version: r.version ?? 1,
  };
}

function tutorToInsertRow(t: Tutor): Omit<TutorRow, 'version'> {
  return {
    id: t.id,
    name: t.name,
    language: t.language,
    phone: t.phone ?? null,
    notes: t.notes ?? '',
    status: t.status,
    employment_type: t.employmentType ?? null,
    availability_summary: t.availabilitySummary ?? null,
  };
}

export function rowToSchool(r: SchoolRow): School {
  // Preserve SQL NULL as undefined (unknown). Never convert null → [].
  const supportedModes =
    r.supported_modes == null
      ? undefined
      : r.supported_modes
          .map((mode) => normalizeDeliveryMode(mode))
          .filter((mode): mode is SessionStatus => Boolean(mode));
  return normalizeLegacySchool({
    id: r.id,
    name: r.name,
    language: r.language,
    sessionStatus: r.session_status,
    supportedModes: supportedModes && supportedModes.length > 0 ? supportedModes : undefined,
    government: r.government ?? '',
    address: r.address ?? '',
    locationUrl: r.location_url ?? '',
    startDate: r.start_date ?? '',
    numStudents: r.num_students ?? 0,
    grades: r.grades ?? '',
    neededTutors: r.needed_tutors ?? 0,
    educationOwner: r.education_owner ?? '',
    pmComments: r.pm_comments ?? '',
    status: r.status,
    groups: r.groups ?? undefined,
    contactNum: r.contact_num ?? undefined,
    timetable: r.timetable ?? undefined,
    version: r.version ?? 1,
  });
}

function schoolToInsertRow(s: School): Omit<SchoolRow, 'version'> {
  return {
    id: s.id,
    name: s.name,
    language: s.language,
    session_status: s.sessionStatus,
    government: s.government ?? '',
    address: s.address ?? '',
    location_url: s.locationUrl ?? '',
    start_date: s.startDate ?? '',
    num_students: s.numStudents ?? 0,
    grades: s.grades ?? '',
    needed_tutors: s.neededTutors ?? 0,
    education_owner: s.educationOwner ?? '',
    pm_comments: s.pmComments ?? '',
    status: s.status,
    groups: s.groups ?? null,
    contact_num: s.contactNum ?? null,
    timetable: s.timetable ?? null,
  };
}

export function rowToAssignment(r: AssignmentRow): Assignment {
  const sessionKind = r.session_kind === 'Permanent' || r.session_kind === 'Temporary'
    ? (r.session_kind as SessionKind)
    : undefined;
  const lifecycleStatus =
    r.lifecycle_status === 'scheduled' || r.lifecycle_status === 'cancelled' || r.lifecycle_status === 'completed'
      ? (r.lifecycle_status as AssignmentLifecycleStatus)
      : undefined;
  return normalizeLegacyAssignment({
    id: r.id,
    tutorId: r.tutor_id,
    schoolId: r.school_id,
    groupId: r.group_id ?? undefined,
    role: r.role,
    dates: Array.isArray(r.dates) ? r.dates : [],
    note: r.note ?? '',
    needsReview: Boolean(r.needs_review),
    rawSourceText: r.raw_source_text ?? undefined,
    version: r.version ?? 1,
    deliveryMode: normalizeDeliveryMode(r.delivery_mode ?? undefined),
    startTime: r.start_time ?? undefined,
    endTime: r.end_time ?? undefined,
    timezone: r.timezone ?? undefined,
    sessionKind,
    lifecycleStatus,
    effectiveFrom: r.effective_from ?? undefined,
    effectiveTo: r.effective_to ?? undefined,
  });
}

function assignmentToInsertRow(a: Assignment): Omit<AssignmentRow, 'version'> {
  return {
    id: a.id,
    tutor_id: a.tutorId,
    school_id: a.schoolId,
    group_id: a.groupId ?? null,
    role: a.role,
    dates: a.dates ?? [],
    note: a.note ?? '',
    needs_review: Boolean(a.needsReview),
    raw_source_text: a.rawSourceText ?? null,
  };
}

export async function fetchBoardStateFromDb(): Promise<BoardState> {
  const client = getClient();
  const [tutorsRes, schoolsRes, assignmentsRes] = await Promise.all([
    client.from('tutors').select('*').order('id'),
    client.from('schools').select('*').order('id'),
    client.from('assignments').select('*').order('id'),
  ]);

  if (tutorsRes.error) throw new Error(tutorsRes.error.message);
  if (schoolsRes.error) throw new Error(schoolsRes.error.message);
  if (assignmentsRes.error) throw new Error(assignmentsRes.error.message);

  return {
    tutors: ((tutorsRes.data ?? []) as TutorRow[]).map(rowToTutor),
    schools: ((schoolsRes.data ?? []) as SchoolRow[]).map(rowToSchool),
    assignments: ((assignmentsRes.data ?? []) as AssignmentRow[]).map(rowToAssignment),
    lastUpdated: new Date().toISOString(),
  };
}

export async function insertTutorInDb(tutor: Tutor): Promise<Tutor> {
  const client = getClient();
  const { data, error } = await client
    .from('tutors')
    .insert(tutorToInsertRow(tutor))
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return rowToTutor(data as TutorRow);
}

export async function updateTutorOccInDb(tutor: Tutor, expectedVersion: number): Promise<Tutor> {
  const client = getClient();
  const { id, ...fields } = tutorToInsertRow(tutor);
  const { data, error } = await client
    .from('tutors')
    .update(fields)
    .eq('id', id)
    .eq('version', expectedVersion)
    .select('*')
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) {
    throw new ConcurrencyConflictError(
      `Tutor "${tutor.name}" (${tutor.id}) was modified or deleted by another Admin.`
    );
  }
  return rowToTutor(data as TutorRow);
}

export async function bulkUpdateTutorsOccInDb(
  expected: Array<{ id: string; version: number }>,
  patch: Partial<Tutor>
): Promise<void> {
  if (expected.length === 0) return;
  const client = getClient();
  const dbPatch: Record<string, unknown> = {};
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.language !== undefined) dbPatch.language = patch.language;
  if (patch.notes !== undefined) dbPatch.notes = patch.notes;

  const { error } = await client.rpc('bulk_update_tutors_occ', {
    p_expected: expected,
    p_patch: dbPatch,
  });
  if (error) {
    if (error.message.includes('CONCURRENCY_CONFLICT')) {
      throw new ConcurrencyConflictError(error.message.replace(/^CONCURRENCY_CONFLICT:\s*/i, ''));
    }
    throw new Error(error.message);
  }
}

export async function deleteTutorsInDb(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const client = getClient();
  const { error } = await client.from('tutors').delete().in('id', ids);
  if (error) throw new Error(error.message);
}

export async function insertSchoolInDb(school: School): Promise<School> {
  const client = getClient();
  const { data, error } = await client
    .from('schools')
    .insert(schoolToInsertRow(school))
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return rowToSchool(data as SchoolRow);
}

export async function updateSchoolOccInDb(school: School, expectedVersion: number): Promise<School> {
  const client = getClient();
  const { id, ...fields } = schoolToInsertRow(school);
  const { data, error } = await client
    .from('schools')
    .update(fields)
    .eq('id', id)
    .eq('version', expectedVersion)
    .select('*')
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) {
    throw new ConcurrencyConflictError(
      `School "${school.name}" (${school.id}) was modified or deleted by another Admin.`
    );
  }
  return rowToSchool(data as SchoolRow);
}

export async function bulkUpdateSchoolsOccInDb(
  expected: Array<{ id: string; version: number }>,
  patch: Partial<School>
): Promise<void> {
  if (expected.length === 0) return;
  const client = getClient();
  const dbPatch: Record<string, unknown> = {};
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.sessionStatus !== undefined) dbPatch.session_status = patch.sessionStatus;
  if (patch.language !== undefined) dbPatch.language = patch.language;

  const { error } = await client.rpc('bulk_update_schools_occ', {
    p_expected: expected,
    p_patch: dbPatch,
  });
  if (error) {
    if (error.message.includes('CONCURRENCY_CONFLICT')) {
      throw new ConcurrencyConflictError(error.message.replace(/^CONCURRENCY_CONFLICT:\s*/i, ''));
    }
    throw new Error(error.message);
  }
}

export async function deleteSchoolsInDb(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const client = getClient();
  const { error } = await client.from('schools').delete().in('id', ids);
  if (error) throw new Error(error.message);
}

export async function insertAssignmentInDb(assignment: Assignment): Promise<Assignment> {
  const client = getClient();
  const { data, error } = await client
    .from('assignments')
    .insert(assignmentToInsertRow(assignment))
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return rowToAssignment(data as AssignmentRow);
}

export async function updateAssignmentOccInDb(
  id: string,
  patch: Partial<Assignment>,
  expectedVersion: number
): Promise<Assignment> {
  const client = getClient();
  const dbPatch: Record<string, unknown> = {};
  if (patch.tutorId !== undefined) dbPatch.tutor_id = patch.tutorId;
  if (patch.schoolId !== undefined) dbPatch.school_id = patch.schoolId;
  if (patch.groupId !== undefined) dbPatch.group_id = patch.groupId ?? null;
  if (patch.role !== undefined) dbPatch.role = patch.role;
  if (patch.dates !== undefined) dbPatch.dates = patch.dates;
  if (patch.note !== undefined) dbPatch.note = patch.note;
  if (patch.needsReview !== undefined) dbPatch.needs_review = Boolean(patch.needsReview);
  if (patch.rawSourceText !== undefined) dbPatch.raw_source_text = patch.rawSourceText ?? null;

  const { data, error } = await client
    .from('assignments')
    .update(dbPatch)
    .eq('id', id)
    .eq('version', expectedVersion)
    .select('*')
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) {
    throw new ConcurrencyConflictError(
      `Assignment ${id} was modified or unassigned by another Admin.`
    );
  }
  return rowToAssignment(data as AssignmentRow);
}

export async function deleteAssignmentOccInDb(id: string, expectedVersion?: number): Promise<void> {
  const client = getClient();
  let query = client.from('assignments').delete().eq('id', id);
  if (expectedVersion !== undefined) {
    query = query.eq('version', expectedVersion);
  }
  const { data, error } = await query.select('id');
  if (error) throw new Error(error.message);
  if (expectedVersion !== undefined && (!data || data.length === 0)) {
    throw new ConcurrencyConflictError(
      `Assignment ${id} was already modified or removed by another Admin.`
    );
  }
}

export async function importBoardBatchInDb(
  nextState: BoardState,
  replaceExisting = false
): Promise<void> {
  if (
    !Array.isArray(nextState.tutors) ||
    !Array.isArray(nextState.schools) ||
    !Array.isArray(nextState.assignments)
  ) {
    throw new Error('Invalid import payload: tutors, schools, and assignments must be arrays.');
  }
  if (replaceExisting && (nextState.tutors.length === 0 || nextState.schools.length === 0)) {
    throw new Error(
      'Refusing to replace existing database records with an empty tutors or schools list.'
    );
  }
  const client = getClient();
  const { error } = await client.rpc('import_board_batch', {
    p_tutors: nextState.tutors.map(tutorToInsertRow),
    p_schools: nextState.schools.map(schoolToInsertRow),
    p_assignments: nextState.assignments.map(assignmentToInsertRow),
    p_replace_existing: replaceExisting,
  });
  if (error) throw new Error(error.message);
}

export async function fetchAuditLogsFromDb(limit = 250): Promise<AuditLogEntry[]> {
  const client = getClient();
  const { data, error } = await client
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);

  return ((data ?? []) as AuditLogRow[]).map((r) => ({
    id: r.id,
    userId: r.user_id,
    userEmail: r.user_email,
    operation: r.operation,
    tableName: r.table_name,
    recordId: r.record_id,
    previousValues: r.previous_values,
    newValues: r.new_values,
    createdAt: r.created_at,
  }));
}
