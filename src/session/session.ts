import * as Y from 'yjs';
import { joinRoom, roles, type RoomError } from 'trystero';
import { nanoid } from 'nanoid';
import { create } from 'zustand';
import { REMOTE, type Board } from '../store/board';
import { useUI } from '../store/ui';
import { screen } from '../canvas/actions';
import { screenToWorld } from '../canvas/geom';
import { t } from '../i18n';
import { toast } from '../ui/Toast';
import { prepare, setRemoteRunner, type TaskArgs } from '../ai/tasks';
import { generateJSON } from '../ai/providers';
import { hasOwnAI, useAISettings } from '../ai/settings';
import { onPresentChange, usePresent } from '../present/present';

/*
 * Live sessions, with no server:
 * - Trystero finds peers through public Nostr relays and connects them with WebRTC.
 *   The room password encrypts discovery, so only people with the invite link can join.
 * - The host joins with roles({ selfAsAdmin: true }). Their admin key becomes part of the
 *   room id, so every guest can verify who the host is, and only the host can
 *   grant the 'editor' role or ban.
 * - The board's Yjs document syncs over two actions: 'ysv' (state vector, on join)
 *   and 'yup' (updates). Both updates and diffs need the 'editor' or 'admin' role, so
 *   peers drop edits from view-only guests.
 * - Presence (name, colour, cursor, selection, viewport) is per-user signed state.
 * - Shared AI: when the host turns it on, editors send AI actions to the host with the
 *   'ai' request action. The host's browser builds the prompt from its own copy of the
 *   board, calls the model with the host's key, and returns only the model's JSON.
 *   The key itself never leaves the host's browser.
 */

const APP_ID = 'lawha.whiteboard/v1';
const EDIT_ROLES = ['admin', 'editor'];

export interface Presence {
  name: string;
  color: string;
  cursor: [number, number] | null;
  sel: string[];
  /** world centre + scale, used by follow mode */
  vp: [number, number, number];
  mic: boolean;
  cam: boolean;
  /** showing frames as slides; others can follow */
  presenting?: boolean;
}

export interface Peer extends Presence {
  userId: string;
  roles: string[];
}

export interface TurnSettings {
  urls: string;
  username: string;
  credential: string;
}

type Status = 'idle' | 'connecting' | 'connected';

interface SessionState {
  status: Status;
  isHost: boolean;
  roomId: string | null;
  key: string | null;
  selfId: string | null;
  myRoles: string[];
  peers: Record<string, Peer>;
  guestsCanEdit: boolean;
  /** the host shares their AI with editors */
  hostAI: boolean;
  streams: Record<string, MediaStream>;
  localStream: MediaStream | null;
  mic: boolean;
  cam: boolean;
  connectError: string | null;
}

export const useSession = create<SessionState>(() => ({
  status: 'idle',
  isHost: false,
  roomId: null,
  key: null,
  selfId: null,
  myRoles: [],
  peers: {},
  guestsCanEdit: true,
  hostAI: false,
  streams: {},
  localStream: null,
  mic: false,
  cam: false,
  connectError: null,
}));

// ---------- user profile (local) ----------

const COLORS = ['#e11d48', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#c026d3'];

export function colorFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
}

export function getMyName(): string {
  return localStorage.getItem('lawha.name') || '';
}

export function setMyName(name: string) {
  localStorage.setItem('lawha.name', name);
  current?.updatePresence({ name });
}

export function getTurn(): TurnSettings | null {
  try {
    const v = JSON.parse(localStorage.getItem('lawha.turn') || 'null');
    return v?.urls ? v : null;
  } catch {
    return null;
  }
}

export function setTurn(v: TurnSettings | null) {
  if (v?.urls) localStorage.setItem('lawha.turn', JSON.stringify(v));
  else localStorage.removeItem('lawha.turn');
}

// ---------- invite links ----------

export function inviteLink(boardId: string, roomId: string, key: string) {
  const url = new URL(location.href);
  url.hash = `#/b/${boardId}?s=${encodeURIComponent(roomId)}&k=${encodeURIComponent(key)}`;
  return url.toString();
}

