import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { History, RefreshCw, Search } from 'lucide-react';
import type { AuditLogEntry, AuditOperation, AuditTableName } from '../types';
import { fetchAuditLogsFromDb } from '../utils/supabaseDb';

interface AuditLogsViewProps {
  globalSearch: string;
}

const IGNORED_DIFF_KEYS = new Set(['created_at', 'updated_at']);

function getChangedFields(
  prev: Record<string, unknown> | null,
  next: Record<string, unknown> | null
): Array<{ key: string; before: unknown; after: unknown }> {
  if (!prev || !next) return [];
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  const diffs: Array<{ key: string; before: unknown; after: unknown }> = [];
  for (const key of keys) {
    if (IGNORED_DIFF_KEYS.has(key)) continue;
    if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) {
      diffs.push({ key, before: prev[key], after: next[key] });
    }
  }
  return diffs;
}

function formatVal(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return v || '""';
  return JSON.stringify(v);
}

export const AuditLogsView: React.FC<AuditLogsViewProps> = ({ globalSearch }) => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [tableFilter, setTableFilter] = useState<'ALL' | AuditTableName>('ALL');
  const [opFilter, setOpFilter] = useState<'ALL' | AuditOperation>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await fetchAuditLogsFromDb(250);
      setLogs(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const effectiveSearch = (search || globalSearch).trim().toLowerCase();

  const filtered = useMemo(() => {
    return logs.filter((entry) => {
      if (tableFilter !== 'ALL' && entry.tableName !== tableFilter) return false;
      if (opFilter !== 'ALL' && entry.operation !== opFilter) return false;
      if (effectiveSearch) {
        const hay = `${entry.userId ?? ''} ${entry.userEmail ?? ''} ${entry.tableName} ${entry.recordId} ${entry.operation} ${JSON.stringify(entry.previousValues ?? {})} ${JSON.stringify(entry.newValues ?? {})}`.toLowerCase();
        if (!hay.includes(effectiveSearch)) return false;
      }
      return true;
    });
  }, [logs, tableFilter, opFilter, effectiveSearch]);

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-white">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#B1D1E6] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#056FEC]" />
            <h2 className="text-sm font-bold text-[#1F2A55]">
              Audit Logs ({filtered.length}/{logs.length})
            </h2>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#85A5B9]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user ID, email, record..."
              className="w-60 rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] py-1.5 pl-8 pr-3 text-xs text-[#1F2A55] focus:border-[#056FEC] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value as 'ALL' | AuditTableName)}
            className="rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] px-2.5 py-1.5 text-xs font-semibold text-[#1F2A55]"
          >
            <option value="ALL">All Tables</option>
            <option value="tutors">Tutors</option>
            <option value="schools">Schools</option>
            <option value="assignments">Assignments</option>
          </select>

          <select
            value={opFilter}
            onChange={(e) => setOpFilter(e.target.value as 'ALL' | AuditOperation)}
            className="rounded-xl border border-[#B1D1E6] bg-[#F7FAFF] px-2.5 py-1.5 text-xs font-semibold text-[#1F2A55]"
          >
            <option value="ALL">All Operations</option>
            <option value="INSERT">INSERT</option>
            <option value="UPDATE">UPDATE</option>
            <option value="DELETE">DELETE</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-[#1F2A55] hover:border-[#056FEC] hover:bg-blue-50 hover:text-[#056FEC] disabled:opacity-50 transition"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="border-b border-rose-200 bg-rose-50 px-5 py-2.5 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="flex-1 overflow-auto">
        {loading && logs.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-xs text-slate-500">
            Loading audit logs...
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-xs text-slate-400">
            No audit log entries match the current filters.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-3 py-2.5">Admin User</th>
                <th className="px-3 py-2.5">Operation</th>
                <th className="px-3 py-2.5">Affected Record</th>
                <th className="px-3 py-2.5">Changes (Previous → New)</th>
                <th className="px-4 py-2.5 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((entry) => {
                const isExpanded = expandedId === entry.id;
                const diffs =
                  entry.operation === 'UPDATE'
                    ? getChangedFields(entry.previousValues, entry.newValues)
                    : [];

                return (
                  <React.Fragment key={entry.id}>
                    <tr className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-2.5 whitespace-nowrap text-[11px] text-slate-600 font-mono">
                        {new Date(entry.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#1F2A55]">{entry.userEmail ?? '—'}</div>
                        <div className="font-mono text-[10px] text-slate-400" title={entry.userId ?? ''}>
                          {entry.userId ?? 'no-uid'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold border ${
                            entry.operation === 'INSERT'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : entry.operation === 'UPDATE'
                              ? 'border-blue-200 bg-blue-50 text-[#043FAD]'
                              : 'border-rose-200 bg-rose-50 text-rose-700'
                          }`}
                        >
                          {entry.operation}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                          {entry.tableName}
                        </span>{' '}
                        <span className="font-mono text-[11px] font-bold text-[#1F2A55]">
                          {entry.recordId}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 max-w-[420px]">
                        {entry.operation === 'UPDATE' && diffs.length > 0 ? (
                          <div className="space-y-0.5 text-[11px]">
                            {diffs.slice(0, 4).map((d) => (
                              <div key={d.key} className="truncate">
                                <span className="font-mono font-semibold text-slate-600">{d.key}:</span>{' '}
                                <span className="text-rose-600 line-through">{formatVal(d.before)}</span>{' '}
                                <span className="text-slate-400">→</span>{' '}
                                <span className="text-emerald-700 font-medium">{formatVal(d.after)}</span>
                              </div>
                            ))}
                            {diffs.length > 4 && (
                              <span className="text-[10px] text-slate-400">
                                +{diffs.length - 4} more field(s)
                              </span>
                            )}
                          </div>
                        ) : entry.operation === 'INSERT' && entry.newValues ? (
                          <div className="truncate text-[11px] text-emerald-700 font-mono">
                            {formatVal(
                              entry.newValues.name ??
                                entry.newValues.tutor_id ??
                                entry.newValues
                            )}
                          </div>
                        ) : entry.operation === 'DELETE' && entry.previousValues ? (
                          <div className="truncate text-[11px] text-rose-700 font-mono">
                            Deleted:{' '}
                            {formatVal(
                              entry.previousValues.name ??
                                entry.previousValues.tutor_id ??
                                entry.previousValues
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-[#056FEC] hover:bg-blue-50"
                        >
                          {isExpanded ? 'Hide JSON' : 'View JSON'}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            <div>
                              <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">
                                Previous Values
                              </div>
                              <pre className="max-h-48 overflow-auto rounded-xl border border-slate-200 bg-white p-2.5 font-mono text-[10px] text-slate-700">
                                {entry.previousValues
                                  ? JSON.stringify(entry.previousValues, null, 2)
                                  : 'null'}
                              </pre>
                            </div>
                            <div>
                              <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">
                                New Values
                              </div>
                              <pre className="max-h-48 overflow-auto rounded-xl border border-slate-200 bg-white p-2.5 font-mono text-[10px] text-slate-700">
                                {entry.newValues ? JSON.stringify(entry.newValues, null, 2) : 'null'}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
