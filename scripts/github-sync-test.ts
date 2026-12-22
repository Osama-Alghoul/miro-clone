// Tests src/github/sync.ts against an in-memory fake of the GitHub REST API.
// Two "devices" (separate localStorage + separate Yjs docs) edit the same board.
// Run: npm run test:github
import './node-globals';
import * as Y from 'yjs';
import { GITHUB } from '../src/store/board';
import {
  boardHistory,
  fetchRemoteBoard,
  markDirty,
  markSynced,
  restoreVersion,
  saveConfig,
  syncBoard,
  boardPath,
} from '../src/github/sync';
import { base64ToBytes } from '../src/github/api';
import type { El } from '../src/types';

// ---------- fake GitHub ----------

interface Commit {
  sha: string;
  parent: string | null;
  tree: string;
  message: string;
  date: string;
}
const blobs = new Map<string, string>();
const trees = new Map<string, Map<string, string>>(); // tree sha -> path -> content
const commits = new Map<string, Commit>();
let head: string | null = null; // empty repository
let n = 0;
const id = (p: string) => `${p}${(++n).toString(16).padStart(8, '0')}`;
let beforePatch: (() => void) | null = null;
let patchCount = 0;

function makeCommit(parent: string | null, files: Map<string, string>, message: string) {
  const tree = id('t');
  trees.set(tree, files);
  const sha = id('c');
  commits.set(sha, { sha, parent, tree, message, date: new Date(Date.now() + n * 1000).toISOString() });
  return sha;
}

