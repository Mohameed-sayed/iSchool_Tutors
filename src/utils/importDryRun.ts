import * as XLSX from 'xlsx';
import type {
  BoardState,
  ImportPreviewData,
  ParsedAssignmentCandidate,
  School,
  SchoolLanguage,
  SessionStatus,
  Tutor,
} from '../types/index.ts';
import { parseTutorCell } from './excelParser.ts';
import { IMPORT_REPLACE_EXISTING_DEFAULT } from './importSafety.ts';

export interface ImportSchoolRecord {
  excelRow: number;
  sourceKind: 'numbered';
  schoolNumber: string;
  schoolId: string;
  name: string;
  language: string;
  sessionStatus: string;
  sourceStatus: string;
  statusMissing: boolean;
  grades: string;
  neededTutors: number | null;
  startDate: string;
  government: string;
  address: string;
  locationUrl: string;
}

export interface ImportContinuationRecord {
  excelRow: number;
  parentExcelRow: number;
  parentSchoolId: string;
  parentSchoolName: string;
  sessionStatus: string;
  grades: string;
  neededTutors: number | null;
  sourceStatus: string;
  startDate: string;
  decisionRequired: boolean;
  reason: string;
}

export interface ImportFieldIssue {
  excelRow: number;
  field: string;
  message: string;
}

export interface ImportConflict {
  excelRow: number;
  recordType: 'school' | 'tutor';
  recordId: string;
  field: string;
  existingValue: string;
  incomingValue: string;
}

export interface UnresolvedTutorName {
  excelRow: number;
  name: string;
  rawText: string;
  schoolName: string;
}

export interface ImportDryRunCandidate extends ParsedAssignmentCandidate {
  excelRow: number;
  sessionStatus: string;
}

export interface ImportDryRunPreview extends ImportPreviewData {
  tutors: Tutor[];
  schools: School[];
  candidates: ImportDryRunCandidate[];
  schoolRecords: ImportSchoolRecord[];
  continuations: ImportContinuationRecord[];
  unresolvedTutorNames: UnresolvedTutorName[];
  existingSchoolMatches: Array<{ excelRow: number; schoolId: string; name: string }>;
  existingTutorMatches: Array<{ excelRow: number; tutorId: string; name: string }>;
  newSchoolCandidates: Array<{ excelRow: number; name: string }>;
  newTutorCandidates: Array<{ tutorId: string; name: string; excelRows: number[] }>;
  duplicateCandidates: Array<{ kind: string; key: string; excelRows: number[]; detail: string }>;
  conflicts: ImportConflict[];
  missingRequiredFields: ImportFieldIssue[];
  manualDecisions: ImportFieldIssue[];
  disputedSourceRecords: ImportFieldIssue[];
  reconciliationScope: 'local-board-snapshot';
  productionReconciled: false;
  writePolicy: { writes: false; replaceExisting: false };
  stats: ImportPreviewData['stats'] & {
    sourceSchoolCount: number;
    continuationRowCount: number;
    uniqueTutorIds: number;
    populatedTutorSlots: number;
  };
}

export interface ImportDecisionState {
  reviewed: boolean;
  resolvedTutorIds: Record<string, string>;
  resolvedStatuses: Record<number, 'Covered' | 'Not covered'>;
  resolvedTutorLanguages: Record<string, 'EN' | 'AR'>;
  acknowledgedContinuations: number[];
  skippedCandidateIds: string[];
}

function cellStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/\s+/g, ' ').trim();
}

function findExactHeader(headers: string[], name: string): number {
  const target = normalizeHeader(name);
  return headers.findIndex((h) => normalizeHeader(h) === target);
}

function findHeaderContaining(headers: string[], fragment: string): number {
  const target = fragment.toLowerCase();
  return headers.findIndex((h) => normalizeHeader(h).includes(target));
}

function parseNeeded(raw: string): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function readStatus(raw: string): { sourceStatus: string; statusMissing: boolean } {
  if (!raw) return { sourceStatus: '', statusMissing: true };
  if (raw.toLowerCase() === 'covered') return { sourceStatus: 'Covered', statusMissing: false };
  if (raw.toLowerCase() === 'not covered') return { sourceStatus: 'Not covered', statusMissing: false };
  return { sourceStatus: raw, statusMissing: true };
}

function asSession(raw: string): string {
  return raw;
}

