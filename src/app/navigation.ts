import { newBoardId, upsertBoardMeta } from '../store/board';
import { rememberHandle } from '../io/file';
import type { BoardFile } from '../types';

/** Board contents waiting to be written once the board with this id opens. */
export const pendingImports = new Map<string, BoardFile>();
/** For boards opened from GitHub: the commit their pending contents came from. */
export const pendingGitHubCommits = new Map<string, string | null>();

export function boardHash(id: string) {
  return `#/b/${id}`;
}

export function createBoard(name?: string) {
  const id = newBoardId();
  upsertBoardMeta({ id, name: name ?? '', updatedAt: Date.now() });
  if (name) pendingImports.set(id, { app: 'lawha', version: 1, name, elements: [] });
  location.hash = boardHash(id);
}

export function openImportedBoard(file: BoardFile, handle?: unknown) {
  const id = newBoardId();
  pendingImports.set(id, file);
  rememberHandle(id, handle);
  upsertBoardMeta({ id, name: file.name, updatedAt: Date.now() });
  location.hash = boardHash(id);
}

export type Route = { page: 'home' } | { page: 'board'; id: string; session?: { roomId: string; key: string } };

export function parseRoute(hash: string): Route {
  const m = hash.match(/^#\/b\/([\w-]+)(?:\?(.*))?$/);
  if (!m) return { page: 'home' };
  const q = new URLSearchParams(m[2] ?? '');
  const roomId = q.get('s');
  const key = q.get('k');
  return { page: 'board', id: m[1], ...(roomId && key ? { session: { roomId, key } } : {}) };
}
