import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { calculateTutorDay, calculateTutorWeek } from '../src/utils/occupancyEngine.ts';
import {
  applyLocalScheduleFixture,
  boardHasLocalScheduleFixture,
  buildLocalScheduleFixture,
  isLocalSessionId,
  preserveLocalSessionRecords,
  stripLocalScheduleFixture,
} from '../src/utils/localScheduleFixture.ts';
import { recommendTutors } from '../src/utils/recommendationEngine.ts';
import { resolveDailyCapacity } from '../src/utils/workforceModel.ts';
import { saveBoardState } from '../src/utils/storage.ts';
import { recommendationsAfterScheduleChange, scheduleFromDraft } from '../src/utils/tutorScheduleConfig.ts';
import type { BoardState, Tutor } from '../src/types/index.ts';

const SUN = '2026-12-13';
const MON = '2026-12-14';
const THU = '2026-12-17';
const FRI = '2026-12-18';
const SAT = '2026-12-12';

function tutorById(board: BoardState, id: string): Tutor {
  const tutor = board.tutors.find((item) => item.id === id);
  assert.ok(tutor);
  return tutor;
}

describe('batch 5.6.1 runtime edge cases', () => {
  test('legacy schedule without restDays keeps omitted weekdays UNKNOWN', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-LEGACY');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    assert.equal(schedule?.restDays, undefined);
    const friday = calculateTutorDay({ tutor, schedule, date: FRI, asOfDate: FRI, assignments: board.assignments });
    assert.equal(friday.status, 'unknown');
    assert.equal(friday.totalWorkingMinutes, null);
    const sunday = calculateTutorDay({ tutor, schedule, date: SUN, asOfDate: SUN, assignments: board.assignments });
    assert.equal(sunday.status, 'known');
    assert.equal(sunday.totalWorkingMinutes, 480);
  });

  test('explicit empty restDays does not treat omitted weekdays as rest days', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-EMPTY-REST');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    assert.deepEqual(schedule?.restDays, []);
    const saturday = calculateTutorDay({ tutor, schedule, date: SAT, asOfDate: SAT, assignments: [] });
    assert.equal(saturday.status, 'unknown');
  });

  test('configured weekly rest days have zero capacity', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-REST');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    const friday = calculateTutorDay({ tutor, schedule, date: FRI, asOfDate: FRI, assignments: [] });
    assert.equal(friday.status, 'zero');
    assert.equal(friday.totalWorkingMinutes, 0);
  });

  test('working day with missing hours stays UNKNOWN', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-MISSING-HOURS');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    const sunday = calculateTutorDay({ tutor, schedule, date: SUN, asOfDate: SUN, assignments: [] });
    assert.equal(sunday.status, 'unknown');
    assert.equal(sunday.totalWorkingMinutes, null);
  });

  test('partially configured schedule keeps the incomplete day UNKNOWN', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-PARTIAL');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    const sunday = calculateTutorDay({ tutor, schedule, date: SUN, asOfDate: SUN, assignments: [] });
    const monday = calculateTutorDay({ tutor, schedule, date: MON, asOfDate: MON, assignments: [] });
    assert.equal(sunday.status, 'known');
    assert.equal(monday.status, 'unknown');
  });

  test('schedule with no configured working days stays UNKNOWN', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-NONE');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    const sunday = calculateTutorDay({ tutor, schedule, date: SUN, asOfDate: SUN, assignments: [] });
    assert.equal(sunday.status, 'unknown');
  });

  test('Part-Time missing capacity and hours stay UNKNOWN', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-PT-NO-CAP');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    const capacity = resolveDailyCapacity({ schedule, date: SUN, weekday: 'Sun' });
    assert.equal(capacity.status, 'unknown');
    assert.equal(capacity.totalWorkingMinutes, null);
  });

  test('cancelled and completed sessions do not consume future capacity', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-REST');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    const cancelled = calculateTutorDay({ tutor, schedule, date: SUN, asOfDate: SUN, assignments: board.assignments });
    const completed = calculateTutorDay({ tutor, schedule, date: MON, asOfDate: MON, assignments: board.assignments });
    assert.equal(cancelled.occupiedWorkingMinutes, 0);
    assert.equal(cancelled.availableWorkingMinutes, 480);
    assert.equal(completed.occupiedWorkingMinutes, 0);
    assert.equal(completed.deliveredSessionMinutes, 180);
  });

  test('overlapping scheduled sessions raise a conflict', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-CONFLICT');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    const day = calculateTutorDay({ tutor, schedule, date: THU, asOfDate: THU, assignments: board.assignments });
    assert.ok(day.conflictCount > 0);
  });

  test('changing a rest day to a working day updates availability and recommendations', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-REST');
    const before = board.schedules?.find((item) => item.tutorId === tutor.id);
    assert.ok(before);
    const fridayBefore = calculateTutorDay({ tutor, schedule: before, date: FRI, asOfDate: FRI, assignments: [] });
    assert.equal(fridayBefore.status, 'zero');

    const after = scheduleFromDraft(tutor.id, {
      employmentType: 'Full Time',
      restDays: [],
      workingDays: [...before.workingDays, { weekday: 'Fri', startTime: '09:00', endTime: '17:00', breaks: [] }],
      effectiveFrom: before.effectiveFrom,
    }, before);
    const fridayAfter = calculateTutorDay({ tutor, schedule: after, date: FRI, asOfDate: FRI, assignments: [] });
    assert.equal(fridayAfter.status, 'known');
    assert.equal(fridayAfter.availableWorkingMinutes, 480);

    const recs = recommendationsAfterScheduleChange(
      { ...board, schedules: (board.schedules ?? []).map((item) => (item.tutorId === tutor.id ? after : item)) },
      {
        schoolId: 'LOCAL-SCH-BOTH',
        deliveryMode: 'Online',
        sessionDate: FRI,
        startTime: '10:00',
        endTime: '11:00',
        sessionKind: 'Temporary',
      },
      FRI,
    );
    const row = recs.tutors.find((item) => item.tutorId === tutor.id);
    assert.equal(row?.eligibility, 'ELIGIBLE');
  });

  test('vacation makes a previously available tutor unavailable for recommendations', () => {
    const board = buildLocalScheduleFixture();
    const recs = recommendTutors({
      proposal: {
        schoolId: 'LOCAL-SCH-BOTH',
        deliveryMode: 'Offline',
        sessionDate: SUN,
        startTime: '10:00',
        endTime: '11:00',
        sessionKind: 'Temporary',
      },
      tutors: board.tutors.filter((item) => item.id === 'LOCAL-FT-REST'),
      schools: board.schools,
      assignments: board.assignments,
      schedules: board.schedules,
      vacations: [{ id: 'LOCAL-VAC-1', tutorId: 'LOCAL-FT-REST', startsOn: SUN, endsOn: SUN, kind: 'full_day' }],
      exceptions: [],
      asOfDate: SUN,
    });
    assert.equal(recs.ineligible[0]?.tutorId, 'LOCAL-FT-REST');
    assert.ok(recs.ineligible[0]?.hardBlockers.some((item) => item.code === 'TUTOR_ON_VACATION'));
  });

  test('incomplete schedule stays UNKNOWN in recommendations', () => {
    const board = buildLocalScheduleFixture();
    const recs = recommendTutors({
      proposal: {
        schoolId: 'LOCAL-SCH-BOTH',
        deliveryMode: 'Online',
        sessionDate: SUN,
        startTime: '10:00',
        endTime: '11:00',
        sessionKind: 'Temporary',
      },
      tutors: board.tutors.filter((item) => item.id === 'LOCAL-FT-MISSING-HOURS'),
      schools: board.schools,
      assignments: [],
      schedules: board.schedules,
      asOfDate: SUN,
    });
    assert.equal(recs.insufficientInformation[0]?.tutorId, 'LOCAL-FT-MISSING-HOURS');
  });

  test('all tutors remain eligible for Online and Offline when the school supports the mode', () => {
    const board = buildLocalScheduleFixture();
    const online = recommendTutors({
      proposal: {
        schoolId: 'LOCAL-SCH-BOTH',
        deliveryMode: 'Online',
        sessionDate: SUN,
        startTime: '10:00',
        endTime: '11:00',
        sessionKind: 'Temporary',
      },
      tutors: board.tutors.filter((item) => item.id === 'LOCAL-FT-REST'),
      schools: board.schools,
      assignments: [],
      schedules: board.schedules,
      asOfDate: SUN,
    });
    const offline = recommendTutors({
      proposal: {
        schoolId: 'LOCAL-SCH-BOTH',
        deliveryMode: 'Offline',
        sessionDate: SUN,
        startTime: '10:00',
        endTime: '11:00',
        sessionKind: 'Temporary',
      },
      tutors: board.tutors.filter((item) => item.id === 'LOCAL-FT-REST'),
      schools: board.schools,
      assignments: [],
      schedules: board.schedules,
      asOfDate: SUN,
    });
    assert.equal(online.recommended[0]?.tutorId, 'LOCAL-FT-REST');
    assert.equal(offline.recommended[0]?.tutorId, 'LOCAL-FT-REST');
  });

  test('school mode mismatch blocks the proposal without introducing tutor mode suitability', () => {
    const board = buildLocalScheduleFixture();
    const recs = recommendTutors({
      proposal: {
        schoolId: 'LOCAL-SCH-ONLINE',
        deliveryMode: 'Offline',
        sessionDate: SUN,
        startTime: '10:00',
        endTime: '11:00',
        sessionKind: 'Temporary',
      },
      tutors: board.tutors.filter((item) => item.id === 'LOCAL-FT-REST'),
      schools: board.schools,
      assignments: [],
      schedules: board.schedules,
      asOfDate: SUN,
    });
    assert.equal(recs.ineligible[0]?.tutorId, 'LOCAL-FT-REST');
    assert.ok(recs.ineligible[0]?.hardBlockers.some((item) => item.code === 'SCHOOL_MODE_MISMATCH'));
    assert.equal(recs.ineligible[0]?.hardBlockers.some((item) => item.code === 'MODE_SUITABILITY_UNKNOWN'), false);
  });

  test('local fixture stays session-only and is stripped from the board cache', () => {
    const empty: BoardState = { tutors: [], schools: [], assignments: [], lastUpdated: SAT };
    const loaded = applyLocalScheduleFixture(empty);
    assert.equal(boardHasLocalScheduleFixture(loaded), true);
    assert.equal(loaded.tutors.every((item) => isLocalSessionId(item.id)), true);

    const store = new Map<string, string>();
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
      removeItem: (key) => {
        store.delete(key);
      },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    };
    saveBoardState(loaded);
    const cached = JSON.parse(store.get('tsab_board_state_v1') ?? '{}') as BoardState;
    assert.equal(cached.tutors.length, 0);
    assert.equal(cached.schools.length, 0);
    assert.equal(cached.assignments.length, 0);
    assert.equal(cached.schedules, undefined);

    const preserved = preserveLocalSessionRecords(empty, loaded);
    assert.equal(preserved.tutors.length, loaded.tutors.length);
    const removed = stripLocalScheduleFixture(loaded);
    assert.equal(removed.tutors.length, 0);
  });

  test('week preview for a confirmed rest-day tutor stays Saturday through Friday', () => {
    const board = buildLocalScheduleFixture();
    const tutor = tutorById(board, 'LOCAL-FT-REST');
    const schedule = board.schedules?.find((item) => item.tutorId === tutor.id) ?? null;
    const week = calculateTutorWeek({
      tutor,
      schedule,
      weekStart: SAT,
      asOfDate: SAT,
      assignments: board.assignments,
    });
    assert.equal(week.days[0]?.date, SAT);
    assert.equal(week.days[6]?.date, FRI);
    assert.equal(week.days[6]?.status, 'zero');
  });
});