function setUrlSession(boardId: string, roomId: string | null, key: string | null) {
  const hash = roomId && key ? `#/b/${boardId}?s=${encodeURIComponent(roomId)}&k=${encodeURIComponent(key)}` : `#/b/${boardId}`;
  history.replaceState(null, '', hash);
}

// ---------- the session ----------

type AnyRoom = ReturnType<typeof joinRoom<[ReturnType<typeof roles>]>>;

class Session {
  readonly room: AnyRoom;
  readonly board: Board;
  private presence;
  private settings;
  private yup;
  private ysv;
  private summon;
  private ai;
  private unsubs: (() => void)[] = [];
  private pending: Uint8Array[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private left = false;

  constructor(board: Board, roomId: string, key: string, host: boolean) {
    this.board = board;
    const turn = getTurn();
    this.room = joinRoom(
      {
        appId: APP_ID,
        password: key,
        maxUsers: 30,
        maxReceiveBytes: 64 * 1024 * 1024,
        use: [roles(host ? { selfAsAdmin: true } : {})],
        ...(turn ? { turnConfig: [{ urls: turn.urls, username: turn.username, credential: turn.credential }] } : {}),
      },
      roomId,
    );

    const ui = useUI.getState();
    this.presence = this.room.makeUserState<Presence>('presence', {
      name: getMyName() || t('guest'),
      color: '#4f46e5',
      cursor: null,
      sel: [],
      vp: this.myViewport(),
      mic: false,
      cam: false,
      presenting: usePresent.getState().active,
    });
    this.settings = this.room.makeState('settings', { guestsCanEdit: true, hostAI: false });
    this.yup = this.room.makeAction<Uint8Array>('yup', { roles: EDIT_ROLES });
    this.ysv = this.room.makeAction<Uint8Array>('ysv');
    this.summon = this.room.makeAction<[number, number, number]>('summon', { roles: 'admin' });
    this.ai = this.room.makeAction<TaskArgs, { result: string }>('ai', { kind: 'request', roles: EDIT_ROLES });

    // --- document sync ---
    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE || !this.canEdit()) return;
      this.pending.push(update);
      clearTimeout(this.flushTimer);
      this.flushTimer = setTimeout(() => this.flush(), 30);
    };
    board.doc.on('update', onUpdate);
    this.unsubs.push(() => board.doc.off('update', onUpdate));

    this.unsubs.push(
      this.yup.onMessage((data) => Y.applyUpdate(board.doc, toBytes(data), REMOTE)),
      this.ysv.onMessage((sv, { peerId }) => {
        // a peer told us what it has; send what it is missing (only if we may edit)
        if (!this.canEdit()) return;
        const diff = Y.encodeStateAsUpdate(board.doc, toBytes(sv));
        if (diff.length > 2) this.yup.send(diff, { target: peerId }).catch(warn);
      }),
      this.room.onPeerJoin(({ peerId }) => {
        this.ysv.send(Y.encodeStateVector(board.doc), { target: peerId }).catch(warn);
        const s = useSession.getState();
        if (s.localStream) this.room.addStream(s.localStream, { target: peerId }).catch(warn);
      }),
    );

    // --- presence ---
    const refreshPeers = () => {
      const all = this.presence.getAll();
      const self = useSession.getState().selfId;
      const peers: Record<string, Peer> = {};
      const users = this.room.getUsers();
      for (const [userId, p] of Object.entries(all)) {
        if (userId === self || !p || !users[userId]) continue;
        peers[userId] = { ...(p as Presence), userId, color: colorFor(userId), roles: users[userId]?.roles ?? [] };
      }
      useSession.setState({ peers });
      this.followTick(peers);
    };
    this.unsubs.push(
      this.presence.onChange(refreshPeers),
      this.room.onUserJoin(refreshPeers),
      this.room.onUserLeave(({ userId }) => {
        refreshPeers();
        useSession.setState((s) => {
          const streams = { ...s.streams };
          delete streams[userId];
          return { streams };
        });
        if (useUI.getState().following === userId) useUI.getState().setFollowing(null);
      }),
    );

