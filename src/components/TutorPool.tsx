import React, { useMemo, useState } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { AlertCircle, GripVertical, Search, Users } from 'lucide-react';
import type { Assignment, BoardWarning, Tutor, TutorLanguage, TutorStatus } from '../types';
import { LanguageBadge } from './Badges';

interface TutorPoolProps {
  tutors: Tutor[];
  assignments: Assignment[];
  warnings: BoardWarning[];
  globalSearch: string;
  highlightedTutorId: string | null;
  onSelectTutor?: (tutorId: string) => void;
}

type AssignmentFilter = 'all' | 'unassigned' | 'assigned' | 'support_only';

const DraggablePoolTutor: React.FC<{
  tutor: Tutor;
  assignmentCount: number;
  hasWarning: boolean;
  isHighlighted: boolean;
  onClick?: () => void;
}> = ({ tutor, assignmentCount, hasWarning, isHighlighted, onClick }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `pool-tutor:${tutor.id}`,
    data: { type: 'pool-tutor', tutorId: tutor.id },
  });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={onClick}
      className={`group flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs cursor-grab active:cursor-grabbing transition select-none ${
        isDragging ? 'opacity-40 scale-95' : 'hover:shadow-sm'
      } ${
        isHighlighted
          ? 'border-[#056FEC] bg-[#E6F3FA] ring-2 ring-[#5CC9FF]'
          : tutor.status === 'out'
          ? 'border-[#FFD1D1] bg-[#FFD1D1]/30'
          : 'border-[#B1D1E6]/80 bg-white hover:border-[#056FEC] hover:bg-[#F7FAFF]'
      }`}
    >
      <GripVertical className="h-3.5 w-3.5 shrink-0 text-[#85A5B9] group-hover:text-[#056FEC]" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] font-semibold text-[#597587]">{tutor.id}</span>
          <LanguageBadge language={tutor.language} compact />
          {tutor.status === 'out' && (
            <span className="rounded bg-[#FFD1D1] px-1 py-0.5 text-[9px] font-bold text-[#AA1818]">OUT</span>
          )}
          {hasWarning && <AlertCircle className="h-3 w-3 text-[#FFBB1C] shrink-0" />}
        </div>
        <div className="truncate font-semibold text-[#1F2A55] mt-0.5 bidi-text" dir="auto" title={tutor.name}>
          {tutor.name}
        </div>
        {tutor.availabilitySummary && (
          <div className="truncate text-[10px] text-[#85A5B9]">{tutor.availabilitySummary}</div>
        )}
      </div>
      <span
        className={`shrink-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${
          assignmentCount === 0
            ? 'bg-[#E6EDF1] text-[#597587]'
            : assignmentCount > 1
            ? 'bg-[#FFF3B8] text-[#B4810B]'
            : 'bg-[#E6F3FA] text-[#056FEC]'
        }`}
        title={`${assignmentCount} current assignment(s)`}
      >
        {assignmentCount}
      </span>
    </div>
  );
};

