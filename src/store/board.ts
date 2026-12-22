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

/** Dot voting state, kept in the board's meta map so it syncs to everyone. */
export interface VotingState {
  active: boolean;
  perPerson: number;
}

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
  /** dot votes: `${elementId}|${voterId}` → count; one key per voter so concurrent votes never collide */
  readonly votes: Y.Map<number>;
  readonly undo: Y.UndoManager;
  readonly persistence: IndexeddbPersistence;
  readonly ready: Promise<void>;
  /** True while in a live session without edit rights: every mutation becomes a no-op. */
  readOnly = false;

  constructor(id: string) {
    this.id = id;
    this.elements = this.doc.getMap<El>('elements');
    this.meta = this.doc.getMap('meta');
    this.votes = this.doc.getMap<number>('votes');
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

  // ---------- dot voting (not undoable: the undo manager only tracks elements) ----------

  get voting(): VotingState | null {
    return (this.meta.get('voting') as VotingState | undefined) ?? null;
  }

  startVoting(perPerson: number) {
    if (this.readOnly) return;
    this.doc.transact(() => {
      this.votes.clear();
      this.meta.set('voting', { active: true, perPerson });
    }, LOCAL);
  }

  endVoting() {
    const v = this.voting;
    if (this.readOnly || !v) return;
    this.doc.transact(() => this.meta.set('voting', { ...v, active: false }), LOCAL);
  }

  clearVotes() {
    if (this.readOnly) return;
    this.doc.transact(() => {
      this.votes.clear();
      this.meta.delete('voting');
    }, LOCAL);
  }

  /** Total votes per element, ignoring elements that no longer exist. */
  voteTotals(): Map<string, number> {
    const totals = new Map<string, number>();
    this.votes.forEach((n, key) => {
      const id = key.slice(0, key.indexOf('|'));
      if (this.elements.has(id)) totals.set(id, (totals.get(id) ?? 0) + n);
    });
    return totals;
  }

  myVotes(voter: string): Map<string, number> {
    const mine = new Map<string, number>();
    const suffix = `|${voter}`;
    this.votes.forEach((n, key) => {
      if (key.endsWith(suffix)) {
        const id = key.slice(0, -suffix.length);
        if (this.elements.has(id)) mine.set(id, n);
      }
    });
    return mine;
  }

  /** Adds (+1) or takes back (-1) one of this voter's votes; false when not allowed. */
  vote(elementId: string, voter: string, delta: 1 | -1): boolean {
    const v = this.voting;
    if (this.readOnly || !v?.active || !this.elements.has(elementId)) return false;
    const key = `${elementId}|${voter}`;
    const cur = this.votes.get(key) ?? 0;
    if (delta < 0 && cur === 0) return false;
    if (delta > 0) {
      let used = 0;
      this.myVotes(voter).forEach((n) => (used += n));
      if (used >= v.perPerson) return false;
    }
    this.doc.transact(() => {
      if (cur + delta === 0) this.votes.delete(key);
      else this.votes.set(key, cur + delta);
    }, LOCAL);
    return true;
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
