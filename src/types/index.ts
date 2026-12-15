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

export interface School {
  id: string;
  name: string;
  language: SchoolLanguage;
  sessionStatus: SessionStatus;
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
}

export type AssignmentRole = 'Main' | 'Support';

export const WEEKDAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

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
}

export interface BoardState {
  tutors: Tutor[];
  schools: School[];
  assignments: Assignment[];
  lastUpdated: string;
}

export type WarningSeverity = 'error' | 'warning' | 'info';
export type WarningType =
  | 'double_booked'
  | 'language_mismatch'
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

export type ActiveTab = 'board' | 'tutors' | 'schools' | 'calendar';
export type BoardLayout = 'columns' | 'grid';
