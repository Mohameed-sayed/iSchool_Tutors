import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ScheduleException, Tutor, TutorSchedule, VacationPeriod } from '../src/types/index.ts';
import { recommendTutors } from '../src/utils/recommendationEngine.ts';
import {
  draftFromSchedule,
  scheduleFromDraft,
  validateScheduleDraft,
} from '../src/utils/tutorScheduleConfig.ts';
import {
  mapRpcExceptionToScheduleException,
  mapRpcVacationToVacationPeriod,
  resolveConfirmedWorkforceAfterSave,
  serializeExceptionRpcItem,
  serializeScheduleRpcPayload,
  serializeVacationRpcItem,
  type PersistenceResult,
} from '../src/utils/workforcePersistence.ts';
import {
  interpretWorkforceSaveUiOutcome,
  normalizeOptionalReason,
} from '../src/utils/workforceSaveUi.ts';

const TODAY = '2026-12-18';

function tutor(partial?: Partial<Tutor>): Tutor {
  return {
    id: 'T-582',
    name: 'Hardening Tutor',
    language: 'EN',
    notes: '',
    status: 'active',
    employmentType: 'Part Time',
    ...partial,
  };
}

function baseSchedule(partial?: Partial<TutorSchedule>): TutorSchedule {
  return {
    id: 'SCHD-T-582',
    tutorId: 'T-582',
    employmentType: 'Part Time',
    effectiveFrom: '2026-01-15',
    workingDays: [{ weekday: 'Mon', startTime: '09:00', endTime: '12:00' }],
    restDays: ['Fri'],
    version: 2,
    ...partial,
  };
}

