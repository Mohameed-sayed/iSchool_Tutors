import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Assignment, School } from '../src/types/index.ts';
import {
  FULL_TIME_DAILY_CAPACITY_MINUTES,
  assignmentConsumesCapacity,
  assignmentDeliveryMode,
  assignmentScheduleState,
  normalizeLegacyAssignment,
  normalizeLegacySchool,
  resolveDailyCapacity,
  schoolSupportedModes,
  schoolSupportsMode,
} from '../src/utils/workforceModel.ts';
import type {
  ScheduleException,
  TutorSchedule,
  VacationPeriod,
} from '../src/types/index.ts';

function fullTimeSchedule(workingDays: TutorSchedule['workingDays']): TutorSchedule {
  return {
    id: 'SCHD-FT-1',
    tutorId: 'T-FT-1',
    employmentType: 'Full Time',
    effectiveFrom: '2026-09-01',
    workingDays,
  };
}

function legacySchool(): School {
  return {
    id: 'SCH-1',
    name: 'Synthetic School',
    language: 'English',
    sessionStatus: 'Offline',
    government: '',
    address: '',
    locationUrl: '',
    startDate: '',
    numStudents: 0,
    grades: '',
    neededTutors: 1,
    educationOwner: '',
    pmComments: '',
    status: 'Not covered',
  };
}

function legacyAssignment(): Assignment {
  return {
    id: 'ASN-1',
    tutorId: 'T-FT-1',
    schoolId: 'SCH-1',
    role: 'Main',
    dates: [],
    note: '',
  };
}

