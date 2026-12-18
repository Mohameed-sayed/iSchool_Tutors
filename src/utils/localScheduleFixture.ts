import type {
  Assignment,
  BoardState,
  School,
  Tutor,
  TutorSchedule,
  Weekday,
} from '../types/index.ts';

export const LOCAL_SESSION_PREFIX = 'LOCAL-';

const WEEK: Weekday[] = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const HOURS = { startTime: '09:00', endTime: '17:00' };

export function isLocalSessionId(id: string | undefined | null): boolean {
  return Boolean(id && id.startsWith(LOCAL_SESSION_PREFIX));
}

function tutor(id: string, name: string, employmentType: string): Tutor {
  return {
    id,
    name,
    language: 'EN',
    notes: 'Session-only local schedule fixture. Not a Production tutor.',
    status: 'active',
    employmentType,
  };
}

function school(id: string, name: string, supportedModes: School['supportedModes'], sessionStatus: School['sessionStatus']): School {
  return {
    id,
    name,
    language: 'English',
    sessionStatus,
    supportedModes,
    government: 'Cairo',
    address: '',
    locationUrl: '',
    startDate: '',
    numStudents: 0,
    grades: '',
    neededTutors: 1,
    educationOwner: '',
    pmComments: 'Session-only local fixture school.',
    status: 'Not covered',
  };
}

function workingDays(days: Weekday[], hours: { startTime?: string; endTime?: string } = HOURS) {
  return days.map((weekday) => ({ weekday, ...hours, breaks: [] as Array<{ startTime: string; endTime: string }> }));
}

function schedule(partial: TutorSchedule): TutorSchedule {
  return partial;
}

