import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Assignment, ScheduleException, Tutor, TutorSchedule, VacationPeriod } from '../src/types/index.ts';
import {
  calculateTutorDay,
  calculateTutorRange,
  calculateTutorWeek,
  calculateWorkforceDay,
  calculateWorkforceWeek,
  tutorAssignmentReadiness,
} from '../src/utils/occupancyEngine.ts';

const SUN = '2026-09-06';
const MON = '2026-09-07';
const TUE = '2026-09-08';
const WED = '2026-09-09';
const SAT = '2026-09-05';
const WEEK_START = SAT;

function tutor(id: string, employmentType: string): Tutor {
  return { id, name: id, language: 'EN', notes: '', status: 'active', employmentType };
}

function ftSchedule(overrides: Partial<TutorSchedule> = {}): TutorSchedule {
  return {
    id: 'SCHD-FT',
    tutorId: 'T-FT',
    employmentType: 'Full Time',
    effectiveFrom: '2026-09-01',
    timezone: 'Africa/Cairo',
    workingDays: [
      { weekday: 'Sun', startTime: '09:00', endTime: '17:00' },
      { weekday: 'Mon', startTime: '09:00', endTime: '17:00' },
      { weekday: 'Tue', startTime: '09:00', endTime: '17:00' },
      { weekday: 'Wed', startTime: '09:00', endTime: '17:00' },
    ],
    ...overrides,
  };
}

function ptSchedule(): TutorSchedule {
  return {
    id: 'SCHD-PT',
    tutorId: 'T-PT',
    employmentType: 'Part Time',
    effectiveFrom: '2026-09-01',
    timezone: 'Africa/Cairo',
    workingDays: [{ weekday: 'Tue', startTime: '10:00', endTime: '14:00' }],
  };
}

function session(partial: Partial<Assignment> & Pick<Assignment, 'id'>): Assignment {
  return {
    tutorId: 'T-FT',
    schoolId: 'SCH-1',
    role: 'Main',
    dates: [SUN],
    note: '',
    startTime: '09:00',
    endTime: '10:00',
    timezone: 'Africa/Cairo',
    sessionKind: 'Permanent',
    lifecycleStatus: 'scheduled',
    deliveryMode: 'Offline',
    ...partial,
  };
}

