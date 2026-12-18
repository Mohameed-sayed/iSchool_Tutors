import type {
  Assignment,
  CapacityStatus,
  EmploymentKind,
  ScheduleException,
  SessionStatus,
  Tutor,
  TutorSchedule,
  VacationPeriod,
  Weekday,
} from '../types/index.ts';
import { FULL_TIME_DAILY_CAPACITY_MINUTES } from './workforceModel.ts';
import { tokenToWeekday } from './warnings.ts';

export interface OccupancyConflict {
  assignmentIds: [string, string];
  overlapMinutes: number;
}

export interface TutorDayResult {
  tutorId: string;
  date: string;
  employmentType: EmploymentKind | null;
  status: CapacityStatus;
  totalWorkingMinutes: number | null;
  unavailableMinutes: number | null;
  occupiedWorkingMinutes: number | null;
  availableWorkingMinutes: number | null;
  occupancyPercent: number | null;
  availabilityPercent: number | null;
  conflictCount: number;
  conflicts: OccupancyConflict[];
  deliveredSessionMinutes: number | null;
  freeIntervals: Array<{ startTime: string; endTime: string }>;
}

export interface TutorRangeResult {
  tutorId: string;
  status: CapacityStatus;
  days: TutorDayResult[];
  totalWorkingMinutes: number | null;
  unavailableMinutes: number | null;
  occupiedWorkingMinutes: number | null;
  availableWorkingMinutes: number | null;
  occupancyPercent: number | null;
  availabilityPercent: number | null;
  conflictCount: number;
}

export interface WorkforceAggregateResult {
  status: CapacityStatus;
  totalWorkingMinutes: number | null;
  occupiedWorkingMinutes: number | null;
  availableWorkingMinutes: number | null;
  occupancyPercent: number | null;
  availabilityPercent: number | null;
  unknownTutorCount: number;
  byEmploymentType: Partial<Record<EmploymentKind, {
    totalWorkingMinutes: number;
    occupiedWorkingMinutes: number;
    availableWorkingMinutes: number;
    occupancyPercent: number | null;
    availabilityPercent: number | null;
  }>>;
  tutors: Array<TutorDayResult | TutorRangeResult>;
}

export interface TutorAssignmentReadiness {
  tutorId: string;
  employmentType: string | null;
  status: CapacityStatus;
  remainingWorkingMinutes: number | null;
  conflicts: OccupancyConflict[];
  freeIntervals: Array<{ startTime: string; endTime: string }>;
  modeSuitable: boolean | null;
}

interface MinuteInterval {
  start: number;
  end: number;
}

interface DayInput {
  tutor: Tutor;
  schedule: TutorSchedule | null;
  date: string;
  asOfDate: string;
  assignments: Assignment[];
  vacations?: VacationPeriod[];
  exceptions?: ScheduleException[];
}

function unknownDay(tutor: Tutor, date: string, conflicts: OccupancyConflict[] = []): TutorDayResult {
  return {
    tutorId: tutor.id,
    date,
    employmentType: employmentOf(tutor, null),
    status: 'unknown',
    totalWorkingMinutes: null,
    unavailableMinutes: null,
    occupiedWorkingMinutes: null,
    availableWorkingMinutes: null,
    occupancyPercent: null,
    availabilityPercent: null,
    conflictCount: conflicts.length,
    conflicts,
    deliveredSessionMinutes: null,
    freeIntervals: [],
  };
}

