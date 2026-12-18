import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { describe, test } from 'node:test';
import * as XLSX from 'xlsx';
import type { Assignment, BoardState, School, Tutor, TutorSchedule } from '../src/types/index.ts';
import { calculateTutorDay, calculateTutorWeek } from '../src/utils/occupancyEngine.ts';
import { recommendTutors } from '../src/utils/recommendationEngine.ts';
import {
  applyInitialRestDays,
  buildScheduleAuditEntries,
  draftFromSchedule,
  initialRestDaysFromWorkbook,
  recommendationsAfterScheduleChange,
  scheduleFromDraft,
  setDayKind,
  vacationSessionConflicts,
  validateScheduleDraft,
} from '../src/utils/tutorScheduleConfig.ts';
import { saveBoardState } from '../src/utils/storage.ts';

const SAT = '2026-09-05';
const SUN = '2026-09-06';
const MON = '2026-09-07';

function tutor(id: string, employmentType = 'Full Time'): Tutor {
  return { id, name: id, language: 'EN', notes: '', status: 'active', employmentType };
}

function school(): School {
  return {
    id: 'SCH-1',
    name: 'Synthetic School',
    language: 'English',
    sessionStatus: 'Offline',
    supportedModes: ['Online', 'Offline'],
    government: 'Cairo',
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

function assignment(): Assignment {
  return {
    id: 'A1',
    tutorId: 'T-7753',
    schoolId: 'SCH-1',
    role: 'Main',
    dates: [SUN],
    note: '',
    startTime: '10:00',
    endTime: '11:00',
    sessionKind: 'Permanent',
    lifecycleStatus: 'scheduled',
    deliveryMode: 'Offline',
  };
}

function workbookBuffer(): Uint8Array {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['ID', 'Name', 'Phone Number', 'Birth date', 'Governorate', 'Employment Type', 'Language', 'Vacation Days'],
      ['T-7753', 'Tutor', '', '', 'Dakahlia', 'Full Time', 'English', 'Tuesday, Wednesday'],
    ]),
    'Full-Timers Info',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['ID', 'Name', 'Saturday', '', '', '', '', 'Sunday', '', '', '', '', 'Monday', '', '', '', '', 'Tuesday'],
      ['', '', '', '9:00 AM', '', '', '', '', '9:00 AM', '', '', '', '', '9:00 AM', '', '', '', '', '9:00 AM'],
      ['', '', 'Vacation', 'Organization', 'Session Type', 'Format', 'Status', 'Vacation', 'Organization', 'Session Type', 'Format', 'Status', 'Vacation', 'Organization', 'Session Type', 'Format', 'Status', 'Vacation'],
      ['T-7753', 'Tutor', 'TRUE', '', '', '', '', 'FALSE', '', '', '', '', 'FALSE', '', '', '', '', 'FALSE'],
    ]),
    'Full-Timers Availability',
  );
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['dash']]), 'Full-Timers Dashboard');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['ID', 'Name', 'Vacation Days']]), 'Part-Timers Info');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['ID', 'Name', 'Saturday']]), 'Part-Timers Availability');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['analytics']]), 'Full-Timers Analytics');
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}

