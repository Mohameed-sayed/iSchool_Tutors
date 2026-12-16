import * as XLSX from 'xlsx';
import type {
  Assignment,
  ImportPreviewData,
  ParsedAssignmentCandidate,
  School,
  SchoolCoverageStatus,
  SchoolGroup,
  SchoolLanguage,
  SessionStatus,
  Tutor,
  TutorLanguage,
} from '../types';

function cellStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export function excelSerialToIso(serial: unknown): string {
  if (serial === null || serial === undefined || serial === '') return '';
  if (typeof serial === 'number' && Number.isFinite(serial) && serial > 20000) {
    // Excel epoch starts 1899-12-30
    const utcMs = Math.round((serial - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  const s = String(serial).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const numeric = Number(s);
  if (!Number.isNaN(numeric) && numeric > 20000) {
    return excelSerialToIso(numeric);
  }
  return s;
}

function normalizePhone(raw: unknown): string | undefined {
  const s = cellStr(raw);
  if (!s) return undefined;
  // Handle Excel numeric phones like 1116097974 -> 01116097974
  const cleaned = s.replace(/[^\d]/g, '');
  if (!cleaned) return s;
  if (cleaned.length === 10 && cleaned.startsWith('1')) {
    return `0${cleaned}`;
  }
  return s.replace(/\s+/g, '');
}

function normalizeTutorLanguage(raw: unknown): TutorLanguage {
  const s = cellStr(raw).toLowerCase();
  if (s.startsWith('ar') || s.includes('arab')) return 'AR';
  // Handles typos like "Englsih"
  if (s.startsWith('en') || s.includes('eng')) return 'EN';
  return 'EN';
}

function normalizeSchoolLanguage(raw: unknown): SchoolLanguage {
  const s = cellStr(raw).toLowerCase();
  if (s.startsWith('ar') || s.includes('arab')) return 'Arabic';
  return 'English';
}

function normalizeSessionStatus(raw: unknown): SessionStatus {
  const s = cellStr(raw).toLowerCase();
  if (s.includes('online') || s.includes('onine')) return 'Online';
  return 'Offline';
}

function normalizeSchoolStatus(raw: unknown): SchoolCoverageStatus {
  const s = cellStr(raw).toLowerCase();
  if (s === 'covered') return 'Covered';
  return 'Not covered';
}

function normalizeTutorId(raw: string): string {
  const match = raw.match(/T-\s*(\d+)/i);
  if (match) return `T-${match[1]}`;
  return raw.trim().toUpperCase();
}

/**
 * Simple normalized Levenshtein + token overlap similarity (0..1) for fuzzy tutor matching.
 */
function similarityScore(query: string, target: string): number {
  const q = query.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const t = target.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q || !t) return 0;
  if (q === t) return 1;
  if (t.startsWith(q) || t.includes(` ${q}`) || q.includes(t)) {
    return 0.85;
  }

  const qTokens = q.split(' ').filter(Boolean);
  const tTokens = t.split(' ').filter(Boolean);

  let tokenHits = 0;
  for (const qt of qTokens) {
    let bestToken = 0;
    for (const tt of tTokens) {
      if (qt === tt) {
        bestToken = 1;
        break;
      }
      if (tt.startsWith(qt) || qt.startsWith(tt)) {
        bestToken = Math.max(bestToken, 0.8);
      } else {
        const lev = levenshtein(qt, tt);
        const maxLen = Math.max(qt.length, tt.length);
        const sim = 1 - lev / maxLen;
        if (sim > 0.72) bestToken = Math.max(bestToken, sim);
      }
    }
    tokenHits += bestToken;
  }

  const tokenScore = tokenHits / Math.max(qTokens.length, 1);
  // Bonus if first name matches strongly
  const firstMatch =
    qTokens[0] && tTokens[0] && (qTokens[0] === tTokens[0] || levenshtein(qTokens[0], tTokens[0]) <= 1)
      ? 0.15
      : 0;

  return Math.min(1, tokenScore * 0.85 + firstMatch);
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

/**
 * Parse a cell like:
 * - "Mai Reda T-4443"
 * - "T-26729 -Aalaa Ahmad"
 * - "Hagar Ahmed Mahmoud T-11609 "
 * - "Shehab Mohamed Abdo T-12536 \n( Support this week 20/9 )"
 * - "Mohamed Elsayed Tohamy T-11577\n ( Support this Wed, Thurs (23,24) ) "
 */
export function parseTutorCell(
  rawText: string,
  schoolStartDateIso: string
): {
  extractedId?: string;
  extractedName: string;
  role: 'Main' | 'Support';
  dates: string[];
  dateUncertain: boolean;
  note: string;
} {
  const cleanedRaw = rawText.replace(/\r/g, '').trim();
  const idMatch = cleanedRaw.match(/\b(T-\s*\d+)\b/i);
  const extractedId = idMatch ? normalizeTutorId(idMatch[1]) : undefined;

  // Detect Support note inside parentheses or after "support"
  let role: 'Main' | 'Support' = 'Main';
  let note = '';
  const dates: string[] = [];
  let dateUncertain = false;

  const supportIdx = cleanedRaw.search(/\bsupport\b/i);
  let matchedSupportSlice = '';
  if (supportIdx !== -1) {
    role = 'Support';
    // Walk back across whitespace to include an opening '(' if present
    let startIdx = supportIdx;
    while (startIdx > 0 && /\s/.test(cleanedRaw[startIdx - 1])) startIdx--;
    if (startIdx > 0 && cleanedRaw[startIdx - 1] === '(') startIdx--;
    else startIdx = supportIdx;

    if (cleanedRaw[startIdx] === '(') {
      let depth = 0;
      let endIdx = cleanedRaw.length;
      for (let i = startIdx; i < cleanedRaw.length; i++) {
        if (cleanedRaw[i] === '(') depth++;
        else if (cleanedRaw[i] === ')') {
          depth--;
          if (depth === 0) {
            endIdx = i + 1;
            break;
          }
        }
      }
      matchedSupportSlice = cleanedRaw.slice(startIdx, endIdx);
      note = matchedSupportSlice.slice(1, matchedSupportSlice.endsWith(')') ? -1 : undefined).replace(/\s+/g, ' ').trim();
    } else {
      matchedSupportSlice = cleanedRaw.slice(startIdx);
      note = matchedSupportSlice.replace(/\s+/g, ' ').trim();
    }

    const refYear =
      schoolStartDateIso && /^\d{4}/.test(schoolStartDateIso) ? Number(schoolStartDateIso.slice(0, 4)) : 2026;
    const refMonth =
      schoolStartDateIso && /^\d{4}-\d{2}/.test(schoolStartDateIso) ? Number(schoolStartDateIso.slice(5, 7)) : 9;

    // Pattern 1: d/m or dd/mm e.g. 20/9
    const dmMatches = [...note.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)];
    for (const m of dmMatches) {
      const day = Number(m[1]);
      const month = Number(m[2]);
      const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : refYear;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        dates.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
      }
    }

    // Pattern 2: numbers in parens like (23,24)
    const dayNumMatch = note.match(/\(\s*(\d{1,2}(?:\s*,\s*\d{1,2})+)\s*\)/);
    if (dayNumMatch && dates.length === 0) {
      const nums = dayNumMatch[1].split(',').map((x) => Number(x.trim()));
      for (const day of nums) {
        if (day >= 1 && day <= 31) {
          dates.push(`${refYear}-${String(refMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
        }
      }
      if (dates.length > 0) dateUncertain = true;
    }

    // Pattern 3: Weekday names fallback
    if (dates.length === 0) {
      const wdPatterns: [RegExp, string][] = [
        [/\bsat(?:urday)?\b/i, 'Sat'],
        [/\bsun(?:day)?\b/i, 'Sun'],
        [/\bmon(?:day)?\b/i, 'Mon'],
        [/\btue(?:s|sday)?\b/i, 'Tue'],
        [/\bwed(?:nesday)?\b/i, 'Wed'],
        [/\bthu(?:r|rs|rsday)?\b/i, 'Thu'],
        [/\bfri(?:day)?\b/i, 'Fri'],
      ];
      for (const [rx, code] of wdPatterns) {
        if (rx.test(note)) dates.push(code);
      }
      if (dates.length === 0) {
        dateUncertain = true;
      }
    }
  }

  // Strip support block and ID to isolate tutor name
  let namePart = cleanedRaw;
  if (matchedSupportSlice) {
    namePart = namePart.replace(matchedSupportSlice, ' ');
  }
  if (idMatch) {
    namePart = namePart.replace(idMatch[0], ' ');
  }
  const extractedName = namePart
    .replace(/[()[\]]/g, ' ')
    .replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    extractedId,
    extractedName: extractedName || extractedId || cleanedRaw,
    role,
    dates,
    dateUncertain,
    note,
  };
}

function findHeaderIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => h.toLowerCase().replace(/\s+/g, ' ').trim());
  for (const cand of candidates) {
    const idx = normalized.findIndex((h) => h.includes(cand.toLowerCase()));
    if (idx !== -1) return idx;
  }
  return -1;
}

export function parseWorkbookBuffer(buffer: ArrayBuffer, fileName = 'workbook.xlsx'): ImportPreviewData {
  const wb = XLSX.read(buffer, { type: 'array' });
  const tutorMap = new Map<string, Tutor>();
  const tutorRemoveFlags = new Map<string, { keepCount: number; removeCount: number; activeNoCount: number }>();

  // 1. Parse "All tutors Data"
  const allTutorsSheetName = wb.SheetNames.find((n) => n.toLowerCase().includes('all tutors'));
  if (allTutorsSheetName) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[allTutorsSheetName], { header: 1, defval: '' });
    const headers = (rows[0] ?? []).map(cellStr);
    const idCol = findHeaderIndex(headers, ['id']);
    const nameCol = findHeaderIndex(headers, ['name']);
    const phoneCol = findHeaderIndex(headers, ['phone']);
    const activeCol = findHeaderIndex(headers, ['active']);
    const langCol = findHeaderIndex(headers, ['language']);
    const empCol = findHeaderIndex(headers, ['employment']);
    const statusOrgCol = findHeaderIndex(headers, ['status in the org']);
    const orgCol = findHeaderIndex(headers, ['org']);

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const rawId = cellStr(row[idCol]);
      const name = cellStr(row[nameCol]);
      if (!rawId || !name) continue;
      const id = normalizeTutorId(rawId);

      const statusOrg = cellStr(row[statusOrgCol]).toLowerCase();
      const activeVal = cellStr(row[activeCol]).toLowerCase();
      const flags = tutorRemoveFlags.get(id) ?? { keepCount: 0, removeCount: 0, activeNoCount: 0 };
      if (statusOrg.includes('remove')) flags.removeCount++;
      else flags.keepCount++;
      if (activeVal === 'no') flags.activeNoCount++;
      tutorRemoveFlags.set(id, flags);

      const phone = normalizePhone(row[phoneCol]);
      const lang = normalizeTutorLanguage(row[langCol]);
      const emp = cellStr(row[empCol]);
      const org = cellStr(row[orgCol]);

      const existing = tutorMap.get(id);
      if (existing) {
        if (!existing.phone && phone) existing.phone = phone;
        if (name.length > existing.name.length) existing.name = name;
        if (org && !existing.notes.includes(org)) {
          existing.notes = existing.notes ? `${existing.notes}; ${org}` : org;
        }
      } else {
        tutorMap.set(id, {
          id,
          name,
          language: lang,
          phone,
          notes: org ? `Prev org: ${org}` : '',
          status: 'active',
          employmentType: emp || undefined,
        });
      }
    }

    // Apply "out" status only if all rows indicate removed or active=no
    for (const [id, flags] of tutorRemoveFlags.entries()) {
      const t = tutorMap.get(id);
      if (!t) continue;
      if ((flags.removeCount > 0 && flags.keepCount === 0) || flags.activeNoCount > 0) {
        t.status = 'out';
      }
    }
  }

  // 2. Parse "I2S 20252026 Tutors optimizatio" for EN/AR verification & availability summary
  const optSheetName = wb.SheetNames.find(
    (n) => n.toLowerCase().includes('20252026') && n.toLowerCase().includes('optimiz')
  );
  if (optSheetName) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[optSheetName], { header: 1, defval: '' });
    const headerRow = rows[0] ?? [];
    const langRow = rows[1] ?? [];

    // Map day rows
    const colAvailDays = new Map<number, Set<string>>();
    let currentDay = '';
    for (let r = 2; r < rows.length; r++) {
      const dayCell = cellStr(rows[r]?.[0]);
      if (dayCell) currentDay = dayCell.slice(0, 3);
      if (!currentDay) continue;
      for (let c = 2; c < headerRow.length; c++) {
        const val = cellStr(rows[r]?.[c]);
        if (val === '1' || val === '1.0') {
          const set = colAvailDays.get(c) ?? new Set<string>();
          set.add(currentDay);
          colAvailDays.set(c, set);
        }
      }
    }

    for (let c = 2; c < headerRow.length; c++) {
      const hdr = cellStr(headerRow[c]);
      if (!hdr) continue;
      const parsed = parseTutorCell(hdr, '');
      const langRaw = cellStr(langRow[c]);
      const lang: TutorLanguage | null = langRaw ? normalizeTutorLanguage(langRaw) : null;
      const days = colAvailDays.get(c);
      const availSummary = days && days.size > 0 ? [...days].join(', ') : undefined;

      if (parsed.extractedId) {
        const existing = tutorMap.get(parsed.extractedId);
        if (existing) {
          if (lang) existing.language = lang;
          if (availSummary) existing.availabilitySummary = availSummary;
        } else {
          tutorMap.set(parsed.extractedId, {
            id: parsed.extractedId,
            name: parsed.extractedName,
            language: lang ?? 'AR',
            notes: 'Imported from Tutors Optimization sheet',
            status: 'active',
            availabilitySummary: availSummary,
          });
        }
      }
    }
  }

  // 3. Enrich from "Full timers" and "Available Full timers Tutors"
  const fullTimerSheets = wb.SheetNames.filter((n) => n.toLowerCase().includes('full timers'));
  for (const sName of fullTimerSheets) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sName], { header: 1, defval: '' });
    const headers = (rows[0] ?? []).map(cellStr);
    const idCol = findHeaderIndex(headers, ['id']);
    const nameCol = findHeaderIndex(headers, ['name']);
    const langCol = findHeaderIndex(headers, ['language']);
    const govCol = findHeaderIndex(headers, ['governorate', 'area']);
    if (idCol === -1 || nameCol === -1) continue;

    for (let r = 1; r < rows.length; r++) {
      const rawId = cellStr(rows[r]?.[idCol]);
      const name = cellStr(rows[r]?.[nameCol]);
      if (!rawId || !name) continue;
      const id = normalizeTutorId(rawId);
      const gov = govCol !== -1 ? cellStr(rows[r]?.[govCol]) : '';
      const lang = langCol !== -1 ? normalizeTutorLanguage(rows[r]?.[langCol]) : 'AR';
      const existing = tutorMap.get(id);
      if (existing) {
        if (gov && !existing.notes.includes(gov)) {
          existing.notes = existing.notes ? `${existing.notes} | Area: ${gov}` : `Area: ${gov}`;
        }
      } else {
        tutorMap.set(id, {
          id,
          name,
          language: lang,
          notes: gov ? `Area: ${gov}` : 'Full timer',
          status: 'active',
          employmentType: 'Full Time',
        });
      }
    }
  }

  // Also scan "Quality Scheduele" solely to capture known ID<->Name pairs like "Kyrollos Essam T-2070"
  const qualitySheet = wb.SheetNames.find((n) => n.toLowerCase().includes('quality'));
  if (qualitySheet) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[qualitySheet], { header: 1, defval: '' });
    const headers = (rows[0] ?? []).map(cellStr);
    const tCols = [
      findHeaderIndex(headers, ['tutor  1', 'tutor 1']),
      findHeaderIndex(headers, ['tutor  2', 'tutor 2']),
      findHeaderIndex(headers, ['tutor  3', 'tutor 3']),
    ].filter((i) => i !== -1);
    for (let r = 1; r < rows.length; r++) {
      for (const c of tCols) {
        const val = cellStr(rows[r]?.[c]);
        if (!val) continue;
        const p = parseTutorCell(val, '');
        if (p.extractedId && !tutorMap.has(p.extractedId)) {
          tutorMap.set(p.extractedId, {
            id: p.extractedId,
            name: p.extractedName,
            language: 'EN',
            notes: 'Found in Quality Schedule',
            status: 'active',
          });
        }
      }
    }
  }

  // 4. Parse "I2S - 20262027 Schools needed t"
  const schoolsSheetName =
    wb.SheetNames.find((n) => n.toLowerCase().includes('20262027') && n.toLowerCase().includes('school')) ??
    wb.SheetNames.find((n) => n.toLowerCase().includes('schools needed'));

  const schools: School[] = [];
  const candidates: ParsedAssignmentCandidate[] = [];
  let mergedRows = 0;

  if (schoolsSheetName) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[schoolsSheetName], { header: 1, defval: '' });
    const headers = (rows[0] ?? []).map(cellStr);

    const colName = findHeaderIndex(headers, ['school name']);
    const colLang = findHeaderIndex(headers, ['language']);
    const colSession = findHeaderIndex(headers, ['session status']);
    const colGov = findHeaderIndex(headers, ['government']);
    const colAddr = findHeaderIndex(headers, ['school address']);
    const colUrl = findHeaderIndex(headers, ['location url']);
    const colStart = findHeaderIndex(headers, ['starting date']);
    const colTime = findHeaderIndex(headers, ['timetable']);
    const colStudents = findHeaderIndex(headers, ['num. of students', 'num of students', 'actual']);
    const colGrades = findHeaderIndex(headers, ['grades']);
    const colNeeded = findHeaderIndex(headers, ['needed tutors']);
    const colT1 = findHeaderIndex(headers, ['1st']);
    const colT2 = findHeaderIndex(headers, ['2nd']);
    const colT3 = findHeaderIndex(headers, ['3rd']);
    const colT4 = findHeaderIndex(headers, ['4th']);
    const colTContacts = findHeaderIndex(headers, ['tutors contact']);
    const colPm = findHeaderIndex(headers, ['pm comments']);
    const colSchoolContact = findHeaderIndex(headers, ['school contact']);
    const colOwner = findHeaderIndex(headers, ['education owner']);
    const colStatus = findHeaderIndex(headers, ['status']);

    const tutorCols = [colT1, colT2, colT3, colT4].filter((i) => i !== -1);

    let lastSchool: School | null = null;
    let schoolCounter = 1;
    let candidateCounter = 1;

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;

      const schoolName = colName !== -1 ? cellStr(row[colName]) : '';
      const rowGrades = colGrades !== -1 ? cellStr(row[colGrades]) : '';
      const rowSession = colSession !== -1 && cellStr(row[colSession]) ? normalizeSessionStatus(row[colSession]) : null;
      const rowNeededRaw = colNeeded !== -1 ? Number(row[colNeeded]) : 0;
      const rowNeeded = Number.isFinite(rowNeededRaw) && rowNeededRaw > 0 ? rowNeededRaw : 0;
      const rowStart = colStart !== -1 ? excelSerialToIso(row[colStart]) : '';
      const rowLang = colLang !== -1 && cellStr(row[colLang]) ? normalizeSchoolLanguage(row[colLang]) : null;

      // Collect tutor cell strings from 1st..4th + accidental tutor entry in Tutors Contact column
      const rawTutorCells: string[] = [];
      for (const tc of tutorCols) {
        const val = cellStr(row[tc]);
        if (val) rawTutorCells.push(val);
      }
      if (colTContacts !== -1) {
        const tcVal = cellStr(row[colTContacts]);
        // Only treat as extra tutor cell if it has a T-ID and no 8+ digit phone number (e.g. EIS Zayed row 21)
        if (tcVal && /\bT-\s*\d+\b/i.test(tcVal) && !/\d{8,}/.test(tcVal)) {
          rawTutorCells.push(tcVal);
        }
      }

      const hasSubRowData = Boolean(rowGrades || rowSession || rowNeeded > 0 || rawTutorCells.length > 0);

      if (!schoolName && !hasSubRowData) {
        continue; // Skip blank trailing rows (e.g. rows 22-44 with only Slack=0)
      }

      let targetSchool: School;
      let targetGroupId: string | undefined;
      let targetGroupLabel: string | undefined;

      if (!schoolName && lastSchool) {
        // Merge into the school above as a sub-group
        mergedRows++;
        const grpIdx = (lastSchool.groups?.length ?? 0) + 1;
        targetGroupId = `${lastSchool.id}-g${grpIdx}`;
        const grpSession = rowSession ?? lastSchool.sessionStatus;
        const grpGrades = rowGrades || `Group ${grpIdx}`;
        targetGroupLabel = `${grpSession} ${grpGrades}`.trim();

        const newGroup: SchoolGroup = {
          id: targetGroupId,
          grades: grpGrades,
          sessionStatus: grpSession,
          neededTutors: rowNeeded,
          startDate: rowStart || lastSchool.startDate,
          language: rowLang ?? lastSchool.language,
        };
        lastSchool.groups = [...(lastSchool.groups ?? []), newGroup];
        lastSchool.neededTutors = lastSchool.groups.reduce((sum, g) => sum + g.neededTutors, 0);
        if (rowGrades && !lastSchool.grades.includes(rowGrades)) {
          lastSchool.grades = lastSchool.grades ? `${lastSchool.grades} / ${rowGrades}` : rowGrades;
        }
        targetSchool = lastSchool;
      } else {
        const schoolId = `SCH-${String(schoolCounter++).padStart(3, '0')}`;
        const primaryLang = rowLang ?? 'English';
        const primarySession = rowSession ?? 'Offline';
        const firstGroupId = `${schoolId}-g1`;
        const firstGroup: SchoolGroup = {
          id: firstGroupId,
          grades: rowGrades || 'All Grades',
          sessionStatus: primarySession,
          neededTutors: rowNeeded,
          startDate: rowStart,
          language: primaryLang,
        };

        const studentsRaw = colStudents !== -1 ? Number(row[colStudents]) : 0;

        targetSchool = {
          id: schoolId,
          name: schoolName || `Unnamed School ${schoolCounter}`,
          language: primaryLang,
          sessionStatus: primarySession,
          government: colGov !== -1 ? cellStr(row[colGov]) : '',
          address: colAddr !== -1 ? cellStr(row[colAddr]) : '',
          locationUrl: colUrl !== -1 ? cellStr(row[colUrl]) : '',
          startDate: rowStart,
          numStudents: Number.isFinite(studentsRaw) && studentsRaw > 0 ? studentsRaw : 0,
          grades: rowGrades,
          neededTutors: rowNeeded,
          educationOwner: colOwner !== -1 ? cellStr(row[colOwner]) : '',
          pmComments: colPm !== -1 ? cellStr(row[colPm]) : '',
          status: colStatus !== -1 ? normalizeSchoolStatus(row[colStatus]) : 'Not covered',
          groups: [firstGroup],
          contactNum: colSchoolContact !== -1 ? cellStr(row[colSchoolContact]) : undefined,
          timetable: colTime !== -1 ? cellStr(row[colTime]) : undefined,
        };
        schools.push(targetSchool);
        lastSchool = targetSchool;
        targetGroupId = firstGroupId;
        targetGroupLabel = `${primarySession} ${rowGrades}`.trim();
      }

      // Parse tutor phone numbers from S column to enrich tutors if available
      if (colTContacts !== -1) {
        const contactBlock = cellStr(row[colTContacts]);
        for (const line of contactBlock.split(/\n+/)) {
          const phoneMatch = line.match(/([A-Za-z\s]+?)\s+(0?\d{9,11})/);
          if (phoneMatch) {
            const pName = phoneMatch[1].trim().toLowerCase();
            const pNum = normalizePhone(phoneMatch[2]);
            if (pNum) {
              for (const t of tutorMap.values()) {
                if (!t.phone && t.name.toLowerCase().includes(pName)) {
                  t.phone = pNum;
                }
              }
            }
          }
        }
      }

      // Match each tutor cell
      for (const rawCell of rawTutorCells) {
        const parsed = parseTutorCell(rawCell, targetSchool.startDate);
        let matchedTutorId: string | null = null;
        let matchConfidence: ParsedAssignmentCandidate['matchConfidence'] = 'unmatched';
        let matchScore = 0;

        if (parsed.extractedId) {
          if (tutorMap.has(parsed.extractedId)) {
            matchedTutorId = parsed.extractedId;
            matchConfidence = 'exact_id';
            matchScore = 1;
          } else {
            // Create tutor record from explicit T-ID found in Schools sheet
            const inferredLang: TutorLanguage = targetSchool.language === 'Arabic' ? 'AR' : 'EN';
            tutorMap.set(parsed.extractedId, {
              id: parsed.extractedId,
              name: parsed.extractedName,
              language: inferredLang,
              notes: `Added from Schools sheet (${targetSchool.name})`,
              status: 'active',
            });
            matchedTutorId = parsed.extractedId;
            matchConfidence = 'new_from_school';
            matchScore = 1;
          }
        } else {
          // Fuzzy name matching
          let bestId: string | null = null;
          let bestScore = 0;
          for (const tutor of tutorMap.values()) {
            const score = similarityScore(parsed.extractedName, tutor.name);
            if (score > bestScore) {
              bestScore = score;
              bestId = tutor.id;
            }
          }
          if (bestId && bestScore >= 0.45) {
            matchedTutorId = bestId;
            matchConfidence = 'fuzzy_name';
            matchScore = Number(bestScore.toFixed(2));
          } else {
            matchConfidence = 'unmatched';
            matchScore = Number(bestScore.toFixed(2));
          }
        }

        const needsReview =
          matchConfidence === 'fuzzy_name' ||
          matchConfidence === 'unmatched' ||
          (parsed.role === 'Support' && parsed.dateUncertain);

        candidates.push({
          id: `IMP-${candidateCounter++}`,
          rawText: rawCell,
          schoolId: targetSchool.id,
          schoolName: targetSchool.name,
          groupId: targetGroupId,
          groupLabel: targetGroupLabel,
          matchedTutorId,
          matchConfidence,
          matchScore,
          extractedId: parsed.extractedId,
          extractedName: parsed.extractedName,
          role: parsed.role,
          dates: parsed.dates,
          dateUncertain: parsed.dateUncertain,
          note: parsed.note,
          needsReview,
        });
      }
    }
  }

  // Collapse single-group schools that don't actually have multiple rows if desired,
  // or keep groups only when >1 group so UI stays clean!
  for (const s of schools) {
    if (s.groups && s.groups.length <= 1) {
      s.groups = undefined;
    }
  }

  const tutors = [...tutorMap.values()].sort((a, b) => a.id.localeCompare(b.id));

  const stats = {
    totalTutors: tutors.length,
    totalSchools: schools.length,
    mergedRows,
    exactMatches: candidates.filter((c) => c.matchConfidence === 'exact_id').length,
    fuzzyMatches: candidates.filter((c) => c.matchConfidence === 'fuzzy_name').length,
    newFromSchool: candidates.filter((c) => c.matchConfidence === 'new_from_school').length,
    unmatched: candidates.filter((c) => c.matchConfidence === 'unmatched').length,
    supportAssignments: candidates.filter((c) => c.role === 'Support').length,
  };

  return {
    fileName,
    tutors,
    schools,
    candidates,
    stats,
  };
}

export function candidatesToAssignments(candidates: ParsedAssignmentCandidate[]): Assignment[] {
  const assignments: Assignment[] = [];
  let idx = 1;
  for (const c of candidates) {
    if (c.skip || !c.matchedTutorId) continue;
    assignments.push({
      id: `ASG-${String(idx++).padStart(4, '0')}`,
      tutorId: c.matchedTutorId,
      schoolId: c.schoolId,
      groupId: c.groupId,
      role: c.role,
      dates: c.dates,
      note: c.note,
      needsReview: c.needsReview,
      rawSourceText: c.rawText,
    });
  }
  return assignments;
}

export function exportBoardToExcel(tutors: Tutor[], schools: School[], assignments: Assignment[]): void {
  const tutorMap = new Map(tutors.map((t) => [t.id, t]));
  const wb = XLSX.utils.book_new();

  // Sheet 1: Schools & Assignments (matching ops sheet style)
  const schoolRows = schools.map((s, idx) => {
    const sAsg = assignments.filter((a) => a.schoolId === s.id);
    const formatAsg = (a?: Assignment) => {
      if (!a) return '';
      const t = tutorMap.get(a.tutorId);
      const base = t ? `${t.name} ${t.id}` : a.tutorId;
      if (a.role === 'Support') {
        const days = a.dates.length > 0 ? a.dates.join(', ') : 'TBD';
        return `${base} (Support: ${days}${a.note ? ` - ${a.note}` : ''})`;
      }
      if (a.dates.length > 0) {
        return `${base} (Main: ${a.dates.join(', ')}${a.note ? ` - ${a.note}` : ''})`;
      }
      return base;
    };
    const mainCount = sAsg.filter((a) => a.role === 'Main').length;
    const assignedStatus = s.neededTutors > 0 && mainCount >= s.neededTutors ? 'Covered' : s.status;

    return {
      '#': idx + 1,
      'School Name': s.name,
      Language: s.language,
      'Session status': s.sessionStatus,
      Government: s.government,
      'School Address': s.address,
      'School Location URL': s.locationUrl,
      'Starting date': s.startDate,
      'Actual Num. of students': s.numStudents,
      Grades: s.grades,
      'Num.of needed tutors': s.neededTutors,
      '1st tutor': formatAsg(sAsg[0]),
      '2nd tutor': formatAsg(sAsg[1]),
      '3rd tutor': formatAsg(sAsg[2]),
      '4th tutor': formatAsg(sAsg[3]),
      'Extra tutors': sAsg.slice(4).map((a) => formatAsg(a)).join(' | '),
      'PM Comments': s.pmComments,
      'Education Owner': s.educationOwner,
      Status: assignedStatus,
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(schoolRows), 'Schools Assignments');

  // Sheet 2: Tutors
  const tutorRows = tutors.map((t) => {
    const tAsg = assignments.filter((a) => a.tutorId === t.id);
    return {
      ID: t.id,
      Name: t.name,
      Language: t.language,
      Phone: t.phone ?? '',
      Status: t.status,
      'Employment Type': t.employmentType ?? '',
      Availability: t.availabilitySummary ?? '',
      'Assigned Count': tAsg.length,
      Notes: t.notes,
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tutorRows), 'Tutors');

  // Sheet 3: Flat Assignments Log
  const schoolMap = new Map(schools.map((s) => [s.id, s]));
  const asgRows = assignments.map((a) => {
    const t = tutorMap.get(a.tutorId);
    const s = schoolMap.get(a.schoolId);
    return {
      'Assignment ID': a.id,
      'Tutor ID': a.tutorId,
      'Tutor Name': t?.name ?? '',
      'Tutor Lang': t?.language ?? '',
      'School ID': a.schoolId,
      'School Name': s?.name ?? '',
      'School Lang': s?.language ?? '',
      Role: a.role,
      'Dates / Days': a.role === 'Main' && a.dates.length === 0 ? 'All week' : a.dates.join(', '),
      Note: a.note,
      'Needs Review': a.needsReview ? 'Yes' : 'No',
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(asgRows), 'Assignments');

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Tutor_School_Assignments_${dateTag}.xlsx`);
}
