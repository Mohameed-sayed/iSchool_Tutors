import type {
  Assignment,
  EmploymentKind,
  ScheduleException,
  School,
  SessionKind,
  SessionStatus,
  Tutor,
  TutorLanguage,
  TutorSchedule,
  VacationPeriod,
  Weekday,
} from '../types/index.ts';
import { calculateTutorDay, type OccupancyConflict, type TutorDayResult } from './occupancyEngine.ts';
import { schoolSupportedModes } from './workforceModel.ts';
import { tokenToWeekday } from './warnings.ts';

export type EligibilityStatus = 'ELIGIBLE' | 'INELIGIBLE' | 'UNKNOWN';
export type RecommendationStatus = 'RECOMMENDED' | 'POSSIBLE' | 'NOT_RECOMMENDED' | 'NEEDS_REVIEW';

export type ExplanationCode =
  | 'MATCHED_DELIVERY_MODE'
  | 'SCHOOL_MODE_MISMATCH'
  | 'EMPLOYMENT_TYPE_MATCH'
  | 'EMPLOYMENT_TYPE_MISMATCH'
  | 'EMPLOYMENT_TYPE_UNKNOWN'
  | 'SUFFICIENT_WORKING_CAPACITY'
  | 'INSUFFICIENT_WORKING_CAPACITY'
  | 'SESSION_OVERLAP'
  | 'OUTSIDE_WORKING_HOURS'
  | 'SESSION_DURING_BREAK'
  | 'TUTOR_ON_VACATION'
  | 'TUTOR_UNAVAILABLE'
  | 'SCHEDULE_UNKNOWN'
  | 'SCHEDULE_INCOMPLETE'
  | 'MODE_SUITABILITY_UNKNOWN'
  | 'SCHOOL_RECORD_MISSING'
  | 'LANGUAGE_MATCH'
  | 'LANGUAGE_MISMATCH'
  | 'LANGUAGE_UNKNOWN'
  | 'LOCATION_UNKNOWN'
  | 'TUTOR_INACTIVE'
  | 'RECURRING_OCCURRENCE_CONFLICT'
  | 'RECURRING_OCCURRENCE_UNKNOWN'
  | 'INVALID_PROPOSAL'
  | 'ADVISORY_ONLY';

export interface Explanation {
  code: ExplanationCode;
  message: string;
}

export interface ProposedAssignment {
  schoolId: string;
  schoolName?: string;
  deliveryMode?: SessionStatus;
  startDate?: string;
  endDate?: string;
  sessionDate?: string;
  startTime?: string;
  endTime?: string;
  dates?: string[];
  weekdays?: Weekday[];
  employmentType?: EmploymentKind;
  language?: string;
  governorate?: string;
  sessionKind?: SessionKind;
}

export interface RecommendationEngineInput {
  proposal: ProposedAssignment;
  tutors: Tutor[];
  schools: School[];
  assignments: Assignment[];
  schedules?: TutorSchedule[];
  vacations?: VacationPeriod[];
  exceptions?: ScheduleException[];
  asOfDate: string;
}

export interface OccurrenceResult {
  date: string;
  eligibility: EligibilityStatus;
  dayStatus: TutorDayResult['status'] | null;
  remainingWorkingMinutes: number | null;
  occupancyBefore: number | null;
  occupancyAfter: number | null;
  existingConflictCount: number;
  proposedConflicts: OccupancyConflict[];
  hardBlockers: Explanation[];
  warnings: Explanation[];
  unknownReasons: Explanation[];
  positiveReasons: Explanation[];
}

export interface TutorRecommendation {
  tutorId: string;
  tutorName: string;
  eligibility: EligibilityStatus;
  recommendation: RecommendationStatus;
  remainingWorkingMinutes: number | null;
  remainingWorkingMinutesAfter: number | null;
  occupancyBefore: number | null;
  occupancyAfter: number | null;
  existingConflictCount: number;
  proposedConflicts: OccupancyConflict[];
  hardBlockers: Explanation[];
  warnings: Explanation[];
  unknownReasons: Explanation[];
  positiveReasons: Explanation[];
  occurrences: OccurrenceResult[];
}

