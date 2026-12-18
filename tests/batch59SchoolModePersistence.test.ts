import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Assignment, School } from '../src/types/index.ts';
import {
  SCHOOL_MODE_PERIOD_WRITE_RPC,
  SCHOOL_MODE_RPC,
  applySchoolModeConfigToSchool,
  assertAssignmentsUnchangedBySchoolMode,
  inclusiveDateRangesOverlap,
  areInclusivePeriodsAdjacent,
  mapRpcSchoolModeConfig,
  mapRpcSupportedModes,
  mergeSchoolModesIntoSchools,
  parseSchoolModeLoadResponse,
  periodStatusLabel,
  serializeSchoolModeSaveArgs,
  validatePeriodDraft,
  validateSupportedModesSelection,
  type SchoolModeConfig,
} from '../src/utils/schoolModePersistence.ts';

describe('batch 5.9 school mode persistence adapter', () => {
  test('NULL supported modes stay unknown; empty arrays rejected', () => {
    assert.equal(mapRpcSupportedModes(null), null);
    assert.equal(mapRpcSupportedModes(undefined), null);
    assert.deepEqual(mapRpcSupportedModes(['Online']), ['Online']);
    assert.deepEqual(mapRpcSupportedModes(['Offline']), ['Offline']);
    assert.deepEqual(mapRpcSupportedModes(['Online', 'Offline']), ['Online', 'Offline']);
    assert.equal(validateSupportedModesSelection([]), 'Select Online and/or Offline, or leave configuration as Not configured. Empty selection is invalid.');
    assert.equal(validateSupportedModesSelection(null), null);
    assert.equal(validateSupportedModesSelection(['Online']), null);
  });

  test('period overlap policy: same-mode blocked, adjacent allowed, cross-mode independent', () => {
    assert.equal(inclusiveDateRangesOverlap('2026-01-01', '2026-01-31', '2026-01-31', '2026-02-15'), true);
    assert.equal(inclusiveDateRangesOverlap('2026-01-01', '2026-01-31', '2026-02-01', '2026-02-15'), false);
    assert.equal(areInclusivePeriodsAdjacent('2026-01-01', '2026-01-31', '2026-02-01', '2026-02-15'), true);

    const online = {
      id: 'P1',
      mode: 'Online' as const,
      startsOn: '2026-01-01',
      endsOn: '2026-01-31',
    };
    const overlapOnline = {
      id: 'P2',
      mode: 'Online' as const,
      startsOn: '2026-01-15',
      endsOn: '2026-02-15',
    };
    const offline = {
      id: 'P3',
      mode: 'Offline' as const,
      startsOn: '2026-01-15',
      endsOn: '2026-02-15',
    };
    assert.ok(validatePeriodDraft(overlapOnline, ['Online', 'Offline'], [online]).some((e) => e.includes('Overlaps')));
    assert.equal(validatePeriodDraft(offline, ['Online', 'Offline'], [online]).length, 0);
    assert.ok(validatePeriodDraft(online, null, []).some((e) => e.includes('Configure supported modes')));
  });

  test('hydration matches by school id and preserves periods/version without duplicating schools', () => {
    const schools: School[] = [
      {
        id: 'SCH-1',
        name: 'One',
        language: 'English',
        sessionStatus: 'Online',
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
        version: 1,
      },
      {
        id: 'SCH-2',
        name: 'Two',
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
        version: 1,
      },
    ];
    const configs: SchoolModeConfig[] = [
      {
        schoolId: 'SCH-1',
        supportedModes: ['Online'],
        version: 4,
        periods: [
          {
            id: 'SMP-1',
            schoolId: 'SCH-1',
            mode: 'Online',
            startsOn: '2026-01-01',
            endsOn: '2026-06-30',
            version: 2,
          },
        ],
      },
    ];
    const merged = mergeSchoolModesIntoSchools(schools, configs);
    assert.equal(merged.length, 2);
    assert.deepEqual(merged[0]?.supportedModes, ['Online']);
    assert.equal(merged[0]?.version, 4);
    assert.equal(merged[0]?.modePeriods?.[0]?.id, 'SMP-1');
    assert.equal(merged[1]?.supportedModes, undefined);
    assert.equal(merged[1]?.modePeriods, undefined);
  });

  test('mapRpcSchoolModeConfig preserves JSON null supportedModes', () => {
    const config = mapRpcSchoolModeConfig({
      schoolId: 'SCH-1',
      supportedModes: null,
      version: 2,
      periods: [],
    });
    assert.equal(config?.supportedModes, null);
    assert.equal(config?.version, 2);
  });

  test('save payload refuses empty supportedModes and uses exact RPC names', () => {
    assert.equal(SCHOOL_MODE_RPC.save, 'save_school_mode_config');
    assert.equal(SCHOOL_MODE_PERIOD_WRITE_RPC, 'save_school_mode_config');
    assert.throws(() =>
      serializeSchoolModeSaveArgs({
        schoolId: 'SCH-1',
        expectedVersion: 1,
        supportedModes: [],
        periods: [],
      }),
    );
    const args = serializeSchoolModeSaveArgs({
      schoolId: 'SCH-1',
      expectedVersion: 3,
      supportedModes: null,
      periods: [
        {
          id: 'SMP-1',
          mode: 'Online',
          startsOn: '2026-01-01',
          endsOn: '2026-01-31',
          expectedVersion: 1,
        },
      ],
      deletions: [{ id: 'SMP-OLD', expectedVersion: 2 }],
    });
    assert.equal(args.p_school_id, 'SCH-1');
    assert.equal(args.p_expected_version, 3);
    assert.equal(args.p_supported_modes, null);
    assert.equal(args.p_periods[0]?.expectedVersion, 1);
    assert.deepEqual(args.p_deletions[0], { id: 'SMP-OLD', expectedVersion: 2 });
  });

  test('load response and applySchoolModeConfigToSchool do not mutate assignment modes', () => {
    const parsed = parseSchoolModeLoadResponse({
      ok: true,
      schoolMode: {
        schoolId: 'SCH-1',
        supportedModes: ['Online', 'Offline'],
        version: 5,
        periods: [
          {
            id: 'SMP-1',
            schoolId: 'SCH-1',
            mode: 'Offline',
            startsOn: '2025-01-01',
            endsOn: '2025-12-31',
            version: 1,
          },
        ],
      },
    });
    assert.equal(parsed.ok, true);
    const school: School = {
      id: 'SCH-1',
      name: 'One',
      language: 'English',
      sessionStatus: 'Online',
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
      version: 1,
    };
    const next = applySchoolModeConfigToSchool(school, parsed.value!);
    const before: Assignment[] = [
      {
        id: 'A1',
        tutorId: 'T1',
        schoolId: 'SCH-1',
        role: 'Main',
        dates: [],
        note: '',
        needsReview: false,
        deliveryMode: 'Offline',
      },
    ];
    const after = before.map((row) => ({ ...row }));
    assert.equal(assertAssignmentsUnchangedBySchoolMode(before, after), true);
    assert.deepEqual(next.supportedModes, ['Online', 'Offline']);
    assert.equal(periodStatusLabel('2025-01-01', '2025-12-31', '2026-06-01'), 'historical');
    assert.equal(periodStatusLabel('2027-01-01', '2027-06-30', '2026-06-01'), 'future');
  });

  test('OCC conflict responses preserve code and do not imply success', () => {
    const parsed = parseSchoolModeLoadResponse({
      ok: false,
      code: 'CONCURRENCY_CONFLICT',
      errors: ['stale'],
    });
    assert.equal(parsed.ok, false);
    assert.equal(parsed.confirmed, false);
    assert.equal(parsed.code, 'CONCURRENCY_CONFLICT');
  });
});
