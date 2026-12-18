import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import * as XLSX from 'xlsx';
import type { BoardState, School, Tutor } from '../src/types/index.ts';
import { buildImportDryRun, canConfirmImport } from '../src/utils/importDryRun.ts';
import { IMPORT_REPLACE_EXISTING_DEFAULT } from '../src/utils/importSafety.ts';

const HEADERS = [
  '#',
  'School Name',
  'Language',
  'Session status',
  'Government',
  'School Address',
  'School Location URL',
  'Module',
  'Starting date',
  'School Timetable',
  'Students Credentials',
  'Actual Num. of students',
  'Grades',
  'Num.of needed tutors',
  '1st tuotr Name - ID',
  '2nd tutor Name',
  '3rd tutor Name',
  '4th tutor Name',
  'Tutors Contact numbers',
  'PM Comments & recommendations',
  'School contact num',
  '',
  'Slack Channel Creation',
  'Education Owner',
  'Status',
];

type Row = Array<string | number>;

function emptyRow(): Row {
  return HEADERS.map(() => '');
}

function schoolRow(partial: Partial<Record<(typeof HEADERS)[number], string | number>>): Row {
  const row = emptyRow();
  for (const [key, value] of Object.entries(partial)) {
    const idx = HEADERS.indexOf(key as (typeof HEADERS)[number]);
    if (idx >= 0) row[idx] = value ?? '';
  }
  return row;
}

function workbookBuffer(rows: Row[]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([HEADERS, ...rows]);
  XLSX.utils.book_append_sheet(wb, sheet, 'I2S - 20262027 Schools needed t');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return out;
}

function numberedSchools(count: number): Row[] {
  return Array.from({ length: count }, (_, i) =>
    schoolRow({
      '#': i + 1,
      'School Name': `School ${i + 1}`,
      Language: i % 2 === 0 ? 'English' : 'Arabic',
      'Session status': i % 2 === 0 ? 'Offline' : 'Online',
      Grades: 'G1 - G6',
      'Num.of needed tutors': 1,
      '1st tuotr Name - ID': `Tutor ${i + 1} T-${1000 + i}`,
      Status: 'Covered',
    })
  );
}

const EMPTY_BOARD: BoardState = {
  tutors: [],
  schools: [],
  assignments: [],
  lastUpdated: '1970-01-01T00:00:00.000Z',
};

