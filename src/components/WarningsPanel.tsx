import React, { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { BoardWarning, WarningType } from '../types';

interface WarningsPanelProps {
  warnings: BoardWarning[];
  onFocusWarning: (w: BoardWarning) => void;
  onClose: () => void;
}

const TYPE_LABELS: Record<WarningType, string> = {
  double_booked: 'Double-booked',
  out_tutor_assigned: 'Out Tutor Assigned',
  passed_start_no_main: 'Started / No Main',
  language_mismatch: 'Language Mismatch',
  under_staffed: 'Under-staffed',
  over_staffed: 'Over-staffed',
  needs_review: 'Needs Review',
};

export const WarningsPanel: React.FC<WarningsPanelProps> = ({ warnings, onFocusWarning, onClose }) => {
  const [typeFilter, setTypeFilter] = useState<'all' | WarningType>('all');

  const countsByType = useMemo(() => {
    const map = new Map<WarningType, number>();
    for (const w of warnings) {
      map.set(w.type, (map.get(w.type) ?? 0) + 1);
    }
    return map;
  }, [warnings]);

  const filtered = useMemo(() => {
    const list = typeFilter === 'all' ? warnings : warnings.filter((w) => w.type === typeFilter);
    const rank = { error: 0, warning: 1, info: 2 };
    return [...list].sort((a, b) => rank[a.severity] - rank[b.severity]);
  }, [warnings, typeFilter]);

  return (
    <aside className="flex w-full shrink-0 flex-col border-l border-[#B1D1E6] bg-white lg:w-88">
      <div className="flex items-center justify-between border-b border-[#B1D1E6] bg-[#F7FAFF] px-4 py-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-[#FFBB1C]" />
          <h3 className="text-sm font-bold text-[#1F2A55]">Smart Warnings ({warnings.length})</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-[#85A5B9] hover:bg-[#E6F3FA] hover:text-[#1F2A55]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Type filter chips */}
      <div className="flex flex-wrap gap-1 border-b border-[#E6EDF1] p-2.5">
        <button
          type="button"
          onClick={() => setTypeFilter('all')}
          className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
            typeFilter === 'all' ? 'bg-[#1F2A55] text-white' : 'bg-[#E6EDF1] text-[#597587] hover:bg-[#E6F3FA]'
          }`}
        >
          All ({warnings.length})
        </button>
        {(Object.keys(TYPE_LABELS) as WarningType[]).map((t) => {
          const count = countsByType.get(t) ?? 0;
          if (count === 0) return null;
          return (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                typeFilter === t ? 'bg-[#056FEC] text-white' : 'bg-[#E6EDF1] text-[#597587] hover:bg-[#E6F3FA]'
              }`}
            >
              {TYPE_LABELS[t]} ({count})
            </button>
          );
        })}
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2 max-h-[380px] lg:max-h-none">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center text-[#85A5B9]">
            <CheckCircle2 className="h-8 w-8 text-[#0EAA3A] mb-2" />
            <p className="text-xs font-semibold text-[#1F2A55]">No warnings in this category.</p>
          </div>
        ) : (
          filtered.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => onFocusWarning(w)}
              className={`w-full text-left rounded-xl border p-2.5 text-xs transition hover:shadow-xs ${
                w.severity === 'error'
                  ? 'border-[#FFD1D1] bg-[#FFD1D1]/30 hover:bg-[#FFD1D1]/50'
                  : w.severity === 'warning'
                  ? 'border-[#FFBB1C]/60 bg-[#FCF9E5] hover:bg-[#FFF3B8]/60'
                  : 'border-[#ACE0FF] bg-[#E6F3FA]/60 hover:bg-[#E6F3FA]'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                {w.severity === 'error' ? (
                  <AlertCircle className="h-3.5 w-3.5 text-[#DE1F1F] shrink-0" />
                ) : w.severity === 'warning' ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#B4810B] shrink-0" />
                ) : (
                  <Info className="h-3.5 w-3.5 text-[#056FEC] shrink-0" />
                )}
                <span
                  className={
                    w.severity === 'error'
                      ? 'text-[#AA1818]'
                      : w.severity === 'warning'
                      ? 'text-[#B4810B]'
                      : 'text-[#043FAD]'
                  }
                >
                  {w.title}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#1F2A55] bidi-text">{w.message}</p>
            </button>
          ))
        )}
      </div>
    </aside>
  );
};
