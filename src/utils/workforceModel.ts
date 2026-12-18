import type {
  Assignment,
  AssignmentScheduleState,
  DailyCapacity,
  ScheduleException,
  School,
  SessionStatus,
  TimeInterval,
  TutorSchedule,
  VacationPeriod,
  Weekday,
  WorkforceCapacityResult,
} from '../types';

export const FULL_TIME_DAILY_CAPACITY_MINUTES = 480;

const SESSION_MODES: SessionStatus[] = ['Online', 'Offline'];

export function normalizeDeliveryMode(value: string | undefined): SessionStatus | undefined {
  if (!value) return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'online' || normalized === 'onine') return 'Online';
  if (normalized === 'offline') return 'Offline';
  return undefined;
}

export function schoolSupportedModes(school: School): SessionStatus[] {
  const declared = (school.supportedModes ?? [])
    .map((mode) => normalizeDeliveryMode(mode))
    .filter((mode): mode is SessionStatus => Boolean(mode));
  const unique = SESSION_MODES.filter((mode) => declared.includes(mode));
  if (unique.length > 0) return unique;
  return [school.sessionStatus];
}

export function schoolSupportsMode(school: School, mode: SessionStatus): boolean {
  return schoolSupportedModes(school).includes(mode);
}

export function normalizeLegacySchool(school: School): School {
  return {
    ...school,
    supportedModes: school.supportedModes?.length ? schoolSupportedModes(school) : school.supportedModes,
  };
}

export function assignmentDeliveryMode(assignment: Assignment): SessionStatus | undefined {
  return normalizeDeliveryMode(assignment.deliveryMode);
}

export function assignmentScheduleState(assignment: Assignment): AssignmentScheduleState {
  return assignment.startTime && assignment.endTime ? 'scheduled' : 'unscheduled';
}

export function normalizeLegacyAssignment(assignment: Assignment): Assignment {
  return {
    ...assignment,
    deliveryMode: assignmentDeliveryMode(assignment),
    startTime: assignment.startTime || undefined,
    endTime: assignment.endTime || undefined,
  };
}

export function assignmentConsumesCapacity(assignment: Assignment, date: string): boolean {
  if (assignmentScheduleState(assignment) !== 'scheduled') return false;
  if (assignment.effectiveFrom && date < assignment.effectiveFrom) return false;
  if (assignment.effectiveTo && date > assignment.effectiveTo) return false;
  const status = assignment.lifecycleStatus ?? 'scheduled';
  return status === 'scheduled';
}

export function unknownCapacityResult(): WorkforceCapacityResult {
  return {
    status: 'unknown',
    totalWorkingMinutes: null,
    occupiedWorkingMinutes: null,
    availableWorkingMinutes: null,
    occupancyPercent: null,
    availabilityPercent: null,
  };
}

function minutesOf(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function intervalMinutes(interval: TimeInterval): number | null {
  const start = minutesOf(interval.startTime);
  const end = minutesOf(interval.endTime);
  if (start === null || end === null || end <= start) return null;
  return end - start;
}

function overlapMinutes(a: TimeInterval, b: TimeInterval): number {
  const aStart = minutesOf(a.startTime);
  const aEnd = minutesOf(a.endTime);
  const bStart = minutesOf(b.startTime);
  const bEnd = minutesOf(b.endTime);
  if (aStart === null || aEnd === null || bStart === null || bEnd === null) return 0;
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function dateInRange(date: string, start: string, end?: string): boolean {
  if (date < start) return false;
  if (end && date > end) return false;
  return true;
}

function known(minutes: number): DailyCapacity {
  if (minutes <= 0) return { status: 'zero', totalWorkingMinutes: 0 };
  return { status: 'known', totalWorkingMinutes: minutes };
}

function unknown(): DailyCapacity {
  return { status: 'unknown', totalWorkingMinutes: null };
}

export function resolveDailyCapacity(input: {
  schedule: TutorSchedule | null;
  date: string;
  weekday: Weekday;
  vacations?: VacationPeriod[];
  exceptions?: ScheduleException[];
}): DailyCapacity {
  const { schedule, date, weekday } = input;
  if (!schedule || (schedule.workingDays.length === 0 && !(schedule.restDays && schedule.restDays.length > 0))) return unknown();
  if (!dateInRange(date, schedule.effectiveFrom, schedule.effectiveTo)) return unknown();
  if (schedule.restDays?.includes(weekday)) return { status: 'zero', totalWorkingMinutes: 0 };

  const vacations = (input.vacations ?? []).filter(
    (vacation) => vacation.tutorId === schedule.tutorId && dateInRange(date, vacation.startsOn, vacation.endsOn)
  );
  if (vacations.some((vacation) => vacation.kind === 'full_day')) {
    return { status: 'zero', totalWorkingMinutes: 0 };
  }

  const day = schedule.workingDays.find((workingDay) => workingDay.weekday === weekday);
  if (!day) return unknown();

  let minutes: number | null = null;
  if (schedule.employmentType === 'Full Time') {
    minutes = day.capacityMinutes ?? FULL_TIME_DAILY_CAPACITY_MINUTES;
  } else if (typeof day.capacityMinutes === 'number') {
    minutes = day.capacityMinutes;
  } else if (day.startTime && day.endTime) {
    minutes = intervalMinutes({ startTime: day.startTime, endTime: day.endTime });
  }
  if (minutes === null) return unknown();

  const window =
    day.startTime && day.endTime ? { startTime: day.startTime, endTime: day.endTime } : null;

  for (const brk of day.breaks ?? []) {
    const breakMinutes = window ? overlapMinutes(window, brk) : intervalMinutes(brk);
    if (breakMinutes) minutes -= breakMinutes;
  }

  for (const vacation of vacations) {
    if (vacation.kind !== 'partial_day' || !vacation.startTime || !vacation.endTime) continue;
    const partial = { startTime: vacation.startTime, endTime: vacation.endTime };
    minutes -= window ? overlapMinutes(window, partial) : intervalMinutes(partial) ?? 0;
  }

  for (const exception of input.exceptions ?? []) {
    if (exception.tutorId !== schedule.tutorId || exception.onDate !== date) continue;
    if (exception.kind !== 'unavailable' && exception.kind !== 'partial_vacation') continue;
    if (!exception.startTime || !exception.endTime) {
      return { status: 'zero', totalWorkingMinutes: 0 };
    }
    const blocked = { startTime: exception.startTime, endTime: exception.endTime };
    minutes -= window ? overlapMinutes(window, blocked) : intervalMinutes(blocked) ?? 0;
  }

  return known(minutes);
}
