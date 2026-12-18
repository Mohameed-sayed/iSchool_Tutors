import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Gauge, Search } from 'lucide-react';
import type {
  BoardState,
  CapacityStatus,
  ScheduleChangeAudit,
  ScheduleException,
  SessionStatus,
  TutorSchedule,
  VacationPeriod,
} from '../types';
import { TutorScheduleEditor, type TutorWorkforceSaveResult } from './TutorScheduleEditor';
import { boardHasLocalScheduleFixture } from '../utils/localScheduleFixture';
import { recommendTutors } from '../utils/recommendationEngine';
import {
  addDays,
  buildTutorWorkforceDetail,
  buildWorkforceSnapshot,
  filterTutorRows,
  formatCapacityValue,
  formatPercentValue,
  localToday,
  saturdayOfWeek,
  schoolModeRows,
  sortTutorRows,
  weekDates,
  type WorkforceFilters,
  type WorkforceSortDir,
  type WorkforceSortKey,
} from '../utils/workforceView';

interface WorkforceDashboardProps {
  board: BoardState;
  globalSearch: string;
  loading?: boolean;
  error?: string | null;
  adminIdentity?: string;
  onSaveTutorWorkforceConfig?: (input: {
    tutorId: string;
    schedule: TutorSchedule;
    vacations: VacationPeriod[];
    exceptions: ScheduleException[];
    audit: ScheduleChangeAudit[];
  }) => void | Promise<TutorWorkforceSaveResult>;
  onMarkWorkforceTutorDirty?: (tutorId: string, dirty: boolean) => void;
  onReloadWorkforce?: () => void | Promise<void>;
  onLoadLocalScheduleFixture?: () => void;
  onRemoveLocalScheduleFixture?: () => void;
}

const KPI_HELP = {
  capacity: 'Working Capacity is the Batch 5.2 total working minutes for the selected period. UNKNOWN means the schedule is incomplete.',
  occupancy: 'Occupancy % = occupied working minutes / total working minutes. Workforce percentages use aggregated minutes, not an average of tutor percentages.',
  availability: 'Availability % = available working minutes / total working minutes. Missing schedules stay UNKNOWN and are not treated as zero.',
  unknown: 'UNKNOWN is distinct from zero capacity. Zero means the tutor is configured not to work or is fully unavailable.',
};

function statusClass(status: CapacityStatus): string {
  if (status === 'unknown') return 'bg-amber-50 text-amber-800 border-amber-200';
  if (status === 'zero') return 'bg-slate-100 text-slate-600 border-slate-200';
  return 'bg-emerald-50 text-emerald-700 border-emerald-200';
}

function EmploymentBadge({ value }: { value: string | null }) {
  if (value === 'Full Time') {
    return <span className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#043FAD]">Full Time</span>;
  }
  if (value === 'Part Time') {
    return <span className="rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-800">Part Time</span>;
  }
  return <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">Not stored</span>;
}

