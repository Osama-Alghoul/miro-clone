import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { useUI } from '../store/ui';
import { Icon } from '../ui/icons';
import { toast } from '../ui/Toast';
import {
  getMyName,
  getSession,
  getTurn,
  inviteLink,
  leaveSession,
  setMyName,
  setTurn,
  startSession,
  useSession,
  type Peer,
} from './session';

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0] ?? '')
    .join('')
    .toUpperCase() || '?';

export function Avatar({ name, color, size = 30 }: { name: string; color: string; size?: number }) {
  return (
    <span className="avatar" style={{ background: color, width: size, height: size, fontSize: size * 0.4 }} title={name}>
      {initials(name)}
    </span>
  );
}

/** Share button + avatars of the people in the session (top bar). */
export function SessionButton() {
  const t = useT();
  const status = useSession((s) => s.status);
  const peers = useSession((s) => s.peers);
  const following = useUI((s) => s.following);
  const setFollowing = useUI((s) => s.setFollowing);
  const [open, setOpen] = useState(false);
  const list = Object.values(peers);

  return (
    <>
      {status !== 'idle' && list.length > 0 && (
        <div className="avatars">
          {list.slice(0, 5).map((p) => (
            <button
              key={p.userId}
              className={'avatar-btn' + (following === p.userId ? ' following' : '')}
              style={{ ['--c' as string]: p.color }}
              title={`${p.name} · ${following === p.userId ? t('unfollow') : t('follow')}`}
              onClick={() => setFollowing(following === p.userId ? null : p.userId)}
            >
              <Avatar name={p.name} color={p.color} />
            </button>
          ))}
          {list.length > 5 && <span className="avatar more">+{list.length - 5}</span>}
        </div>
      )}
      <button className={'btn primary share-btn' + (status !== 'idle' ? ' live' : '')} onClick={() => setOpen(true)}>
        <Icon name="share" size={18} />
        <span className="hide-sm">{status === 'idle' ? t('share') : t('liveSession')}</span>
        {status === 'connecting' && <span className="pulse" />}
      </button>
      {open && <SessionDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function SessionDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const board = useUI((s) => s.board)!;
  const s = useSession();
  const showCursors = useUI((x) => x.showCursors);
  const setShowCursors = useUI((x) => x.setShowCursors);
  const following = useUI((x) => x.following);
  const setFollowing = useUI((x) => x.setFollowing);
  const [name, setName] = useState(getMyName());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const link = s.roomId && s.key ? inviteLink(board.id, s.roomId, s.key) : '';
  const peers = Object.values(s.peers);

  const commitName = () => {
    const n = name.trim();
    if (n && n !== getMyName()) setMyName(n);
  };

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal panel" role="dialog" aria-modal onKeyDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{s.status === 'idle' ? t('startSessionTitle') : t('liveSession')}</h2>
          <button className="tool small" onClick={onClose} aria-label={t('close')}>
            <Icon name="x" size={18} />
          </button>
        </div>

        <label className="field">
          <span>{t('yourName')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} maxLength={40} placeholder={t('guest')} />
        </label>

        {s.status === 'idle' ? (
          <>
            <p className="muted">{t('startSessionDesc')}</p>
            <button
              className="btn primary wide"
              onClick={() => {
                commitName();
                startSession(board);
              }}
            >
              {t('startSession')}
            </button>
            <TurnSettings />
          </>
        ) : (
          <>
            <label className="field">
              <span>{t('inviteLink')}</span>
              <div className="copy-row">
                <input readOnly value={link || t('connecting')} onFocus={(e) => e.target.select()} dir="ltr" />
                <button
                  className="btn"
                  disabled={!link}
                  onClick={() => navigator.clipboard.writeText(link).then(() => toast(t('copied')))}
                >
                  {t('copy')}
                </button>
              </div>
            </label>
            <p className="muted small">{t('sameBrowserNote')}</p>

            {s.isHost && (
              <div className="host-controls">
                <label className="check">
                  <input type="checkbox" checked={s.guestsCanEdit} onChange={(e) => getSession()?.setGuestsCanEdit(e.target.checked)} />
                  {t('guestsCanEdit')}
                </label>
                <button className="btn" onClick={() => getSession()?.bringEveryone()} disabled={!peers.length}>
                  <Icon name="target" size={16} /> {t('bringEveryone')}
                </button>
              </div>
            )}

            <label className="check">
              <input type="checkbox" checked={showCursors} onChange={(e) => setShowCursors(e.target.checked)} />
              {t('showCursors')}
            </label>

            <h3>
              {t('participants')} ({peers.length + 1})
            </h3>
            <ul className="people">
              <li>
                <Avatar name={getMyName() || t('guest')} color="#4f46e5" />
                <span className="person-name">
                  {getMyName() || t('guest')} <span className="muted">({t('you')}{s.isHost ? `, ${t('host')}` : ''})</span>
                </span>
                {!s.isHost && !s.myRoles.some((r) => r === 'editor' || r === 'admin') && <span className="badge">{t('viewOnly')}</span>}
              </li>
              {peers.map((p) => (
                <PersonRow key={p.userId} p={p} isHost={s.isHost} following={following === p.userId} onFollow={() => setFollowing(following === p.userId ? null : p.userId)} />
              ))}
              {!peers.length && <li className="muted">{s.status === 'connecting' ? t('connecting') : t('waitingForPeers')}</li>}
            </ul>
            {s.connectError && <p className="warn small">{s.connectError}</p>}
            <p className="muted small">{t('hostLeftNote')}</p>
            <div className="modal-foot">
              <TurnSettings />
              <button
                className="btn danger"
                onClick={() => {
                  leaveSession();
                  onClose();
                }}
              >
                {s.isHost ? t('stopSession') : t('leaveSession')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PersonRow({ p, isHost, following, onFollow }: { p: Peer; isHost: boolean; following: boolean; onFollow: () => void }) {
  const t = useT();
  const peerIsHost = p.roles.includes('admin');
  const canEdit = peerIsHost || p.roles.includes('editor');
  return (
    <li>
      <Avatar name={p.name} color={p.color} />
      <span className="person-name">
        {p.name}
        {peerIsHost && <span className="muted"> ({t('host')})</span>}
      </span>
      {p.mic && <Icon name="mic" size={14} />}
      {isHost && !peerIsHost ? (
        <select value={canEdit ? 'edit' : 'view'} onChange={(e) => getSession()?.setPeerCanEdit(p.userId, e.target.value === 'edit')}>
          <option value="edit">{t('canEdit')}</option>
          <option value="view">{t('viewOnly')}</option>
        </select>
      ) : (
        !canEdit && <span className="badge">{t('viewOnly')}</span>
      )}
      <button className={'tool small' + (following ? ' active' : '')} title={following ? t('unfollow') : t('follow')} onClick={onFollow}>
        <Icon name="eye" size={16} />
      </button>
      {isHost && !peerIsHost && (
        <button className="tool small danger" title={t('removeUser')} onClick={() => getSession()?.kick(p.userId)}>
          <Icon name="x" size={16} />
        </button>
      )}
    </li>
  );
}

function TurnSettings() {
  const t = useT();
  const [v, setV] = useState(() => getTurn() ?? { urls: '', username: '', credential: '' });
  return (
    <details className="turn">
      <summary>{t('advanced')}</summary>
      <p className="muted small">{t('turnHelp')}</p>
      <input placeholder={t('turnUrl')} value={v.urls} onChange={(e) => setV({ ...v, urls: e.target.value })} dir="ltr" />
      <input placeholder={t('turnUser')} value={v.username} onChange={(e) => setV({ ...v, username: e.target.value })} dir="ltr" />
      <input placeholder={t('turnPass')} type="password" value={v.credential} onChange={(e) => setV({ ...v, credential: e.target.value })} dir="ltr" />
      <button
        className="btn"
        onClick={() => {
          setTurn(v.urls.trim() ? { ...v, urls: v.urls.trim() } : null);
          toast(t('saved'));
        }}
      >
        {t('apply')}
      </button>
    </details>
  );
}

/** Asks a guest for their name before joining from an invite link. */
export function JoinPrompt({ onJoin }: { onJoin: () => void }) {
  const t = useT();
  const [name, setName] = useState(getMyName());
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const join = () => {
    setMyName(name.trim() || t('guest'));
    onJoin();
  };
  return (
    <div className="modal-backdrop">
      <form
        className="modal panel"
        onSubmit={(e) => {
          e.preventDefault();
          join();
        }}
      >
        <h2>{t('joinTitle')}</h2>
        <label className="field">
          <span>{t('yourName')}</span>
          <input ref={ref} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={t('guest')} />
        </label>
        <button className="btn primary wide" type="submit">
          {t('join')}
        </button>
      </form>
    </div>
  );
}

/** "Following X" banner and the view-only badge. */
export function SessionBanners() {
  const t = useT();
  const following = useUI((s) => s.following);
  const readOnly = useUI((s) => s.readOnly);
  const peers = useSession((s) => s.peers);
  const status = useSession((s) => s.status);
  const p = following ? peers[following] : undefined;
  return (
    <>
      {p && (
        <div className="follow-banner" style={{ ['--c' as string]: p.color }}>
          {t('following')} <b>{p.name}</b> · {t('clickToStop')}
          <button className="tool small" onClick={() => useUI.getState().setFollowing(null)} aria-label={t('unfollow')}>
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
      {p && <div className="follow-frame" style={{ ['--c' as string]: p.color }} />}
      {readOnly && status !== 'idle' && (
        <div className="viewonly-badge">
          <Icon name="eye" size={14} /> {t('viewOnly')}
        </div>
      )}
    </>
  );
}

/** Mic / camera toggles and the video tiles. */
export function MediaBar() {
  const t = useT();
  const status = useSession((s) => s.status);
  const mic = useSession((s) => s.mic);
  const cam = useSession((s) => s.cam);
  const streams = useSession((s) => s.streams);
  const peers = useSession((s) => s.peers);
  const local = useSession((s) => s.localStream);
  if (status === 'idle') return null;

  const remote = Object.entries(streams).filter(([id]) => peers[id]);
  return (
    <div className="media">
      <div className="videos">
        {cam && local && <Video stream={local} muted label={t('you')} />}
        {remote.map(([id, stream]) => (
          <RemoteMedia key={id} stream={stream} peer={peers[id]} />
        ))}
      </div>
      <div className="panel row">
        <button className={'tool' + (mic ? ' active' : '')} title={t('mic')} aria-label={t('mic')} onClick={() => getSession()?.setMedia(!mic, cam)}>
          <Icon name={mic ? 'mic' : 'micOff'} />
        </button>
        <button className={'tool' + (cam ? ' active' : '')} title={t('camera')} aria-label={t('camera')} onClick={() => getSession()?.setMedia(mic, !cam)}>
          <Icon name={cam ? 'cam' : 'camOff'} />
        </button>
      </div>
    </div>
  );
}

function RemoteMedia({ stream, peer }: { stream: MediaStream; peer: Peer }) {
  // audio always plays; the tile only shows while their camera is on
  return peer.cam ? <Video stream={stream} label={peer.name} /> : <Audio stream={stream} />;
}

function Video({ stream, muted, label }: { stream: MediaStream; muted?: boolean; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <div className="video-tile">
      <video ref={ref} autoPlay playsInline muted={muted} />
      <span>{label}</span>
    </div>
  );
}

function Audio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}
