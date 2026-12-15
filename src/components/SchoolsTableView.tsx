import React, { useMemo, useState } from 'react';
import { Building2, Plus, Search, Trash2 } from 'lucide-react';
import type { Assignment, School, SchoolCoverageStatus, SchoolLanguage, SessionStatus } from '../types';

interface SchoolsTableViewProps {
  schools: School[];
  assignments: Assignment[];
  globalSearch: string;
  onUpsertSchool: (school: School) => void;
  onBulkUpdateSchools: (ids: string[], patch: Partial<School>) => void;
  onDeleteSchools: (ids: string[]) => void;
}

export const SchoolsTableView: React.FC<SchoolsTableViewProps> = ({
  schools,
  assignments,
  globalSearch,
  onUpsertSchool,
  onBulkUpdateSchools,
  onDeleteSchools,
}) => {
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [newOpen, setNewOpen] = useState(false);

  const [draft, setDraft] = useState<Omit<School, 'id'>>({
    name: '',
    language: 'English',
    sessionStatus: 'Offline',
    government: '',
    address: '',
    locationUrl: '',
    startDate: '',
    numStudents: 0,
    grades: '',
    neededTutors: 1,
    educationOwner: '',
    pmComments: '',
    status: 'Not covered',
  });

  const asgCountBySchool = useMemo(() => {
    const map = new Map<string, { main: number; support: number }>();
    for (const a of assignments) {
      const cur = map.get(a.schoolId) ?? { main: 0, support: 0 };
      if (a.role === 'Main') cur.main++;
      else cur.support++;
      map.set(a.schoolId, cur);
    }
    return map;
  }, [assignments]);

  const effectiveSearch = (search || globalSearch).trim().toLowerCase();

  const filtered = useMemo(() => {
    return schools.filter((s) => {
      if (!effectiveSearch) return true;
      const hay = `${s.id} ${s.name} ${s.government} ${s.grades} ${s.educationOwner}`.toLowerCase();
      return hay.includes(effectiveSearch);
    });
  }, [schools, effectiveSearch]);

  const allSelected = filtered.length > 0 && filtered.every((s) => selectedIds.has(s.id));

  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(filtered.map((s) => s.id)));
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddSchool = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) return;
    const id = `SCH-${String(Date.now()).slice(-4)}`;
    onUpsertSchool({ ...draft, id, name: draft.name.trim() });
    setDraft({
      name: '',
      language: 'English',
      sessionStatus: 'Offline',
      government: '',
      address: '',
      locationUrl: '',
      startDate: '',
      numStudents: 0,
      grades: '',
      neededTutors: 1,
      educationOwner: '',
      pmComments: '',
      status: 'Not covered',
    });
    setNewOpen(false);
  };

  const selectedArray = [...selectedIds];

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-white">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#B1D1E6] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-[#056FEC]" />
            <h2 className="text-sm font-bold text-[#1F2A55]">
              Schools ({filtered.length}/{schools.length})
            </h2>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#85A5B9]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search school, gov, owner..."
              className="w-60 rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] py-1.5 pl-8 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none bidi-text"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setNewOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#056FEC] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#043FAD] transition"
        >
          <Plus className="h-3.5 w-3.5" />
          Add School
        </button>
      </div>

      {/* Add form */}
      {newOpen && (
        <form
          onSubmit={handleAddSchool}
          className="grid grid-cols-2 gap-2 border-b border-indigo-100 bg-indigo-50/50 px-5 py-3 sm:grid-cols-7 text-xs"
        >
          <input
            type="text"
            required
            placeholder="School Name *"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2 bidi-text"
          />
          <select
            value={draft.language}
            onChange={(e) => setDraft({ ...draft, language: e.target.value as SchoolLanguage })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="English">English</option>
            <option value="Arabic">Arabic</option>
          </select>
          <select
            value={draft.sessionStatus}
            onChange={(e) => setDraft({ ...draft, sessionStatus: e.target.value as SessionStatus })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="Offline">Offline</option>
            <option value="Online">Online</option>
          </select>
          <input
            type="text"
            placeholder="Government"
            value={draft.government}
            onChange={(e) => setDraft({ ...draft, government: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          />
          <input
            type="number"
            min={0}
            placeholder="Needed"
            value={draft.neededTutors}
            onChange={(e) => setDraft({ ...draft, neededTutors: Number(e.target.value) || 0 })}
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
          <span className="font-bold text-amber-900">{selectedIds.size} school(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onBulkUpdateSchools(selectedArray, { status: 'Covered' })}
              className="rounded-md bg-white border border-slate-300 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              Mark Covered
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateSchools(selectedArray, { status: 'Not covered' })}
              className="rounded-md bg-white border border-slate-300 px-2.5 py-1 font-semibold text-amber-700 hover:bg-amber-100"
            >
              Mark Not Covered
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateSchools(selectedArray, { sessionStatus: 'Online' })}
              className="rounded-md bg-white border border-slate-300 px-2.5 py-1 font-semibold text-violet-700 hover:bg-violet-50"
            >
              Set Online
            </button>
            <button
              type="button"
              onClick={() => onBulkUpdateSchools(selectedArray, { sessionStatus: 'Offline' })}
              className="rounded-md bg-white border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
            >
              Set Offline
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteSchools(selectedArray);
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
              <th className="px-3 py-2.5">School Name</th>
              <th className="px-3 py-2.5">Lang</th>
              <th className="px-3 py-2.5">Mode</th>
              <th className="px-3 py-2.5">Gov</th>
              <th className="px-3 py-2.5">Start Date</th>
              <th className="px-3 py-2.5">Students</th>
              <th className="px-3 py-2.5">Grades</th>
              <th className="px-3 py-2.5">Needed / Main</th>
              <th className="px-3 py-2.5">Edu Owner</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-4 py-2.5 text-right">Del</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((s) => {
              const counts = asgCountBySchool.get(s.id) ?? { main: 0, support: 0 };
              const isShort = s.neededTutors > 0 ? counts.main < s.neededTutors : counts.main === 0;
              return (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(s.id)}
                      onChange={() => toggleOne(s.id)}
                    />
                  </td>
                  <td className="px-3 py-2 min-w-[200px]">
                    <input
                      type="text"
                      value={s.name}
                      dir="auto"
                      onChange={(e) => onUpsertSchool({ ...s, name: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 font-semibold text-slate-900 hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:outline-none bidi-text"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={s.language}
                      onChange={(e) => onUpsertSchool({ ...s, language: e.target.value as SchoolLanguage })}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium"
                    >
                      <option value="English">English</option>
                      <option value="Arabic">Arabic</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={s.sessionStatus}
                      onChange={(e) => onUpsertSchool({ ...s, sessionStatus: e.target.value as SessionStatus })}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium"
                    >
                      <option value="Offline">Offline</option>
                      <option value="Online">Online</option>
                    </select>
                  </td>
                  <td className="px-3 py-2 min-w-[110px]">
                    <input
                      type="text"
                      value={s.government}
                      onChange={(e) => onUpsertSchool({ ...s, government: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-slate-700 hover:border-slate-200 focus:border-indigo-400 focus:bg-white focus:outline-none"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="date"
                      value={s.startDate}
                      onChange={(e) => onUpsertSchool({ ...s, startDate: e.target.value })}
                      className="rounded border border-slate-200 px-1.5 py-1 text-[11px]"
                    />
                  </td>
                  <td className="px-3 py-2 w-20">
                    <input
                      type="number"
                      min={0}
                      value={s.numStudents}
                      onChange={(e) => onUpsertSchool({ ...s, numStudents: Number(e.target.value) || 0 })}
                      className="w-16 rounded border border-transparent bg-transparent px-1.5 py-1 hover:border-slate-200 focus:border-indigo-400 focus:bg-white"
                    />
                  </td>
                  <td className="px-3 py-2 min-w-[100px]">
                    <input
                      type="text"
                      value={s.grades}
                      onChange={(e) => onUpsertSchool({ ...s, grades: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 hover:border-slate-200 focus:border-indigo-400 focus:bg-white"
                    />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        value={s.neededTutors}
                        onChange={(e) => onUpsertSchool({ ...s, neededTutors: Number(e.target.value) || 0 })}
                        className="w-12 rounded border border-slate-200 px-1.5 py-1 text-center font-bold"
                      />
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isShort ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {counts.main}M{counts.support > 0 ? `+${counts.support}S` : ''}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2 min-w-[120px]">
                    <input
                      type="text"
                      value={s.educationOwner}
                      onChange={(e) => onUpsertSchool({ ...s, educationOwner: e.target.value })}
                      className="w-full rounded border border-transparent bg-transparent px-1.5 py-1 hover:border-slate-200 focus:border-indigo-400 focus:bg-white"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={s.status}
                      onChange={(e) => onUpsertSchool({ ...s, status: e.target.value as SchoolCoverageStatus })}
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold border ${
                        s.status === 'Covered'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      <option value="Covered">Covered</option>
                      <option value="Not covered">Not covered</option>
                    </select>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteSchools([s.id])}
                      title="Delete school"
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
