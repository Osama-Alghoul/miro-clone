// One peer of the session protocol test, run as a child process by p2p-test.mjs.
// Mirrors src/session/session.ts: Yjs over 'ysv'/'yup' actions, edits need admin/editor,
// and shared AI as an 'ai' request action that only editors may send to the host.
import * as Y from 'yjs';
import { joinRoom, roles } from 'trystero';
import { RTCPeerConnection } from 'werift';

const [, , APP, PASSWORD, roomId, mode] = process.argv;
const host = mode === 'host';
const REMOTE = Symbol('remote');
const EDIT = ['admin', 'editor'];
const bytes = (d) => (d instanceof Uint8Array ? d : new Uint8Array(d));

const doc = new Y.Doc();
const els = doc.getMap('elements');
const room = joinRoom(
  { appId: APP, password: PASSWORD, identity: 'none', rtcPolyfill: RTCPeerConnection, use: [roles(host ? { selfAsAdmin: true } : {})] },
  roomId,
);
const yup = room.makeAction('yup', { roles: EDIT });
const ysv = room.makeAction('ysv');
const ai = room.makeAction('ai', { kind: 'request', roles: EDIT });
let myRoles = host ? ['admin'] : [];
let sendErrors = 0;
let banned = false;
const canEdit = () => myRoles.some((r) => EDIT.includes(r));
let myUserId = null;
room.onRoleChange(({ userId, roles: r }) => userId === myUserId && (myRoles = r));
room.onError((e) => e.code === 'banned' && (banned = true));
doc.on('update', (u, origin) => {
  if (origin === REMOTE) return;
  yup.send(u).catch(() => sendErrors++);
});
yup.onMessage((d) => Y.applyUpdate(doc, bytes(d), REMOTE));
ysv.onMessage((sv, { peerId }) => {
  if (!canEdit()) return;
  yup.send(Y.encodeStateAsUpdate(doc, bytes(sv)), { target: peerId }).catch(() => {});
});
room.onPeerJoin(({ peerId }) => ysv.send(Y.encodeStateVector(doc), { target: peerId }).catch(() => {}));

if (host) {
  // stands in for the host's model call; the reply carries only the model's JSON
  ai.onRequest(async (args, { userId }) => ({ result: JSON.stringify({ echo: args.prompt, from: userId }) }));
  // grant 'editor' to the first guest only; the second stays view-only
  let n = 0;
  room.onUserJoin(({ userId }) => {
    if (n++ === 0) room.grantRole(userId, 'editor').catch((e) => console.error('grant', e.message));
  });
}

const self = await room.getSelf();
myUserId = self.userId;
myRoles = room.getRoles();
process.send({ type: 'ready', roomId: self.roomId, userId: self.userId, isAdmin: self.isAdmin });

process.on('message', async (m) => {
  if (m.type === 'set') els.set(m.id, { id: m.id, text: m.text });
  if (m.type === 'ban') await room.ban(m.userId).catch((e) => console.error('ban', e.message));
  if (m.type === 'leave') {
    await room.leave();
    process.exit(0);
  }
  if (m.type === 'ai') {
    const target = Object.values(room.getUsers()).find((u) => u.roles.includes('admin'))?.peerIds[0];
    let reply;
    try {
      const res = await ai.request({ task: 'generate', prompt: m.prompt, kind: 'auto' }, { target, timeoutMs: 15000 });
      reply = { ok: true, value: JSON.parse(res.result) };
    } catch (e) {
      reply = { ok: false, error: String(e?.message ?? e) };
    }
    process.send({ type: 'ai', ...reply });
  }
  if (m.type === 'state') process.send({ type: 'state', ids: [...els.keys()].sort(), canEdit: canEdit(), sendErrors, banned });
});
