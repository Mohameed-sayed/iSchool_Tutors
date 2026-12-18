import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  BoardState,
  EmploymentKind,
  ScheduleException,
  Tutor,
  TutorSchedule,
  VacationPeriod,
  Weekday,
} from '../types';
import { WEEKDAYS } from '../types';
import {
  applyInitialRestDays,
  buildScheduleAuditEntries,
  draftFromSchedule,
  initialRestDaysFromWorkbook,
  previewTutorCapacity,
  scheduleFromDraft,
  setDayKind,
  vacationSessionConflicts,
  validateException,
  validateScheduleDraft,
  validateVacation,
  type InitialRestDayMapping,
  type ScheduleDraft,
} from '../utils/tutorScheduleConfig';
import { formatCapacityValue, formatPercentValue } from '../utils/workforceView';
import { interpretWorkforceSaveUiOutcome, normalizeOptionalReason } from '../utils/workforceSaveUi';

/** Save acknowledgement from the board store (RPC or session-only). */
export type TutorWorkforceSaveResult = {
  ok: boolean;
  confirmed: boolean;
  code?: string;
  errors: string[];
  warnings?: string[];
  value?: {
    schedule: TutorSchedule;
    vacations: VacationPeriod[];
    exceptions: ScheduleException[];
  };
};

const WEEKDAY_LABEL: Record<Weekday, string> = {
  Sat: 'Saturday',
  Sun: 'Sunday',
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
};

interface TutorScheduleEditorProps {
  board: BoardState;
  tutor: Tutor;
  schedule: TutorSchedule | null;
  weekStart: string;
  today: string;
  adminIdentity: string;
  onDirtyChange?: (tutorId: string, dirty: boolean) => void;
  onReloadLatest?: (tutorId: string) => void | Promise<void>;
  onSave: (next: {
    schedule: TutorSchedule;
    vacations: VacationPeriod[];
    exceptions: ScheduleException[];
    audit: ReturnType<typeof buildScheduleAuditEntries>;
  }) => void | Promise<TutorWorkforceSaveResult | void>;
}

