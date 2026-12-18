import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Assignment, BoardState, Tutor, TutorSchedule } from '../src/types/index.ts';
import {
  addDays,
  buildWorkforceSnapshot,
  filterTutorRows,
  formatCapacityValue,
  saturdayOfWeek,
  sortTutorRows,
  weekDates,
} from '../src/utils/workforceView.ts';

function tutor(id: string, employmentType: string): Tutor {
  return { id, name: id, language: 'EN', notes: '', status: 'active', employmentType };
}

function schedule(tutorId: string, employmentType: TutorSchedule['employmentType'], weekday: TutorSchedule['workingDays'][number]['weekday'], startTime: string, endTime: string): TutorSchedule {
  return {
    id: `SCHD-${tutorId}`,
    tutorId,
    employmentType,
    effectiveFrom: '2026-09-01',
    workingDays: [{ weekday, startTime, endTime }],
  };
}

function assignment(partial: Partial<Assignment> & Pick<Assignment, 'id' | 'tutorId'>): Assignment {
  return {
    schoolId: 'SCH-1',
    role: 'Main',
    dates: ['2026-09-06'],
    note: '',
    startTime: '09:00',
    endTime: '11:00',
    sessionKind: 'Permanent',
    lifecycleStatus: 'scheduled',
    deliveryMode: 'Offline',
    ...partial,
  };
}

function board(partial: Partial<BoardState>): BoardState {
  return {
    tutors: [],
    schools: [{
      id: 'SCH-1',
      name: 'Synthetic School',
      language: 'English',
      sessionStatus: 'Offline',
      supportedModes: ['Online', 'Offline'],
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
    }],
    assignments: [],
    lastUpdated: '2026-09-06T00:00:00.000Z',
    schedules: [],
    scheduleExceptions: [],
    vacations: [],
    ...partial,
  };
}

