import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { describe, test } from 'node:test';
import * as XLSX from 'xlsx';
import type { Assignment, ScheduleException, Tutor, TutorSchedule, VacationPeriod } from '../src/types/index.ts';
import { calculateTutorDay } from '../src/utils/occupancyEngine.ts';
import {
  dryRunWorkforceWorkbook,
  validateClockRange,
} from '../src/utils/workforceWorkbook.ts';

const WORKBOOK = 'Tutors Availability.xlsx';
const SUN = '2026-09-06';

function tutor(id: string, employmentType = 'Full Time'): Tutor {
  return { id, name: id, language: 'EN', notes: '', status: 'active', employmentType };
}

function ftSchedule(workingDays: TutorSchedule['workingDays'] = [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00' }]): TutorSchedule {
  return { id: 'SCHD-FT', tutorId: 'T-FT', employmentType: 'Full Time', effectiveFrom: '2026-09-01', workingDays };
}

function assignment(partial: Partial<Assignment> & Pick<Assignment, 'id'>): Assignment {
  return {
    tutorId: 'T-FT',
    schoolId: 'SCH-1',
    role: 'Main',
    dates: [SUN],
    note: '',
    startTime: '09:00',
    endTime: '11:00',
    sessionKind: 'Permanent',
    lifecycleStatus: 'scheduled',
    deliveryMode: 'Offline',
    ...partial,
  };
}

function availabilitySheet(tutorRows: unknown[][], hourLabels = ['9:00 AM', '10:00 AM']): unknown[][] {
  const header = ['ID', 'Name', 'Saturday', ...hourLabels.flatMap(() => ['', '', '', '']), 'Sunday'];
  const hours = ['', '', '', ...hourLabels.flatMap((label) => [label, '', '', ''])];
  const fields = ['', '', 'Vacation', ...hourLabels.flatMap(() => ['Organization', 'Session Type', 'Format', 'Status'])];
  return [header, hours, fields, ...tutorRows];
}

function infoSheet(rows: unknown[][]): unknown[][] {
  return [
    ['ID', 'Name', 'Phone Number', 'Birth date', 'Governorate', 'Employment Type', 'Language', 'Vacation Days', 'Starting date with iSchool', 'Email', 'Area'],
    ...rows,
  ];
}

function workbookBuffer(sheets: Record<string, unknown[][]>): Uint8Array {
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}

function baseSheets(infoRows: unknown[][], availRows: unknown[][]): Record<string, unknown[][]> {
  return {
    'Full-Timers Info': infoSheet(infoRows),
    'Full-Timers Availability': availabilitySheet(availRows),
    'Full-Timers Dashboard': [['Full-Timers Dashboard']],
    'Part-Timers Info': infoSheet([]),
    'Part-Timers Availability': availabilitySheet([]),
    'Full-Timers Analytics': [['Full-Timers Analytics']],
  };
}

describe('workforce workbook dry-run and occupancy readiness', () => {
  test('Full-Time configured day has 480 working minutes', () => {
    const day = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(day.status, 'known');
    assert.equal(day.totalWorkingMinutes, 480);
  });

  test('Part-Time capacity uses the configured window, not 480', () => {
    const day = calculateTutorDay({
      tutor: tutor('T-PT', 'Part Time'),
      schedule: {
        id: 'SCHD-PT',
        tutorId: 'T-PT',
        employmentType: 'Part Time',
        effectiveFrom: '2026-09-01',
        workingDays: [{ weekday: 'Sun', startTime: '10:00', endTime: '14:00', capacityMinutes: 180 }],
      },
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(day.status, 'known');
    assert.equal(day.totalWorkingMinutes, 180);
  });

  test('incomplete schedule stays UNKNOWN', () => {
    const day = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule([{ weekday: 'Sun' }]),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(day.status, 'unknown');
    assert.equal(day.availableWorkingMinutes, null);
  });

  test('invalid time ranges are rejected', () => {
    assert.equal(validateClockRange('09:00', '09:00').ok, false);
    assert.equal(validateClockRange('11:00', '09:00').ok, false);
    assert.equal(validateClockRange('25:00', '26:00').ok, false);
    assert.equal(validateClockRange('09:00', '10:00').ok, true);
  });

  test('breaks, vacations, exceptions, overlaps, cancelled, completed, Permanent and Temporary sessions follow occupancy rules', () => {
    const breakDay = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule([{ weekday: 'Sun', startTime: '09:00', endTime: '17:00', breaks: [{ startTime: '12:00', endTime: '13:00' }] }]),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
    });
    assert.equal(breakDay.totalWorkingMinutes, 420);

    const vacation: VacationPeriod = { id: 'V1', tutorId: 'T-FT', startsOn: SUN, endsOn: SUN, kind: 'full_day' };
    const vacationDay = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
      vacations: [vacation],
    });
    assert.equal(vacationDay.totalWorkingMinutes, 0);

    const exception: ScheduleException = { id: 'E1', tutorId: 'T-FT', onDate: SUN, kind: 'unavailable', startTime: '09:00', endTime: '11:00' };
    const exceptionDay = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [],
      exceptions: [exception],
    });
    assert.equal(exceptionDay.totalWorkingMinutes, 360);

    const overlapDay = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [
        assignment({ id: 'A1', startTime: '09:00', endTime: '11:00' }),
        assignment({ id: 'A2', startTime: '10:00', endTime: '12:00' }),
      ],
    });
    assert.equal(overlapDay.occupiedWorkingMinutes, 180);
    assert.equal(overlapDay.conflictCount, 1);

    const cancelledDay = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [assignment({ id: 'A-CAN', lifecycleStatus: 'cancelled' })],
    });
    assert.equal(cancelledDay.occupiedWorkingMinutes, 0);

    const completedDay = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: '2026-09-07',
      assignments: [assignment({ id: 'A-DONE', lifecycleStatus: 'completed' })],
    });
    assert.equal(completedDay.occupiedWorkingMinutes, 0);
    assert.equal(completedDay.deliveredSessionMinutes, 120);

    const kindDay = calculateTutorDay({
      tutor: tutor('T-FT'),
      schedule: ftSchedule(),
      date: SUN,
      asOfDate: SUN,
      assignments: [
        assignment({ id: 'A-PERM', startTime: '09:00', endTime: '10:00', sessionKind: 'Permanent' }),
        assignment({ id: 'A-TEMP', startTime: '10:00', endTime: '11:00', sessionKind: 'Temporary' }),
      ],
    });
    assert.equal(kindDay.occupiedWorkingMinutes, 120);
  });

  test('missing tutor identity is unresolved and is not matched by name', () => {
    const preview = dryRunWorkforceWorkbook(
      workbookBuffer(
        baseSheets(
          [['', 'Named Tutor', '', '', 'Cairo', 'Full Time', 'English', 'Saturday, Friday', '', '', '']],
          [['', 'Named Tutor', 'FALSE', 'School A', 'I2S', 'Offline', 'Permanent', '', '', '', '']],
        ),
      ),
    );
    assert.equal(preview.tutors.length, 0);
    assert.ok(preview.issues.some((issue) => issue.code === 'MISSING_TUTOR_ID'));
    assert.equal(preview.writesPerformed, 0);
  });

  test('duplicate Tutor IDs stay unresolved', () => {
    const preview = dryRunWorkforceWorkbook(
      workbookBuffer(
        baseSheets(
          [
            ['T-100', 'One', '', '', 'Cairo', 'Full Time', 'English', 'Saturday, Friday', '', '', ''],
            ['T-100', 'Two', '', '', 'Giza', 'Full Time', 'Arabic', 'Tuesday, Wednesday', '', '', ''],
          ],
          [['T-100', 'One', 'FALSE', '', '', '', '', '', '', '', '']],
        ),
      ),
    );
    assert.equal(preview.tutors.length, 1);
    assert.ok(preview.issues.some((issue) => issue.code === 'DUPLICATE_TUTOR_ID' && issue.source.excelRow === 3));
  });

  test('dry-run performs zero database writes and keeps schedules UNKNOWN', () => {
    const preview = dryRunWorkforceWorkbook(
      workbookBuffer(
        baseSheets(
          [['T-100', 'One', '', '', 'Cairo', 'Full Time', 'English', 'Saturday, Friday', '', '', '']],
          [['T-100', 'One', 'FALSE', 'School A', 'I2S', 'Online', 'Temp', '', '', '', '']],
        ),
      ),
      { knownTutorIds: [] },
    );
    assert.equal(preview.writesPerformed, 0);
    assert.equal(preview.supabaseWrites, false);
    assert.equal(preview.scheduleProposals[0]?.workingHours, 'UNKNOWN');
    assert.equal(preview.scheduleProposals[0]?.fullTimeCapacityMinutes, 480);
    assert.equal(preview.bookedBlocks[0]?.endTime, null);
    assert.equal(preview.bookedBlocks[0]?.sessionKind, 'Temporary');
    assert.equal(preview.bookedBlocks[0]?.format, 'Online');
    assert.equal(preview.bookedBlocks[0]?.source.sheet, 'Full-Timers Availability');
    assert.equal(preview.bookedBlocks[0]?.source.excelRow, 4);
    assert.ok(preview.issues.some((issue) => issue.code === 'MISSING_SESSION_END_TIME'));
    const source = readFileSync('src/utils/workforceWorkbook.ts', 'utf8');
    assert.equal(source.includes('@supabase'), false);
    assert.equal(source.includes('createClient'), false);
  });

  test('blank vacation flags and invalid hour labels are not defaulted', () => {
    const sheets = baseSheets(
      [['T-100', 'One', '', '', 'Cairo', 'Full Time', 'English', 'Saturday, Friday', '', '', '']],
      [['T-100', 'One', '', 'School A', 'I2S', 'Offline', 'Permanent', '', '', '', '']],
    );
    sheets['Full-Timers Availability'][1] = ['', '', '', '25:00 AM', '', '', '', '10:00 AM'];
    const preview = dryRunWorkforceWorkbook(workbookBuffer(sheets));
    assert.equal(preview.vacationFlags.find((flag) => flag.weekday === 'Sat')?.flag, 'UNKNOWN');
    assert.ok(preview.issues.some((issue) => issue.code === 'UNKNOWN_VACATION_FLAG'));
    assert.ok(preview.issues.some((issue) => issue.code === 'INVALID_HOUR_LABEL'));
  });

  test('real workbook parsing keeps Tutor IDs, source rows, and unresolved schedules', (t) => {
    if (!existsSync(WORKBOOK)) {
      t.skip('Tutors Availability.xlsx not found');
      return;
    }
    const buffer = readFileSync(WORKBOOK);
    const preview = dryRunWorkforceWorkbook(buffer, { fileName: WORKBOOK });
    assert.equal(preview.writesPerformed, 0);
    assert.equal(preview.summary.tutorCount, 30);
    assert.equal(preview.summary.partTimeTutorCount, 0);
    assert.equal(preview.summary.bookedBlockCount, 971);
    assert.equal(preview.summary.vacationTrueCount, 56);
    assert.equal(preview.summary.vacationUnknownCount, 1);
    assert.equal(preview.summary.unresolvedScheduleCount, 30);
    assert.ok(preview.tutors.every((item) => /^T-\d+$/.test(item.id)));
    assert.equal(preview.tutors[0]?.source.sheet, 'Full-Timers Info');
    assert.equal(preview.tutors[0]?.source.excelRow, 2);
    assert.ok(preview.bookedBlocks.every((block) => block.endTime === null && block.source.excelRow >= 4));
    assert.ok(preview.issues.some((issue) => issue.code === 'DASHBOARD_NOT_WORKING_HOURS'));
    assert.ok(preview.issues.some((issue) => issue.code === 'VACATION_WITH_BOOKINGS' && issue.tutorId === 'T-11609'));
    assert.equal(preview.identityMatches.every((match) => match.status === 'matched-workbook'), true);
  });
});