export const TutorPool: React.FC<TutorPoolProps> = ({
  tutors,
  assignments,
  warnings,
  globalSearch,
  highlightedTutorId,
  onSelectTutor,
}) => {
  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState<'ALL' | TutorLanguage>('ALL');
  const [assignFilter, setAssignFilter] = useState<AssignmentFilter>('all');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TutorStatus>('ALL');

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: 'pool-drop-zone',
    data: { type: 'pool' },
  });

  const assignmentsByTutor = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    for (const a of assignments) {
      const list = map.get(a.tutorId) ?? [];
      list.push(a);
      map.set(a.tutorId, list);
    }
    return map;
  }, [assignments]);

  const warningTutorIds = useMemo(() => {
    const set = new Set<string>();
    for (const w of warnings) {
      if (w.tutorId) set.add(w.tutorId);
    }
    return set;
  }, [warnings]);

  const effectiveSearch = (search || globalSearch).trim().toLowerCase();

  const filteredTutors = useMemo(() => {
    return tutors.filter((t) => {
      if (langFilter !== 'ALL' && t.language !== langFilter) return false;
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;

      const tAsg = assignmentsByTutor.get(t.id) ?? [];
      if (assignFilter === 'unassigned' && tAsg.length > 0) return false;
      if (assignFilter === 'assigned' && tAsg.length === 0) return false;
      if (assignFilter === 'support_only') {
        if (tAsg.length === 0 || !tAsg.every((a) => a.role === 'Support')) return false;
      }

      if (effectiveSearch) {
        const hay = `${t.id} ${t.name} ${t.phone ?? ''} ${t.notes}`.toLowerCase();
        if (!hay.includes(effectiveSearch)) return false;
      }
      return true;
    });
  }, [tutors, langFilter, statusFilter, assignFilter, assignmentsByTutor, effectiveSearch]);

  return (
    <aside
      ref={setDropRef}
      className={`flex w-full shrink-0 flex-col border-r border-[#B1D1E6] bg-[#F7FAFF] transition lg:w-76 xl:w-80 ${
        isOver ? 'bg-[#FFD1D1]/40 ring-2 ring-inset ring-[#DE1F1F]' : ''
      }`}
    >
      <div className="border-b border-[#B1D1E6] bg-white p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#056FEC]" />
            <h2 className="text-sm font-bold text-[#1F2A55]">Tutor Pool</h2>
          </div>
          <span className="rounded-full bg-[#E6F3FA] px-2 py-0.5 text-[11px] font-bold text-[#043FAD]">
            {filteredTutors.length} / {tutors.length}
          </span>
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#85A5B9]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter tutors (name, T-ID)..."
            className="w-full rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] py-1.5 pl-8 pr-3 text-xs text-[#1F2A55] placeholder:text-[#85A5B9] focus:border-[#056FEC] focus:bg-white focus:outline-none bidi-text"
          />
        </div>

        {/* Filters */}
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <select
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value as 'ALL' | TutorLanguage)}
            aria-label="Filter by language"
            className="rounded-lg border border-[#B1D1E6] bg-white px-1.5 py-1 font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:outline-none"
          >
            <option value="ALL">All Lang</option>
            <option value="EN">EN</option>
            <option value="AR">AR</option>
          </select>

          <select
            value={assignFilter}
            onChange={(e) => setAssignFilter(e.target.value as AssignmentFilter)}
            aria-label="Filter by assignment"
            className="rounded-lg border border-[#B1D1E6] bg-white px-1.5 py-1 font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:outline-none"
          >
            <option value="all">All Assign</option>
            <option value="unassigned">Unassigned</option>
            <option value="assigned">Assigned</option>
            <option value="support_only">Support only</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TutorStatus)}
            aria-label="Filter by status"
            className="rounded-lg border border-[#B1D1E6] bg-white px-1.5 py-1 font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:outline-none"
          >
            <option value="ALL">All Status</option>
            <option value="active">Active</option>
            <option value="out">Out</option>
          </select>
        </div>

        {isOver && (
          <div className="rounded-xl border border-dashed border-[#DE1F1F] bg-[#FFD1D1]/60 px-2.5 py-1.5 text-center text-[11px] font-bold text-[#AA1818]">
            Drop here to unassign from school
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 max-h-[340px] lg:max-h-none">
        {filteredTutors.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#85A5B9]">No tutors match these filters.</div>
        ) : (
          filteredTutors.map((t) => {
            const count = assignmentsByTutor.get(t.id)?.length ?? 0;
            const isHi =
              highlightedTutorId === t.id ||
              (globalSearch.trim().length > 1 &&
                `${t.id} ${t.name}`.toLowerCase().includes(globalSearch.trim().toLowerCase()));
            return (
              <DraggablePoolTutor
                key={t.id}
                tutor={t}
                assignmentCount={count}
                hasWarning={warningTutorIds.has(t.id)}
                isHighlighted={isHi}
                onClick={() => onSelectTutor?.(t.id)}
              />
            );
          })
        )}
      </div>
    </aside>
  );
};