    // --- roles & settings ---
    this.unsubs.push(
      // note: ctx.local means "changed by this peer", not "about this user"
      this.room.onRoleChange(({ userId, roles: r }) => {
        if (userId === useSession.getState().selfId) this.applyMyRoles(r);
        refreshPeers();
      }),
      this.settings.onChange(
        (v) => {
          useSession.setState({ guestsCanEdit: !!v?.guestsCanEdit, hostAI: !!v?.hostAI });
          this.updateRemoteRunner();
        },
        { replay: true },
      ),
    );
    if (host) this.enableHostDuties();

    // --- host actions ---
    this.unsubs.push(
      this.summon.onMessage(([cx, cy, scale]) => {
        const ui2 = useUI.getState();
        ui2.setViewport({ scale, x: screen.w / 2 - cx * scale, y: screen.h / 2 - cy * scale });
        toast(t('broughtToHost'));
      }),
    );

    // --- media ---
    this.unsubs.push(
      this.room.onPeerStream((stream, { userId }) => {
        useSession.setState((s) => ({ streams: { ...s.streams, [userId]: stream } }));
      }),
    );

    // --- errors ---
    this.unsubs.push(
      this.room.onError((err: RoomError) => {
        console.warn('[session]', err.code, err.message);
        // only our own ban is reported as an error (others are silently dropped)
        if (err.code === 'banned') {
          toast(t('youWereRemoved'));
          leaveSession();
        } else if (err.code === 'peer-connect-failed' && !err.turnConfigured) {
          useSession.setState({ connectError: t('connectFailedHint') });
        } else if (err.code === 'room-full') {
          toast(t('roomFull'));
        }
      }),
    );

    // --- local state into presence ---
    onPresentChange((presenting) => this.updatePresence({ presenting }));
    this.unsubs.push(() => onPresentChange(null));
    let lastSel = ui.selection;
    let lastVp = ui.viewport;
    this.unsubs.push(
      useUI.subscribe((s) => {
        if (s.selection !== lastSel) {
          lastSel = s.selection;
          this.updatePresence({ sel: s.selection.slice(0, 200) });
        }
        if (s.viewport !== lastVp) {
          lastVp = s.viewport;
          this.throttledVp();
        }
      }),
    );