describe('workforce data model', () => {
  test('Full-Time working day defaults to 480 minutes', () => {
    const schedule = fullTimeSchedule([
      { weekday: 'Sun', startTime: '10:00', endTime: '18:00' },
    ]);
    const capacity = resolveDailyCapacity({
      schedule,
      date: '2026-09-06',
      weekday: 'Sun',
    });
    assert.equal(FULL_TIME_DAILY_CAPACITY_MINUTES, 480);
    assert.equal(capacity.status, 'known');
    assert.equal(capacity.totalWorkingMinutes, 480);
  });

  test('Full-Time working days are configurable and omitted days stay UNKNOWN until rest days are confirmed', () => {
    const schedule = fullTimeSchedule([
      { weekday: 'Sat', startTime: '09:00', endTime: '17:00' },
      { weekday: 'Mon', startTime: '11:00', endTime: '19:00' },
    ]);
    const saturday = resolveDailyCapacity({ schedule, date: '2026-09-05', weekday: 'Sat' });
    const sunday = resolveDailyCapacity({ schedule, date: '2026-09-06', weekday: 'Sun' });
    const confirmedRest = resolveDailyCapacity({
      schedule: { ...schedule, restDays: ['Sun'] },
      date: '2026-09-06',
      weekday: 'Sun',
    });
    assert.equal(saturday.status, 'known');
    assert.equal(saturday.totalWorkingMinutes, 480);
    assert.equal(sunday.status, 'unknown');
    assert.equal(sunday.totalWorkingMinutes, null);
    assert.equal(confirmedRest.status, 'zero');
    assert.equal(confirmedRest.totalWorkingMinutes, 0);
  });

  test('Part-Time capacity uses the tutor custom hours', () => {
    const schedule: TutorSchedule = {
      id: 'SCHD-PT-1',
      tutorId: 'T-PT-1',
      employmentType: 'Part Time',
      effectiveFrom: '2026-09-01',
      workingDays: [{ weekday: 'Tue', startTime: '10:00', endTime: '14:00' }],
    };
    const capacity = resolveDailyCapacity({ schedule, date: '2026-09-08', weekday: 'Tue' });
    assert.equal(capacity.status, 'known');
    assert.equal(capacity.totalWorkingMinutes, 240);
  });

  test('missing schedule returns UNKNOWN and does not invent a percentage basis', () => {
    const capacity = resolveDailyCapacity({
      schedule: null,
      date: '2026-09-06',
      weekday: 'Sun',
    });
    assert.equal(capacity.status, 'unknown');
    assert.equal(capacity.totalWorkingMinutes, null);
  });

  test('one school can support both Online and Offline', () => {
    const school = normalizeLegacySchool({
      ...legacySchool(),
      supportedModes: ['Online', 'Offline'],
    });
    assert.deepEqual(schoolSupportedModes(school), ['Online', 'Offline']);
    assert.equal(schoolSupportsMode(school, 'Online'), true);
    assert.equal(schoolSupportsMode(school, 'Offline'), true);
    assert.equal(school.id, 'SCH-1');
  });

  test('assignments keep their own delivery mode', () => {
    const online = normalizeLegacyAssignment({
      ...legacyAssignment(),
      id: 'ASN-ON',
      deliveryMode: 'Online',
    });
    const offline = normalizeLegacyAssignment({
      ...legacyAssignment(),
      id: 'ASN-OFF',
      deliveryMode: 'Offline',
    });
    assert.equal(assignmentDeliveryMode(online), 'Online');
    assert.equal(assignmentDeliveryMode(offline), 'Offline');
  });

  test('Permanent and Temporary session types are representable', () => {
    const permanent = normalizeLegacyAssignment({
      ...legacyAssignment(),
      sessionKind: 'Permanent',
      startTime: '09:00',
      endTime: '10:00',
      lifecycleStatus: 'scheduled',
    });
    const temporary = normalizeLegacyAssignment({
      ...legacyAssignment(),
      id: 'ASN-2',
      sessionKind: 'Temporary',
      startTime: '11:00',
      endTime: '12:00',
      lifecycleStatus: 'scheduled',
    });
    assert.equal(permanent.sessionKind, 'Permanent');
    assert.equal(temporary.sessionKind, 'Temporary');
    assert.equal(assignmentConsumesCapacity(permanent, '2026-09-06'), true);
    assert.equal(assignmentConsumesCapacity(temporary, '2026-09-06'), true);
  });

  test('cancelled sessions are distinguishable and do not consume future capacity', () => {
    const cancelled = normalizeLegacyAssignment({
      ...legacyAssignment(),
      sessionKind: 'Permanent',
      startTime: '09:00',
      endTime: '10:00',
      lifecycleStatus: 'cancelled',
    });
    assert.equal(cancelled.lifecycleStatus, 'cancelled');
    assert.equal(assignmentConsumesCapacity(cancelled, '2026-09-06'), false);
  });

  test('vacation and breaks are representable and reduce working capacity', () => {
    const schedule = fullTimeSchedule([
      {
        weekday: 'Wed',
        startTime: '09:00',
        endTime: '18:00',
        breaks: [{ startTime: '13:00', endTime: '14:00' }],
        capacityMinutes: 480,
      },
    ]);
    const vacation: VacationPeriod = {
      id: 'VAC-1',
      tutorId: 'T-FT-1',
      startsOn: '2026-09-09',
      endsOn: '2026-09-09',
      kind: 'full_day',
    };
    const partial: VacationPeriod = {
      id: 'VAC-2',
      tutorId: 'T-FT-1',
      startsOn: '2026-09-16',
      endsOn: '2026-09-16',
      kind: 'partial_day',
      startTime: '09:00',
      endTime: '11:00',
    };
    const exception: ScheduleException = {
      id: 'EX-1',
      tutorId: 'T-FT-1',
      onDate: '2026-09-23',
      kind: 'unavailable',
      startTime: '09:00',
      endTime: '10:00',
    };
    assert.equal(schedule.workingDays[0]?.breaks?.[0]?.startTime, '13:00');
    assert.equal(vacation.kind, 'full_day');
    assert.equal(partial.kind, 'partial_day');
    assert.equal(exception.kind, 'unavailable');

    const vacationDay = resolveDailyCapacity({
      schedule,
      date: '2026-09-09',
      weekday: 'Wed',
      vacations: [vacation],
    });
    assert.equal(vacationDay.status, 'zero');
    assert.equal(vacationDay.totalWorkingMinutes, 0);

    const partialDay = resolveDailyCapacity({
      schedule,
      date: '2026-09-16',
      weekday: 'Wed',
      vacations: [partial],
    });
    assert.equal(partialDay.status, 'known');
    assert.equal(partialDay.totalWorkingMinutes, 300);
  });

  test('legacy assignments remain unscheduled when time is missing', () => {
    const assignment = normalizeLegacyAssignment(legacyAssignment());
    assert.equal(assignment.startTime, undefined);
    assert.equal(assignment.endTime, undefined);
    assert.equal(assignmentScheduleState(assignment), 'unscheduled');
    assert.equal(assignmentConsumesCapacity(assignment, '2026-09-06'), false);
  });

  test('legacy school without supportedModes stays readable as its existing session mode', () => {
    const school = normalizeLegacySchool(legacySchool());
    assert.equal(school.sessionStatus, 'Offline');
    assert.deepEqual(schoolSupportedModes(school), ['Offline']);
  });
});