function employmentOf(tutor: Tutor, schedule: TutorSchedule | null): EmploymentKind | null {
  if (schedule) return schedule.employmentType;
  if (tutor.employmentType === 'Full Time' || tutor.employmentType === 'Part Time') return tutor.employmentType;
  return null;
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

function toClock(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function intervalOf(startTime?: string, endTime?: string): MinuteInterval | null {
  const start = parseMinutes(startTime);
  const end = parseMinutes(endTime);
  // Current model stores clock times only. end <= start is incomplete, including midnight wraps.
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}

function mergeIntervals(intervals: MinuteInterval[]): MinuteInterval[] {
  const sorted = intervals.filter((item) => item.end > item.start).sort((a, b) => a.start - b.start);
  const merged: MinuteInterval[] = [];
  for (const item of sorted) {
    const last = merged[merged.length - 1];
    if (!last || item.start > last.end) merged.push({ ...item });
    else last.end = Math.max(last.end, item.end);
  }
  return merged;
}

function lengthOf(intervals: MinuteInterval[]): number {
  return mergeIntervals(intervals).reduce((sum, item) => sum + (item.end - item.start), 0);
}

function intersect(a: MinuteInterval, b: MinuteInterval): MinuteInterval | null {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return end > start ? { start, end } : null;
}

function intersectAll(intervals: MinuteInterval[], window: MinuteInterval): MinuteInterval[] {
  return intervals.map((item) => intersect(item, window)).filter((item): item is MinuteInterval => Boolean(item));
}

function subtractIntervals(base: MinuteInterval[], cuts: MinuteInterval[]): MinuteInterval[] {
  let remaining = mergeIntervals(base);
  for (const cut of mergeIntervals(cuts)) {
    const next: MinuteInterval[] = [];
    for (const item of remaining) {
      if (cut.end <= item.start || cut.start >= item.end) {
        next.push(item);
        continue;
      }
      if (cut.start > item.start) next.push({ start: item.start, end: cut.start });
      if (cut.end < item.end) next.push({ start: cut.end, end: item.end });
    }
    remaining = next;
  }
  return remaining;
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00`);
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateInRange(date: string, start: string, end?: string): boolean {
  if (date < start) return false;
  if (end && date > end) return false;
  return true;
}

function percent(part: number, total: number): number | null {
  if (total <= 0) return null;
  return (part / total) * 100;
}

function assignmentAppliesOnDate(assignment: Assignment, date: string, weekday: Weekday): boolean | 'incomplete' {
  if (assignment.effectiveFrom && date < assignment.effectiveFrom) return false;
  if (assignment.effectiveTo && date > assignment.effectiveTo) return false;
  if (assignment.dates.length === 0) {
    return assignment.startTime && assignment.endTime ? 'incomplete' : false;
  }
  return assignment.dates.some((token) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(token)) return token === date;
    return tokenToWeekday(token) === weekday;
  });
}

function occupiesFutureCapacity(assignment: Assignment): boolean {
  const status = assignment.lifecycleStatus ?? 'scheduled';
  // Completed sessions are reported separately and do not consume future capacity.
  return status === 'scheduled';
}

function detectConflicts(sessions: Array<{ id: string; interval: MinuteInterval }>): OccupancyConflict[] {
  const conflicts: OccupancyConflict[] = [];
  for (let i = 0; i < sessions.length; i++) {
    for (let j = i + 1; j < sessions.length; j++) {
      const overlap = intersect(sessions[i].interval, sessions[j].interval);
      if (!overlap) continue;
      const ids = [sessions[i].id, sessions[j].id].sort() as [string, string];
      conflicts.push({ assignmentIds: ids, overlapMinutes: overlap.end - overlap.start });
    }
  }
  return conflicts;
}

export function calculateTutorDay(input: DayInput): TutorDayResult {
  const { tutor, schedule, date } = input;
  const weekday = tokenToWeekday(date);
  if (!weekday) return unknownDay(tutor, date);

  const tutorAssignments = input.assignments.filter((assignment) => assignment.tutorId === tutor.id);
  const applicable: Array<{ assignment: Assignment; interval: MinuteInterval }> = [];
  for (const assignment of tutorAssignments) {
    const applies = assignmentAppliesOnDate(assignment, date, weekday);
    if (applies === 'incomplete') return unknownDay(tutor, date);
    if (!applies) continue;
    if (!assignment.startTime || !assignment.endTime) continue; // legacy day-level rows stay unscheduled
    const interval = intervalOf(assignment.startTime, assignment.endTime);
    if (!interval) return unknownDay(tutor, date);
    if (schedule?.timezone && assignment.timezone && schedule.timezone !== assignment.timezone) {
      return unknownDay(tutor, date);
    }
    applicable.push({ assignment, interval });
  }

  const occupying = applicable.filter(({ assignment }) => occupiesFutureCapacity(assignment));
  const conflicts = detectConflicts(occupying.map(({ assignment, interval }) => ({ id: assignment.id, interval })));

  if (!schedule || (schedule.workingDays.length === 0 && !(schedule.restDays && schedule.restDays.length > 0))) {
    return unknownDay(tutor, date, conflicts);
  }
  if (!dateInRange(date, schedule.effectiveFrom, schedule.effectiveTo)) return unknownDay(tutor, date, conflicts);

  const vacations = (input.vacations ?? []).filter(
    (vacation) => vacation.tutorId === tutor.id && dateInRange(date, vacation.startsOn, vacation.endsOn)
  );
  if (vacations.some((vacation) => vacation.kind === 'partial_day' && (!vacation.startTime || !vacation.endTime))) {
    return unknownDay(tutor, date, conflicts);
  }

  const delivered = applicable
    .filter(({ assignment }) => (assignment.lifecycleStatus ?? 'scheduled') === 'completed')
    .reduce((sum, item) => sum + (item.interval.end - item.interval.start), 0);

  const restDays = schedule.restDays;
  if (restDays?.includes(weekday)) {
    return {
      tutorId: tutor.id,
      date,
      employmentType: schedule.employmentType,
      status: 'zero',
      totalWorkingMinutes: 0,
      unavailableMinutes: 0,
      occupiedWorkingMinutes: 0,
      availableWorkingMinutes: 0,
      occupancyPercent: null,
      availabilityPercent: null,
      conflictCount: conflicts.length,
      conflicts,
      deliveredSessionMinutes: delivered,
      freeIntervals: [],
    };
  }

  let day = schedule.workingDays.find((workingDay) => workingDay.weekday === weekday) ?? null;
  const exceptions = (input.exceptions ?? []).filter((exception) => exception.tutorId === tutor.id && exception.onDate === date);
  const replacement = exceptions.find((exception) => exception.kind === 'replace_day');
  if (replacement) {
    if (!replacement.startTime || !replacement.endTime) return unknownDay(tutor, date, conflicts);
    day = { weekday, startTime: replacement.startTime, endTime: replacement.endTime, breaks: day?.breaks };
  }

  if (vacations.some((vacation) => vacation.kind === 'full_day')) {
    return {
      tutorId: tutor.id,
      date,
      employmentType: schedule.employmentType,
      status: 'zero',
      totalWorkingMinutes: 0,
      unavailableMinutes: day
        ? schedule.employmentType === 'Full Time'
          ? (day.capacityMinutes ?? FULL_TIME_DAILY_CAPACITY_MINUTES)
          : Math.max(0, (intervalOf(day.startTime, day.endTime)?.end ?? 0) - (intervalOf(day.startTime, day.endTime)?.start ?? 0))
        : 0,
      occupiedWorkingMinutes: 0,
      availableWorkingMinutes: 0,
      occupancyPercent: null,
      availabilityPercent: null,
      conflictCount: conflicts.length,
      conflicts,
      deliveredSessionMinutes: delivered,
      freeIntervals: [],
    };
  }

  if (!day) {
    // Confirmed rest days already returned zero. An omitted weekday is missing
    // configuration, including legacy schedules that never stored restDays.
    return unknownDay(tutor, date, conflicts);
  }

  const window = intervalOf(day.startTime, day.endTime);
  if (!window) return unknownDay(tutor, date, conflicts);

  const unavailableCuts: MinuteInterval[] = [];
  for (const brk of day.breaks ?? []) {
    const interval = intervalOf(brk.startTime, brk.endTime);
    if (!interval) return unknownDay(tutor, date, conflicts);
    unavailableCuts.push(interval);
  }
  for (const vacation of vacations) {
    if (vacation.kind !== 'partial_day') continue;
    const interval = intervalOf(vacation.startTime, vacation.endTime);
    if (!interval) return unknownDay(tutor, date, conflicts);
    unavailableCuts.push(interval);
  }
  for (const exception of exceptions) {
    if (exception.kind === 'replace_day' || exception.kind === 'extra') continue;
    if (!exception.startTime || !exception.endTime) {
      return {
        tutorId: tutor.id,
        date,
        employmentType: schedule.employmentType,
        status: 'zero',
        totalWorkingMinutes: 0,
        unavailableMinutes: window.end - window.start,
        occupiedWorkingMinutes: 0,
        availableWorkingMinutes: 0,
        occupancyPercent: null,
        availabilityPercent: null,
        conflictCount: conflicts.length,
        conflicts,
        deliveredSessionMinutes: delivered,
        freeIntervals: [],
      };
    }
    const interval = intervalOf(exception.startTime, exception.endTime);
    if (!interval) return unknownDay(tutor, date, conflicts);
    unavailableCuts.push(interval);
  }

  const extraWindows = exceptions
    .filter((exception) => exception.kind === 'extra')
    .map((exception) => intervalOf(exception.startTime, exception.endTime));
  if (extraWindows.some((item) => item === null)) return unknownDay(tutor, date, conflicts);

  const openWindows = mergeIntervals([window, ...(extraWindows as MinuteInterval[])]);
  const workingIntervals = subtractIntervals(openWindows, unavailableCuts);
  const windowMinutes = lengthOf(openWindows);
  const workingMinutesRaw = lengthOf(workingIntervals);
  const unavailableMinutes = Math.max(0, windowMinutes - workingMinutesRaw);

  // Full-Time default remains 480, but configured clock windows cannot invent extra hours.
  const grossCap =
    schedule.employmentType === 'Full Time'
      ? Math.min(day.capacityMinutes ?? FULL_TIME_DAILY_CAPACITY_MINUTES, windowMinutes)
      : (day.capacityMinutes ?? windowMinutes);
  const cappedWorking = Math.min(grossCap, workingMinutesRaw);

  const occupiedUnion = mergeIntervals(
    occupying.flatMap(({ interval }) => intersectAll(workingIntervals, interval))
  );
  const occupiedWorkingMinutes = Math.min(cappedWorking, lengthOf(occupiedUnion));
  const availableWorkingMinutes = Math.max(0, cappedWorking - occupiedWorkingMinutes);
  const freeIntervals = subtractIntervals(workingIntervals, occupiedUnion).map((item) => ({
    startTime: toClock(item.start),
    endTime: toClock(item.end),
  }));

  const status: CapacityStatus = cappedWorking <= 0 ? 'zero' : 'known';
  return {
    tutorId: tutor.id,
    date,
    employmentType: schedule.employmentType,
    status,
    totalWorkingMinutes: cappedWorking,
    unavailableMinutes,
    occupiedWorkingMinutes,
    availableWorkingMinutes,
    occupancyPercent: percent(occupiedWorkingMinutes, cappedWorking),
    availabilityPercent: percent(availableWorkingMinutes, cappedWorking),
    conflictCount: conflicts.length,
    conflicts,
    deliveredSessionMinutes: delivered,
    freeIntervals,
  };
}

function summarizeDays(tutorId: string, days: TutorDayResult[]): TutorRangeResult {
  if (days.some((day) => day.status === 'unknown')) {
    return {
      tutorId,
      status: 'unknown',
      days,
      totalWorkingMinutes: null,
      unavailableMinutes: null,
      occupiedWorkingMinutes: null,
      availableWorkingMinutes: null,
      occupancyPercent: null,
      availabilityPercent: null,
      conflictCount: days.reduce((sum, day) => sum + day.conflictCount, 0),
    };
  }
  const totalWorkingMinutes = days.reduce((sum, day) => sum + (day.totalWorkingMinutes ?? 0), 0);
  const unavailableMinutes = days.reduce((sum, day) => sum + (day.unavailableMinutes ?? 0), 0);
  const occupiedWorkingMinutes = days.reduce((sum, day) => sum + (day.occupiedWorkingMinutes ?? 0), 0);
  const availableWorkingMinutes = days.reduce((sum, day) => sum + (day.availableWorkingMinutes ?? 0), 0);
  return {
    tutorId,
    status: totalWorkingMinutes <= 0 ? 'zero' : 'known',
    days,
    totalWorkingMinutes,
    unavailableMinutes,
    occupiedWorkingMinutes,
    availableWorkingMinutes,
    occupancyPercent: percent(occupiedWorkingMinutes, totalWorkingMinutes),
    availabilityPercent: percent(availableWorkingMinutes, totalWorkingMinutes),
    conflictCount: days.reduce((sum, day) => sum + day.conflictCount, 0),
  };
}

export function calculateTutorRange(input: {
  tutor: Tutor;
  schedule: TutorSchedule | null;
  startDate: string;
  endDate: string;
  asOfDate: string;
  assignments: Assignment[];
  vacations?: VacationPeriod[];
  exceptions?: ScheduleException[];
}): TutorRangeResult {
  const days: TutorDayResult[] = [];
  for (let date = input.startDate; date <= input.endDate; date = addDays(date, 1)) {
    days.push(calculateTutorDay({ ...input, date }));
  }
  return summarizeDays(input.tutor.id, days);
}

export function calculateTutorWeek(input: {
  tutor: Tutor;
  schedule: TutorSchedule | null;
  weekStart: string;
  asOfDate: string;
  assignments: Assignment[];
  vacations?: VacationPeriod[];
  exceptions?: ScheduleException[];
}): TutorRangeResult {
  return calculateTutorRange({
    ...input,
    startDate: input.weekStart,
    endDate: addDays(input.weekStart, 6),
  });
}

function aggregateTutorResults(results: Array<TutorDayResult | TutorRangeResult>, employment: Array<EmploymentKind | null>): WorkforceAggregateResult {
  const unknownTutorCount = results.filter((result) => result.status === 'unknown').length;
  const known = results.filter((result) => result.status !== 'unknown');
  if (known.length === 0) {
    return {
      status: 'unknown',
      totalWorkingMinutes: null,
      occupiedWorkingMinutes: null,
      availableWorkingMinutes: null,
      occupancyPercent: null,
      availabilityPercent: null,
      unknownTutorCount,
      byEmploymentType: {},
      tutors: results,
    };
  }
  const totalWorkingMinutes = known.reduce((sum, result) => sum + (result.totalWorkingMinutes ?? 0), 0);
  const occupiedWorkingMinutes = known.reduce((sum, result) => sum + (result.occupiedWorkingMinutes ?? 0), 0);
  const availableWorkingMinutes = known.reduce((sum, result) => sum + (result.availableWorkingMinutes ?? 0), 0);
  const byEmploymentType: WorkforceAggregateResult['byEmploymentType'] = {};
  const knownEmployment = results
    .map((result, index) => ({ result, employment: employment[index] }))
    .filter((item) => item.result.status !== 'unknown');
  for (const kind of ['Full Time', 'Part Time'] as EmploymentKind[]) {
    const subset = knownEmployment.filter((item) => item.employment === kind);
    if (subset.length === 0) continue;
    const total = subset.reduce((sum, item) => sum + (item.result.totalWorkingMinutes ?? 0), 0);
    const occupied = subset.reduce((sum, item) => sum + (item.result.occupiedWorkingMinutes ?? 0), 0);
    const available = subset.reduce((sum, item) => sum + (item.result.availableWorkingMinutes ?? 0), 0);
    byEmploymentType[kind] = {
      totalWorkingMinutes: total,
      occupiedWorkingMinutes: occupied,
      availableWorkingMinutes: available,
      occupancyPercent: percent(occupied, total),
      availabilityPercent: percent(available, total),
    };
  }
  return {
    status: totalWorkingMinutes <= 0 ? 'zero' : 'known',
    totalWorkingMinutes,
    occupiedWorkingMinutes,
    availableWorkingMinutes,
    occupancyPercent: percent(occupiedWorkingMinutes, totalWorkingMinutes),
    availabilityPercent: percent(availableWorkingMinutes, totalWorkingMinutes),
    unknownTutorCount,
    byEmploymentType,
    tutors: results,
  };
}

export function calculateWorkforceDay(input: {
  date: string;
  asOfDate: string;
  tutors: Tutor[];
  schedules: TutorSchedule[];
  assignments: Assignment[];
  vacations?: VacationPeriod[];
  exceptions?: ScheduleException[];
}): WorkforceAggregateResult {
  const days = input.tutors.map((tutor) =>
    calculateTutorDay({
      tutor,
      schedule: input.schedules.find((schedule) => schedule.tutorId === tutor.id) ?? null,
      date: input.date,
      asOfDate: input.asOfDate,
      assignments: input.assignments,
      vacations: input.vacations,
      exceptions: input.exceptions,
    })
  );
  return aggregateTutorResults(
    days,
    days.map((day) => day.employmentType)
  );
}

export function calculateWorkforceWeek(input: {
  weekStart: string;
  asOfDate: string;
  tutors: Tutor[];
  schedules: TutorSchedule[];
  assignments: Assignment[];
  vacations?: VacationPeriod[];
  exceptions?: ScheduleException[];
}): WorkforceAggregateResult {
  const weeks = input.tutors.map((tutor) =>
    calculateTutorWeek({
      tutor,
      schedule: input.schedules.find((schedule) => schedule.tutorId === tutor.id) ?? null,
      weekStart: input.weekStart,
      asOfDate: input.asOfDate,
      assignments: input.assignments,
      vacations: input.vacations,
      exceptions: input.exceptions,
    })
  );
  return aggregateTutorResults(
    weeks,
    input.tutors.map((tutor, index) => weeks[index].days.find((day) => day.employmentType)?.employmentType ?? employmentOf(tutor, null))
  );
}

export function calculateWorkforceRange(input: {
  startDate: string;
  endDate: string;
  asOfDate: string;
  tutors: Tutor[];
  schedules: TutorSchedule[];
  assignments: Assignment[];
  vacations?: VacationPeriod[];
  exceptions?: ScheduleException[];
}): WorkforceAggregateResult {
  const ranges = input.tutors.map((tutor) =>
    calculateTutorRange({
      tutor,
      schedule: input.schedules.find((schedule) => schedule.tutorId === tutor.id) ?? null,
      startDate: input.startDate,
      endDate: input.endDate,
      asOfDate: input.asOfDate,
      assignments: input.assignments,
      vacations: input.vacations,
      exceptions: input.exceptions,
    })
  );
  return aggregateTutorResults(
    ranges,
    input.tutors.map((tutor, index) => ranges[index].days.find((day) => day.employmentType)?.employmentType ?? employmentOf(tutor, null))
  );
}

export function tutorAssignmentReadiness(input: DayInput & {
  startTime: string;
  endTime: string;
  deliveryMode?: SessionStatus;
  schoolModes?: SessionStatus[];
}): TutorAssignmentReadiness {
  const day = calculateTutorDay(input);
  const requested = intervalOf(input.startTime, input.endTime);
  const existing = input.assignments
    .filter((assignment) => assignment.tutorId === input.tutor.id && assignment.startTime && assignment.endTime)
    .map((assignment) => ({ id: assignment.id, interval: intervalOf(assignment.startTime, assignment.endTime) }))
    .filter((item): item is { id: string; interval: MinuteInterval } => Boolean(item.interval));
  const requestConflicts = requested
    ? detectConflicts([{ id: 'REQUEST', interval: requested }, ...existing]).filter((conflict) => conflict.assignmentIds.includes('REQUEST'))
    : [];
  const modeSuitable =
    input.deliveryMode && input.schoolModes
      ? input.schoolModes.includes(input.deliveryMode)
      : null;
  return {
    tutorId: input.tutor.id,
    employmentType: input.tutor.employmentType ?? day.employmentType,
    status: day.status,
    remainingWorkingMinutes: day.availableWorkingMinutes,
    conflicts: [...day.conflicts, ...requestConflicts],
    freeIntervals: day.freeIntervals,
    modeSuitable,
  };
}