    this.room.getSelf().then((self) => {
      if (this.left) return;
      // a host who refreshes re-joins through the link, and is still recognised as admin
      useSession.setState({ selfId: self.userId, roomId: self.roomId, status: 'connected', isHost: self.isAdmin });
      this.presence.set((p) => ({ ...(p as Presence), color: colorFor(self.userId) })).catch(warn);
      this.applyMyRoles(this.room.getRoles());
      if (self.isAdmin && !host) this.enableHostDuties();
      this.updateRemoteRunner();
      setUrlSession(board.id, self.roomId, key);
    });
  }

  private hostDuties = false;
  /** The host hands out edit rights as people arrive (when guests may edit), and serves shared AI. */
  private enableHostDuties() {
    if (this.hostDuties) return;
    this.hostDuties = true;
    this.serveAI();
    this.unsubs.push(
      this.room.onUserJoin(
        ({ userId }) => {
          const cur = this.room.getRoles(userId);
          if (this.settings.get()?.guestsCanEdit && !cur.includes('editor') && !cur.includes('admin')) {
            this.room.grantRole(userId, 'editor').catch(warn);
          }
        },
        { replay: true },
      ),
    );
  }

  private aiBusy = new Map<string, number>();
  /** Host side of shared AI. */
  private serveAI() {
    const publish = () => {
      const on = useAISettings.getState().shareWithGuests && hasOwnAI();
      if (!!this.settings.get()?.hostAI !== on) this.setSettings({ hostAI: on });
    };
    publish();
    this.unsubs.push(
      useAISettings.subscribe(publish),
      this.ai.onRequest(async (args, { userId }) => {
        if (!useAISettings.getState().shareWithGuests || !hasOwnAI()) throw new Error(t('aiNotShared'));
        const running = this.aiBusy.get(userId) ?? 0;
        if (running >= 2) throw new Error(t('aiBusy'));
        this.aiBusy.set(userId, running + 1);
        try {
          // built from the host's copy of the board, so guests can't inject a different prompt shape
          const result = await generateJSON(prepare(args, this.board));
          return { result: JSON.stringify(result) };
        } finally {
          this.aiBusy.set(userId, (this.aiBusy.get(userId) ?? 1) - 1);
        }
      }),
    );
  }

  /** Guest side: route AI actions to the host when the host shares AI. */
  private updateRemoteRunner() {
    if (this.left) return;
    const s = useSession.getState();
    if (s.isHost || !s.hostAI) {
      setRemoteRunner(null);
      return;
    }
    setRemoteRunner(async (args) => {
      const host = Object.entries(this.room.getUsers()).find(([, u]) => u.roles.includes('admin'))?.[1];
      const target = host?.peerIds[0];
      if (!target) throw new Error(t('aiHostGone'));
      const res = await this.ai.request(args, { target, timeoutMs: 5 * 60_000 });
      return JSON.parse(res.result);
    });
  }

  private setSettings(patch: { guestsCanEdit?: boolean; hostAI?: boolean }) {
    const cur = this.settings.get() ?? { guestsCanEdit: true, hostAI: false };
    this.settings.set({ ...cur, ...patch }).catch(warn);
  }

  canEdit() {
    return useSession.getState().myRoles.some((r) => EDIT_ROLES.includes(r));
  }

  private applyMyRoles(r: string[]) {
    const before = this.canEdit();
    useSession.setState({ myRoles: [...r] });
    const can = this.canEdit();
    useUI.getState().setReadOnly(!can);
    // just got edit rights: send anything others are missing
    if (can && !before) this.ysv.send(Y.encodeStateVector(this.board.doc)).catch(warn);
  }

  private flush() {
    if (!this.pending.length) return;
    const merged = this.pending.length === 1 ? this.pending[0] : Y.mergeUpdates(this.pending);
    this.pending = [];
    this.yup.send(merged).catch(warn);
  }

  private myViewport(): [number, number, number] {
    const vp = useUI.getState().viewport;
    const c = screenToWorld(vp, { x: screen.w / 2, y: screen.h / 2 });
    return [Math.round(c.x), Math.round(c.y), Math.round(vp.scale * 1000) / 1000];
  }

  private vpTimer: ReturnType<typeof setTimeout> | undefined;
  private throttledVp() {
    if (this.vpTimer) return;
    this.vpTimer = setTimeout(() => {
      this.vpTimer = undefined;
      this.updatePresence({ vp: this.myViewport() });
    }, 120);
  }

  updatePresence(patch: Partial<Presence>) {
    if (this.left) return;
    this.presence.set((p) => ({ ...(p as Presence), ...patch })).catch(warn);
  }

  private cursorTimer: ReturnType<typeof setTimeout> | undefined;
  private nextCursor: [number, number] | null = null;
  setCursor(c: [number, number] | null) {
    this.nextCursor = c ? [Math.round(c[0]), Math.round(c[1])] : null;
    if (this.cursorTimer) return;
    this.cursorTimer = setTimeout(() => {
      this.cursorTimer = undefined;
      this.updatePresence({ cursor: this.nextCursor });
    }, 40);
  }

  private followTick(peers: Record<string, Peer>) {
    const ui = useUI.getState();
    const p = ui.following ? peers[ui.following] : undefined;
    if (!p) return;
    const [cx, cy, scale] = p.vp;
    ui.setViewport({ scale, x: screen.w / 2 - cx * scale, y: screen.h / 2 - cy * scale }, { follow: true });
  }

  // host controls
  setGuestsCanEdit(v: boolean) {
    this.setSettings({ guestsCanEdit: v });
  }

  setPeerCanEdit(userId: string, v: boolean) {
    (v ? this.room.grantRole(userId, 'editor') : this.room.revokeRole(userId, 'editor')).catch((e) => {
      warn(e);
      toast(String(e?.message ?? e));
    });
  }

  kick(userId: string) {
    this.room.ban(userId, { reason: 'removed by host' }).catch(warn);
  }

  bringEveryone() {
    this.summon.send(this.myViewport()).catch(warn);
  }

  async setMedia(mic: boolean, cam: boolean) {
    const s = useSession.getState();
    if (s.localStream) {
      this.room.removeStream(s.localStream);
      s.localStream.getTracks().forEach((tr) => tr.stop());
    }
    let stream: MediaStream | null = null;
    if (mic || cam) {
      const many = Object.keys(s.peers).length >= 5;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: mic ? { echoCancellation: true, noiseSuppression: true } : false,
          video: cam ? { width: many ? 240 : 480, height: many ? 180 : 360, frameRate: many ? 12 : 24 } : false,
        });
      } catch (e) {
        toast(t('mediaDenied'));
        warn(e);
        mic = cam = false;
      }
    }
    if (stream) await this.room.addStream(stream).catch(warn);
    useSession.setState({ localStream: stream, mic, cam });
    this.updatePresence({ mic, cam });
  }

  async leave() {
    this.left = true;
    setRemoteRunner(null);
    clearTimeout(this.flushTimer);
    this.flush();
    this.unsubs.forEach((u) => u());
    const s = useSession.getState();
    s.localStream?.getTracks().forEach((tr) => tr.stop());
    await this.room.leave().catch(warn);
  }
}

