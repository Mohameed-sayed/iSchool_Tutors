import React, { useMemo, useState } from 'react';
import { Plus, Search, Trash2, Users } from 'lucide-react';
import type { Assignment, School, Tutor, TutorLanguage, TutorStatus } from '../types';
import { formatAssignmentDates } from '../utils/warnings';

interface TutorsTableViewProps {
  tutors: Tutor[];
  schools: School[];
  assignments: Assignment[];
  globalSearch: string;
  onUpsertTutor: (tutor: Tutor) => void;
  onBulkUpdateTutors: (ids: string[], patch: Partial<Tutor>) => void;
  onDeleteTutors: (ids: string[]) => void;
}

export const TutorsTableView: React.FC<TutorsTableViewProps> = ({
  tutors,
  schools,
  assignments,
  globalSearch,
  onUpsertTutor,
  onBulkUpdateTutors,
  onDeleteTutors,
}) => {
  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState<'ALL' | TutorLanguage>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TutorStatus>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [newOpen, setNewOpen] = useState(false);
  const [draft, setDraft] = useState<Tutor>({
    id: '',
    name: '',
    language: 'EN',
    phone: '',
    notes: '',
    status: 'active',
  });

  const schoolMap = useMemo(() => new Map(schools.map((s) => [s.id, s])), [schools]);
  const asgByTutor = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    for (const a of assignments) {
      const list = map.get(a.tutorId) ?? [];
      list.push(a);
      map.set(a.tutorId, list);
    }
    return map;
  }, [assignments]);

  const effectiveSearch = (search || globalSearch).trim().toLowerCase();

  const filtered = useMemo(() => {
    return tutors.filter((t) => {
      if (langFilter !== 'ALL' && t.language !== langFilter) return false;
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (effectiveSearch) {
        const hay = `${t.id} ${t.name} ${t.phone ?? ''} ${t.notes}`.toLowerCase();
        if (!hay.includes(effectiveSearch)) return false;
      }
      return true;
    });
  }, [tutors, langFilter, statusFilter, effectiveSearch]);

  const allSelected = filtered.length > 0 && filtered.every((t) => selectedIds.has(t.id));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((t) => t.id)));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddTutor = (e: React.FormEvent) => {
    e.preventDefault();
    const id = draft.id.trim() || `T-${Math.floor(10000 + Math.random() * 90000)}`;
    if (!draft.name.trim()) return;
    onUpsertTutor({ ...draft, id, name: draft.name.trim() });
    setDraft({ id: '', name: '', language: 'EN', phone: '', notes: '', status: 'active' });
    setNewOpen(false);
  };

  const selectedArray = [...selectedIds];

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-white">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#B1D1E6] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#056FEC]" />
            <h2 className="text-sm font-bold text-[#1F2A55]">
              Tutors ({filtered.length}/{tutors.length})
            </h2>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#85A5B9]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, name, phone..."
              className="w-56 rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] py-1.5 pl-8 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none bidi-text"
            />
          </div>

          <select
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value as 'ALL' | TutorLanguage)}
            className="rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] px-2.5 py-1.5 text-xs font-semibold text-[#1F2A55]"
          >
            <option value="ALL">All Languages</option>
            <option value="EN">EN</option>
            <option value="AR">AR</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TutorStatus)}
            className="rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] px-2.5 py-1.5 text-xs font-semibold text-[#1F2A55]"
          >
            <option value="ALL">All Statuses</option>
            <option value="active">Active</option>
            <option value="out">Out</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setNewOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#056FEC] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#043FAD] transition"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Tutor
        </button>
      </div>

      {/* Add form */}
      {newOpen && (
        <form
          onSubmit={handleAddTutor}
          className="grid grid-cols-1 gap-2 border-b border-indigo-100 bg-indigo-50/50 px-5 py-3 sm:grid-cols-6 text-xs"
        >
          <input
            type="text"
            placeholder="ID (e.g. T-12999)"
            value={draft.id}
            onChange={(e) => setDraft({ ...draft, id: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />
          <input
            type="text"
            required
            placeholder="Full Name *"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2 bidi-text"
          />
          <select
            value={draft.language}
            onChange={(e) => setDraft({ ...draft, language: e.target.value as TutorLanguage })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="EN">EN</option>
            <option value="AR">AR</option>
          </select>
          <input
            type="text"
            placeholder="Phone (optional)"
            value={draft.phone}
            onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setNewOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-600"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Bulk edit bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs">
          <span className="font-bold text-amber-900">{selectedIds.size} tutor(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onBulkUpdateTutors(selectedArray, { status: 'active' })}
              className="rounded-md bg-white border border-slate-300 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              Set Active
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateTutors(selectedArray, { status: 'out' })}
              className="rounded-md bg-white border border-slate-300 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
            >
              Set Out
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateTutors(selectedArray, { language: 'EN' })}
              className="rounded-md bg-white border border-slate-300 px-2.5 py-1 font-semibold text-sky-700 hover:bg-sky-50"
            >
              Set EN
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateTutors(selectedArray, { language: 'AR' })}
              className="rounded-md bg-white border border-slate-300 px-2.5 py-1 font-semibold text-amber-700 hover:bg-amber-100"
            >
              Set AR
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteTutors(selectedArray);
                setSelectedIds(new Set());
              }}
              className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700"
            >
              <Trash2 className="h-3 w-3" />
              Delete Selected
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="w-10 px-4 py-2.5">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} />
              </th>
              <th className="px-3 py-2.5">ID</th>
              <th className="px-3 py-2.5">Name</th>
              <th className="px-3 py-2.5">Lang</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Phone</th>
              <th className="px-3 py-2.5">Assigned Schools</th>
              <th className="px-3 py-2.5">Notes</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((t) => {
              const tAsg = asgByTutor.get(t.id) ?? [];
              return (
                <tr key={t.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(t.id)}
                      onChange={() => toggleOne(t.id)}
                    />
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold text-slate-600 whitespace-nowrap">
                    {t.id}
                  </td>
                  <td className="px-3 py-2 min-w-[210px]">
                    <input
                      type="text"
                      value={t.name}
                      dir="auto"
                      onChange={(e) => onUpsertTutor({ ...t, name: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-medium text-slate-900 hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:outline-none bidi-text"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={t.language}
                      onChange={(e) => onUpsertTutor({ ...t, language: e.target.value as TutorLanguage })}
                      className={`rounded-md px-2 py-1 text-[11px] font-bold border ${
                        t.language === 'EN'
                          ? 'bg-sky-50 text-sky-800 border-sky-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      <option value="EN">EN</option>
                      <option value="AR">AR</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={t.status}
                      onChange={(e) => onUpsertTutor({ ...t, status: e.target.value as TutorStatus })}
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold border ${
                        t.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      <option value="active">Active</option>
                      <option value="out">Out</option>
                    </select>
                  </td>
                  <td className="px-3 py-2 min-w-[130px]">
                    <input
                      type="text"
                      value={t.phone ?? ''}
                      placeholder="—"
                      onChange={(e) => onUpsertTutor({ ...t, phone: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-slate-700 hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:outline-none"
                    />
                  </td>
                  <td className="px-3 py-2 max-w-[240px]">
                    {tAsg.length === 0 ? (
                      <span className="text-slate-400">Unassigned</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {tAsg.map((a) => (
                          <span
                            key={a.id}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              a.role === 'Support'
                                ? 'bg-violet-100 text-violet-800 border border-dashed border-violet-300'
                                : 'bg-indigo-50 text-indigo-800'
                            }`}
                          >
                            {schoolMap.get(a.schoolId)?.name ?? a.schoolId} ({a.role} · {formatAssignmentDates(a)})
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 min-w-[180px]">
                    <input
                      type="text"
                      value={t.notes}
                      placeholder="Add note..."
                      onChange={(e) => onUpsertTutor({ ...t, notes: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-slate-600 hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:outline-none bidi-text"
                    />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteTutors([t.id])}
                      title="Delete tutor"
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
