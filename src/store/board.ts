import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { nanoid } from 'nanoid';
import type { El } from '../types';

/** Transaction origin for edits made by this user (tracked by undo). */
export const LOCAL = Symbol('local');
/** Transaction origin for updates received from peers (not tracked by undo, not re-broadcast). */
export const REMOTE = Symbol('remote');
/** Transaction origin for changes merged in from GitHub (not undoable, but shared with peers). */
export const GITHUB = Symbol('github');

export interface BoardMeta {
  id: string;
  name: string;
  updatedAt: number;
}

const INDEX_KEY = 'lawha.boards';

export function listBoards(): BoardMeta[] {
  try {
    const list = JSON.parse(localStorage.getItem(INDEX_KEY) || '[]') as BoardMeta[];
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function saveIndex(list: BoardMeta[]) {
  localStorage.setItem(INDEX_KEY, JSON.stringify(list));
}

export function upsertBoardMeta(meta: BoardMeta) {
  const list = listBoards().filter((b) => b.id !== meta.id);
  list.push(meta);
  saveIndex(list);
}

export function deleteBoardMeta(id: string) {
  saveIndex(listBoards().filter((b) => b.id !== id));
  indexedDB.deleteDatabase(dbName(id));
}

const dbName = (id: string) => `lawha-board-${id}`;

/**
 * A live board: a Yjs document persisted to IndexedDB.
 * Phase 2 attaches a P2P provider to the same `doc`.
 */
export class Board {
  readonly id: string;
  readonly doc = new Y.Doc();
  readonly elements: Y.Map<El>;
  readonly meta: Y.Map<unknown>;
  readonly undo: Y.UndoManager;
  readonly persistence: IndexeddbPersistence;
  readonly ready: Promise<void>;
  /** True while in a live session without edit rights: every mutation becomes a no-op. */
  readOnly = false;

  constructor(id: string) {
    this.id = id;
    this.elements = this.doc.getMap<El>('elements');
    this.meta = this.doc.getMap('meta');
    this.undo = new Y.UndoManager(this.elements, {
      trackedOrigins: new Set([LOCAL]),
      captureTimeout: 400,
    });
    this.persistence = new IndexeddbPersistence(dbName(id), this.doc);
    this.ready = this.persistence.whenSynced.then(() => undefined);
    this.doc.on('update', () => this.touch());
  }

  private touchTimer: ReturnType<typeof setTimeout> | undefined;
  private touch() {
    clearTimeout(this.touchTimer);
    this.touchTimer = setTimeout(() => {
      upsertBoardMeta({ id: this.id, name: this.name, updatedAt: Date.now() });
    }, 500);
  }

  get name(): string {
    return (this.meta.get('name') as string) || 'Untitled board';
  }

  set name(v: string) {
    if (this.readOnly) return;
    this.doc.transact(() => this.meta.set('name', v), LOCAL);
  }

  all(): El[] {
    return Array.from(this.elements.values()).sort((a, b) => a.z - b.z);
  }

  get(id: string): El | undefined {
    return this.elements.get(id);
  }

  maxZ(): number {
    let z = 0;
    this.elements.forEach((e) => (z = Math.max(z, e.z)));
    return z;
  }

  minZ(): number {
    let z = 0;
    this.elements.forEach((e) => (z = Math.min(z, e.z)));
    return z;
  }

  add(els: Omit<El, 'id' | 'z'> & Partial<Pick<El, 'id' | 'z'>>): El;
  add(els: (Omit<El, 'id' | 'z'> & Partial<Pick<El, 'id' | 'z'>>)[]): El[];
  add(input: any): any {
    const list = Array.isArray(input) ? input : [input];
    let z = this.maxZ();
    const created: El[] = list.map((e: El) => ({ ...e, id: e.id ?? nanoid(10), z: e.z ?? ++z }));
    if (this.readOnly) return Array.isArray(input) ? [] : created[0];
    this.doc.transact(() => created.forEach((e) => this.elements.set(e.id, e)), LOCAL);
    return Array.isArray(input) ? created : created[0];
  }

  update(id: string, patch: Partial<El>) {
    this.updateMany([[id, patch]]);
  }

  updateMany(patches: [string, Partial<El>][]) {
    if (this.readOnly) return;
    this.doc.transact(() => {
      for (const [id, patch] of patches) {
        const cur = this.elements.get(id);
        if (cur) this.elements.set(id, { ...cur, ...patch });
      }
    }, LOCAL);
  }

  remove(ids: string[]) {
    if (this.readOnly) return;
    const set = new Set(ids);
    this.doc.transact(() => {
      ids.forEach((id) => this.elements.delete(id));
      // detach connectors bound to removed elements
      this.elements.forEach((e) => {
        if ((e.startId && set.has(e.startId)) || (e.endId && set.has(e.endId))) {
          const { startId, endId, ...rest } = e;
          this.elements.set(e.id, {
            ...rest,
            ...(startId && !set.has(startId) ? { startId } : {}),
            ...(endId && !set.has(endId) ? { endId } : {}),
          });
        }
      });
    }, LOCAL);
  }

  replaceAll(els: El[], name?: string) {
    if (this.readOnly) return;
    this.doc.transact(() => {
      this.elements.clear();
      els.forEach((e) => this.elements.set(e.id, e));
      if (name) this.meta.set('name', name);
    }, LOCAL);
  }

  undoStep() {
    if (!this.readOnly) this.undo.undo();
  }

  redoStep() {
    if (!this.readOnly) this.undo.redo();
  }

  destroy() {
    this.undo.destroy();
    this.persistence.destroy();
    this.doc.destroy();
  }
}

export function newBoardId() {
  return nanoid(12);
}