describe('workforce UI helpers', () => {
  test('Saturday-to-Friday week boundaries and navigation', () => {
    assert.equal(saturdayOfWeek('2026-09-06'), '2026-09-05');
    assert.equal(saturdayOfWeek('2026-09-05'), '2026-09-05');
    const dates = weekDates('2026-09-05');
    assert.deepEqual(dates, [
      '2026-09-05',
      '2026-09-06',
      '2026-09-07',
      '2026-09-08',
      '2026-09-09',
      '2026-09-10',
      '2026-09-11',
    ]);
    assert.equal(addDays('2026-09-05', 7), '2026-09-12');
    assert.equal(saturdayOfWeek(addDays('2026-09-05', -7)), '2026-08-29');
  });

  test('dashboard KPIs use aggregated minutes, not averaged percentages', () => {
    const snapshot = buildWorkforceSnapshot(
      board({
        tutors: [tutor('T-FT', 'Full Time'), tutor('T-PT', 'Part Time')],
        schedules: [
          schedule('T-FT', 'Full Time', 'Sun', '09:00', '17:00'),
          schedule('T-PT', 'Part Time', 'Sun', '10:00', '14:00'),
        ],
        assignments: [
          assignment({ id: 'A1', tutorId: 'T-FT', startTime: '09:00', endTime: '13:00' }),
          assignment({ id: 'A2', tutorId: 'T-PT', startTime: '10:00', endTime: '11:00' }),
        ],
      }),
      { startDate: '2026-09-06', endDate: '2026-09-06', asOfDate: '2026-09-06' }
    );
    assert.equal(snapshot.kpis.totalTutors, 2);
    assert.equal(snapshot.kpis.fullTimeTutors, 1);
    assert.equal(snapshot.kpis.partTimeTutors, 1);
    assert.equal(snapshot.kpis.totalWorkingMinutes, 720);
    assert.equal(snapshot.kpis.occupiedWorkingMinutes, 300);
    assert.equal(snapshot.kpis.availableWorkingMinutes, 420);
    assert.equal(snapshot.kpis.occupancyPercent, (300 / 720) * 100);
    assert.equal(snapshot.kpis.availabilityPercent, (420 / 720) * 100);
    assert.notEqual(snapshot.kpis.occupancyPercent, (50 + 25) / 2);
  });

  test('UNKNOWN schedules stay distinct from zero capacity', () => {
    const snapshot = buildWorkforceSnapshot(
      board({
        tutors: [tutor('T-UNK', 'Full Time')],
        schedules: [],
      }),
      { startDate: '2026-09-06', endDate: '2026-09-06', asOfDate: '2026-09-06' }
    );
    assert.equal(snapshot.kpis.unknownTutorCount, 1);
    assert.equal(snapshot.kpis.occupancyPercent, null);
    assert.equal(snapshot.rows[0]?.status, 'unknown');
    assert.equal(formatCapacityValue(snapshot.rows[0]?.totalWorkingMinutes ?? null, 'unknown'), 'UNKNOWN');
    assert.equal(formatCapacityValue(0, 'zero'), '0');
  });

  test('tutor filters cover employment, mode, availability, and conflicts', () => {
    const snapshot = buildWorkforceSnapshot(
      board({
        tutors: [tutor('T-FT', 'Full Time'), tutor('T-PT', 'Part Time')],
        schedules: [
          schedule('T-FT', 'Full Time', 'Sun', '09:00', '17:00'),
          schedule('T-PT', 'Part Time', 'Sun', '10:00', '14:00'),
        ],
        assignments: [
          assignment({ id: 'A1', tutorId: 'T-FT', startTime: '09:00', endTime: '11:00' }),
          assignment({ id: 'A2', tutorId: 'T-FT', startTime: '10:00', endTime: '12:00' }),
          assignment({ id: 'A3', tutorId: 'T-PT', deliveryMode: 'Online', startTime: '10:00', endTime: '11:00' }),
        ],
      }),
      { startDate: '2026-09-06', endDate: '2026-09-06', asOfDate: '2026-09-06' }
    );
    assert.equal(filterTutorRows(snapshot.rows, { employmentType: 'Part Time' }).map((row) => row.tutorId).join(), 'T-PT');
    assert.equal(filterTutorRows(snapshot.rows, { mode: 'Online' }).map((row) => row.tutorId).join(), 'T-PT');
    assert.equal(filterTutorRows(snapshot.rows, { conflict: 'with' }).map((row) => row.tutorId).join(), 'T-FT');
    assert.equal(filterTutorRows(snapshot.rows, { availability: 'unknown' }).length, 0);
  });

  test('tutor sorting supports name, occupancy, availability, capacity, and conflicts', () => {
    const snapshot = buildWorkforceSnapshot(
      board({
        tutors: [
          { ...tutor('T-B', 'Full Time'), name: 'Beta' },
          { ...tutor('T-A', 'Part Time'), name: 'Alpha' },
        ],
        schedules: [
          schedule('T-B', 'Full Time', 'Sun', '09:00', '17:00'),
          schedule('T-A', 'Part Time', 'Sun', '10:00', '14:00'),
        ],
        assignments: [assignment({ id: 'A1', tutorId: 'T-B', startTime: '09:00', endTime: '13:00' })],
      }),
      { startDate: '2026-09-06', endDate: '2026-09-06', asOfDate: '2026-09-06' }
    );
    assert.deepEqual(sortTutorRows(snapshot.rows, 'name', 'asc').map((row) => row.name), ['Alpha', 'Beta']);
    assert.equal(sortTutorRows(snapshot.rows, 'occupancy', 'desc')[0]?.tutorId, 'T-B');
    assert.equal(sortTutorRows(snapshot.rows, 'availability', 'desc')[0]?.tutorId, 'T-A');
    assert.equal(sortTutorRows(snapshot.rows, 'capacity', 'desc')[0]?.tutorId, 'T-B');
    assert.equal(sortTutorRows(snapshot.rows, 'conflicts', 'desc')[0]?.tutorId, 'T-B');
  });

  test('empty workforce and empty assignments stay explicit', () => {
    const empty = buildWorkforceSnapshot(board({}), {
      startDate: '2026-09-06',
      endDate: '2026-09-06',
      asOfDate: '2026-09-06',
    });
    assert.equal(empty.emptyWorkforce, true);
    assert.equal(empty.kpis.totalTutors, 0);
    assert.equal(empty.rows.length, 0);

    const noAssignments = buildWorkforceSnapshot(
      board({
        tutors: [tutor('T-FT', 'Full Time')],
        schedules: [schedule('T-FT', 'Full Time', 'Sun', '09:00', '17:00')],
        assignments: [],
      }),
      { startDate: '2026-09-06', endDate: '2026-09-06', asOfDate: '2026-09-06' }
    );
    assert.equal(noAssignments.emptyAssignments, true);
    assert.equal(noAssignments.kpis.occupiedWorkingMinutes, 0);
    assert.equal(noAssignments.rows[0]?.conflictCount, 0);
  });

  test('conflict indicators remain visible', () => {
    const snapshot = buildWorkforceSnapshot(
      board({
        tutors: [tutor('T-FT', 'Full Time')],
        schedules: [schedule('T-FT', 'Full Time', 'Sun', '09:00', '17:00')],
        assignments: [
          assignment({ id: 'A1', tutorId: 'T-FT', startTime: '09:00', endTime: '11:00' }),
          assignment({ id: 'A2', tutorId: 'T-FT', startTime: '10:00', endTime: '12:00' }),
        ],
      }),
      { startDate: '2026-09-06', endDate: '2026-09-06', asOfDate: '2026-09-06' }
    );
    assert.equal(snapshot.kpis.conflictCount, 1);
    assert.equal(snapshot.rows[0]?.conflictCount, 1);
    assert.equal(snapshot.rows[0]?.conflicts[0]?.overlapMinutes, 60);
  });
});