function emptyPreview(fileName: string): ImportDryRunPreview {
  return {
    fileName,
    tutors: [],
    schools: [],
    candidates: [],
    schoolRecords: [],
    continuations: [],
    unresolvedTutorNames: [],
    existingSchoolMatches: [],
    existingTutorMatches: [],
    newSchoolCandidates: [],
    newTutorCandidates: [],
    duplicateCandidates: [],
    conflicts: [],
    missingRequiredFields: [],
    manualDecisions: [],
    disputedSourceRecords: [],
    reconciliationScope: 'local-board-snapshot',
    productionReconciled: false,
    writePolicy: { writes: false, replaceExisting: IMPORT_REPLACE_EXISTING_DEFAULT },
    stats: {
      totalTutors: 0,
      totalSchools: 0,
      mergedRows: 0,
      exactMatches: 0,
      fuzzyMatches: 0,
      newFromSchool: 0,
      unmatched: 0,
      supportAssignments: 0,
      sourceSchoolCount: 0,
      continuationRowCount: 0,
      uniqueTutorIds: 0,
      populatedTutorSlots: 0,
    },
  };
}

export function buildImportDryRun(
  buffer: ArrayBuffer,
  fileName = 'workbook.xlsx',
  existing: Pick<BoardState, 'tutors' | 'schools' | 'assignments'> = {
    tutors: [],
    schools: [],
    assignments: [],
  }
): ImportDryRunPreview {
  const preview = emptyPreview(fileName);
  const wb = XLSX.read(buffer, { type: 'array' });
  const schoolsSheetName =
    wb.SheetNames.find((n) => n.toLowerCase().includes('20262027') && n.toLowerCase().includes('school')) ??
    wb.SheetNames.find((n) => n.toLowerCase().includes('schools needed')) ??
    wb.SheetNames[0];
  if (!schoolsSheetName) return preview;

  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[schoolsSheetName], {
    header: 1,
    defval: '',
    raw: false,
  });
  const headers = (rows[0] ?? []).map(cellStr);

  const colNum = findExactHeader(headers, '#');
  const colName = findExactHeader(headers, 'school name');
  const colLang = findExactHeader(headers, 'language');
  const colSession = findExactHeader(headers, 'session status');
  const colGov = findExactHeader(headers, 'government');
  const colAddr = findExactHeader(headers, 'school address');
  const colUrl = findHeaderContaining(headers, 'location url');
  const colStart = findExactHeader(headers, 'starting date');
  const colGrades = findExactHeader(headers, 'grades');
  const colNeeded = findHeaderContaining(headers, 'needed tutors');
  const colT1 = findHeaderContaining(headers, '1st');
  const colT2 = findHeaderContaining(headers, '2nd');
  const colT3 = findHeaderContaining(headers, '3rd');
  const colT4 = findHeaderContaining(headers, '4th');
  const colTContacts = findHeaderContaining(headers, 'tutors contact');
  const colStatus = findExactHeader(headers, 'status');
  const tutorCols = [colT1, colT2, colT3, colT4].filter((i) => i !== -1);

  const tutorMap = new Map<string, Tutor>();
  const tutorRows = new Map<string, number[]>();
  const tutorNames = new Map<string, Set<string>>();
  const existingTutorById = new Map(existing.tutors.map((t) => [t.id, t]));
  const existingSchoolByName = new Map(existing.schools.map((s) => [s.name.trim().toLowerCase(), s]));

  let lastNumbered: ImportSchoolRecord | null = null;
  let candidateCounter = 1;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const excelRow = r + 1;
    const schoolName = colName !== -1 ? cellStr(row[colName]) : '';
    const schoolNumber = colNum !== -1 ? cellStr(row[colNum]) : '';
    const language = colLang !== -1 ? cellStr(row[colLang]) : '';
    const sessionStatus = colSession !== -1 ? asSession(cellStr(row[colSession])) : '';
    const grades = colGrades !== -1 ? cellStr(row[colGrades]) : '';
    const neededRaw = colNeeded !== -1 ? cellStr(row[colNeeded]) : '';
    const neededTutors = parseNeeded(neededRaw);
    const startDate = colStart !== -1 ? cellStr(row[colStart]) : '';
    const statusInfo = readStatus(colStatus !== -1 ? cellStr(row[colStatus]) : '');
    const tutorCells = tutorCols.map((c) => cellStr(row[c])).filter(Boolean);
    const hasContinuationData = Boolean(sessionStatus || grades || neededRaw || tutorCells.length > 0);

    if (!schoolName && !hasContinuationData) continue;

    if (!schoolName && lastNumbered) {
      const continuation: ImportContinuationRecord = {
        excelRow,
        parentExcelRow: lastNumbered.excelRow,
        parentSchoolId: lastNumbered.schoolId,
        parentSchoolName: lastNumbered.name,
        sessionStatus,
        grades,
        neededTutors,
        sourceStatus: statusInfo.sourceStatus,
        startDate,
        decisionRequired: true,
        reason:
          'Continuation row is associated with the parent school, but Online/Offline meaning and assignment scope still require an explicit decision.',
      };
      preview.continuations.push(continuation);
      preview.manualDecisions.push({
        excelRow,
        field: 'continuation',
        message: continuation.reason,
      });
      if (statusInfo.statusMissing) {
        preview.missingRequiredFields.push({
          excelRow,
          field: 'status',
          message: 'Status is blank in the source workbook.',
        });
      }
      collectTutorCells({
        preview,
        tutorCells,
        excelRow,
        schoolId: lastNumbered.schoolId,
        schoolName: lastNumbered.name,
        sessionStatus,
        grades,
        startDate,
        tutorMap,
        tutorRows,
        tutorNames,
        existingTutorById,
        candidateCounterRef: () => candidateCounter++,
      });
      continue;
    }

    if (!schoolName) {
      preview.manualDecisions.push({
        excelRow,
        field: 'school',
        message: 'Row has operational data but no school name and no verified parent.',
      });
      continue;
    }

    const schoolId = `WB-R${excelRow}`;
    const record: ImportSchoolRecord = {
      excelRow,
      sourceKind: 'numbered',
      schoolNumber,
      schoolId,
      name: schoolName,
      language,
      sessionStatus,
      sourceStatus: statusInfo.sourceStatus,
      statusMissing: statusInfo.statusMissing,
      grades,
      neededTutors,
      startDate,
      government: colGov !== -1 ? cellStr(row[colGov]) : '',
      address: colAddr !== -1 ? cellStr(row[colAddr]) : '',
      locationUrl: colUrl !== -1 ? cellStr(row[colUrl]) : '',
    };
    preview.schoolRecords.push(record);
    lastNumbered = record;

    if (!language) {
      preview.missingRequiredFields.push({ excelRow, field: 'language', message: 'Language is blank.' });
    }
    if (!sessionStatus) {
      preview.missingRequiredFields.push({ excelRow, field: 'sessionStatus', message: 'Session status is blank.' });
    }
    if (statusInfo.statusMissing) {
      preview.missingRequiredFields.push({
        excelRow,
        field: 'status',
        message: statusInfo.sourceStatus
          ? `Status value "${statusInfo.sourceStatus}" is not a recognized coverage status.`
          : 'Status is blank in the source workbook.',
      });
    }
    if (neededTutors === null) {
      preview.missingRequiredFields.push({
        excelRow,
        field: 'neededTutors',
        message: 'Needed tutor count is blank.',
      });
    }

    const existingSchool = existingSchoolByName.get(schoolName.toLowerCase());
    if (existingSchool) {
      preview.existingSchoolMatches.push({ excelRow, schoolId: existingSchool.id, name: existingSchool.name });
      const comparisons: Array<[string, string, string]> = [
        ['language', existingSchool.language, language],
        ['sessionStatus', existingSchool.sessionStatus, sessionStatus],
        ['grades', existingSchool.grades, grades],
        ['status', existingSchool.status, statusInfo.sourceStatus],
        ['neededTutors', String(existingSchool.neededTutors), neededTutors === null ? '' : String(neededTutors)],
      ];
      for (const [field, existingValue, incomingValue] of comparisons) {
        if (incomingValue && existingValue !== incomingValue) {
          preview.conflicts.push({
            excelRow,
            recordType: 'school',
            recordId: existingSchool.id,
            field,
            existingValue,
            incomingValue,
          });
        }
      }
    } else {
      preview.newSchoolCandidates.push({ excelRow, name: schoolName });
    }

    collectTutorCells({
      preview,
      tutorCells,
      excelRow,
      schoolId,
      schoolName,
      sessionStatus,
      grades,
      startDate,
      tutorMap,
      tutorRows,
      tutorNames,
      existingTutorById,
      candidateCounterRef: () => candidateCounter++,
    });

    if (colTContacts !== -1) {
      const contactVal = cellStr(row[colTContacts]);
      if (contactVal && /\bT-\s*\d+\b/i.test(contactVal) && !/\d{8,}/.test(contactVal)) {
        preview.disputedSourceRecords.push({
          excelRow,
          field: 'tutorsContact',
          message: 'Contact column contains a Tutor ID. This is preserved as a disputed source record and is not auto-assigned.',
        });
        preview.manualDecisions.push({
          excelRow,
          field: 'tutorsContact',
          message: 'Decide whether the contact-column Tutor ID is an assignment.',
        });
      }
    }
  }

  preview.tutors = [...tutorMap.values()];
  preview.schools = preview.schoolRecords.map((record) => toPreviewSchool(record, preview.continuations));
  preview.newTutorCandidates = [...tutorMap.values()]
    .filter((t) => !existingTutorById.has(t.id))
    .map((t) => ({
      tutorId: t.id,
      name: t.name,
      excelRows: tutorRows.get(t.id) ?? [],
    }));

  for (const [tutorId, names] of tutorNames) {
    if (names.size > 1) {
      preview.duplicateCandidates.push({
        kind: 'tutor-name-conflict',
        key: tutorId,
        excelRows: tutorRows.get(tutorId) ?? [],
        detail: `Tutor ID ${tutorId} appears with more than one source name.`,
      });
      preview.manualDecisions.push({
        excelRow: (tutorRows.get(tutorId) ?? [0])[0] ?? 0,
        field: 'tutorName',
        message: `Tutor ID ${tutorId} has conflicting source names.`,
      });
    }
  }

  for (const tutor of preview.tutors) {
    if (!tutor.language) {
      preview.manualDecisions.push({
        excelRow: (tutorRows.get(tutor.id) ?? [0])[0] ?? 0,
        field: 'tutorLanguage',
        message: `Tutor ${tutor.id} has no source language.`,
      });
    }
  }

  preview.stats = {
    totalTutors: preview.tutors.length,
    totalSchools: preview.schoolRecords.length,
    mergedRows: 0,
    exactMatches: preview.candidates.filter((c) => c.matchConfidence === 'exact_id').length,
    fuzzyMatches: 0,
    newFromSchool: preview.candidates.filter((c) => c.matchConfidence === 'new_from_school').length,
    unmatched: preview.candidates.filter((c) => c.matchConfidence === 'unmatched').length,
    supportAssignments: preview.candidates.filter((c) => c.role === 'Support').length,
    sourceSchoolCount: preview.schoolRecords.length,
    continuationRowCount: preview.continuations.length,
    uniqueTutorIds: preview.tutors.length,
    populatedTutorSlots: preview.candidates.length,
  };

  return preview;
}

