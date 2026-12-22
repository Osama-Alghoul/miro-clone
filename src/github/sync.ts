import * as Y from 'yjs';
import { create } from 'zustand';
import { GITHUB, type Board } from '../store/board';
import { parseBoardFile } from '../io/file';
import type { BoardFile } from '../types';
import { GitHub, GitHubError, base64ToBytes, bytesToBase64, type CommitInfo, type GitHubConfig } from './api';

/*
 * GitHub storage: one repo holds many boards.
 *   boards/<id>.lawha.json   the board: readable elements + the Yjs state (for merging)
 *   boards/index.json        [{ id, name, updatedAt }] so boards can be listed by name
 *
 * A sync pulls first: if the file changed since our last sync (on another device, or
 * by a collaborator), its Yjs state is merged into the local board. Then, if anything
 * is new locally, it pushes the merged board as a single commit.
 */

const CONFIG_KEY = 'lawha.github';
const linkKey = (id: string) => `lawha.gh.${id}`;
export const BOARDS_DIR = 'boards';
const INDEX_PATH = `${BOARDS_DIR}/index.json`;
export const boardPath = (id: string) => `${BOARDS_DIR}/${id}.lawha.json`;

export interface StoredConfig extends GitHubConfig {
  login: string;
  autoSync: boolean;
}

/** What we know about a board's GitHub copy. */
interface BoardLink {
  /** the commit our last sync pulled or pushed */
  lastCommit: string | null;
  /**
   * true once the board changed in a way GitHub doesn't have yet (set by Board on every
   * update not merged from GitHub). A state vector can't tell us this: deletes don't change it.
   */
  dirty: boolean;
}

// ---------- config (token stays in this browser only) ----------

export const useGitHubConfig = create<{ config: StoredConfig | null }>(() => ({ config: loadConfig() }));

function loadConfig(): StoredConfig | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
    return c?.token && c?.owner && c?.repo ? c : null;
  } catch {
    return null;
  }
}

export function saveConfig(c: StoredConfig | null) {
  if (c) localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
  else localStorage.removeItem(CONFIG_KEY);
  useGitHubConfig.setState({ config: c });
}

function client(): GitHub {
  const c = useGitHubConfig.getState().config;
  if (!c) throw new Error('GitHub is not connected');
  return new GitHub(c);
}

/** Checks a token + repo, returning the details to store. Creates the repo if asked. */
export async function connect(input: { token: string; owner?: string; repo: string; createIfMissing?: boolean }) {
  const probe = new GitHub({ token: input.token, owner: input.owner || '-', repo: input.repo, branch: 'main' });
  const user = await probe.getUser();
  const owner = input.owner?.trim() || user.login;
  const gh = new GitHub({ token: input.token, owner, repo: input.repo, branch: 'main' });
  let repo;
  try {
    repo = await gh.getRepo();
  } catch (e) {
    if (!(e instanceof GitHubError && e.status === 404) || !input.createIfMissing) throw e;
    if (owner !== user.login) throw e;
    repo = await gh.createRepo();
  }
  if (repo.permissions && repo.permissions.push === false) {
    throw new GitHubError('This token can read the repository but not write to it', 403);
  }
  return { token: input.token, owner, repo: input.repo, branch: repo.default_branch || 'main', login: user.login };
}

// ---------- per-board link ----------

function getLink(id: string): BoardLink {
  try {
    return { lastCommit: null, dirty: true, ...JSON.parse(localStorage.getItem(linkKey(id)) || '{}') };
  } catch {
    return { lastCommit: null, dirty: true };
  }
}

function setLink(id: string, link: BoardLink) {
  localStorage.setItem(linkKey(id), JSON.stringify(link));
}

/** Called by Board for every change that did not come from GitHub. */
export function markDirty(id: string) {
  const link = getLink(id);
  if (!link.dirty) setLink(id, { ...link, dirty: true });
}

export function forgetLink(id: string) {
  localStorage.removeItem(linkKey(id));
}

export function isLinked(id: string) {
  return !!getLink(id).lastCommit;
}

/** Records that the board now matches a GitHub commit (used after opening a board from GitHub). */
export function markSynced(board: Board, commit: string | null) {
  setLink(board.id, { lastCommit: commit, dirty: false });
}

// ---------- sync status (for the current board) ----------

export type SyncState = 'idle' | 'syncing' | 'synced' | 'error';
export const useSyncStatus = create<{ state: SyncState; at: number | null; error: string | null }>(() => ({
  state: 'idle',
  at: null,
  error: null,
}));

// ---------- file format ----------

function toFile(board: Board): BoardFile {
  return {
    app: 'lawha',
    version: 1,
    id: board.id,
    name: board.name,
    elements: board.all(),
    ydoc: bytesToBase64(Y.encodeStateAsUpdate(board.doc)),
  };
}

/** Merges a board file from GitHub into the local board. */
function mergeInto(board: Board, file: BoardFile) {
  if (file.ydoc) {
    Y.applyUpdate(board.doc, base64ToBytes(file.ydoc), GITHUB);
    return;
  }
  // a file without Yjs state (hand-edited, or from elsewhere): add elements we don't have
  board.doc.transact(() => {
    for (const el of file.elements) if (!board.elements.has(el.id)) board.elements.set(el.id, el);
  }, GITHUB);
}

// ---------- sync ----------

const running = new Map<string, Promise<'pushed' | 'pulled' | 'unchanged'>>();

