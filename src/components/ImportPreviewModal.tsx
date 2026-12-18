import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Layers, X } from 'lucide-react';
import type { ParsedAssignmentCandidate } from '../types';
import { WEEKDAYS } from '../types';
import { canConfirmImport, type ImportDecisionState, type ImportDryRunPreview } from '../utils/importDryRun';

interface ImportPreviewModalProps {
  preview: ImportDryRunPreview;
  onCancel: () => void;
  onConfirm: (resolvedCandidates: ParsedAssignmentCandidate[], decisions: ImportDecisionState) => void;
}

export const ImportPreviewModal: React.FC<ImportPreviewModalProps> = ({ preview, onCancel, onConfirm }) => {
  const [candidates, setCandidates] = useState<ParsedAssignmentCandidate[]>(preview.candidates);
  const [reviewed, setReviewed] = useState(false);
  const [resolvedStatuses, setResolvedStatuses] = useState<Record<number, 'Covered' | 'Not covered'>>({});
  const [resolvedTutorLanguages, setResolvedTutorLanguages] = useState<Record<string, 'EN' | 'AR'>>({});
  const [acknowledgedContinuations, setAcknowledgedContinuations] = useState<number[]>([]);
  const [filterMode, setFilterMode] = useState<'review' | 'all'>(
    preview.candidates.some((c) => c.needsReview) ? 'review' : 'all'
  );
  const [dateInputs, setDateInputs] = useState<Record<string, string>>({});
  const decisions: ImportDecisionState = {
    reviewed,
    resolvedTutorIds: Object.fromEntries(
      candidates
        .filter((c) => c.matchConfidence === 'unmatched' && c.matchedTutorId)
        .map((c) => [`${c.excelRow}:${c.extractedName}`, c.matchedTutorId as string])
    ),
    resolvedStatuses,
    resolvedTutorLanguages,
    acknowledgedContinuations,
    skippedCandidateIds: candidates.filter((c) => c.skip).map((c) => c.id),
  };
  const confirmEnabled = canConfirmImport(preview, decisions);

  const reviewCount = useMemo(() => candidates.filter((c) => c.needsReview && !c.skip).length, [candidates]);

  const visibleCandidates = useMemo(() => {
    if (filterMode === 'review') return candidates.filter((c) => c.needsReview);
    return candidates;
  }, [candidates, filterMode]);

  const updateCandidate = (id: string, patch: Partial<ParsedAssignmentCandidate>) => {
    setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const toggleWeekday = (c: ParsedAssignmentCandidate, day: string) => {
    const exists = c.dates.includes(day);
    const next = exists ? c.dates.filter((d) => d !== day) : [...c.dates, day];
    updateCandidate(c.id, { dates: next, dateUncertain: false });
  };

  const addSpecificDate = (c: ParsedAssignmentCandidate) => {
    const val = (dateInputs[c.id] ?? '').trim();
    if (!val) return;
    if (!c.dates.includes(val)) {
      updateCandidate(c.id, { dates: [...c.dates, val], dateUncertain: false });
    }
    setDateInputs((prev) => ({ ...prev, [c.id]: '' }));
  };

  const removeDateToken = (c: ParsedAssignmentCandidate, token: string) => {
    updateCandidate(c.id, { dates: c.dates.filter((d) => d !== token) });
  };

  const mergedSchools = useMemo(
    () => preview.schools.filter((s) => s.groups && s.groups.length > 1),
    [preview.schools]
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2A55]/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-3xl bg-white shadow-2xl border border-[#E6F3FA] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E6EDF1] bg-[#F7FAFF] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E6F3FA] text-[#056FEC] border border-[#ACE0FF]">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#1F2A55]">Excel Import Preview</h2>
              <p className="text-xs text-[#597587]">
                File: <span className="font-semibold text-[#1F2A55]">{preview.fileName}</span> — Local dry-run only.
                This preview does not write to Production and does not claim Production duplicate checks.
              </p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="rounded-lg p-1.5 text-[#85A5B9] hover:bg-[#E6F3FA] hover:text-[#1F2A55]"
            aria-label="Close import preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-2 gap-2 border-b border-[#E6EDF1] bg-white px-6 py-3 sm:grid-cols-6">
          <div className="rounded-xl bg-[#F7FAFF] px-3 py-2 border border-[#B1D1E6]/70">
            <div className="text-[11px] text-[#597587]">Tutors</div>
            <div className="text-lg font-bold text-[#1F2A55]">{preview.stats.totalTutors}</div>
          </div>
          <div className="rounded-xl bg-[#F7FAFF] px-3 py-2 border border-[#B1D1E6]/70">
            <div className="text-[11px] text-[#597587]">Numbered schools</div>
            <div className="text-lg font-bold text-[#1F2A55]">{preview.stats.sourceSchoolCount}</div>
          </div>
          <div className="rounded-xl bg-[#E6F3FA] px-3 py-2 border border-[#ACE0FF]">
            <div className="text-[11px] text-[#043FAD]">Continuation rows</div>
            <div className="text-lg font-bold text-[#056FEC]">{preview.stats.continuationRowCount}</div>
          </div>
          <div className="rounded-xl bg-[#BCECCA]/40 px-3 py-2 border border-[#BCECCA]">
            <div className="text-[11px] text-[#0A852D]">Unique Tutor IDs / slots</div>
            <div className="text-lg font-bold text-[#0A852D]">
              {preview.stats.uniqueTutorIds} / {preview.stats.populatedTutorSlots}
            </div>
          </div>
          <div className="rounded-xl bg-[#FCF9E5] px-3 py-2 border border-[#FFBB1C]/60">
            <div className="text-[11px] text-[#B4810B]">Needs Review</div>
            <div className="text-lg font-bold text-[#B4810B]">{reviewCount}</div>
          </div>
          <div className="rounded-xl bg-[#FFF5EB] px-3 py-2 border border-[#FFCE9E]">
            <div className="text-[11px] text-[#C76316]">Support Detected</div>
            <div className="text-lg font-bold text-[#FF7F1C]">{preview.stats.supportAssignments}</div>
          </div>
        </div>

        {/* Merged schools notice */}
        <div className="border-b border-[#E6EDF1] bg-white px-6 py-3 text-xs text-[#1F2A55] space-y-2">
          <div>
            Reconciliation scope: <span className="font-semibold">local board snapshot only</span>. Production reconciled:{' '}
            <span className="font-semibold">{preview.productionReconciled ? 'yes' : 'no'}</span>. Writes:{' '}
            <span className="font-semibold">none</span>. Replace existing:{' '}
            <span className="font-semibold">{String(preview.writePolicy.replaceExisting)}</span>.
          </div>
          <div>
            New schools: {preview.newSchoolCandidates.length}. Existing school matches:{' '}
            {preview.existingSchoolMatches.length}. New tutors: {preview.newTutorCandidates.length}. Existing tutor
            matches: {preview.existingTutorMatches.length}. Assignment candidates: {preview.candidates.length}. Duplicate
            candidates: {preview.duplicateCandidates.length}. Conflicts: {preview.conflicts.length}. Missing required
            fields: {preview.missingRequiredFields.length}. Manual decisions: {preview.manualDecisions.length}.
          </div>
          {preview.unresolvedTutorNames.length > 0 && (
            <div className="text-rose-700">
              Unresolved tutor names:{' '}
              {preview.unresolvedTutorNames.map((u) => `${u.name} (row ${u.excelRow})`).join(', ')}
            </div>
          )}
          {preview.continuations.length > 0 && (
            <div className="space-y-1">
              {preview.continuations.map((c) => (
                <label key={c.excelRow} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={acknowledgedContinuations.includes(c.excelRow)}
                    onChange={(e) =>
                      setAcknowledgedContinuations((prev) =>
                        e.target.checked ? [...prev, c.excelRow] : prev.filter((row) => row !== c.excelRow)
                      )
                    }
                  />
                  <span>
                    Continuation row {c.excelRow} stays attached to {c.parentSchoolName} as a separate{' '}
                    {c.sessionStatus || 'unspecified'} session. Acknowledge before any import.
                  </span>
                </label>
              ))}
            </div>
          )}
          {preview.schoolRecords
            .filter((s) => s.statusMissing)
            .map((s) => (
              <label key={s.excelRow} className="flex items-center gap-2">
                <span>
                  Row {s.excelRow} {s.name}: Status missing
                </span>
                <select
                  value={resolvedStatuses[s.excelRow] ?? ''}
                  onChange={(e) =>
                    setResolvedStatuses((prev) => ({
                      ...prev,
                      [s.excelRow]: e.target.value as 'Covered' | 'Not covered',
                    }))
                  }
                  className="rounded border border-slate-300 px-2 py-1"
                >
                  <option value="">Leave missing</option>
                  <option value="Covered">Covered</option>
                  <option value="Not covered">Not covered</option>
                </select>
              </label>
            ))}
          {preview.tutors
            .filter((t) => t.language !== 'EN' && t.language !== 'AR')
            .map((t) => (
              <label key={t.id} className="flex items-center gap-2">
                <span>
                  {t.id} {t.name}: language missing
                </span>
                <select
                  value={resolvedTutorLanguages[t.id] ?? ''}
                  onChange={(e) =>
                    setResolvedTutorLanguages((prev) => ({
                      ...prev,
                      [t.id]: e.target.value as 'EN' | 'AR',
                    }))
                  }
                  className="rounded border border-slate-300 px-2 py-1"
                >
                  <option value="">Leave missing</option>
                  <option value="EN">EN</option>
                  <option value="AR">AR</option>
                </select>
              </label>
            ))}
          {preview.conflicts.length > 0 && (
            <div className="text-amber-800">
              Conflicts:{' '}
              {preview.conflicts
                .map((c) => `row ${c.excelRow} ${c.recordType} ${c.field}: "${c.existingValue}" vs "${c.incomingValue}"`)
                .join('; ')}
            </div>
          )}
        </div>

        {mergedSchools.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#ACE0FF] bg-[#E6F3FA]/60 px-6 py-2 text-xs text-[#043FAD]">
            <Layers className="h-4 w-4 shrink-0 text-[#056FEC]" />
            <span className="font-bold">Merged multi-row schools:</span>
            {mergedSchools.map((s) => (
              <span
                key={s.id}
                className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-semibold border border-[#ACE0FF]"
              >
                {s.name} ({s.groups?.map((g) => `${g.sessionStatus} ${g.grades}: ${g.neededTutors}`).join(' + ')})
              </span>
            ))}
          </div>
        )}

        {/* Filter bar */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-6 py-2.5">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setFilterMode('review')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === 'review'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              Needs Review ({candidates.filter((c) => c.needsReview).length})
            </button>
            <button
              onClick={() => setFilterMode('all')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              All Assignments ({candidates.length})
            </button>
          </div>
          <span className="text-xs text-slate-500">
            Exact Tutor ID matching only. Unresolved names stay unresolved until selected manually.
          </span>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto px-6 py-3">
          {visibleCandidates.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-500 mb-2" />
              <p className="text-sm font-semibold text-slate-700">No items need review!</p>
              <button
                onClick={() => setFilterMode('all')}
                className="mt-2 text-xs font-medium text-indigo-600 hover:underline"
              >
                Show all {candidates.length} parsed assignments
              </button>
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-white border-b border-slate-200 text-slate-500 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-2 pr-3">School / Group</th>
                  <th className="py-2 pr-3">Raw Excel Cell</th>
                  <th className="py-2 pr-3">Matched Tutor</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Days / Dates & Note</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleCandidates.map((c) => (
                  <tr
                    key={c.id}
                    className={`${c.skip ? 'opacity-45 bg-slate-50' : c.needsReview ? 'bg-amber-50/40' : ''}`}
                  >
                    <td className="py-2.5 pr-3 align-top">
                      <div className="font-semibold text-slate-800 bidi-text">{c.schoolName}</div>
                      {c.excelRow && <div className="text-[11px] text-slate-500">Excel row {c.excelRow}</div>}
                      {c.groupLabel && <div className="text-[11px] text-slate-500">{c.groupLabel}</div>}
                    </td>

                    <td className="py-2.5 pr-3 align-top max-w-[200px]">
                      <div className="rounded bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-700 whitespace-pre-wrap break-words bidi-text">
                        {c.rawText}
                      </div>
                      <div className="mt-1 text-[10px] text-slate-500">
                        {c.matchConfidence === 'exact_id' && (
                          <span className="text-emerald-700 font-medium">Exact ID match</span>
                        )}
                        {c.matchConfidence === 'new_from_school' && (
                          <span className="text-sky-700 font-medium">New tutor added from ID</span>
                        )}
                        {c.matchConfidence === 'unmatched' && (
                          <span className="text-rose-700 font-medium">Unmatched — please select</span>
                        )}
                      </div>
                    </td>

                    <td className="py-2.5 pr-3 align-top min-w-[220px]">
                      <select
                        value={c.matchedTutorId ?? ''}
                        disabled={Boolean(c.skip)}
                        onChange={(e) =>
                          updateCandidate(c.id, {
                            matchedTutorId: e.target.value || null,
                            needsReview: !e.target.value || (c.role === 'Support' && c.dateUncertain),
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none bidi-text"
                      >
                        <option value="">-- Select tutor --</option>
                        {preview.tutors.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.id} — {t.name} ({t.language})
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-2.5 pr-3 align-top">
                      <select
                        value={c.role}
                        disabled={Boolean(c.skip)}
                        onChange={(e) =>
                          updateCandidate(c.id, {
                            role: e.target.value as 'Main' | 'Support',
                          })
                        }
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-800"
                      >
                        <option value="Main">Main</option>
                        <option value="Support">Support</option>
                      </select>
                    </td>

                    <td className="py-2.5 pr-3 align-top min-w-[240px]">
                      <div className="space-y-1.5">
                        {c.role === 'Main' && c.dates.length === 0 && (
                          <div className="text-[10px] font-semibold text-blue-700">
                            All week (or pick specific days/dates below)
                          </div>
                        )}
                        <div className="flex flex-wrap gap-1">
                          {WEEKDAYS.map((wd) => {
                            const active = c.dates.includes(wd);
                            return (
                              <button
                                key={wd}
                                type="button"
                                onClick={() => toggleWeekday(c, wd)}
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold border ${
                                  active
                                    ? 'bg-violet-600 text-white border-violet-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {wd}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {c.dates
                            .filter((d) => !WEEKDAYS.includes(d as (typeof WEEKDAYS)[number]))
                            .map((d) => (
                              <span
                                key={d}
                                className="inline-flex items-center gap-1 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-medium text-violet-800"
                              >
                                {d}
                                <button
                                  type="button"
                                  onClick={() => removeDateToken(c, d)}
                                  className="text-violet-600 hover:text-violet-900"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          <input
                            type="date"
                            value={dateInputs[c.id] ?? ''}
                            onChange={(e) => setDateInputs((p) => ({ ...p, [c.id]: e.target.value }))}
                            className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px]"
                          />
                          <button
                            type="button"
                            onClick={() => addSpecificDate(c)}
                            className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium hover:bg-slate-300"
                          >
                            +Date
                          </button>
                        </div>
                        <input
                          type="text"
                          value={c.note}
                          onChange={(e) => updateCandidate(c.id, { note: e.target.value })}
                          placeholder={c.role === 'Main' ? 'Optional note (All week if no dates)...' : 'Support note...'}
                          className="w-full rounded border border-slate-200 px-2 py-1 text-[11px]"
                        />
                      </div>
                    </td>

                    <td className="py-2.5 text-right align-top whitespace-nowrap">
                      <div className="flex flex-col items-end gap-1">
                        {c.needsReview && !c.skip ? (
                          <button
                            type="button"
                            onClick={() => updateCandidate(c.id, { needsReview: false, dateUncertain: false })}
                            className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-200"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            Mark OK
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Ready
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => updateCandidate(c.id, { skip: !c.skip })}
                          className="text-[10px] text-slate-500 hover:text-rose-600 underline"
                        >
                          {c.skip ? 'Include' : 'Skip row'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#E6EDF1] bg-[#F7FAFF] px-6 py-4">
          <div className="text-xs text-[#597587]">
            Will import <span className="font-bold text-[#1F2A55]">{preview.tutors.length}</span> tutors,{' '}
            <span className="font-bold text-[#1F2A55]">{preview.schools.length}</span> schools, and{' '}
            <span className="font-bold text-[#1F2A55]">
              {candidates.filter((c) => !c.skip && c.matchedTutorId).length}
            </span>{' '}
            assignments.
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-[#B1D1E6] bg-white px-4 py-2 text-xs font-semibold text-[#597587] hover:bg-[#E6F3FA] hover:text-[#1F2A55]"
            >
              Cancel
            </button>
            <label className="flex items-center gap-2 text-xs text-[#1F2A55]">
              <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
              I reviewed this preview
            </label>
            <button
              type="button"
              disabled={!confirmEnabled}
              onClick={() => onConfirm(candidates, decisions)}
              className="rounded-xl bg-[#056FEC] px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#043FAD] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              Confirm non-destructive import
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
