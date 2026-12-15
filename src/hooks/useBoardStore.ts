import { useCallback, useEffect, useRef, useState } from 'react';
import type { Assignment, BoardState, School, Tutor } from '../types';
import { loadBoardStateSync, loadFromIndexedDB, saveBoardState } from '../utils/storage';

const MAX_HISTORY = 60;

export function useBoardStore(initialSeed: BoardState) {
  const [state, setState] = useState<BoardState>(() => loadBoardStateSync() ?? initialSeed);
  const [history, setHistory] = useState<BoardState[]>([]);
  const [future, setFuture] = useState<BoardState[]>([]);
  const hydratedRef = useRef(false);

  // Hydrate from IndexedDB if localStorage was empty
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    const syncState = loadBoardStateSync();
    if (!syncState) {
      void loadFromIndexedDB().then((idbState) => {
        if (idbState) {
          setState(idbState);
          saveBoardState(idbState);
        }
      });
    }
  }, []);

  // Persist on every change
  useEffect(() => {
    saveBoardState(state);
  }, [state]);

  const commit = useCallback((updater: (prev: BoardState) => BoardState) => {
    setState((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      const stamped: BoardState = { ...next, lastUpdated: new Date().toISOString() };
      setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
      setFuture([]);
      return stamped;
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setState((current) => {
        setFuture((f) => [current, ...f]);
        return previous;
      });
      return h.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setState((current) => {
        setHistory((h) => [...h, current]);
        return next;
      });
      return f.slice(1);
    });
  }, []);

  // Global keyboard shortcuts Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z
  useEffect(() => {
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
  }, [undo, redo]);

  // Actions
  const replaceAll = useCallback(
    (nextState: BoardState) => {
      commit(() => nextState);
    },
    [commit]
  );

  const resetToSeed = useCallback(() => {
    commit(() => ({ ...initialSeed, lastUpdated: new Date().toISOString() }));
  }, [commit, initialSeed]);

  const addAssignment = useCallback(
    (assignment: Omit<Assignment, 'id'> & { id?: string }) => {
      commit((prev) => {
        const id = assignment.id ?? `ASG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        return {
          ...prev,
          assignments: [...prev.assignments, { ...assignment, id }],
        };
      });
    },
    [commit]
  );

  const updateAssignment = useCallback(
    (id: string, patch: Partial<Assignment>) => {
      commit((prev) => ({
        ...prev,
        assignments: prev.assignments.map((a) => (a.id === id ? { ...a, ...patch } : a)),
      }));
    },
    [commit]
  );

  const removeAssignment = useCallback(
    (id: string) => {
      commit((prev) => ({
        ...prev,
        assignments: prev.assignments.filter((a) => a.id !== id),
      }));
    },
    [commit]
  );

  const moveAssignment = useCallback(
    (assignmentId: string, targetSchoolId: string, targetRole?: 'Main' | 'Support', dates?: string[]) => {
      commit((prev) => ({
        ...prev,
        assignments: prev.assignments.map((a) => {
          if (a.id !== assignmentId) return a;
          const nextRole = targetRole ?? a.role;
          return {
            ...a,
            schoolId: targetSchoolId,
            role: nextRole,
            dates: dates ?? (nextRole === 'Main' ? [] : a.dates),
          };
        }),
      }));
    },
    [commit]
  );

  const upsertTutor = useCallback(
    (tutor: Tutor) => {
      commit((prev) => {
        const exists = prev.tutors.some((t) => t.id === tutor.id);
        return {
          ...prev,
          tutors: exists
            ? prev.tutors.map((t) => (t.id === tutor.id ? tutor : t))
            : [...prev.tutors, tutor],
        };
      });
    },
    [commit]
  );

  const bulkUpdateTutors = useCallback(
    (ids: string[], patch: Partial<Tutor>) => {
      const idSet = new Set(ids);
      commit((prev) => ({
        ...prev,
        tutors: prev.tutors.map((t) => (idSet.has(t.id) ? { ...t, ...patch } : t)),
      }));
    },
    [commit]
  );

  const deleteTutors = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      commit((prev) => ({
        ...prev,
        tutors: prev.tutors.filter((t) => !idSet.has(t.id)),
        assignments: prev.assignments.filter((a) => !idSet.has(a.tutorId)),
      }));
    },
    [commit]
  );

  const upsertSchool = useCallback(
    (school: School) => {
      commit((prev) => {
        const exists = prev.schools.some((s) => s.id === school.id);
        return {
          ...prev,
          schools: exists
            ? prev.schools.map((s) => (s.id === school.id ? school : s))
            : [...prev.schools, school],
        };
      });
    },
    [commit]
  );

  const bulkUpdateSchools = useCallback(
    (ids: string[], patch: Partial<School>) => {
      const idSet = new Set(ids);
      commit((prev) => ({
        ...prev,
        schools: prev.schools.map((s) => (idSet.has(s.id) ? { ...s, ...patch } : s)),
      }));
    },
    [commit]
  );

  const deleteSchools = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      commit((prev) => ({
        ...prev,
        schools: prev.schools.filter((s) => !idSet.has(s.id)),
        assignments: prev.assignments.filter((a) => !idSet.has(a.schoolId)),
      }));
    },
    [commit]
  );

  return {
    state,
    canUndo: history.length > 0,
    canRedo: future.length > 0,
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
  };
}