export const TutorScheduleEditor: React.FC<TutorScheduleEditorProps> = ({
  board,
  tutor,
  schedule,
  weekStart,
  today,
  adminIdentity,
  onDirtyChange,
  onReloadLatest,
  onSave,
}) => {
  const [draft, setDraft] = useState<ScheduleDraft>(() => draftFromSchedule(schedule, tutor, today));
  const [vacations, setVacations] = useState<VacationPeriod[]>(() => (board.vacations ?? []).filter((item) => item.tutorId === tutor.id));
  const [exceptions, setExceptions] = useState<ScheduleException[]>(() => (board.scheduleExceptions ?? []).filter((item) => item.tutorId === tutor.id));
  const [message, setMessage] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [mapping, setMapping] = useState<InitialRestDayMapping | null>(null);
  const tutorIdRef = useRef(tutor.id);
  const dirtyRef = useRef(false);

  const markDirty = () => {
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      setDirty(true);
      onDirtyChange?.(tutor.id, true);
    }
  };

  const resetFromBoard = () => {
    setDraft(draftFromSchedule(schedule, tutor, today));
    setVacations((board.vacations ?? []).filter((item) => item.tutorId === tutor.id));
    setExceptions((board.scheduleExceptions ?? []).filter((item) => item.tutorId === tutor.id));
    dirtyRef.current = false;
    setDirty(false);
    onDirtyChange?.(tutor.id, false);
    setConflict(false);
    setError(null);
    setWarning(null);
  };

  useEffect(() => {
    if (tutorIdRef.current !== tutor.id) {
      setMessage(null);
      setWarning(null);
      setError(null);
      setMapping(null);
      setConflict(false);
      setSaving(false);
      tutorIdRef.current = tutor.id;
      dirtyRef.current = false;
      setDirty(false);
      setDraft(draftFromSchedule(schedule, tutor, today));
      setVacations((board.vacations ?? []).filter((item) => item.tutorId === tutor.id));
      setExceptions((board.scheduleExceptions ?? []).filter((item) => item.tutorId === tutor.id));
      return;
    }
    // Do not clobber unsaved edits when board refresh arrives.
    if (dirtyRef.current) return;
    setDraft(draftFromSchedule(schedule, tutor, today));
    setVacations((board.vacations ?? []).filter((item) => item.tutorId === tutor.id));
    setExceptions((board.scheduleExceptions ?? []).filter((item) => item.tutorId === tutor.id));
  }, [board.scheduleExceptions, board.vacations, schedule, today, tutor]);

  const previewSchedule = useMemo(() => scheduleFromDraft(tutor.id, draft, schedule), [draft, schedule, tutor.id]);
  const preview = useMemo(
    () =>
      previewTutorCapacity({
        tutor: { ...tutor, employmentType: draft.employmentType },
        schedule: previewSchedule,
        weekStart,
        asOfDate: today,
        assignments: board.assignments,
        vacations: [...(board.vacations ?? []).filter((item) => item.tutorId !== tutor.id), ...vacations],
        exceptions: [...(board.scheduleExceptions ?? []).filter((item) => item.tutorId !== tutor.id), ...exceptions],
      }),
    [board.assignments, board.scheduleExceptions, board.vacations, draft.employmentType, exceptions, previewSchedule, today, tutor, vacations, weekStart],
  );
  const conflicts = vacationSessionConflicts(tutor.id, vacations, board.assignments);
  const complete = preview.week.status !== 'unknown';

  const updateWorkingDay = (weekday: Weekday, patch: Partial<ScheduleDraft['workingDays'][number]>) => {
    markDirty();
    setDraft((current) => ({
      ...current,
      workingDays: current.workingDays.map((day) => (day.weekday === weekday ? { ...day, ...patch } : day)),
    }));
  };

  const save = async () => {
    if (saving) return;
    const scheduleCheck = validateScheduleDraft(draft);
    const vacationErrors = vacations.flatMap((item) => validateVacation(item).errors);
    const exceptionErrors = exceptions.flatMap((item) => validateException(item).errors);
    const errors = [...scheduleCheck.errors, ...vacationErrors, ...exceptionErrors];
    if (errors.length > 0) {
      setError(errors[0]);
      setMessage(null);
      setWarning(null);
      setConflict(false);
      return;
    }
    const nextSchedule = scheduleFromDraft(tutor.id, draft, schedule);
    setSaving(true);
    setError(null);
    setMessage(null);
    setWarning(null);
    setConflict(false);
    try {
      const result = await onSave({
        schedule: nextSchedule,
        vacations,
        exceptions,
        audit: buildScheduleAuditEntries({
          tutorId: tutor.id,
          previous: schedule,
          next: nextSchedule,
          adminIdentity,
          changedAt: new Date().toISOString(),
        }),
      });
      const outcome = interpretWorkforceSaveUiOutcome(result);
      if (outcome.kind === 'conflict') setConflict(true);
      setError(outcome.error);
      setMessage(outcome.message);
      setWarning(outcome.warning);
      if (outcome.clearDirty) {
        dirtyRef.current = false;
        setDirty(false);
        onDirtyChange?.(tutor.id, false);
      }
    } catch (err) {
      // Unexpected throw from the save path — do not treat as a cue to resubmit.
      // If the RPC already committed, the next reload/hydration remains the source of truth.
      setConflict(false);
      setMessage(null);
      setWarning(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Workforce save failed unexpectedly. Your edits were kept locally; reload if the board already shows the saved configuration.',
      );
    } finally {
      setSaving(false);
    }
  };

  const reloadLatest = async () => {
    // Clear dirty first so the post-refresh effect can accept server props.
    dirtyRef.current = false;
    setDirty(false);
    onDirtyChange?.(tutor.id, false);
    setConflict(false);
    setError(null);
    await onReloadLatest?.(tutor.id);
    setMessage('Loaded the latest saved configuration. Previous unsaved edits for this tutor were replaced.');
  };

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-[#F7FAFF] p-3 text-[11px]">
      <div>
        <div className="font-bold text-[#1F2A55]">Admin schedule configuration</div>
        <p className="mt-1 text-slate-600">
          Working days, weekly rest days, dated vacations, date-specific exceptions, and breaks are separate settings.
          Rest days do not create vacation records. Incomplete hours stay UNKNOWN.
        </p>
        <p className="mt-1 font-semibold text-slate-700">
          Saves use the secured Production workforce RPCs. Success appears only after the server confirms the write.
        </p>
        {dirty && (
          <p className="mt-1 font-semibold text-amber-800">You have unsaved schedule edits for this tutor.</p>
        )}
        {schedule && schedule.restDays === undefined && (
          <p className="mt-1 font-semibold text-amber-800">
            This schedule has no stored rest-day list. Omitted weekdays stay Not configured and UNKNOWN until weekly rest days are confirmed. They are not treated as confirmed weekly rest days.
          </p>
        )}
        <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-white p-2">
          {error && <p className="font-semibold text-rose-700">{error}</p>}
          {message && <p className="font-semibold text-emerald-800">{message}</p>}
          {warning && <p className="font-semibold text-amber-800">{warning}</p>}
          {conflict && (
            <div className="space-y-1 rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">
              <p className="font-semibold">Concurrency conflict</p>
              <p>Reloading replaces your current unsaved edits with the latest saved configuration.</p>
              <button
                type="button"
                onClick={() => void reloadLatest()}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900"
              >
                Reload latest saved configuration
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="rounded-lg bg-[#056FEC] px-3 py-1.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save schedule configuration'}
            </button>
            {dirty && (
              <button
                type="button"
                onClick={resetFromBoard}
                disabled={saving}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-60"
              >
                Discard unsaved edits
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2">
          <span className="font-semibold text-slate-600">Employment</span>
          <select
            value={draft.employmentType}
            onChange={(event) => {
              markDirty();
              setDraft((current) => ({ ...current, employmentType: event.target.value as EmploymentKind }));
            }}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1"
          >
            <option value="Full Time">Full Time</option>
            <option value="Part Time">Part Time</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-semibold text-slate-600">Schedule effective from</span>
          <input
            type="date"
            value={draft.effectiveFrom}
            onChange={(event) => {
              markDirty();
              setDraft((current) => ({ ...current, effectiveFrom: event.target.value }));
            }}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1"
            aria-describedby="schedule-effective-from-help"
          />
          <span id="schedule-effective-from-help" className="text-[10px] text-slate-500">
            Calendar start date for this schedule record. New schedules default to today; existing dates are kept until you change them.
          </span>
        </label>
      </div>

      <div className="max-w-full overflow-x-auto">
        <p className="mb-1 text-[10px] text-slate-500 sm:hidden">Scroll sideways to edit hours, breaks, and capacity.</p>
        <table className="w-full min-w-[720px] border-collapse text-left">
          <thead className="text-[10px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="py-1">Day</th>
              <th className="py-1">Kind</th>
              <th className="py-1">Start</th>
              <th className="py-1">End</th>
              <th className="py-1">Breaks</th>
              {draft.employmentType === 'Part Time' && <th className="py-1">Capacity min</th>}
            </tr>
          </thead>
          <tbody>
            {WEEKDAYS.map((weekday) => {
              const working = draft.workingDays.find((day) => day.weekday === weekday);
              const kind = draft.restDays.includes(weekday) ? 'rest' : working ? 'working' : 'unset';
              return (
                <tr key={weekday} className="border-t border-slate-200">
                  <td className="whitespace-nowrap py-1 pr-2 font-semibold text-[#1F2A55]">{WEEKDAY_LABEL[weekday]}</td>
                  <td className="py-1">
                    <select
                      value={kind}
                      onChange={(event) => {
                        markDirty();
                        setDraft((current) => setDayKind(current, weekday, event.target.value as 'working' | 'rest' | 'unset'));
                      }}
                      className="rounded border border-slate-200 bg-white px-1 py-0.5"
                    >
                      <option value="unset">Not configured</option>
                      <option value="working">Working day</option>
                      <option value="rest">Weekly rest day</option>
                    </select>
                  </td>
                  <td className="py-1">
                    <input
                      type="time"
                      disabled={kind !== 'working'}
                      value={working?.startTime ?? ''}
                      onChange={(event) => updateWorkingDay(weekday, { startTime: event.target.value })}
                      className="rounded border border-slate-200 bg-white px-1 py-0.5"
                    />
                  </td>
                  <td className="py-1">
                    <input
                      type="time"
                      disabled={kind !== 'working'}
                      value={working?.endTime ?? ''}
                      onChange={(event) => updateWorkingDay(weekday, { endTime: event.target.value })}
                      className="rounded border border-slate-200 bg-white px-1 py-0.5"
                    />
                  </td>
                  <td className="py-1">
                    {kind === 'working' ? (
                      <div className="space-y-1">
                        {(working?.breaks ?? []).map((brk, index) => (
                          <div key={`${weekday}-break-${index}`} className="flex flex-wrap gap-1">
                            <input
                              type="time"
                              value={brk.startTime}
                              onChange={(event) => {
                                const breaks = [...(working?.breaks ?? [])];
                                breaks[index] = { ...breaks[index], startTime: event.target.value };
                                updateWorkingDay(weekday, { breaks });
                              }}
                              className="rounded border border-slate-200 bg-white px-1 py-0.5"
                            />
                            <input
                              type="time"
                              value={brk.endTime}
                              onChange={(event) => {
                                const breaks = [...(working?.breaks ?? [])];
                                breaks[index] = { ...breaks[index], endTime: event.target.value };
                                updateWorkingDay(weekday, { breaks });
                              }}
                              className="rounded border border-slate-200 bg-white px-1 py-0.5"
                            />
                            <button
                              type="button"
                              onClick={() => updateWorkingDay(weekday, { breaks: (working?.breaks ?? []).filter((_, itemIndex) => itemIndex !== index) })}
                              className="font-semibold text-rose-700"
                            >
                              Remove break
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => updateWorkingDay(weekday, { breaks: [...(working?.breaks ?? []), { startTime: '', endTime: '' }] })}
                          className="font-semibold text-[#043FAD]"
                        >
                          Add break
                        </button>
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  {draft.employmentType === 'Part Time' && (
                    <td className="py-1">
                      <input
                        type="number"
                        disabled={kind !== 'working'}
                        value={working?.capacityMinutes ?? ''}
                        onChange={(event) =>
                          updateWorkingDay(weekday, {
                            capacityMinutes: event.target.value === '' ? undefined : Number(event.target.value),
                          })
                        }
                        className="w-20 rounded border border-slate-200 bg-white px-1 py-0.5"
                      />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-2">
        <div className="font-bold text-[#1F2A55]">Capacity preview</div>
        <p>Schedule completeness: {complete ? 'Complete for calculated days' : 'UNKNOWN'}</p>
        <p>
          Weekly capacity {formatCapacityValue(preview.week.totalWorkingMinutes, preview.week.status)} · occupied{' '}
          {formatCapacityValue(preview.week.occupiedWorkingMinutes, preview.week.status)} · available{' '}
          {formatCapacityValue(preview.week.availableWorkingMinutes, preview.week.status)} · occupancy{' '}
          {formatPercentValue(preview.week.occupancyPercent, preview.week.status)} · availability{' '}
          {formatPercentValue(preview.week.availabilityPercent, preview.week.status)}
        </p>
        <ul className="mt-1 grid gap-1 sm:grid-cols-2">
          {preview.daily.map((day) => (
            <li key={day.date}>
              {day.date}: {formatCapacityValue(day.totalWorkingMinutes, day.status)} working · {formatCapacityValue(day.availableWorkingMinutes, day.status)} available
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-2">
        <div className="font-bold text-[#1F2A55]">Initial Full-Time rest days from workbook review</div>
        <p className="mt-1 text-slate-600">
          Full-Timers Info `Vacation Days` is the initial default only. Availability Vacation flags are review data and never overwrite the Admin rest-day configuration.
        </p>
        <input
          type="file"
          accept=".xlsx"
          className="mt-2"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const buffer = await file.arrayBuffer();
            const rows = initialRestDaysFromWorkbook(buffer);
            setMapping(rows.find((row) => row.tutorId === tutor.id) ?? null);
          }}
        />
        {mapping ? (
          <div className="mt-2 space-y-1">
            <p>
              Source {mapping.sourceSheet} row {mapping.sourceRow}: {mapping.restDayPatternRaw || 'No rest-day pattern'}
            </p>
            <p>Initial rest days: {mapping.restDays.join(', ') || 'None'}</p>
            {mapping.discrepancies.length > 0 ? (
              <ul>
                {mapping.discrepancies.map((item) => (
                  <li key={`${item.weekday}-${item.sourceRow}`}>
                    {item.weekday}: Info rest={item.infoRestDay ? 'yes' : 'no'}; Availability flag={item.availabilityFlag} ({item.sourceSheet} row {item.sourceRow})
                  </li>
                ))}
              </ul>
            ) : (
              <p>No Availability flag discrepancies for this tutor.</p>
            )}
            <button
              type="button"
              onClick={() => {
                markDirty();
                setDraft((current) => applyInitialRestDays(current, mapping.restDays));
              }}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-[#043FAD]"
            >
              Apply initial rest days to this draft
            </button>
          </div>
        ) : (
          <p className="mt-1 text-slate-500">No workbook review loaded for this tutor. Part-Time tutors receive no invented rest days or hours.</p>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-2">
        <div className="flex items-center justify-between">
          <div className="font-bold text-[#1F2A55]">Dated vacations</div>
          <button
            type="button"
            onClick={() => {
              markDirty();
              setVacations((current) => [
                ...current,
                {
                  id: `VAC-${tutor.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  tutorId: tutor.id,
                  startsOn: today,
                  endsOn: today,
                  kind: 'full_day',
                },
              ]);
            }}
            className="font-semibold text-[#043FAD]"
          >
            Add vacation
          </button>
        </div>
        {vacations.map((vacation, index) => (
          <div key={vacation.id} className="mt-2 space-y-1 rounded border border-slate-100 bg-[#F7FAFF] p-2">
            <div className="flex flex-wrap gap-1">
              <input type="date" value={vacation.startsOn} onChange={(event) => { markDirty(); setVacations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, startsOn: event.target.value } : item)); }} className="rounded border border-slate-200 px-1 py-0.5" aria-label="Vacation start date" />
              <input type="date" value={vacation.endsOn} onChange={(event) => { markDirty(); setVacations((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, endsOn: event.target.value } : item)); }} className="rounded border border-slate-200 px-1 py-0.5" aria-label="Vacation end date" />
              <button type="button" onClick={() => { markDirty(); setVacations((current) => current.filter((_, itemIndex) => itemIndex !== index)); }} className="font-semibold text-rose-700">Remove</button>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-600">Reason (optional)</span>
              <textarea
                value={vacation.reason ?? ''}
                onChange={(event) => {
                  markDirty();
                  const reason = normalizeOptionalReason(event.target.value);
                  setVacations((current) =>
                    current.map((item, itemIndex) => (itemIndex === index ? { ...item, reason } : item)),
                  );
                }}
                rows={2}
                className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1"
                placeholder="Why this vacation applies"
                aria-label="Vacation reason"
              />
            </label>
          </div>
        ))}
        {conflicts.length > 0 && (
          <p className="mt-2 font-semibold text-rose-700">{conflicts.length} scheduled session(s) overlap a dated vacation.</p>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-2">
        <div className="flex items-center justify-between">
          <div className="font-bold text-[#1F2A55]">Date-specific unavailable exceptions</div>
          <button
            type="button"
            onClick={() => {
              markDirty();
              setExceptions((current) => [
                ...current,
                {
                  id: `EX-${tutor.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  tutorId: tutor.id,
                  onDate: today,
                  kind: 'unavailable',
                },
              ]);
            }}
            className="font-semibold text-[#043FAD]"
          >
            Add exception
          </button>
        </div>
        {exceptions.map((exception, index) => (
          <div key={exception.id} className="mt-2 space-y-1 rounded border border-slate-100 bg-[#F7FAFF] p-2">
            <div className="flex flex-wrap gap-1">
              <input type="date" value={exception.onDate} onChange={(event) => { markDirty(); setExceptions((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, onDate: event.target.value } : item)); }} className="rounded border border-slate-200 px-1 py-0.5" aria-label="Exception date" />
              <input type="time" value={exception.startTime ?? ''} onChange={(event) => { markDirty(); setExceptions((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, startTime: event.target.value || undefined } : item)); }} className="rounded border border-slate-200 px-1 py-0.5" aria-label="Exception start time" />
              <input type="time" value={exception.endTime ?? ''} onChange={(event) => { markDirty(); setExceptions((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, endTime: event.target.value || undefined } : item)); }} className="rounded border border-slate-200 px-1 py-0.5" aria-label="Exception end time" />
              <button type="button" onClick={() => { markDirty(); setExceptions((current) => current.filter((_, itemIndex) => itemIndex !== index)); }} className="font-semibold text-rose-700">Remove</button>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-600">Reason (optional)</span>
              <textarea
                value={exception.reason ?? ''}
                onChange={(event) => {
                  markDirty();
                  const reason = normalizeOptionalReason(event.target.value);
                  setExceptions((current) =>
                    current.map((item, itemIndex) => (itemIndex === index ? { ...item, reason } : item)),
                  );
                }}
                rows={2}
                className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1"
                placeholder="Why this date exception applies"
                aria-label="Exception reason"
              />
            </label>
          </div>
        ))}
      </div>

      {(board.scheduleAudit ?? []).filter((item) => item.tutorId === tutor.id).length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-2">
          <div className="font-bold text-[#1F2A55]">Session audit history</div>
          <ul className="mt-1 space-y-1">
            {(board.scheduleAudit ?? []).filter((item) => item.tutorId === tutor.id).map((item) => (
              <li key={item.id}>{item.changedAt} · {item.adminIdentity} · {item.setting}: {item.previousValue || '—'} → {item.newValue || '—'}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2">
        {error && <p className="font-semibold text-rose-700">{error}</p>}
        {message && <p className="font-semibold text-emerald-800">{message}</p>}
        {warning && <p className="font-semibold text-amber-800">{warning}</p>}
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-lg bg-[#056FEC] px-3 py-1.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save schedule configuration'}
        </button>
      </div>
    </div>
  );
};
