import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Columns3, Hand, LayoutGrid } from 'lucide-react';
import type {
  Assignment,
  AssignmentRole,
  BoardLayout,
  BoardWarning,
  School,
  SchoolLanguage,
  SessionStatus,
  Tutor,
} from '../types';
import { AssignmentModal, assignmentModalInitialProps } from './AssignmentModal';
import { LanguageBadge } from './Badges';
import { SchoolCard } from './SchoolCard';
import { TutorPool } from './TutorPool';
import { WarningsPanel } from './WarningsPanel';

interface BoardViewProps {
  tutors: Tutor[];
  schools: School[];
  assignments: Assignment[];
  warnings: BoardWarning[];
  globalSearch: string;
  showWarnings: boolean;
  onCloseWarnings: () => void;
  onAddAssignment: (a: Omit<Assignment, 'id'>) => void;
  onUpdateAssignment: (id: string, patch: Partial<Assignment>) => void;
  onRemoveAssignment: (id: string) => void;
  onMoveAssignment: (id: string, targetSchoolId: string, role?: AssignmentRole, dates?: string[]) => void;
  onUpdateSchool: (school: School) => void;
}

type PendingSupportDrop =
  | { kind: 'new'; tutorId: string; schoolId: string }
  | { kind: 'move'; assignment: Assignment; targetSchoolId: string };