describe('availability and occupancy engine', () => {
  test('1. Full-Time complete day has 480 working minutes', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(result.status, 'known');
    assert.equal(result.totalWorkingMinutes, 480);
    assert.equal(result.occupiedWorkingMinutes, 0);
    assert.equal(result.availableWorkingMinutes, 480);
    assert.equal(result.availabilityPercent, 100);
    assert.equal(result.occupancyPercent, 0);
  });

  test('2. Part-Time custom schedule uses configured minutes', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-PT', 'Part Time'),
      schedule: ptSchedule(),
      date: TUE,
      asOfDate: TUE,
      assignments: [],
    });
    assert.equal(result.status, 'known');
    assert.equal(result.totalWorkingMinutes, 240);
    assert.equal(result.availableWorkingMinutes, 240);
  });

  test('3. missing schedule returns UNKNOWN', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: null,
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(result.status, 'unknown');
    assert.equal(result.totalWorkingMinutes, null);
    assert.equal(result.occupancyPercent, null);
    assert.equal(result.availabilityPercent, null);
  });

  test('4. incomplete schedule returns UNKNOWN', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule({
        workingDays: [{ weekday: 'Sun' }],
      }),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(result.status, 'unknown');
    assert.equal(result.totalWorkingMinutes, null);
  });

  test('5. one scheduled session occupies its minutes', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [session({ id: 'A1', startTime: '09:00', endTime: '11:00' })],
    });
    assert.equal(result.occupiedWorkingMinutes, 120);
    assert.equal(result.availableWorkingMinutes, 360);
    assert.equal(result.occupancyPercent, 25);
    assert.equal(result.availabilityPercent, 75);
  });

  test('6. multiple non-overlapping sessions add occupied minutes', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [
        session({ id: 'A1', startTime: '09:00', endTime: '10:00' }),
        session({ id: 'A2', startTime: '11:00', endTime: '12:30' }),
      ],
    });
    assert.equal(result.occupiedWorkingMinutes, 150);
    assert.equal(result.conflictCount, 0);
  });

  test('7. overlapping sessions are unioned and not double-counted', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [
        session({ id: 'A1', startTime: '09:00', endTime: '11:00' }),
        session({ id: 'A2', startTime: '10:00', endTime: '12:00' }),
      ],
    });
    assert.equal(result.occupiedWorkingMinutes, 180);
  });

  test('8. conflict detection reports identifiers and overlap duration', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [
        session({ id: 'A1', startTime: '09:00', endTime: '11:00' }),
        session({ id: 'A2', startTime: '10:00', endTime: '12:00' }),
      ],
    });
    assert.equal(result.conflictCount, 1);
    assert.deepEqual(result.conflicts[0]?.assignmentIds, ['A1', 'A2']);
    assert.equal(result.conflicts[0]?.overlapMinutes, 60);
    assert.equal(result.occupiedWorkingMinutes, 180);
  });

  test('9. cancelled sessions are excluded', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [session({ id: 'A1', lifecycleStatus: 'cancelled', startTime: '09:00', endTime: '12:00' })],
    });
    assert.equal(result.occupiedWorkingMinutes, 0);
    assert.equal(result.availableWorkingMinutes, 480);
  });

  test('10. Permanent and Temporary scheduled sessions both occupy capacity', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [
        session({ id: 'A1', sessionKind: 'Permanent', startTime: '09:00', endTime: '10:00' }),
        session({ id: 'A2', sessionKind: 'Temporary', startTime: '10:00', endTime: '11:00' }),
      ],
    });
    assert.equal(result.occupiedWorkingMinutes, 120);
  });

  test('11. breaks are excluded from working capacity', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule({
        workingDays: [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00', breaks: [{ startTime: '13:00', endTime: '14:00' }] }],
      }),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(result.unavailableMinutes, 60);
    assert.equal(result.totalWorkingMinutes, 420);
    assert.equal(result.availableWorkingMinutes, 420);
  });

  test('12. full-day vacation yields zero working capacity', () => {
    const vacation: VacationPeriod = {
      id: 'V1',
      tutorId: 'T-FT',
      startsOn: SUN,
      endsOn: SUN,
      kind: 'full_day',
    };
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [session({ id: 'A1' })],
      vacations: [vacation],
    });
    assert.equal(result.status, 'zero');
    assert.equal(result.totalWorkingMinutes, 0);
    assert.equal(result.occupiedWorkingMinutes, 0);
    assert.equal(result.occupancyPercent, null);
    assert.equal(result.availabilityPercent, null);
  });

  test('13. partial-day vacation reduces working capacity', () => {
    const vacation: VacationPeriod = {
      id: 'V2',
      tutorId: 'T-FT',
      startsOn: SUN,
      endsOn: SUN,
      kind: 'partial_day',
      startTime: '09:00',
      endTime: '11:00',
    };
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
      vacations: [vacation],
    });
    assert.equal(result.status, 'known');
    assert.equal(result.unavailableMinutes, 120);
    assert.equal(result.totalWorkingMinutes, 360);
  });

  test('14. multi-day vacation covers each spanned working day', () => {
    const vacation: VacationPeriod = {
      id: 'V3',
      tutorId: 'T-FT',
      startsOn: SUN,
      endsOn: TUE,
      kind: 'full_day',
    };
    const range = calculateTutorRange({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      startDate: SUN,
      endDate: TUE,
      asOfDate: SUN,
      assignments: [],
      vacations: [vacation],
    });
    assert.equal(range.days.every((day) => day.status === 'zero'), true);
    assert.equal(range.totalWorkingMinutes, 0);
  });

  test('15. date-specific unavailable exception reduces capacity', () => {
    const exception: ScheduleException = {
      id: 'EX1',
      tutorId: 'T-FT',
      onDate: SUN,
      kind: 'unavailable',
      startTime: '15:00',
      endTime: '17:00',
    };
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
      exceptions: [exception],
    });
    assert.equal(result.unavailableMinutes, 120);
    assert.equal(result.totalWorkingMinutes, 360);
  });

  test('16. sessions outside the calculation period are excluded', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [session({ id: 'A-MON', dates: [MON], startTime: '09:00', endTime: '12:00' })],
    });
    assert.equal(result.occupiedWorkingMinutes, 0);
  });

  test('17. past completed sessions are excluded from future occupancy', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: MON,
      assignments: [
        session({
          id: 'A-PAST',
          dates: [SUN],
          lifecycleStatus: 'completed',
          startTime: '09:00',
          endTime: '12:00',
        }),
      ],
    });
    assert.equal(result.occupiedWorkingMinutes, 0);
    assert.equal(result.availableWorkingMinutes, 480);
    assert.equal(result.deliveredSessionMinutes, 180);
  });

  test('18. zero working capacity does not divide by zero', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: WED,
      asOfDate: WED,
      assignments: [],
    });
    // Wednesday is configured. A legacy Friday with no restDays stays UNKNOWN.
    const friday = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: '2026-09-11',
      asOfDate: '2026-09-11',
      assignments: [],
    });
    const confirmedRest = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule({ restDays: ['Fri'] }),
      date: '2026-09-11',
      asOfDate: '2026-09-11',
      assignments: [],
    });
    assert.equal(result.status, 'known');
    assert.equal(friday.status, 'unknown');
    assert.equal(friday.totalWorkingMinutes, null);
    assert.equal(confirmedRest.status, 'zero');
    assert.equal(confirmedRest.totalWorkingMinutes, 0);
    assert.equal(confirmedRest.occupancyPercent, null);
    assert.equal(confirmedRest.availabilityPercent, null);
  });

  test('19. workforce aggregation sums minutes rather than averaging percentages', () => {
    const workforce = calculateWorkforceDay({
      date: SUN,
      asOfDate: SUN,
      tutors: [tutor('T-FT', 'Full Time'), tutor('T-PT', 'Part Time')],
      schedules: [
        ftSchedule(),
        {
          ...ptSchedule(),
          workingDays: [{ weekday: 'Sun', startTime: '10:00', endTime: '14:00' }],
        },
      ],
      assignments: [
        session({ id: 'A1', tutorId: 'T-FT', startTime: '09:00', endTime: '13:00' }),
        session({ id: 'A2', tutorId: 'T-PT', startTime: '10:00', endTime: '11:00' }),
      ],
    });
    // FT 240/480 = 50%, PT 60/240 = 25%. Minute sum occupancy = 300/720 = 41.666...
    assert.equal(workforce.totalWorkingMinutes, 720);
    assert.equal(workforce.occupiedWorkingMinutes, 300);
    assert.equal(workforce.occupancyPercent, (300 / 720) * 100);
    assert.notEqual(workforce.occupancyPercent, (50 + 25) / 2);
  });

  test('20. mixed workforce keeps Full-Time and Part-Time breakdowns and skips UNKNOWN tutors', () => {
    const workforce = calculateWorkforceDay({
      date: SUN,
      asOfDate: SUN,
      tutors: [tutor('T-FT', 'Full Time'), tutor('T-PT', 'Part Time'), tutor('T-UNK', 'Full Time')],
      schedules: [ftSchedule(), { ...ptSchedule(), workingDays: [{ weekday: 'Sun', startTime: '10:00', endTime: '12:00' }] }],
      assignments: [],
    });
    assert.equal(workforce.byEmploymentType['Full Time']?.totalWorkingMinutes, 480);
    assert.equal(workforce.byEmploymentType['Part Time']?.totalWorkingMinutes, 120);
    assert.equal(workforce.unknownTutorCount, 1);
    assert.equal(workforce.totalWorkingMinutes, 600);
  });

  test('21. midnight and inverted intervals are not wrapped by the current clock model', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule({
        workingDays: [{ weekday: 'Sun', startTime: '22:00', endTime: '02:00' }],
      }),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(result.status, 'unknown');
    assert.equal(result.totalWorkingMinutes, null);
  });

  test('22. timezone mismatch returns UNKNOWN instead of converting zones', () => {
    const result = calculateTutorDay({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule({ timezone: 'Africa/Cairo' }),
      date: SUN,
      asOfDate: SUN,
      assignments: [session({ id: 'A1', timezone: 'UTC', startTime: '09:00', endTime: '10:00' })],
    });
    assert.equal(result.status, 'unknown');
    assert.equal(result.occupancyPercent, null);
  });

  test('week calculation covers Saturday through Friday', () => {
    const week = calculateTutorWeek({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule({ restDays: ['Sat', 'Thu', 'Fri'] }),
      weekStart: WEEK_START,
      asOfDate: WEEK_START,
      assignments: [session({ id: 'A1', dates: [SUN], startTime: '09:00', endTime: '11:00' })],
    });
    assert.equal(week.days.length, 7);
    assert.equal(week.days[0]?.date, SAT);
    assert.equal(week.totalWorkingMinutes, 1920);
    assert.equal(week.occupiedWorkingMinutes, 120);

    const legacyWeek = calculateTutorWeek({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      weekStart: WEEK_START,
      asOfDate: WEEK_START,
      assignments: [],
    });
    assert.equal(legacyWeek.status, 'unknown');
    assert.equal(legacyWeek.totalWorkingMinutes, null);
  });

  test('assignment readiness exposes remaining capacity and conflicts without ranking', () => {
    const readiness = tutorAssignmentReadiness({
      tutor: tutor('T-FT', 'Full Time'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      startTime: '09:00',
      endTime: '10:00',
      deliveryMode: 'Offline',
      assignments: [session({ id: 'A1', startTime: '09:30', endTime: '10:30' })],
      schoolModes: ['Online', 'Offline'],
    });
    assert.equal(readiness.employmentType, 'Full Time');
    assert.equal(readiness.modeSuitable, true);
    assert.equal(readiness.conflicts.length, 1);
    assert.equal(readiness.remainingWorkingMinutes, 420);
    assert.equal('score' in readiness, false);
  });
});
