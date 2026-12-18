import type {
  Assignment,
  BoardState,
  School,
  SchoolModePeriod,
  Tutor,
  TutorSchedule,
} from '../types/index.ts';

const WEEK = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'] as const;

function school(
  id: string,
  name: string,
  supportedModes: School['supportedModes'],
  sessionStatus: School['sessionStatus'],
  periods: SchoolModePeriod[] = [],
  version = 1,
): School {
  return {
    id,
    name,
    language: 'English',
    sessionStatus,
    supportedModes,
    modePeriods: periods.length > 0 ? periods : undefined,
    government: 'Preview City',
    address: 'Demonstration only',
    locationUrl: '',
    startDate: '2026-01-01',
    numStudents: 40,
    grades: 'G1-G3',
    neededTutors: 1,
    educationOwner: 'Preview Owner',
    pmComments: 'Fictional preview school — not Production data.',
    status: 'Not covered',
    version,
  };
}

function tutor(id: string, name: string, employmentType: string): Tutor {
  return {
    id,
    name,
    language: 'EN',
    notes: 'Fictional preview tutor — not Production data.',
    status: 'active',
    employmentType,
  };
}

/** Deterministic Preview Fixtures dataset (Batch 5.9.4.2). */
export function buildPreviewFixtureBoard(): BoardState {
  const onlinePeriods: SchoolModePeriod[] = [
    {
      id: 'PREVIEW-SMP-ONLINE-CURRENT',
      schoolId: 'PREVIEW-SCHOOL-ONLINE',
      mode: 'Online',
      startsOn: '2026-01-01',
      endsOn: '2026-06-30',
      version: 1,
      note: 'Current Online period',
    },
    {
      id: 'PREVIEW-SMP-ONLINE-FUTURE',
      schoolId: 'PREVIEW-SCHOOL-ONLINE',
      mode: 'Online',
      startsOn: '2026-09-01',
      endsOn: '2026-12-15',
      version: 1,
      note: 'Future Online period',
    },
  ];

  const offlinePeriods: SchoolModePeriod[] = [
    {
      id: 'PREVIEW-SMP-OFFLINE-HIST',
      schoolId: 'PREVIEW-SCHOOL-OFFLINE',
      mode: 'Offline',
      startsOn: '2025-01-01',
      endsOn: '2025-12-31',
      version: 1,
      note: 'Historical Offline period',
    },
  ];

  const bothPeriods: SchoolModePeriod[] = [
    {
      id: 'PREVIEW-SMP-BOTH-ON',
      schoolId: 'PREVIEW-SCHOOL-BOTH',
      mode: 'Online',
      startsOn: '2026-02-01',
      endsOn: '2026-05-31',
      version: 1,
    },
    {
      id: 'PREVIEW-SMP-BOTH-OFF',
      schoolId: 'PREVIEW-SCHOOL-BOTH',
      mode: 'Offline',
      startsOn: '2026-02-15',
      endsOn: '2026-04-30',
      version: 1,
      note: 'Cross-mode overlap allowed when Both is supported',
    },
  ];

  const tutors: Tutor[] = [
    tutor('PREVIEW-TUTOR-FT', 'Preview Fixture Full-Time', 'Full Time'),
    tutor('PREVIEW-TUTOR-PT', 'Preview Fixture Part-Time', 'Part Time'),
  ];

  const schools: School[] = [
    school('PREVIEW-SCHOOL-ONLINE', 'Preview Online-Only School', ['Online'], 'Online', onlinePeriods, 3),
    school('PREVIEW-SCHOOL-OFFLINE', 'Preview Offline-Only School', ['Offline'], 'Offline', offlinePeriods, 2),
    school('PREVIEW-SCHOOL-BOTH', 'Preview Dual-Mode School', ['Online', 'Offline'], 'Offline', bothPeriods, 4),
    school('PREVIEW-SCHOOL-UNCONFIGURED', 'Preview Unconfigured School', undefined, 'Online', [], 1),
  ];

  const assignments: Assignment[] = [
    {
      id: 'PREVIEW-ASN-1',
      tutorId: 'PREVIEW-TUTOR-FT',
      schoolId: 'PREVIEW-SCHOOL-BOTH',
      role: 'Main',
      dates: ['2026-03-10'],
      note: 'Fixture assignment',
      needsReview: false,
      deliveryMode: 'Online',
    },
  ];

  const schedules: TutorSchedule[] = [
    {
      id: 'PREVIEW-SCHD-FT',
      tutorId: 'PREVIEW-TUTOR-FT',
      employmentType: 'Full Time',
      effectiveFrom: '2026-01-01',
      restDays: ['Fri'],
      workingDays: WEEK.map((weekday) => ({
        weekday,
        startTime: '09:00',
        endTime: '17:00',
        breaks: [],
      })),
      version: 1,
    },
    {
      id: 'PREVIEW-SCHD-PT',
      tutorId: 'PREVIEW-TUTOR-PT',
      employmentType: 'Part Time',
      effectiveFrom: '2026-01-01',
      workingDays: [{ weekday: 'Tue', startTime: '10:00', endTime: '14:00', breaks: [] }],
      version: 1,
    },
  ];

  return {
    lastUpdated: '2026-03-15T00:00:00.000Z',
    tutors,
    schools,
    assignments,
    schedules,
    vacations: [
      {
        id: 'PREVIEW-VAC-1',
        tutorId: 'PREVIEW-TUTOR-FT',
        startsOn: '2026-07-01',
        endsOn: '2026-07-07',
        kind: 'full_day',
        reason: 'Preview vacation',
        version: 1,
      },
    ],
    scheduleExceptions: [
      {
        id: 'PREVIEW-EXC-1',
        tutorId: 'PREVIEW-TUTOR-FT',
        onDate: '2026-03-18',
        kind: 'unavailable',
        reason: 'Preview exception',
        version: 1,
      },
    ],
  };
}

export const PREVIEW_BANNER_TITLE = 'PREVIEW MODE — DEMONSTRATION DATA ONLY';
export const PREVIEW_BANNER_BODY =
  'This environment uses fictional local data. Changes are temporary and reset on refresh. No Production database is connected.';
export const PREVIEW_SAVE_NOTICE = 'Preview change only — not saved to Production.';
export const PREVIEW_SAVE_APPLIED = 'Preview changes applied temporarily.';
