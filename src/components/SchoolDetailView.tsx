import React, { useMemo, useState } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe,
  GraduationCap,
  GripVertical,
  Info,
  Layers,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { Assignment, AssignmentRole, BoardWarning, School, Tutor } from '../types';
import { formatAssignmentDates } from '../utils/warnings';
import { LanguageBadge, SessionBadge } from './Badges';

interface SchoolDetailViewProps {
  school: School;
  assignments: Assignment[];
  tutors: Tutor[];
  tutorMap: Map<string, Tutor>;
  warnings: BoardWarning[];
  highlightedTutorId: string | null;
  globalSearch: string;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onBack: () => void;
  onClickAssignment: (assignment: Assignment) => void;
  onQuickAssign: (tutor: Tutor, role: AssignmentRole) => void;
  onUpdateSchool: (school: School) => void;
}

const DraggableDetailChip: React.FC<{
  assignment: Assignment;
  tutor: Tutor | undefined;
  assignmentWarnings: BoardWarning[];
  isHighlighted: boolean;
  groupLabel?: string;
  schoolGrades: string;
  onClick: () => void;
}> = ({ assignment, tutor, assignmentWarnings, isHighlighted, groupLabel, schoolGrades, onClick }) => {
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
      onClick={onClick}
      title="Drag to move or unassign, or click to edit role / days / note"
      className={`group flex items-start gap-2.5 rounded-2xl border p-3 text-xs cursor-grab active:cursor-grabbing transition select-none ${
        isDragging ? 'opacity-40 scale-95' : 'hover:shadow-sm'
      } ${
        isSupport
          ? 'border-dashed border-[#FF7F1C] bg-[#FFF5EB]/85 hover:bg-[#FFEAD6]'
          : 'border-[#ACE0FF] bg-white hover:border-[#056FEC] shadow-[0_1px_4px_rgba(5,111,236,0.06)]'
      } ${isHighlighted ? 'ring-2 ring-[#FFD700] border-[#FF7F1C]' : ''}`}
    >
      <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-[#85A5B9] group-hover:text-[#056FEC]" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-mono text-[11px] font-bold text-[#597587]">
              {tutor?.id ?? assignment.tutorId}
            </span>
            {tutor && <LanguageBadge language={tutor.language} compact />}
            {tutor?.employmentType && (
              <span className="rounded-md bg-[#E6EDF1] px-1.5 py-0.5 text-[10px] font-medium text-[#597587]">
                {tutor.employmentType}
              </span>
            )}
            {tutor?.status === 'out' && (
              <span className="rounded bg-[#FFD1D1] px-1.5 py-0.5 text-[10px] font-bold text-[#AA1818]">OUT</span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {assignment.needsReview && (
              <span className="rounded bg-[#FCF9E5] border border-[#FFBB1C] px-1.5 py-0.5 text-[10px] font-bold text-[#B4810B]">
                Review
              </span>
            )}
            <span className="text-[10px] font-semibold text-[#056FEC] opacity-0 group-hover:opacity-100 transition-opacity">
              Edit
            </span>
          </div>
        </div>

        <div className="font-bold text-sm text-[#1F2A55] bidi-text" dir="auto">
          {tutor?.name ?? assignment.tutorId}
        </div>

        {/* Assigned days, availability & grade coverage */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
              isSupport ? 'bg-[#FFE5CC] text-[#C76316]' : 'bg-[#E6F3FA] text-[#043FAD]'
            }`}
          >
            <Calendar className="h-3 w-3" />
            {formatAssignmentDates(assignment)}
          </span>

          {(groupLabel || schoolGrades) && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#E6EDF1] px-2 py-0.5 text-[11px] font-medium text-[#597587]">
              <GraduationCap className="h-3 w-3" />
              {groupLabel ?? schoolGrades}
            </span>
          )}
        </div>

        {tutor?.availabilitySummary && (
          <div className="flex items-center gap-1 text-[11px] text-[#597587]">
            <Clock className="h-3 w-3 shrink-0 text-[#85A5B9]" />
            <span className="truncate">Availability: {tutor.availabilitySummary}</span>
          </div>
        )}

        {assignment.note && (
          <div className="rounded-lg bg-white/80 border border-[#E6EDF1] px-2 py-1 text-[11px] text-[#597587] bidi-text">
            {assignment.note}
          </div>
        )}

        {/* Inline assignment-level warnings (e.g. Double-booked, Out, Needs review) */}
        {assignmentWarnings.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {assignmentWarnings.map((w) => (
              <span
                key={w.id}
                title={w.message}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                  w.severity === 'error'
                    ? 'bg-[#FFD1D1]/70 text-[#AA1818] border border-[#DE1F1F]/30'
                    : w.severity === 'warning'
                    ? 'bg-[#FCF9E5] text-[#B4810B] border border-[#FFBB1C]/60'
                    : 'bg-[#E6F3FA] text-[#043FAD] border border-[#ACE0FF]'
                }`}
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {w.title}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const DetailDropZone: React.FC<{
  schoolId: string;
  role: AssignmentRole;
  count: number;
  needed?: number;
  emptyText: string;
  onOpenQuickAssign: () => void;
  children: React.ReactNode;
}> = ({ schoolId, role, count, needed, emptyText, onOpenQuickAssign, children }) => {
  const { setNodeRef, isOver } = useDroppable({
    id: `drop:${schoolId}:${role}`,
    data: { type: 'school-zone', schoolId, role },
  });

  const isSupport = role === 'Support';

  return (
    <div
      ref={setNodeRef}
      className={`flex flex-col rounded-2xl p-4 transition min-h-[180px] ${
        isSupport
          ? isOver
            ? 'border-2 border-dashed border-[#FF7F1C] bg-[#FFF5EB]'
            : 'border border-dashed border-[#B1D1E6] bg-white'
          : isOver
          ? 'border-2 border-[#056FEC] bg-[#E6F3FA]'
          : 'border border-[#B1D1E6] bg-white'
      }`}
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E6EDF1] pb-2.5">
        <div className="flex items-center gap-2">
          <span
            className={`text-xs font-extrabold uppercase tracking-wider ${
              isSupport ? 'text-[#C76316]' : 'text-[#056FEC]'
            }`}
          >
            {role} Tutors
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
              isSupport ? 'bg-[#FFF5EB] text-[#C76316]' : 'bg-[#E6F3FA] text-[#043FAD]'
            }`}
          >
            {needed !== undefined ? `${count} / ${needed}` : count}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenQuickAssign}
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
            isSupport
              ? 'border-[#FFCE9E] bg-[#FFF5EB] text-[#C76316] hover:bg-[#FFE5CC]'
              : 'border-[#ACE0FF] bg-[#E6F3FA] text-[#043FAD] hover:bg-[#D5ECFA]'
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          Assign {role}
        </button>
      </div>

      <div className="flex-1 space-y-2.5">
        {count === 0 ? (
          <div className="flex h-full min-h-[100px] items-center justify-center rounded-xl border border-dashed border-[#E6EDF1] bg-[#F7FAFF] px-4 py-6 text-center text-xs text-[#85A5B9]">
            {emptyText}
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
};

export const SchoolDetailView: React.FC<SchoolDetailViewProps> = ({
  school,
  assignments,
  tutors,
  tutorMap,
  warnings,
  highlightedTutorId,
  globalSearch,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onBack,
  onClickAssignment,
  onQuickAssign,
  onUpdateSchool,
}) => {
  const [editingNeeded, setEditingNeeded] = useState(false);
  const [neededDraft, setNeededDraft] = useState(String(school.neededTutors));
  const [quickAssignRole, setQuickAssignRole] = useState<AssignmentRole | null>(null);
  const [tutorQuery, setTutorQuery] = useState('');

  const mainAssignments = assignments.filter((a) => a.role === 'Main');
  const supportAssignments = assignments.filter((a) => a.role === 'Support');
  const mainCount = mainAssignments.length;
  const needed = school.neededTutors;
  const isShort = needed > 0 ? mainCount < needed : mainCount === 0;

  const warningsByAssignmentId = useMemo(() => {
    const map = new Map<string, BoardWarning[]>();
    for (const w of warnings) {
      for (const aid of w.assignmentIds ?? []) {
        const list = map.get(aid) ?? [];
        list.push(w);
        map.set(aid, list);
      }
    }
    return map;
  }, [warnings]);

  const filteredPickerTutors = useMemo(() => {
    const q = tutorQuery.trim().toLowerCase();
    return tutors.filter((t) => {
      if (!q) return true;
      return `${t.id} ${t.name} ${t.language}`.toLowerCase().includes(q);
    });
  }, [tutors, tutorQuery]);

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
  const groupCount = school.groups?.length ?? 1;

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-y-auto bg-[#F7FAFF] p-4 sm:p-5 space-y-5">
      {/* Top Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B1D1E6] bg-white px-4 py-3 shadow-[0_2px_8px_rgba(31,42,85,0.04)]">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] px-3 py-1.5 text-xs font-bold text-[#1F2A55] hover:border-[#056FEC] hover:bg-[#E6F3FA] hover:text-[#043FAD] transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Schools
          </button>

          <div className="h-5 w-px bg-[#E6EDF1] hidden sm:block" />

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-bold text-[#85A5B9]">{school.id}</span>
              <h2 className="text-base sm:text-lg font-extrabold text-[#1F2A55] truncate bidi-text" dir="auto">
                {school.name}
              </h2>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] p-0.5">
            <button
              type="button"
              onClick={onPrev}
              disabled={!hasPrev}
              title="Previous school"
              className="rounded-lg p-1.5 text-[#597587] hover:bg-white hover:text-[#056FEC] disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={!hasNext}
              title="Next school"
              className="rounded-lg p-1.5 text-[#597587] hover:bg-white hover:text-[#056FEC] disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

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
              className="w-16 rounded-xl border border-[#056FEC] px-2 py-1 text-xs font-bold text-center text-[#1F2A55]"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setNeededDraft(String(school.neededTutors));
                setEditingNeeded(true);
              }}
              title="Click to edit needed Main tutors"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                isShort
                  ? 'border-[#FFD1D1] bg-[#FFD1D1]/50 text-[#AA1818] hover:bg-[#FFD1D1]/80'
                  : 'border-[#BCECCA] bg-[#BCECCA]/50 text-[#0A852D] hover:bg-[#BCECCA]/80'
              }`}
            >
              {isShort ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              {mainCount}/{needed} Main Needed
            </button>
          )}
        </div>
      </div>

      {/* School Information Card */}
      <div className="rounded-2xl border border-[#B1D1E6] bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(31,42,85,0.04)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6EDF1] pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <LanguageBadge language={school.language} />
            <SessionBadge status={school.sessionStatus} />
            <span className="inline-flex items-center gap-1 rounded-md border border-[#ACE0FF] bg-[#E6F3FA] px-2 py-0.5 text-[11px] font-semibold text-[#043FAD]">
              <Layers className="h-3 w-3" />
              {groupCount} {groupCount === 1 ? 'group' : 'groups'}
            </span>
            <select
              value={school.status}
              onChange={(e) => onUpdateSchool({ ...school, status: e.target.value as School['status'] })}
              aria-label="School coverage status"
              className={`rounded-md border px-2 py-0.5 text-[11px] font-bold focus:outline-none ${
                school.status === 'Covered'
                  ? 'border-[#BCECCA] bg-[#BCECCA]/45 text-[#0A852D]'
                  : 'border-[#B1D1E6] bg-[#F7FAFF] text-[#597587]'
              }`}
            >
              <option value="Covered">Covered</option>
              <option value="Not covered">Not covered</option>
            </select>
          </div>

          {school.locationUrl.startsWith('http') && (
            <a
              href={school.locationUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-[#ACE0FF] bg-[#E6F3FA]/70 px-2.5 py-1 text-xs font-semibold text-[#056FEC] hover:bg-[#E6F3FA]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Map Location
            </a>
          )}
        </div>

        {/* Metadata Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-xl border border-[#E6EDF1] bg-[#F7FAFF] p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#85A5B9]">
              <MapPin className="h-3.5 w-3.5 text-[#056FEC]" />
              Location
            </div>
            <div className="mt-1 font-bold text-[#1F2A55] bidi-text">{school.government || '—'}</div>
            {school.address && school.address !== school.government && (
              <div className="mt-0.5 text-[11px] text-[#597587] bidi-text line-clamp-2" title={school.address}>
                {school.address}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#E6EDF1] bg-[#F7FAFF] p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#85A5B9]">
              <Users className="h-3.5 w-3.5 text-[#056FEC]" />
              Students & Staffing
            </div>
            <div className="mt-1 font-bold text-[#1F2A55]">
              {school.numStudents > 0 ? `${school.numStudents.toLocaleString()} students` : 'Students: —'}
            </div>
            <div className="mt-0.5 text-[11px] text-[#597587]">
              Assigned: {assignments.length} ({mainCount} Main · {supportAssignments.length} Support)
            </div>
          </div>

          <div className="rounded-xl border border-[#E6EDF1] bg-[#F7FAFF] p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#85A5B9]">
              <GraduationCap className="h-3.5 w-3.5 text-[#056FEC]" />
              Grades & Language
            </div>
            <div className="mt-1 font-bold text-[#1F2A55]">{school.grades || '—'}</div>
            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#597587]">
              <Globe className="h-3 w-3 text-[#85A5B9]" />
              {school.language} · {school.sessionStatus}
            </div>
          </div>

          <div className="rounded-xl border border-[#E6EDF1] bg-[#F7FAFF] p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#85A5B9]">
              <Calendar className="h-3.5 w-3.5 text-[#056FEC]" />
              Start Date & Owner
            </div>
            <div className="mt-1 font-bold text-[#1F2A55]">{school.startDate || 'No start date'}</div>
            <div className="mt-0.5 text-[11px] text-[#597587] truncate">
              {school.educationOwner ? `Owner: ${school.educationOwner}` : 'Owner: —'}
            </div>
          </div>
        </div>

        {/* Extra info row: contact, timetable, PM comments */}
        {(school.contactNum || school.timetable || school.pmComments) && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs">
            {school.contactNum && (
              <div className="flex items-center gap-2 rounded-xl border border-[#E6EDF1] bg-[#F7FAFF] px-3 py-2 text-[#1F2A55]">
                <Phone className="h-3.5 w-3.5 shrink-0 text-[#056FEC]" />
                <span className="truncate font-medium">{school.contactNum}</span>
              </div>
            )}
            {school.timetable && (
              <div className="flex items-center gap-2 rounded-xl border border-[#E6EDF1] bg-[#F7FAFF] px-3 py-2 text-[#1F2A55]">
                <Clock className="h-3.5 w-3.5 shrink-0 text-[#056FEC]" />
                <span className="truncate font-medium" title={school.timetable}>
                  {school.timetable}
                </span>
              </div>
            )}
            {school.pmComments && (
              <div className="flex items-start gap-2 rounded-xl border border-[#E6EDF1] bg-[#F7FAFF] px-3 py-2 text-[#597587] sm:col-span-2">
                <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#056FEC]" />
                <span className="bidi-text">{school.pmComments}</span>
              </div>
            )}
          </div>
        )}

        {/* Multi-group breakdown */}
        {school.groups && school.groups.length > 1 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#597587]">
              School Groups ({school.groups.length})
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {school.groups.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between rounded-xl border border-[#ACE0FF]/80 bg-[#E6F3FA]/45 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-[#1F2A55]">
                      {g.sessionStatus} · {g.grades}
                    </div>
                    <div className="text-[11px] text-[#597587]">
                      {g.language} {g.startDate ? `· Starts ${g.startDate}` : ''}
                    </div>
                  </div>
                  <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-[#043FAD] border border-[#ACE0FF]">
                    Need {g.neededTutors}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* School Warnings */}
        {warnings.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#597587]">
              School Warnings & Indicators ({warnings.length})
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {warnings.map((w) => (
                <div
                  key={w.id}
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                    w.severity === 'error'
                      ? 'border-[#FFD1D1] bg-[#FFD1D1]/35 text-[#AA1818]'
                      : w.severity === 'warning'
                      ? 'border-[#FFBB1C]/60 bg-[#FCF9E5] text-[#B4810B]'
                      : 'border-[#ACE0FF] bg-[#E6F3FA]/70 text-[#043FAD]'
                  }`}
                >
                  {w.severity === 'error' ? (
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : w.severity === 'warning' ? (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="font-bold">{w.title}</div>
                    <div className="text-[11px] opacity-90 bidi-text">{w.message}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Tutor Assignments: Main + Support */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DetailDropZone
          schoolId={school.id}
          role="Main"
          count={mainAssignments.length}
          needed={school.neededTutors}
          emptyText="Drag a tutor from the Tutor Pool or click Assign Main (All week)"
          onOpenQuickAssign={() => {
            setTutorQuery('');
            setQuickAssignRole('Main');
          }}
        >
          {mainAssignments.map((a) => {
            const t = tutorMap.get(a.tutorId);
            const isHi =
              highlightedTutorId === a.tutorId ||
              (searchLower.length > 1 &&
                Boolean(t && `${t.id} ${t.name}`.toLowerCase().includes(searchLower)));
            return (
              <DraggableDetailChip
                key={a.id}
                assignment={a}
                tutor={t}
                assignmentWarnings={warningsByAssignmentId.get(a.id) ?? []}
                isHighlighted={isHi}
                groupLabel={getGroupLabel(a.groupId)}
                schoolGrades={school.grades}
                onClick={() => onClickAssignment(a)}
              />
            );
          })}
        </DetailDropZone>

        <DetailDropZone
          schoolId={school.id}
          role="Support"
          count={supportAssignments.length}
          emptyText="Drag a tutor from the Tutor Pool or click Assign Support (Pick days)"
          onOpenQuickAssign={() => {
            setTutorQuery('');
            setQuickAssignRole('Support');
          }}
        >
          {supportAssignments.map((a) => {
            const t = tutorMap.get(a.tutorId);
            const isHi =
              highlightedTutorId === a.tutorId ||
              (searchLower.length > 1 &&
                Boolean(t && `${t.id} ${t.name}`.toLowerCase().includes(searchLower)));
            return (
              <DraggableDetailChip
                key={a.id}
                assignment={a}
                tutor={t}
                assignmentWarnings={warningsByAssignmentId.get(a.id) ?? []}
                isHighlighted={isHi}
                groupLabel={getGroupLabel(a.groupId)}
                schoolGrades={school.grades}
                onClick={() => onClickAssignment(a)}
              />
            );
          })}
        </DetailDropZone>
      </div>

      {/* Quick Assign Tutor Picker Modal (works even when Tutor Pool is collapsed) */}
      {quickAssignRole && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2A55]/45 p-4 backdrop-blur-xs">
          <div className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-[#E6F3FA] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E6EDF1] bg-[#F7FAFF] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#056FEC]" />
                <h3 className="text-sm font-bold text-[#1F2A55]">
                  Assign {quickAssignRole} Tutor to {school.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickAssignRole(null)}
                className="rounded-lg p-1 text-[#85A5B9] hover:bg-[#E6F3FA] hover:text-[#1F2A55]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-[#E6EDF1] p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#85A5B9]" />
                <input
                  type="text"
                  autoFocus
                  value={tutorQuery}
                  onChange={(e) => setTutorQuery(e.target.value)}
                  placeholder="Search tutor by name or ID..."
                  className="w-full rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] py-2 pl-8 pr-3 text-xs text-[#1F2A55] placeholder:text-[#85A5B9] focus:border-[#056FEC] focus:bg-white focus:outline-none bidi-text"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {filteredPickerTutors.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#85A5B9]">No tutors match your search.</div>
              ) : (
                filteredPickerTutors.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      const role = quickAssignRole;
                      setQuickAssignRole(null);
                      onQuickAssign(t, role);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#B1D1E6]/80 bg-white px-3 py-2 text-left text-xs hover:border-[#056FEC] hover:bg-[#E6F3FA]/50 transition"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-[#597587]">{t.id}</span>
                        <LanguageBadge language={t.language} compact />
                        {t.status === 'out' && (
                          <span className="rounded bg-[#FFD1D1] px-1 text-[9px] font-bold text-[#AA1818]">OUT</span>
                        )}
                      </div>
                      <div className="truncate font-semibold text-[#1F2A55] mt-0.5 bidi-text">{t.name}</div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-[#E6F3FA] px-2 py-1 text-[10px] font-bold text-[#056FEC]">
                      Select
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