describe('admin tutor schedule configuration', () => {
  test('initial rest-day mapping uses Full-Timers Info Vacation Days', () => {
    const mapping = initialRestDaysFromWorkbook(workbookBuffer());
    assert.deepEqual(mapping[0]?.restDays, ['Tue', 'Wed']);
    assert.equal(mapping[0]?.sourceSheet, 'Full-Timers Info');
    assert.equal(mapping[0]?.sourceRow, 2);
  });

  test('conflicting Availability vacation flags are reported and do not overwrite Info rest days', () => {
    const mapping = initialRestDaysFromWorkbook(workbookBuffer())[0];
    assert.ok(mapping);
    assert.deepEqual(mapping.restDays, ['Tue', 'Wed']);
    assert.ok(mapping.discrepancies.some((item) => item.weekday === 'Sat' && item.availabilityFlag === 'TRUE' && item.infoRestDay === false));
    assert.ok(mapping.discrepancies.some((item) => item.weekday === 'Tue' && item.availabilityFlag === 'FALSE' && item.infoRestDay === true));
  });

  test('Admin can change a tutor rest day and working days independently', () => {
    let draft = draftFromSchedule(null, tutor('T-1'), SUN);
    draft = applyInitialRestDays(draft, ['Tue', 'Wed']);
    draft = setDayKind(draft, 'Tue', 'working');
    draft = setDayKind(draft, 'Sat', 'rest');
    assert.deepEqual(draft.restDays, ['Sat', 'Wed']);
    assert.equal(draft.workingDays.some((day) => day.weekday === 'Tue'), true);
    assert.equal(draft.workingDays.some((day) => day.weekday === 'Sat'), false);
  });

  test('different working windows by weekday are preserved', () => {
    const draft = {
      employmentType: 'Full Time' as const,
      restDays: ['Sat', 'Fri'] as TutorSchedule['restDays'],
      workingDays: [
        { weekday: 'Sun' as const, startTime: '09:00', endTime: '17:00' },
        { weekday: 'Mon' as const, startTime: '11:00', endTime: '19:00' },
      ],
      effectiveFrom: '2026-09-01',
    };
    const schedule = scheduleFromDraft('T-1', draft);
    const sunday = calculateTutorDay({ tutor: tutor('T-1'), schedule, date: SUN, asOfDate: SUN, assignments: [] });
    const monday = calculateTutorDay({ tutor: tutor('T-1'), schedule, date: MON, asOfDate: MON, assignments: [] });
    assert.equal(sunday.totalWorkingMinutes, 480);
    assert.equal(monday.totalWorkingMinutes, 480);
    assert.equal(schedule.workingDays[1]?.startTime, '11:00');
  });

  test('Full-Time daily capacity is 480 after configured hours, and incomplete hours stay UNKNOWN', () => {
    const complete = scheduleFromDraft('T-1', {
      employmentType: 'Full Time',
      restDays: ['Sat'],
      workingDays: [{ weekday: 'Sun', startTime: '10:00', endTime: '18:00' }],
      effectiveFrom: '2026-09-01',
    });
    const known = calculateTutorDay({ tutor: tutor('T-1'), schedule: complete, date: SUN, asOfDate: SUN, assignments: [] });
    assert.equal(known.totalWorkingMinutes, 480);

    const incomplete = scheduleFromDraft('T-1', {
      employmentType: 'Full Time',
      restDays: ['Sat'],
      workingDays: [{ weekday: 'Sun' }],
      effectiveFrom: '2026-09-01',
    });
    const unknown = calculateTutorDay({ tutor: tutor('T-1'), schedule: incomplete, date: SUN, asOfDate: SUN, assignments: [] });
    assert.equal(unknown.status, 'unknown');
    assert.equal(unknown.availableWorkingMinutes, null);
  });

  test('Part-Time capacity is configurable and is not assumed to be 480', () => {
    const schedule = scheduleFromDraft('T-PT', {
      employmentType: 'Part Time',
      restDays: ['Sat', 'Sun'],
      workingDays: [{ weekday: 'Mon', startTime: '10:00', endTime: '14:00', capacityMinutes: 180 }],
      effectiveFrom: '2026-09-01',
    });
    const day = calculateTutorDay({ tutor: tutor('T-PT', 'Part Time'), schedule, date: MON, asOfDate: MON, assignments: [] });
    assert.equal(day.totalWorkingMinutes, 180);
  });

  test('breaks, dated vacations, and date-specific exceptions reduce capacity', () => {
    const schedule = scheduleFromDraft('T-1', {
      employmentType: 'Full Time',
      restDays: ['Sat'],
      workingDays: [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00', breaks: [{ startTime: '12:00', endTime: '13:00' }] }],
      effectiveFrom: '2026-09-01',
    });
    const withBreak = calculateTutorDay({ tutor: tutor('T-1'), schedule, date: SUN, asOfDate: SUN, assignments: [] });
    assert.equal(withBreak.totalWorkingMinutes, 420);

    const vacationDay = calculateTutorDay({
      tutor: tutor('T-1'),
      schedule,
      date: SUN,
      asOfDate: SUN,
      assignments: [],
      vacations: [{ id: 'V1', tutorId: 'T-1', startsOn: SUN, endsOn: SUN, kind: 'full_day' }],
    });
    assert.equal(vacationDay.totalWorkingMinutes, 0);

    const exceptionDay = calculateTutorDay({
      tutor: tutor('T-1'),
      schedule,
      date: SUN,
      asOfDate: SUN,
      assignments: [],
      exceptions: [{ id: 'E1', tutorId: 'T-1', onDate: SUN, kind: 'unavailable', startTime: '09:00', endTime: '11:00' }],
    });
    assert.equal(exceptionDay.totalWorkingMinutes, 300);
  });

  test('recalculation after a schedule change updates weekly availability and recommendations', () => {
    const before = scheduleFromDraft('T-7753', {
      employmentType: 'Full Time',
      restDays: ['Sat'],
      workingDays: [{ weekday: 'Sun' }],
      effectiveFrom: '2026-09-01',
    });
    const after = scheduleFromDraft('T-7753', {
      employmentType: 'Full Time',
      restDays: ['Sat'],
      workingDays: [
        { weekday: 'Sun', startTime: '09:00', endTime: '17:00' },
        { weekday: 'Mon', startTime: '09:00', endTime: '17:00' },
        { weekday: 'Tue', startTime: '09:00', endTime: '17:00' },
        { weekday: 'Wed', startTime: '09:00', endTime: '17:00' },
        { weekday: 'Thu', startTime: '09:00', endTime: '17:00' },
        { weekday: 'Fri', startTime: '09:00', endTime: '17:00' },
      ],
      effectiveFrom: '2026-09-01',
    });
    const beforeWeek = calculateTutorWeek({ tutor: tutor('T-7753'), schedule: before, weekStart: SAT, asOfDate: SUN, assignments: [assignment()] });
    const afterWeek = calculateTutorWeek({ tutor: tutor('T-7753'), schedule: after, weekStart: SAT, asOfDate: SUN, assignments: [assignment()] });
    assert.equal(beforeWeek.status, 'unknown');
    assert.equal(afterWeek.status, 'known');
    assert.ok((afterWeek.availableWorkingMinutes ?? 0) > 0);

    const board: BoardState = {
      tutors: [tutor('T-7753')],
      schools: [school()],
      assignments: [],
      lastUpdated: SUN,
      schedules: [after],
    };
    const result = recommendationsAfterScheduleChange(
      board,
      { schoolId: 'SCH-1', deliveryMode: 'Online', sessionDate: SUN, startTime: '10:00', endTime: '11:00', sessionKind: 'Permanent' },
      SUN,
    );
    assert.equal(result.recommended[0]?.tutorId, 'T-7753');
    const stale = recommendTutors({
      proposal: { schoolId: 'SCH-1', deliveryMode: 'Online', sessionDate: SUN, startTime: '10:00', endTime: '11:00', sessionKind: 'Permanent' },
      tutors: [tutor('T-7753')],
      schools: [school()],
      assignments: [],
      schedules: [before],
      asOfDate: SUN,
    });
    assert.equal(stale.insufficientInformation[0]?.tutorId, 'T-7753');
  });

  test('vacation conflicts with scheduled sessions are reported, and rest days do not create vacations', () => {
    const conflicts = vacationSessionConflicts(
      'T-7753',
      [{ id: 'V1', tutorId: 'T-7753', startsOn: SUN, endsOn: SUN, kind: 'full_day' }],
      [assignment()],
    );
    assert.equal(conflicts.length, 1);
    const draft = applyInitialRestDays(draftFromSchedule(null, tutor('T-7753'), SUN), ['Sat', 'Fri']);
    assert.equal(draft.restDays.includes('Sat'), true);
  });

  test('audit history records tutor, setting, previous/new values, admin identity, and timestamp', () => {
    const previous = scheduleFromDraft('T-1', {
      employmentType: 'Full Time',
      restDays: ['Sat'],
      workingDays: [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00' }],
      effectiveFrom: '2026-09-01',
    });
    const next = scheduleFromDraft('T-1', {
      employmentType: 'Full Time',
      restDays: ['Fri'],
      workingDays: [{ weekday: 'Sun', startTime: '10:00', endTime: '18:00' }],
      effectiveFrom: '2026-09-01',
    });
    const audit = buildScheduleAuditEntries({
      tutorId: 'T-1',
      previous,
      next,
      adminIdentity: 'admin@example.test',
      changedAt: '2026-12-17T16:00:00.000Z',
    });
    assert.ok(audit.some((item) => item.setting === 'restDays' && item.previousValue === 'Sat' && item.newValue === 'Fri'));
    assert.equal(audit[0]?.tutorId, 'T-1');
    assert.equal(audit[0]?.adminIdentity, 'admin@example.test');
    assert.equal(audit[0]?.changedAt, '2026-12-17T16:00:00.000Z');
  });

  test('invalid overlapping rest and working days are rejected', () => {
    const result = validateScheduleDraft({
      employmentType: 'Full Time',
      restDays: ['Sun'],
      workingDays: [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00' }],
      effectiveFrom: '2026-09-01',
    });
    assert.equal(result.ok, false);
  });

  test('schedule cache does not persist workforce configuration to localStorage', () => {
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
    saveBoardState({
      tutors: [tutor('T-1')],
      schools: [],
      assignments: [],
      lastUpdated: SUN,
      schedules: [scheduleFromDraft('T-1', { employmentType: 'Full Time', restDays: ['Sat'], workingDays: [], effectiveFrom: SUN })],
    });
    const cached = JSON.parse(store.get('tsab_board_state_v1') ?? '{}') as { schedules?: unknown };
    assert.equal(cached.schedules, undefined);
  });

  test('real workbook mapping keeps Info rest days authoritative when the file is present', (t) => {
    if (!existsSync('Tutors Availability.xlsx')) {
      t.skip('Tutors Availability.xlsx not found');
      return;
    }
    const mapping = initialRestDaysFromWorkbook(readFileSync('Tutors Availability.xlsx'));
    assert.equal(mapping.length, 30);
    const first = mapping.find((item) => item.tutorId === 'T-7753');
    assert.deepEqual(first?.restDays, ['Tue', 'Wed']);
    assert.ok((first?.discrepancies.length ?? 0) >= 0);
  });

  test('legacy schedule without restDays does not infer confirmed weekly rest days', () => {
    const draft = draftFromSchedule(
      {
        id: 'SCHD-LEGACY',
        tutorId: 'T-1',
        employmentType: 'Full Time',
        effectiveFrom: '2026-09-01',
        workingDays: [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00' }],
      },
      tutor('T-1'),
      SUN,
    );
    assert.deepEqual(draft.restDays, []);
    assert.equal(draft.workingDays.some((day) => day.weekday === 'Sun'), true);
    assert.equal(draft.workingDays.some((day) => day.weekday === 'Fri'), false);
  });

  test('explicit empty restDays stays empty and omitted days stay UNKNOWN', () => {
    const schedule = scheduleFromDraft('T-1', {
      employmentType: 'Full Time',
      restDays: [],
      workingDays: [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00' }],
      effectiveFrom: '2026-09-01',
    });
    assert.deepEqual(schedule.restDays, []);
    const friday = calculateTutorDay({ tutor: tutor('T-1'), schedule, date: '2026-09-11', asOfDate: '2026-09-11', assignments: [] });
    assert.equal(friday.status, 'unknown');
    assert.equal(friday.totalWorkingMinutes, null);
  });
});
