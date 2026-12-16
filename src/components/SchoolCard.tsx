import React from 'react';
import { useDroppable } from '@dnd-kit/core';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  MapPin,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Assignment, BoardWarning, School, Tutor } from '../types';
import { LanguageBadge } from './Badges';

interface SchoolCardProps {
  school: School;
  assignments: Assignment[];
  tutorMap: Map<string, Tutor>;
  warnings: BoardWarning[];
  isHighlighted: boolean;
  globalSearch: string;
  onSelectSchool: (schoolId: string) => void;
}

export const SchoolCard: React.FC<SchoolCardProps> = ({
  school,
  assignments,
  tutorMap,
  warnings,
  isHighlighted,
  globalSearch,
  onSelectSchool,
}) => {
  const { setNodeRef, isOver } = useDroppable({
    id: `overview-drop:${school.id}`,
    data: { type: 'school-overview', schoolId: school.id },
  });

  const mainAssignments = assignments.filter((a) => a.role === 'Main');
  const mainCount = mainAssignments.length;
  const specificMainDates = mainAssignments.flatMap((a) => a.dates);
  const supportCount = assignments.filter((a) => a.role === 'Support').length;
  const totalAssigned = assignments.length;
  const needed = school.neededTutors;
  const isShort = needed > 0 ? mainCount < needed : mainCount === 0;
  const isOverStaffed = needed > 0 && totalAssigned > needed && !isShort;

  const errorCount = warnings.filter((w) => w.severity === 'error').length;

  const coveragePct =
    needed > 0 ? Math.min(100, Math.round((mainCount / needed) * 100)) : mainCount > 0 ? 100 : 0;

  const statusMeta =
    errorCount > 0
      ? {
          label: mainCount === 0 ? 'Needs Attention' : `${errorCount} Error${errorCount > 1 ? 's' : ''}`,
          pillClass: 'border-rose-200 bg-rose-50 text-rose-700',
          barColor: 'bg-rose-500',
          Icon: AlertCircle,
        }
      : isShort
      ? {
          label: `Short ${mainCount}/${needed}`,
          pillClass: 'border-amber-200 bg-amber-50 text-amber-700',
          barColor: 'bg-amber-400',
          Icon: AlertTriangle,
        }
      : isOverStaffed
      ? {
          label: 'Over-staffed',
          pillClass: 'border-blue-200 bg-blue-50 text-[#043FAD]',
          barColor: 'bg-[#056FEC]',
          Icon: CheckCircle2,
        }
      : {
          label: 'Covered',
          pillClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
          barColor: 'bg-emerald-500',
          Icon: CheckCircle2,
        };

  const StatusIcon = statusMeta.Icon;

  const searchLower = globalSearch.trim().toLowerCase();
  const matchedTutorNames =
    searchLower.length > 1
      ? assignments
          .map((a) => tutorMap.get(a.tutorId))
          .filter((t): t is Tutor => Boolean(t && `${t.id} ${t.name}`.toLowerCase().includes(searchLower)))
          .map((t) => t.name)
      : [];

  return (
    <div
      ref={setNodeRef}
      id={`school-card-${school.id}`}
      role="button"
      tabIndex={0}
      onClick={() => onSelectSchool(school.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectSchool(school.id);
        }
      }}
      className={`group relative flex flex-col overflow-hidden rounded-xl border bg-white text-left transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#056FEC] ${
        isOver
          ? 'border-2 border-dashed border-[#056FEC] bg-blue-50/50 ring-2 ring-blue-200 shadow-md'
          : isHighlighted
          ? 'border-[#056FEC] ring-2 ring-blue-200 shadow-md'
          : 'border-slate-200 shadow-[0_1px_4px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:border-[#056FEC] hover:shadow-[0_6px_16px_rgba(5,111,236,0.08)]'
      }`}
    >
      <div className="flex flex-1 flex-col p-3 space-y-2">
        {/* Row 1: Name + Status Pill */}
        <div className="flex items-start justify-between gap-2">
          <h3
            className="min-w-0 flex-1 truncate text-sm font-bold text-[#1F2A55] group-hover:text-[#056FEC] transition-colors bidi-text"
            dir="auto"
            title={school.name}
          >
            {school.name}
          </h3>
          <span
            className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusMeta.pillClass}`}
          >
            <StatusIcon className="h-2.5 w-2.5 shrink-0" />
            {statusMeta.label}
          </span>
        </div>

        {/* Row 2: Essential compact info (Language, Location, Students, Assigned Tutors) */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600">
          <LanguageBadge language={school.language} compact />
          <span className="inline-flex items-center gap-1 min-w-0 max-w-[120px]">
            <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
            <span className="truncate bidi-text" title={school.government || '—'}>
              {school.government || '—'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 shrink-0" title="Students">
            <Users className="h-3 w-3 text-slate-400" />
            {school.numStudents > 0 ? school.numStudents.toLocaleString() : '—'}
          </span>
          <span className="inline-flex items-center gap-1 shrink-0 font-semibold text-[#1F2A55]" title="Assigned tutors">
            <UserCheck className="h-3 w-3 text-slate-400" />
            {totalAssigned}
          </span>
        </div>

        {/* Row 3: Slim assignment progress + open cue */}
        <div className="pt-0.5 space-y-1.5">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-300 ${statusMeta.barColor}`}
              style={{ width: `${coveragePct}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[10px]">
            <span className="font-semibold text-slate-500 truncate pr-2">
              {mainCount}/{needed} Main
              {specificMainDates.length > 0 && (
                <span className="text-[#043FAD]"> ({specificMainDates.slice(0, 2).join(', ')}{specificMainDates.length > 2 ? '…' : ''})</span>
              )}
              {supportCount > 0 && <span className="text-slate-600"> · +{supportCount} Supp</span>}
            </span>
            <span className="inline-flex items-center gap-0.5 font-semibold text-slate-500 group-hover:text-[#056FEC] group-hover:translate-x-0.5 transition-all">
              Open
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
        </div>

        {matchedTutorNames.length > 0 && (
          <div className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#043FAD] truncate">
            Match: {matchedTutorNames.join(', ')}
          </div>
        )}

        {isOver && (
          <div className="rounded-lg border border-dashed border-[#056FEC] bg-blue-50 px-2 py-1 text-center text-[10px] font-bold text-[#043FAD]">
            Drop tutor to assign
          </div>
        )}
      </div>
    </div>
  );
};
