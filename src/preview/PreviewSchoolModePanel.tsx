import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarRange, Plus, RefreshCw, RotateCcw, Save } from 'lucide-react';
import type { School, SessionStatus } from '../types/index.ts';
import { periodStatusLabel } from '../utils/schoolModePersistence.ts';
import {
  PREVIEW_SAVE_APPLIED,
  PREVIEW_SAVE_NOTICE,
} from './previewData.ts';
import {
  applyPreviewSchoolModeSave,
  draftFromSchool,
  validatePreviewDraft,
  type PreviewSchoolModeDraft,
} from './previewProvider.ts';
import type { BoardState } from '../types/index.ts';

interface Props {
  school: School;
  board: BoardState;
  onBoardChange: (board: BoardState) => void;
  onNotice: (kind: 'ok' | 'err' | 'info', text: string) => void;
}

function modesLabel(modes: SessionStatus[] | null): string {
  if (modes == null || modes.length === 0) return 'Not configured';
  if (modes.length === 2) return 'Both Online and Offline';
  return `${modes[0]} only`;
}

export const PreviewSchoolModePanel: React.FC<Props> = ({
  school,
  board,
  onBoardChange,
  onNotice,
}) => {
  const [draft, setDraft] = useState<PreviewSchoolModeDraft>(() => draftFromSchool(school));
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setDraft(draftFromSchool(school));
    setDirty(false);
  }, [school.id, school.version, school.supportedModes, school.modePeriods]);

  const errors = useMemo(() => validatePreviewDraft(draft), [draft]);

  const setModes = (modes: SessionStatus[] | null) => {
    setDraft((prev) => ({ ...prev, supportedModes: modes }));
    setDirty(true);
  };

  const addPeriod = (mode: SessionStatus) => {
    const id = `PREVIEW-SMP-NEW-${Date.now().toString(36)}`;
    setDraft((prev) => ({
      ...prev,
      periods: [
        ...prev.periods,
        { id, mode, startsOn: '2026-03-01', endsOn: '2026-03-31', note: '' },
      ],
    }));
    setDirty(true);
  };

  const updatePeriod = (id: string, patch: Partial<PreviewSchoolModeDraft['periods'][number]>) => {
    setDraft((prev) => ({
      ...prev,
      periods: prev.periods.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    }));
    setDirty(true);
  };

  const removePeriod = (id: string) => {
    setDraft((prev) => ({ ...prev, periods: prev.periods.filter((row) => row.id !== id) }));
    setDirty(true);
  };

  const handleApply = () => {
    const result = applyPreviewSchoolModeSave(board, draft);
    if (!result.ok) {
      onNotice('err', result.errors[0] ?? result.code);
      return;
    }
    onBoardChange(result.board);
    setDraft(draftFromSchool(result.school));
    setDirty(false);
    onNotice('ok', PREVIEW_SAVE_APPLIED);
  };

  const reloadFromBoard = () => {
    const current = board.schools.find((s) => s.id === school.id) ?? school;
    setDraft(draftFromSchool(current));
    setDirty(false);
    onNotice('info', 'Reloaded in-memory preview school configuration.');
  };

  const online = draft.supportedModes?.includes('Online') ?? false;
  const offline = draft.supportedModes?.includes('Offline') ?? false;
  const unknown = draft.supportedModes == null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#1F2A55]">
            <CalendarRange className="h-4 w-4 text-[#056FEC]" />
            School Delivery Modes
          </div>
          <p className="mt-1 text-xs text-slate-500 max-w-xl">
            Preview in-memory editor. Neither mode is preselected for unconfigured schools. Periods are
            never inferred from supported modes.
          </p>
          <p className="mt-1 text-[11px] font-semibold text-amber-700">{PREVIEW_SAVE_NOTICE}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={reloadFromBoard}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reload
          </button>
          <button
            type="button"
            disabled={!dirty}
            onClick={handleApply}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#056FEC] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            Apply preview change
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
        <div className="text-sm font-bold text-[#1F2A55]">{modesLabel(draft.supportedModes)}</div>
        {unknown && (
          <span className="inline-block rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">
            Unknown / not configured
          </span>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              const nextOnline = !online;
              const nextOffline = offline;
              if (!nextOnline && !nextOffline) setModes(null);
              else {
                const modes: SessionStatus[] = [];
                if (nextOnline) modes.push('Online');
                if (nextOffline) modes.push('Offline');
                setModes(modes);
              }
            }}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
              !unknown && online ? 'border-[#056FEC] bg-blue-50 text-[#056FEC]' : 'border-slate-200'
            }`}
          >
            Online
          </button>
          <button
            type="button"
            onClick={() => {
              const nextOnline = online;
              const nextOffline = !offline;
              if (!nextOnline && !nextOffline) setModes(null);
              else {
                const modes: SessionStatus[] = [];
                if (nextOnline) modes.push('Online');
                if (nextOffline) modes.push('Offline');
                setModes(modes);
              }
            }}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
              !unknown && offline ? 'border-[#056FEC] bg-blue-50 text-[#056FEC]' : 'border-slate-200'
            }`}
          >
            Offline
          </button>
          <button
            type="button"
            onClick={() => setModes(null)}
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold"
          >
            Not configured
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          Neither mode is preselected for SQL NULL. Empty selection is rejected.
        </p>
      </div>

      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
        <input
          type="checkbox"
          checked={draft.simulateConflict}
          onChange={(e) => {
            setDraft((prev) => ({ ...prev, simulateConflict: e.target.checked }));
            setDirty(true);
          }}
        />
        Simulate OCC conflict on apply
      </label>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => addPeriod('Online')}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold"
          >
            <Plus className="h-3.5 w-3.5" />
            Online period
          </button>
          <button
            type="button"
            onClick={() => addPeriod('Offline')}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold"
          >
            <Plus className="h-3.5 w-3.5" />
            Offline period
          </button>
        </div>
        {draft.periods.length === 0 ? (
          <p className="text-xs text-slate-500">No operating periods. End date is required for every period.</p>
        ) : (
          <ul className="space-y-2">
            {draft.periods.map((period) => (
              <li key={period.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#1F2A55]">
                    {period.mode} · {periodStatusLabel(period.startsOn, period.endsOn, '2026-03-15')}
                  </span>
                  <button type="button" className="text-rose-600 font-semibold" onClick={() => removePeriod(period.id)}>
                    Remove
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={period.startsOn}
                    onChange={(e) => updatePeriod(period.id, { startsOn: e.target.value })}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                  />
                  <input
                    type="date"
                    value={period.endsOn}
                    onChange={(e) => updatePeriod(period.id, { endsOn: e.target.value })}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                    required
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {dirty && errors.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <div>{errors[0]}</div>
        </div>
      )}
    </section>
  );
};

export const PreviewResetButton: React.FC<{ onReset: () => void }> = ({ onReset }) => (
  <button
    type="button"
    onClick={onReset}
    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold"
  >
    <RotateCcw className="h-3.5 w-3.5" />
    Reset fixtures
  </button>
);
