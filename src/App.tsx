import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  Download,
  FileJson,
  FileSpreadsheet,
  Kanban,
  Redo2,
  RotateCcw,
  Search,
  Undo2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import seedJson from './data/seedData.json';
import { BoardView } from './components/BoardView';
import { CalendarWeekView } from './components/CalendarWeekView';
import { ImportPreviewModal } from './components/ImportPreviewModal';
import { SchoolsTableView } from './components/SchoolsTableView';
import { TutorsTableView } from './components/TutorsTableView';
import { useBoardStore } from './hooks/useBoardStore';
import type { ActiveTab, BoardState, ImportPreviewData, ParsedAssignmentCandidate } from './types';
import { candidatesToAssignments, exportBoardToExcel, parseWorkbookBuffer } from './utils/excelParser';
import { exportStateAsJson, parseStateFromJson } from './utils/storage';
import { computeWarnings } from './utils/warnings';

const INITIAL_SEED = seedJson as BoardState;

export function App() {
  const {
    state,
    canUndo,
    canRedo,
    undo,
    redo,
    replaceAll,
    resetToSeed,
    addAssignment,
    updateAssignment,
    removeAssignment,
    moveAssignment,
    upsertTutor,
    bulkUpdateTutors,
    deleteTutors,
    upsertSchool,
    bulkUpdateSchools,
    deleteSchools,
  } = useBoardStore(INITIAL_SEED);

  const [activeTab, setActiveTab] = useState<ActiveTab>('board');
  const [globalSearch, setGlobalSearch] = useState('');
  const [showWarnings, setShowWarnings] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreviewData | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const excelInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const warnings = useMemo(
    () => computeWarnings(state.tutors, state.schools, state.assignments),
    [state.tutors, state.schools, state.assignments]
  );

  const errorCount = useMemo(() => warnings.filter((w) => w.severity === 'error').length, [warnings]);

  const showNotice = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleExcelFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const preview = parseWorkbookBuffer(buf, file.name);
      setImportPreview(preview);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to parse Excel workbook.');
    }
  };

  const handlePreviewBundledExcel = async () => {
    try {
      const res = await fetch('/seed.xlsx');
      if (!res.ok) throw new Error('Seed Excel file not found.');
      const buf = await res.arrayBuffer();
      const preview = parseWorkbookBuffer(buf, 'B2B Main Tutors Database Sheet (1).xlsx');
      setImportPreview(preview);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not load bundled Excel.');
    }
  };

  const handleConfirmImport = (resolvedCandidates: ParsedAssignmentCandidate[]) => {
    if (!importPreview) return;
    const assignments = candidatesToAssignments(resolvedCandidates);
    replaceAll({
      tutors: importPreview.tutors,
      schools: importPreview.schools,
      assignments,
      lastUpdated: new Date().toISOString(),
    });
    setImportPreview(null);
    showNotice(
      'ok',
      `Imported ${importPreview.tutors.length} tutors, ${importPreview.schools.length} schools, and ${assignments.length} assignments.`
    );
  };

  const handleExportJson = () => {
    const content = exportStateAsJson(state);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tutor_board_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice('ok', 'Exported JSON backup.');
  };

  const handleImportJsonFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseStateFromJson(text);
      replaceAll(parsed);
      showNotice(
        'ok',
        `Loaded JSON (${parsed.tutors.length} tutors, ${parsed.schools.length} schools, ${parsed.assignments.length} assignments).`
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Invalid JSON file.');
    }
  };

  return (
    <div className="flex h-screen flex-col bg-[#F8FAFC] text-[#1F2A55] overflow-hidden">
      {/* Top Navbar */}
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Brand + Nav Tabs */}
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 border border-blue-100 p-1">
                <img src="/ischool-logo.svg" alt="iSchool" className="h-full w-full object-contain" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-extrabold tracking-tight text-[#056FEC]">iSchool</span>
                  <span className="text-xs font-bold text-[#1F2A55]">Tutor–School Board</span>
                </div>
                <p className="text-[11px] text-slate-500">
                  {state.tutors.length} tutors · {state.schools.length} schools · {state.assignments.length} assignments
                </p>
              </div>
            </div>

            <nav className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs">
              {(
                [
                  { id: 'board', label: 'Board', Icon: Kanban },
                  { id: 'tutors', label: 'Tutors', Icon: Users },
                  { id: 'schools', label: 'Schools', Icon: Building2 },
                  { id: 'calendar', label: 'Calendar', Icon: CalendarDays },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                    activeTab === id
                      ? 'bg-[#056FEC] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white/80 hover:text-[#1F2A55]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </nav>
          </div>

          {/* Search + Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Global Search */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Global search tutor / school..."
                className="w-52 sm:w-60 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-7 text-xs text-[#1F2A55] placeholder:text-slate-400 focus:border-[#056FEC] focus:bg-white focus:outline-none bidi-text"
              />
              {globalSearch && (
                <button
                  type="button"
                  onClick={() => setGlobalSearch('')}
                  className="absolute right-2 top-1.5 text-slate-400 hover:text-[#1F2A55]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Undo / Redo */}
            <div className="flex items-center rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                onClick={undo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                className="px-2 py-1.5 text-slate-500 hover:bg-slate-50 hover:text-[#056FEC] disabled:opacity-35 rounded-l-xl"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <div className="h-4 w-px bg-slate-200" />
              <button
                type="button"
                onClick={redo}
                disabled={!canRedo}
                title="Redo (Ctrl+Y)"
                className="px-2 py-1.5 text-slate-500 hover:bg-slate-50 hover:text-[#056FEC] disabled:opacity-35 rounded-r-xl"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Warnings Toggle */}
            {activeTab === 'board' && (
              <button
                type="button"
                onClick={() => setShowWarnings((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                  errorCount > 0
                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100/70'
                    : warnings.length > 0
                    ? 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100/70'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Warnings ({warnings.length})
              </button>
            )}

            {/* Import / Export controls */}
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleExcelFile(f);
                e.target.value = '';
              }}
            />
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportJsonFile(f);
                e.target.value = '';
              }}
            />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-xl bg-[#056FEC] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#043FAD] transition shadow-xs"
                title="Import Excel workbook (.xlsx) with Import Preview"
              >
                <Upload className="h-3.5 w-3.5" />
                Import Excel
              </button>

              <button
                type="button"
                onClick={() => void handlePreviewBundledExcel()}
                className="hidden xl:inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                title="Open Import Preview on the bundled B2B Excel file"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-slate-500" />
                Preview Seed
              </button>

              <button
                type="button"
                onClick={() => {
                  exportBoardToExcel(state.tutors, state.schools, state.assignments);
                  showNotice('ok', 'Exported Excel workbook (.xlsx).');
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2A55] hover:bg-slate-50"
                title="Export board to Excel (.xlsx)"
              >
                <Download className="h-3.5 w-3.5 text-slate-500" />
                XLSX
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1F2A55] hover:bg-slate-50"
                title="Export full state as JSON"
              >
                <FileJson className="h-3.5 w-3.5 text-slate-500" />
                JSON
              </button>

              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-[#1F2A55]"
                title="Restore from JSON backup"
              >
                Restore
              </button>

              <button
                type="button"
                onClick={() => {
                  resetToSeed();
                  showNotice('ok', 'Reset board to initial Excel seed data.');
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-50 hover:text-[#1F2A55]"
                title="Reset to seed data"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-lg border ${
            toast.kind === 'ok'
              ? 'bg-[#1F2A55] text-white border-[#056FEC]'
              : 'bg-[#AA1818] text-white border-[#DE1F1F]'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="opacity-75 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Content View */}
      <main className="flex flex-1 flex-col min-h-0 overflow-hidden">
        {activeTab === 'board' && (
          <BoardView
            tutors={state.tutors}
            schools={state.schools}
            assignments={state.assignments}
            warnings={warnings}
            globalSearch={globalSearch}
            showWarnings={showWarnings}
            onCloseWarnings={() => setShowWarnings(false)}
            onAddAssignment={addAssignment}
            onUpdateAssignment={updateAssignment}
            onRemoveAssignment={removeAssignment}
            onMoveAssignment={moveAssignment}
            onUpdateSchool={upsertSchool}
          />
        )}

        {activeTab === 'tutors' && (
          <TutorsTableView
            tutors={state.tutors}
            schools={state.schools}
            assignments={state.assignments}
            globalSearch={globalSearch}
            onUpsertTutor={upsertTutor}
            onBulkUpdateTutors={bulkUpdateTutors}
            onDeleteTutors={deleteTutors}
          />
        )}

        {activeTab === 'schools' && (
          <SchoolsTableView
            schools={state.schools}
            assignments={state.assignments}
            globalSearch={globalSearch}
            onUpsertSchool={upsertSchool}
            onBulkUpdateSchools={bulkUpdateSchools}
            onDeleteSchools={deleteSchools}
          />
        )}

        {activeTab === 'calendar' && (
          <CalendarWeekView
            tutors={state.tutors}
            schools={state.schools}
            assignments={state.assignments}
            globalSearch={globalSearch}
            onAddAssignment={addAssignment}
            onUpdateAssignment={updateAssignment}
            onMoveAssignment={moveAssignment}
            onRemoveAssignment={removeAssignment}
          />
        )}
      </main>

      {/* Excel Import Preview Modal */}
      {importPreview && (
        <ImportPreviewModal
          preview={importPreview}
          onCancel={() => setImportPreview(null)}
          onConfirm={handleConfirmImport}
        />
      )}
    </div>
  );
}

export default App;
