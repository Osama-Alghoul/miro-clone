import { useEffect, useState } from 'react';
import { Board as BoardModel } from '../store/board';
import { useElements, useUI } from '../store/ui';
import { useT } from '../i18n';
import { Board } from '../canvas/Board';
import { screen } from '../canvas/actions';
import { Toolbar } from '../ui/Toolbar';
import { TopBar } from '../ui/TopBar';
import { StylePanel } from '../ui/StylePanel';
import { ZoomControls } from '../ui/ZoomControls';
import { Toast } from '../ui/Toast';
import { Home } from './Home';
import { parseRoute, pendingGitHubCommits, pendingImports } from './navigation';
import * as Y from 'yjs';
import { GITHUB } from '../store/board';
import { base64ToBytes } from '../github/api';
import { markDirty, markSynced } from '../github/sync';
import { useAutoSync } from '../github/useAutoSync';
import { useShortcuts } from './useShortcuts';
import { fitViewport, unionBox, bounds } from '../canvas/geom';
import { getMyName, joinSession, leaveSession, useSession } from '../session/session';
import { JoinPrompt, MediaBar, SessionBanners } from '../session/SessionUI';
import { PresentControls, PresenterBanner } from '../present/PresentUI';
import { VotingOverlay } from '../vote/VoteUI';
import { ShortcutsDialog } from '../ui/ShortcutsDialog';
import { stopPresenting, usePresent } from '../present/present';

export function App() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onHash = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return (
    <>
      {route.page === 'board' ? <BoardView key={route.id} id={route.id} session={route.session} /> : <Home />}
      <Toast />
    </>
  );
}

const vpKey = (id: string) => `lawha.vp.${id}`;

function BoardView({ id, session }: { id: string; session?: { roomId: string; key: string } }) {
  const board = useUI((s) => s.board);
  const setBoard = useUI((s) => s.setBoard);
  const sessionStatus = useSession((s) => s.status);
  const [askName, setAskName] = useState(false);
  const presenting = usePresent((s) => s.active);

  // join the session in the link (asking a new guest for a name first)
  useEffect(() => {
    if (!board || board.id !== id || !session) return;
    if (useSession.getState().roomId === session.roomId) return;
    if (!getMyName()) setAskName(true);
    else joinSession(board, session.roomId, session.key);
  }, [board, id, session?.roomId, session?.key]);

  // leaving the board ends our part in the session (and any presentation)
  useEffect(
    () => () => {
      stopPresenting();
      leaveSession();
    },
    [id],
  );

  useEffect(() => {
    const b = new BoardModel(id);
    let alive = true;
    b.ready.then(() => {
      if (!alive) return;
      // every change GitHub doesn't have yet marks the board for the next sync
      b.doc.on('update', (_u: Uint8Array, origin: unknown) => {
        if (origin !== GITHUB) markDirty(id);
      });
      const pending = pendingImports.get(id);
      if (pending) {
        pendingImports.delete(id);
        if (pendingGitHubCommits.has(id) && pending.ydoc) {
          // opened from GitHub: keep the board's Yjs history so later syncs merge cleanly
          Y.applyUpdate(b.doc, base64ToBytes(pending.ydoc), GITHUB);
          markSynced(b, pendingGitHubCommits.get(id) ?? null);
        } else {
          b.replaceAll(pending.elements, pending.name);
        }
        pendingGitHubCommits.delete(id);
        b.undo.clear();
      }
      // restore where the user was looking, or fit the content
      let vp = null;
      try {
        vp = JSON.parse(localStorage.getItem(vpKey(id)) || 'null');
      } catch {
        /* ignore */
      }
      if (!vp) {
        const box = unionBox(b.all().map((e) => bounds(e, (i) => b.get(i))));
        vp = box ? fitViewport(box, screen.w, screen.h) : { x: screen.w / 2, y: screen.h / 2, scale: 1 };
      }
      useUI.getState().setViewport(vp);
      useUI.getState().setTool('select');
      setBoard(b);
    });
    return () => {
      alive = false;
      setBoard(null);
      b.destroy();
    };
  }, [id, setBoard]);

  // remember the viewport per board
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    return useUI.subscribe((s, prev) => {
      if (s.viewport === prev.viewport || !s.board) return;
      clearTimeout(timer);
      timer = setTimeout(() => localStorage.setItem(vpKey(id), JSON.stringify(s.viewport)), 300);
    });
  }, [id]);

  useEffect(() => {
    if (board) document.title = `${board.name} · Lawha`;
  }, [board]);

  useShortcuts();
  useAutoSync(board && board.id === id ? board : null);

  if (!board || board.id !== id) return <div className="loading" />;
  return (
    <div className={`app${presenting ? ' presenting' : ''}`}>
      <Board />
      <VotingOverlay />
      <TopBar />
      <Toolbar />
      <StylePanel />
      <ZoomControls />
      <EmptyHint />
      <SessionBanners />
      <MediaBar />
      <PresentControls />
      <PresenterBanner />
      <ShortcutsDialog />
      {askName && session && sessionStatus === 'idle' && (
        <JoinPrompt
          onJoin={() => {
            setAskName(false);
            joinSession(board, session.roomId, session.key);
          }}
        />
      )}
    </div>
  );
}

function EmptyHint() {
  const t = useT();
  const els = useElements();
  if (els.length) return null;
  return <div className="empty-hint">{t('emptyHint')}</div>;
}
