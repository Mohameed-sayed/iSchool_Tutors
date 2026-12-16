import React, { useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
import type { Assignment, AssignmentRole, School, Tutor, Weekday } from '../types';
import { getAssignmentCoverage } from '../utils/warnings';
import { LanguageBadge } from './Badges';

interface CalendarWeekViewProps {
  tutors: Tutor[];
  schools: School[];
  assignments: Assignment[];
  globalSearch: string;
  onAddAssignment: (a: Omit<Assignment, 'id'>) => void;
  onUpdateAssignment: (id: string, patch: Partial<Assignment>) => void;
  onMoveAssignment: (id: string, targetSchoolId: string, role?: 'Main' | 'Support', dates?: string[]) => void;
  onRemoveAssignment: (id: string) => void;
}

const JS_DAY_TO_WD: Weekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SCHOOL_WEEKDAYS: Weekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'];

function getSaturdayOfWeek(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00`);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToSat = (day + 1) % 7; // Sat->0, Sun->1, Mon->2...
  d.setDate(d.getDate() - diffToSat);
  return d.toISOString().slice(0, 10);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function assignmentAppliesOnDay(a: Assignment, isoDate: string, weekday: Weekday): boolean {
  const cov = getAssignmentCoverage(a);
  if (cov.isAllWeek) {
    return SCHOOL_WEEKDAYS.includes(weekday);
  }
  if (cov.isoDates.has(isoDate)) return true;
  // Recurring weekday only if assignment has weekday tokens
  const hasWeekdayToken = a.dates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d));
  if (hasWeekdayToken && cov.weekdays.has(weekday)) return true;
  return false;
}

const DraggableCalendarPill: React.FC<{
  assignment: Assignment;
  school: School | undefined;
  tutorId: string;
  dateIso: string;
  weekday: Weekday;
  isConflict: boolean;
}> = ({ assignment, school, tutorId, dateIso, weekday, isConflict }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `cal:${assignment.id}:${dateIso}`,
    data: { type: 'cal-pill', assignment, tutorId, dateIso, weekday },
  });

  const isSupport = assignment.role === 'Support';

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      title={`Drag onto a school above to move ${tutorId} on ${dateIso}`}
      className={`rounded-lg px-1.5 py-1 text-[10px] font-bold cursor-grab active:cursor-grabbing truncate transition select-none ${
        isDragging ? 'opacity-40' : ''
      } ${
        isConflict
          ? 'border border-[#DE1F1F] bg-[#FFD1D1]/50 text-[#AA1818]'
          : isSupport
          ? 'border border-dashed border-[#FF7F1C] bg-[#FFF5EB] text-[#C76316]'
          : 'border border-[#ACE0FF] bg-[#E6F3FA] text-[#043FAD]'
      }`}
    >
      <span className="bidi-text">{school?.name ?? assignment.schoolId}</span>
      <span className="ml-1 opacity-70">({isSupport ? 'S' : 'M'})</span>
    </div>
  );
};

const DroppableSchoolTarget: React.FC<{ school: School }> = ({ school }) => {
  const { setNodeRef, isOver } = useDroppable({
    id: `cal-school:${school.id}`,
    data: { type: 'cal-school', schoolId: school.id },
  });

  return (
    <div
      ref={setNodeRef}
      className={`shrink-0 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition max-w-[190px] truncate ${
        isOver
          ? 'border-[#056FEC] bg-[#056FEC] text-white shadow-sm scale-105'
          : 'border-[#B1D1E6] bg-white text-[#1F2A55] hover:border-[#056FEC] hover:bg-[#E6F3FA]'
      }`}
      title={`Drop here to move tutor to ${school.name}`}
    >
      <span className="bidi-text">{school.name}</span>
    </div>
  );
};

export const CalendarWeekView: React.FC<CalendarWeekViewProps> = ({
  tutors,
  schools,
  assignments,
  globalSearch,
  onAddAssignment,
  onUpdateAssignment,
  onMoveAssignment,
  onRemoveAssignment,
}) => {
  // Default to week of Sep 20, 2026 so imported September sessions & support dates are immediately visible
  const [weekStart, setWeekStart] = useState<string>(() => getSaturdayOfWeek('2026-09-20'));
  const [search, setSearch] = useState('');
  const [onlyAssigned, setOnlyAssigned] = useState(true);
  const [activeDragLabel, setActiveDragLabel] = useState<string | null>(null);

  const [pendingMainMove, setPendingMainMove] = useState<{
    assignment: Assignment;
    targetSchoolId: string;
    dateIso: string;
    weekday: Weekday;
  } | null>(null);

  const [quickAssignCell, setQuickAssignCell] = useState<{
    tutor: Tutor;
    dateIso: string;
  } | null>(null);
  const [quickSchoolId, setQuickSchoolId] = useState<string>(schools[0]?.id ?? '');
  const [quickRole, setQuickRole] = useState<AssignmentRole>('Main');

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const schoolMap = useMemo(() => new Map(schools.map((s) => [s.id, s])), [schools]);
  const tutorMap = useMemo(() => new Map(tutors.map((t) => [t.id, t])), [tutors]);

  const weekDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const iso = addDays(weekStart, i);
      const d = new Date(`${iso}T12:00:00`);
      const wd = JS_DAY_TO_WD[d.getDay()];
      return { iso, wd, label: `${wd} ${iso.slice(5)}` };
    });
  }, [weekStart]);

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

  const visibleTutors = useMemo(() => {
    return tutors.filter((t) => {
      const tAsg = asgByTutor.get(t.id) ?? [];
      if (onlyAssigned && tAsg.length === 0) return false;
      if (effectiveSearch) {
        const hay = `${t.id} ${t.name} ${t.notes}`.toLowerCase();
        if (!hay.includes(effectiveSearch)) return false;
      }
      return true;
    });
  }, [tutors, asgByTutor, onlyAssigned, effectiveSearch]);

  const handleDragStart = (e: DragStartEvent) => {
    const data = e.active.data.current as
      | { type: 'cal-pill'; assignment: Assignment; tutorId: string; dateIso: string }
      | undefined;
    if (data?.type === 'cal-pill') {
      const t = tutorMap.get(data.tutorId);
      setActiveDragLabel(`${t?.name ?? data.tutorId} (${data.dateIso})`);
    }
  };

  const handleDragEnd = (e: DragEndEvent) => {
    setActiveDragLabel(null);
    const { active, over } = e;
    if (!over) return;

    const drag = active.data.current as
      | { type: 'cal-pill'; assignment: Assignment; tutorId: string; dateIso: string; weekday: Weekday }
      | undefined;
    const drop = over.data.current as { type: 'cal-school'; schoolId: string } | undefined;

    if (!drag || !drop || drag.assignment.schoolId === drop.schoolId) return;

    const { assignment, dateIso, weekday } = drag;
    const targetSchoolId = drop.schoolId;

    if (assignment.role === 'Support') {
      // If Support has only this date, move directly; otherwise split this date off to targetSchoolId
      const exactRemaining = assignment.dates.filter((d) => d !== dateIso && d !== weekday);
      if (exactRemaining.length === 0) {
        onMoveAssignment(assignment.id, targetSchoolId, 'Support', [dateIso]);
      } else {
        onUpdateAssignment(assignment.id, { dates: exactRemaining });
        onAddAssignment({
          tutorId: assignment.tutorId,
          schoolId: targetSchoolId,
          role: 'Support',
          dates: [dateIso],
          note: `Moved from ${schoolMap.get(assignment.schoolId)?.name ?? ''} (${dateIso})`,
        });
      }
    } else {
      // Main assignment: offer 1-click choice between moving this single day vs moving entire Main assignment
      setPendingMainMove({ assignment, targetSchoolId, dateIso, weekday });
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex flex-1 flex-col min-h-0 bg-white">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#B1D1E6] px-5 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-[#056FEC]" />
              <h2 className="text-sm font-bold text-[#1F2A55]">Week Schedule</h2>
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setWeekStart(addDays(weekStart, -7))}
                className="rounded-lg p-1 text-[#597587] hover:bg-white hover:text-[#056FEC]"
                title="Previous week"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="date"
                value={weekStart}
                onChange={(e) => e.target.value && setWeekStart(getSaturdayOfWeek(e.target.value))}
                className="bg-transparent px-1.5 py-0.5 font-bold text-[#1F2A55]"
              />
              <button
                type="button"
                onClick={() => setWeekStart(addDays(weekStart, 7))}
                className="rounded-lg p-1 text-[#597587] hover:bg-white hover:text-[#056FEC]"
                title="Next week"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setWeekStart(getSaturdayOfWeek('2026-09-20'))}
              className="rounded-xl border border-[#B1D1E6] bg-white px-2.5 py-1 text-xs font-semibold text-[#1F2A55] hover:bg-[#E6F3FA]"
            >
              Sep 2026 Start
            </button>
            <button
              type="button"
              onClick={() => setWeekStart(getSaturdayOfWeek(new Date().toISOString().slice(0, 10)))}
              className="rounded-xl border border-[#B1D1E6] bg-white px-2.5 py-1 text-xs font-semibold text-[#1F2A55] hover:bg-[#E6F3FA]"
            >
              This Week
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#85A5B9]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter tutors..."
                className="w-44 rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] py-1.5 pl-8 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
              />
            </div>

            <label className="inline-flex items-center gap-1.5 font-semibold text-[#1F2A55] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyAssigned}
                onChange={(e) => setOnlyAssigned(e.target.checked)}
              />
              Assigned tutors only
            </label>
          </div>
        </div>

        {/* Schools Drop Strip for dragging day pills to another school */}
        <div className="border-b border-[#ACE0FF] bg-[#E6F3FA]/60 px-5 py-2">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="font-bold text-[#043FAD]">
              Drag any day assignment onto a school below to move the tutor for that day:
            </span>
            <div className="flex items-center gap-3 text-[10px] font-bold">
              <span className="inline-flex items-center gap-1 text-[#043FAD]">
                <span className="h-2.5 w-2.5 rounded border border-[#ACE0FF] bg-[#E6F3FA]" /> Main (M)
              </span>
              <span className="inline-flex items-center gap-1 text-[#C76316]">
                <span className="h-2.5 w-2.5 rounded border border-dashed border-[#FF7F1C] bg-[#FFF5EB]" /> Support (S)
              </span>
              <span className="inline-flex items-center gap-1 text-[#AA1818]">
                <span className="h-2.5 w-2.5 rounded border border-[#DE1F1F] bg-[#FFD1D1]" /> Overlap
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {schools.map((s) => (
              <DroppableSchoolTarget key={s.id} school={s} />
            ))}
          </div>
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#F7FAFF] border-b border-[#B1D1E6] text-[11px] font-bold text-[#597587]">
              <tr>
                <th className="sticky left-0 z-20 bg-[#F7FAFF] border-r border-[#B1D1E6] px-4 py-2.5 min-w-[210px]">
                  Tutor ({visibleTutors.length})
                </th>
                {weekDays.map((wd) => (
                  <th key={wd.iso} className="px-2.5 py-2.5 min-w-[140px] border-r border-[#E6EDF1] text-center">
                    {wd.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6EDF1]">
              {visibleTutors.map((tutor) => {
                const tAsg = asgByTutor.get(tutor.id) ?? [];
                return (
                  <tr key={tutor.id} className="hover:bg-[#F7FAFF]">
                    <td className="sticky left-0 z-10 bg-white border-r border-[#B1D1E6] px-4 py-2 align-top">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-semibold text-[#597587]">{tutor.id}</span>
                        <LanguageBadge language={tutor.language} compact />
                        {tutor.status === 'out' && (
                          <span className="rounded bg-[#FFD1D1] px-1 text-[9px] font-bold text-[#AA1818]">OUT</span>
                        )}
                      </div>
                      <div className="font-bold text-[#1F2A55] mt-0.5 bidi-text truncate max-w-[180px]" dir="auto">
                        {tutor.name}
                      </div>
                    </td>

                    {weekDays.map((wd) => {
                      const dayAsg = tAsg.filter((a) => assignmentAppliesOnDay(a, wd.iso, wd.wd));
                      const uniqueSchools = new Set(dayAsg.map((a) => a.schoolId));
                      const isConflict = uniqueSchools.size > 1;

                      return (
                        <td
                          key={wd.iso}
                          className={`group relative px-1.5 py-1.5 align-top border-r border-[#E6EDF1] min-h-[52px] ${
                            isConflict ? 'bg-[#FFD1D1]/25' : ''
                          }`}
                        >
                          <div className="space-y-1">
                            {dayAsg.map((a) => (
                              <DraggableCalendarPill
                                key={`${a.id}-${wd.iso}`}
                                assignment={a}
                                school={schoolMap.get(a.schoolId)}
                                tutorId={tutor.id}
                                dateIso={wd.iso}
                                weekday={wd.wd}
                                isConflict={isConflict}
                              />
                            ))}
                          </div>
                          {isConflict && (
                            <div className="mt-1 flex items-center gap-1 text-[9px] font-bold text-[#DE1F1F]">
                              <AlertTriangle className="h-2.5 w-2.5" /> Double-booked
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setQuickAssignCell({ tutor, dateIso: wd.iso });
                              setQuickRole('Main');
                              if (!quickSchoolId && schools[0]) setQuickSchoolId(schools[0].id);
                            }}
                            title={`Assign ${tutor.name} on ${wd.iso}`}
                            className="mt-1 opacity-0 group-hover:opacity-100 inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-[#85A5B9] hover:bg-[#E6F3FA] hover:text-[#056FEC] transition"
                          >
                            <Plus className="h-2.5 w-2.5" /> Add
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <DragOverlay>
        {activeDragLabel && (
          <div className="rounded-lg border-2 border-indigo-500 bg-white px-3 py-1.5 text-xs font-bold text-indigo-800 shadow-lg">
            {activeDragLabel}
          </div>
        )}
      </DragOverlay>

      {/* Main Move Choice Modal */}
      {pendingMainMove && (() => {
        const { assignment, targetSchoolId, dateIso, weekday } = pendingMainMove;
        const cov = getAssignmentCoverage(assignment);
        const remainingDates = cov.isAllWeek
          ? SCHOOL_WEEKDAYS.filter((w) => w !== weekday)
          : assignment.dates.filter((d) => d !== dateIso && d !== weekday);
        const canSplit = cov.isAllWeek || remainingDates.length > 0;
        const splitMain = (nextRole: AssignmentRole) => {
          onUpdateAssignment(assignment.id, { dates: remainingDates });
          onAddAssignment({
            tutorId: assignment.tutorId,
            schoolId: targetSchoolId,
            role: nextRole,
            dates: [dateIso],
            note: nextRole === 'Main' ? '' : `Assigned for ${dateIso}`,
          });
          setPendingMainMove(null);
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900">Move Tutor Assignment</h3>
              <p className="text-slate-600">
                Move <span className="font-semibold text-slate-900">{tutorMap.get(assignment.tutorId)?.name}</span>{' '}
                to <span className="font-semibold text-indigo-700">{schoolMap.get(targetSchoolId)?.name}</span>:
              </p>
              <div className="space-y-2 pt-1">
                {canSplit ? (
                  <>
                    <button
                      type="button"
                      onClick={() => splitMain('Main')}
                      className="w-full rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2.5 text-left font-semibold text-blue-900 hover:bg-blue-100"
                    >
                      Move for {dateIso} only as Main (keep {cov.isAllWeek ? 'rest of week' : remainingDates.join(', ')})
                    </button>
                    <button
                      type="button"
                      onClick={() => splitMain('Support')}
                      className="w-full rounded-xl border border-violet-300 bg-violet-50 px-3.5 py-2.5 text-left font-semibold text-violet-900 hover:bg-violet-100"
                    >
                      Move for {dateIso} only as Support (keep {cov.isAllWeek ? 'rest of week' : remainingDates.join(', ')})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onMoveAssignment(
                          assignment.id,
                          targetSchoolId,
                          'Main',
                          cov.isAllWeek ? [] : assignment.dates
                        );
                        setPendingMainMove(null);
                      }}
                      className="w-full rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2.5 text-left font-semibold text-indigo-900 hover:bg-indigo-100"
                    >
                      Move entire Main assignment ({cov.isAllWeek ? 'All week' : assignment.dates.join(', ')})
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onMoveAssignment(assignment.id, targetSchoolId, 'Main', [dateIso]);
                        setPendingMainMove(null);
                      }}
                      className="w-full rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2.5 text-left font-semibold text-blue-900 hover:bg-blue-100"
                    >
                      Move {dateIso} Main assignment to target school
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onMoveAssignment(assignment.id, targetSchoolId, 'Support', [dateIso]);
                        setPendingMainMove(null);
                      }}
                      className="w-full rounded-xl border border-violet-300 bg-violet-50 px-3.5 py-2.5 text-left font-semibold text-violet-900 hover:bg-violet-100"
                    >
                      Move {dateIso} as Support to target school
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onRemoveAssignment(assignment.id);
                    setPendingMainMove(null);
                  }}
                  className="w-full rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-left font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Unassign completely
                </button>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setPendingMainMove(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Quick Assign Day Modal */}
      {quickAssignCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Assign Day ({quickAssignCell.dateIso})
            </h3>
            <p className="text-slate-600 bidi-text">
              Tutor: <span className="font-semibold text-slate-900">{quickAssignCell.tutor.name}</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setQuickRole('Main')}
                className={`rounded-xl border px-3 py-1.5 font-bold transition ${
                  quickRole === 'Main'
                    ? 'border-[#056FEC] bg-blue-50 text-[#043FAD] ring-1 ring-[#056FEC]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Main (This day)
              </button>
              <button
                type="button"
                onClick={() => setQuickRole('Support')}
                className={`rounded-xl border border-dashed px-3 py-1.5 font-bold transition ${
                  quickRole === 'Support'
                    ? 'border-[#056FEC] bg-slate-100 text-[#1F2A55] ring-1 ring-[#056FEC]'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Support (This day)
              </button>
            </div>
            <select
              value={quickSchoolId}
              onChange={(e) => setQuickSchoolId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.language})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQuickAssignCell(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (quickSchoolId) {
                    onAddAssignment({
                      tutorId: quickAssignCell.tutor.id,
                      schoolId: quickSchoolId,
                      role: quickRole,
                      dates: [quickAssignCell.dateIso],
                      note: quickRole === 'Main' ? '' : `Support on ${quickAssignCell.dateIso}`,
                    });
                  }
                  setQuickAssignCell(null);
                }}
                className="rounded-lg bg-[#056FEC] px-4 py-1.5 font-semibold text-white hover:bg-[#043FAD]"
              >
                Assign
              </button>
            </div>
          </div>
        </div>
      )}
    </DndContext>
  );
};
