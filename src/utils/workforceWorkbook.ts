import * as XLSX from 'xlsx';
import type { EmploymentKind, SessionKind, SessionStatus, TutorLanguage, Weekday } from '../types/index.ts';
import { FULL_TIME_DAILY_CAPACITY_MINUTES } from './workforceModel.ts';

const WEEKDAY_NAMES = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;
const WEEKDAY_CODES: Weekday[] = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export type WorkforceIssueLevel = 'error' | 'warning' | 'unresolved';

export interface WorkforceSourceRef {
  sheet: string;
  excelRow: number;
  column?: string;
}

export interface WorkforceIssue {
  level: WorkforceIssueLevel;
  code: string;
  message: string;
  source: WorkforceSourceRef;
  tutorId?: string;
}

export interface WorkforceTutorIR {
  id: string;
  name: string;
  language: TutorLanguage | null;
  employmentType: EmploymentKind | null;
  governorate: string | null;
  restDayPattern: Weekday[];
  restDayPatternRaw: string;
  source: WorkforceSourceRef;
}

export interface WorkforceVacationFlagIR {
  tutorId: string;
  weekday: Weekday;
  flag: 'TRUE' | 'FALSE' | 'UNKNOWN';
  source: WorkforceSourceRef;
}

export interface WorkforceBookedBlockIR {
  tutorId: string;
  weekday: Weekday;
  startTime: string | null;
  endTime: null;
  hourLabel: string;
  organization: string;
  sessionType: string;
  format: SessionStatus | null;
  sessionKind: SessionKind | null;
  source: WorkforceSourceRef;
}

export interface WorkforceScheduleProposalIR {
  tutorId: string;
  employmentType: EmploymentKind | null;
  status: 'unresolved';
  workingDays: [];
  workingHours: 'UNKNOWN';
  breaks: [];
  fullTimeCapacityMinutes: number | null;
  reason: string;
  source: WorkforceSourceRef;
}

export interface WorkforceIdentityMatch {
  tutorId: string;
  status: 'matched-workbook' | 'matched-board' | 'unmatched-board' | 'unresolved';
  reason: string;
  source: WorkforceSourceRef;
}

export interface WorkforceDryRunPreview {
  fileName: string;
  writesPerformed: 0;
  supabaseWrites: false;
  tutors: WorkforceTutorIR[];
  vacationFlags: WorkforceVacationFlagIR[];
  bookedBlocks: WorkforceBookedBlockIR[];
  scheduleProposals: WorkforceScheduleProposalIR[];
  identityMatches: WorkforceIdentityMatch[];
  issues: WorkforceIssue[];
  summary: {
    tutorCount: number;
    partTimeTutorCount: number;
    bookedBlockCount: number;
    vacationTrueCount: number;
    vacationUnknownCount: number;
    unresolvedScheduleCount: number;
    errorCount: number;
    warningCount: number;
    unresolvedCount: number;
  };
}

export interface WorkforceDryRunOptions {
  fileName?: string;
  knownTutorIds?: string[];
}

type SheetRows = unknown[][];