export function buildLocalScheduleFixture(): BoardState {
  const tutors: Tutor[] = [
    tutor('LOCAL-FT-LEGACY', 'Local Fixture Legacy Full-Time', 'Full Time'),
    tutor('LOCAL-FT-EMPTY-REST', 'Local Fixture Empty Rest List', 'Full Time'),
    tutor('LOCAL-FT-REST', 'Local Fixture Confirmed Rest Day', 'Full Time'),
    tutor('LOCAL-FT-MISSING-HOURS', 'Local Fixture Missing Hours', 'Full Time'),
    tutor('LOCAL-FT-PARTIAL', 'Local Fixture Partial Schedule', 'Full Time'),
    tutor('LOCAL-NONE', 'Local Fixture No Working Days', 'Full Time'),
    tutor('LOCAL-PT-HOURS', 'Local Fixture Part-Time Hours', 'Part Time'),
    tutor('LOCAL-PT-NO-CAP', 'Local Fixture Part-Time Missing Capacity', 'Part Time'),
    tutor('LOCAL-FT-CONFLICT', 'Local Fixture Conflict Full-Time', 'Full Time'),
  ];

  const schools: School[] = [
    school('LOCAL-SCH-BOTH', 'Local Fixture Dual-Mode School', ['Online', 'Offline'], 'Offline'),
    school('LOCAL-SCH-ONLINE', 'Local Fixture Online-Only School', ['Online'], 'Online'),
  ];

  const schedules: TutorSchedule[] = [
    schedule({
      id: 'SCHD-LOCAL-FT-LEGACY',
      tutorId: 'LOCAL-FT-LEGACY',
      employmentType: 'Full Time',
      effectiveFrom: '2026-12-01',
      workingDays: workingDays(['Sun', 'Mon', 'Tue', 'Wed', 'Thu']),
    }),
    schedule({
      id: 'SCHD-LOCAL-FT-EMPTY-REST',
      tutorId: 'LOCAL-FT-EMPTY-REST',
      employmentType: 'Full Time',
      effectiveFrom: '2026-12-01',
      restDays: [],
      workingDays: workingDays(['Sun', 'Mon', 'Tue', 'Wed', 'Thu']),
    }),
    schedule({
      id: 'SCHD-LOCAL-FT-REST',
      tutorId: 'LOCAL-FT-REST',
      employmentType: 'Full Time',
      effectiveFrom: '2026-12-01',
      restDays: ['Fri'],
      workingDays: workingDays(WEEK),
    }),
    schedule({
      id: 'SCHD-LOCAL-FT-MISSING-HOURS',
      tutorId: 'LOCAL-FT-MISSING-HOURS',
      employmentType: 'Full Time',
      effectiveFrom: '2026-12-01',
      restDays: ['Fri'],
      workingDays: [{ weekday: 'Sun', breaks: [] }],
    }),
    schedule({
      id: 'SCHD-LOCAL-FT-PARTIAL',
      tutorId: 'LOCAL-FT-PARTIAL',
      employmentType: 'Full Time',
      effectiveFrom: '2026-12-01',
      restDays: ['Fri'],
      workingDays: [
        { weekday: 'Sun', startTime: '09:00', endTime: '17:00', breaks: [] },
        { weekday: 'Mon', breaks: [] },
      ],
    }),
    schedule({
      id: 'SCHD-LOCAL-NONE',
      tutorId: 'LOCAL-NONE',
      employmentType: 'Full Time',
      effectiveFrom: '2026-12-01',
      restDays: [],
      workingDays: [],
    }),
    schedule({
      id: 'SCHD-LOCAL-PT-HOURS',
      tutorId: 'LOCAL-PT-HOURS',
      employmentType: 'Part Time',
      effectiveFrom: '2026-12-01',
      restDays: ['Fri'],
      workingDays: [{ weekday: 'Tue', startTime: '10:00', endTime: '14:00', breaks: [] }],
    }),
    schedule({
      id: 'SCHD-LOCAL-PT-NO-CAP',
      tutorId: 'LOCAL-PT-NO-CAP',
      employmentType: 'Part Time',
      effectiveFrom: '2026-12-01',
      restDays: ['Fri'],
      workingDays: [{ weekday: 'Sun', breaks: [] }],
    }),
    schedule({
      id: 'SCHD-LOCAL-FT-CONFLICT',
      tutorId: 'LOCAL-FT-CONFLICT',
      employmentType: 'Full Time',
      effectiveFrom: '2026-12-01',
      restDays: ['Fri'],
      workingDays: workingDays(WEEK),
    }),
  ];

  const assignments: Assignment[] = [
    {
      id: 'LOCAL-ASN-CONFLICT-A',
      tutorId: 'LOCAL-FT-CONFLICT',
      schoolId: 'LOCAL-SCH-BOTH',
      role: 'Main',
      dates: ['2026-12-17'],
      note: 'Session-only overlapping fixture session',
      startTime: '10:00',
      endTime: '12:00',
      sessionKind: 'Permanent',
      lifecycleStatus: 'scheduled',
      deliveryMode: 'Offline',
    },
    {
      id: 'LOCAL-ASN-CONFLICT-B',
      tutorId: 'LOCAL-FT-CONFLICT',
      schoolId: 'LOCAL-SCH-BOTH',
      role: 'Support',
      dates: ['2026-12-17'],
      note: 'Session-only overlapping fixture session',
      startTime: '11:00',
      endTime: '13:00',
      sessionKind: 'Temporary',
      lifecycleStatus: 'scheduled',
      deliveryMode: 'Offline',
    },
    {
      id: 'LOCAL-ASN-CANCELLED',
      tutorId: 'LOCAL-FT-REST',
      schoolId: 'LOCAL-SCH-BOTH',
      role: 'Main',
      dates: ['2026-12-13'],
      note: 'Session-only cancelled fixture session',
      startTime: '09:00',
      endTime: '11:00',
      sessionKind: 'Permanent',
      lifecycleStatus: 'cancelled',
      deliveryMode: 'Online',
    },
    {
      id: 'LOCAL-ASN-COMPLETED',
      tutorId: 'LOCAL-FT-REST',
      schoolId: 'LOCAL-SCH-BOTH',
      role: 'Main',
      dates: ['2026-12-14'],
      note: 'Session-only completed fixture session',
      startTime: '09:00',
      endTime: '12:00',
      sessionKind: 'Permanent',
      lifecycleStatus: 'completed',
      deliveryMode: 'Offline',
    },
  ];

  return {
    tutors,
    schools,
    assignments,
    lastUpdated: new Date().toISOString(),
    schedules,
    scheduleExceptions: [],
    vacations: [],
    scheduleAudit: [],
  };
}