export interface RecommendationResult {
  advisoryOnly: true;
  valid: boolean;
  inputErrors: Explanation[];
  occurrenceDates: string[];
  tutors: TutorRecommendation[];
  recommended: TutorRecommendation[];
  possible: TutorRecommendation[];
  ineligible: TutorRecommendation[];
  insufficientInformation: TutorRecommendation[];
  rankingCriteria: string[];
}

const PROPOSED_ID = '__proposed_assignment__';
const RANKING_CRITERIA = [
  'Meet all hard requirements with verified data.',
  'Have no scheduling conflicts.',
  'Prefer greater remaining working capacity after the proposed session.',
  'Prefer lower resulting occupancy.',
  'Break remaining ties by tutor name, then tutor ID.',
];

function explain(code: ExplanationCode, message: string): Explanation {
  return { code, message };
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00`);
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseMinutes(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function overlaps(startA: number, endA: number, startB: number, endB: number): boolean {
  return Math.min(endA, endB) > Math.max(startA, startB);
}

function normalizeLanguage(value: string | undefined): TutorLanguage | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'en' || normalized === 'english') return 'EN';
  if (normalized === 'ar' || normalized === 'arabic') return 'AR';
  return null;
}

function scheduleForTutor(schedules: TutorSchedule[], tutorId: string): TutorSchedule | null {
  return schedules.find((schedule) => schedule.tutorId === tutorId) ?? null;
}

function employmentOf(tutor: Tutor, schedule: TutorSchedule | null): EmploymentKind | null {
  if (schedule) return schedule.employmentType;
  if (tutor.employmentType === 'Full Time' || tutor.employmentType === 'Part Time') return tutor.employmentType;
  return null;
}

function expandOccurrenceDates(proposal: ProposedAssignment): { dates: string[]; errors: Explanation[] } {
  const errors: Explanation[] = [];
  if (proposal.dates?.length) {
    const dates = [...new Set(proposal.dates)].sort();
    if (dates.some((date) => !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
      errors.push(explain('INVALID_PROPOSAL', 'Recurring dates must be ISO YYYY-MM-DD values.'));
    }
    return { dates, errors };
  }
  if (proposal.sessionDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(proposal.sessionDate)) {
      errors.push(explain('INVALID_PROPOSAL', 'Session date must be an ISO YYYY-MM-DD value.'));
    }
    return { dates: [proposal.sessionDate], errors };
  }
  if (proposal.weekdays?.length) {
    if (!proposal.startDate || !proposal.endDate) {
      errors.push(explain('INVALID_PROPOSAL', 'Weekday recurrence requires both startDate and endDate.'));
      return { dates: [], errors };
    }
    if (proposal.endDate < proposal.startDate) {
      errors.push(explain('INVALID_PROPOSAL', 'endDate cannot be earlier than startDate.'));
      return { dates: [], errors };
    }
    const dates: string[] = [];
    for (let date = proposal.startDate; date <= proposal.endDate; date = addDays(date, 1)) {
      const weekday = tokenToWeekday(date);
      if (weekday && proposal.weekdays.includes(weekday)) dates.push(date);
    }
    if (dates.length === 0) {
      errors.push(explain('INVALID_PROPOSAL', 'No occurrence dates fall inside the requested weekday range.'));
    }
    return { dates, errors };
  }
  errors.push(explain('INVALID_PROPOSAL', 'Provide a sessionDate, explicit dates, or weekdays with a date range.'));
  return { dates: [], errors };
}

function validateProposal(proposal: ProposedAssignment): Explanation[] {
  const errors: Explanation[] = [];
  if (!proposal.schoolId?.trim()) errors.push(explain('INVALID_PROPOSAL', 'School ID is required.'));
  if (proposal.deliveryMode !== 'Online' && proposal.deliveryMode !== 'Offline') {
    errors.push(explain('INVALID_PROPOSAL', 'Required delivery mode must be Online or Offline.'));
  }
  if (proposal.sessionKind !== 'Permanent' && proposal.sessionKind !== 'Temporary') {
    errors.push(explain('INVALID_PROPOSAL', 'Assignment type must be Permanent or Temporary.'));
  }
  const start = parseMinutes(proposal.startTime);
  const end = parseMinutes(proposal.endTime);
  if (start === null || end === null || end <= start) {
    errors.push(explain('INVALID_PROPOSAL', 'Proposed start and end times must be valid HH:MM values with end after start.'));
  }
  if (proposal.language && !normalizeLanguage(proposal.language)) {
    errors.push(explain('INVALID_PROPOSAL', 'Required language must be EN/English or AR/Arabic.'));
  }
  errors.push(...expandOccurrenceDates(proposal).errors);
  return errors;
}

function proposedAssignment(tutorId: string, proposal: ProposedAssignment, date: string): Assignment {
  return {
    id: PROPOSED_ID,
    tutorId,
    schoolId: proposal.schoolId,
    role: 'Main',
    dates: [date],
    note: 'Advisory proposal only',
    startTime: proposal.startTime,
    endTime: proposal.endTime,
    sessionKind: proposal.sessionKind,
    lifecycleStatus: 'scheduled',
    deliveryMode: proposal.deliveryMode,
  };
}

function evaluateOccurrence(input: {
  tutor: Tutor;
  schedule: TutorSchedule | null;
  date: string;
  proposal: ProposedAssignment;
  assignments: Assignment[];
  vacations: VacationPeriod[];
  exceptions: ScheduleException[];
  asOfDate: string;
}): OccurrenceResult {
  const hardBlockers: Explanation[] = [];
  const warnings: Explanation[] = [];
  const unknownReasons: Explanation[] = [];
  const positiveReasons: Explanation[] = [];
  const before = calculateTutorDay({
    tutor: input.tutor,
    schedule: input.schedule,
    date: input.date,
    asOfDate: input.asOfDate,
    assignments: input.assignments,
    vacations: input.vacations,
    exceptions: input.exceptions,
  });
  const after = calculateTutorDay({
    tutor: input.tutor,
    schedule: input.schedule,
    date: input.date,
    asOfDate: input.asOfDate,
    assignments: [...input.assignments, proposedAssignment(input.tutor.id, input.proposal, input.date)],
    vacations: input.vacations,
    exceptions: input.exceptions,
  });

  const start = parseMinutes(input.proposal.startTime) ?? 0;
  const end = parseMinutes(input.proposal.endTime) ?? 0;
  const sessionMinutes = Math.max(0, end - start);
  const weekday = tokenToWeekday(input.date);
  const workingDay = weekday ? input.schedule?.workingDays.find((day) => day.weekday === weekday) : undefined;
  const proposedConflicts = after.conflicts.filter((conflict) => conflict.assignmentIds.includes(PROPOSED_ID));

  const vacations = input.vacations.filter(
    (vacation) => vacation.tutorId === input.tutor.id && input.date >= vacation.startsOn && input.date <= vacation.endsOn
  );
  if (vacations.some((vacation) => vacation.kind === 'full_day')) {
    hardBlockers.push(explain('TUTOR_ON_VACATION', `Tutor is on a full-day vacation on ${input.date}.`));
  }
  for (const vacation of vacations) {
    if (vacation.kind !== 'partial_day') continue;
    const vacStart = parseMinutes(vacation.startTime);
    const vacEnd = parseMinutes(vacation.endTime);
    if (vacStart === null || vacEnd === null) {
      unknownReasons.push(explain('SCHEDULE_INCOMPLETE', `Partial vacation on ${input.date} is missing times.`));
    } else if (overlaps(start, end, vacStart, vacEnd)) {
      hardBlockers.push(explain('TUTOR_ON_VACATION', `Proposed session overlaps a partial vacation on ${input.date}.`));
    }
  }

  for (const exception of input.exceptions.filter((item) => item.tutorId === input.tutor.id && item.onDate === input.date)) {
    if (exception.kind === 'unavailable' || exception.kind === 'partial_vacation') {
      const exStart = parseMinutes(exception.startTime);
      const exEnd = parseMinutes(exception.endTime);
      if (exStart === null || exEnd === null) {
        hardBlockers.push(explain('TUTOR_UNAVAILABLE', `Tutor is unavailable on ${input.date}.`));
      } else if (overlaps(start, end, exStart, exEnd)) {
        hardBlockers.push(explain('TUTOR_UNAVAILABLE', `Proposed session overlaps unavailable time on ${input.date}.`));
      }
    }
  }

  if (!input.schedule || (input.schedule.workingDays.length === 0 && !(input.schedule.restDays && input.schedule.restDays.length > 0))) {
    unknownReasons.push(explain('SCHEDULE_UNKNOWN', 'Tutor has no configured weekly schedule.'));
  } else if (before.status === 'unknown' || after.status === 'unknown') {
    unknownReasons.push(explain('SCHEDULE_INCOMPLETE', `Schedule or session data on ${input.date} is incomplete.`));
  }

  if (workingDay) {
    const dayStart = parseMinutes(workingDay.startTime);
    const dayEnd = parseMinutes(workingDay.endTime);
    if (dayStart === null || dayEnd === null) {
      unknownReasons.push(explain('SCHEDULE_INCOMPLETE', `Working hours for ${input.date} are incomplete.`));
    } else if (start < dayStart || end > dayEnd) {
      hardBlockers.push(explain('OUTSIDE_WORKING_HOURS', `Proposed session is outside configured hours on ${input.date}.`));
    }
    for (const brk of workingDay.breaks ?? []) {
      const breakStart = parseMinutes(brk.startTime);
      const breakEnd = parseMinutes(brk.endTime);
      if (breakStart === null || breakEnd === null) {
        unknownReasons.push(explain('SCHEDULE_INCOMPLETE', `A break on ${input.date} is missing times.`));
      } else if (overlaps(start, end, breakStart, breakEnd)) {
        hardBlockers.push(explain('SESSION_DURING_BREAK', `Proposed session overlaps a configured break on ${input.date}.`));
      }
    }
  } else if (input.schedule && before.status === 'zero' && vacations.length === 0) {
    hardBlockers.push(explain('OUTSIDE_WORKING_HOURS', `${input.date} is not a configured working day.`));
  }

  if (proposedConflicts.length > 0) {
    hardBlockers.push(explain('SESSION_OVERLAP', `Proposed session overlaps an existing scheduled session on ${input.date}.`));
  }

  if (before.status !== 'unknown' && before.availableWorkingMinutes !== null && before.availableWorkingMinutes < sessionMinutes) {
    hardBlockers.push(explain('INSUFFICIENT_WORKING_CAPACITY', `Remaining capacity on ${input.date} is ${before.availableWorkingMinutes} minutes.`));
  } else if (before.status === 'known') {
    positiveReasons.push(explain('SUFFICIENT_WORKING_CAPACITY', `Remaining capacity on ${input.date} can cover the proposed session.`));
  }

  let eligibility: EligibilityStatus = 'ELIGIBLE';
  if (hardBlockers.length > 0) eligibility = 'INELIGIBLE';
  else if (unknownReasons.length > 0 || before.status === 'unknown') eligibility = 'UNKNOWN';

  return {
    date: input.date,
    eligibility,
    dayStatus: before.status,
    remainingWorkingMinutes: before.availableWorkingMinutes,
    occupancyBefore: before.occupancyPercent,
    occupancyAfter: after.occupancyPercent,
    existingConflictCount: before.conflictCount,
    proposedConflicts,
    hardBlockers,
    warnings,
    unknownReasons,
    positiveReasons,
  };
}

function uniqueExplanations(items: Explanation[]): Explanation[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.code}:${item.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function evaluateTutor(tutor: Tutor, input: RecommendationEngineInput, dates: string[], school: School | undefined): TutorRecommendation {
  const schedule = scheduleForTutor(input.schedules ?? [], tutor.id);
  const hardBlockers: Explanation[] = [];
  const warnings: Explanation[] = [explain('ADVISORY_ONLY', 'This result is advisory and is not a confirmed assignment.')];
  const unknownReasons: Explanation[] = [];
  const positiveReasons: Explanation[] = [];

  if (tutor.status !== 'active') {
    hardBlockers.push(explain('TUTOR_INACTIVE', 'Tutor is not active.'));
  }

  const employment = employmentOf(tutor, schedule);
  if (input.proposal.employmentType) {
    if (!employment) unknownReasons.push(explain('EMPLOYMENT_TYPE_UNKNOWN', 'Tutor employment type is not stored.'));
    else if (employment !== input.proposal.employmentType) {
      hardBlockers.push(explain('EMPLOYMENT_TYPE_MISMATCH', `Tutor employment type is ${employment}.`));
    } else {
      positiveReasons.push(explain('EMPLOYMENT_TYPE_MATCH', `Tutor employment type matches ${employment}.`));
    }
  }

  if (input.proposal.language) {
    const required = normalizeLanguage(input.proposal.language);
    if (!tutor.language) unknownReasons.push(explain('LANGUAGE_UNKNOWN', 'Tutor language is not stored.'));
    else if (required && tutor.language !== required) {
      hardBlockers.push(explain('LANGUAGE_MISMATCH', `Tutor language is ${tutor.language}.`));
    } else if (required) {
      positiveReasons.push(explain('LANGUAGE_MATCH', `Tutor language matches ${required}.`));
    }
  }

  if (input.proposal.governorate?.trim()) {
    unknownReasons.push(explain('LOCATION_UNKNOWN', 'Tutor governorate/location is not stored on the tutor record.'));
  }

  if (!school) {
    unknownReasons.push(explain('SCHOOL_RECORD_MISSING', 'School record is missing, so school delivery-mode support cannot be verified.'));
  } else if (input.proposal.deliveryMode && !schoolSupportedModes(school).includes(input.proposal.deliveryMode)) {
    hardBlockers.push(explain('SCHOOL_MODE_MISMATCH', `School does not support ${input.proposal.deliveryMode}.`));
  } else if (input.proposal.deliveryMode) {
    positiveReasons.push(explain('MATCHED_DELIVERY_MODE', `School supports ${input.proposal.deliveryMode}. All tutors are eligible for Online and Offline.`));
  }

  const occurrences = dates.map((date) =>
    evaluateOccurrence({
      tutor,
      schedule,
      date,
      proposal: input.proposal,
      assignments: input.assignments,
      vacations: input.vacations ?? [],
      exceptions: input.exceptions ?? [],
      asOfDate: input.asOfDate,
    })
  );

  if (dates.length > 1 && occurrences.some((item) => item.eligibility === 'INELIGIBLE')) {
    hardBlockers.push(explain('RECURRING_OCCURRENCE_CONFLICT', 'At least one recurring occurrence is blocked.'));
  }
  if (dates.length > 1 && occurrences.some((item) => item.eligibility === 'UNKNOWN')) {
    unknownReasons.push(explain('RECURRING_OCCURRENCE_UNKNOWN', 'At least one recurring occurrence cannot be fully evaluated.'));
  }

  for (const occurrence of occurrences) {
    hardBlockers.push(...occurrence.hardBlockers);
    warnings.push(...occurrence.warnings);
    unknownReasons.push(...occurrence.unknownReasons);
    positiveReasons.push(...occurrence.positiveReasons);
  }

  let eligibility: EligibilityStatus = 'ELIGIBLE';
  if (hardBlockers.length > 0) eligibility = 'INELIGIBLE';
  else if (unknownReasons.length > 0) eligibility = 'UNKNOWN';

  const knownOccurrences = occurrences.filter((item) => item.remainingWorkingMinutes !== null);
  const remainingWorkingMinutes =
    knownOccurrences.length === occurrences.length && occurrences.length > 0
      ? Math.min(...knownOccurrences.map((item) => item.remainingWorkingMinutes ?? 0))
      : null;
  const afterValues = occurrences
    .map((item) => item.occupancyAfter)
    .filter((value): value is number => value !== null);
  const beforeValues = occurrences
    .map((item) => item.occupancyBefore)
    .filter((value): value is number => value !== null);

  let recommendation: RecommendationStatus = 'RECOMMENDED';
  if (eligibility === 'INELIGIBLE') recommendation = 'NOT_RECOMMENDED';
  else if (eligibility === 'UNKNOWN') recommendation = 'NEEDS_REVIEW';

  return {
    tutorId: tutor.id,
    tutorName: tutor.name,
    eligibility,
    recommendation,
    remainingWorkingMinutes,
    remainingWorkingMinutesAfter:
      remainingWorkingMinutes === null ? null : remainingWorkingMinutes - Math.max(0, (parseMinutes(input.proposal.endTime) ?? 0) - (parseMinutes(input.proposal.startTime) ?? 0)),
    occupancyBefore: beforeValues.length === occurrences.length && beforeValues.length > 0 ? Math.max(...beforeValues) : occurrences[0]?.occupancyBefore ?? null,
    occupancyAfter: afterValues.length === occurrences.length && afterValues.length > 0 ? Math.max(...afterValues) : occurrences[0]?.occupancyAfter ?? null,
    existingConflictCount: occurrences.reduce((sum, item) => sum + item.existingConflictCount, 0),
    proposedConflicts: occurrences.flatMap((item) => item.proposedConflicts),
    hardBlockers: uniqueExplanations(hardBlockers),
    warnings: uniqueExplanations(warnings),
    unknownReasons: uniqueExplanations(unknownReasons),
    positiveReasons: uniqueExplanations(positiveReasons),
    occurrences,
  };
}

function compareRecommended(left: TutorRecommendation, right: TutorRecommendation): number {
  const leftRemain = left.remainingWorkingMinutesAfter ?? -1;
  const rightRemain = right.remainingWorkingMinutesAfter ?? -1;
  if (leftRemain !== rightRemain) return rightRemain - leftRemain;
  const leftOcc = left.occupancyAfter ?? Number.POSITIVE_INFINITY;
  const rightOcc = right.occupancyAfter ?? Number.POSITIVE_INFINITY;
  if (leftOcc !== rightOcc) return leftOcc - rightOcc;
  const name = left.tutorName.localeCompare(right.tutorName);
  if (name !== 0) return name;
  return left.tutorId.localeCompare(right.tutorId);
}

function compareIdentity(left: TutorRecommendation, right: TutorRecommendation): number {
  const name = left.tutorName.localeCompare(right.tutorName);
  if (name !== 0) return name;
  return left.tutorId.localeCompare(right.tutorId);
}

export function recommendTutors(input: RecommendationEngineInput): RecommendationResult {
  const inputErrors = validateProposal(input.proposal);
  if (inputErrors.length > 0) {
    return {
      advisoryOnly: true,
      valid: false,
      inputErrors,
      occurrenceDates: [],
      tutors: [],
      recommended: [],
      possible: [],
      ineligible: [],
      insufficientInformation: [],
      rankingCriteria: RANKING_CRITERIA,
    };
  }

  const occurrenceDates = expandOccurrenceDates(input.proposal).dates;
  const school = input.schools.find((item) => item.id === input.proposal.schoolId);
  const tutors = input.tutors.map((tutor) => evaluateTutor(tutor, input, occurrenceDates, school));
  const recommended = tutors.filter((item) => item.eligibility === 'ELIGIBLE' && item.recommendation === 'RECOMMENDED').sort(compareRecommended);
  const possible = tutors.filter((item) => item.recommendation === 'POSSIBLE').sort(compareIdentity);
  const ineligible = tutors.filter((item) => item.eligibility === 'INELIGIBLE').sort(compareIdentity);
  const insufficientInformation = tutors.filter((item) => item.eligibility === 'UNKNOWN').sort(compareIdentity);

  return {
    advisoryOnly: true,
    valid: true,
    inputErrors: [],
    occurrenceDates,
    tutors: [...tutors].sort(compareIdentity),
    recommended,
    possible,
    ineligible,
    insufficientInformation,
    rankingCriteria: RANKING_CRITERIA,
  };
}
