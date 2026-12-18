import type {
  Assignment,
  BoardState,
  CapacityStatus,
  EmploymentKind,
  School,
  SessionKind,
  SessionStatus,
  Tutor,
  TutorSchedule,
} from '../types/index.ts';
import {
  calculateTutorRange,
  calculateWorkforceRange,
  type OccupancyConflict,
  type TutorDayResult,
  type TutorRangeResult,
  type WorkforceAggregateResult,
} from './occupancyEngine.ts';
import { assignmentDeliveryMode, schoolSupportedModes } from './workforceModel.ts';
import { tokenToWeekday } from './warnings.ts';

export type WorkforceSortKey = 'name' | 'occupancy' | 'availability' | 'capacity' | 'conflicts';
export type WorkforceSortDir = 'asc' | 'desc';

export interface WorkforcePeriod {
  startDate: string;
  endDate: string;
  asOfDate: string;
}

export interface WorkforceTutorRow {
  tutorId: string;
  name: string;
  employmentType: EmploymentKind | string | null;
  deliveryModes: SessionStatus[];
  governorates: string[];
  totalWorkingMinutes: number | null;
  occupiedWorkingMinutes: number | null;
  availableWorkingMinutes: number | null;
  occupancyPercent: number | null;
  availabilityPercent: number | null;
  status: CapacityStatus;
  conflictCount: number;
  conflicts: OccupancyConflict[];
}

export interface WorkforceFilters {
  search?: string;
  employmentType?: string;
  mode?: SessionStatus | 'ALL';
  governorate?: string;
  availability?: 'ALL' | 'available' | 'zero' | 'unknown';
  conflict?: 'ALL' | 'with' | 'without';
}

export interface WorkforceKpis {
  totalTutors: number;
  fullTimeTutors: number;
  partTimeTutors: number;
  totalWorkingMinutes: number | null;
  occupiedWorkingMinutes: number | null;
  availableWorkingMinutes: number | null;
  occupancyPercent: number | null;
  availabilityPercent: number | null;
  conflictCount: number;
  unknownTutorCount: number;
  status: CapacityStatus;
}

export interface WorkforceSnapshot {
  period: WorkforcePeriod;
  emptyWorkforce: boolean;
  emptyAssignments: boolean;
  kpis: WorkforceKpis;
  rows: WorkforceTutorRow[];
  aggregate: WorkforceAggregateResult;
}

export interface TutorDayView {
  date: string;
  weekday: string;
  result: TutorDayResult;
  scheduleStatus: CapacityStatus;
  workingHours: string | null;
  breaks: Array<{ startTime: string; endTime: string }>;
  vacations: string[];
  unavailable: string[];
  sessions: Array<{
    assignmentId: string;
    schoolId: string;
    schoolName: string;
    sessionKind: SessionKind | 'Not stored';
    deliveryMode: SessionStatus | 'Not stored';
    startTime: string | null;
    endTime: string | null;
    lifecycleStatus: string;
    conflict: boolean;
  }>;
}