export function stripLocalScheduleFixture(board: BoardState): BoardState {
  const keepTutor = (id: string) => !isLocalSessionId(id);
  const keepSchool = (id: string) => !isLocalSessionId(id);
  return {
    ...board,
    tutors: board.tutors.filter((item) => keepTutor(item.id)),
    schools: board.schools.filter((item) => keepSchool(item.id)),
    assignments: board.assignments.filter(
      (item) => !isLocalSessionId(item.id) && keepTutor(item.tutorId) && keepSchool(item.schoolId),
    ),
    schedules: (board.schedules ?? []).filter((item) => keepTutor(item.tutorId)),
    scheduleExceptions: (board.scheduleExceptions ?? []).filter((item) => keepTutor(item.tutorId)),
    vacations: (board.vacations ?? []).filter((item) => keepTutor(item.tutorId)),
    scheduleAudit: (board.scheduleAudit ?? []).filter((item) => keepTutor(item.tutorId)),
  };
}

export function applyLocalScheduleFixture(board: BoardState): BoardState {
  const production = stripLocalScheduleFixture(board);
  const fixture = buildLocalScheduleFixture();
  return {
    ...production,
    tutors: [...production.tutors, ...fixture.tutors],
    schools: [...production.schools, ...fixture.schools],
    assignments: [...production.assignments, ...fixture.assignments],
    schedules: [...(production.schedules ?? []), ...(fixture.schedules ?? [])],
    scheduleExceptions: [...(production.scheduleExceptions ?? []), ...(fixture.scheduleExceptions ?? [])],
    vacations: [...(production.vacations ?? []), ...(fixture.vacations ?? [])],
    scheduleAudit: production.scheduleAudit ?? [],
    lastUpdated: new Date().toISOString(),
  };
}

export function boardHasLocalScheduleFixture(board: BoardState): boolean {
  return board.tutors.some((item) => isLocalSessionId(item.id)) || board.schools.some((item) => isLocalSessionId(item.id));
}

export function preserveLocalSessionRecords(fromDb: BoardState, current: BoardState): BoardState {
  const localTutors = current.tutors.filter((item) => isLocalSessionId(item.id) && !fromDb.tutors.some((row) => row.id === item.id));
  const localSchools = current.schools.filter((item) => isLocalSessionId(item.id) && !fromDb.schools.some((row) => row.id === item.id));
  const localAssignments = current.assignments.filter(
    (item) =>
      (isLocalSessionId(item.id) || isLocalSessionId(item.tutorId) || isLocalSessionId(item.schoolId)) &&
      !fromDb.assignments.some((row) => row.id === item.id),
  );
  return {
    ...fromDb,
    tutors: [...fromDb.tutors, ...localTutors],
    schools: [...fromDb.schools, ...localSchools],
    assignments: [...fromDb.assignments, ...localAssignments],
    schedules: current.schedules,
    scheduleExceptions: current.scheduleExceptions,
    vacations: current.vacations,
    scheduleAudit: current.scheduleAudit,
  };
}

function isLocalWorkforceRow(tutorId: string, id: string): boolean {
  return isLocalSessionId(tutorId) || isLocalSessionId(id) || id.startsWith('SCHD-LOCAL-');
}

/** After remote workforce hydration, keep LOCAL- fixture schedules/vacations/exceptions. */
export function retainLocalSessionWorkforce(merged: BoardState, previous: BoardState): BoardState {
  const localSchedules = (previous.schedules ?? []).filter((row) => isLocalWorkforceRow(row.tutorId, row.id));
  const localVacations = (previous.vacations ?? []).filter((row) => isLocalWorkforceRow(row.tutorId, row.id));
  const localExceptions = (previous.scheduleExceptions ?? []).filter((row) => isLocalWorkforceRow(row.tutorId, row.id));
  if (localSchedules.length === 0 && localVacations.length === 0 && localExceptions.length === 0) {
    return merged;
  }
  return {
    ...merged,
    schedules: [
      ...(merged.schedules ?? []).filter((row) => !isLocalWorkforceRow(row.tutorId, row.id)),
      ...localSchedules,
    ],
    vacations: [
      ...(merged.vacations ?? []).filter((row) => !isLocalWorkforceRow(row.tutorId, row.id)),
      ...localVacations,
    ],
    scheduleExceptions: [
      ...(merged.scheduleExceptions ?? []).filter((row) => !isLocalWorkforceRow(row.tutorId, row.id)),
      ...localExceptions,
    ],
  };
}
