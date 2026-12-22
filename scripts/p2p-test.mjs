// Headless check of the live-session protocol (see p2p-peer.mjs).
// A host, an editor guest and a view-only guest connect through the public Nostr relays.
// Run: node scripts/p2p-test.mjs
import { fork } from 'node:child_process';

const APP = 'lawha.whiteboard/test-' + Math.random().toString(36).slice(2);
const PASSWORD = Math.random().toString(36).slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;

function spawn(roomId, mode) {
  const child = fork(new URL('./p2p-peer.mjs', import.meta.url), [APP, PASSWORD, roomId, mode], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  let waiters = [];
  child.on('message', (m) => {
    waiters.filter((w) => w.type === m.type).forEach((w) => w.resolve(m));
    waiters = waiters.filter((w) => w.type !== m.type);
  });
  const next = (type) => new Promise((resolve) => waiters.push({ type, resolve }));
  return {
    child,
    ready: next('ready'),
    send: (m) => child.send(m),
    ai: (prompt) => {
      const p = next('ai');
      child.send({ type: 'ai', prompt });
      return p;
    },
    state: () => {
      const p = next('state');
      child.send({ type: 'state' });
      return p;
    },
  };
}

async function waitFor(label, fn, ms = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return console.log('  ok  ', label, `(${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    await sleep(400);
  }
  console.log('  FAIL', label, '(timed out)');
  failed = true;
}
const check = (label, cond) => {
  console.log(cond ? '  ok  ' : '  FAIL', label);
  if (!cond) failed = true;
};

const host = spawn('board-' + Math.random().toString(36).slice(2), 'host');
const h = await host.ready;
console.log('room id:', h.roomId, '| host is admin:', h.isAdmin);
host.send({ type: 'set', id: 'a', text: 'made before anyone joined' });

const editor = spawn(h.roomId, 'guest');
await editor.ready;
await waitFor('guest 1 gets content made before it joined', async () => (await editor.state()).ids.includes('a'));
await waitFor('guest 1 is granted the editor role', async () => (await editor.state()).canEdit);
editor.send({ type: 'set', id: 'b', text: 'from editor' });
await waitFor("host receives guest 1's edit", async () => (await host.state()).ids.includes('b'));

const viewer = spawn(h.roomId, 'guest');
const v = await viewer.ready;
await waitFor('guest 2 gets the whole board', async () => {
  const s = await viewer.state();
  return s.ids.includes('a') && s.ids.includes('b');
});
await sleep(3000);
check('guest 2 stays view-only', !(await viewer.state()).canEdit);
viewer.send({ type: 'set', id: 'c', text: 'from viewer' });
await sleep(5000);
check("view-only guest's edit is not in host's board", !(await host.state()).ids.includes('c'));
check("view-only guest's edit is not in editor's board", !(await editor.state()).ids.includes('c'));
check("view-only guest's send was refused", (await viewer.state()).sendErrors > 0);

const answer = await editor.ai('mind map');
check("editor's AI request is answered by the host", answer.ok && answer.value.echo === 'mind map');
const refused = await viewer.ai('sneaky');
check("view-only guest's AI request is refused", !refused.ok);

host.send({ type: 'set', id: 'd', text: 'live' });
await waitFor('a live host edit reaches both guests', async () =>
  (await editor.state()).ids.includes('d') && (await viewer.state()).ids.includes('d'),
);

host.send({ type: 'ban', userId: v.userId });
await waitFor('kicked guest is told it was removed', async () => (await viewer.state()).banned, 30000);

for (const p of [host, editor, viewer]) p.send({ type: 'leave' });
await sleep(1500);
for (const p of [host, editor, viewer]) p.child.kill();
console.log(failed ? '\nSOME CHECKS FAILED' : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
