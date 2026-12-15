import type { Assignment, BoardWarning, School, Tutor, Weekday } from '../types';

const DAY_NAMES: Weekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EGYPT_SCHOOL_WEEK: Weekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'];

/**
 * Convert an ISO date ("YYYY-MM-DD") or weekday token ("Wed") into a normalized weekday.
 */
export function tokenToWeekday(token: string): Weekday | null {
  const trimmed = token.trim();
  const short = trimmed.slice(0, 3).toLowerCase();
  const map: Record<string, Weekday> = {
    sat: 'Sat',
    sun: 'Sun',
    mon: 'Mon',
    tue: 'Tue',
    wed: 'Wed',
    thu: 'Thu',
    fri: 'Fri',
  };
  if (map[short]) return map[short];
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}T12:00:00`);
    if (!Number.isNaN(d.getTime())) {
      return DAY_NAMES[d.getDay()];
    }
  }
  return null;
}

/**
 * Expand an assignment's dates into a set of concrete date strings and/or weekdays
 * so overlap detection works across both Main (all-week) and Support (specific days/dates).
 */
export function getAssignmentCoverage(assignment: Assignment): {
  isAllWeek: boolean;
  isoDates: Set<string>;
  weekdays: Set<Weekday>;
} {
  if (assignment.role === 'Main' && assignment.dates.length === 0) {
    return {
      isAllWeek: true,
      isoDates: new Set(),
      weekdays: new Set(EGYPT_SCHOOL_WEEK),
    };
  }

  const isoDates = new Set<string>();
  const weekdays = new Set<Weekday>();

  for (const d of assignment.dates) {
    const trimmed = d.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      isoDates.add(trimmed);
      const wd = tokenToWeekday(trimmed);
      if (wd) weekdays.add(wd);
    } else {
      const wd = tokenToWeekday(trimmed);
      if (wd) weekdays.add(wd);
    }
  }

  // If Support has no parsed dates yet, assume uncertain overlap only with exact all-week
  return {
    isAllWeek: false,
    isoDates,
    weekdays,
  };
}

/**
 * Check if two assignments for the same tutor in different schools overlap in days/dates.
 */
export function assignmentsOverlap(a: Assignment, b: Assignment): { overlap: boolean; reason: string } {
  if (a.schoolId === b.schoolId) return { overlap: false, reason: '' };

  const covA = getAssignmentCoverage(a);
  const covB = getAssignmentCoverage(b);

  if (covA.isAllWeek && covB.isAllWeek) {
    return { overlap: true, reason: 'Both assigned All Week (Main)' };
  }

  if (covA.isAllWeek) {
    if (covB.isoDates.size === 0 && covB.weekdays.size === 0) {
      return { overlap: true, reason: 'Main (All Week) overlaps with Support' };
    }
    const overlapDays = [...covB.weekdays].filter((d) => covA.weekdays.has(d));
    if (overlapDays.length > 0 || covB.isoDates.size > 0) {
      return {
        overlap: true,
        reason: `Main (All Week) overlaps on ${[...covB.isoDates, ...overlapDays].slice(0, 3).join(', ')}`,
      };
    }
  }

  if (covB.isAllWeek) {
    if (covA.isoDates.size === 0 && covA.weekdays.size === 0) {
      return { overlap: true, reason: 'Support overlaps with Main (All Week)' };
    }
    const overlapDays = [...covA.weekdays].filter((d) => covB.weekdays.has(d));
    if (overlapDays.length > 0 || covA.isoDates.size > 0) {
      return {
        overlap: true,
        reason: `Overlaps with Main (All Week) on ${[...covA.isoDates, ...overlapDays].slice(0, 3).join(', ')}`,
      };
    }
  }

  // Both have specific dates/weekdays
  const sharedDates = [...covA.isoDates].filter((d) => covB.isoDates.has(d));
  if (sharedDates.length > 0) {
    return { overlap: true, reason: `Same date(s): ${sharedDates.join(', ')}` };
  }

  // Check weekday overlap ONLY when at least one uses recurring weekdays (not purely distinct ISO dates)
  const aHasRecurring = [...a.dates].some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d));
  const bHasRecurring = [...b.dates].some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d));
  if (aHasRecurring || bHasRecurring) {
    const sharedWeekdays = [...covA.weekdays].filter((w) => covB.weekdays.has(w));
    if (sharedWeekdays.length > 0) {
      return { overlap: true, reason: `Same weekday(s): ${sharedWeekdays.join(', ')}` };
    }
  }

  return { overlap: false, reason: '' };
}

export function isLanguageMismatch(tutorLang: Tutor['language'], schoolLang: School['language']): boolean {
  if (tutorLang === 'EN' && schoolLang === 'Arabic') return true;
  if (tutorLang === 'AR' && schoolLang === 'English') return true;
  return false;
}

export function computeWarnings(
  tutors: Tutor[],
  schools: School[],
  assignments: Assignment[],
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): BoardWarning[] {
  const warnings: BoardWarning[] = [];
  const tutorMap = new Map(tutors.map((t) => [t.id, t]));
  const schoolMap = new Map(schools.map((s) => [s.id, s]));

  // Group assignments by tutor and by school
  const byTutor = new Map<string, Assignment[]>();
  const bySchool = new Map<string, Assignment[]>();

  for (const a of assignments) {
    const tList = byTutor.get(a.tutorId) ?? [];
    tList.push(a);
    byTutor.set(a.tutorId, tList);

    const sList = bySchool.get(a.schoolId) ?? [];
    sList.push(a);
    bySchool.set(a.schoolId, sList);
  }

  // 1. Tutor-level checks: out tutor assigned, double-booked
  for (const [tutorId, tAssignments] of byTutor.entries()) {
    const tutor = tutorMap.get(tutorId);
    if (!tutor) continue;

    if (tutor.status === 'out') {
      warnings.push({
        id: `out-${tutorId}`,
        type: 'out_tutor_assigned',
        severity: 'error',
        title: 'Out tutor assigned',
        message: `${tutor.name} (${tutor.id}) is marked "out" but assigned to ${tAssignments
          .map((a) => schoolMap.get(a.schoolId)?.name ?? a.schoolId)
          .join(', ')}.`,
        tutorId,
        assignmentIds: tAssignments.map((a) => a.id),
      });
    }

    // Pairwise overlap check across different schools
    for (let i = 0; i < tAssignments.length; i++) {
      for (let j = i + 1; j < tAssignments.length; j++) {
        const a = tAssignments[i];
        const b = tAssignments[j];
        const { overlap, reason } = assignmentsOverlap(a, b);
        if (overlap) {
          const sA = schoolMap.get(a.schoolId)?.name ?? a.schoolId;
          const sB = schoolMap.get(b.schoolId)?.name ?? b.schoolId;
          warnings.push({
            id: `double-${tutorId}-${a.id}-${b.id}`,
            type: 'double_booked',
            severity: 'error',
            title: 'Double-booked tutor',
            message: `${tutor.name} (${tutor.id}) is double-booked at "${sA}" and "${sB}" (${reason}).`,
            tutorId,
            schoolId: a.schoolId,
            assignmentIds: [a.id, b.id],
          });
        }
      }
    }
  }

  // 2. Assignment-level checks: language mismatch, needs review
  for (const a of assignments) {
    const tutor = tutorMap.get(a.tutorId);
    const school = schoolMap.get(a.schoolId);
    if (!tutor || !school) continue;

    if (isLanguageMismatch(tutor.language, school.language)) {
      warnings.push({
        id: `lang-${a.id}`,
        type: 'language_mismatch',
        severity: 'warning',
        title: 'Language mismatch',
        message: `${tutor.name} (${tutor.language}) assigned to ${school.name} (${school.language}).`,
        tutorId: tutor.id,
        schoolId: school.id,
        assignmentIds: [a.id],
      });
    }

    if (a.needsReview) {
      warnings.push({
        id: `review-${a.id}`,
        type: 'needs_review',
        severity: 'info',
        title: 'Needs review',
        message: `${tutor.name} at ${school.name} was flagged during import ("${a.rawSourceText || a.note}").`,
        tutorId: tutor.id,
        schoolId: school.id,
        assignmentIds: [a.id],
      });
    }
  }

  // 3. School-level checks: under/over staffed, start date passed with no Main tutor
  for (const school of schools) {
    const sAssignments = bySchool.get(school.id) ?? [];
    const mainCount = sAssignments.filter((a) => a.role === 'Main').length;
    const totalCount = sAssignments.length;

    if (school.neededTutors > 0 && mainCount < school.neededTutors) {
      warnings.push({
        id: `under-${school.id}`,
        type: 'under_staffed',
        severity: 'warning',
        title: 'Under-staffed',
        message: `${school.name}: ${mainCount} Main tutor(s) assigned vs ${school.neededTutors} needed.`,
        schoolId: school.id,
      });
    } else if (school.neededTutors > 0 && totalCount > school.neededTutors) {
      warnings.push({
        id: `over-${school.id}`,
        type: 'over_staffed',
        severity: 'info',
        title: 'Over-staffed',
        message: `${school.name}: ${totalCount} tutor(s) assigned (Main+Support) vs ${school.neededTutors} needed.`,
        schoolId: school.id,
      });
    }

    if (school.startDate && school.startDate <= referenceDateIso && mainCount === 0) {
      warnings.push({
        id: `started-${school.id}`,
        type: 'passed_start_no_main',
        severity: 'error',
        title: 'Started with no Main tutor',
        message: `${school.name} start date (${school.startDate}) has passed with 0 Main tutors.`,
        schoolId: school.id,
      });
    }
  }

  return warnings;
}

export function formatAssignmentDates(assignment: Assignment): string {
  if (assignment.role === 'Main' && assignment.dates.length === 0) {
    return 'All week';
  }
  if (assignment.dates.length === 0) {
    return 'Pick dates';
  }
  return assignment.dates.join(', ');
}
