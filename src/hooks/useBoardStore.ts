import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import type {
  Assignment,
  BoardState,
  ScheduleChangeAudit,
  ScheduleException,
  School,
  Tutor,
  TutorSchedule,
  VacationPeriod,
} from '../types';
import { IMPORT_REPLACE_EXISTING_DEFAULT } from '../utils/importSafety';
import {
  applyLocalScheduleFixture,
  isLocalSessionId,
  preserveLocalSessionRecords,
  retainLocalSessionWorkforce,
  stripLocalScheduleFixture,
} from '../utils/localScheduleFixture';
import { saveBoardState } from '../utils/storage';
import {
  ConcurrencyConflictError,
  bulkUpdateSchoolsOccInDb,
  bulkUpdateTutorsOccInDb,
  deleteAssignmentOccInDb,
  deleteSchoolsInDb,
  deleteTutorsInDb,
  fetchBoardStateFromDb,
  importBoardBatchInDb,
  insertAssignmentInDb,
  insertSchoolInDb,
  insertTutorInDb,
  rowToAssignment,
  rowToSchool,
  rowToTutor,
  updateAssignmentOccInDb,
  updateSchoolOccInDb,
  updateTutorOccInDb,
  type AssignmentRow,
  type SchoolRow,
  type TutorRow,
} from '../utils/supabaseDb';
import { mergeSchoolModesIntoSchools } from '../utils/schoolModePersistence';
import {
  mergeRemoteWorkforcePreservingUnsavedEdits,
  resolveConfirmedWorkforceAfterSave,
  rpcLoadWorkforceConfig,
  rpcSaveTutorWorkforceConfig,
  type PersistenceResult,
} from '../utils/workforcePersistence';

const MAX_HISTORY = 40;

const EMPTY_BOARD: BoardState = {
  tutors: [],
  schools: [],
  assignments: [],
  lastUpdated: new Date(0).toISOString(),
};

export type RealtimeConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

