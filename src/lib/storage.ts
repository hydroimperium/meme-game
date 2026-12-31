import type { RoomState } from './gameState.ts';

const DB_NAME = 'memeparty-db';
const DB_VERSION = 1;
const PACK_STORE = 'packs';
const PACK_KEY = 'current';

const PLAYER_ID_KEY = 'memeparty_player_id';
const PLAYER_NAME_KEY = 'memeparty_player_name';
const HOST_SESSION_KEY = 'memeparty_host_session';

export interface StoredCard {
  id: string;
  name: string;
  mime: string;
  blob: Blob;
}

export interface StoredPack {
  name: string;
  updatedAt: number;
  items: StoredCard[];
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PACK_STORE)) {
        db.createObjectStore(PACK_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function savePackToDb(pack: StoredPack): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readwrite');
    tx.objectStore(PACK_STORE).put(pack, PACK_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function loadPackFromDb(): Promise<StoredPack | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PACK_STORE, 'readonly');
      const req = tx.objectStore(PACK_STORE).get(PACK_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredPack | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function clearPackFromDb(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PACK_STORE, 'readwrite');
      tx.objectStore(PACK_STORE).delete(PACK_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore storage errors in restricted browsing modes
  }
}

export function getOrCreatePlayerId(): string {
  try {
    const existing = localStorage.getItem(PLAYER_ID_KEY);
    if (existing && existing.length >= 8) return existing;
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(PLAYER_ID_KEY, id);
    return id;
  } catch {
    return `p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getSavedPlayerName(): string {
  try {
    return localStorage.getItem(PLAYER_NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function savePlayerName(name: string): void {
  try {
    localStorage.setItem(PLAYER_NAME_KEY, name.trim().slice(0, 20));
  } catch {
    // ignore
  }
}

export function saveHostSession(state: RoomState): void {
  try {
    // Situations are static built-ins, omit them from sessionStorage to keep writes tiny.
    const slim = { ...state, allSituations: [] };
    sessionStorage.setItem(HOST_SESSION_KEY, JSON.stringify(slim));
  } catch {
    // ignore quota issues
  }
}

export function loadHostSession(): Omit<RoomState, 'allSituations'> | null {
  try {
    const raw = sessionStorage.getItem(HOST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Omit<RoomState, 'allSituations'>;
    if (!parsed || typeof parsed.code !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearHostSession(): void {
  try {
    sessionStorage.removeItem(HOST_SESSION_KEY);
  } catch {
    // ignore
  }
}
