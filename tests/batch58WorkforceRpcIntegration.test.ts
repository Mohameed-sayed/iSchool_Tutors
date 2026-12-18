import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import type { BoardState, TutorSchedule } from '../src/types/index.ts';
import {
  SCHOOL_MODE_PERIOD_WRITE_RPC,
  WORKFORCE_RPC,
  applyServerVersionsAfterSave,
  buildCombinedWorkforceSaveArgs,
  classifyWorkforceFailure,
  hydrateBoardWithWorkforce,
  mapRpcScheduleToTutorSchedule,
  mergeRemoteWorkforcePreservingUnsavedEdits,
  parseWorkforceLoadResponse,
  rpcLoadWorkforceConfig,
  rpcSaveTutorWorkforceConfig,
  mapRpcVacationToVacationPeriod,
  serializeScheduleRpcPayload,
  serializeVacationRpcItem,
  workforceAdapterUsesRpcOnly,
  workforceFailureMessage,
  type WorkforceRpcClient,
} from '../src/utils/workforcePersistence.ts';
import { retainLocalSessionWorkforce } from '../src/utils/localScheduleFixture.ts';

const TODAY = '2026-12-17';

function mockClient(handler: (fn: string, args?: Record<string, unknown>) => { data: unknown; error: { message?: string } | null }): WorkforceRpcClient {
  return {
    rpc(fn, args) {
      return Promise.resolve(handler(fn, args));
    },
  };
}