function collectTutorCells(args: {
  preview: ImportDryRunPreview;
  tutorCells: string[];
  excelRow: number;
  schoolId: string;
  schoolName: string;
  sessionStatus: string;
  grades: string;
  startDate: string;
  tutorMap: Map<string, Tutor>;
  tutorRows: Map<string, number[]>;
  tutorNames: Map<string, Set<string>>;
  existingTutorById: Map<string, Tutor>;
  candidateCounterRef: () => number;
}): void {
  const {
    preview,
    tutorCells,
    excelRow,
    schoolId,
    schoolName,
    sessionStatus,
    grades,
    startDate,
    tutorMap,
    tutorRows,
    tutorNames,
    existingTutorById,
    candidateCounterRef,
  } = args;

  for (const rawText of tutorCells) {
    const parsed = parseTutorCell(rawText, startDate);
    let matchedTutorId: string | null = null;
    let matchConfidence: ParsedAssignmentCandidate['matchConfidence'] = 'unmatched';

    if (parsed.extractedId) {
      const existing = existingTutorById.get(parsed.extractedId);
      if (existing) {
        matchedTutorId = existing.id;
        matchConfidence = 'exact_id';
        if (!tutorMap.has(existing.id)) tutorMap.set(existing.id, existing);
        preview.existingTutorMatches.push({
          excelRow,
          tutorId: existing.id,
          name: existing.name,
        });
        if (parsed.extractedName && existing.name !== parsed.extractedName) {
          preview.conflicts.push({
            excelRow,
            recordType: 'tutor',
            recordId: existing.id,
            field: 'name',
            existingValue: existing.name,
            incomingValue: parsed.extractedName,
          });
        }
      } else {
        const current = tutorMap.get(parsed.extractedId);
        if (!current) {
          tutorMap.set(parsed.extractedId, {
            id: parsed.extractedId,
            name: parsed.extractedName,
            language: '' as Tutor['language'],
            notes: '',
            status: 'active',
          });
          matchConfidence = 'new_from_school';
        } else {
          matchConfidence = 'exact_id';
        }
        matchedTutorId = parsed.extractedId;
      }
      const rowsForId = tutorRows.get(parsed.extractedId) ?? [];
      rowsForId.push(excelRow);
      tutorRows.set(parsed.extractedId, rowsForId);
      const names = tutorNames.get(parsed.extractedId) ?? new Set<string>();
      if (parsed.extractedName) names.add(parsed.extractedName);
      tutorNames.set(parsed.extractedId, names);
    } else {
      preview.unresolvedTutorNames.push({
        excelRow,
        name: parsed.extractedName,
        rawText,
        schoolName,
      });
    }

    preview.candidates.push({
      id: `IMP-${candidateCounterRef()}`,
      rawText,
      schoolId,
      schoolName,
      groupId: `${schoolId}-R${excelRow}`,
      groupLabel: `${sessionStatus} ${grades}`.trim(),
      matchedTutorId,
      matchConfidence,
      matchScore: matchedTutorId ? 1 : 0,
      extractedId: parsed.extractedId,
      extractedName: parsed.extractedName,
      role: parsed.role,
      dates: parsed.dates,
      dateUncertain: parsed.dateUncertain,
      note: parsed.note,
      needsReview: matchConfidence === 'unmatched' || (parsed.role === 'Support' && parsed.dateUncertain),
      excelRow,
      sessionStatus,
    });
  }
}