describe('importer safety', () => {
  test('keeps 18 numbered schools and does not count continuation rows as schools', () => {
    const rows = numberedSchools(18);
    rows.splice(1, 0, schoolRow({ 'Session status': 'Online', Grades: 'G7 - G8', 'Num.of needed tutors': 2, Status: 'Covered' }));
    const preview = buildImportDryRun(workbookBuffer(rows), 'synthetic.xlsx', EMPTY_BOARD);

    assert.equal(preview.stats.sourceSchoolCount, 18);
    assert.equal(preview.stats.continuationRowCount, 1);
    assert.equal(preview.schools.length, 18);
    assert.equal(preview.schoolRecords.every((s) => s.sourceKind === 'numbered'), true);
  });

  test('associates continuation rows with the parent and keeps Online/Offline separate', () => {
    const rows = [
      schoolRow({
        '#': 1,
        'School Name': 'Parent Offline School',
        Language: 'English',
        'Session status': 'Offline',
        Grades: 'G1 - G9',
        'Num.of needed tutors': 1,
        '1st tuotr Name - ID': 'Parent Tutor T-2001',
        Status: 'Covered',
      }),
      schoolRow({
        'Session status': 'Online',
        Grades: 'G10 - G12',
        'Num.of needed tutors': 2,
        '1st tuotr Name - ID': 'Online Tutor T-2002',
        Status: 'Covered',
      }),
    ];
    const preview = buildImportDryRun(workbookBuffer(rows), 'synthetic.xlsx', EMPTY_BOARD);
    const continuation = preview.continuations[0];
    const parentAssignment = preview.candidates.find((c) => c.extractedId === 'T-2001');
    const continuationAssignment = preview.candidates.find((c) => c.extractedId === 'T-2002');

    assert.equal(continuation?.excelRow, 3);
    assert.equal(continuation?.parentExcelRow, 2);
    assert.equal(continuation?.parentSchoolName, 'Parent Offline School');
    assert.equal(continuation?.sessionStatus, 'Online');
    assert.equal(continuation?.decisionRequired, true);
    assert.equal(parentAssignment?.excelRow, 2);
    assert.equal(parentAssignment?.sessionStatus, 'Offline');
    assert.equal(continuationAssignment?.excelRow, 3);
    assert.equal(continuationAssignment?.sessionStatus, 'Online');
    assert.notEqual(parentAssignment?.groupId, continuationAssignment?.groupId);
  });

  test('matches tutors only by exact Tutor ID and reuses repeated IDs', () => {
    const rows = [
      schoolRow({
        '#': 1,
        'School Name': 'School A',
        Language: 'English',
        'Session status': 'Offline',
        '1st tuotr Name - ID': 'Exact Tutor T-3001',
        Status: 'Covered',
      }),
      schoolRow({
        '#': 2,
        'School Name': 'School B',
        Language: 'Arabic',
        'Session status': 'Online',
        '1st tuotr Name - ID': 'Exact Tutor T-3001',
        Status: 'Covered',
      }),
    ];
    const preview = buildImportDryRun(workbookBuffer(rows), 'synthetic.xlsx', EMPTY_BOARD);

    assert.equal(preview.tutors.length, 1);
    assert.equal(preview.tutors[0]?.id, 'T-3001');
    assert.equal(preview.candidates.filter((c) => c.matchedTutorId === 'T-3001').length, 2);
    assert.equal(preview.stats.fuzzyMatches, 0);
  });

  test('does not fuzzy-match unresolved names and leaves them unresolved', () => {
    const existing: BoardState = {
      ...EMPTY_BOARD,
      tutors: [
        {
          id: 'T-4001',
          name: 'Similar Name Tutor',
          language: 'EN',
          notes: '',
          status: 'active',
        } satisfies Tutor,
      ],
    };
    const rows = [
      schoolRow({
        '#': 1,
        'School Name': 'School A',
        Language: 'English',
        'Session status': 'Offline',
        '1st tuotr Name - ID': 'Similar Name',
        Status: 'Covered',
      }),
    ];
    const preview = buildImportDryRun(workbookBuffer(rows), 'synthetic.xlsx', existing);
    const candidate = preview.candidates[0];

    assert.equal(candidate?.extractedName, 'Similar Name');
    assert.equal(candidate?.matchedTutorId, null);
    assert.equal(candidate?.matchConfidence, 'unmatched');
    assert.equal(preview.unresolvedTutorNames.length, 1);
    assert.equal(preview.tutors.some((t) => t.name === 'Similar Name'), false);
  });

  test('reads Status from the Status column and leaves blank Status missing', () => {
    const rows = [
      schoolRow({
        '#': 1,
        'School Name': 'Covered School',
        Language: 'English',
        'Session status': 'Offline',
        Status: 'Covered',
      }),
      schoolRow({
        '#': 2,
        'School Name': 'Blank Status School',
        Language: 'Arabic',
        'Session status': 'Online',
        Status: '',
      }),
    ];
    const preview = buildImportDryRun(workbookBuffer(rows), 'synthetic.xlsx', EMPTY_BOARD);
    const covered = preview.schoolRecords.find((s) => s.excelRow === 2);
    const blank = preview.schoolRecords.find((s) => s.excelRow === 3);

    assert.equal(covered?.sessionStatus, 'Offline');
    assert.equal(covered?.sourceStatus, 'Covered');
    assert.equal(blank?.sessionStatus, 'Online');
    assert.equal(blank?.sourceStatus, '');
    assert.equal(blank?.statusMissing, true);
    assert.equal(preview.missingRequiredFields.some((f) => f.excelRow === 3 && f.field === 'status'), true);
  });

  test('does not default to replace-existing and requires explicit review before confirm', () => {
    assert.equal(IMPORT_REPLACE_EXISTING_DEFAULT, false);
    const preview = buildImportDryRun(workbookBuffer(numberedSchools(1)), 'synthetic.xlsx', EMPTY_BOARD);
    assert.equal(canConfirmImport(preview, false), false);
    assert.equal(preview.writePolicy.replaceExisting, false);
  });

  test('surfaces conflicting fields against existing local records', () => {
    const existingSchool: School = {
      id: 'SCH-EXISTING',
      name: 'School 1',
      language: 'English',
      sessionStatus: 'Offline',
      government: '',
      address: '',
      locationUrl: '',
      startDate: '',
      numStudents: 0,
      grades: 'G9',
      neededTutors: 1,
      educationOwner: '',
      pmComments: '',
      status: 'Covered',
    };
    const preview = buildImportDryRun(workbookBuffer(numberedSchools(1)), 'synthetic.xlsx', {
      ...EMPTY_BOARD,
      schools: [existingSchool],
    });

    assert.equal(preview.existingSchoolMatches.length, 1);
    assert.equal(preview.conflicts.some((c) => c.field === 'grades' && c.excelRow === 2), true);
    assert.equal(canConfirmImport(preview, true), false);
  });

  test('dry-run preview performs no writes to the provided board snapshot', () => {
    const snapshot: BoardState = {
      tutors: [{ id: 'T-1', name: 'Keep', language: 'EN', notes: '', status: 'active' }],
      schools: [],
      assignments: [],
      lastUpdated: '2026-01-01T00:00:00.000Z',
    };
    const before = JSON.stringify(snapshot);
    const preview = buildImportDryRun(workbookBuffer(numberedSchools(2)), 'synthetic.xlsx', snapshot);

    assert.equal(JSON.stringify(snapshot), before);
    assert.equal(preview.reconciliationScope, 'local-board-snapshot');
    assert.equal(preview.productionReconciled, false);
    assert.equal(preview.writePolicy.writes, false);
  });

  test('Book1 keeps 18 numbered schools, continuation rows 4 and 9, and six unresolved names', (t) => {
    const paths = [
      'C:/Users/COMPUMARTS/OneDrive/Desktop/Book1.xlsx',
      'C:/Users/COMPUMARTS/Desktop/Book1.xlsx',
    ];
    const path = paths.find((p) => existsSync(p));
    if (!path) {
      t.skip('Book1.xlsx not found');
      return;
    }
    const buf = readFileSync(path);
    const preview = buildImportDryRun(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), 'Book1.xlsx', EMPTY_BOARD);
    const unresolved = preview.unresolvedTutorNames.map((u) => `${u.excelRow}:${u.name}`).sort();

    assert.equal(preview.stats.sourceSchoolCount, 18);
    assert.equal(preview.stats.continuationRowCount, 2);
    assert.deepEqual(
      preview.continuations.map((c) => c.excelRow),
      [4, 9]
    );
    assert.equal(preview.continuations.find((c) => c.excelRow === 4)?.parentSchoolName, 'Royalty Language School');
    assert.equal(preview.continuations.find((c) => c.excelRow === 9)?.parentSchoolName, 'Royal Kings School');
    assert.equal(preview.continuations.find((c) => c.excelRow === 4)?.sessionStatus, 'Online');
    assert.equal(preview.continuations.find((c) => c.excelRow === 9)?.sessionStatus, 'Online');
    assert.equal(preview.stats.uniqueTutorIds, 30);
    assert.equal(preview.stats.populatedTutorSlots, 43);
    assert.deepEqual(unresolved, [
      '20:Mohamed Elsayed tohamy',
      '21:Alaa mostafa',
      '21:Ghadeer',
      '21:Radwa',
      '21:Somaya',
      '7:Kyrollos Essam',
    ]);
    assert.equal(preview.schoolRecords.find((s) => s.excelRow === 2)?.sourceStatus, 'Covered');
    assert.equal(preview.schoolRecords.find((s) => s.excelRow === 13)?.sourceStatus, '');
    assert.equal(preview.stats.fuzzyMatches, 0);
  });
});