export interface TutorWorkforceDetail {
  tutor: Tutor;
  schedule: TutorSchedule | null;
  range: TutorRangeResult;
  deliveryModes: SessionStatus[];
  assignedSchools: Array<{ id: string; name: string; modes: SessionStatus[]; government: string }>;
  permanentSessions: Assignment[];
  temporarySessions: Assignment[];
  untypedSessions: Assignment[];
  deliveredMinutes: number | null;
  days: TutorDayView[];
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00`);
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function localToday(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function saturdayOfWeek(isoDate: string): string {
  const date = new Date(`${isoDate}T12:00:00`);
  const diffToSat = (date.getDay() + 1) % 7;
  return addDays(isoDate, -diffToSat);
}

export function weekDates(saturday: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(saturday, index));
}

export function formatCapacityValue(value: number | null, status: CapacityStatus): string {
  if (status === 'unknown' || value === null) return 'UNKNOWN';
  return String(value);
}

export function formatPercentValue(value: number | null, status: CapacityStatus): string {
  if (status === 'unknown') return 'UNKNOWN';
  if (value === null) return '—';
  return `${value.toFixed(1)}%`;
}

function scheduleForTutor(board: BoardState, tutorId: string): TutorSchedule | null {
  return (board.schedules ?? []).find((schedule) => schedule.tutorId === tutorId) ?? null;
}

function employmentOf(tutor: Tutor, schedule: TutorSchedule | null): EmploymentKind | string | null {
  if (schedule) return schedule.employmentType;
  if (tutor.employmentType) return tutor.employmentType;
  return null;
}

function uniqueConflicts(days: TutorDayResult[]): OccupancyConflict[] {
  const seen = new Set<string>();
  const conflicts: OccupancyConflict[] = [];
  for (const day of days) {
    for (const conflict of day.conflicts) {
      const key = `${day.date}:${conflict.assignmentIds.join(':')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      conflicts.push(conflict);
    }
  }
  return conflicts;
}

function tutorDeliveryModes(tutorId: string, assignments: Assignment[]): SessionStatus[] {
  const modes = new Set<SessionStatus>();
  for (const assignment of assignments) {
    if (assignment.tutorId !== tutorId) continue;
    const mode = assignmentDeliveryMode(assignment);
    if (mode) modes.add(mode);
  }
  return (['Online', 'Offline'] as SessionStatus[]).filter((mode) => modes.has(mode));
}

function tutorGovernorates(tutorId: string, assignments: Assignment[], schools: School[]): string[] {
  const schoolMap = new Map(schools.map((school) => [school.id, school]));
  const values = new Set<string>();
  for (const assignment of assignments) {
    if (assignment.tutorId !== tutorId) continue;
    const government = schoolMap.get(assignment.schoolId)?.government?.trim();
    if (government) values.add(government);
  }
  return [...values].sort();
}

export function buildWorkforceSnapshot(board: BoardState, period: WorkforcePeriod): WorkforceSnapshot {
  const startDate = period.startDate <= period.endDate ? period.startDate : period.endDate;
  const endDate = period.startDate <= period.endDate ? period.endDate : period.startDate;
  const normalized = { ...period, startDate, endDate };
  const schedules = board.schedules ?? [];
  const aggregate = calculateWorkforceRange({
    startDate,
    endDate,
    asOfDate: period.asOfDate,
    tutors: board.tutors,
    schedules,
    assignments: board.assignments,
    vacations: board.vacations,
    exceptions: board.scheduleExceptions,
  });

  const rows = board.tutors.map((tutor) => {
    const range = calculateTutorRange({
      tutor,
      schedule: scheduleForTutor(board, tutor.id),
      startDate,
      endDate,
      asOfDate: period.asOfDate,
      assignments: board.assignments,
      vacations: board.vacations,
      exceptions: board.scheduleExceptions,
    });
    return {
      tutorId: tutor.id,
      name: tutor.name,
      employmentType: employmentOf(tutor, scheduleForTutor(board, tutor.id)),
      deliveryModes: tutorDeliveryModes(tutor.id, board.assignments),
      governorates: tutorGovernorates(tutor.id, board.assignments, board.schools),
      totalWorkingMinutes: range.totalWorkingMinutes,
      occupiedWorkingMinutes: range.occupiedWorkingMinutes,
      availableWorkingMinutes: range.availableWorkingMinutes,
      occupancyPercent: range.occupancyPercent,
      availabilityPercent: range.availabilityPercent,
      status: range.status,
      conflictCount: range.conflictCount,
      conflicts: uniqueConflicts(range.days),
    };
  });

  return {
    period: normalized,
    emptyWorkforce: board.tutors.length === 0,
    emptyAssignments: board.assignments.length === 0,
    kpis: {
      totalTutors: board.tutors.length,
      fullTimeTutors: rows.filter((row) => row.employmentType === 'Full Time').length,
      partTimeTutors: rows.filter((row) => row.employmentType === 'Part Time').length,
      totalWorkingMinutes: aggregate.totalWorkingMinutes,
      occupiedWorkingMinutes: aggregate.occupiedWorkingMinutes,
      availableWorkingMinutes: aggregate.availableWorkingMinutes,
      occupancyPercent: aggregate.occupancyPercent,
      availabilityPercent: aggregate.availabilityPercent,
      conflictCount: rows.reduce((sum, row) => sum + row.conflictCount, 0),
      unknownTutorCount: aggregate.unknownTutorCount,
      status: board.tutors.length === 0 ? 'zero' : aggregate.status,
    },
    rows,
    aggregate,
  };
}

