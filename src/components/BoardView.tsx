import React, { useMemo, useState } from 'react';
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
import { Building2, PanelLeftOpen } from 'lucide-react';
import type {
  Assignment,
  AssignmentRole,
  BoardWarning,
  School,
  SchoolLanguage,
  SessionStatus,
  Tutor,
} from '../types';
import { AssignmentModal, assignmentModalInitialProps } from './AssignmentModal';
import { LanguageBadge } from './Badges';
import { SchoolCard } from './SchoolCard';
import { SchoolDetailView } from './SchoolDetailView';
import { TutorPool } from './TutorPool';
import { WarningsPanel } from './WarningsPanel';
import { formatAssignmentDates } from '../utils/warnings';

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
  onApplySchoolMode: (school: School) => void;
}

type PendingAssignmentModal =
  | { kind: 'new'; tutorId: string; schoolId: string; initialRole: AssignmentRole }
  | { kind: 'move'; assignment: Assignment; targetSchoolId: string; initialRole: AssignmentRole };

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
  onApplySchoolMode,
}) => {
  const [isPoolCollapsed, setIsPoolCollapsed] = useState(false);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);
  const [langFilter, setLangFilter] = useState<'ALL' | SchoolLanguage>('ALL');
  const [sessionFilter, setSessionFilter] = useState<'ALL' | SessionStatus>('ALL');
  const [coverageFilter, setCoverageFilter] = useState<'ALL' | 'short' | 'covered'>('ALL');
  const [highlightedSchoolId, setHighlightedSchoolId] = useState<string | null>(null);
  const [highlightedTutorId, setHighlightedTutorId] = useState<string | null>(null);

  const [activeDrag, setActiveDrag] = useState<
    { type: 'pool-tutor'; tutor: Tutor } | { type: 'assignment'; assignment: Assignment; tutor?: Tutor } | null
  >(null);

  const [editingAssignment, setEditingAssignment] = useState<Assignment | null>(null);
  const [pendingSupport, setPendingSupport] = useState<PendingAssignmentModal | null>(null);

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
      if (w.assignmentIds && w.assignmentIds.length > 0) {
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
        const schoolMatches = `${s.id} ${s.name} ${s.government} ${s.grades} ${s.educationOwner}`
          .toLowerCase()
          .includes(search);
        const tutorMatches = sAsg.some((a) => {
          const t = tutorMap.get(a.tutorId);
          return t && `${t.id} ${t.name}`.toLowerCase().includes(search);
        });
        if (!schoolMatches && !tutorMatches) return false;
      }
      return true;
    });
  }, [schools, langFilter, sessionFilter, coverageFilter, assignmentsBySchool, globalSearch, tutorMap]);

  const selectedSchool = selectedSchoolId ? schoolMap.get(selectedSchoolId) ?? null : null;
  const selectedIndex = selectedSchool
    ? filteredSchools.findIndex((s) => s.id === selectedSchool.id)
    : -1;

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
      | { type: 'school-overview'; schoolId: string }
      | undefined;

    if (!dragData || !dropData) return;

    // 1. Dropped back to Tutor Pool -> unassign
    if (dropData.type === 'pool') {
      if (dragData.type === 'assignment') {
        onRemoveAssignment(dragData.assignment.id);
      }
      return;
    }

    // 2. Dropped directly onto a School Overview card -> open AssignmentModal to pick Main/Support & days
    if (dropData.type === 'school-overview') {
      const { schoolId } = dropData;
      if (dragData.type === 'pool-tutor') {
        setPendingSupport({ kind: 'new', tutorId: dragData.tutorId, schoolId, initialRole: 'Main' });
      } else if (dragData.type === 'assignment') {
        const asg = dragData.assignment;
        if (asg.schoolId === schoolId) return;
        setPendingSupport({
          kind: 'move',
          assignment: asg,
          targetSchoolId: schoolId,
          initialRole: asg.role,
        });
      }
      return;
    }

    // 3. Dropped on a school Main/Support zone inside School Detail View
    if (dropData.type === 'school-zone') {
      const { schoolId, role } = dropData;

      if (dragData.type === 'pool-tutor') {
        setPendingSupport({ kind: 'new', tutorId: dragData.tutorId, schoolId, initialRole: role });
      } else if (dragData.type === 'assignment') {
        const asg = dragData.assignment;
        if (asg.schoolId === schoolId && asg.role === role) return;
        setPendingSupport({
          kind: 'move',
          assignment: asg,
          targetSchoolId: schoolId,
          initialRole: role,
        });
      }
    }
  };

  const handleFocusWarning = (w: BoardWarning) => {
    const resolvedSchoolId =
      w.schoolId ??
      (w.assignmentIds?.[0] ? assignments.find((a) => a.id === w.assignmentIds![0])?.schoolId : undefined);

    setHighlightedSchoolId(resolvedSchoolId ?? null);
    setHighlightedTutorId(w.tutorId ?? null);

    if (resolvedSchoolId) {
      setSelectedSchoolId(resolvedSchoolId);
    } else if (w.tutorId && isPoolCollapsed) {
      setIsPoolCollapsed(false);
    }
  };

  const handleQuickAssign = (tutor: Tutor, role: AssignmentRole) => {
    if (!selectedSchool) return;
    setPendingSupport({
      kind: 'new',
      tutorId: tutor.id,
      schoolId: selectedSchool.id,
      initialRole: role,
    });
  };

  const getOtherAssignmentsForTutor = (tutorId: string, excludeAssignmentId?: string) =>
    assignments
      .filter((a) => a.tutorId === tutorId && a.id !== excludeAssignmentId)
      .map((a) => ({
        schoolName: schoolMap.get(a.schoolId)?.name ?? a.schoolId,
        role: a.role,
        datesLabel: formatAssignmentDates(a),
      }));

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
        {/* Left Sidebar: Collapsible Tutor Pool */}
        <TutorPool
          tutors={tutors}
          assignments={assignments}
          warnings={warnings}
          globalSearch={globalSearch}
          highlightedTutorId={highlightedTutorId}
          onSelectTutor={(tid) => setHighlightedTutorId((prev) => (prev === tid ? null : tid))}
          isCollapsed={isPoolCollapsed}
          onToggleCollapse={() => setIsPoolCollapsed((v) => !v)}
        />

        {/* Center: Schools Overview or School Detailed View */}
        <section className="flex flex-1 flex-col min-w-0 min-h-0 bg-[#F8FAFC] overflow-hidden">
          {/* Board Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 shrink-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {isPoolCollapsed && (
                <button
                  type="button"
                  onClick={() => setIsPoolCollapsed(false)}
                  title="Expand Tutor Pool"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-[#1F2A55] hover:border-[#056FEC] hover:bg-blue-50 hover:text-[#056FEC] transition"
                >
                  <PanelLeftOpen className="h-3.5 w-3.5 text-[#056FEC]" />
                  Tutor Pool ({tutors.length})
                </button>
              )}

              {selectedSchool ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedSchoolId(null)}
                    className="font-semibold text-slate-500 hover:text-[#056FEC] transition"
                  >
                    Schools Overview
                  </button>
                  <span className="text-slate-300">/</span>
                  <span className="font-bold text-[#1F2A55] truncate max-w-[240px] sm:max-w-md bidi-text">
                    {selectedSchool.name}
                  </span>
                </div>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#1F2A55] mr-1">
                    <Building2 className="h-3.5 w-3.5 text-[#056FEC]" />
                    Schools ({filteredSchools.length}/{schools.length})
                  </span>
                  <select
                    value={langFilter}
                    onChange={(e) => setLangFilter(e.target.value as 'ALL' | SchoolLanguage)}
                    aria-label="Filter schools by language"
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
                  >
                    <option value="ALL">All Languages</option>
                    <option value="English">English</option>
                    <option value="Arabic">Arabic</option>
                  </select>
                  <select
                    value={sessionFilter}
                    onChange={(e) => setSessionFilter(e.target.value as 'ALL' | SessionStatus)}
                    aria-label="Filter schools by online or offline"
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
                  >
                    <option value="ALL">Online & Offline</option>
                    <option value="Offline">Offline</option>
                    <option value="Online">Online</option>
                  </select>
                  <select
                    value={coverageFilter}
                    onChange={(e) => setCoverageFilter(e.target.value as 'ALL' | 'short' | 'covered')}
                    aria-label="Filter schools by coverage"
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
                  >
                    <option value="ALL">All Coverage</option>
                    <option value="short">Short / Needs Tutors</option>
                    <option value="covered">Covered</option>
                  </select>
                </>
              )}
            </div>

            {!selectedSchool && (
              <span className="hidden sm:inline text-[11px] font-medium text-slate-400">
                Click any school card to manage tutors & details
              </span>
            )}
          </div>

          {/* Main Area: Either School Detailed View OR Schools Overview Grid */}
          {selectedSchool ? (
            <SchoolDetailView
              key={selectedSchool.id}
              school={selectedSchool}
              assignments={assignmentsBySchool.get(selectedSchool.id) ?? []}
              tutors={tutors}
              tutorMap={tutorMap}
              warnings={warningsBySchool.get(selectedSchool.id) ?? []}
              highlightedTutorId={highlightedTutorId}
              globalSearch={globalSearch}
              hasPrev={selectedIndex > 0}
              hasNext={selectedIndex >= 0 && selectedIndex < filteredSchools.length - 1}
              onPrev={() => {
                if (selectedIndex > 0) setSelectedSchoolId(filteredSchools[selectedIndex - 1].id);
              }}
              onNext={() => {
                if (selectedIndex >= 0 && selectedIndex < filteredSchools.length - 1) {
                  setSelectedSchoolId(filteredSchools[selectedIndex + 1].id);
                }
              }}
              onBack={() => setSelectedSchoolId(null)}
              onClickAssignment={(a) => setEditingAssignment(a)}
              onQuickAssign={handleQuickAssign}
              onUpdateSchool={onUpdateSchool}
              onApplySchoolMode={onApplySchoolMode}
            />
          ) : (
            <div
              className={`flex-1 overflow-y-auto overflow-x-hidden p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 ${
                isPoolCollapsed
                  ? 'lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'
                  : 'lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
              } auto-rows-max`}
            >
              {filteredSchools.length === 0 ? (
                <div className="col-span-full flex w-full items-center justify-center py-16 text-sm text-[#85A5B9]">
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
                      isHighlighted={isHi}
                      globalSearch={globalSearch}
                      onSelectSchool={(id) => setSelectedSchoolId(id)}
                    />
                  );
                })
              )}
            </div>
          )}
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
              {activeDrag.tutor && <LanguageBadge language={activeDrag.tutor.language} compact />}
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
          otherAssignments={getOtherAssignmentsForTutor(editingAssignment.tutorId, editingAssignment.id)}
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

      {/* New / Move Assignment Modal */}
      {pendingSupport && pendingTutor && pendingSchool && (
        <AssignmentModal
          title={
            pendingSupport.kind === 'move'
              ? 'Move Tutor Assignment'
              : pendingSupport.initialRole === 'Support'
              ? 'Assign Support Tutor'
              : 'Assign Main Tutor'
          }
          tutor={pendingTutor}
          school={pendingSchool}
          otherAssignments={getOtherAssignmentsForTutor(
            pendingTutor.id,
            pendingSupport.kind === 'move' ? pendingSupport.assignment.id : undefined
          )}
          initialRole={pendingSupport.initialRole}
          initialDates={pendingSupport.kind === 'move' ? pendingSupport.assignment.dates : []}
          initialNote={pendingSupport.kind === 'move' ? pendingSupport.assignment.note : ''}
          initialGroupId={pendingSupport.kind === 'move' ? pendingSupport.assignment.groupId : undefined}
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
              onMoveAssignment(
                pendingSupport.assignment.id,
                pendingSupport.targetSchoolId,
                data.role,
                data.dates
              );
              if (
                data.note !== pendingSupport.assignment.note ||
                data.groupId !== pendingSupport.assignment.groupId
              ) {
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