function toPreviewSchool(record: ImportSchoolRecord, continuations: ImportContinuationRecord[]): School {
  const related = continuations.filter((c) => c.parentSchoolId === record.schoolId);
  const sessionStatus = (record.sessionStatus === 'Online' || record.sessionStatus === 'Offline'
    ? record.sessionStatus
    : 'Offline') as SessionStatus;
  const language: SchoolLanguage = record.language === 'Arabic' ? 'Arabic' : 'English';
  const status = record.sourceStatus === 'Covered' ? 'Covered' : 'Not covered';
  return {
    id: record.schoolId,
    name: record.name,
    language,
    sessionStatus,
    government: record.government,
    address: record.address,
    locationUrl: record.locationUrl,
    startDate: record.startDate,
    numStudents: 0,
    grades: record.grades,
    neededTutors: record.neededTutors ?? 0,
    educationOwner: '',
    pmComments: '',
    status,
    groups:
      related.length > 0
        ? [
            {
              id: `${record.schoolId}-R${record.excelRow}`,
              grades: record.grades,
              sessionStatus,
              neededTutors: record.neededTutors ?? 0,
              startDate: record.startDate,
              language,
            },
            ...related.map((c) => ({
              id: `${record.schoolId}-R${c.excelRow}`,
              grades: c.grades,
              sessionStatus: (c.sessionStatus === 'Online' || c.sessionStatus === 'Offline'
                ? c.sessionStatus
                : sessionStatus) as SessionStatus,
              neededTutors: c.neededTutors ?? 0,
              startDate: c.startDate,
              language,
            })),
          ]
        : undefined,
  };
}

