import React, { useState } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  GraduationCap,
  GripVertical,
  Layers,
  MapPin,
  MessageSquare,
  Users,
} from 'lucide-react';
import type { Assignment, BoardLayout, BoardWarning, School, Tutor } from '../types';
import { formatAssignmentDates } from '../utils/warnings';
import { LanguageBadge, SessionBadge } from './Badges';

interface SchoolCardProps {
  school: School;
  assignments: Assignment[];
  tutorMap: Map<string, Tutor>;
  warnings: BoardWarning[];
  layout: BoardLayout;
  isHighlighted: boolean;
  highlightedTutorId: string | null;
  globalSearch: string;
  onClickAssignment: (assignment: Assignment) => void;
  onUpdateSchool: (school: School) => void;
}

const DraggableAssignedChip: React.FC<{
  assignment: Assignment;
  tutor: Tutor | undefined;
  hasWarning: boolean;
  isHighlighted: boolean;
  groupLabel?: string;
  onClick: () => void;
}> = ({ assignment, tutor, hasWarning, isHighlighted, groupLabel, onClick }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `assignment:${assignment.id}`,
    data: { type: 'assignment', assignment },
  });

  const isSupport = assignment.role === 'Support';

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      data-no-pan="true"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title="Drag to move school, or click to edit role / days / note"
      className={`group flex items-start gap-1.5 rounded-xl px-2 py-1.5 text-xs cursor-grab active:cursor-grabbing transition select-none ${
        isDragging ? 'opacity-40 scale-95' : 'hover:shadow-xs'
      } ${
        isSupport
          ? 'border border-dashed border-[#FF7F1C] bg-[#FFF5EB] hover:bg-[#FFEAD6]'
          : 'border border-[#ACE0FF] bg-white hover:border-[#056FEC] shadow-[0_1px_2px_rgba(5,111,236,0.05)]'
      } ${isHighlighted ? 'ring-2 ring-[#FFD700] border-[#FF7F1C]' : ''}`}
    >
      <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#85A5B9] group-hover:text-[#056FEC]" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-mono text-[10px] font-semibold text-[#597587] shrink-0">
              {tutor?.id ?? assignment.tutorId}
            </span>
            {tutor && <LanguageBadge language={tutor.language} compact />}
            {tutor?.status === 'out' && (
              <span className="rounded bg-[#FFD1D1] px-1 text-[9px] font-bold text-[#AA1818]">OUT</span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {assignment.needsReview && (
              <span className="rounded bg-[#FCF9E5] border border-[#FFBB1C] px-1 py-0.5 text-[9px] font-bold text-[#B4810B]">
                Review
              </span>
            )}
            {hasWarning && <AlertTriangle className="h-3 w-3 text-[#FFBB1C]" />}
          </div>
        </div>

        <div className="truncate font-semibold text-[#1F2A55] bidi-text mt-0.5" dir="auto">
          {tutor?.name ?? assignment.tutorId}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1">
          <span
            className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
              isSupport
                ? 'bg-[#FFE5CC] text-[#C76316]'
                : 'bg-[#E6F3FA] text-[#043FAD]'
            }`}
          >
            {formatAssignmentDates(assignment)}
          </span>
          {groupLabel && (
            <span className="rounded-md bg-[#E6EDF1] px-1.5 py-0.5 text-[10px] text-[#597587]">
              {groupLabel}
            </span>
          )}
        </div>

        {assignment.note && (
          <div className="mt-1 truncate text-[10px] text-[#597587] bidi-text" title={assignment.note}>
            {assignment.note}
          </div>
        )}
      </div>
    </div>
  );
};

const DropZone: React.FC<{
  schoolId: string;
  role: 'Main' | 'Support';
  children: React.ReactNode;
  emptyText: string;
  count: number;
}> = ({ schoolId, role, children, emptyText, count }) => {
  const { setNodeRef, isOver } = useDroppable({
    id: `drop:${schoolId}:${role}`,
    data: { type: 'school-zone', schoolId, role },
  });

  const isSupport = role === 'Support';

  return (
    <div
      ref={setNodeRef}
      className={`rounded-xl p-2 transition min-h-[74px] ${
        isSupport
          ? isOver
            ? 'border-2 border-dashed border-[#FF7F1C] bg-[#FFF5EB]'
            : 'border border-dashed border-[#B1D1E6] bg-[#F7FAFF]'
          : isOver
          ? 'border-2 border-[#056FEC] bg-[#E6F3FA]'
          : 'border border-[#B1D1E6]/70 bg-[#F7FAFF]'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between px-0.5">
        <span
          className={`text-[10px] font-bold uppercase tracking-wider ${
            isSupport ? 'text-[#C76316]' : 'text-[#056FEC]'
          }`}
        >
          {role} Tutors
        </span>
        <span className="text-[10px] font-bold text-[#85A5B9]">{count}</span>
      </div>
      <div className="space-y-1.5">
        {count === 0 ? (
          <div className="py-2 text-center text-[11px] text-[#85A5B9]">{emptyText}</div>
        ) : (
          children
        )}
      </div>
    </div>
  );
};