/** Pull + merge + push. Concurrent calls for the same board share one run. */
export function syncBoard(board: Board, message?: string): Promise<'pushed' | 'pulled' | 'unchanged'> {
  const cur = running.get(board.id);
  if (cur) return cur;
  const p = doSync(board, message).finally(() => running.delete(board.id));
  running.set(board.id, p);
  return p;
}

async function doSync(board: Board, message?: string, attempt = 0): Promise<'pushed' | 'pulled' | 'unchanged'> {
  if (board.readOnly) throw new Error('read-only');
  const gh = client();
  const path = boardPath(board.id);
  const link = getLink(board.id);
  useSyncStatus.setState({ state: 'syncing', error: null });
  try {
    // 1. pull: has the GitHub copy changed since our last sync?
    const [latest] = await gh.commitsFor(path, 1);
    let pulled = false;
    if (latest && latest.sha !== link.lastCommit) {
      const text = await gh.readFile(path, latest.sha);
      const file = text ? parseBoardFile(text) : null;
      if (file) {
        mergeInto(board, file);
        pulled = true;
      }
    }

    // 2. push, if the board has changes GitHub doesn't have
    if (latest && !getLink(board.id).dirty) {
      setLink(board.id, { lastCommit: latest.sha, dirty: false });
      useSyncStatus.setState({ state: 'synced', at: Date.now() });
      return pulled ? 'pulled' : 'unchanged';
    }

    // edits made while the commit is in flight must stay dirty, so clear the flag first
    setLink(board.id, { lastCommit: latest?.sha ?? link.lastCommit, dirty: false });
    const indexText = await gh.readFile(INDEX_PATH);
    const index = upsertIndex(indexText, { id: board.id, name: board.name, updatedAt: Date.now() });
    let commit: string;
    try {
      commit = await gh.commitFiles(
        [
          { path, content: JSON.stringify(toFile(board)) },
          { path: INDEX_PATH, content: JSON.stringify(index, null, 2) + '\n' },
        ],
        message?.trim() || `Update “${board.name}”`,
      );
    } catch (e) {
      markDirty(board.id);
      throw e;
    }
    setLink(board.id, { ...getLink(board.id), lastCommit: commit });
    useSyncStatus.setState({ state: 'synced', at: Date.now() });
    return 'pushed';
  } catch (e) {
    // someone pushed between our read and our write: pull again and retry once
    if (e instanceof GitHubError && e.status === 422 && attempt === 0) return doSync(board, message, 1);
    useSyncStatus.setState({ state: 'error', error: describeError(e) });
    throw e;
  }
}

interface IndexEntry {
  id: string;
  name: string;
  updatedAt: number;
}

function upsertIndex(text: string | null, entry: IndexEntry): IndexEntry[] {
  let list: IndexEntry[] = [];
  try {
    const parsed = text ? JSON.parse(text) : [];
    if (Array.isArray(parsed)) list = parsed.filter((e) => e && typeof e.id === 'string');
  } catch {
    /* rebuild a broken index */
  }
  return [...list.filter((e) => e.id !== entry.id), entry].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function describeError(e: unknown): string {
  if (e instanceof GitHubError) {
    if (e.status === 401) return 'GitHub rejected the token (expired or revoked?)';
    if (e.status === 403) return `GitHub refused: ${e.message}. Check the token has "Contents: Read and write" for this repository.`;
    if (e.status === 404) return 'Repository not found, or the token has no access to it';
    return `GitHub: ${e.message}`;
  }
  if (e instanceof TypeError) return 'Could not reach GitHub. Are you offline?';
  return String((e as Error)?.message ?? e);
}

// ---------- listing, opening, history ----------

export async function listRemoteBoards(): Promise<IndexEntry[]> {
  const gh = client();
  const indexText = await gh.readFile(INDEX_PATH);
  if (indexText) {
    try {
      const list = JSON.parse(indexText);
      if (Array.isArray(list)) return list;
    } catch {
      /* fall back to the folder listing */
    }
  }
  const names = await gh.listDir(BOARDS_DIR);
  return names
    .filter((n) => n.endsWith('.lawha.json'))
    .map((n) => ({ id: n.replace(/\.lawha\.json$/, ''), name: n.replace(/\.lawha\.json$/, ''), updatedAt: 0 }));
}

export async function fetchRemoteBoard(id: string): Promise<{ file: BoardFile; commit: string | null } | null> {
  const gh = client();
  const path = boardPath(id);
  const [latest] = await gh.commitsFor(path, 1);
  const text = await gh.readFile(path, latest?.sha);
  const file = text ? parseBoardFile(text) : null;
  return file ? { file, commit: latest?.sha ?? null } : null;
}

export function boardHistory(id: string): Promise<CommitInfo[]> {
  return client().commitsFor(boardPath(id), 50);
}

/** Puts an old version's content back into the board (as a normal, undoable edit). */
export async function restoreVersion(board: Board, commit: string) {
  const text = await client().readFile(boardPath(board.id), commit);
  const file = text ? parseBoardFile(text) : null;
  if (!file) throw new Error('That version could not be read');
  board.replaceAll(file.elements, file.name);
}

export function repoUrl(c: GitHubConfig) {
  return `https://github.com/${c.owner}/${c.repo}`;
}

export function fileUrl(c: GitHubConfig, boardId: string) {
  return `${repoUrl(c)}/blob/${c.branch}/${boardPath(boardId)}`;
}