export const BoardView: React.FC<BoardViewProps> = ({
  tutors,
  schools,
  assignments,
  warnings,
  globalSearch,
  showWarnings,
  onCloseWarnings,
  onAddAssignment,
  onUpdateAssignment,
  onRemoveAssignment,
  onMoveAssignment,
  onUpdateSchool,
}) => {
  const [layout, setLayout] = useState<BoardLayout>('columns');
  const [langFilter, setLangFilter] = useState<'ALL' | SchoolLanguage>('ALL');
  const [sessionFilter, setSessionFilter] = useState<'ALL' | SessionStatus>('ALL');
  const [coverageFilter, setCoverageFilter] = useState<'ALL' | 'short' | 'covered'>('ALL');
  const [highlightedSchoolId, setHighlightedSchoolId] = useState<string | null>(null);
  const [highlightedTutorId, setHighlightedTutorId] = useState<string | null>(null);

  const [activeDrag, setActiveDrag] = useState<
    { type: 'pool-tutor'; tutor: Tutor } | { type: 'assignment'; assignment: Assignment; tutor?: Tutor } | null
  >(null);

  const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
  const [pendingSupport, setPendingSupport] = useState<PendingSupportDrop | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const boardScrollRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const pan = panStateRef.current;
      const el = boardScrollRef.current;
      if (!pan || !el || activeDrag) return;
      const dx = e.clientX - pan.startX;
      const dy = e.clientY - pan.startY;
      if (!pan.active && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        pan.active = true;
        setIsPanning(true);
      }
      if (pan.active) {
        el.scrollLeft = pan.scrollLeft - dx;
        el.scrollTop = pan.scrollTop - dy;
      }
    };

    const stopPan = () => {
      if (panStateRef.current) {
        panStateRef.current = null;
        setIsPanning(false);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopPan);
    window.addEventListener('pointercancel', stopPan);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopPan);
      window.removeEventListener('pointercancel', stopPan);
    };
  }, [activeDrag]);

  const handleBoardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || activeDrag) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, a, textarea, label, [data-no-pan="true"]')) {
      return;
    }
    const el = boardScrollRef.current;
    if (!el) return;
    panStateRef.current = {
      active: false,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
  };

  const handleBoardWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (layout !== 'columns') return;
    const el = boardScrollRef.current;
    if (!el || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    // Allow inner vertical scroll inside a tall card if that card can scroll in the wheel direction
    const target = e.target as HTMLElement | null;
    const innerScroll = target?.closest('.overflow-y-auto') as HTMLElement | null;
    if (innerScroll && innerScroll !== el) {
      const canScrollDown = e.deltaY > 0 && innerScroll.scrollTop + innerScroll.clientHeight < innerScroll.scrollHeight - 1;
      const canScrollUp = e.deltaY < 0 && innerScroll.scrollTop > 0;
      if (canScrollDown || canScrollUp) return;
    }
    el.scrollLeft += e.deltaY;
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  );

  const tutorMap = useMemo(() => new Map(tutors.map((t) => [t.id, t])), [tutors]);
  const schoolMap = useMemo(() => new Map(schools.map((s) => [s.id, s])), [schools]);

  const assignmentsBySchool = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    for (const a of assignments) {
      const list = map.get(a.schoolId) ?? [];
      list.push(a);
      map.set(a.schoolId, list);
    }
    return map;
  }, [assignments]);

  const warningsBySchool = useMemo(() => {
    const map = new Map<string, BoardWarning[]>();
    for (const w of warnings) {
      if (w.schoolId) {
        const list = map.get(w.schoolId) ?? [];
        list.push(w);
        map.set(w.schoolId, list);
      }
      // Also attach tutor-level errors (e.g. double-booked / out) to each affected school
      if (!w.schoolId && w.assignmentIds && w.assignmentIds.length > 0) {
        for (const aid of w.assignmentIds) {
          const asg = assignments.find((x) => x.id === aid);
          if (asg) {
            const list = map.get(asg.schoolId) ?? [];
            if (!list.some((x) => x.id === w.id)) list.push(w);
            map.set(asg.schoolId, list);
          }
        }
      }
    }
    return map;
  }, [warnings, assignments]);

  const filteredSchools = useMemo(() => {
    const search = globalSearch.trim().toLowerCase();
    return schools.filter((s) => {
      if (langFilter !== 'ALL' && s.language !== langFilter) return false;
      if (sessionFilter !== 'ALL' && s.sessionStatus !== sessionFilter) return false;

      const sAsg = assignmentsBySchool.get(s.id) ?? [];
      const mainCount = sAsg.filter((a) => a.role === 'Main').length;
      const isShort = s.neededTutors > 0 ? mainCount < s.neededTutors : mainCount === 0;
      if (coverageFilter === 'short' && !isShort) return false;
      if (coverageFilter === 'covered' && isShort) return false;

      if (search) {
        const schoolMatches = `${s.name} ${s.government} ${s.grades} ${s.educationOwner}`.toLowerCase().includes(search);
        const tutorMatches = sAsg.some((a) => {
          const t = tutorMap.get(a.tutorId);
          return t && `${t.id} ${t.name}`.toLowerCase().includes(search);
        });
        if (!schoolMatches && !tutorMatches) return false;
      }
      return true;
    });
  }, [schools, langFilter, sessionFilter, coverageFilter, assignmentsBySchool, globalSearch, tutorMap]);

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as
      | { type: 'pool-tutor'; tutorId: string }
      | { type: 'assignment'; assignment: Assignment }
      | undefined;

    if (!data) return;
    if (data.type === 'pool-tutor') {
      const tutor = tutorMap.get(data.tutorId);
      if (tutor) setActiveDrag({ type: 'pool-tutor', tutor });
    } else if (data.type === 'assignment') {
      const tutor = tutorMap.get(data.assignment.tutorId);
      setActiveDrag({ type: 'assignment', assignment: data.assignment, tutor });
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over) return;

    const dragData = active.data.current as
      | { type: 'pool-tutor'; tutorId: string }
      | { type: 'assignment'; assignment: Assignment }
      | undefined;
    const dropData = over.data.current as
      | { type: 'pool' }
      | { type: 'school-zone'; schoolId: string; role: AssignmentRole }
      | undefined;

    if (!dragData || !dropData) return;

    // 1. Dropped back to Tutor Pool -> unassign
    if (dropData.type === 'pool') {
      if (dragData.type === 'assignment') {
        onRemoveAssignment(dragData.assignment.id);
      }
      return;
    }

    // 2. Dropped on a school Main/Support zone
    if (dropData.type === 'school-zone') {
      const { schoolId, role } = dropData;

      if (dragData.type === 'pool-tutor') {
        if (role === 'Main') {
          onAddAssignment({
            tutorId: dragData.tutorId,
            schoolId,
            role: 'Main',
            dates: [],
            note: '',
          });
        } else {
          setPendingSupport({ kind: 'new', tutorId: dragData.tutorId, schoolId });
        }
      } else if (dragData.type === 'assignment') {
        const asg = dragData.assignment;
        if (asg.schoolId === schoolId && asg.role === role) return;
        if (role === 'Main') {
          onMoveAssignment(asg.id, schoolId, 'Main', []);
        } else {
          setPendingSupport({ kind: 'move', assignment: asg, targetSchoolId: schoolId });
        }
      }
    }
  };

  const handleFocusWarning = (w: BoardWarning) => {
    setHighlightedSchoolId(w.schoolId ?? null);
    setHighlightedTutorId(w.tutorId ?? null);
    if (w.schoolId) {
      document.getElementById(`school-card-${w.schoolId}`)?.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  };

  const editingTutor = editingAssignment ? tutorMap.get(editingAssignment.tutorId) : undefined;
  const editingSchool = editingAssignment ? schoolMap.get(editingAssignment.schoolId) : undefined;

  const pendingTutor = pendingSupport
    ? tutorMap.get(pendingSupport.kind === 'new' ? pendingSupport.tutorId : pendingSupport.assignment.tutorId)
    : undefined;
  const pendingSchool = pendingSupport
    ? schoolMap.get(pendingSupport.kind === 'new' ? pendingSupport.schoolId : pendingSupport.targetSchoolId)
    : undefined;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex flex-1 flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Sidebar: Tutor Pool */}
        <TutorPool
          tutors={tutors}
          assignments={assignments}
          warnings={warnings}
          globalSearch={globalSearch}
          highlightedTutorId={highlightedTutorId}
          onSelectTutor={(tid) => setHighlightedTutorId((prev) => (prev === tid ? null : tid))}
        />

        {/* Center: Schools Board */}
        <section className="flex flex-1 flex-col min-w-0 min-h-0 bg-[#F7FAFF]">
          {/* Board toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#B1D1E6] bg-white px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-[#1F2A55]">
                Schools ({filteredSchools.length}/{schools.length})
              </span>
              <select
                value={langFilter}
                onChange={(e) => setLangFilter(e.target.value as 'ALL' | SchoolLanguage)}
                className="rounded-lg border border-[#B1D1E6] bg-[#F7FAFF] px-2 py-1 text-xs font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:outline-none"
              >
                <option value="ALL">All Languages</option>
                <option value="English">English</option>
                <option value="Arabic">Arabic</option>
              </select>
              <select
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value as 'ALL' | SessionStatus)}
                className="rounded-lg border border-[#B1D1E6] bg-[#F7FAFF] px-2 py-1 text-xs font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:outline-none"
              >
                <option value="ALL">Online & Offline</option>
                <option value="Offline">Offline</option>
                <option value="Online">Online</option>
              </select>
              <select
                value={coverageFilter}
                onChange={(e) => setCoverageFilter(e.target.value as 'ALL' | 'short' | 'covered')}
                className="rounded-lg border border-[#B1D1E6] bg-[#F7FAFF] px-2 py-1 text-xs font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:outline-none"
              >
                <option value="ALL">All Coverage</option>
                <option value="short">Short / Needs Tutors</option>
                <option value="covered">Covered</option>
              </select>
            </div>

            {/* Pan hint + Layout toggle */}
            <div className="flex items-center gap-2.5">
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#85A5B9]">
                <Hand className="h-3 w-3" />
                Drag board to pan
              </span>
              <div className="flex items-center gap-1 rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] p-0.5">
                <button
                  type="button"
                  onClick={() => setLayout('columns')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    layout === 'columns'
                      ? 'bg-[#056FEC] text-white shadow-xs'
                      : 'text-[#597587] hover:text-[#1F2A55]'
                  }`}
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  Columns
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('grid')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    layout === 'grid'
                      ? 'bg-[#056FEC] text-white shadow-xs'
                      : 'text-[#597587] hover:text-[#1F2A55]'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Grid
                </button>
              </div>
            </div>
          </div>

          {/* Cards container */}
          <div
            ref={boardScrollRef}
            onPointerDown={handleBoardPointerDown}
            onWheel={handleBoardWheel}
            className={`flex-1 p-4 ${isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'} ${
              layout === 'columns'
                ? 'flex items-start gap-4 overflow-x-auto overflow-y-hidden'
                : 'grid grid-cols-1 gap-4 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 auto-rows-max'
            }`}
          >
            {filteredSchools.length === 0 ? (
              <div className="flex w-full items-center justify-center py-16 text-sm text-slate-400">
                No schools match the current filters.
              </div>
            ) : (
              filteredSchools.map((school) => {
                const sAsg = assignmentsBySchool.get(school.id) ?? [];
                const sWarn = warningsBySchool.get(school.id) ?? [];
                const isHi =
                  highlightedSchoolId === school.id ||
                  (globalSearch.trim().length > 1 &&
                    school.name.toLowerCase().includes(globalSearch.trim().toLowerCase()));
                return (
                  <SchoolCard
                    key={school.id}
                    school={school}
                    assignments={sAsg}
                    tutorMap={tutorMap}
                    warnings={sWarn}
                    layout={layout}
                    isHighlighted={isHi}
                    highlightedTutorId={highlightedTutorId}
                    globalSearch={globalSearch}
                    onClickAssignment={(a) => setEditingAssignment(a)}
                    onUpdateSchool={onUpdateSchool}
                  />
                );
              })
            )}
          </div>
        </section>

        {/* Right Drawer: Smart Warnings */}
        {showWarnings && (
          <WarningsPanel
            warnings={warnings}
            onFocusWarning={handleFocusWarning}
            onClose={onCloseWarnings}
          />
        )}
      </div>

      {/* Drag Overlay */}
      <DragOverlay dropAnimation={{ duration: 150, easing: 'ease' }}>
        {activeDrag && (
          <div className="w-60 rounded-xl border-2 border-[#056FEC] bg-white px-3 py-2 shadow-xl text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold text-[#056FEC]">
                {activeDrag.type === 'pool-tutor'
                  ? activeDrag.tutor.id
                  : activeDrag.tutor?.id ?? activeDrag.assignment.tutorId}
              </span>
              {(activeDrag.type === 'pool-tutor' ? activeDrag.tutor : activeDrag.tutor) && (
                <LanguageBadge
                  language={
                    activeDrag.type === 'pool-tutor'
                      ? activeDrag.tutor.language
                      : activeDrag.tutor!.language
                  }
                  compact
                />
              )}
            </div>
            <div className="truncate font-semibold text-[#1F2A55] mt-0.5 bidi-text">
              {activeDrag.type === 'pool-tutor'
                ? activeDrag.tutor.name
                : activeDrag.tutor?.name ?? activeDrag.assignment.tutorId}
            </div>
          </div>
        )}
      </DragOverlay>

      {/* Edit Existing Assignment Modal */}
      {editingAssignment && editingTutor && editingSchool && (
        <AssignmentModal
          title="Edit Assignment"
          tutor={editingTutor}
          school={editingSchool}
          {...assignmentModalInitialProps(editingAssignment)}
          onSave={(data) => {
            onUpdateAssignment(editingAssignment.id, data);
            setEditingAssignment(null);
          }}
          onDelete={() => {
            onRemoveAssignment(editingAssignment.id);
            setEditingAssignment(null);
          }}
          onCancel={() => setEditingAssignment(null)}
        />
      )}

      {/* Support Drop Popover/Modal */}
      {pendingSupport && pendingTutor && pendingSchool && (
        <AssignmentModal
          title="Configure Support Assignment"
          tutor={pendingTutor}
          school={pendingSchool}
          initialRole="Support"
          initialDates={pendingSupport.kind === 'move' ? pendingSupport.assignment.dates : []}
          initialNote={pendingSupport.kind === 'move' ? pendingSupport.assignment.note : ''}
          isNew={pendingSupport.kind === 'new'}
          onSave={(data) => {
            if (pendingSupport.kind === 'new') {
              onAddAssignment({
                tutorId: pendingSupport.tutorId,
                schoolId: pendingSupport.schoolId,
                role: data.role,
                dates: data.dates,
                note: data.note,
                groupId: data.groupId,
              });
            } else {
              onMoveAssignment(pendingSupport.assignment.id, pendingSupport.targetSchoolId, data.role, data.dates);
              if (data.note !== pendingSupport.assignment.note || data.groupId !== pendingSupport.assignment.groupId) {
                onUpdateAssignment(pendingSupport.assignment.id, {
                  note: data.note,
                  groupId: data.groupId,
                });
              }
            }
            setPendingSupport(null);
          }}
          onCancel={() => setPendingSupport(null)}
        />
      )}
    </DndContext>
  );
};
