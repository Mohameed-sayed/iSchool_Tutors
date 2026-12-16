import React, { useState } from 'react';
import { Calendar, Check, Trash2, X } from 'lucide-react';
import type { Assignment, AssignmentRole, School, Tutor } from '../types';
import { WEEKDAYS } from '../types';
import { LanguageBadge } from './Badges';

interface OtherAssignmentSummary {
  schoolName: string;
  role: AssignmentRole;
  datesLabel: string;
}

interface AssignmentModalProps {
  title: string;
  tutor: Tutor;
  school: School;
  initialRole: AssignmentRole;
  initialDates: string[];
  initialNote: string;
  initialGroupId?: string;
  initialNeedsReview?: boolean;
  isNew?: boolean;
  otherAssignments?: OtherAssignmentSummary[];
  onSave: (data: {
    role: AssignmentRole;
    dates: string[];
    note: string;
    groupId?: string;
    needsReview?: boolean;
  }) => void;
  onDelete?: () => void;
  onCancel: () => void;
}

export const AssignmentModal: React.FC<AssignmentModalProps> = ({
  title,
  tutor,
  school,
  initialRole,
  initialDates,
  initialNote,
  initialGroupId,
  initialNeedsReview,
  isNew = false,
  otherAssignments = [],
  onSave,
  onDelete,
  onCancel,
}) => {
  const [role, setRole] = useState<AssignmentRole>(initialRole);
  const [scheduleMode, setScheduleMode] = useState<'all_week' | 'specific'>(
    initialRole === 'Support' || initialDates.length > 0 ? 'specific' : 'all_week'
  );
  const [dates, setDates] = useState<string[]>(initialDates);
  const [note, setNote] = useState(initialNote);
  const [groupId, setGroupId] = useState<string>(initialGroupId ?? school.groups?.[0]?.id ?? '');
  const [needsReview] = useState(Boolean(initialNeedsReview));
  const [dateInput, setDateInput] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleRoleChange = (nextRole: AssignmentRole) => {
    setRole(nextRole);
    setValidationError(null);
    if (nextRole === 'Support') {
      setScheduleMode('specific');
    } else if (dates.length === 0 && !dateInput) {
      setScheduleMode('all_week');
    }
  };

  const toggleWeekday = (wd: string) => {
    setValidationError(null);
    setDates((prev) => (prev.includes(wd) ? prev.filter((d) => d !== wd) : [...prev, wd]));
  };

  const addSpecificDate = (value = dateInput) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setValidationError(null);
    if (!dates.includes(trimmed)) {
      setDates((prev) => [...prev, trimmed]);
    }
    if (value === dateInput) {
      setDateInput('');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isSpecific = role === 'Support' || scheduleMode === 'specific';
    const finalDates = isSpecific
      ? dateInput && !dates.includes(dateInput)
        ? [...dates, dateInput]
        : dates
      : [];

    if (role === 'Main' && scheduleMode === 'specific' && finalDates.length === 0) {
      setValidationError('Select at least one weekday or specific date, or switch to All week.');
      return;
    }

    onSave({
      role,
      dates: finalDates,
      note: note.trim(),
      groupId: groupId || undefined,
      needsReview: false,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-3.5">
          <h3 className="text-sm font-bold text-[#1F2A55]">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-[#1F2A55]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          {/* Tutor + School summary */}
          <div className="rounded-xl bg-slate-50 p-3 border border-slate-200 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#1F2A55] bidi-text">{tutor.name}</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] text-slate-500">{tutor.id}</span>
                <LanguageBadge language={tutor.language} compact />
              </div>
            </div>
            <div className="text-slate-500 flex items-center justify-between gap-2">
              <span className="truncate bidi-text">School: {school.name}</span>
              <LanguageBadge language={school.language} compact />
            </div>
          </div>

          {otherAssignments.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 space-y-1">
              <div className="text-[11px] font-bold text-slate-600">Other school assignments for this tutor:</div>
              <div className="flex flex-wrap gap-1">
                {otherAssignments.map((o, idx) => (
                  <span
                    key={`${o.schoolName}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1F2A55]"
                  >
                    <span className="truncate max-w-[140px] bidi-text">{o.schoolName}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-[#043FAD]">
                      {o.role} ({o.datesLabel})
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {needsReview && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-amber-800 font-medium">
              Flagged during Excel import. Saving will mark this assignment as reviewed.
            </div>
          )}

          {/* Role toggle */}
          <div>
            <label className="block font-bold text-[#1F2A55] mb-1.5">Assignment Role</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleRoleChange('Main')}
                className={`rounded-xl border px-3 py-2 font-bold transition ${
                  role === 'Main'
                    ? 'border-[#056FEC] bg-blue-50 text-[#043FAD] ring-1 ring-[#056FEC]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Main Tutor
              </button>
              <button
                type="button"
                onClick={() => handleRoleChange('Support')}
                className={`rounded-xl border border-dashed px-3 py-2 font-bold transition ${
                  role === 'Support'
                    ? 'border-[#056FEC] bg-slate-100 text-[#1F2A55] ring-1 ring-[#056FEC]'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Support Tutor
              </button>
            </div>
          </div>

          {/* Schedule mode for Main tutor */}
          {role === 'Main' && (
            <div>
              <label className="block font-bold text-[#1F2A55] mb-1.5">Main Schedule</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setScheduleMode('all_week');
                    setValidationError(null);
                  }}
                  className={`rounded-xl border px-3 py-2 font-semibold transition ${
                    scheduleMode === 'all_week'
                      ? 'border-[#056FEC] bg-blue-50 text-[#043FAD] ring-1 ring-[#056FEC]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  All week
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleMode('specific');
                    setValidationError(null);
                  }}
                  className={`rounded-xl border px-3 py-2 font-semibold transition ${
                    scheduleMode === 'specific'
                      ? 'border-[#056FEC] bg-blue-50 text-[#043FAD] ring-1 ring-[#056FEC]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Specific days / dates
                </button>
              </div>
            </div>
          )}

          {/* Sub-group selector if school has multiple groups */}
          {school.groups && school.groups.length > 1 && (
            <div>
              <label className="block font-bold text-[#1F2A55] mb-1">School Section / Group</label>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:outline-none"
              >
                {school.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.sessionStatus} — {g.grades} (needed: {g.neededTutors})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Days/Dates Picker (for Support or Specific-date Main) */}
          {(role === 'Support' || scheduleMode === 'specific') && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-[#1F2A55]">
                  <Calendar className="h-3.5 w-3.5 text-[#056FEC]" />
                  Select Weekdays or Specific Dates
                </div>
                {school.startDate && !dates.includes(school.startDate) && (
                  <button
                    type="button"
                    onClick={() => addSpecificDate(school.startDate)}
                    className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-[#043FAD] hover:bg-blue-100"
                  >
                    + Start date ({school.startDate})
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((wd) => {
                  const selected = dates.includes(wd);
                  return (
                    <button
                      key={wd}
                      type="button"
                      onClick={() => toggleWeekday(wd)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border transition ${
                        selected
                          ? 'bg-[#056FEC] text-white border-[#056FEC] shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {wd}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="date"
                  value={dateInput}
                  onChange={(e) => {
                    setDateInput(e.target.value);
                    setValidationError(null);
                  }}
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#1F2A55]"
                />
                <button
                  type="button"
                  onClick={() => addSpecificDate()}
                  className="rounded-xl bg-[#056FEC] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#043FAD]"
                >
                  Add Date
                </button>
              </div>

              {dates.filter((d) => !WEEKDAYS.includes(d as (typeof WEEKDAYS)[number])).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {dates
                    .filter((d) => !WEEKDAYS.includes(d as (typeof WEEKDAYS)[number]))
                    .map((d) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1F2A55] border border-slate-200"
                      >
                        {d}
                        <button
                          type="button"
                          onClick={() => setDates((prev) => prev.filter((x) => x !== d))}
                          className="text-slate-400 hover:text-rose-600 font-bold"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                </div>
              )}

              {validationError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700">
                  {validationError}
                </div>
              )}
            </div>
          )}

          {/* Note */}
          <div>
            <label className="block font-bold text-[#1F2A55] mb-1">Note</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                role === 'Support' || scheduleMode === 'specific'
                  ? 'e.g. One-day school or Wed, Thurs (23,24)'
                  : 'Optional note...'
              }
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:outline-none bidi-text"
            />
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-5 py-3">
          {!isNew && onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Unassign
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-[#1F2A55]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#056FEC] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#043FAD]"
            >
              <Check className="h-3.5 w-3.5" />
              {isNew ? 'Assign Tutor' : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

export function assignmentModalInitialProps(a: Assignment) {
  return {
    initialRole: a.role,
    initialDates: a.dates,
    initialNote: a.note,
    initialGroupId: a.groupId,
    initialNeedsReview: a.needsReview,
  };
}