export function filterTutorRows(rows: WorkforceTutorRow[], filters: WorkforceFilters): WorkforceTutorRow[] {
  const search = filters.search?.trim().toLowerCase() ?? '';
  return rows.filter((row) => {
    if (filters.employmentType && filters.employmentType !== 'ALL' && row.employmentType !== filters.employmentType) {
      return false;
    }
    if (filters.mode && filters.mode !== 'ALL' && !row.deliveryModes.includes(filters.mode)) return false;
    if (filters.governorate && filters.governorate !== 'ALL' && !row.governorates.includes(filters.governorate)) {
      return false;
    }
    if (filters.availability === 'unknown' && row.status !== 'unknown') return false;
    if (filters.availability === 'zero' && row.status !== 'zero') return false;
    if (filters.availability === 'available' && !(row.status === 'known' && (row.availableWorkingMinutes ?? 0) > 0)) {
      return false;
    }
    if (filters.conflict === 'with' && row.conflictCount === 0) return false;
    if (filters.conflict === 'without' && row.conflictCount > 0) return false;
    if (search) {
      const hay = `${row.tutorId} ${row.name}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

function compareNullable(a: number | null, b: number | null, dir: WorkforceSortDir): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === 'asc' ? a - b : b - a;
}

export function sortTutorRows(rows: WorkforceTutorRow[], key: WorkforceSortKey, dir: WorkforceSortDir): WorkforceTutorRow[] {
  return [...rows].sort((left, right) => {
    if (key === 'name') {
      const cmp = left.name.localeCompare(right.name);
      return dir === 'asc' ? cmp : -cmp;
    }
    if (key === 'occupancy') return compareNullable(left.occupancyPercent, right.occupancyPercent, dir);
    if (key === 'availability') return compareNullable(left.availabilityPercent, right.availabilityPercent, dir);
    if (key === 'capacity') return compareNullable(left.totalWorkingMinutes, right.totalWorkingMinutes, dir);
    return compareNullable(left.conflictCount, right.conflictCount, dir);
  });
}

export function assignmentOccursOnDate(assignment: Assignment, date: string): boolean {
  if (assignment.effectiveFrom && date < assignment.effectiveFrom) return false;
  if (assignment.effectiveTo && date > assignment.effectiveTo) return false;
  const weekday = tokenToWeekday(date);
  if (!weekday) return false;
  if (assignment.dates.length === 0) return false;
  return assignment.dates.some((token) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(token)) return token === date;
    return tokenToWeekday(token) === weekday;
  });
}

export function buildTutorWorkforceDetail(board: BoardState, tutorId: string, period: WorkforcePeriod): TutorWorkforceDetail | null {
  const tutor = board.tutors.find((item) => item.id === tutorId);
  if (!tutor) return null;
  const startDate = period.startDate <= period.endDate ? period.startDate : period.endDate;
  const endDate = period.startDate <= period.endDate ? period.endDate : period.startDate;
  const schedule = scheduleForTutor(board, tutor.id);
  const range = calculateTutorRange({
    tutor,
    schedule,
    startDate,
    endDate,
    asOfDate: period.asOfDate,
    assignments: board.assignments,
    vacations: board.vacations,
    exceptions: board.scheduleExceptions,
  });
  const schoolMap = new Map(board.schools.map((school) => [school.id, school]));
  const tutorAssignments = board.assignments.filter((assignment) => assignment.tutorId === tutor.id);
  const assignedSchools = [...new Set(tutorAssignments.map((assignment) => assignment.schoolId))]
    .map((id) => schoolMap.get(id))
    .filter((school): school is School => Boolean(school))
    .map((school) => ({
      id: school.id,
      name: school.name,
      modes: schoolSupportedModes(school),
      government: school.government,
    }));

  const days = range.days.map((result) => {
    const workingDay = schedule?.workingDays.find((day) => day.weekday === tokenToWeekday(result.date));
    const conflictIds = new Set(result.conflicts.flatMap((conflict) => conflict.assignmentIds));
    const sessions = tutorAssignments
      .filter((assignment) => assignmentOccursOnDate(assignment, result.date))
      .map((assignment) => ({
        assignmentId: assignment.id,
        schoolId: assignment.schoolId,
        schoolName: schoolMap.get(assignment.schoolId)?.name ?? assignment.schoolId,
        sessionKind: (assignment.sessionKind ?? 'Not stored') as SessionKind | 'Not stored',
        deliveryMode: (assignmentDeliveryMode(assignment) ?? 'Not stored') as SessionStatus | 'Not stored',
        startTime: assignment.startTime ?? null,
        endTime: assignment.endTime ?? null,
        lifecycleStatus: assignment.lifecycleStatus ?? 'scheduled',
        conflict: conflictIds.has(assignment.id),
      }));
    const vacations = (board.vacations ?? [])
      .filter((vacation) => vacation.tutorId === tutor.id && result.date >= vacation.startsOn && result.date <= vacation.endsOn)
      .map((vacation) =>
        vacation.kind === 'full_day'
          ? 'Full-day vacation'
          : `Partial vacation ${vacation.startTime ?? 'UNKNOWN'}–${vacation.endTime ?? 'UNKNOWN'}`
      );
    const unavailable = (board.scheduleExceptions ?? [])
      .filter((exception) => exception.tutorId === tutor.id && exception.onDate === result.date)
      .map((exception) => `${exception.kind}${exception.startTime && exception.endTime ? ` ${exception.startTime}–${exception.endTime}` : ''}`);
    return {
      date: result.date,
      weekday: tokenToWeekday(result.date) ?? 'UNKNOWN',
      result,
      scheduleStatus: result.status,
      workingHours:
        result.status === 'unknown'
          ? null
          : schedule?.restDays?.includes(tokenToWeekday(result.date) ?? 'Sat')
            ? 'Weekly rest day'
            : workingDay?.startTime && workingDay.endTime
              ? `${workingDay.startTime}–${workingDay.endTime}`
              : result.status === 'zero'
                ? 'Off / zero capacity'
                : null,
      breaks: workingDay?.breaks ?? [],
      vacations,
      unavailable,
      sessions,
    };
  });

  const deliveredValues = range.days
    .map((day) => day.deliveredSessionMinutes)
    .filter((value): value is number => value !== null);

  return {
    tutor,
    schedule,
    range,
    deliveryModes: tutorDeliveryModes(tutor.id, board.assignments),
    assignedSchools,
    permanentSessions: tutorAssignments.filter((assignment) => assignment.sessionKind === 'Permanent'),
    temporarySessions: tutorAssignments.filter((assignment) => assignment.sessionKind === 'Temporary'),
    untypedSessions: tutorAssignments.filter((assignment) => !assignment.sessionKind),
    deliveredMinutes: deliveredValues.length === 0 ? null : deliveredValues.reduce((sum, value) => sum + value, 0),
    days,
  };
}

export function schoolModeRows(schools: School[]): Array<{ id: string; name: string; modes: SessionStatus[]; government: string }> {
  return schools.map((school) => ({
    id: school.id,
    name: school.name,
    modes: schoolSupportedModes(school),
    government: school.government,
  }));
}
