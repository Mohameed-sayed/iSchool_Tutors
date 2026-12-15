import React, { useState } from 'react';
import { Calendar, Check, Trash2, X } from 'lucide-react';
import type { Assignment, AssignmentRole, School, Tutor } from '../types';
import { WEEKDAYS } from '../types';
import { LanguageBadge } from './Badges';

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
  onSave,
  onDelete,
  onCancel,
}) => {
  const [role, setRole] = useState<AssignmentRole>(initialRole);
  const [dates, setDates] = useState<string[]>(initialDates);
  const [note, setNote] = useState(initialNote);
  const [groupId, setGroupId] = useState<string>(initialGroupId ?? school.groups?.[0]?.id ?? '');
  const [needsReview] = useState(Boolean(initialNeedsReview));
  const [dateInput, setDateInput] = useState('');

  const toggleWeekday = (wd: string) => {
    setDates((prev) => (prev.includes(wd) ? prev.filter((d) => d !== wd) : [...prev, wd]));
  };

  const addSpecificDate = () => {
    if (!dateInput) return;
    if (!dates.includes(dateInput)) {
      setDates((prev) => [...prev, dateInput]);
    }
    setDateInput('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      role,
      dates: role === 'Main' ? [] : dates,
      note: note.trim(),
      groupId: groupId || undefined,
      needsReview: false,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2A55]/45 p-4 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-3xl bg-white shadow-2xl border border-[#E6F3FA] overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-[#E6EDF1] bg-[#F7FAFF] px-5 py-3.5">
          <h3 className="text-sm font-bold text-[#1F2A55]">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-[#85A5B9] hover:bg-[#E6F3FA] hover:text-[#1F2A55]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          {/* Tutor + School summary */}
          <div className="rounded-2xl bg-[#F7FAFF] p-3 border border-[#B1D1E6]/70 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#1F2A55] bidi-text">{tutor.name}</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] text-[#597587]">{tutor.id}</span>
                <LanguageBadge language={tutor.language} compact />
              </div>
            </div>
            <div className="text-[#597587] flex items-center justify-between gap-2">
              <span className="truncate bidi-text">School: {school.name}</span>
              <LanguageBadge language={school.language} compact />
            </div>
          </div>

          {needsReview && (
            <div className="rounded-xl bg-[#FCF9E5] border border-[#FFBB1C] px-3 py-2 text-[#B4810B] font-medium">
              Flagged during Excel import. Saving will mark this assignment as reviewed.
            </div>
          )}

          {/* Role toggle */}
          <div>
            <label className="block font-bold text-[#1F2A55] mb-1.5">Assignment Role</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRole('Main')}
                className={`rounded-xl border px-3 py-2 font-bold transition ${
                  role === 'Main'
                    ? 'border-[#056FEC] bg-[#E6F3FA] text-[#043FAD] ring-1 ring-[#056FEC]'
                    : 'border-[#B1D1E6] bg-white text-[#597587] hover:bg-[#F7FAFF]'
                }`}
              >
                Main (All week)
              </button>
              <button
                type="button"
                onClick={() => setRole('Support')}
                className={`rounded-xl border border-dashed px-3 py-2 font-bold transition ${
                  role === 'Support'
                    ? 'border-[#FF7F1C] bg-[#FFF5EB] text-[#C76316] ring-1 ring-[#FF7F1C]'
                    : 'border-[#B1D1E6] bg-white text-[#597587] hover:bg-[#F7FAFF]'
                }`}
              >
                Support (Pick days)
              </button>
            </div>
          </div>

          {/* Sub-group selector if school has multiple groups */}
          {school.groups && school.groups.length > 1 && (
            <div>
              <label className="block font-bold text-[#1F2A55] mb-1">School Section / Group</label>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full rounded-xl border border-[#B1D1E6] px-3 py-2 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:outline-none"
              >
                {school.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.sessionStatus} — {g.grades} (needed: {g.neededTutors})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Support Days/Dates Picker */}
          {role === 'Support' && (
            <div className="space-y-2.5 rounded-2xl border border-[#FFCE9E] bg-[#FFF5EB]/70 p-3">
              <div className="flex items-center gap-1.5 font-bold text-[#C76316]">
                <Calendar className="h-3.5 w-3.5" />
                Select Support Weekdays or Specific Dates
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
                          ? 'bg-[#FF7F1C] text-white border-[#FF7F1C] shadow-xs'
                          : 'bg-white text-[#597587] border-[#B1D1E6] hover:bg-[#E6F3FA]'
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
                  onChange={(e) => setDateInput(e.target.value)}
                  className="flex-1 rounded-xl border border-[#B1D1E6] bg-white px-2.5 py-1.5 text-xs text-[#1F2A55]"
                />
                <button
                  type="button"
                  onClick={addSpecificDate}
                  className="rounded-xl bg-[#FF7F1C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#C76316]"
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
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[11px] font-semibold text-[#C76316] border border-[#FFCE9E]"
                      >
                        {d}
                        <button
                          type="button"
                          onClick={() => setDates((prev) => prev.filter((x) => x !== d))}
                          className="text-[#FF7F1C] hover:text-[#DE1F1F] font-bold"
                        >
                          ×
                        </button>
                      </span>
                    ))}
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
              placeholder={role === 'Support' ? 'e.g. Support this Wed, Thurs (23,24)' : 'Optional note...'}
              className="w-full rounded-xl border border-[#B1D1E6] px-3 py-2 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:outline-none bidi-text"
            />
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[#E6EDF1] bg-[#F7FAFF] px-5 py-3">
          {!isNew && onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-[#DE1F1F] hover:bg-[#FFD1D1]/50"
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
              className="rounded-xl border border-[#B1D1E6] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#597587] hover:bg-[#E6F3FA] hover:text-[#1F2A55]"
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
