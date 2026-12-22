import { useEffect } from 'react';
import type { Board } from '../store/board';
import { useUI } from '../store/ui';
import { isLinked, syncBoard, useGitHubConfig, useSyncStatus } from './sync';

const AFTER_EDIT_MS = 30_000;

/**
 * Keeps a board that was synced to GitHub at least once in sync:
 * on open, 30 s after the last edit, and when the tab is hidden or closed.
 * The first sync of a board is always manual, so nothing goes to GitHub unasked.
 */
export function useAutoSync(board: Board | null) {
  const config = useGitHubConfig((s) => s.config);
  const readOnly = useUI((s) => s.readOnly);

  useEffect(() => {
    useSyncStatus.setState({ state: 'idle', at: null, error: null });
  }, [board]);

  useEffect(() => {
    if (!board || !config?.autoSync || readOnly) return;
    const run = () => {
      if (!isLinked(board.id) || board.readOnly) return;
      syncBoard(board).catch(() => {
        /* shown by the sync button */
      });
    };
    run();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onUpdate = () => {
      clearTimeout(timer);
      timer = setTimeout(run, AFTER_EDIT_MS);
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') run();
    };
    board.doc.on('update', onUpdate);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearTimeout(timer);
      board.doc.off('update', onUpdate);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [board, config?.autoSync, config?.token, readOnly]);
}
