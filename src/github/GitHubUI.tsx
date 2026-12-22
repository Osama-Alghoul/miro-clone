import { useEffect, useState } from 'react';
import { useLang, useT } from '../i18n';
import { useUI } from '../store/ui';
import { listBoards, upsertBoardMeta, type Board } from '../store/board';
import { Icon } from '../ui/icons';
import { toast } from '../ui/Toast';
import { boardHash, pendingGitHubCommits, pendingImports } from '../app/navigation';
import type { CommitInfo } from './api';
import {
  boardHistory,
  connect,
  describeError,
  fetchRemoteBoard,
  fileUrl,
  listRemoteBoards,
  markDirty,
  repoUrl,
  restoreVersion,
  saveConfig,
  syncBoard,
  useGitHubConfig,
  useSyncStatus,
} from './sync';

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal panel" role="dialog" aria-modal onKeyDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="tool small" onClick={onClose} aria-label={t('close')}>
            <Icon name="x" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------- connect / settings ----------

export function GitHubDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const config = useGitHubConfig((s) => s.config);
  const [token, setToken] = useState('');
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('lawha-boards');
  const [create, setCreate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doConnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await connect({ token: token.trim(), owner: owner.trim(), repo: repo.trim(), createIfMissing: create });
      saveConfig({ ...c, autoSync: true });
      toast(t('ghConnected'));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  if (config) {
    return (
      <Modal title={t('ghTitle')} onClose={onClose}>
        <p>
          {t('ghConnectedAs')} <b>{config.login}</b>
        </p>
        <p>
          {t('ghRepo')}:{' '}
          <a href={repoUrl(config)} target="_blank" rel="noreferrer" dir="ltr">
            {config.owner}/{config.repo}
          </a>{' '}
          <span className="muted">({config.branch})</span>
        </p>
        <label className="check">
          <input type="checkbox" checked={config.autoSync} onChange={(e) => saveConfig({ ...config, autoSync: e.target.checked })} />
          {t('ghAutoSync')}
        </label>
        <p className="muted small">{t('ghAutoSyncHelp')}</p>
        <p className="muted small">{t('ghTokenLocal')}</p>
        <div className="modal-foot">
          <span />
          <button className="btn danger" onClick={() => saveConfig(null)}>
            {t('ghDisconnect')}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={t('ghTitle')} onClose={onClose}>
      <p className="muted">{t('ghIntro')}</p>
      <ol className="steps">
        <li>
          {t('ghStep1')}{' '}
          <a href={TOKEN_URL} target="_blank" rel="noreferrer">
            {t('ghStep1Link')}
          </a>
        </li>
        <li>{t('ghStep2')}</li>
        <li>{t('ghStep3')}</li>
      </ol>
      <label className="field">
        <span>{t('ghToken')}</span>
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" dir="ltr" autoComplete="off" />
      </label>
      <div className="field-row">
        <label className="field">
          <span>{t('ghOwner')}</span>
          <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder={t('ghOwnerHint')} dir="ltr" />
        </label>
        <label className="field">
          <span>{t('ghRepoName')}</span>
          <input value={repo} onChange={(e) => setRepo(e.target.value)} dir="ltr" />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />
        {t('ghCreate')}
      </label>
      <p className="muted small">{t('ghCreateHelp')}</p>
      {error && <p className="warn small">{error}</p>}
      <button className="btn primary wide" disabled={busy || !token.trim() || !repo.trim()} onClick={doConnect}>
        <Icon name="github" size={18} /> {busy ? t('connecting') : t('ghConnect')}
      </button>
      <p className="muted small">{t('ghTokenLocal')}</p>
    </Modal>
  );
}

// ---------- sync button (top bar) ----------

export function SyncButton() {
  const t = useT();
  const board = useUI((s) => s.board)!;
  const readOnly = useUI((s) => s.readOnly);
  const config = useGitHubConfig((s) => s.config);
  const status = useSyncStatus();
  const [dialog, setDialog] = useState(false);

  const onClick = async () => {
    if (!config) return setDialog(true);
    if (readOnly) return toast(t('ghReadOnly'));
    try {
      const r = await syncBoard(board);
      toast(r === 'pushed' ? t('ghPushed') : r === 'pulled' ? t('ghPulled') : t('ghUpToDate'));
    } catch (e) {
      toast(describeError(e));
    }
  };

  const icon = !config ? 'cloudOff' : status.state === 'syncing' ? 'sync' : status.state === 'synced' ? 'cloudCheck' : 'cloud';
  const title = !config
    ? t('ghConnectTitle')
    : status.state === 'error'
      ? status.error ?? ''
      : status.at
        ? `${t('ghLastSync')} ${new Date(status.at).toLocaleTimeString()}`
        : t('ghSyncNow');

  return (
    <>
      <button className={'tool sync-btn ' + status.state} title={title} aria-label={title} onClick={onClick}>
        <Icon name={icon} />
        {status.state === 'error' && <span className="err-dot" />}
      </button>
      {dialog && <GitHubDialog onClose={() => setDialog(false)} />}
    </>
  );
}

// ---------- version history ----------

export function HistoryDialog({ board, onClose }: { board: Board; onClose: () => void }) {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const config = useGitHubConfig((s) => s.config);
  const readOnly = useUI((s) => s.readOnly);
  const [list, setList] = useState<CommitInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    boardHistory(board.id)
      .then(setList)
      .catch((e) => setError(describeError(e)));

  useEffect(() => {
    if (config) load();
  }, [config]);

  if (!config) return <GitHubDialog onClose={onClose} />;
  const fmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' });

  const saveVersion = async () => {
    setBusy(true);
    try {
      markDirty(board.id); // force a commit even when nothing changed
      await syncBoard(board, message || undefined);
      setMessage('');
      toast(t('ghPushed'));
      await load();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t('ghHistory')} onClose={onClose}>
      {!readOnly && (
        <div className="copy-row">
          <input
            className="grow-input"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t('ghVersionName')}
            onKeyDown={(e) => e.key === 'Enter' && saveVersion()}
          />
          <button className="btn primary" disabled={busy} onClick={saveVersion}>
            {t('ghSaveVersion')}
          </button>
        </div>
      )}
      {error && <p className="warn small">{error}</p>}
      {!list && !error && <p className="muted">{t('connecting')}</p>}
      {list && list.length === 0 && <p className="muted">{t('ghNoHistory')}</p>}
      {list && list.length > 0 && (
        <ul className="history">
          {list.map((c, i) => (
            <li key={c.sha}>
              <div className="history-main">
                <span className="history-msg">{c.message.split('\n')[0]}</span>
                <span className="muted small">
                  {c.date ? fmt.format(new Date(c.date)) : ''} · {c.author} · <code dir="ltr">{c.sha.slice(0, 7)}</code>
                  {i === 0 && <span className="badge">{t('ghLatest')}</span>}
                </span>
              </div>
              {!readOnly && i > 0 && (
                <button
                  className="btn"
                  onClick={async () => {
                    try {
                      await restoreVersion(board, c.sha);
                      toast(t('ghRestored'));
                      onClose();
                    } catch (e) {
                      setError(describeError(e));
                    }
                  }}
                >
                  {t('ghRestore')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <a className="small" href={fileUrl(config, board.id)} target="_blank" rel="noreferrer">
        {t('ghViewOnGitHub')}
      </a>
    </Modal>
  );
}

// ---------- open from GitHub (home) ----------

export function OpenFromGitHubDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const config = useGitHubConfig((s) => s.config);
  const [list, setList] = useState<{ id: string; name: string; updatedAt: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    if (config) listRemoteBoards().then(setList).catch((e) => setError(describeError(e)));
  }, [config]);

  if (!config) return <GitHubDialog onClose={onClose} />;
  const local = new Set(listBoards().map((b) => b.id));
  const fmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium' });

  const open = async (id: string) => {
    if (local.has(id)) {
      // already on this device: open it; syncing will pull any newer changes
      location.hash = boardHash(id);
      return;
    }
    setOpening(id);
    try {
      const res = await fetchRemoteBoard(id);
      if (!res) throw new Error(t('invalidFile'));
      pendingImports.set(id, res.file);
      pendingGitHubCommits.set(id, res.commit);
      upsertBoardMeta({ id, name: res.file.name, updatedAt: Date.now() });
      location.hash = boardHash(id);
    } catch (e) {
      setError(describeError(e));
      setOpening(null);
    }
  };

  return (
    <Modal title={t('ghOpenTitle')} onClose={onClose}>
      <p className="muted small" dir="ltr">
        {config.owner}/{config.repo}
      </p>
      {error && <p className="warn small">{error}</p>}
      {!list && !error && <p className="muted">{t('connecting')}</p>}
      {list && list.length === 0 && <p className="muted">{t('ghNoBoards')}</p>}
      {list && list.length > 0 && (
        <ul className="history">
          {list.map((b) => (
            <li key={b.id}>
              <div className="history-main">
                <span className="history-msg">{b.name || t('untitled')}</span>
                <span className="muted small">
                  {b.updatedAt ? fmt.format(b.updatedAt) : ''}
                  {local.has(b.id) && <span className="badge">{t('ghOnDevice')}</span>}
                </span>
              </div>
              <button className="btn" disabled={!!opening} onClick={() => open(b.id)}>
                {opening === b.id ? t('connecting') : t('ghOpen')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
