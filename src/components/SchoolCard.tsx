import React from 'react';
import { useDroppable } from '@dnd-kit/core';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Globe,
  Layers,
  MapPin,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Assignment, BoardWarning, School, Tutor } from '../types';
import { LanguageBadge, SessionBadge } from './Badges';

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
  const supportAssignments = assignments.filter((a) => a.role === 'Support');
  const mainCount = mainAssignments.length;
  const supportCount = supportAssignments.length;
  const totalAssigned = assignments.length;
  const needed = school.neededTutors;
  const isShort = needed > 0 ? mainCount < needed : mainCount === 0;
  const isOverStaffed = needed > 0 && totalAssigned > needed && !isShort;

  const errorCount = warnings.filter((w) => w.severity === 'error').length;
  const warnCount = warnings.filter((w) => w.severity === 'warning').length;

  const coveragePct =
    needed > 0 ? Math.min(100, Math.round((mainCount / needed) * 100)) : mainCount > 0 ? 100 : 0;

  const statusMeta =
    errorCount > 0
      ? {
          label: mainCount === 0 ? 'Needs Attention' : `${errorCount} Error${errorCount > 1 ? 's' : ''}`,
          pillClass: 'border-[#FFD1D1] bg-[#FFD1D1]/60 text-[#AA1818]',
          barColor: 'bg-[#DE1F1F]',
          topAccent: 'bg-[#DE1F1F]',
          Icon: AlertCircle,
        }
      : isShort
      ? {
          label: `Short (${mainCount}/${needed})`,
          pillClass: 'border-[#FFBB1C]/60 bg-[#FCF9E5] text-[#B4810B]',
          barColor: 'bg-[#FF7F1C]',
          topAccent: 'bg-[#FF7F1C]',
          Icon: AlertTriangle,
        }
      : isOverStaffed
      ? {
          label: 'Over-staffed',
          pillClass: 'border-[#ACE0FF] bg-[#E6F3FA] text-[#043FAD]',
          barColor: 'bg-[#056FEC]',
          topAccent: 'bg-[#056FEC]',
          Icon: CheckCircle2,
        }
      : {
          label: 'Covered',
          pillClass: 'border-[#BCECCA] bg-[#BCECCA]/55 text-[#0A852D]',
          barColor: 'bg-[#0EAA3A]',
          topAccent: 'bg-[#0EAA3A]',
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
      className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-white text-left transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#056FEC] ${
        isOver
          ? 'border-2 border-dashed border-[#056FEC] bg-[#E6F3FA]/50 ring-2 ring-[#5CC9FF] shadow-lg'
          : isHighlighted
          ? 'border-[#056FEC] ring-2 ring-[#5CC9FF] shadow-md'
          : 'border-[#B1D1E6]/85 shadow-[0_2px_10px_rgba(31,42,85,0.04)] hover:-translate-y-0.5 hover:border-[#056FEC] hover:shadow-[0_10px_24px_rgba(5,111,236,0.11)]'
      }`}
    >
      {/* Subtle top status indicator bar */}
      <div className={`h-1 w-full ${statusMeta.topAccent} opacity-85`} />

      <div className="flex flex-1 flex-col p-4 space-y-3.5">
        {/* Header: School name + Status indicator */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 mb-1">
              <span className="font-mono text-[10px] font-semibold text-[#85A5B9]">{school.id}</span>
              <span
                className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                  school.status === 'Covered'
                    ? 'bg-[#BCECCA]/40 text-[#0A852D]'
                    : 'bg-[#E6EDF1] text-[#597587]'
                }`}
              >
                {school.status}
              </span>
            </div>
            <h3
              className="line-clamp-2 text-[15px] font-bold leading-snug text-[#1F2A55] group-hover:text-[#043FAD] transition-colors bidi-text"
              dir="auto"
              title={school.name}
            >
              {school.name}
            </h3>
          </div>

          <span
            className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${statusMeta.pillClass}`}
          >
            <StatusIcon className="h-3 w-3 shrink-0" />
            {statusMeta.label}
          </span>
        </div>

        {/* Badges row: Language + Online/Offline + Groups */}
        <div className="flex flex-wrap items-center gap-1.5">
          <LanguageBadge language={school.language} />
          <SessionBadge status={school.sessionStatus} />
          {school.groups && school.groups.length > 1 && (
            <span className="inline-flex items-center gap-1 rounded-md border border-[#ACE0FF] bg-[#E6F3FA] px-2 py-0.5 text-[11px] font-semibold text-[#043FAD]">
              <Layers className="h-3 w-3" />
              {school.groups.length} groups
            </span>
          )}
        </div>

        {/* Key Info Grid */}
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E6EDF1] bg-[#F7FAFF] p-2.5 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white border border-[#E6EDF1] text-[#056FEC]">
              <MapPin className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-medium text-[#85A5B9]">Location</div>
              <div className="truncate font-semibold text-[#1F2A55] bidi-text" title={school.government || '—'}>
                {school.government || '—'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white border border-[#E6EDF1] text-[#056FEC]">
              <Users className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-medium text-[#85A5B9]">Students</div>
              <div className="truncate font-semibold text-[#1F2A55]">
                {school.numStudents > 0 ? school.numStudents.toLocaleString() : '—'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white border border-[#E6EDF1] text-[#056FEC]">
              <UserCheck className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-medium text-[#85A5B9]">Assigned Tutors</div>
              <div className="truncate font-semibold text-[#1F2A55]">
                {totalAssigned} {totalAssigned === 1 ? 'tutor' : 'tutors'}
                {supportCount > 0 ? ` (${mainCount}M · ${supportCount}S)` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white border border-[#E6EDF1] text-[#056FEC]">
              <Globe className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-medium text-[#85A5B9]">Language</div>
              <div className="truncate font-semibold text-[#1F2A55]">{school.language}</div>
            </div>
          </div>
        </div>

        {/* Assignment Progress */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#597587]">Main Tutor Coverage</span>
            <span className="font-bold text-[#1F2A55]">
              {mainCount} / {needed} Main
              {supportCount > 0 && <span className="text-[#C76316]"> + {supportCount} Support</span>}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E6EDF1]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${statusMeta.barColor}`}
              style={{ width: `${coveragePct}%` }}
            />
          </div>
        </div>

        {/* Matching tutor search pill if global search matched an assigned tutor */}
        {matchedTutorNames.length > 0 && (
          <div className="rounded-lg border border-[#FFD700] bg-[#FFFCEB] px-2.5 py-1 text-[11px] font-semibold text-[#946800] truncate">
            Matches tutor: {matchedTutorNames.join(', ')}
          </div>
        )}

        {/* Drop hint overlay banner when dragging over overview card */}
        {isOver && (
          <div className="rounded-xl border border-dashed border-[#056FEC] bg-[#E6F3FA] px-2.5 py-1.5 text-center text-[11px] font-bold text-[#043FAD]">
            Drop tutor to assign to {school.name}
          </div>
        )}

        {/* Card Footer */}
        <div className="mt-auto flex items-center justify-between border-t border-[#E6EDF1] pt-2.5 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            {warnings.length > 0 ? (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold ${
                  errorCount > 0
                    ? 'bg-[#FFD1D1]/60 text-[#AA1818]'
                    : warnCount > 0
                    ? 'bg-[#FCF9E5] text-[#B4810B]'
                    : 'bg-[#E6F3FA] text-[#043FAD]'
                }`}
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {warnings.length} {warnings.length === 1 ? 'warning' : 'warnings'}
              </span>
            ) : (
              <span className="text-[#85A5B9] truncate">
                {school.startDate ? `Starts ${school.startDate}` : school.grades || 'Ready'}
              </span>
            )}
          </div>

          <span className="inline-flex items-center gap-0.5 font-bold text-[#056FEC] group-hover:translate-x-0.5 transition-transform shrink-0">
            View details
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </div>
  );
};