export const WorkforceDashboard: React.FC<WorkforceDashboardProps> = ({
  board,
  globalSearch,
  loading = false,
  error = null,
  adminIdentity = 'Admin',
  onSaveTutorWorkforceConfig,
  onMarkWorkforceTutorDirty,
  onReloadWorkforce,
  onLoadLocalScheduleFixture,
  onRemoveLocalScheduleFixture,
}) => {
  const today = localToday();
  const [weekStart, setWeekStart] = useState(() => saturdayOfWeek(today));
  const [rangeMode, setRangeMode] = useState(false);
  const [rangeStart, setRangeStart] = useState(() => saturdayOfWeek(today));
  const [rangeEnd, setRangeEnd] = useState(() => addDays(saturdayOfWeek(today), 6));
  const [search, setSearch] = useState('');
  const [employmentType, setEmploymentType] = useState('ALL');
  const [mode, setMode] = useState<'ALL' | SessionStatus>('ALL');
  const [governorate, setGovernorate] = useState('ALL');
  const [availability, setAvailability] = useState<WorkforceFilters['availability']>('ALL');
  const [conflict, setConflict] = useState<WorkforceFilters['conflict']>('ALL');
  const [sortKey, setSortKey] = useState<WorkforceSortKey>('name');
  const [sortDir, setSortDir] = useState<WorkforceSortDir>('asc');
  const [proposalSchoolId, setProposalSchoolId] = useState('');
  const [proposalDate, setProposalDate] = useState(today);
  const [proposalStart, setProposalStart] = useState('10:00');
  const [proposalEnd, setProposalEnd] = useState('11:00');
  const [proposalMode, setProposalMode] = useState<SessionStatus>('Online');
  const [selectedTutorId, setSelectedTutorId] = useState<string | null>(null);

  const period = useMemo(() => {
    if (rangeMode) {
      return { startDate: rangeStart, endDate: rangeEnd, asOfDate: today };
    }
    return { startDate: weekStart, endDate: addDays(weekStart, 6), asOfDate: today };
  }, [rangeMode, rangeStart, rangeEnd, weekStart, today]);

  const snapshot = useMemo(() => buildWorkforceSnapshot(board, period), [board, period]);
  const calendarDates = weekDates(weekStart);

  const governorates = useMemo(() => {
    const values = new Set<string>();
    for (const school of board.schools) {
      if (school.government.trim()) values.add(school.government.trim());
    }
    return [...values].sort();
  }, [board.schools]);

  const visibleRows = useMemo(() => {
    const filtered = filterTutorRows(snapshot.rows, {
      search: search || globalSearch,
      employmentType,
      mode,
      governorate,
      availability,
      conflict,
    });
    return sortTutorRows(filtered, sortKey, sortDir);
  }, [snapshot.rows, search, globalSearch, employmentType, mode, governorate, availability, conflict, sortKey, sortDir]);

  const selectedId = selectedTutorId && board.tutors.some((tutor) => tutor.id === selectedTutorId)
    ? selectedTutorId
    : visibleRows[0]?.tutorId ?? board.tutors[0]?.id ?? null;
  const detail = selectedId ? buildTutorWorkforceDetail(board, selectedId, period) : null;
  const weekDetail = selectedId
    ? buildTutorWorkforceDetail(board, selectedId, { startDate: weekStart, endDate: addDays(weekStart, 6), asOfDate: today })
    : null;
  const schools = useMemo(() => schoolModeRows(board.schools), [board.schools]);
  const localFixtureLoaded = boardHasLocalScheduleFixture(board);
  const recommendationSchoolId = proposalSchoolId || board.schools[0]?.id || '';
  const recommendations = useMemo(() => {
    if (!recommendationSchoolId) return null;
    return recommendTutors({
      proposal: {
        schoolId: recommendationSchoolId,
        deliveryMode: proposalMode,
        sessionDate: proposalDate,
        startTime: proposalStart,
        endTime: proposalEnd,
        sessionKind: 'Temporary',
      },
      tutors: board.tutors,
      schools: board.schools,
      assignments: board.assignments,
      schedules: board.schedules,
      vacations: board.vacations,
      exceptions: board.scheduleExceptions,
      asOfDate: today,
    });
  }, [board.assignments, board.scheduleExceptions, board.schedules, board.schools, board.tutors, board.vacations, proposalDate, proposalEnd, proposalMode, proposalStart, recommendationSchoolId, today]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center text-xs font-semibold text-slate-500">
        Loading workforce data...
      </div>
    );
  }

  if (error) {
    return (
      <div className="m-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
        {error}
      </div>
    );
  }

  const kpis = snapshot.kpis;
  const kpiCards = [
    { label: 'Total Tutors', value: String(kpis.totalTutors), title: 'Count of tutors on the current board.' },
    { label: 'Full-Time Tutors', value: String(kpis.fullTimeTutors), title: 'Tutors whose stored employment type is Full Time.' },
    { label: 'Part-Time Tutors', value: String(kpis.partTimeTutors), title: 'Tutors whose stored employment type is Part Time.' },
    { label: 'Available Working Capacity', value: snapshot.emptyWorkforce ? '—' : formatCapacityValue(kpis.availableWorkingMinutes, kpis.status), title: KPI_HELP.availability },
    { label: 'Occupied Working Minutes', value: snapshot.emptyWorkforce ? '—' : formatCapacityValue(kpis.occupiedWorkingMinutes, kpis.status), title: KPI_HELP.occupancy },
    { label: 'Overall Occupancy', value: snapshot.emptyWorkforce ? '—' : formatPercentValue(kpis.occupancyPercent, kpis.status), title: KPI_HELP.occupancy },
    { label: 'Overall Availability', value: snapshot.emptyWorkforce ? '—' : formatPercentValue(kpis.availabilityPercent, kpis.status), title: KPI_HELP.availability },
    { label: 'Scheduling Conflicts', value: String(kpis.conflictCount), title: 'Overlapping scheduled sessions reported by the occupancy engine.' },
    { label: 'UNKNOWN Schedules', value: String(kpis.unknownTutorCount), title: KPI_HELP.unknown },
  ];

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-auto bg-[#F8FAFC]">
      <div className="border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-[#056FEC]" />
              <h2 className="text-sm font-bold text-[#1F2A55]">Workforce Dashboard</h2>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              Period {period.startDate} to {period.endDate}
              {rangeMode ? ' (selected date range)' : ' (Saturday–Friday week)'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setWeekStart(addDays(weekStart, -7))}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
              title="Previous Saturday–Friday week"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <input
              type="date"
              value={weekStart}
              onChange={(event) => {
                const next = saturdayOfWeek(event.target.value || today);
                setWeekStart(next);
                setRangeMode(false);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
            />
            <button
              type="button"
              onClick={() => setWeekStart(addDays(weekStart, 7))}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
              title="Next Saturday–Friday week"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setRangeMode((current) => !current);
                setRangeStart(weekStart);
                setRangeEnd(addDays(weekStart, 6));
              }}
              className={`rounded-lg border px-2.5 py-1 font-semibold ${
                rangeMode ? 'border-[#056FEC] bg-blue-50 text-[#043FAD]' : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              Date range
            </button>
            {rangeMode && (
              <>
                <input
                  type="date"
                  value={rangeStart}
                  onChange={(event) => setRangeStart(event.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                />
                <input
                  type="date"
                  value={rangeEnd}
                  onChange={(event) => setRangeEnd(event.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                />
              </>
            )}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-9">
          {kpiCards.map((card) => (
            <div key={card.label} title={card.title} className="rounded-xl border border-slate-200 bg-[#F7FAFF] px-2.5 py-2">
              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{card.label}</div>
              <div className="mt-1 text-sm font-extrabold text-[#1F2A55]">{card.value}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3 px-4 py-3 sm:px-5">
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          Tutor governorate is not stored on the tutor record. Location filters use assigned school governorates when present. All tutors are eligible for Online and Offline. Mode filters still respect each school’s supported modes and recorded assignment delivery modes. Missing schedules stay UNKNOWN.
        </div>

        {(onLoadLocalScheduleFixture || onRemoveLocalScheduleFixture) && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] text-[#043FAD]">
            <p className="font-semibold">
              Local schedule fixture is session-only. It does not write tutors, schools, assignments, or schedules to Production.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {onLoadLocalScheduleFixture && (
                <button
                  type="button"
                  onClick={onLoadLocalScheduleFixture}
                  className="rounded-lg bg-[#056FEC] px-2.5 py-1 font-semibold text-white"
                >
                  Load local schedule fixture
                </button>
              )}
              {onRemoveLocalScheduleFixture && localFixtureLoaded && (
                <button
                  type="button"
                  onClick={onRemoveLocalScheduleFixture}
                  className="rounded-lg border border-blue-300 bg-white px-2.5 py-1 font-semibold"
                >
                  Remove local schedule fixture
                </button>
              )}
            </div>
            {localFixtureLoaded && (
              <p className="mt-1">Fixture records use LOCAL- IDs and stay in this browser session only.</p>
            )}
          </div>
        )}

        {snapshot.emptyWorkforce ? (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-xs font-semibold text-slate-500">
            No tutors are on the current board. Workforce metrics stay empty until tutor records exist.
          </div>
        ) : (
          <>
            {snapshot.emptyAssignments && (
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                No assignments are on the current board. Occupied minutes stay 0 when capacity is known, and UNKNOWN when schedules are missing.
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search tutor name or ID"
                  className="w-48 rounded-lg border border-slate-200 bg-white py-1 pl-7 pr-2"
                />
              </div>
              <select value={employmentType} onChange={(event) => setEmploymentType(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
                <option value="ALL">All employment</option>
                <option value="Full Time">Full Time</option>
                <option value="Part Time">Part Time</option>
              </select>
              <select value={mode} onChange={(event) => setMode(event.target.value as 'ALL' | SessionStatus)} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
                <option value="ALL">All recorded modes</option>
                <option value="Online">Online assignments</option>
                <option value="Offline">Offline assignments</option>
              </select>
              <select value={governorate} onChange={(event) => setGovernorate(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
                <option value="ALL">All governorates</option>
                {governorates.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
              <select value={availability ?? 'ALL'} onChange={(event) => setAvailability(event.target.value as WorkforceFilters['availability'])} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
                <option value="ALL">All availability</option>
                <option value="available">Has available minutes</option>
                <option value="zero">Zero capacity</option>
                <option value="unknown">UNKNOWN schedule</option>
              </select>
              <select value={conflict ?? 'ALL'} onChange={(event) => setConflict(event.target.value as WorkforceFilters['conflict'])} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
                <option value="ALL">All conflict states</option>
                <option value="with">Has conflicts</option>
                <option value="without">No conflicts</option>
              </select>
              <select value={sortKey} onChange={(event) => setSortKey(event.target.value as WorkforceSortKey)} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
                <option value="name">Sort by name</option>
                <option value="occupancy">Sort by occupancy</option>
                <option value="availability">Sort by availability</option>
                <option value="capacity">Sort by capacity</option>
                <option value="conflicts">Sort by conflicts</option>
              </select>
              <button
                type="button"
                onClick={() => setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'))}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600"
              >
                {sortDir === 'asc' ? 'Ascending' : 'Descending'}
              </button>
            </div>

            <div className="overflow-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full min-w-[980px] border-collapse text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Tutor</th>
                    <th className="px-3 py-2">Employment</th>
                    <th className="px-3 py-2">Recorded modes</th>
                    <th className="px-3 py-2">Governorate</th>
                    <th className="px-3 py-2" title={KPI_HELP.capacity}>Capacity</th>
                    <th className="px-3 py-2">Occupied</th>
                    <th className="px-3 py-2">Available</th>
                    <th className="px-3 py-2" title={KPI_HELP.occupancy}>Occupancy</th>
                    <th className="px-3 py-2" title={KPI_HELP.availability}>Availability</th>
                    <th className="px-3 py-2">Schedule</th>
                    <th className="px-3 py-2">Conflicts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-3 py-6 text-center text-slate-500">No tutors match the current filters.</td>
                    </tr>
                  ) : (
                    visibleRows.map((row) => (
                      <tr
                        key={row.tutorId}
                        onClick={() => setSelectedTutorId(row.tutorId)}
                        className={`cursor-pointer hover:bg-slate-50 ${selectedId === row.tutorId ? 'bg-blue-50/60' : ''}`}
                      >
                        <td className="px-3 py-2 font-semibold text-[#1F2A55] bidi-text">{row.name}</td>
                        <td className="px-3 py-2"><EmploymentBadge value={typeof row.employmentType === 'string' ? row.employmentType : null} /></td>
                        <td className="px-3 py-2">{row.deliveryModes.length ? row.deliveryModes.join(' + ') : 'Not stored'}</td>
                        <td className="px-3 py-2">{row.governorates.length ? row.governorates.join(', ') : 'Not stored'}</td>
                        <td className="px-3 py-2">{formatCapacityValue(row.totalWorkingMinutes, row.status)}</td>
                        <td className="px-3 py-2">{formatCapacityValue(row.occupiedWorkingMinutes, row.status)}</td>
                        <td className="px-3 py-2">{formatCapacityValue(row.availableWorkingMinutes, row.status)}</td>
                        <td className="px-3 py-2">{formatPercentValue(row.occupancyPercent, row.status)}</td>
                        <td className="px-3 py-2">{formatPercentValue(row.availabilityPercent, row.status)}</td>
                        <td className="px-3 py-2">
                          <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusClass(row.status)}`}>
                            {row.status === 'unknown' ? 'UNKNOWN' : row.status === 'zero' ? 'Zero' : 'Known'}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          {row.conflictCount > 0 ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {row.conflictCount}
                            </span>
                          ) : (
                            '0'
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {detail && (
          <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#1F2A55] bidi-text">{detail.tutor.name}</h3>
                <select
                  value={detail.tutor.id}
                  onChange={(event) => setSelectedTutorId(event.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                >
                  {board.tutors.map((tutor) => (
                    <option key={tutor.id} value={tutor.id}>{tutor.name}</option>
                  ))}
                </select>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                <div><dt className="text-slate-500">Employment</dt><dd className="font-semibold">{detail.schedule?.employmentType ?? detail.tutor.employmentType ?? 'Not stored'}</dd></div>
                <div><dt className="text-slate-500">Recorded modes</dt><dd className="font-semibold">{detail.deliveryModes.length ? detail.deliveryModes.join(' + ') : 'Not stored on tutor'}</dd></div>
                <div><dt className="text-slate-500">Schedule status</dt><dd className="font-semibold">{detail.range.status === 'unknown' ? 'UNKNOWN' : detail.range.status}</dd></div>
                <div><dt className="text-slate-500">Delivered minutes</dt><dd className="font-semibold">{detail.deliveredMinutes === null ? 'Not available' : detail.deliveredMinutes}</dd></div>
                <div><dt className="text-slate-500">Working capacity</dt><dd className="font-semibold">{formatCapacityValue(detail.range.totalWorkingMinutes, detail.range.status)}</dd></div>
                <div><dt className="text-slate-500">Occupied / available</dt><dd className="font-semibold">{formatCapacityValue(detail.range.occupiedWorkingMinutes, detail.range.status)} / {formatCapacityValue(detail.range.availableWorkingMinutes, detail.range.status)}</dd></div>
                <div><dt className="text-slate-500">Occupancy</dt><dd className="font-semibold">{formatPercentValue(detail.range.occupancyPercent, detail.range.status)}</dd></div>
                <div><dt className="text-slate-500">Availability</dt><dd className="font-semibold">{formatPercentValue(detail.range.availabilityPercent, detail.range.status)}</dd></div>
              </dl>

              <div className="mt-3 text-[11px]">
                <div className="font-bold text-[#1F2A55]">Configured weekly schedule</div>
                {!detail.schedule ? (
                  <p className="mt-1 text-amber-800">UNKNOWN — no schedule record is stored for this tutor.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {detail.schedule.restDays === undefined && (
                      <li className="text-amber-800">Rest-day configuration is missing. Omitted weekdays are not confirmed weekly rest days.</li>
                    )}
                    {(detail.schedule.restDays ?? []).map((day) => (
                      <li key={`rest-${day}`}>{day}: weekly rest day</li>
                    ))}
                    {detail.schedule.restDays && detail.schedule.restDays.length === 0 && (
                      <li>No weekly rest days are configured.</li>
                    )}
                    {detail.schedule.workingDays.map((day) => (
                      <li key={day.weekday}>
                        {day.weekday}: {day.startTime && day.endTime ? `${day.startTime}–${day.endTime}` : 'UNKNOWN hours'}
                        {day.breaks?.length ? ` · breaks ${day.breaks.map((item) => `${item.startTime}–${item.endTime}`).join(', ')}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {onSaveTutorWorkforceConfig && (
                <TutorScheduleEditor
                  board={board}
                  tutor={detail.tutor}
                  schedule={detail.schedule}
                  weekStart={weekStart}
                  today={today}
                  adminIdentity={adminIdentity}
                  onDirtyChange={onMarkWorkforceTutorDirty}
                  onReloadLatest={async () => {
                    await onReloadWorkforce?.();
                  }}
                  onSave={(next) =>
                    onSaveTutorWorkforceConfig({
                      tutorId: detail.tutor.id,
                      schedule: next.schedule,
                      vacations: next.vacations,
                      exceptions: next.exceptions,
                      audit: next.audit,
                    })
                  }
                />
              )}

              <div className="mt-3 text-[11px]">
                <div className="font-bold text-[#1F2A55]">Vacations and unavailable periods</div>
                {(board.vacations ?? []).filter((item) => item.tutorId === detail.tutor.id).length === 0 &&
                (board.scheduleExceptions ?? []).filter((item) => item.tutorId === detail.tutor.id).length === 0 ? (
                  <p className="mt-1 text-slate-500">None stored.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {(board.vacations ?? []).filter((item) => item.tutorId === detail.tutor.id).map((item) => (
                      <li key={item.id}>
                        {item.startsOn} to {item.endsOn} · {item.kind}
                        {item.reason ? ` · ${item.reason}` : ''}
                      </li>
                    ))}
                    {(board.scheduleExceptions ?? []).filter((item) => item.tutorId === detail.tutor.id).map((item) => (
                      <li key={item.id}>
                        {item.onDate} · {item.kind}
                        {item.reason ? ` · ${item.reason}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-3 text-[11px]">
                <div className="font-bold text-[#1F2A55]">Assigned schools and supported modes</div>
                {detail.assignedSchools.length === 0 ? (
                  <p className="mt-1 text-slate-500">No assigned schools in the current board.</p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {detail.assignedSchools.map((school) => (
                      <li key={school.id}>{school.name}: {school.modes.join(' + ')}{school.government ? ` · ${school.government}` : ''}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-3 grid gap-2 text-[11px] sm:grid-cols-2">
                <div>
                  <div className="font-bold text-[#1F2A55]">Permanent sessions</div>
                  <p className="mt-1">{detail.permanentSessions.length}</p>
                </div>
                <div>
                  <div className="font-bold text-[#1F2A55]">Temporary sessions</div>
                  <p className="mt-1">{detail.temporarySessions.length}</p>
                </div>
              </div>
              {detail.untypedSessions.length > 0 && (
                <p className="mt-2 text-[11px] text-slate-500">{detail.untypedSessions.length} session(s) have no stored Permanent/Temporary kind.</p>
              )}
              {detail.range.conflictCount > 0 && (
                <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {detail.range.conflictCount} scheduling conflict(s) in the selected period.
                </p>
              )}
            </section>

            <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#1F2A55]">Weekly availability</h3>
                <span className="text-[11px] text-slate-500">{calendarDates[0]} to {calendarDates[6]}</span>
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                {(weekDetail?.days ?? []).map((day) => (
                  <div key={day.date} className={`rounded-lg border p-2 text-[11px] ${day.scheduleStatus === 'unknown' ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-[#F7FAFF]'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#1F2A55]">{day.weekday} {day.date}</span>
                      <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusClass(day.scheduleStatus)}`}>
                        {day.scheduleStatus === 'unknown' ? 'UNKNOWN' : day.scheduleStatus === 'zero' ? 'Zero' : 'Known'}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">Hours: {day.workingHours ?? 'UNKNOWN'}</p>
                    <p className="text-slate-600">
                      Breaks: {day.breaks.length ? day.breaks.map((item) => `${item.startTime}–${item.endTime}`).join(', ') : 'None stored'}
                    </p>
                    <p className="text-slate-600">
                      Capacity {formatCapacityValue(day.result.totalWorkingMinutes, day.result.status)} · occupied {formatCapacityValue(day.result.occupiedWorkingMinutes, day.result.status)} · available {formatCapacityValue(day.result.availableWorkingMinutes, day.result.status)}
                    </p>
                    {day.vacations.map((item) => <p key={item} className="text-violet-800">{item}</p>)}
                    {day.unavailable.map((item) => <p key={item} className="text-slate-700">{item}</p>)}
                    <div className="mt-1 space-y-1">
                      {day.sessions.length === 0 ? (
                        <p className="text-slate-500">No dated sessions.</p>
                      ) : (
                        day.sessions.map((session) => (
                          <div
                            key={session.assignmentId}
                            className={`rounded-md border px-2 py-1 ${
                              session.conflict
                                ? 'border-rose-300 bg-rose-50 text-rose-800'
                                : session.sessionKind === 'Temporary'
                                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                                  : 'border-blue-200 bg-white text-[#1F2A55]'
                            }`}
                          >
                            <div className="font-semibold bidi-text">{session.schoolName}</div>
                            <div>
                              {session.sessionKind} · {session.deliveryMode} · {session.startTime && session.endTime ? `${session.startTime}–${session.endTime}` : 'Time not stored'} · {session.lifecycleStatus}
                              {session.conflict ? ' · conflict' : ''}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    {day.result.freeIntervals.length > 0 && (
                      <p className="mt-1 text-emerald-800">
                        Free: {day.result.freeIntervals.map((item) => `${item.startTime}–${item.endTime}`).join(', ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {board.tutors.length > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-3">
            <h3 className="text-sm font-bold text-[#1F2A55]">Smart Tutor Assignment Recommendations</h3>
            <p className="mt-1 text-[11px] text-slate-500">
              Advisory only. Uses the Batch 5.4 engine against the current session board. All tutors remain eligible for Online and Offline. School supported modes are the delivery-mode restriction.
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              <select
                value={recommendationSchoolId}
                onChange={(event) => setProposalSchoolId(event.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1"
              >
                {board.schools.map((school) => (
                  <option key={school.id} value={school.id}>{school.name}</option>
                ))}
              </select>
              <input type="date" value={proposalDate} onChange={(event) => setProposalDate(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1" />
              <input type="time" value={proposalStart} onChange={(event) => setProposalStart(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1" />
              <input type="time" value={proposalEnd} onChange={(event) => setProposalEnd(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1" />
              <select value={proposalMode} onChange={(event) => setProposalMode(event.target.value as SessionStatus)} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
                <option value="Online">Online</option>
                <option value="Offline">Offline</option>
              </select>
            </div>
            {!recommendations ? (
              <p className="mt-2 text-[11px] text-slate-500">Add a school to check assignment recommendations.</p>
            ) : !recommendations.valid ? (
              <p className="mt-2 text-[11px] font-semibold text-rose-700">{recommendations.inputErrors[0]?.message ?? 'The proposal is incomplete.'}</p>
            ) : (
              <ul className="mt-2 space-y-1 text-[11px]">
                {recommendations.tutors.map((item) => (
                  <li key={item.tutorId} className="rounded-lg border border-slate-200 px-2 py-1">
                    <span className="font-semibold text-[#1F2A55] bidi-text">{item.tutorName}</span>
                    {' · '}
                    {item.recommendation}
                    {' · '}
                    {item.eligibility}
                    {item.hardBlockers[0] ? ` · ${item.hardBlockers[0].message}` : ''}
                    {item.unknownReasons[0] ? ` · ${item.unknownReasons[0].message}` : ''}
                    {item.positiveReasons[0] ? ` · ${item.positiveReasons[0].message}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-3">
          <h3 className="text-sm font-bold text-[#1F2A55]">School delivery modes</h3>
          <p className="mt-1 text-[11px] text-slate-500">Each school is listed once. Supported modes come from the Batch 5.1 school model, including schools that operate in both Online and Offline.</p>
          {schools.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No schools are on the current board.</p>
          ) : (
            <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {schools.map((school) => (
                <div key={school.id} className="rounded-lg border border-slate-200 px-2.5 py-2 text-[11px]">
                  <div className="font-semibold text-[#1F2A55] bidi-text">{school.name}</div>
                  <div className="text-slate-600">{school.modes.join(' + ')}{school.government ? ` · ${school.government}` : ''}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
