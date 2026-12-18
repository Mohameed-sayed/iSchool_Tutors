export type TutorLanguage = 'EN' | 'AR';
export type TutorStatus = 'active' | 'out';

export interface Tutor {
  id: string;
  name: string;
  language: TutorLanguage;
  phone?: string;
  notes: string;
  status: TutorStatus;
  employmentType?: string;
  availabilitySummary?: string;
  version?: number;
}

export type SchoolLanguage = 'English' | 'Arabic';
export type SessionStatus = 'Online' | 'Offline';
export type SchoolCoverageStatus = 'Covered' | 'Not covered';

export interface SchoolGroup {
  id: string;
  grades: string;
  sessionStatus: SessionStatus;
  neededTutors: number;
  startDate: string;
  language: SchoolLanguage;
}

export type SchoolModePeriod = {
  id: string;
  schoolId: string;
  groupId?: string;
  mode: SessionStatus;
  /** Inclusive start date (YYYY-MM-DD). */
  startsOn: string;
  /** Inclusive end date (YYYY-MM-DD). Open-ended periods are not supported by the current schema. */
  endsOn: string;
  note?: string;
  version?: number;
};

export interface School {
  id: string;
  name: string;
  language: SchoolLanguage;
  sessionStatus: SessionStatus;
  /** Modes this school can operate. Legacy records omit this and fall back to sessionStatus. */
  supportedModes?: SessionStatus[];
  modePeriods?: SchoolModePeriod[];
  government: string;
  address: string;
  locationUrl: string;
  startDate: string; // ISO YYYY-MM-DD or ''
  numStudents: number;
  grades: string;
  neededTutors: number;
  educationOwner: string;
  pmComments: string;
  status: SchoolCoverageStatus;
  groups?: SchoolGroup[];
  contactNum?: string;
  timetable?: string;
  version?: number;
}

export type AssignmentRole = 'Main' | 'Support';

export const WEEKDAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export type SessionKind = 'Permanent' | 'Temporary';
export type AssignmentLifecycleStatus = 'scheduled' | 'cancelled' | 'completed';
export type AssignmentScheduleState = 'scheduled' | 'unscheduled';

export interface Assignment {
  id: string;
  tutorId: string;
  schoolId: string;
  groupId?: string;
  role: AssignmentRole;
  /**
   * Specific ISO dates ("2026-09-20") or weekday codes ("Wed", "Thu").
   * Empty array for role="Main" means "All week / all sessions".
   */
  dates: string[];
  note: string;
  needsReview?: boolean;
  rawSourceText?: string;
  version?: number;
  deliveryMode?: SessionStatus;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  sessionKind?: SessionKind;
  lifecycleStatus?: AssignmentLifecycleStatus;
  effectiveFrom?: string;
  effectiveTo?: string;
}

export type EmploymentKind = 'Full Time' | 'Part Time';
export type CapacityStatus = 'known' | 'zero' | 'unknown';

export interface TimeInterval {
  startTime: string;
  endTime: string;
}

export interface WeeklyWorkingDay {
  weekday: Weekday;
  startTime?: string;
  endTime?: string;
  breaks?: TimeInterval[];
  capacityMinutes?: number;
}

export interface TutorSchedule {
  id: string;
  tutorId: string;
  employmentType: EmploymentKind;
  timezone?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  workingDays: WeeklyWorkingDay[];
  /** Recurring weekly rest days. Distinct from dated vacations. */
  restDays?: Weekday[];
  version?: number;
}

export interface ScheduleChangeAudit {
  id: string;
  tutorId: string;
  setting: string;
  previousValue: string;
  newValue: string;
  adminIdentity: string;
  changedAt: string;
}

export type ScheduleExceptionKind = 'unavailable' | 'extra' | 'replace_day' | 'partial_vacation';

export interface ScheduleException {
  id: string;
  tutorId: string;
  onDate: string;
  kind: ScheduleExceptionKind;
  startTime?: string;
  endTime?: string;
  reason?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  version?: number;
}

export type VacationKind = 'full_day' | 'partial_day';

export interface VacationPeriod {
  id: string;
  tutorId: string;
  startsOn: string;
  endsOn: string;
  kind: VacationKind;
  startTime?: string;
  endTime?: string;
  reason?: string;
  version?: number;
}

export interface DailyCapacity {
  status: CapacityStatus;
  totalWorkingMinutes: number | null;
}

export interface WorkforceCapacityResult {
  status: CapacityStatus;
  totalWorkingMinutes: number | null;
  occupiedWorkingMinutes: number | null;
  availableWorkingMinutes: number | null;
  occupancyPercent: number | null;
  availabilityPercent: number | null;
}

export interface BoardState {
  tutors: Tutor[];
  schools: School[];
  assignments: Assignment[];
  lastUpdated: string;
  schedules?: TutorSchedule[];
  scheduleExceptions?: ScheduleException[];
  vacations?: VacationPeriod[];
  scheduleAudit?: ScheduleChangeAudit[];
}

export type WarningSeverity = 'error' | 'warning' | 'info';
export type WarningType =
  | 'double_booked'
  | 'under_staffed'
  | 'over_staffed'
  | 'out_tutor_assigned'
  | 'passed_start_no_main'
  | 'needs_review';

export interface BoardWarning {
  id: string;
  type: WarningType;
  severity: WarningSeverity;
  title: string;
  message: string;
  schoolId?: string;
  tutorId?: string;
  assignmentIds?: string[];
}

export type MatchConfidence = 'exact_id' | 'fuzzy_name' | 'new_from_school' | 'unmatched';

export interface ParsedAssignmentCandidate {
  id: string;
  rawText: string;
  schoolId: string;
  schoolName: string;
  groupId?: string;
  groupLabel?: string;
  matchedTutorId: string | null;
  matchConfidence: MatchConfidence;
  matchScore: number;
  extractedId?: string;
  extractedName: string;
  role: AssignmentRole;
  dates: string[];
  dateUncertain: boolean;
  note: string;
  needsReview: boolean;
  skip?: boolean;
  excelRow?: number;
  sessionStatus?: string;
}

export interface ImportPreviewData {
  fileName: string;
  tutors: Tutor[];
  schools: School[];
  candidates: ParsedAssignmentCandidate[];
  stats: {
    totalTutors: number;
    totalSchools: number;
    mergedRows: number;
    exactMatches: number;
    fuzzyMatches: number;
    newFromSchool: number;
    unmatched: number;
    supportAssignments: number;
  };
}

export type ActiveTab = 'board' | 'tutors' | 'schools' | 'calendar' | 'workforce' | 'audit';
export type BoardLayout = 'columns' | 'grid';

export type AdminRole = 'ADMIN';

export interface AdminUser {
  id: string;
  email: string;
  displayName?: string | null;
  role: AdminRole;
}

export type AuditOperation = 'INSERT' | 'UPDATE' | 'DELETE';
export type AuditTableName =
  | 'tutors'
  | 'schools'
  | 'assignments'
  | 'school_mode_periods'
  | 'tutor_schedules'
  | 'tutor_schedule_exceptions'
  | 'tutor_vacations';

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  userEmail: string | null;
  operation: AuditOperation;
  tableName: AuditTableName;
  recordId: string;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  createdAt: string;
}