interface UndoEntry {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

interface UseBoardStoreOptions {
  initialSeed: BoardState;
  enabled: boolean;
  onSyncError?: (message: string) => void;
}

function mergeByIdAndVersion<T extends { id: string; version?: number }>(
  list: T[],
  incoming: T
): T[] {
  const idx = list.findIndex((item) => item.id === incoming.id);
  if (idx === -1) {
    return [...list, incoming];
  }
  const existing = list[idx];
  const existingVer = existing.version ?? 0;
  const incomingVer = incoming.version ?? 0;
  if (incomingVer < existingVer) {
    return list;
  }
  if (incomingVer === existingVer && JSON.stringify(existing) === JSON.stringify(incoming)) {
    return list;
  }
  const next = list.slice();
  next[idx] = incoming;
  return next;
}

export function useBoardStore({ initialSeed, enabled, onSyncError }: UseBoardStoreOptions) {
  const [state, setState] = useState<BoardState>(EMPTY_BOARD);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [redoStack, setRedoStack] = useState<UndoEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeConnectionStatus>('disconnected');

  const stateRef = useRef<BoardState>(state);
  stateRef.current = state;

  const undoRef = useRef<UndoEntry[]>(undoStack);
  undoRef.current = undoStack;
  const redoRef = useRef<UndoEntry[]>(redoStack);
  redoRef.current = redoStack;

  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingVersionsRef = useRef<Map<string, { nextExpected: number; count: number }>>(new Map());
  const dirtyWorkforceTutorIdsRef = useRef<Set<string>>(new Set());
  const workforceSaveInFlightRef = useRef<Set<string>>(new Set());
  const onSyncErrorRef = useRef(onSyncError);
  onSyncErrorRef.current = onSyncError;

  const reserveVersion = useCallback((key: string, currentServerVersion: number): number => {
    const existing = pendingVersionsRef.current.get(key);
    if (existing && existing.count > 0) {
      const reserved = existing.nextExpected;
      existing.nextExpected = reserved + 1;
      existing.count += 1;
      return reserved;
    }
    pendingVersionsRef.current.set(key, {
      nextExpected: currentServerVersion + 1,
      count: 1,
    });
    return currentServerVersion;
  }, []);

  const releaseVersion = useCallback((key: string) => {
    const existing = pendingVersionsRef.current.get(key);
    if (!existing) return;
    existing.count -= 1;
    if (existing.count <= 0) {
      pendingVersionsRef.current.delete(key);
    }
  }, []);

  const refreshFromDb = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!enabled) return;
      if (!options?.silent) setLoading(true);
      try {
        const dbState = await fetchBoardStateFromDb();
        let nextState: BoardState = preserveLocalSessionRecords(dbState, stateRef.current);

        if (supabase) {
          const workforce = await rpcLoadWorkforceConfig(supabase);
          if (workforce.ok && workforce.value) {
            nextState = retainLocalSessionWorkforce(
              mergeRemoteWorkforcePreservingUnsavedEdits(
                {
                  ...nextState,
                  schedules: stateRef.current.schedules,
                  vacations: stateRef.current.vacations,
                  scheduleExceptions: stateRef.current.scheduleExceptions,
                },
                workforce.value,
                dirtyWorkforceTutorIdsRef.current,
              ),
              stateRef.current,
            );
            if (workforce.value.schoolModes) {
              nextState = {
                ...nextState,
                schools: mergeSchoolModesIntoSchools(nextState.schools, workforce.value.schoolModes),
              };
            }
          } else if (!options?.silent) {
            const msg = workforce.errors[0] ?? 'Failed to load workforce configuration.';
            onSyncErrorRef.current?.(msg);
            // Preserve prior workforce slice on load failure; do not fabricate empty configs.
            nextState = {
              ...nextState,
              schedules: stateRef.current.schedules,
              vacations: stateRef.current.vacations,
              scheduleExceptions: stateRef.current.scheduleExceptions,
              scheduleAudit: stateRef.current.scheduleAudit,
            };
          }
        }

        stateRef.current = nextState;
        setState(nextState);
        saveBoardState(nextState);
        if (!options?.silent) {
          setConflictMessage(null);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load board from database.';
        onSyncErrorRef.current?.(msg);
      } finally {
        if (!options?.silent) setLoading(false);
      }
    },
    [enabled]
  );

  const enqueueDbOp = useCallback(
    (op: () => Promise<void>) => {
      setSyncing(true);
      syncQueueRef.current = syncQueueRef.current
        .then(op)
        .catch(async (err: unknown) => {
          pendingVersionsRef.current.clear();
          if (err instanceof ConcurrencyConflictError) {
            setConflictMessage(err.message);
            onSyncErrorRef.current?.(err.message);
            await refreshFromDb({ silent: true });
          } else {
            const msg = err instanceof Error ? err.message : 'Database sync failed.';
            onSyncErrorRef.current?.(msg);
            await refreshFromDb({ silent: true });
          }
        })
        .finally(() => {
          setSyncing(false);
        });
    },
    [refreshFromDb]
  );

  // Initial load on auth
  useEffect(() => {
    if (!enabled) {
      stateRef.current = EMPTY_BOARD;
      setState(EMPTY_BOARD);
      setUndoStack([]);
      setRedoStack([]);
      setConflictMessage(null);
      setRealtimeStatus('disconnected');
      setLoading(false);
      return;
    }
    setUndoStack([]);
    setRedoStack([]);
    setConflictMessage(null);
    void refreshFromDb();
  }, [enabled, refreshFromDb]);

  // Supabase Realtime subscription for multi-admin live sync + reconnect recovery
  useEffect(() => {
    if (!enabled || !supabase) {
      setRealtimeStatus('disconnected');
      return;
    }

    const client = supabase;
    let hadDrop = false;
    setRealtimeStatus('connecting');

    const channel = client
      .channel('ischool-board-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tutors' },
        (payload) => {
          setState((prev) => {
            if (payload.eventType === 'DELETE') {
              const oldId = (payload.old as { id?: string } | null)?.id;
              if (!oldId) return prev;
              const nextTutors = prev.tutors.filter((t) => t.id !== oldId);
              if (nextTutors.length === prev.tutors.length) return prev;
              return { ...prev, tutors: nextTutors, lastUpdated: new Date().toISOString() };
            }
            const row = payload.new as TutorRow | null;
            if (!row?.id) return prev;
            const incoming = rowToTutor(row);
            const nextTutors = mergeByIdAndVersion(prev.tutors, incoming);
            if (nextTutors === prev.tutors) return prev;
            return { ...prev, tutors: nextTutors, lastUpdated: new Date().toISOString() };
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'schools' },
        (payload) => {
          setState((prev) => {
            if (payload.eventType === 'DELETE') {
              const oldId = (payload.old as { id?: string } | null)?.id;
              if (!oldId) return prev;
              const nextSchools = prev.schools.filter((s) => s.id !== oldId);
              if (nextSchools.length === prev.schools.length) return prev;
              return { ...prev, schools: nextSchools, lastUpdated: new Date().toISOString() };
            }
            const row = payload.new as SchoolRow | null;
            if (!row?.id) return prev;
            const incoming = rowToSchool(row);
            const nextSchools = mergeByIdAndVersion(prev.schools, incoming);
            if (nextSchools === prev.schools) return prev;
            return { ...prev, schools: nextSchools, lastUpdated: new Date().toISOString() };
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'assignments' },
        (payload) => {
          setState((prev) => {
            if (payload.eventType === 'DELETE') {
              const oldId = (payload.old as { id?: string } | null)?.id;
              if (!oldId) return prev;
              const nextAsg = prev.assignments.filter((a) => a.id !== oldId);
              if (nextAsg.length === prev.assignments.length) return prev;
              return { ...prev, assignments: nextAsg, lastUpdated: new Date().toISOString() };
            }
            const row = payload.new as AssignmentRow | null;
            if (!row?.id) return prev;
            const incoming = rowToAssignment(row);
            const nextAsg = mergeByIdAndVersion(prev.assignments, incoming);
            if (nextAsg === prev.assignments) return prev;
            return { ...prev, assignments: nextAsg, lastUpdated: new Date().toISOString() };
          });
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('connected');
          if (hadDrop) {
            hadDrop = false;
            void refreshFromDb({ silent: true });
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDrop = true;
          setRealtimeStatus('reconnecting');
        }
      });

    return () => {
      void client.removeChannel(channel);
    };
  }, [enabled, refreshFromDb]);

  // Cache authenticated state locally
  useEffect(() => {
    if (enabled && !loading) {
      saveBoardState(state);
    }
  }, [enabled, loading, state]);

  const applyLocal = useCallback((updater: (prev: BoardState) => BoardState) => {
    const prev = stateRef.current;
    const rawNext = updater(prev);
    if (rawNext === prev) return;
    const stamped: BoardState = { ...rawNext, lastUpdated: new Date().toISOString() };
    stateRef.current = stamped;
    setState(stamped);
  }, []);

  const pushUndo = useCallback((entry: UndoEntry) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), entry]);
    setRedoStack([]);
  }, []);

  const undo = useCallback(() => {
    const currentStack = undoRef.current;
    if (currentStack.length === 0) return;
    const entry = currentStack[currentStack.length - 1];
    setUndoStack(currentStack.slice(0, -1));
    setRedoStack((r) => [entry, ...r]);
    enqueueDbOp(() => entry.undo());
  }, [enqueueDbOp]);

  const redo = useCallback(() => {
    const currentRedo = redoRef.current;
    if (currentRedo.length === 0) return;
    const entry = currentRedo[0];
    setRedoStack(currentRedo.slice(1));
    setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), entry]);
    enqueueDbOp(() => entry.redo());
  }, [enqueueDbOp]);

  // Global keyboard shortcuts Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, undo, redo]);

  // Transactional bulk import / reset
  const replaceAll = useCallback(
    (nextState: BoardState, options?: { replaceExisting?: boolean }) => {
      const replaceExisting = options?.replaceExisting ?? IMPORT_REPLACE_EXISTING_DEFAULT;
      setUndoStack([]);
      setRedoStack([]);
      applyLocal(() => nextState);
      enqueueDbOp(async () => {
        await importBoardBatchInDb(nextState, replaceExisting);
        await refreshFromDb({ silent: true });
      });
    },
    [applyLocal, enqueueDbOp, refreshFromDb]
  );

  const resetToSeed = useCallback(() => {
    const nextState: BoardState = {
      ...initialSeed,
      lastUpdated: new Date().toISOString(),
    };
    setUndoStack([]);
    setRedoStack([]);
    applyLocal(() => nextState);
    enqueueDbOp(async () => {
      await importBoardBatchInDb(nextState, IMPORT_REPLACE_EXISTING_DEFAULT);
      await refreshFromDb({ silent: true });
    });
  }, [applyLocal, enqueueDbOp, initialSeed, refreshFromDb]);

  const rejectLocalSessionWrite = useCallback((ids: Array<string | undefined>) => {
    if (!ids.some((id) => isLocalSessionId(id))) return false;
    onSyncErrorRef.current?.('Local schedule fixture records are session-only and are not written to Production.');
    return true;
  }, []);

  const addAssignment = useCallback(
    (assignment: Omit<Assignment, 'id'> & { id?: string }) => {
      if (rejectLocalSessionWrite([assignment.id, assignment.tutorId, assignment.schoolId])) return;
      const id = assignment.id ?? `ASG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const created: Assignment = { ...assignment, id, version: 1 };
      let currentVersion = 1;

      applyLocal((prev) => ({
        ...prev,
        assignments: [...prev.assignments, created],
      }));

      enqueueDbOp(async () => {
        const saved = await insertAssignmentInDb(created);
        currentVersion = saved.version ?? 1;
        applyLocal((prev) => ({
          ...prev,
          assignments: mergeByIdAndVersion(prev.assignments, saved),
        }));
      });

      pushUndo({
        label: `Assign ${created.tutorId}`,
        undo: async () => {
          const latest = stateRef.current.assignments.find((a) => a.id === id);
          if (!latest || (latest.version ?? 1) !== currentVersion) {
            throw new ConcurrencyConflictError(
              `Cannot undo assignment ${id}: it was modified or removed by another Admin.`
            );
          }
          await deleteAssignmentOccInDb(id, currentVersion);
          applyLocal((prev) => ({
            ...prev,
            assignments: prev.assignments.filter((a) => a.id !== id),
          }));
        },
        redo: async () => {
          const saved = await insertAssignmentInDb(created);
          currentVersion = saved.version ?? 1;
          applyLocal((prev) => ({
            ...prev,
            assignments: mergeByIdAndVersion(prev.assignments, saved),
          }));
        },
      });
    },
    [applyLocal, enqueueDbOp, pushUndo, rejectLocalSessionWrite]
  );

  const updateAssignment = useCallback(
    (id: string, patch: Partial<Assignment>) => {
      const existing = stateRef.current.assignments.find((a) => a.id === id);
      if (!existing) return;
      if (rejectLocalSessionWrite([id, existing.tutorId, existing.schoolId, patch.tutorId, patch.schoolId])) return;
      const versionKey = `assignments:${id}`;
      const expectedVersion = reserveVersion(versionKey, existing.version ?? 1);
      let latestVersion = expectedVersion;

      applyLocal((prev) => ({
        ...prev,
        assignments: prev.assignments.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      }));

      enqueueDbOp(async () => {
        try {
          const saved = await updateAssignmentOccInDb(id, patch, expectedVersion);
          latestVersion = saved.version ?? expectedVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            assignments: mergeByIdAndVersion(prev.assignments, saved),
          }));
        } finally {
          releaseVersion(versionKey);
        }
      });

      pushUndo({
        label: `Update assignment ${id}`,
        undo: async () => {
          const cur = stateRef.current.assignments.find((a) => a.id === id);
          if (!cur || (cur.version ?? 1) !== latestVersion) {
            throw new ConcurrencyConflictError(
              `Cannot undo assignment ${id}: another Admin updated it since your edit.`
            );
          }
          const saved = await updateAssignmentOccInDb(id, existing, latestVersion);
          latestVersion = saved.version ?? latestVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            assignments: mergeByIdAndVersion(prev.assignments, saved),
          }));
        },
        redo: async () => {
          const cur = stateRef.current.assignments.find((a) => a.id === id);
          if (!cur || (cur.version ?? 1) !== latestVersion) {
            throw new ConcurrencyConflictError(
              `Cannot redo assignment ${id}: another Admin updated it.`
            );
          }
          const saved = await updateAssignmentOccInDb(id, patch, latestVersion);
          latestVersion = saved.version ?? latestVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            assignments: mergeByIdAndVersion(prev.assignments, saved),
          }));
        },
      });
    },
    [applyLocal, enqueueDbOp, pushUndo, rejectLocalSessionWrite, releaseVersion, reserveVersion]
  );

  const removeAssignment = useCallback(
    (id: string) => {
      const existing = stateRef.current.assignments.find((a) => a.id === id);
      if (!existing) return;
      if (rejectLocalSessionWrite([id, existing.tutorId, existing.schoolId])) return;
      const expectedVersion = existing.version ?? 1;
      let restoredVersion = expectedVersion;

      applyLocal((prev) => ({
        ...prev,
        assignments: prev.assignments.filter((a) => a.id !== id),
      }));

      enqueueDbOp(async () => {
        await deleteAssignmentOccInDb(id, expectedVersion);
      });

      pushUndo({
        label: `Unassign ${existing.tutorId}`,
        undo: async () => {
          const saved = await insertAssignmentInDb(existing);
          restoredVersion = saved.version ?? 1;
          applyLocal((prev) => ({
            ...prev,
            assignments: mergeByIdAndVersion(prev.assignments, saved),
          }));
        },
        redo: async () => {
          const cur = stateRef.current.assignments.find((a) => a.id === id);
          if (!cur || (cur.version ?? 1) !== restoredVersion) {
            throw new ConcurrencyConflictError(
              `Cannot redo unassign ${id}: another Admin modified this assignment.`
            );
          }
          await deleteAssignmentOccInDb(id, restoredVersion);
          applyLocal((prev) => ({
            ...prev,
            assignments: prev.assignments.filter((a) => a.id !== id),
          }));
        },
      });
    },
    [applyLocal, enqueueDbOp, pushUndo, rejectLocalSessionWrite]
  );

  const moveAssignment = useCallback(
    (assignmentId: string, targetSchoolId: string, targetRole?: 'Main' | 'Support', dates?: string[]) => {
      const existing = stateRef.current.assignments.find((a) => a.id === assignmentId);
      if (!existing) return;
      if (rejectLocalSessionWrite([assignmentId, existing.tutorId, existing.schoolId, targetSchoolId])) return;
      const nextRole = targetRole ?? existing.role;
      const nextDates = dates ?? existing.dates;
      updateAssignment(assignmentId, {
        schoolId: targetSchoolId,
        role: nextRole,
        dates: nextDates,
      });
    },
    [rejectLocalSessionWrite, updateAssignment]
  );

  const upsertTutor = useCallback(
    (tutor: Tutor) => {
      if (rejectLocalSessionWrite([tutor.id])) return;
      const existing = stateRef.current.tutors.find((t) => t.id === tutor.id);
      if (!existing) {
        const created: Tutor = { ...tutor, version: 1 };
        let currentVersion = 1;
        applyLocal((prev) => ({ ...prev, tutors: [...prev.tutors, created] }));
        enqueueDbOp(async () => {
          const saved = await insertTutorInDb(created);
          currentVersion = saved.version ?? 1;
          applyLocal((prev) => ({
            ...prev,
            tutors: mergeByIdAndVersion(prev.tutors, saved),
          }));
        });
        pushUndo({
          label: `Create tutor ${created.id}`,
          undo: async () => {
            const cur = stateRef.current.tutors.find((t) => t.id === created.id);
            if (!cur || (cur.version ?? 1) !== currentVersion) {
              throw new ConcurrencyConflictError(
                `Cannot undo create tutor ${created.id}: modified by another Admin.`
              );
            }
            await deleteTutorsInDb([created.id]);
            applyLocal((prev) => ({
              ...prev,
              tutors: prev.tutors.filter((t) => t.id !== created.id),
              assignments: prev.assignments.filter((a) => a.tutorId !== created.id),
            }));
          },
          redo: async () => {
            const saved = await insertTutorInDb(created);
            currentVersion = saved.version ?? 1;
            applyLocal((prev) => ({
              ...prev,
              tutors: mergeByIdAndVersion(prev.tutors, saved),
            }));
          },
        });
        return;
      }

      const versionKey = `tutors:${tutor.id}`;
      const expectedVersion = reserveVersion(versionKey, existing.version ?? 1);
      let latestVersion = expectedVersion;

      applyLocal((prev) => ({
        ...prev,
        tutors: prev.tutors.map((t) => (t.id === tutor.id ? { ...tutor, version: existing.version } : t)),
      }));

      enqueueDbOp(async () => {
        try {
          const saved = await updateTutorOccInDb(tutor, expectedVersion);
          latestVersion = saved.version ?? expectedVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            tutors: mergeByIdAndVersion(prev.tutors, saved),
          }));
        } finally {
          releaseVersion(versionKey);
        }
      });

      pushUndo({
        label: `Update tutor ${tutor.id}`,
        undo: async () => {
          const cur = stateRef.current.tutors.find((t) => t.id === tutor.id);
          if (!cur || (cur.version ?? 1) !== latestVersion) {
            throw new ConcurrencyConflictError(
              `Cannot undo tutor ${tutor.id}: modified by another Admin.`
            );
          }
          const saved = await updateTutorOccInDb(existing, latestVersion);
          latestVersion = saved.version ?? latestVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            tutors: mergeByIdAndVersion(prev.tutors, saved),
          }));
        },
        redo: async () => {
          const cur = stateRef.current.tutors.find((t) => t.id === tutor.id);
          if (!cur || (cur.version ?? 1) !== latestVersion) {
            throw new ConcurrencyConflictError(
              `Cannot redo tutor ${tutor.id}: modified by another Admin.`
            );
          }
          const saved = await updateTutorOccInDb(tutor, latestVersion);
          latestVersion = saved.version ?? latestVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            tutors: mergeByIdAndVersion(prev.tutors, saved),
          }));
        },
      });
    },
    [applyLocal, enqueueDbOp, pushUndo, rejectLocalSessionWrite, releaseVersion, reserveVersion]
  );

  const bulkUpdateTutors = useCallback(
    (ids: string[], patch: Partial<Tutor>) => {
      if (ids.length === 0) return;
      if (rejectLocalSessionWrite(ids)) return;
      const idSet = new Set(ids);
      const expected = stateRef.current.tutors
        .filter((t) => idSet.has(t.id))
        .map((t) => ({ id: t.id, version: t.version ?? 1 }));

      setUndoStack([]);
      setRedoStack([]);
      applyLocal((prev) => ({
        ...prev,
        tutors: prev.tutors.map((t) => (idSet.has(t.id) ? { ...t, ...patch } : t)),
      }));

      enqueueDbOp(async () => {
        await bulkUpdateTutorsOccInDb(expected, patch);
        await refreshFromDb({ silent: true });
      });
    },
    [applyLocal, enqueueDbOp, refreshFromDb, rejectLocalSessionWrite]
  );

  const deleteTutors = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      if (rejectLocalSessionWrite(ids)) return;
      const idSet = new Set(ids);
      setUndoStack([]);
      setRedoStack([]);
      applyLocal((prev) => ({
        ...prev,
        tutors: prev.tutors.filter((t) => !idSet.has(t.id)),
        assignments: prev.assignments.filter((a) => !idSet.has(a.tutorId)),
      }));
      enqueueDbOp(() => deleteTutorsInDb(ids));
    },
    [applyLocal, enqueueDbOp, rejectLocalSessionWrite]
  );

  const upsertSchool = useCallback(
    (school: School) => {
      if (rejectLocalSessionWrite([school.id])) return;
      const existing = stateRef.current.schools.find((s) => s.id === school.id);
      if (!existing) {
        const created: School = { ...school, version: 1 };
        let currentVersion = 1;
        applyLocal((prev) => ({ ...prev, schools: [...prev.schools, created] }));
        enqueueDbOp(async () => {
          const saved = await insertSchoolInDb(created);
          currentVersion = saved.version ?? 1;
          applyLocal((prev) => ({
            ...prev,
            schools: mergeByIdAndVersion(prev.schools, saved),
          }));
        });
        pushUndo({
          label: `Create school ${created.id}`,
          undo: async () => {
            const cur = stateRef.current.schools.find((s) => s.id === created.id);
            if (!cur || (cur.version ?? 1) !== currentVersion) {
              throw new ConcurrencyConflictError(
                `Cannot undo create school ${created.id}: modified by another Admin.`
              );
            }
            await deleteSchoolsInDb([created.id]);
            applyLocal((prev) => ({
              ...prev,
              schools: prev.schools.filter((s) => s.id !== created.id),
              assignments: prev.assignments.filter((a) => a.schoolId !== created.id),
            }));
          },
          redo: async () => {
            const saved = await insertSchoolInDb(created);
            currentVersion = saved.version ?? 1;
            applyLocal((prev) => ({
              ...prev,
              schools: mergeByIdAndVersion(prev.schools, saved),
            }));
          },
        });
        return;
      }

      const versionKey = `schools:${school.id}`;
      const expectedVersion = reserveVersion(versionKey, existing.version ?? 1);
      let latestVersion = expectedVersion;

      applyLocal((prev) => ({
        ...prev,
        schools: prev.schools.map((s) => (s.id === school.id ? { ...school, version: existing.version } : s)),
      }));

      enqueueDbOp(async () => {
        try {
          const saved = await updateSchoolOccInDb(school, expectedVersion);
          latestVersion = saved.version ?? expectedVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            schools: mergeByIdAndVersion(prev.schools, saved),
          }));
        } finally {
          releaseVersion(versionKey);
        }
      });

      pushUndo({
        label: `Update school ${school.id}`,
        undo: async () => {
          const cur = stateRef.current.schools.find((s) => s.id === school.id);
          if (!cur || (cur.version ?? 1) !== latestVersion) {
            throw new ConcurrencyConflictError(
              `Cannot undo school ${school.id}: modified by another Admin.`
            );
          }
          const saved = await updateSchoolOccInDb(existing, latestVersion);
          latestVersion = saved.version ?? latestVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            schools: mergeByIdAndVersion(prev.schools, saved),
          }));
        },
        redo: async () => {
          const cur = stateRef.current.schools.find((s) => s.id === school.id);
          if (!cur || (cur.version ?? 1) !== latestVersion) {
            throw new ConcurrencyConflictError(
              `Cannot redo school ${school.id}: modified by another Admin.`
            );
          }
          const saved = await updateSchoolOccInDb(school, latestVersion);
          latestVersion = saved.version ?? latestVersion + 1;
          applyLocal((prev) => ({
            ...prev,
            schools: mergeByIdAndVersion(prev.schools, saved),
          }));
        },
      });
    },
    [applyLocal, enqueueDbOp, pushUndo, rejectLocalSessionWrite, releaseVersion, reserveVersion]
  );

  /** Local-only hydrate after save_school_mode_config RPC (do not re-write schools via OCC). */
  const applySchoolModeLocal = useCallback(
    (school: School) => {
      applyLocal((prev) => ({
        ...prev,
        schools: prev.schools.map((row) =>
          row.id === school.id
            ? {
                ...row,
                supportedModes: school.supportedModes,
                modePeriods: school.modePeriods,
                version: school.version,
              }
            : row,
        ),
      }));
    },
    [applyLocal],
  );

  const bulkUpdateSchools = useCallback(
    (ids: string[], patch: Partial<School>) => {
      if (ids.length === 0) return;
      if (rejectLocalSessionWrite(ids)) return;
      const idSet = new Set(ids);
      const expected = stateRef.current.schools
        .filter((s) => idSet.has(s.id))
        .map((s) => ({ id: s.id, version: s.version ?? 1 }));

      setUndoStack([]);
      setRedoStack([]);
      applyLocal((prev) => ({
        ...prev,
        schools: prev.schools.map((s) => (idSet.has(s.id) ? { ...s, ...patch } : s)),
      }));

      enqueueDbOp(async () => {
        await bulkUpdateSchoolsOccInDb(expected, patch);
        await refreshFromDb({ silent: true });
      });
    },
    [applyLocal, enqueueDbOp, refreshFromDb, rejectLocalSessionWrite]
  );

  const loadLocalScheduleFixture = useCallback(() => {
    applyLocal((prev) => applyLocalScheduleFixture(prev));
  }, [applyLocal]);

  const removeLocalScheduleFixture = useCallback(() => {
    applyLocal((prev) => stripLocalScheduleFixture(prev));
  }, [applyLocal]);

  const markWorkforceTutorDirty = useCallback((tutorId: string, dirty: boolean) => {
    if (dirty) dirtyWorkforceTutorIdsRef.current.add(tutorId);
    else dirtyWorkforceTutorIdsRef.current.delete(tutorId);
  }, []);

  const saveTutorWorkforceConfig = useCallback(
    async (input: {
      tutorId: string;
      schedule: TutorSchedule;
      vacations: VacationPeriod[];
      exceptions: ScheduleException[];
      audit: ScheduleChangeAudit[];
    }): Promise<PersistenceResult<{ schedule: TutorSchedule; vacations: VacationPeriod[]; exceptions: ScheduleException[] }>> => {
      if (workforceSaveInFlightRef.current.has(input.tutorId)) {
        return {
          ok: false,
          confirmed: false,
          code: 'VALIDATION',
          errors: ['A save is already in progress for this tutor.'],
        };
      }

      const isLocalFixtureTutor =
        isLocalSessionId(input.tutorId) ||
        isLocalSessionId(input.schedule.id) ||
        input.schedule.id.startsWith('SCHD-LOCAL-');

      if (!supabase || isLocalFixtureTutor) {
        // Offline / LOCAL fixture tutors: session-only applyLocal — never call Production RPCs.
        applyLocal((prev) => ({
          ...prev,
          schedules: [...(prev.schedules ?? []).filter((item) => item.tutorId !== input.tutorId), input.schedule],
          vacations: [...(prev.vacations ?? []).filter((item) => item.tutorId !== input.tutorId), ...input.vacations],
          scheduleExceptions: [
            ...(prev.scheduleExceptions ?? []).filter((item) => item.tutorId !== input.tutorId),
            ...input.exceptions,
          ],
          scheduleAudit: [...(prev.scheduleAudit ?? []), ...input.audit],
        }));
        dirtyWorkforceTutorIdsRef.current.delete(input.tutorId);
        return {
          ok: true,
          confirmed: false,
          errors: [],
          value: {
            schedule: input.schedule,
            vacations: input.vacations,
            exceptions: input.exceptions,
          },
        };
      }

      const client = supabase;
      workforceSaveInFlightRef.current.add(input.tutorId);
      dirtyWorkforceTutorIdsRef.current.add(input.tutorId);
      try {
        const previous = stateRef.current;
        const result = await rpcSaveTutorWorkforceConfig(client, {
          schedule: input.schedule,
          vacations: input.vacations,
          exceptions: input.exceptions,
          previousVacations: (previous.vacations ?? []).filter((item) => item.tutorId === input.tutorId),
          previousExceptions: (previous.scheduleExceptions ?? []).filter((item) => item.tutorId === input.tutorId),
        });

        if (!result.ok || !result.value) {
          return result;
        }

        // Persistence is already committed. Reload is authoritative but non-fatal.
        let reloaded: Awaited<ReturnType<typeof rpcLoadWorkforceConfig>> | null = null;
        let reloadErrorMessage: string | undefined;
        try {
          reloaded = await rpcLoadWorkforceConfig(client);
          if (!reloaded.ok) {
            reloadErrorMessage = reloaded.errors[0];
          }
        } catch (err) {
          reloadErrorMessage = err instanceof Error ? err.message : 'Failed to reload workforce configuration after save.';
          reloaded = null;
        }

        const { confirmed, warnings } = resolveConfirmedWorkforceAfterSave({
          tutorId: input.tutorId,
          scheduleId: input.schedule.id,
          committed: result.value,
          reloaded,
          reloadErrorMessage,
        });

        applyLocal((prev) => ({
          ...prev,
          schedules: [
            ...(prev.schedules ?? []).filter((item) => item.tutorId !== input.tutorId),
            confirmed.schedule,
          ],
          vacations: [
            ...(prev.vacations ?? []).filter((item) => item.tutorId !== input.tutorId),
            ...confirmed.vacations,
          ],
          scheduleExceptions: [
            ...(prev.scheduleExceptions ?? []).filter((item) => item.tutorId !== input.tutorId),
            ...confirmed.exceptions,
          ],
          scheduleAudit: [...(prev.scheduleAudit ?? []), ...input.audit],
        }));
        dirtyWorkforceTutorIdsRef.current.delete(input.tutorId);
        return { ...result, value: confirmed, warnings: warnings.length ? warnings : undefined };
      } finally {
        workforceSaveInFlightRef.current.delete(input.tutorId);
      }
    },
    [applyLocal]
  );

  const deleteSchools = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      if (rejectLocalSessionWrite(ids)) return;
      const idSet = new Set(ids);
      setUndoStack([]);
      setRedoStack([]);
      applyLocal((prev) => ({
        ...prev,
        schools: prev.schools.filter((s) => !idSet.has(s.id)),
        assignments: prev.assignments.filter((a) => !idSet.has(a.schoolId)),
      }));
      enqueueDbOp(() => deleteSchoolsInDb(ids));
    },
    [applyLocal, enqueueDbOp, rejectLocalSessionWrite]
  );

  const isEmptyDb =
    !loading &&
    state.tutors.every((item) => isLocalSessionId(item.id)) &&
    state.schools.every((item) => isLocalSessionId(item.id)) &&
    state.assignments.every((item) => isLocalSessionId(item.id));

  return {
    state,
    loading,
    syncing,
    isEmptyDb,
    conflictMessage,
    clearConflict: () => setConflictMessage(null),
    realtimeStatus,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    refreshFromDb,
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
    applySchoolModeLocal,
    bulkUpdateSchools,
    deleteSchools,
    saveTutorWorkforceConfig,
    markWorkforceTutorDirty,
    loadLocalScheduleFixture,
    removeLocalScheduleFixture,
  };
}
