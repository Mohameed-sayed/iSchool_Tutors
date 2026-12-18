import { useMemo, useState } from 'react';
import {
  Building2,
  CalendarDays,
  Gauge,
  Kanban,
  Users,
} from 'lucide-react';
import type { ActiveTab, BoardState, School } from '../types/index.ts';
import { computeWarnings } from '../utils/warnings.ts';
import {
  PREVIEW_BANNER_BODY,
  PREVIEW_BANNER_TITLE,
} from './previewData.ts';
import { createInitialPreviewBoard } from './previewProvider.ts';
import { PreviewResetButton, PreviewSchoolModePanel } from './PreviewSchoolModePanel.tsx';

type PreviewTab = Extract<ActiveTab, 'board' | 'tutors' | 'schools' | 'calendar' | 'workforce'>;

export default function PreviewApp() {
  const [board, setBoard] = useState<BoardState>(() => createInitialPreviewBoard());
  const [tab, setTab] = useState<PreviewTab>('board');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);

  const selectedSchool: School | null = useMemo(
    () => board.schools.find((s) => s.id === selectedSchoolId) ?? null,
    [board.schools, selectedSchoolId],
  );

  const warnings = useMemo(
    () => computeWarnings(board.tutors, board.schools, board.assignments),
    [board],
  );

  const showNotice = (kind: 'ok' | 'err' | 'info', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 4000);
  };

  const resetFixtures = () => {
    setBoard(createInitialPreviewBoard());
    setSelectedSchoolId(null);
    showNotice('info', 'Fixtures restored to the deterministic preview dataset.');
  };

  return (
    <div className="flex h-screen flex-col bg-[#F8FAFC] text-[#1F2A55] overflow-hidden">
      <div className="shrink-0 border-b border-amber-300 bg-amber-50 px-4 py-2.5">
        <div className="text-xs font-extrabold tracking-wide text-amber-950">{PREVIEW_BANNER_TITLE}</div>
        <p className="mt-0.5 text-[11px] text-amber-900">{PREVIEW_BANNER_BODY}</p>
        <p className="mt-0.5 text-[11px] font-semibold text-amber-800">
          Changes in this preview are temporary and will reset when the page is refreshed.
        </p>
      </div>

      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-extrabold text-[#056FEC]">iSchool</span>
                <span className="text-xs font-bold">Preview Fixtures Board</span>
              </div>
              <p className="text-[11px] text-slate-500">
                {board.tutors.length} tutors · {board.schools.length} schools · {board.assignments.length}{' '}
                assignments · {warnings.length} warnings
              </p>
            </div>
            <nav className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 text-xs">
              {(
                [
                  { id: 'board', label: 'Board', Icon: Kanban },
                  { id: 'tutors', label: 'Tutors', Icon: Users },
                  { id: 'schools', label: 'Schools', Icon: Building2 },
                  { id: 'calendar', label: 'Calendar', Icon: CalendarDays },
                  { id: 'workforce', label: 'Workforce', Icon: Gauge },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    if (id !== 'board' && id !== 'schools') setSelectedSchoolId(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold ${
                    tab === id ? 'bg-[#056FEC] text-white' : 'text-slate-600'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </nav>
          </div>
          <PreviewResetButton onReset={resetFixtures} />
        </div>
      </header>

      {notice && (
        <div
          className={`shrink-0 px-4 py-2 text-xs font-semibold ${
            notice.kind === 'err'
              ? 'bg-rose-50 text-rose-800'
              : notice.kind === 'ok'
                ? 'bg-emerald-50 text-emerald-800'
                : 'bg-slate-50 text-slate-700'
          }`}
        >
          {notice.text}
        </div>
      )}

      <main className="min-h-0 flex-1 overflow-auto p-4 space-y-4">
        {(tab === 'board' || tab === 'schools') && !selectedSchool && (
          <section className="space-y-3">
            <h2 className="text-sm font-extrabold">Preview schools</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {board.schools.map((school) => (
                <button
                  key={school.id}
                  type="button"
                  onClick={() => setSelectedSchoolId(school.id)}
                  className="rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-[#056FEC]"
                >
                  <div className="text-sm font-bold">{school.name}</div>
                  <div className="mt-1 text-[11px] text-slate-500">{school.id}</div>
                  <div className="mt-2 text-xs">
                    Modes:{' '}
                    {school.supportedModes == null
                      ? 'Not configured'
                      : school.supportedModes.join(' + ')}
                  </div>
                  <div className="text-xs text-slate-500">
                    Periods: {school.modePeriods?.length ?? 0}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {(tab === 'board' || tab === 'schools') && selectedSchool && (
          <section className="space-y-4">
            <button
              type="button"
              className="text-xs font-bold text-[#056FEC]"
              onClick={() => setSelectedSchoolId(null)}
            >
              ← Back to schools
            </button>
            <h2 className="text-lg font-extrabold">{selectedSchool.name}</h2>
            <p className="text-xs text-slate-500">{selectedSchool.id}</p>
            <PreviewSchoolModePanel
              school={selectedSchool}
              board={board}
              onBoardChange={setBoard}
              onNotice={showNotice}
            />
          </section>
        )}

        {tab === 'tutors' && (
          <section className="space-y-2">
            <h2 className="text-sm font-extrabold">Preview tutors</h2>
            <ul className="space-y-2">
              {board.tutors.map((tutor) => (
                <li key={tutor.id} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                  <span className="font-bold">{tutor.name}</span>
                  <span className="text-slate-500"> · {tutor.id} · {tutor.employmentType}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'calendar' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <h2 className="font-extrabold">Calendar</h2>
            <p className="mt-2 text-xs text-slate-500">
              Preview assignments: {board.assignments.length}. No Production calendar sync.
            </p>
            <ul className="mt-3 space-y-1 text-xs">
              {board.assignments.map((row) => (
                <li key={row.id}>
                  {row.id}: {row.tutorId} → {row.schoolId} ({row.deliveryMode ?? 'n/a'}) on{' '}
                  {row.dates.join(', ') || 'undated'}
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'workforce' && (
          <section className="space-y-3">
            <h2 className="text-sm font-extrabold">Workforce (fixture)</h2>
            <p className="text-xs text-slate-500">
              Schedules {board.schedules?.length ?? 0} · Vacations {board.vacations?.length ?? 0} ·
              Exceptions {board.scheduleExceptions?.length ?? 0}
            </p>
            <ul className="space-y-2">
              {(board.schedules ?? []).map((schedule) => (
                <li key={schedule.id} className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
                  <div className="font-bold">{schedule.tutorId}</div>
                  <div className="text-slate-500">
                    {schedule.employmentType} · from {schedule.effectiveFrom} · rest{' '}
                    {(schedule.restDays ?? []).join(',') || 'none'}
                  </div>
                </li>
              ))}
            </ul>
            <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
              <div className="font-bold mb-1">School delivery modes (list once)</div>
              {board.schools.map((school) => (
                <div key={school.id}>
                  {school.name}:{' '}
                  {school.supportedModes == null
                    ? 'Not configured'
                    : school.supportedModes.join(' + ')}
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
