import type { BoardState } from '../types';
import { isLocalSessionId } from './localScheduleFixture.ts';

const STORAGE_KEY = 'tsab_board_state_v1';
const DB_NAME = 'tsab_local_db';
const STORE_NAME = 'board_store';
const DB_RECORD_KEY = 'current_state';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveToIndexedDB(state: BoardState): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(state, DB_RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // localStorage remains primary synchronous persistence
  }
}

export async function loadFromIndexedDB(): Promise<BoardState | null> {
  try {
    const db = await openDB();
    const result = await new Promise<BoardState | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DB_RECORD_KEY);
      req.onsuccess = () => resolve((req.result as BoardState | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

function cacheableBoardState(state: BoardState): BoardState {
  // Schedule edits and local session fixtures are not Production persistence.
  return {
    tutors: state.tutors.filter((item) => !isLocalSessionId(item.id)),
    schools: state.schools.filter((item) => !isLocalSessionId(item.id)),
    assignments: state.assignments.filter(
      (item) => !isLocalSessionId(item.id) && !isLocalSessionId(item.tutorId) && !isLocalSessionId(item.schoolId),
    ),
    lastUpdated: state.lastUpdated,
  };
}

export function saveBoardState(state: BoardState): void {
  const cached = cacheableBoardState(state);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cached));
  } catch {
    // ignore quota error and rely on IndexedDB
  }
  void saveToIndexedDB(cached);
}

export function loadBoardStateSync(): BoardState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BoardState>;
    if (Array.isArray(parsed.tutors) && Array.isArray(parsed.schools) && Array.isArray(parsed.assignments)) {
      return {
        tutors: parsed.tutors,
        schools: parsed.schools,
        assignments: parsed.assignments,
        lastUpdated: parsed.lastUpdated ?? new Date().toISOString(),
        schedules: parsed.schedules,
        scheduleExceptions: parsed.scheduleExceptions,
        vacations: parsed.vacations,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearLocalBoardCache(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    if (typeof indexedDB !== 'undefined') {
      indexedDB.deleteDatabase(DB_NAME);
    }
  } catch {
    // ignore IndexedDB errors
  }
}

export function exportStateAsJson(state: BoardState): string {
  return JSON.stringify(state, null, 2);
}

export function parseStateFromJson(jsonText: string): BoardState {
  const parsed = JSON.parse(jsonText) as Partial<BoardState>;
  if (!Array.isArray(parsed.tutors) || !Array.isArray(parsed.schools) || !Array.isArray(parsed.assignments)) {
    throw new Error('Invalid JSON format: expected { tutors, schools, assignments } arrays.');
  }
  return {
    tutors: parsed.tutors,
    schools: parsed.schools,
    assignments: parsed.assignments,
    lastUpdated: parsed.lastUpdated ?? new Date().toISOString(),
    schedules: parsed.schedules,
    scheduleExceptions: parsed.scheduleExceptions,
    vacations: parsed.vacations,
  };
}
