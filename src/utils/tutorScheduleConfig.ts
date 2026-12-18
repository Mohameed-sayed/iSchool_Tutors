import type {
  Assignment,
  BoardState,
  EmploymentKind,
  ScheduleChangeAudit,
  ScheduleException,
  Tutor,
  TutorSchedule,
  VacationPeriod,
  Weekday,
  WeeklyWorkingDay,
} from '../types/index.ts';
import { WEEKDAYS } from '../types/index.ts';
import { calculateTutorDay, calculateTutorWeek } from './occupancyEngine.ts';
import { recommendTutors, type ProposedAssignment } from './recommendationEngine.ts';
import { parseWorkforceWorkbook, type WorkforceVacationFlagIR } from './workforceWorkbook.ts';
import { FULL_TIME_DAILY_CAPACITY_MINUTES } from './workforceModel.ts';

export interface RestDayDiscrepancy {
  tutorId: string;
  weekday: Weekday;
  infoRestDay: boolean;
  availabilityFlag: 'TRUE' | 'FALSE' | 'UNKNOWN';
  sourceSheet: string;
  sourceRow: number;
}

export interface InitialRestDayMapping {
  tutorId: string;
  employmentType: EmploymentKind | null;
  restDays: Weekday[];
  restDayPatternRaw: string;
  sourceSheet: string;
  sourceRow: number;
  discrepancies: RestDayDiscrepancy[];
}

export interface ScheduleDraft {
  employmentType: EmploymentKind;
  restDays: Weekday[];
  workingDays: WeeklyWorkingDay[];
  effectiveFrom: string;
  timezone?: string;
}

export interface ScheduleValidationResult {
  ok: boolean;
  errors: string[];
}

const WEEKDAY_INDEX: Record<Weekday, number> = {
  Sat: 0,
  Sun: 1,
  Mon: 2,
  Tue: 3,
  Wed: 4,
  Thu: 5,
  Fri: 6,
};

