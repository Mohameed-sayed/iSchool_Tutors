import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type {
  Assignment,
  School,
  Tutor,
  TutorSchedule,
  VacationPeriod,
} from '../src/types/index.ts';
import {
  recommendTutors,
  type ProposedAssignment,
  type RecommendationEngineInput,
} from '../src/utils/recommendationEngine.ts';

const SUN = '2026-09-06';
const MON = '2026-09-07';

function tutor(id: string, extras: Partial<Tutor> = {}): Tutor {
  return {
    id,
    name: extras.name ?? id,
    language: extras.language ?? 'EN',
    notes: '',
    status: extras.status ?? 'active',
    employmentType: extras.employmentType ?? 'Full Time',
    ...extras,
  };
}

function school(partial: Partial<School> = {}): School {
  return {
    id: 'SCH-1',
    name: 'Synthetic School',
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
    ...partial,
  };
}

function schedule(tutorId: string, workingDays: TutorSchedule['workingDays'], employmentType: TutorSchedule['employmentType'] = 'Full Time'): TutorSchedule {
  return {
    id: `SCHD-${tutorId}`,
    tutorId,
    employmentType,
    effectiveFrom: '2026-09-01',
    workingDays,
  };
}

function ftDays(days: Array<TutorSchedule['workingDays'][number]['weekday']> = ['Sun']): TutorSchedule['workingDays'] {
  return days.map((weekday) => ({ weekday, startTime: '09:00', endTime: '17:00' }));
}