function filesAt(ref: string): Map<string, string> | null {
  const sha = ref === 'main' ? head : ref;
  if (!sha || !commits.has(sha)) return null;
  return trees.get(commits.get(sha)!.tree)!;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const decode = (b64: string) => new TextDecoder().decode(base64ToBytes(b64));

(globalThis as any).fetch = async (url: string, init: RequestInit = {}) => {
  const u = new URL(url);
  const method = init.method ?? 'GET';
  const body = init.body ? JSON.parse(String(init.body)) : undefined;
  const p = decodeURIComponent(u.pathname.replace('/repos/me/boards', ''));
  const accept = (init.headers as Record<string, string>)?.Accept ?? '';

  if (method === 'GET' && p === '/commits') {
    if (!head) return json(409, { message: 'Git Repository is empty.' });
    const path = u.searchParams.get('path')!;
    const out = [];
    for (let c: Commit | undefined = commits.get(head); c; c = c.parent ? commits.get(c.parent) : undefined) {
      const mine = trees.get(c.tree)!.get(path);
      const prev = c.parent ? trees.get(commits.get(c.parent)!.tree)!.get(path) : undefined;
      if (mine !== undefined && mine !== prev) out.push({ sha: c.sha, commit: { message: c.message, author: { date: c.date, name: 'me' } } });
    }
    return json(200, out.slice(0, Number(u.searchParams.get('per_page') ?? 30)));
  }
  if (method === 'GET' && p.startsWith('/contents/')) {
    const files = filesAt(u.searchParams.get('ref') ?? 'main');
    const content = files?.get(p.slice('/contents/'.length));
    if (content === undefined) return json(404, { message: 'Not Found' });
    if (accept.includes('raw')) return new Response(content, { status: 200 });
    return json(200, { content });
  }
  if (method === 'PUT' && p.startsWith('/contents/')) {
    if (head) return json(422, { message: 'exists' });
    head = makeCommit(null, new Map([[p.slice('/contents/'.length), decode(body.content)]]), body.message);
    return json(201, {});
  }
  if (method === 'GET' && p === '/git/ref/heads/main') {
    return head ? json(200, { object: { sha: head } }) : json(409, { message: 'Git Repository is empty.' });
  }
  if (method === 'GET' && p.startsWith('/git/commits/')) {
    const c = commits.get(p.slice('/git/commits/'.length));
    return c ? json(200, { sha: c.sha, tree: { sha: c.tree } }) : json(404, { message: 'Not Found' });
  }
  if (method === 'POST' && p === '/git/blobs') {
    const sha = id('b');
    blobs.set(sha, decode(body.content));
    return json(201, { sha });
  }
  if (method === 'POST' && p === '/git/trees') {
    const files = new Map(trees.get(body.base_tree));
    for (const e of body.tree) files.set(e.path, blobs.get(e.sha)!);
    const sha = id('t');
    trees.set(sha, files);
    return json(201, { sha });
  }
  if (method === 'POST' && p === '/git/commits') {
    const sha = id('c');
    commits.set(sha, { sha, parent: body.parents[0], tree: body.tree, message: body.message, date: new Date(Date.now() + n * 1000).toISOString() });
    return json(201, { sha });
  }
  if (method === 'PATCH' && p === '/git/refs/heads/main') {
    patchCount++;
    if (beforePatch) {
      const f = beforePatch;
      beforePatch = null;
      f();
    }
    if (commits.get(body.sha)!.parent !== head) return json(422, { message: 'Update is not a fast forward' });
    head = body.sha;
    return json(200, {});
  }
  return json(500, { message: `unmocked ${method} ${p}` });
};

// ---------- two devices ----------

class MemoryStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

/** Just what sync.ts needs from a Board, plus the dirty tracking App.tsx installs. */
class FakeBoard {
  doc = new Y.Doc();
  elements = this.doc.getMap<El>('elements');
  meta = this.doc.getMap('meta');
  readOnly = false;
  constructor(
    readonly id: string,
    readonly storage: MemoryStorage,
  ) {
    this.doc.on('update', (_u: Uint8Array, origin: unknown) => {
      if (origin !== GITHUB) on(this, () => markDirty(this.id));
    });
  }
  get name() {
    return (this.meta.get('name') as string) || 'Untitled board';
  }
  all() {
    return [...this.elements.values()].sort((a, b) => a.z - b.z);
  }
  add(id: string, text: string) {
    this.elements.set(id, { id, type: 'sticky', x: 0, y: 0, w: 200, h: 200, rotation: 0, z: this.elements.size, text });
  }
  replaceAll(els: El[], name?: string) {
    this.doc.transact(() => {
      this.elements.clear();
      els.forEach((e) => this.elements.set(e.id, e));
      if (name) this.meta.set('name', name);
    });
  }
  ids() {
    return [...this.elements.keys()].sort().join(',');
  }
}

/** Runs fn as this device (its localStorage + GitHub config). */
function on<T>(b: { storage: MemoryStorage }, fn: () => T): T {
  (globalThis as any).localStorage = b.storage;
  saveConfig({ token: 't', owner: 'me', repo: 'boards', branch: 'main', login: 'me', autoSync: true });
  return fn();
}

let failed = false;
function check(label: string, cond: boolean, detail = '') {
  console.log(cond ? '  ok  ' : '  FAIL', label, cond ? '' : detail);
  if (!cond) failed = true;
}

const BOARD = 'board123';
const A = new FakeBoard(BOARD, new MemoryStorage());
const sync = (b: FakeBoard, msg?: string) => on(b, () => syncBoard(b as any, msg));

// 1. first sync from device A into an empty repository
on(A, () => {
  A.meta.set('name', 'Plan');
  A.add('e1', 'one');
  A.add('e2', 'two');
});
check('first sync pushes', (await sync(A)) === 'pushed');
check('empty repository was initialized first', !!filesAt('main')?.get('README.md'));
const file1 = JSON.parse(filesAt('main')!.get(boardPath(BOARD))!);
check('board file has elements and Yjs state', file1.elements.length === 2 && typeof file1.ydoc === 'string');
const index1 = JSON.parse(filesAt('main')!.get('boards/index.json')!);
check('index lists the board by name', index1[0]?.id === BOARD && index1[0]?.name === 'Plan');

const commitsBefore = commits.size;
check('syncing again with no changes does nothing', (await sync(A)) === 'unchanged' && commits.size === commitsBefore);

// 2. device B opens the board from GitHub
const B = new FakeBoard(BOARD, new MemoryStorage());
await on(B, async () => {
  const res = await fetchRemoteBoard(BOARD);
  Y.applyUpdate(B.doc, base64ToBytes(res!.file.ydoc!), GITHUB);
  markSynced(B as any, res!.commit);
});
check('device B opens the same board', B.ids() === 'e1,e2');
check('device B has nothing to push right after opening', (await sync(B)) === 'unchanged');

// 3. both devices edit at the same time, including a delete
on(A, () => A.add('a1', 'from A'));
on(B, () => {
  B.elements.delete('e1');
  B.add('b1', 'from B');
});
check('A pushes its edit', (await sync(A)) === 'pushed');
check('B pulls A\'s edit, merges, and pushes', (await sync(B)) === 'pushed');
check('A pulls B\'s edit (and the delete)', (await sync(A)) === 'pulled');
check('both devices converge', A.ids() === 'a1,b1,e2' && B.ids() === 'a1,b1,e2', `A=${A.ids()} B=${B.ids()}`);

// 4. a delete alone is pushed (deletes don't change the Yjs state vector)
on(A, () => A.elements.delete('e2'));
check('a delete on its own is pushed', (await sync(A)) === 'pushed');
await sync(B);
check('the delete reaches B', B.ids() === 'a1,b1', B.ids());

// 5. someone else pushes between our read and our write
on(A, () => A.add('a2', 'race A'));
on(B, () => B.add('b2', 'race B'));
const patchesBefore = patchCount;
beforePatch = () => {
  // B's commit lands while A is committing
  const files = new Map(filesAt('main')!);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, base64ToBytes(JSON.parse(files.get(boardPath(BOARD))!).ydoc));
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(B.doc));
  files.set(boardPath(BOARD), JSON.stringify({ app: 'lawha', version: 1, id: BOARD, name: 'Plan', elements: [], ydoc: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64') }));
  head = makeCommit(head, files, 'concurrent push from B');
};
check('a rejected (non fast-forward) push is retried', (await sync(A)) === 'pushed' && patchCount - patchesBefore === 2);
check('the retry kept both edits', A.ids().includes('a2') && A.ids().includes('b2'), A.ids());

// 6. edits made while a push is in flight are not lost
on(A, () => A.add('a3', 'before push'));
// a4 is typed after the board was serialized, while the commit is on its way
beforePatch = () => on(A, () => A.add('a4', 'typed while pushing'));
await sync(A);
const pushedFile = JSON.parse(filesAt('main')!.get(boardPath(BOARD))!);
check('the in-flight push did not contain the late edit', !pushedFile.elements.some((e: El) => e.id === 'a4'));
check('an edit made during a push is pushed next time', (await sync(A)) === 'pushed');
const latestFile = JSON.parse(filesAt('main')!.get(boardPath(BOARD))!);
check('GitHub has the edit made during the push', latestFile.elements.some((e: El) => e.id === 'a4'));

// 7. history and restore
const history = await on(A, () => boardHistory(BOARD));
check('history lists the board\'s commits, newest first', history.length >= 6 && history[history.length - 1].message.includes('Plan'));
await on(A, () => restoreVersion(A as any, history[history.length - 1].sha));
check('restoring the first version brings back its elements', A.ids() === 'e1,e2', A.ids());

console.log(failed ? '\nSOME CHECKS FAILED' : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