function clockMinutes(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function sortWeekdays(days: Weekday[]): Weekday[] {
  return [...new Set(days)].sort((left, right) => WEEKDAY_INDEX[left] - WEEKDAY_INDEX[right]);
}

export function emptyScheduleDraft(tutor: Tutor, today: string): ScheduleDraft {
  const employmentType = tutor.employmentType === 'Part Time' ? 'Part Time' : 'Full Time';
  return {
    employmentType,
    restDays: [],
    workingDays: [],
    effectiveFrom: today,
  };
}

export function draftFromSchedule(schedule: TutorSchedule | null, tutor: Tutor, today: string): ScheduleDraft {
  if (!schedule) return emptyScheduleDraft(tutor, today);
  return {
    employmentType: schedule.employmentType,
    // Absent restDays is missing configuration, not a confirmed weekly rest-day list.
    restDays: sortWeekdays(schedule.restDays ?? []),
    workingDays: schedule.workingDays.map((day) => ({
      ...day,
      breaks: day.breaks ? day.breaks.map((item) => ({ ...item })) : [],
    })),
    effectiveFrom: schedule.effectiveFrom,
    timezone: schedule.timezone,
  };
}

export function setDayKind(draft: ScheduleDraft, weekday: Weekday, kind: 'working' | 'rest' | 'unset'): ScheduleDraft {
  const restDays = draft.restDays.filter((day) => day !== weekday);
  const workingDays = draft.workingDays.filter((day) => day.weekday !== weekday);
  if (kind === 'rest') restDays.push(weekday);
  if (kind === 'working') workingDays.push({ weekday, breaks: [] });
  return {
    ...draft,
    restDays: sortWeekdays(restDays),
    workingDays: workingDays.sort((left, right) => WEEKDAY_INDEX[left.weekday] - WEEKDAY_INDEX[right.weekday]),
  };
}

export function validateScheduleDraft(draft: ScheduleDraft): ScheduleValidationResult {
  const errors: string[] = [];
  if (draft.employmentType !== 'Full Time' && draft.employmentType !== 'Part Time') {
    errors.push('Employment type must be Full Time or Part Time.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.effectiveFrom)) {
    errors.push('Effective from must be an ISO date.');
  }
  const rest = new Set(draft.restDays);
  for (const day of draft.workingDays) {
    if (rest.has(day.weekday)) errors.push(`${day.weekday} cannot be both a working day and a weekly rest day.`);
    const start = clockMinutes(day.startTime);
    const end = clockMinutes(day.endTime);
    if ((day.startTime && start === null) || (day.endTime && end === null)) {
      errors.push(`${day.weekday} has an invalid clock time.`);
    }
    if (day.startTime && day.endTime && start !== null && end !== null && end <= start) {
      errors.push(`${day.weekday} end time must be after start time.`);
    }
    if (draft.employmentType === 'Part Time' && day.capacityMinutes !== undefined) {
      if (!Number.isFinite(day.capacityMinutes) || day.capacityMinutes < 0) {
        errors.push(`${day.weekday} Part-Time capacity must be zero or a positive number of minutes.`);
      }
    }
    for (const brk of day.breaks ?? []) {
      const breakStart = clockMinutes(brk.startTime);
      const breakEnd = clockMinutes(brk.endTime);
      if (breakStart === null || breakEnd === null || breakEnd <= breakStart) {
        errors.push(`${day.weekday} has an invalid break.`);
        continue;
      }
      if (start !== null && end !== null && (breakStart < start || breakEnd > end)) {
        errors.push(`${day.weekday} break must sit inside working hours.`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

export function validateVacation(vacation: VacationPeriod): ScheduleValidationResult {
  const errors: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vacation.startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(vacation.endsOn)) {
    errors.push('Vacation dates must be ISO dates.');
  } else if (vacation.endsOn < vacation.startsOn) {
    errors.push('Vacation end date must be on or after the start date.');
  }
  if (vacation.kind === 'partial_day') {
    const start = clockMinutes(vacation.startTime);
    const end = clockMinutes(vacation.endTime);
    if (start === null || end === null || end <= start) errors.push('Partial vacation needs a valid time range.');
  }
  return { ok: errors.length === 0, errors };
}

export function validateException(exception: ScheduleException): ScheduleValidationResult {
  const errors: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exception.onDate)) errors.push('Exception date must be an ISO date.');
  if (exception.startTime || exception.endTime) {
    const start = clockMinutes(exception.startTime);
    const end = clockMinutes(exception.endTime);
    if (start === null || end === null || end <= start) errors.push('Exception time range is invalid.');
  }
  return { ok: errors.length === 0, errors };
}

export function scheduleFromDraft(tutorId: string, draft: ScheduleDraft, existing?: TutorSchedule | null): TutorSchedule {
  return {
    id: existing?.id ?? `SCHD-${tutorId}`,
    tutorId,
    employmentType: draft.employmentType,
    timezone: draft.timezone,
    effectiveFrom: draft.effectiveFrom,
    effectiveTo: existing?.effectiveTo,
    restDays: sortWeekdays(draft.restDays),
    workingDays: draft.workingDays.map((day) => ({
      weekday: day.weekday,
      startTime: day.startTime || undefined,
      endTime: day.endTime || undefined,
      breaks: day.breaks?.filter((item) => item.startTime && item.endTime),
      capacityMinutes:
        draft.employmentType === 'Full Time'
          ? FULL_TIME_DAILY_CAPACITY_MINUTES
          : day.capacityMinutes,
    })),
    version: existing?.version,
  };
}

export function initialRestDaysFromWorkbook(buffer: ArrayBuffer | Uint8Array): InitialRestDayMapping[] {
  const parsed = parseWorkforceWorkbook(buffer);
  return parsed.tutors
    .filter((tutor) => tutor.employmentType === 'Full Time')
    .map((tutor) => ({
      tutorId: tutor.id,
      employmentType: tutor.employmentType,
      restDays: sortWeekdays(tutor.restDayPattern),
      restDayPatternRaw: tutor.restDayPatternRaw,
      sourceSheet: tutor.source.sheet,
      sourceRow: tutor.source.excelRow,
      discrepancies: restDayDiscrepancies(tutor.id, tutor.restDayPattern, parsed.vacationFlags),
    }));
}

export function restDayDiscrepancies(
  tutorId: string,
  restDays: Weekday[],
  flags: WorkforceVacationFlagIR[],
): RestDayDiscrepancy[] {
  const rest = new Set(restDays);
  return flags
    .filter((flag) => flag.tutorId === tutorId)
    .flatMap((flag) => {
      const infoRestDay = rest.has(flag.weekday);
      const flagRest = flag.flag === 'TRUE';
      if (flag.flag !== 'UNKNOWN' && infoRestDay === flagRest) return [];
      return [{
        tutorId,
        weekday: flag.weekday,
        infoRestDay,
        availabilityFlag: flag.flag,
        sourceSheet: flag.source.sheet,
        sourceRow: flag.source.excelRow,
      }];
    });
}

export function applyInitialRestDays(draft: ScheduleDraft, restDays: Weekday[]): ScheduleDraft {
  const nextRest = sortWeekdays(restDays);
  const workingDays = WEEKDAYS.filter((day) => !nextRest.includes(day)).map((weekday) => {
    const existing = draft.workingDays.find((item) => item.weekday === weekday);
    return existing ?? { weekday, breaks: [] };
  });
  return { ...draft, restDays: nextRest, workingDays };
}

export function vacationSessionConflicts(
  tutorId: string,
  vacations: VacationPeriod[],
  assignments: Assignment[],
): Array<{ vacationId: string; assignmentId: string; date: string }> {
  const conflicts: Array<{ vacationId: string; assignmentId: string; date: string }> = [];
  for (const vacation of vacations.filter((item) => item.tutorId === tutorId)) {
    for (const assignment of assignments.filter((item) => item.tutorId === tutorId)) {
      if ((assignment.lifecycleStatus ?? 'scheduled') !== 'scheduled') continue;
      for (const token of assignment.dates) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(token) && token >= vacation.startsOn && token <= vacation.endsOn) {
          conflicts.push({ vacationId: vacation.id, assignmentId: assignment.id, date: token });
        }
      }
    }
  }
  return conflicts;
}

export function previewTutorCapacity(input: {
  tutor: Tutor;
  schedule: TutorSchedule;
  weekStart: string;
  asOfDate: string;
  assignments: Assignment[];
  vacations: VacationPeriod[];
  exceptions: ScheduleException[];
}) {
  const week = calculateTutorWeek({
    tutor: input.tutor,
    schedule: input.schedule,
    weekStart: input.weekStart,
    asOfDate: input.asOfDate,
    assignments: input.assignments,
    vacations: input.vacations,
    exceptions: input.exceptions,
  });
  const daily = week.days.map((day) =>
    calculateTutorDay({
      tutor: input.tutor,
      schedule: input.schedule,
      date: day.date,
      asOfDate: input.asOfDate,
      assignments: input.assignments,
      vacations: input.vacations,
      exceptions: input.exceptions,
    }),
  );
  return { week, daily };
}

export function recommendationsAfterScheduleChange(
  board: BoardState,
  proposal: ProposedAssignment,
  asOfDate: string,
) {
  return recommendTutors({
    proposal,
    tutors: board.tutors,
    schools: board.schools,
    assignments: board.assignments,
    schedules: board.schedules,
    vacations: board.vacations,
    exceptions: board.scheduleExceptions,
    asOfDate,
  });
}

export function buildScheduleAuditEntries(input: {
  tutorId: string;
  previous: TutorSchedule | null;
  next: TutorSchedule;
  adminIdentity: string;
  changedAt: string;
}): ScheduleChangeAudit[] {
  const entries: ScheduleChangeAudit[] = [];
  const push = (setting: string, previousValue: string, newValue: string) => {
    if (previousValue === newValue) return;
    entries.push({
      id: `${input.tutorId}-${setting}-${input.changedAt}-${entries.length}`,
      tutorId: input.tutorId,
      setting,
      previousValue,
      newValue,
      adminIdentity: input.adminIdentity,
      changedAt: input.changedAt,
    });
  };
  push('employmentType', input.previous?.employmentType ?? '', input.next.employmentType);
  push('restDays', (input.previous?.restDays ?? []).join(','), (input.next.restDays ?? []).join(','));
  push(
    'workingDays',
    JSON.stringify(input.previous?.workingDays ?? []),
    JSON.stringify(input.next.workingDays),
  );
  return entries;
}

export function replaceTutorSchedule(board: BoardState, schedule: TutorSchedule): BoardState {
  const others = (board.schedules ?? []).filter((item) => item.tutorId !== schedule.tutorId);
  return { ...board, schedules: [...others, schedule] };
}