export const SchoolCard: React.FC<SchoolCardProps> = ({
  school,
  assignments,
  tutorMap,
  warnings,
  layout,
  isHighlighted,
  highlightedTutorId,
  globalSearch,
  onClickAssignment,
  onUpdateSchool,
}) => {
  const [editingNeeded, setEditingNeeded] = useState(false);
  const [neededDraft, setNeededDraft] = useState(String(school.neededTutors));

  const mainAssignments = assignments.filter((a) => a.role === 'Main');
  const supportAssignments = assignments.filter((a) => a.role === 'Support');
  const assignedCount = mainAssignments.length;
  const needed = school.neededTutors;
  const isShort = needed > 0 ? assignedCount < needed : assignedCount === 0;

  const warningAssignmentIds = new Set(warnings.flatMap((w) => w.assignmentIds ?? []));

  const commitNeeded = () => {
    const num = Math.max(0, Number(neededDraft) || 0);
    setEditingNeeded(false);
    if (num !== school.neededTutors) {
      onUpdateSchool({ ...school, neededTutors: num });
    }
  };

  const getGroupLabel = (groupId?: string) => {
    if (!groupId || !school.groups || school.groups.length <= 1) return undefined;
    const g = school.groups.find((x) => x.id === groupId);
    return g ? `${g.sessionStatus} ${g.grades}` : undefined;
  };

  const searchLower = globalSearch.trim().toLowerCase();

  return (
    <div
      id={`school-card-${school.id}`}
      className={`flex flex-col rounded-2xl border bg-white shadow-[0_2px_8px_rgba(31,42,85,0.04)] transition ${
        layout === 'columns' ? 'w-[320px] shrink-0 max-h-full' : 'w-full'
      } ${
        isHighlighted
          ? 'border-[#056FEC] ring-2 ring-[#5CC9FF] shadow-md'
          : warnings.some((w) => w.severity === 'error')
          ? 'border-[#DE1F1F]/60'
          : 'border-[#B1D1E6]/90'
      }`}
    >
      {/* Card Header */}
      <div className="border-b border-[#E6EDF1] p-3 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-sm text-[#1F2A55] leading-snug bidi-text" dir="auto">
              {school.name}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <LanguageBadge language={school.language} compact />
              <SessionBadge status={school.sessionStatus} compact />
              {school.groups && school.groups.length > 1 && (
                <span
                  className="inline-flex items-center gap-1 rounded-md bg-[#E6F3FA] px-1.5 py-0.5 text-[10px] font-semibold text-[#043FAD] border border-[#ACE0FF]"
                  title={school.groups.map((g) => `${g.sessionStatus} ${g.grades} (${g.neededTutors})`).join(' | ')}
                >
                  <Layers className="h-2.5 w-2.5" />
                  {school.groups.length} groups
                </span>
              )}
            </div>
          </div>

          {/* Needed / Assigned progress indicator */}
          {editingNeeded ? (
            <input
              type="number"
              min={0}
              autoFocus
              value={neededDraft}
              onChange={(e) => setNeededDraft(e.target.value)}
              onBlur={commitNeeded}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitNeeded();
                if (e.key === 'Escape') setEditingNeeded(false);
              }}
              className="w-14 rounded-lg border border-[#056FEC] px-1.5 py-0.5 text-xs font-bold text-center text-[#1F2A55]"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setNeededDraft(String(school.neededTutors));
                setEditingNeeded(true);
              }}
              title="Click to edit needed tutors"
              className={`shrink-0 rounded-xl px-2 py-1 text-[11px] font-bold border transition ${
                isShort
                  ? 'bg-[#FFD1D1]/50 text-[#AA1818] border-[#FFD1D1] hover:bg-[#FFD1D1]/80'
                  : 'bg-[#BCECCA]/50 text-[#0A852D] border-[#BCECCA] hover:bg-[#BCECCA]/80'
              }`}
            >
              {assignedCount}/{needed} Main
            </button>
          )}
        </div>

        {/* Metadata strip */}
        <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-[#597587]">
          {school.government && (
            <div className="flex items-center gap-1 truncate">
              <MapPin className="h-3 w-3 shrink-0 text-[#85A5B9]" />
              <span className="truncate bidi-text">{school.government}</span>
            </div>
          )}
          {school.startDate && (
            <div className="flex items-center gap-1 truncate">
              <Calendar className="h-3 w-3 shrink-0 text-[#85A5B9]" />
              <span>{school.startDate}</span>
            </div>
          )}
          {school.numStudents > 0 && (
            <div className="flex items-center gap-1 truncate">
              <Users className="h-3 w-3 shrink-0 text-[#85A5B9]" />
              <span>{school.numStudents} students</span>
            </div>
          )}
          {school.grades && (
            <div className="flex items-center gap-1 truncate">
              <GraduationCap className="h-3 w-3 shrink-0 text-[#85A5B9]" />
              <span className="truncate" title={school.grades}>
                {school.grades}
              </span>
            </div>
          )}
        </div>

        {/* Multi-group breakdown */}
        {school.groups && school.groups.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {school.groups.map((g) => (
              <span
                key={g.id}
                className="rounded-md bg-[#E6EDF1] px-1.5 py-0.5 text-[10px] font-medium text-[#597587]"
              >
                {g.sessionStatus} {g.grades}: {g.neededTutors}
              </span>
            ))}
          </div>
        )}

        {/* Warnings + PM comments + URL */}
        {(warnings.length > 0 || school.pmComments || school.locationUrl.startsWith('http')) && (
          <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
            <div className="flex flex-wrap gap-1">
              {warnings.map((w) => (
                <span
                  key={w.id}
                  title={w.message}
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                    w.severity === 'error'
                      ? 'bg-[#FFD1D1]/70 text-[#AA1818]'
                      : w.severity === 'warning'
                      ? 'bg-[#FCF9E5] text-[#B4810B] border border-[#FFBB1C]/50'
                      : 'bg-[#E6F3FA] text-[#043FAD]'
                  }`}
                >
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {w.title}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {school.pmComments && (
                <span title={school.pmComments} className="text-[#85A5B9] hover:text-[#1F2A55] cursor-help">
                  <MessageSquare className="h-3.5 w-3.5" />
                </span>
              )}
              {school.locationUrl.startsWith('http') && (
                <a
                  href={school.locationUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open school map location"
                  className="text-[#056FEC] hover:text-[#043FAD]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Drop zones: Main + Support */}
      <div className="flex-1 space-y-2 p-2.5 overflow-y-auto">
        <DropZone
          schoolId={school.id}
          role="Main"
          count={mainAssignments.length}
          emptyText="Drop tutor here for Main (all week)"
        >
          {mainAssignments.map((a) => {
            const t = tutorMap.get(a.tutorId);
            const isHi =
              highlightedTutorId === a.tutorId ||
              (searchLower.length > 1 &&
                Boolean(t && `${t.id} ${t.name}`.toLowerCase().includes(searchLower)));
            return (
              <DraggableAssignedChip
                key={a.id}
                assignment={a}
                tutor={t}
                hasWarning={warningAssignmentIds.has(a.id)}
                isHighlighted={isHi}
                groupLabel={getGroupLabel(a.groupId)}
                onClick={() => onClickAssignment(a)}
              />
            );
          })}
        </DropZone>

        <DropZone
          schoolId={school.id}
          role="Support"
          count={supportAssignments.length}
          emptyText="Drop tutor here for Support (pick days)"
        >
          {supportAssignments.map((a) => {
            const t = tutorMap.get(a.tutorId);
            const isHi =
              highlightedTutorId === a.tutorId ||
              (searchLower.length > 1 &&
                Boolean(t && `${t.id} ${t.name}`.toLowerCase().includes(searchLower)));
            return (
              <DraggableAssignedChip
                key={a.id}
                assignment={a}
                tutor={t}
                hasWarning={warningAssignmentIds.has(a.id)}
                isHighlighted={isHi}
                groupLabel={getGroupLabel(a.groupId)}
                onClick={() => onClickAssignment(a)}
              />
            );
          })}
        </DropZone>
      </div>
    </div>
  );
};