function toBytes(d: unknown): Uint8Array {
  if (d instanceof Uint8Array) return d;
  if (d instanceof ArrayBuffer) return new Uint8Array(d);
  if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  return new Uint8Array(d as ArrayLike<number>);
}

const warn = (e: unknown) => console.warn('[session]', e);

let current: Session | null = null;
/** Trystero refuses to join a room this tab is still leaving, so joins wait for this. */
let leaving: Promise<void> = Promise.resolve();
let joinSeq = 0;

export function getSession() {
  return current;
}

async function begin(board: Board, roomId: string, key: string, host: boolean) {
  const seq = ++joinSeq;
  if (current) {
    leaving = current.leave();
    current = null;
  }
  useSession.setState({
    status: 'connecting',
    isHost: host,
    key,
    roomId,
    peers: {},
    myRoles: host ? ['admin'] : [],
    hostAI: false,
    connectError: null,
    streams: {},
    localStream: null,
    mic: false,
    cam: false,
  });
  // guests start view-only until the host's grant arrives
  useUI.getState().setReadOnly(!host);
  await leaving;
  if (seq !== joinSeq) return; // superseded by a newer join or a leave
  try {
    current = new Session(board, roomId, key, host);
  } catch (e) {
    console.error('[session]', e);
    toast(String((e as Error)?.message ?? e));
    leaveSession();
  }
}

/** Starts a new session for this board, with this user as host. */
export function startSession(board: Board) {
  begin(board, nanoid(12), nanoid(20), true);
}

/** Joins (or, after a refresh, re-joins) the session in an invite link. */
export function joinSession(board: Board, roomId: string, key: string) {
  if (current && useSession.getState().roomId === roomId) return;
  begin(board, roomId, key, false);
}

export function leaveSession() {
  joinSeq++;
  const s = current;
  current = null;
  const boardId = s?.board.id;
  if (s) leaving = s.leave();
  useSession.setState({
    status: 'idle',
    isHost: false,
    roomId: null,
    key: null,
    peers: {},
    myRoles: [],
    hostAI: false,
    streams: {},
    localStream: null,
    mic: false,
    cam: false,
    connectError: null,
  });
  useUI.getState().setReadOnly(false);
  useUI.getState().setFollowing(null);
  if (boardId) setUrlSession(boardId, null, null);
}