describe('batch 5.8 workforce RPC integration', () => {
  test('load maps empty config and preserves restDays omit vs explicit []', () => {
    const empty = parseWorkforceLoadResponse({
      ok: true,
      schedules: [],
      vacations: [],
      exceptions: [],
    });
    assert.equal(empty.ok, true);
    assert.deepEqual(empty.value, { schedules: [], vacations: [], exceptions: [] });

    const missingRest = mapRpcScheduleToTutorSchedule({
      id: 'SCH1',
      tutorId: 'T1',
      employmentType: 'Full Time',
      effectiveFrom: TODAY,
      workingDays: [],
      version: 1,
    });
    assert.equal(missingRest && 'restDays' in missingRest, false);

    const explicitEmpty = mapRpcScheduleToTutorSchedule({
      id: 'SCH1',
      tutorId: 'T1',
      employmentType: 'Full Time',
      effectiveFrom: TODAY,
      workingDays: [],
      restDays: [],
      version: 1,
    });
    assert.deepEqual(explicitEmpty?.restDays, []);
  });

  test('serialize schedule omits restDays when missing and includes expected version', () => {
    const schedule: TutorSchedule = {
      id: 'SCH1',
      tutorId: 'T1',
      employmentType: 'Part Time',
      effectiveFrom: TODAY,
      workingDays: [{ weekday: 'Mon', startTime: '09:00', endTime: '12:00' }],
      version: 3,
    };
    const args = serializeScheduleRpcPayload(schedule);
    assert.equal('restDays' in args.p_schedule, false);
    assert.equal(args.p_expected_version, 3);
    assert.deepEqual(
      serializeScheduleRpcPayload({ ...schedule, restDays: [] }).p_schedule.restDays,
      [],
    );
  });

  test('combined save args include deletions with expectedVersion', () => {
    const built = buildCombinedWorkforceSaveArgs({
      schedule: {
        id: 'SCH1',
        tutorId: 'T1',
        employmentType: 'Full Time',
        effectiveFrom: TODAY,
        workingDays: [],
        restDays: ['Fri'],
        version: 2,
      },
      vacations: [{ id: 'V1', tutorId: 'T1', startsOn: TODAY, endsOn: TODAY, kind: 'full_day', version: 1 }],
      exceptions: [],
      previousVacations: [
        { id: 'V1', tutorId: 'T1', startsOn: TODAY, endsOn: TODAY, kind: 'full_day', version: 1 },
        { id: 'V2', tutorId: 'T1', startsOn: '2026-12-20', endsOn: '2026-12-21', kind: 'full_day', version: 4 },
      ],
      previousExceptions: [{ id: 'E1', tutorId: 'T1', onDate: TODAY, kind: 'unavailable', version: 1 }],
    });
    assert.equal(built.ok, true);
    assert.deepEqual(built.value?.p_vacation_deletions, [{ id: 'V2', expectedVersion: 4 }]);
    assert.deepEqual(built.value?.p_exception_deletions, [{ id: 'E1', expectedVersion: 1 }]);
    assert.equal(built.value?.p_vacations[0]?.expectedVersion, 1);
    assert.equal(built.value?.p_expected_version, 2);
  });

  test('hydration merges by tutor id and keeps dirty local edits', () => {
    const board: BoardState = {
      tutors: [{ id: 'T1', name: 'One', language: 'EN', status: 'active' }],
      schools: [],
      assignments: [],
      lastUpdated: TODAY,
      schedules: [
        {
          id: 'SCH-LOCAL',
          tutorId: 'T1',
          employmentType: 'Part Time',
          effectiveFrom: TODAY,
          workingDays: [],
          restDays: ['Sat'],
          version: 9,
        },
      ],
      vacations: [],
      scheduleExceptions: [],
    };
    const remote = {
      schedules: [
        {
          id: 'SCH-REMOTE',
          tutorId: 'T1',
          employmentType: 'Full Time' as const,
          effectiveFrom: TODAY,
          workingDays: [],
          version: 1,
        },
        {
          id: 'SCH-T2',
          tutorId: 'T2',
          employmentType: 'Full Time' as const,
          effectiveFrom: TODAY,
          workingDays: [],
          restDays: [],
          version: 1,
        },
      ],
      vacations: [],
      exceptions: [],
    };

    const hydrated = hydrateBoardWithWorkforce(board, remote);
    assert.equal(hydrated.schedules?.length, 2);
    assert.equal(hydrated.schedules?.find((row) => row.tutorId === 'T2')?.restDays?.length, 0);
    assert.equal(hydrated.schedules?.find((row) => row.tutorId === 'T1')?.id, 'SCH-REMOTE');

    const merged = mergeRemoteWorkforcePreservingUnsavedEdits(board, remote, ['T1']);
    assert.equal(merged.schedules?.find((row) => row.tutorId === 'T1')?.id, 'SCH-LOCAL');
    assert.equal(merged.schedules?.find((row) => row.tutorId === 'T2')?.id, 'SCH-T2');
  });

  test('rpc load and save use verified RPC names and normalize errors', async () => {
    const loadClient = mockClient((fn) => {
      assert.equal(fn, WORKFORCE_RPC.load);
      return {
        data: {
          ok: true,
          schedules: [
            {
              id: 'SCH1',
              tutorId: 'T1',
              employmentType: 'Full Time',
              effectiveFrom: TODAY,
              workingDays: [],
              version: 1,
            },
          ],
          vacations: [],
          exceptions: [],
        },
        error: null,
      };
    });
    const loaded = await rpcLoadWorkforceConfig(loadClient);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.value?.schedules[0]?.id, 'SCH1');
    assert.equal(loaded.value?.schedules[0] && 'restDays' in loaded.value.schedules[0], false);

    const unauthorized = await rpcLoadWorkforceConfig(
      mockClient(() => ({ data: { ok: false, code: 'UNAUTHORIZED', errors: ['Admin access required.'] }, error: null })),
    );
    assert.equal(unauthorized.code, 'UNAUTHORIZED');
    assert.equal(classifyWorkforceFailure(unauthorized.code), 'authorization');

    let capturedArgs: Record<string, unknown> | undefined;
    const saveClient = mockClient((fn, args) => {
      assert.equal(fn, WORKFORCE_RPC.saveCombined);
      capturedArgs = args;
      return {
        data: {
          ok: true,
          schedule: { ok: true, id: 'SCH1', version: 2 },
          vacations: { ok: true },
          exceptions: { ok: true },
        },
        error: null,
      };
    });
    const saved = await rpcSaveTutorWorkforceConfig(saveClient, {
      schedule: {
        id: 'SCH1',
        tutorId: 'T1',
        employmentType: 'Full Time',
        effectiveFrom: TODAY,
        workingDays: [{ weekday: 'Mon', startTime: '09:00', endTime: '12:00' }],
        restDays: [],
        version: 1,
      },
      vacations: [],
      exceptions: [],
      previousVacations: [],
      previousExceptions: [],
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.confirmed, true);
    assert.equal(saved.value?.schedule.version, 2);
    assert.equal(capturedArgs?.p_expected_version, 1);
    assert.deepEqual(capturedArgs?.p_vacation_deletions, []);
  });

  test('OCC and validation failures never confirm success or advance versions blindly', async () => {
    const conflict = await rpcSaveTutorWorkforceConfig(
      mockClient(() => ({
        data: {
          ok: false,
          code: 'CONCURRENCY_CONFLICT',
          operation: 'schedule',
          rolledBack: true,
          errors: ['This schedule was updated by another Admin. Reload and reconcile.'],
        },
        error: null,
      })),
      {
        schedule: {
          id: 'SCH1',
          tutorId: 'T1',
          employmentType: 'Full Time',
          effectiveFrom: TODAY,
          workingDays: [],
          version: 1,
        },
        vacations: [],
        exceptions: [],
        previousVacations: [],
        previousExceptions: [],
      },
    );
    assert.equal(conflict.ok, false);
    assert.equal(conflict.confirmed, false);
    assert.equal(conflict.code, 'CONCURRENCY_CONFLICT');
    assert.match(workforceFailureMessage(conflict), /Another Admin updated/);

    const invalid = await rpcSaveTutorWorkforceConfig(
      mockClient(() => ({
        data: { ok: false, code: 'VALIDATION', rolledBack: true, errors: ['Effective from must be an ISO date.'] },
        error: null,
      })),
      {
        schedule: {
          id: 'SCH1',
          tutorId: 'T1',
          employmentType: 'Full Time',
          effectiveFrom: 'bad',
          workingDays: [],
        },
        vacations: [],
        exceptions: [],
        previousVacations: [],
        previousExceptions: [],
      },
    );
    assert.equal(invalid.code, 'VALIDATION');
    assert.equal(invalid.rolledBack, true);

    const network = await rpcSaveTutorWorkforceConfig(
      mockClient(() => ({ data: null, error: { message: 'Failed to fetch' } })),
      {
        schedule: {
          id: 'SCH1',
          tutorId: 'T1',
          employmentType: 'Full Time',
          effectiveFrom: TODAY,
          workingDays: [],
        },
        vacations: [],
        exceptions: [],
        previousVacations: [],
        previousExceptions: [],
      },
    );
    assert.equal(network.code, 'NETWORK');
    assert.equal(classifyWorkforceFailure(network.code), 'network');
  });

  test('server version application only runs after confirmed success payloads', () => {
    const applied = applyServerVersionsAfterSave(
      {
        schedule: {
          id: 'SCH1',
          tutorId: 'T1',
          employmentType: 'Full Time',
          effectiveFrom: TODAY,
          workingDays: [],
          version: 1,
        },
        vacations: [{ id: 'V1', tutorId: 'T1', startsOn: TODAY, endsOn: TODAY, kind: 'full_day', version: 3 }],
        exceptions: [{ id: 'E1', tutorId: 'T1', onDate: TODAY, kind: 'unavailable' }],
      },
      { ok: true, schedule: { ok: true, id: 'SCH1', version: 2 } },
    );
    assert.equal(applied.schedule.version, 2);
    assert.equal(applied.vacations[0]?.version, 4);
    assert.equal(applied.exceptions[0]?.version, 1);
  });

  test('vacation reason round-trips and LOCAL fixture workforce survives remote hydrate', () => {
    const mapped = mapRpcVacationToVacationPeriod({
      id: 'V1',
      tutorId: 'T1',
      startsOn: TODAY,
      endsOn: TODAY,
      kind: 'full_day',
      reason: 'BATCH reason',
      version: 2,
    });
    assert.equal(mapped?.reason, 'BATCH reason');
    assert.equal(serializeVacationRpcItem(mapped!).reason, 'BATCH reason');

    const previous: BoardState = {
      tutors: [],
      schools: [],
      assignments: [],
      lastUpdated: TODAY,
      schedules: [
        {
          id: 'SCHD-LOCAL-FT-REST',
          tutorId: 'LOCAL-FT-REST',
          employmentType: 'Full Time',
          effectiveFrom: TODAY,
          workingDays: [],
          restDays: ['Fri'],
        },
      ],
      vacations: [],
      scheduleExceptions: [],
    };
    const merged = retainLocalSessionWorkforce(
      {
        ...previous,
        schedules: [
          {
            id: 'SCH-REMOTE',
            tutorId: 'T1',
            employmentType: 'Full Time',
            effectiveFrom: TODAY,
            workingDays: [],
            version: 1,
          },
        ],
      },
      previous,
    );
    assert.equal(merged.schedules?.some((row) => row.id === 'SCHD-LOCAL-FT-REST'), true);
    assert.equal(merged.schedules?.some((row) => row.id === 'SCH-REMOTE'), true);
  });

  test('security: adapter uses RPCs only; no school mode write RPC; editor does not import adapter', () => {
    const source = readFileSync(new URL('../src/utils/workforcePersistence.ts', import.meta.url), 'utf8');
    assert.equal(workforceAdapterUsesRpcOnly(source), true);
    assert.equal(SCHOOL_MODE_PERIOD_WRITE_RPC, 'save_school_mode_config');
    assert.match(source, /load_workforce_config/);
    assert.match(source, /save_tutor_workforce_config/);
    assert.doesNotMatch(source, /\.from\(\s*['"]tutor_schedules['"]/);

    const boardStore = readFileSync(new URL('../src/hooks/useBoardStore.ts', import.meta.url), 'utf8');
    assert.match(boardStore, /rpcLoadWorkforceConfig/);
    assert.match(boardStore, /rpcSaveTutorWorkforceConfig/);
    assert.doesNotMatch(boardStore, /\.from\(\s*['"]tutor_schedules['"]/);

    const editor = readFileSync(new URL('../src/components/TutorScheduleEditor.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(editor, /workforcePersistence/);
    assert.match(editor, /Concurrency conflict/);
    assert.match(editor, /Saving…/);
  });
});
