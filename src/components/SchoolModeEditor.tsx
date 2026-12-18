import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarRange, Loader2, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import type { School, SchoolModePeriod, SessionStatus } from '../types';
import { supabase } from '../lib/supabase';
import {
  SCHOOL_MODE_CONCURRENCY_NOTICE,
  SCHOOL_MODE_RELOAD_REPLACES_NOTICE,
  periodStatusLabel,
  rpcLoadSchoolModeConfig,
  rpcSaveSchoolModeConfig,
  validatePeriodDraft,
  validateSupportedModesSelection,
  type SchoolModePeriodDraft,
} from '../utils/schoolModePersistence';

interface SchoolModeEditorProps {
  school: School;
  onSchoolModeSaved: (school: School) => void;
}

type ModeToggle = {
  online: boolean;
  offline: boolean;
  /** True when the school has never had supported modes configured (SQL NULL). */
  unknown: boolean;
};

function modesToToggle(modes: SessionStatus[] | undefined): ModeToggle {
  if (modes == null || modes.length === 0) {
    return { online: false, offline: false, unknown: true };
  }
  return {
    online: modes.includes('Online'),
    offline: modes.includes('Offline'),
    unknown: false,
  };
}

function toggleToModes(toggle: ModeToggle): SessionStatus[] | null {
  if (toggle.unknown) return null;
  const modes: SessionStatus[] = [];
  if (toggle.online) modes.push('Online');
  if (toggle.offline) modes.push('Offline');
  return modes.length > 0 ? modes : null;
}

function periodToDraft(period: SchoolModePeriod): SchoolModePeriodDraft {
  return {
    id: period.id,
    mode: period.mode,
    startsOn: period.startsOn,
    endsOn: period.endsOn,
    note: period.note ?? '',
    groupId: period.groupId,
    expectedVersion: period.version,
  };
}

function supportedLabel(toggle: ModeToggle): string {
  if (toggle.unknown) return 'Not configured';
  const modes = toggleToModes(toggle);
  if (modes == null) return 'Not configured';
  if (modes.length === 2) return 'Both Online and Offline';
  return `${modes[0]} only`;
}