export function canConfirmImport(preview: ImportDryRunPreview, decisions: ImportDecisionState | boolean): boolean {
  const state: ImportDecisionState =
    typeof decisions === 'boolean'
      ? {
          reviewed: decisions,
          resolvedTutorIds: {},
          resolvedStatuses: {},
          resolvedTutorLanguages: {},
          acknowledgedContinuations: [],
          skippedCandidateIds: [],
        }
      : decisions;

  if (!state.reviewed) return false;
  if (preview.writePolicy.replaceExisting !== false || preview.writePolicy.writes !== false) return false;
  if (preview.conflicts.length > 0) return false;

  const unresolvedOpen = preview.unresolvedTutorNames.filter((u) => {
    const candidate = preview.candidates.find((c) => c.excelRow === u.excelRow && c.extractedName === u.name);
    if (candidate && state.skippedCandidateIds.includes(candidate.id)) return false;
    return !state.resolvedTutorIds[`${u.excelRow}:${u.name}`];
  });
  if (unresolvedOpen.length > 0) return false;

  const missingStatus = preview.schoolRecords.filter((s) => s.statusMissing && !state.resolvedStatuses[s.excelRow]);
  if (missingStatus.length > 0) return false;
  if (preview.schoolRecords.some((s) => s.language !== 'English' && s.language !== 'Arabic')) return false;
  if (preview.schoolRecords.some((s) => s.sessionStatus !== 'Online' && s.sessionStatus !== 'Offline')) return false;

  const openContinuations = preview.continuations.filter((c) => !state.acknowledgedContinuations.includes(c.excelRow));
  if (openContinuations.length > 0) return false;

  const missingLang = preview.tutors.filter((t) => t.language !== 'EN' && t.language !== 'AR' && !state.resolvedTutorLanguages[t.id]);
  if (missingLang.length > 0) return false;

  if (preview.disputedSourceRecords.length > 0) return false;
  if (preview.duplicateCandidates.length > 0) return false;
  return true;
}

export function importWriteWouldReplaceExisting(): boolean {
  return IMPORT_REPLACE_EXISTING_DEFAULT;
}
