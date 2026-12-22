// Browser globals the AI modules touch when they load (board, i18n, canvas helpers).
const g = globalThis as any;
g.window ??= g;
g.innerWidth = 1200;
g.innerHeight = 800;
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
};
g.document ??= { documentElement: {} };
// y-indexeddb opens a database; a request that never completes keeps boards in memory only
g.indexedDB = { open: () => ({}), deleteDatabase: () => ({}) };