export const SchoolModeEditor: React.FC<SchoolModeEditorProps> = ({ school, onSchoolModeSaved }) => {
  const [toggle, setToggle] = useState<ModeToggle>(() => modesToToggle(school.supportedModes));
  const [periods, setPeriods] = useState<SchoolModePeriodDraft[]>(() =>
    (school.modePeriods ?? []).map(periodToDraft),
  );
  const [baselineIds, setBaselineIds] = useState<Set<string>>(
    () => new Set((school.modePeriods ?? []).map((p) => p.id)),
  );
  const [deleted, setDeleted] = useState<Array<{ id: string; expectedVersion: number }>>([]);
  const [expectedVersion, setExpectedVersion] = useState(school.version ?? 1);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setToggle(modesToToggle(school.supportedModes));
    setPeriods((school.modePeriods ?? []).map(periodToDraft));
    setBaselineIds(new Set((school.modePeriods ?? []).map((p) => p.id)));
    setDeleted([]);
    setExpectedVersion(school.version ?? 1);
    setDirty(false);
    setConflict(false);
    setMessage(null);
    setError(null);
  }, [school.id, school.version, school.supportedModes, school.modePeriods]);

  const supportedModes = useMemo(() => toggleToModes(toggle), [toggle]);

  const clientValidation = useMemo(() => {
    const errors: string[] = [];
    const modesError = validateSupportedModesSelection(
      toggle.unknown ? null : supportedModes ?? [],
    );
    if (!toggle.unknown && supportedModes == null) {
      errors.push('Select at least one supported mode, or keep Not configured.');
    } else if (modesError) {
      errors.push(modesError);
    }
    for (const period of periods) {
      errors.push(...validatePeriodDraft(period, supportedModes, periods));
    }
    return errors;
  }, [toggle, supportedModes, periods]);

  const markDirty = () => {
    setDirty(true);
    setMessage(null);
    setError(null);
  };

  const configureModes = (next: Partial<ModeToggle>) => {
    setToggle((prev) => {
      const merged = { ...prev, ...next, unknown: false };
      return merged;
    });
    markDirty();
  };

  const keepUnknown = () => {
    setToggle({ online: false, offline: false, unknown: true });
    markDirty();
  };

  const addPeriod = (mode: SessionStatus) => {
    const id = `SMP-${school.id}-${Date.now().toString(36)}`;
    const today = new Date().toISOString().slice(0, 10);
    setPeriods((prev) => [
      ...prev,
      { id, mode, startsOn: today, endsOn: today, note: '' },
    ]);
    markDirty();
  };

  const updatePeriod = (id: string, patch: Partial<SchoolModePeriodDraft>) => {
    setPeriods((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    markDirty();
  };

  const deletePeriod = (period: SchoolModePeriodDraft) => {
    setPeriods((prev) => prev.filter((row) => row.id !== period.id));
    if (baselineIds.has(period.id) && period.expectedVersion != null) {
      setDeleted((prev) => [...prev, { id: period.id, expectedVersion: period.expectedVersion! }]);
    }
    markDirty();
  };

  const applyLoaded = (config: {
    supportedModes: SessionStatus[] | null;
    version: number;
    periods: SchoolModePeriod[];
  }) => {
    const nextSchool: School = {
      ...school,
      supportedModes: config.supportedModes == null ? undefined : [...config.supportedModes],
      modePeriods: config.periods.map((p) => ({ ...p })),
      version: config.version,
    };
    setToggle(modesToToggle(nextSchool.supportedModes));
    setPeriods((nextSchool.modePeriods ?? []).map(periodToDraft));
    setBaselineIds(new Set((nextSchool.modePeriods ?? []).map((p) => p.id)));
    setDeleted([]);
    setExpectedVersion(config.version);
    setDirty(false);
    setConflict(false);
    onSchoolModeSaved(nextSchool);
  };

  const handleReload = async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    if (dirty && !window.confirm(SCHOOL_MODE_RELOAD_REPLACES_NOTICE)) return;
    setReloading(true);
    setError(null);
    setMessage(null);
    try {
      const loaded = await rpcLoadSchoolModeConfig(supabase, school.id);
      if (!loaded.ok || !loaded.value) {
        setError(loaded.errors[0] ?? 'Failed to reload school mode configuration.');
        return;
      }
      applyLoaded(loaded.value);
      setMessage('Loaded the latest saved School Mode configuration.');
    } finally {
      setReloading(false);
    }
  };

  const handleSave = async () => {
    if (!supabase) {
      setError('Supabase is not configured. School Mode changes stay local-only.');
      return;
    }
    if (clientValidation.length > 0) {
      setError(clientValidation[0] ?? 'Fix validation errors before saving.');
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    setConflict(false);
    try {
      const result = await rpcSaveSchoolModeConfig(supabase, {
        schoolId: school.id,
        expectedVersion,
        supportedModes: toggle.unknown ? null : supportedModes,
        periods: periods.map((period) => ({
          ...period,
          expectedVersion: baselineIds.has(period.id) ? period.expectedVersion : undefined,
        })),
        deletions: deleted,
      });
      if (!result.ok || !result.value) {
        if (result.code === 'CONCURRENCY_CONFLICT') {
          setConflict(true);
          setError(SCHOOL_MODE_CONCURRENCY_NOTICE);
        } else {
          setError(result.errors[0] ?? 'School Mode save failed.');
        }
        return;
      }
      applyLoaded(result.value);
      setMessage('School Mode configuration saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_4px_rgba(15,23,42,0.03)] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#1F2A55]">
            <CalendarRange className="h-4 w-4 text-[#056FEC]" />
            School Delivery Modes
          </div>
          <p className="mt-1 text-xs text-slate-500 max-w-xl">
            Supported modes are capability. Operating periods are explicit date ranges. Both are never
            inferred from assignments or from each other.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
              Unsaved changes
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleReload()}
            disabled={reloading || saving}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-[#1F2A55] hover:border-[#056FEC] disabled:opacity-50"
          >
            {reloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Reload
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || reloading || !dirty}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#056FEC] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0456c0] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save School Mode
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Supported modes
            </div>
            <div className="mt-0.5 text-sm font-bold text-[#1F2A55]">{supportedLabel(toggle)}</div>
          </div>
          {toggle.unknown && (
            <span className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800">
              Unknown / not configured
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => configureModes({ online: !toggle.online })}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              !toggle.unknown && toggle.online
                ? 'border-[#056FEC] bg-blue-50 text-[#056FEC]'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            Online
          </button>
          <button
            type="button"
            onClick={() => configureModes({ offline: !toggle.offline })}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              !toggle.unknown && toggle.offline
                ? 'border-[#056FEC] bg-blue-50 text-[#056FEC]'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            Offline
          </button>
          <button
            type="button"
            onClick={keepUnknown}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              toggle.unknown
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            Not configured
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          Neither mode is preselected. Choosing Not configured stores SQL NULL. Empty selection is
          rejected.
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Operating periods
            </div>
            <p className="text-[11px] text-slate-500">
              Inclusive dates. Same-mode overlaps are blocked. Cross-mode overlap is allowed when both
              modes are supported. Open-ended end dates are not supported by the current schema.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => addPeriod('Online')}
              disabled={supportedModes == null || !supportedModes.includes('Online')}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#1F2A55] disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
              Online period
            </button>
            <button
              type="button"
              onClick={() => addPeriod('Offline')}
              disabled={supportedModes == null || !supportedModes.includes('Offline')}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#1F2A55] disabled:opacity-40"
            >
              <Plus className="h-3 w-3" />
              Offline period
            </button>
          </div>
        </div>

        {periods.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-500">
            No operating periods configured. Supporting a mode does not create a period.
          </div>
        ) : (
          <div className="space-y-2">
            {periods.map((period) => {
              const status = periodStatusLabel(period.startsOn, period.endsOn);
              return (
                <div
                  key={period.id}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[auto_1fr_1fr_1fr_auto]"
                >
                  <div className="flex flex-col gap-1">
                    <select
                      value={period.mode}
                      onChange={(e) => updatePeriod(period.id, { mode: e.target.value as SessionStatus })}
                      className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-[#1F2A55]"
                      aria-label={`Mode for period ${period.id}`}
                    >
                      <option value="Online">Online</option>
                      <option value="Offline">Offline</option>
                    </select>
                    <span
                      className={`w-fit rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        status === 'historical'
                          ? 'bg-slate-100 text-slate-600'
                          : status === 'future'
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {status}
                    </span>
                  </div>
                  <label className="text-[11px] text-slate-500">
                    Starts on
                    <input
                      type="date"
                      value={period.startsOn}
                      onChange={(e) => updatePeriod(period.id, { startsOn: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-[#1F2A55]"
                    />
                  </label>
                  <label className="text-[11px] text-slate-500">
                    Ends on (inclusive)
                    <input
                      type="date"
                      value={period.endsOn}
                      onChange={(e) => updatePeriod(period.id, { endsOn: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-[#1F2A55]"
                    />
                  </label>
                  <label className="text-[11px] text-slate-500">
                    Note
                    <input
                      type="text"
                      value={period.note ?? ''}
                      onChange={(e) => updatePeriod(period.id, { note: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-[#1F2A55]"
                      placeholder="Optional"
                    />
                  </label>
                  <div className="flex items-end justify-end">
                    <button
                      type="button"
                      onClick={() => deletePeriod(period)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {conflict && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-bold">Concurrency conflict</div>
            <p className="mt-0.5">{SCHOOL_MODE_CONCURRENCY_NOTICE}</p>
            <p className="mt-1 text-amber-800">{SCHOOL_MODE_RELOAD_REPLACES_NOTICE}</p>
          </div>
        </div>
      )}
      {error && !conflict && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
          {message}
        </div>
      )}
      {clientValidation.length > 0 && dirty && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          Fix before save: {clientValidation[0]}
        </div>
      )}
    </section>
  );
};