describe('batch 5.8.2 workforce UI hardening', () => {
  describe('post-save outcome interpretation', () => {
    test('confirmed RPC success is success even with secondary warnings', () => {
      const outcome = interpretWorkforceSaveUiOutcome({
        ok: true,
        confirmed: true,
        errors: [],
        warnings: ['reload failed'],
        value: {
          schedule: baseSchedule(),
          vacations: [],
          exceptions: [],
        },
      });
      assert.equal(outcome.kind, 'success');
      assert.match(outcome.message ?? '', /saved to the database/i);
      assert.equal(outcome.error, null);
      assert.equal(outcome.warning, 'reload failed');
      assert.equal(outcome.clearDirty, true);
    });

    test('RPC rejection remains a failure and keeps dirty state', () => {
      const outcome = interpretWorkforceSaveUiOutcome({
        ok: false,
        confirmed: false,
        code: 'NETWORK',
        errors: ['network down'],
      });
      assert.equal(outcome.kind, 'failure');
      assert.equal(outcome.error, 'network down');
      assert.equal(outcome.clearDirty, false);
    });

    test('invalid / unexpected failure keeps edits', () => {
      const outcome = interpretWorkforceSaveUiOutcome({
        ok: false,
        confirmed: false,
        code: 'UNEXPECTED',
        errors: [],
      });
      assert.equal(outcome.kind, 'failure');
      assert.match(outcome.error ?? '', /failed/i);
      assert.equal(outcome.clearDirty, false);
    });

    test('OCC conflict preserves unsaved edits', () => {
      const outcome = interpretWorkforceSaveUiOutcome({
        ok: false,
        confirmed: false,
        code: 'CONCURRENCY_CONFLICT',
        errors: ['conflict'],
      });
      assert.equal(outcome.kind, 'conflict');
      assert.equal(outcome.clearDirty, false);
      assert.match(outcome.error ?? '', /unsaved edits are still here/i);
    });

    test('duplicate in-flight style validation failure does not clear dirty', () => {
      const outcome = interpretWorkforceSaveUiOutcome({
        ok: false,
        confirmed: false,
        code: 'VALIDATION',
        errors: ['A save is already in progress for this tutor.'],
      });
      assert.equal(outcome.kind, 'failure');
      assert.equal(outcome.clearDirty, false);
    });
  });

  describe('post-commit reload isolation', () => {
    test('reload failure keeps committed rows and emits warning — never a failed save', () => {
      const committed = {
        schedule: baseSchedule({ version: 3 }),
        vacations: [
          {
            id: 'VAC-1',
            tutorId: 'T-582',
            startsOn: '2026-12-28',
            endsOn: '2026-12-29',
            kind: 'full_day' as const,
            reason: 'holiday',
            version: 1,
          },
        ],
        exceptions: [] as ScheduleException[],
      };
      const resolved = resolveConfirmedWorkforceAfterSave({
        tutorId: 'T-582',
        scheduleId: committed.schedule.id,
        committed,
        reloaded: { ok: false, confirmed: false, code: 'NETWORK', errors: ['boom'] },
        reloadErrorMessage: 'boom',
      });
      assert.equal(resolved.confirmed.schedule.version, 3);
      assert.equal(resolved.confirmed.vacations[0]?.reason, 'holiday');
      assert.equal(resolved.warnings.length, 1);
      assert.match(resolved.warnings[0]!, /boom|saved/i);

      const ui = interpretWorkforceSaveUiOutcome({
        ok: true,
        confirmed: true,
        errors: [],
        value: resolved.confirmed,
        warnings: resolved.warnings,
      });
      assert.equal(ui.kind, 'success');
      assert.equal(ui.error, null);
      assert.ok(ui.warning);
    });

    test('successful reload replaces committed rows with authoritative versions', () => {
      const committed = {
        schedule: baseSchedule({ version: 3 }),
        vacations: [] as VacationPeriod[],
        exceptions: [] as ScheduleException[],
      };
      const resolved = resolveConfirmedWorkforceAfterSave({
        tutorId: 'T-582',
        scheduleId: committed.schedule.id,
        committed,
        reloaded: {
          ok: true,
          confirmed: true,
          errors: [],
          value: {
            schedules: [baseSchedule({ version: 4, effectiveFrom: '2026-02-01' })],
            vacations: [
              {
                id: 'VAC-2',
                tutorId: 'T-582',
                startsOn: '2026-12-28',
                endsOn: '2026-12-29',
                kind: 'full_day',
                reason: 'from-server',
                version: 2,
              },
            ],
            exceptions: [],
          },
        },
      });
      assert.equal(resolved.confirmed.schedule.version, 4);
      assert.equal(resolved.confirmed.schedule.effectiveFrom, '2026-02-01');
      assert.equal(resolved.confirmed.vacations[0]?.reason, 'from-server');
      assert.deepEqual(resolved.warnings, []);
    });

    test('instrumentation-style throw after commit must not invent a second write cue', () => {
      // Simulates: RPC already confirmed in-memory; secondary processing throws.
      // UI outcome for the confirmed result remains success — callers must not re-save.
      const confirmedResult: PersistenceResult<{
        schedule: TutorSchedule;
        vacations: VacationPeriod[];
        exceptions: ScheduleException[];
      }> = {
        ok: true,
        confirmed: true,
        errors: [],
        value: { schedule: baseSchedule(), vacations: [], exceptions: [] },
        warnings: ['TypeError: instrumentation map is not a function'],
      };
      const first = interpretWorkforceSaveUiOutcome(confirmedResult);
      assert.equal(first.kind, 'success');
      assert.equal(first.clearDirty, true);
      // A second interpretation of the same confirmed result still must not look like failure.
      const second = interpretWorkforceSaveUiOutcome(confirmedResult);
      assert.equal(second.kind, 'success');
      assert.equal(second.error, null);
    });
  });

  describe('effectiveFrom date-only behavior', () => {
    test('new schedule draft defaults to today', () => {
      const draft = draftFromSchedule(null, tutor(), TODAY);
      assert.equal(draft.effectiveFrom, TODAY);
      assert.equal(validateScheduleDraft(draft).ok, true);
    });

    test('existing effectiveFrom is preserved on ordinary edit', () => {
      const existing = baseSchedule({ effectiveFrom: '2025-06-01' });
      const draft = draftFromSchedule(existing, tutor(), TODAY);
      assert.equal(draft.effectiveFrom, '2025-06-01');
      draft.workingDays = [{ weekday: 'Tue', startTime: '10:00', endTime: '13:00' }];
      const next = scheduleFromDraft('T-582', draft, existing);
      assert.equal(next.effectiveFrom, '2025-06-01');
      assert.equal(next.version, 2);
    });

    test('Admin-selected effectiveFrom round-trips through serialize', () => {
      const draft = draftFromSchedule(null, tutor(), TODAY);
      draft.effectiveFrom = '2026-12-31';
      draft.restDays = ['Fri'];
      draft.workingDays = [{ weekday: 'Mon', startTime: '09:00', endTime: '12:00' }];
      const schedule = scheduleFromDraft('T-582', draft, null);
      const payload = serializeScheduleRpcPayload(schedule);
      assert.equal(payload.p_schedule.effectiveFrom, '2026-12-31');
      assert.equal(payload.p_expected_version, null);
    });

    test('month and year boundary date-only strings stay stable', () => {
      for (const date of ['2026-01-01', '2026-12-31', '2027-01-01', '2024-02-29']) {
        const schedule = scheduleFromDraft(
          'T-582',
          {
            employmentType: 'Full Time',
            restDays: [],
            workingDays: [],
            effectiveFrom: date,
          },
          null,
        );
        assert.equal(schedule.effectiveFrom, date);
        assert.equal(serializeScheduleRpcPayload(schedule).p_schedule.effectiveFrom, date);
      }
    });

    test('invalid effectiveFrom is rejected before save', () => {
      const draft = draftFromSchedule(null, tutor(), TODAY);
      draft.effectiveFrom = '18/12/2026';
      assert.equal(validateScheduleDraft(draft).ok, false);
      assert.match(validateScheduleDraft(draft).errors[0] ?? '', /ISO date/i);
    });
  });

  describe('reason fields', () => {
    test('normalizeOptionalReason trims and clears blanks to undefined (SQL NULL)', () => {
      assert.equal(normalizeOptionalReason('  note  '), 'note');
      assert.equal(normalizeOptionalReason('   '), undefined);
      assert.equal(normalizeOptionalReason(''), undefined);
      assert.equal(normalizeOptionalReason(null), undefined);
    });

    test('vacation and exception reasons serialize, clear, and remap', () => {
      const vacation: VacationPeriod = {
        id: 'VAC-1',
        tutorId: 'T-582',
        startsOn: '2026-12-28',
        endsOn: '2026-12-29',
        kind: 'full_day',
        reason: 'E2E vacation',
        version: 1,
      };
      const exception: ScheduleException = {
        id: 'EX-1',
        tutorId: 'T-582',
        onDate: '2026-12-30',
        kind: 'unavailable',
        reason: 'E2E exception',
        version: 1,
      };
      assert.equal(serializeVacationRpcItem(vacation).reason, 'E2E vacation');
      assert.equal(serializeExceptionRpcItem(exception).reason, 'E2E exception');

      const clearedVac = serializeVacationRpcItem({ ...vacation, reason: undefined });
      assert.equal(clearedVac.reason, '');
      const clearedExc = serializeExceptionRpcItem({ ...exception, reason: normalizeOptionalReason('') });
      assert.equal(clearedExc.reason, '');

      assert.equal(
        mapRpcVacationToVacationPeriod({
          id: 'VAC-1',
          tutorId: 'T-582',
          startsOn: '2026-12-28',
          endsOn: '2026-12-29',
          kind: 'full_day',
          reason: 'kept',
          version: 2,
        })?.reason,
        'kept',
      );
      assert.equal(
        mapRpcExceptionToScheduleException({
          id: 'EX-1',
          tutorId: 'T-582',
          onDate: '2026-12-30',
          kind: 'unavailable',
          reason: null,
          version: 2,
        })?.reason,
        undefined,
      );
    });

    test('unrelated schedule edit keeps vacation reason in draft objects', () => {
      const vacations: VacationPeriod[] = [
        {
          id: 'VAC-1',
          tutorId: 'T-582',
          startsOn: '2026-12-28',
          endsOn: '2026-12-29',
          kind: 'full_day',
          reason: 'keep-me',
          version: 1,
        },
      ];
      const schedule = scheduleFromDraft(
        'T-582',
        {
          employmentType: 'Part Time',
          restDays: ['Fri'],
          workingDays: [{ weekday: 'Wed', startTime: '11:00', endTime: '14:00' }],
          effectiveFrom: '2026-12-20',
        },
        baseSchedule(),
      );
      assert.equal(vacations[0]?.reason, 'keep-me');
      assert.equal(serializeVacationRpcItem(vacations[0]!).reason, 'keep-me');
      assert.equal(schedule.effectiveFrom, '2026-12-20');
    });
  });

  describe('tutor status (existing Tutors UI workflow)', () => {
    test('inactive tutors are hard-blocked by recommendations without Workforce writes', () => {
      const inactive = tutor({ id: 'T-OUT', status: 'out', employmentType: 'Full Time' });
      const result = recommendTutors({
        tutors: [inactive],
        schools: [
          {
            id: 'SCH-1',
            name: 'School',
            language: 'English',
            sessionStatus: 'Offline',
            supportedModes: ['Offline'],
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
          },
        ],
        assignments: [],
        schedules: [
          {
            id: 'SCHD-T-OUT',
            tutorId: 'T-OUT',
            employmentType: 'Full Time',
            effectiveFrom: '2026-09-01',
            workingDays: [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00' }],
          },
        ],
        vacations: [],
        exceptions: [],
        proposal: {
          schoolId: 'SCH-1',
          deliveryMode: 'Offline',
          sessionDate: '2026-09-06',
          startTime: '09:00',
          endTime: '11:00',
          sessionKind: 'Permanent',
        },
        asOfDate: '2026-09-06',
      });
      assert.equal(result.valid, true, result.inputErrors.map((item) => item.message).join('; '));
      assert.equal(result.ineligible[0]?.tutorId, 'T-OUT');
      assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
      assert.ok(result.ineligible[0]?.hardBlockers.some((item) => item.code === 'TUTOR_INACTIVE'));
    });
  });
});