function assignment(partial: Partial<Assignment> & Pick<Assignment, 'id' | 'tutorId'>): Assignment {
  return {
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

function proposal(partial: Partial<ProposedAssignment> = {}): ProposedAssignment {
  return {
    schoolId: 'SCH-1',
    deliveryMode: 'Offline',
    sessionDate: SUN,
    startTime: '09:00',
    endTime: '11:00',
    sessionKind: 'Permanent',
    ...partial,
  };
}

function input(partial: Partial<RecommendationEngineInput> = {}): RecommendationEngineInput {
  return {
    proposal: proposal(),
    tutors: [tutor('T-FT')],
    schools: [school()],
    assignments: [],
    schedules: [schedule('T-FT', ftDays())],
    vacations: [],
    exceptions: [],
    asOfDate: SUN,
    ...partial,
  };
}

function codes(result: ReturnType<typeof recommendTutors>, tutorId: string): string[] {
  const row = result.tutors.find((item) => item.tutorId === tutorId);
  return [
    ...(row?.hardBlockers ?? []),
    ...(row?.warnings ?? []),
    ...(row?.unknownReasons ?? []),
    ...(row?.positiveReasons ?? []),
  ].map((item) => item.code);
}

describe('smart tutor assignment recommendation engine', () => {
  test('1. fully eligible tutor is recommended', () => {
    const result = recommendTutors(input());
    assert.equal(result.valid, true);
    assert.equal(result.advisoryOnly, true);
    assert.equal(result.recommended[0]?.tutorId, 'T-FT');
    assert.equal(result.recommended[0]?.eligibility, 'ELIGIBLE');
    assert.equal(result.recommended[0]?.recommendation, 'RECOMMENDED');
    assert.ok(codes(result, 'T-FT').includes('MATCHED_DELIVERY_MODE'));
    assert.equal(codes(result, 'T-FT').includes('MODE_SUITABILITY_UNKNOWN'), false);
    assert.ok(codes(result, 'T-FT').includes('SUFFICIENT_WORKING_CAPACITY'));
    assert.equal(result.recommended[0]?.remainingWorkingMinutes, 480);
    assert.equal(result.recommended[0]?.occupancyBefore, 0);
    assert.equal(result.recommended[0]?.occupancyAfter, (120 / 480) * 100);
  });

  test('2. inactive tutor is ineligible', () => {
    const result = recommendTutors(input({ tutors: [tutor('T-OUT', { status: 'out' })], schedules: [schedule('T-OUT', ftDays())] }));
    assert.equal(result.ineligible[0]?.tutorId, 'T-OUT');
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-OUT').includes('TUTOR_INACTIVE'));
    assert.equal(result.recommended.length, 0);
  });

  test('3. employment type mismatch is ineligible', () => {
    const result = recommendTutors(input({ proposal: proposal({ employmentType: 'Part Time' }) }));
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('EMPLOYMENT_TYPE_MISMATCH'));
  });

  test('4. delivery mode mismatch is ineligible', () => {
    const result = recommendTutors(input({ proposal: proposal({ deliveryMode: 'Online' }) }));
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('SCHOOL_MODE_MISMATCH'));
  });

  test('5. missing school keeps school-mode support UNKNOWN without treating tutor suitability as UNKNOWN', () => {
    const result = recommendTutors(input({ schools: [] }));
    assert.equal(result.insufficientInformation[0]?.eligibility, 'UNKNOWN');
    assert.ok(codes(result, 'T-FT').includes('SCHOOL_RECORD_MISSING'));
    assert.equal(codes(result, 'T-FT').includes('MODE_SUITABILITY_UNKNOWN'), false);
    assert.equal(result.recommended.length, 0);
  });

  test('6. missing weekly schedule stays UNKNOWN', () => {
    const result = recommendTutors(input({ schedules: [] }));
    assert.equal(result.insufficientInformation[0]?.eligibility, 'UNKNOWN');
    assert.ok(codes(result, 'T-FT').includes('SCHEDULE_UNKNOWN'));
    assert.equal(result.recommended.length, 0);
  });

  test('7. incomplete schedule stays UNKNOWN', () => {
    const result = recommendTutors(input({ schedules: [schedule('T-FT', [{ weekday: 'Sun' }])] }));
    assert.equal(result.insufficientInformation[0]?.eligibility, 'UNKNOWN');
    assert.ok(codes(result, 'T-FT').includes('SCHEDULE_INCOMPLETE'));
  });

  test('8. session outside working hours is ineligible', () => {
    const result = recommendTutors(input({ proposal: proposal({ startTime: '07:00', endTime: '08:00' }) }));
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('OUTSIDE_WORKING_HOURS'));
  });

  test('9. session during break is ineligible', () => {
    const result = recommendTutors(
      input({
        schedules: [schedule('T-FT', [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00', breaks: [{ startTime: '12:00', endTime: '13:00' }] }])],
        proposal: proposal({ startTime: '12:00', endTime: '12:30' }),
      })
    );
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('SESSION_DURING_BREAK'));
  });

  test('10. session during vacation is ineligible', () => {
    const vacations: VacationPeriod[] = [{ id: 'VAC-1', tutorId: 'T-FT', startsOn: SUN, endsOn: SUN, kind: 'full_day' }];
    const result = recommendTutors(input({ vacations }));
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('TUTOR_ON_VACATION'));
  });

  test('11. existing session overlap is ineligible', () => {
    const result = recommendTutors(input({ assignments: [assignment({ id: 'A1', tutorId: 'T-FT' })] }));
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('SESSION_OVERLAP'));
    assert.equal(result.ineligible[0]?.proposedConflicts[0]?.overlapMinutes, 120);
  });

  test('12. cancelled session does not block', () => {
    const result = recommendTutors(
      input({ assignments: [assignment({ id: 'A-CAN', tutorId: 'T-FT', lifecycleStatus: 'cancelled' })] })
    );
    assert.equal(result.recommended[0]?.tutorId, 'T-FT');
    assert.equal(result.recommended[0]?.proposedConflicts.length, 0);
  });

  test('13. permanent session conflict blocks', () => {
    const result = recommendTutors(
      input({ assignments: [assignment({ id: 'A-PERM', tutorId: 'T-FT', sessionKind: 'Permanent', startTime: '10:00', endTime: '12:00' })] })
    );
    assert.ok(codes(result, 'T-FT').includes('SESSION_OVERLAP'));
    assert.equal(result.recommended.length, 0);
  });

  test('14. temporary session conflict blocks', () => {
    const result = recommendTutors(
      input({ assignments: [assignment({ id: 'A-TEMP', tutorId: 'T-FT', sessionKind: 'Temporary', startTime: '10:00', endTime: '12:00' })] })
    );
    assert.ok(codes(result, 'T-FT').includes('SESSION_OVERLAP'));
    assert.equal(result.recommended.length, 0);
  });

  test('15. recurring assignment with all occurrences eligible is recommended', () => {
    const result = recommendTutors(
      input({
        proposal: proposal({ sessionDate: undefined, dates: [SUN, MON] }),
        schedules: [schedule('T-FT', ftDays(['Sun', 'Mon']))],
      })
    );
    assert.equal(result.recommended[0]?.tutorId, 'T-FT');
    assert.equal(result.recommended[0]?.occurrences.length, 2);
    assert.ok(result.recommended[0]?.occurrences.every((item) => item.eligibility === 'ELIGIBLE'));
  });

  test('16. recurring assignment with one conflicting occurrence is ineligible', () => {
    const result = recommendTutors(
      input({
        proposal: proposal({ sessionDate: undefined, dates: [SUN, MON] }),
        schedules: [schedule('T-FT', ftDays(['Sun', 'Mon']))],
        assignments: [assignment({ id: 'A-MON', tutorId: 'T-FT', dates: [MON] })],
      })
    );
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('RECURRING_OCCURRENCE_CONFLICT'));
    assert.equal(result.ineligible[0]?.occurrences.find((item) => item.date === MON)?.eligibility, 'INELIGIBLE');
  });

  test('17. recurring assignment with one UNKNOWN occurrence needs review', () => {
    const result = recommendTutors(
      input({
        proposal: proposal({ sessionDate: undefined, dates: [SUN, MON] }),
        schedules: [schedule('T-FT', [{ weekday: 'Sun', startTime: '09:00', endTime: '17:00' }, { weekday: 'Mon' }])],
      })
    );
    assert.equal(result.insufficientInformation[0]?.eligibility, 'UNKNOWN');
    assert.ok(codes(result, 'T-FT').includes('RECURRING_OCCURRENCE_UNKNOWN'));
    assert.equal(result.recommended.length, 0);
  });

  test('18. insufficient remaining capacity is ineligible', () => {
    const result = recommendTutors(
      input({
        tutors: [tutor('T-PT', { employmentType: 'Part Time' })],
        schedules: [schedule('T-PT', [{ weekday: 'Sun', startTime: '10:00', endTime: '14:00' }], 'Part Time')],
        assignments: [assignment({ id: 'A-PT', tutorId: 'T-PT', startTime: '10:00', endTime: '13:00' })],
        proposal: proposal({ startTime: '13:00', endTime: '15:00' }),
      })
    );
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-PT').includes('INSUFFICIENT_WORKING_CAPACITY'));
  });

  test('19. required language that cannot be verified stays UNKNOWN', () => {
    const result = recommendTutors(
      input({
        proposal: proposal({ language: 'AR' }),
        tutors: [tutor('T-FT', { language: '' as Tutor['language'] })],
      })
    );
    assert.equal(result.insufficientInformation[0]?.eligibility, 'UNKNOWN');
    assert.ok(codes(result, 'T-FT').includes('LANGUAGE_UNKNOWN'));
    assert.equal(result.recommended.length, 0);
  });

  test('20. required location stays UNKNOWN because tutor location is not stored', () => {
    const result = recommendTutors(input({ proposal: proposal({ governorate: 'Cairo' }) }));
    assert.equal(result.insufficientInformation[0]?.eligibility, 'UNKNOWN');
    assert.ok(codes(result, 'T-FT').includes('LOCATION_UNKNOWN'));
    assert.equal(result.recommended.length, 0);
  });

  test('21. equal capacity uses deterministic name then ID tie-breaking', () => {
    const result = recommendTutors(
      input({
        tutors: [tutor('T-B', { name: 'Beta' }), tutor('T-A', { name: 'Alpha' }), tutor('T-C', { name: 'Alpha' })],
        schedules: [schedule('T-B', ftDays()), schedule('T-A', ftDays()), schedule('T-C', ftDays())],
      })
    );
    assert.deepEqual(result.recommended.map((item) => item.tutorId), ['T-A', 'T-C', 'T-B']);
  });

  test('22. no available tutors returns empty recommended group', () => {
    const result = recommendTutors(
      input({
        tutors: [tutor('T-OUT', { status: 'out' })],
        schedules: [schedule('T-OUT', ftDays())],
      })
    );
    assert.equal(result.recommended.length, 0);
    assert.equal(result.ineligible.length, 1);
  });

  test('23. empty workforce returns empty groups', () => {
    const result = recommendTutors(input({ tutors: [], schedules: [] }));
    assert.equal(result.valid, true);
    assert.equal(result.tutors.length, 0);
    assert.equal(result.recommended.length, 0);
    assert.equal(result.possible.length, 0);
    assert.equal(result.ineligible.length, 0);
    assert.equal(result.insufficientInformation.length, 0);
  });

  test('24. invalid or incomplete proposal is rejected', () => {
    const result = recommendTutors(input({ proposal: proposal({ startTime: '', sessionDate: undefined }) }));
    assert.equal(result.valid, false);
    assert.ok(result.inputErrors.some((error) => error.code === 'INVALID_PROPOSAL'));
    assert.equal(result.tutors.length, 0);
  });

  test('25. UNKNOWN candidate never appears in the confirmed recommended group', () => {
    const result = recommendTutors(
      input({
        tutors: [tutor('T-FT'), tutor('T-UNK')],
        schedules: [schedule('T-FT', ftDays())],
      })
    );
    assert.deepEqual(result.recommended.map((item) => item.tutorId), ['T-FT']);
    assert.equal(result.insufficientInformation[0]?.tutorId, 'T-UNK');
    assert.equal(result.recommended.some((item) => item.eligibility === 'UNKNOWN'), false);
  });

  test('27. tutors are eligible for Online when the school supports Online', () => {
    const result = recommendTutors(
      input({
        proposal: proposal({ deliveryMode: 'Online' }),
        schools: [school({ sessionStatus: 'Online', supportedModes: ['Online', 'Offline'] })],
        assignments: [],
      })
    );
    assert.equal(result.recommended[0]?.eligibility, 'ELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('MATCHED_DELIVERY_MODE'));
    assert.equal(codes(result, 'T-FT').includes('MODE_SUITABILITY_UNKNOWN'), false);
  });

  test('28. tutors are eligible for Offline when the school supports Offline', () => {
    const result = recommendTutors(
      input({
        proposal: proposal({ deliveryMode: 'Offline' }),
        schools: [school({ supportedModes: ['Online', 'Offline'] })],
      })
    );
    assert.equal(result.recommended[0]?.eligibility, 'ELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('MATCHED_DELIVERY_MODE'));
    assert.equal(codes(result, 'T-FT').includes('MODE_SUITABILITY_UNKNOWN'), false);
  });

  test('29. school mode restrictions still reject unsupported delivery modes', () => {
    const result = recommendTutors(
      input({
        proposal: proposal({ deliveryMode: 'Online' }),
        schools: [school({ supportedModes: ['Offline'] })],
      })
    );
    assert.equal(result.ineligible[0]?.eligibility, 'INELIGIBLE');
    assert.ok(codes(result, 'T-FT').includes('SCHOOL_MODE_MISMATCH'));
  });

  test('26. ranking does not depend on arbitrary weighted scores', () => {
    const result = recommendTutors(
      input({
        tutors: [tutor('T-LOW', { name: 'Low' }), tutor('T-HIGH', { name: 'High' })],
        schedules: [schedule('T-LOW', ftDays()), schedule('T-HIGH', ftDays())],
        assignments: [assignment({ id: 'A-LOW', tutorId: 'T-LOW', startTime: '13:00', endTime: '17:00' })],
      })
    );
    assert.equal(result.recommended[0]?.tutorId, 'T-HIGH');
    assert.equal(result.recommended[1]?.tutorId, 'T-LOW');
    assert.equal('score' in (result.recommended[0] ?? {}), false);
    assert.equal('suitabilityScore' in result, false);
    assert.ok(result.rankingCriteria.length >= 4);
  });
});