function cellStr(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function sheetRows(workbook: XLSX.WorkBook, name: string): SheetRows | null {
  const sheet = workbook.Sheets[name];
  if (!sheet) return null;
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as SheetRows;
}

export function reliableTutorId(raw: string): string | null {
  const match = raw.trim().match(/^T-\s*(\d+)$/i);
  return match ? `T-${match[1]}` : null;
}

export function validateClockRange(startTime?: string, endTime?: string): { ok: true } | { ok: false; reason: string } {
  if (!startTime || !endTime) return { ok: false, reason: 'Start time and end time are both required.' };
  const start = parseClock(startTime);
  const end = parseClock(endTime);
  if (start === null || end === null) return { ok: false, reason: 'Time must use HH:MM within 00:00-23:59.' };
  if (end <= start) return { ok: false, reason: 'End time must be after start time. Midnight wrap is not assumed.' };
  return { ok: true };
}

function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function hourLabelToStartTime(label: string): string | null {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(label.trim());
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3].toUpperCase();
  if (hours < 1 || hours > 12 || minutes > 59) return null;
  if (meridiem === 'AM') hours = hours === 12 ? 0 : hours;
  else hours = hours === 12 ? 12 : hours + 12;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function parseLanguage(raw: string): TutorLanguage | null {
  const value = raw.trim().toLowerCase();
  if (value === 'english' || value === 'en') return 'EN';
  if (value === 'arabic' || value === 'ar') return 'AR';
  return null;
}

function parseEmployment(raw: string): EmploymentKind | null {
  if (raw === 'Full Time' || raw === 'Part Time') return raw;
  return null;
}

function parseWeekdays(raw: string): Weekday[] {
  return raw
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .flatMap((part) => {
      const index = WEEKDAY_NAMES.findIndex((name) => name.toLowerCase() === part);
      return index >= 0 ? [WEEKDAY_CODES[index]] : [];
    });
}

function parseFormat(raw: string): SessionStatus | null {
  if (raw === 'Online' || raw === 'Offline') return raw;
  return null;
}

function parseSessionKind(raw: string): SessionKind | null {
  if (raw === 'Permanent') return 'Permanent';
  if (raw === 'Temp' || raw === 'Temporary') return 'Temporary';
  return null;
}

function headerIndex(header: unknown[], name: string): number {
  return header.findIndex((cell) => cellStr(cell).toLowerCase() === name.toLowerCase());
}

function parseInfoSheet(
  rows: SheetRows | null,
  sheet: string,
  issues: WorkforceIssue[],
): WorkforceTutorIR[] {
  if (!rows || rows.length === 0) {
    issues.push({
      level: 'warning',
      code: 'MISSING_SHEET',
      message: `${sheet} is missing.`,
      source: { sheet, excelRow: 1 },
    });
    return [];
  }

  const header = rows[0] ?? [];
  const idCol = headerIndex(header, 'ID');
  const nameCol = headerIndex(header, 'Name');
  const languageCol = headerIndex(header, 'Language');
  const employmentCol = headerIndex(header, 'Employment Type');
  const governorateCol = headerIndex(header, 'Governorate');
  const restCol = headerIndex(header, 'Vacation Days');
  if (idCol < 0) {
    issues.push({
      level: 'error',
      code: 'MISSING_ID_COLUMN',
      message: `${sheet} has no ID column. Tutor identity cannot be inferred from names.`,
      source: { sheet, excelRow: 1 },
    });
    return [];
  }

  const tutors: WorkforceTutorIR[] = [];
  const seen = new Map<string, number>();
  for (let index = 1; index < rows.length; index++) {
    const row = rows[index] ?? [];
    const excelRow = index + 1;
    const rawId = cellStr(row[idCol]);
    const name = nameCol >= 0 ? cellStr(row[nameCol]) : '';
    const populated = row.some((cell) => cellStr(cell));
    if (!populated) continue;
    if (!rawId) {
      issues.push({
        level: 'unresolved',
        code: 'MISSING_TUTOR_ID',
        message: 'Row has tutor data but no reliable Tutor ID. Name matching is not used.',
        source: { sheet, excelRow, column: 'ID' },
      });
      continue;
    }
    const id = reliableTutorId(rawId);
    if (!id) {
      issues.push({
        level: 'unresolved',
        code: 'AMBIGUOUS_TUTOR_ID',
        message: `Tutor ID "${rawId}" is not a reliable T- number.`,
        source: { sheet, excelRow, column: 'ID' },
      });
      continue;
    }
    if (seen.has(id)) {
      issues.push({
        level: 'error',
        code: 'DUPLICATE_TUTOR_ID',
        message: `Tutor ID ${id} is duplicated. Matching stays unresolved.`,
        source: { sheet, excelRow, column: 'ID' },
        tutorId: id,
      });
      continue;
    }
    seen.set(id, excelRow);

    const languageRaw = languageCol >= 0 ? cellStr(row[languageCol]) : '';
    const employmentRaw = employmentCol >= 0 ? cellStr(row[employmentCol]) : '';
    const restRaw = restCol >= 0 ? cellStr(row[restCol]) : '';
    const language = languageRaw ? parseLanguage(languageRaw) : null;
    const employmentType = employmentRaw ? parseEmployment(employmentRaw) : null;
    if (languageRaw && !language) {
      issues.push({
        level: 'unresolved',
        code: 'UNRESOLVED_LANGUAGE',
        message: `Language "${languageRaw}" was not defaulted.`,
        source: { sheet, excelRow, column: 'Language' },
        tutorId: id,
      });
    }
    if (!employmentRaw) {
      issues.push({
        level: 'unresolved',
        code: 'MISSING_EMPLOYMENT_TYPE',
        message: 'Employment type is blank and was not defaulted.',
        source: { sheet, excelRow, column: 'Employment Type' },
        tutorId: id,
      });
    } else if (!employmentType) {
      issues.push({
        level: 'unresolved',
        code: 'UNRESOLVED_EMPLOYMENT_TYPE',
        message: `Employment type "${employmentRaw}" was not defaulted.`,
        source: { sheet, excelRow, column: 'Employment Type' },
        tutorId: id,
      });
    }
    if (restRaw && parseWeekdays(restRaw).length === 0) {
      issues.push({
        level: 'unresolved',
        code: 'UNRESOLVED_REST_DAY_PATTERN',
        message: 'Vacation Days is not a weekday rest-day pattern and was not converted into dated vacations.',
        source: { sheet, excelRow, column: 'Vacation Days' },
        tutorId: id,
      });
    }

    tutors.push({
      id,
      name,
      language,
      employmentType,
      governorate: governorateCol >= 0 ? cellStr(row[governorateCol]) || null : null,
      restDayPattern: parseWeekdays(restRaw),
      restDayPatternRaw: restRaw,
      source: { sheet, excelRow },
    });
  }
  return tutors;
}

interface DayBlock {
  weekday: Weekday;
  vacationCol: number;
  hours: Array<{ label: string; startCol: number }>;
}

function detectDayBlocks(headerRow: unknown[], hourRow: unknown[], issues: WorkforceIssue[], sheet: string): DayBlock[] {
  const blocks: DayBlock[] = [];
  for (let col = 0; col < headerRow.length; col++) {
    const name = cellStr(headerRow[col]);
    const weekdayIndex = WEEKDAY_NAMES.findIndex((item) => item.toLowerCase() === name.toLowerCase());
    if (weekdayIndex < 0) continue;
    const hours: DayBlock['hours'] = [];
    for (let hourCol = col + 1; hourCol < hourRow.length; hourCol++) {
      const nextHeader = cellStr(headerRow[hourCol]);
      if (WEEKDAY_NAMES.some((item) => item.toLowerCase() === nextHeader.toLowerCase())) break;
      const label = cellStr(hourRow[hourCol]);
      if (!label) continue;
      if (!hourLabelToStartTime(label)) {
        issues.push({
          level: 'error',
          code: 'INVALID_HOUR_LABEL',
          message: `Hour label "${label}" is not a valid clock time.`,
          source: { sheet, excelRow: 2, column: label },
        });
      }
      hours.push({ label, startCol: hourCol });
      hourCol += 3;
    }
    blocks.push({ weekday: WEEKDAY_CODES[weekdayIndex], vacationCol: col, hours });
  }
  return blocks;
}

function parseAvailabilitySheet(
  rows: SheetRows | null,
  sheet: string,
  tutorsById: Map<string, WorkforceTutorIR>,
  issues: WorkforceIssue[],
  vacationFlags: WorkforceVacationFlagIR[],
  bookedBlocks: WorkforceBookedBlockIR[],
): void {
  if (!rows || rows.length === 0) {
    issues.push({
      level: 'warning',
      code: 'MISSING_SHEET',
      message: `${sheet} is missing.`,
      source: { sheet, excelRow: 1 },
    });
    return;
  }

  const headerRow = rows[0] ?? [];
  const hourRow = rows[1] ?? [];
  const fieldRow = rows[2] ?? [];
  const idCol = headerIndex(headerRow, 'ID');
  if (idCol < 0) {
    issues.push({
      level: 'error',
      code: 'MISSING_ID_COLUMN',
      message: `${sheet} has no ID column. Occupancy rows cannot be matched by name.`,
      source: { sheet, excelRow: 1 },
    });
    return;
  }

  const blocks = detectDayBlocks(headerRow, hourRow, issues, sheet);
  if (blocks.length === 0) {
    issues.push({
      level: 'error',
      code: 'MISSING_WEEK_GRID',
      message: `${sheet} has no Saturday-Friday day headers.`,
      source: { sheet, excelRow: 1 },
    });
    return;
  }

  const nameCol = headerIndex(headerRow, 'Name');
  const seen = new Set<string>();
  for (let index = 3; index < rows.length; index++) {
    const row = rows[index] ?? [];
    const excelRow = index + 1;
    const rawId = cellStr(row[idCol]);
    const name = nameCol >= 0 ? cellStr(row[nameCol]) : '';
    const hasBookedOrVacation = blocks.some((block) => {
      if (cellStr(row[block.vacationCol]).toUpperCase() === 'TRUE') return true;
      return block.hours.some((hour) =>
        [0, 1, 2, 3].some((offset) => cellStr(row[hour.startCol + offset])),
      );
    });
    if (!rawId && !name && !hasBookedOrVacation) continue;
    if (!rawId) {
      issues.push({
        level: 'unresolved',
        code: 'MISSING_TUTOR_ID',
        message: 'Availability row has occupancy data but no reliable Tutor ID. Name matching is not used.',
        source: { sheet, excelRow, column: 'ID' },
      });
      continue;
    }
    const id = reliableTutorId(rawId);
    if (!id) {
      issues.push({
        level: 'unresolved',
        code: 'AMBIGUOUS_TUTOR_ID',
        message: `Availability Tutor ID "${rawId}" is not a reliable T- number.`,
        source: { sheet, excelRow, column: 'ID' },
      });
      continue;
    }
    if (seen.has(id)) {
      issues.push({
        level: 'error',
        code: 'DUPLICATE_TUTOR_ID',
        message: `Availability Tutor ID ${id} is duplicated.`,
        source: { sheet, excelRow, column: 'ID' },
        tutorId: id,
      });
      continue;
    }
    seen.add(id);
    if (!tutorsById.has(id)) {
      issues.push({
        level: 'unresolved',
        code: 'UNMATCHED_TUTOR_ID',
        message: `Availability Tutor ID ${id} is not present on the matching Info sheet.`,
        source: { sheet, excelRow, column: 'ID' },
        tutorId: id,
      });
    }

    for (const block of blocks) {
      const rawFlag = cellStr(row[block.vacationCol]).toUpperCase();
      const flag = rawFlag === 'TRUE' || rawFlag === 'FALSE' ? rawFlag : 'UNKNOWN';
      vacationFlags.push({
        tutorId: id,
        weekday: block.weekday,
        flag,
        source: { sheet, excelRow, column: 'Vacation' },
      });
      if (flag === 'UNKNOWN') {
        issues.push({
          level: 'unresolved',
          code: 'UNKNOWN_VACATION_FLAG',
          message: `${block.weekday} vacation flag is blank or unrecognized and was not treated as working or vacation.`,
          source: { sheet, excelRow, column: 'Vacation' },
          tutorId: id,
        });
      }

      let bookedOnVacation = 0;
      for (const hour of block.hours) {
        const org = cellStr(row[hour.startCol]);
        const sessionType = cellStr(row[hour.startCol + 1]);
        const formatRaw = cellStr(row[hour.startCol + 2]);
        const statusRaw = cellStr(row[hour.startCol + 3]);
        const filled = [org, sessionType, formatRaw, statusRaw].filter(Boolean).length;
        if (filled === 0) continue;
        if (filled < 4) {
          issues.push({
            level: 'unresolved',
            code: 'PARTIAL_BOOKED_BLOCK',
            message: `${hour.label} is only partly filled and was not converted into a session.`,
            source: { sheet, excelRow, column: hour.label },
            tutorId: id,
          });
          continue;
        }
        const startTime = hourLabelToStartTime(hour.label);
        const format = parseFormat(formatRaw);
        const sessionKind = parseSessionKind(statusRaw);
        if (!startTime) {
          issues.push({
            level: 'error',
            code: 'INVALID_HOUR_LABEL',
            message: `Booked block uses invalid hour label "${hour.label}".`,
            source: { sheet, excelRow, column: hour.label },
            tutorId: id,
          });
        }
        if (!format) {
          issues.push({
            level: 'unresolved',
            code: 'UNRESOLVED_FORMAT',
            message: `Format "${formatRaw}" was not defaulted to Online or Offline.`,
            source: { sheet, excelRow, column: 'Format' },
            tutorId: id,
          });
        }
        if (!sessionKind) {
          issues.push({
            level: 'unresolved',
            code: 'UNRESOLVED_STATUS',
            message: `Status "${statusRaw}" was not defaulted to Permanent or Temporary.`,
            source: { sheet, excelRow, column: 'Status' },
            tutorId: id,
          });
        }
        bookedBlocks.push({
          tutorId: id,
          weekday: block.weekday,
          startTime,
          endTime: null,
          hourLabel: hour.label,
          organization: org,
          sessionType,
          format,
          sessionKind,
          source: { sheet, excelRow, column: hour.label },
        });
        if (flag === 'TRUE') bookedOnVacation += 1;
        issues.push({
          level: 'unresolved',
          code: 'MISSING_SESSION_END_TIME',
          message: `${hour.label} has no end time in the workbook. Duration was not assumed.`,
          source: { sheet, excelRow, column: hour.label },
          tutorId: id,
        });
      }
      if (flag === 'TRUE' && bookedOnVacation > 0) {
        issues.push({
          level: 'warning',
          code: 'VACATION_WITH_BOOKINGS',
          message: `${block.weekday} is flagged Vacation and still contains booked blocks.`,
          source: { sheet, excelRow, column: 'Vacation' },
          tutorId: id,
        });
      }
    }
  }

  if (fieldRow.length > 0 && !cellStr(fieldRow[blocks[0]?.vacationCol ?? 2])) {
    issues.push({
      level: 'warning',
      code: 'MISSING_VACATION_HEADER',
      message: `${sheet} vacation field header was not found in the expected column.`,
      source: { sheet, excelRow: 3 },
    });
  }
}

function overlapIssues(bookedBlocks: WorkforceBookedBlockIR[], issues: WorkforceIssue[]): void {
  const seen = new Map<string, WorkforceBookedBlockIR>();
  for (const block of bookedBlocks) {
    const key = `${block.tutorId}|${block.weekday}|${block.startTime ?? block.hourLabel}`;
    const previous = seen.get(key);
    if (previous) {
      issues.push({
        level: 'error',
        code: 'OVERLAPPING_BOOKED_BLOCKS',
        message: `Tutor ${block.tutorId} has overlapping booked marks at ${block.weekday} ${block.hourLabel}.`,
        source: block.source,
        tutorId: block.tutorId,
      });
    } else {
      seen.set(key, block);
    }
  }
}

export function parseWorkforceWorkbook(buffer: ArrayBuffer | Uint8Array): {
  tutors: WorkforceTutorIR[];
  vacationFlags: WorkforceVacationFlagIR[];
  bookedBlocks: WorkforceBookedBlockIR[];
  issues: WorkforceIssue[];
} {
  const workbook = XLSX.read(buffer, { type: 'array', cellFormula: true });
  const issues: WorkforceIssue[] = [];
  const ftTutors = parseInfoSheet(sheetRows(workbook, 'Full-Timers Info'), 'Full-Timers Info', issues);
  const ptTutors = parseInfoSheet(sheetRows(workbook, 'Part-Timers Info'), 'Part-Timers Info', issues);
  const tutors = [...ftTutors, ...ptTutors];
  const tutorsById = new Map(tutors.map((tutor) => [tutor.id, tutor]));
  const vacationFlags: WorkforceVacationFlagIR[] = [];
  const bookedBlocks: WorkforceBookedBlockIR[] = [];

  parseAvailabilitySheet(
    sheetRows(workbook, 'Full-Timers Availability'),
    'Full-Timers Availability',
    tutorsById,
    issues,
    vacationFlags,
    bookedBlocks,
  );
  parseAvailabilitySheet(
    sheetRows(workbook, 'Part-Timers Availability'),
    'Part-Timers Availability',
    tutorsById,
    issues,
    vacationFlags,
    bookedBlocks,
  );

  for (const tutor of tutors) {
    const hasAvailability = vacationFlags.some((flag) => flag.tutorId === tutor.id);
    if (!hasAvailability) {
      issues.push({
        level: 'warning',
        code: 'INFO_WITHOUT_AVAILABILITY',
        message: `Tutor ${tutor.id} is on an Info sheet but has no availability row.`,
        source: tutor.source,
        tutorId: tutor.id,
      });
    }
  }

  if (!sheetRows(workbook, 'Full-Timers Dashboard')) {
    issues.push({
      level: 'warning',
      code: 'MISSING_SHEET',
      message: 'Full-Timers Dashboard is missing. Cached percentages are not used as working hours.',
      source: { sheet: 'Full-Timers Dashboard', excelRow: 1 },
    });
  } else {
    issues.push({
      level: 'warning',
      code: 'DASHBOARD_NOT_WORKING_HOURS',
      message: 'Dashboard formula (8 - booked) / 8 is a slot-count display. It is not a source of working start/end times or 480-minute capacity windows.',
      source: { sheet: 'Full-Timers Dashboard', excelRow: 2 },
    });
  }
  if (sheetRows(workbook, 'Full-Timers Analytics')) {
    issues.push({
      level: 'warning',
      code: 'ANALYTICS_NOT_IMPORTED',
      message: 'Analytics cached totals are display values and are not imported as schedules or occupancy.',
      source: { sheet: 'Full-Timers Analytics', excelRow: 1 },
    });
  }

  overlapIssues(bookedBlocks, issues);
  return { tutors, vacationFlags, bookedBlocks, issues };
}

export function dryRunWorkforceWorkbook(
  buffer: ArrayBuffer | Uint8Array,
  options: WorkforceDryRunOptions = {},
): WorkforceDryRunPreview {
  const parsed = parseWorkforceWorkbook(buffer);
  const known = new Set((options.knownTutorIds ?? []).map((id) => id.trim()).filter(Boolean));
  const identityMatches: WorkforceIdentityMatch[] = parsed.tutors.map((tutor) => {
    if (known.size === 0) {
      return {
        tutorId: tutor.id,
        status: 'matched-workbook',
        reason: 'Matched by reliable Tutor ID inside the workbook. No board records were written.',
        source: tutor.source,
      };
    }
    if (known.has(tutor.id)) {
      return {
        tutorId: tutor.id,
        status: 'matched-board',
        reason: 'Matched to an existing board tutor by reliable Tutor ID.',
        source: tutor.source,
      };
    }
    return {
      tutorId: tutor.id,
      status: 'unmatched-board',
      reason: 'Reliable Tutor ID is not on the current board. No tutor was created.',
      source: tutor.source,
    };
  });

  const scheduleProposals: WorkforceScheduleProposalIR[] = parsed.tutors.map((tutor) => ({
    tutorId: tutor.id,
    employmentType: tutor.employmentType,
    status: 'unresolved',
    workingDays: [],
    workingHours: 'UNKNOWN',
    breaks: [],
    fullTimeCapacityMinutes: tutor.employmentType === 'Full Time' ? FULL_TIME_DAILY_CAPACITY_MINUTES : null,
    reason:
      'Workbook stores a weekly occupancy grid, rest-day patterns, and vacation flags. It does not store working start/end times, dated vacations, or breaks, so a schedule record stays UNKNOWN.',
    source: tutor.source,
  }));

  const issues = [
    ...parsed.issues,
    ...scheduleProposals.map((proposal) => ({
      level: 'unresolved' as const,
      code: 'SCHEDULE_UNRESOLVED',
      message: proposal.reason,
      source: proposal.source,
      tutorId: proposal.tutorId,
    })),
    ...parsed.bookedBlocks
      .filter((block) => block.organization)
      .map((block) => ({
        level: 'unresolved' as const,
        code: 'ORGANIZATION_UNMATCHED',
        message: `Organization "${block.organization}" is a short workbook name. It was not matched to a school by name similarity.`,
        source: block.source,
        tutorId: block.tutorId,
      })),
  ];

  // Organization warnings are per booked block and would dwarf the preview. Keep unique tutor/org pairs.
  const orgSeen = new Set<string>();
  const compactIssues = issues.filter((issue) => {
    if (issue.code !== 'ORGANIZATION_UNMATCHED' && issue.code !== 'MISSING_SESSION_END_TIME') return true;
    const key = `${issue.code}|${issue.tutorId}|${issue.source.sheet}|${issue.message}`;
    if (issue.code === 'MISSING_SESSION_END_TIME') {
      const compactKey = `MISSING_SESSION_END_TIME|${issue.tutorId}`;
      if (orgSeen.has(compactKey)) return false;
      orgSeen.add(compactKey);
      return true;
    }
    if (orgSeen.has(key)) return false;
    orgSeen.add(key);
    return true;
  });

  return {
    fileName: options.fileName ?? 'Tutors Availability.xlsx',
    writesPerformed: 0,
    supabaseWrites: false,
    tutors: parsed.tutors,
    vacationFlags: parsed.vacationFlags,
    bookedBlocks: parsed.bookedBlocks,
    scheduleProposals,
    identityMatches,
    issues: compactIssues,
    summary: {
      tutorCount: parsed.tutors.length,
      partTimeTutorCount: parsed.tutors.filter((tutor) => tutor.employmentType === 'Part Time').length,
      bookedBlockCount: parsed.bookedBlocks.length,
      vacationTrueCount: parsed.vacationFlags.filter((flag) => flag.flag === 'TRUE').length,
      vacationUnknownCount: parsed.vacationFlags.filter((flag) => flag.flag === 'UNKNOWN').length,
      unresolvedScheduleCount: scheduleProposals.length,
      errorCount: compactIssues.filter((issue) => issue.level === 'error').length,
      warningCount: compactIssues.filter((issue) => issue.level === 'warning').length,
      unresolvedCount: compactIssues.filter((issue) => issue.level === 'unresolved').length,
    },
  };
}
