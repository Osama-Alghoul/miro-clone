import { useEffect, useRef, useState } from 'react';
import { useLang, useT } from '../i18n';
import { useUI, useUndoState } from '../store/ui';
import { openBoardFile, saveBoardToFile } from '../io/file';
import { exportJSON, exportPDF, exportPNG, exportSVG } from '../io/export';
import { openImportedBoard } from '../app/navigation';
import { Icon } from './icons';
import { toast } from './Toast';
import { SessionButton } from '../session/SessionUI';
import { GitHubDialog, HistoryDialog, SyncButton } from '../github/GitHubUI';
import { AIButton } from '../ai/AIUI';
import { PresentButton } from '../present/PresentUI';
import { VoteButton } from '../vote/VoteUI';
import { TimerButton } from '../timer/TimerUI';
import { openShortcutsHelp } from './ShortcutsDialog';

export function TopBar() {
  const t = useT();
  const board = useUI((s) => s.board)!;
  const { canUndo, canRedo } = useUndoState();
  const lang = useLang((s) => s.lang);
  const setLang = useLang((s) => s.setLang);
  const [name, setName] = useState(board.name);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<'github' | 'history' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // keep the name in sync with edits from file loads (and, later, peers)
  useEffect(() => {
    const update = () => setName(board.name);
    board.meta.observe(update);
    return () => board.meta.unobserve(update);
  }, [board]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  const run = (fn: () => unknown) => async () => {
    setMenuOpen(false);
    try {
      await fn();
    } catch (e) {
      console.error(e);
      toast(String((e as Error)?.message ?? e));
    }
  };

  const save = async (saveAs: boolean) => {
    if (await saveBoardToFile(board, saveAs)) toast(t('savedToFile'));
  };

  const open = async () => {
    const res = await openBoardFile();
    if (res === 'invalid') return toast(t('invalidFile'));
    if (res) openImportedBoard(res.file, res.handle);
  };

  return (
    <div className="topbar">
      <div className="panel row">
        <a className="tool" href="#/" title={t('home')} aria-label={t('home')}>
          <Icon name="home" />
        </a>
        <input
          className="board-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => (board.name = name.trim() || t('untitled'))}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          aria-label="Board name"
        />
        <div className="menu-wrap" ref={menuRef}>
          <button className="tool" title={t('menu')} aria-label={t('menu')} onClick={() => setMenuOpen((v) => !v)}>
            <Icon name="menu" />
          </button>
          {menuOpen && (
            <div className="menu panel">
              <button onClick={run(() => save(false))}>{t('save')} <kbd>Ctrl+S</kbd></button>
              <button onClick={run(() => save(true))}>{t('saveAs')}</button>
              <button onClick={run(open)}>{t('open')} <kbd>Ctrl+O</kbd></button>
              <hr />
              <button onClick={run(() => setDialog('history'))}>
                <Icon name="history" size={16} /> {t('ghHistory')}
              </button>
              <button onClick={run(() => setDialog('github'))}>
                <Icon name="github" size={16} /> {t('ghTitle')}
              </button>
              <hr />
              <button onClick={run(() => exportPNG(board))}>{t('exportPng')}</button>
              <button onClick={run(() => exportSVG(board))}>{t('exportSvg')}</button>
              <button onClick={run(() => exportPDF(board))}>{t('exportPdf')}</button>
              <button onClick={run(() => exportJSON(board))}>{t('exportJson')}</button>
              <hr />
              <button onClick={run(openShortcutsHelp)}>
                {t('shortcuts')} <kbd>?</kbd>
              </button>
              <button onClick={run(() => setLang(lang === 'ar' ? 'en' : 'ar'))}>
                <Icon name="globe" size={16} /> {t('language')}
              </button>
            </div>
          )}
        </div>
        <SyncButton />
        <AIButton />
      </div>
      {dialog === 'github' && <GitHubDialog onClose={() => setDialog(null)} />}
      {dialog === 'history' && <HistoryDialog board={board} onClose={() => setDialog(null)} />}
      <div className="topbar-end">
      <SessionButton />
      <div className="panel row">
        <TimerButton />
        <VoteButton />
        <PresentButton />
        <button className="tool" disabled={!canUndo} title={t('undo')} aria-label={t('undo')} onClick={() => board.undoStep()}>
          <Icon name={lang === 'ar' ? 'redo' : 'undo'} />
        </button>
        <button className="tool" disabled={!canRedo} title={t('redo')} aria-label={t('redo')} onClick={() => board.redoStep()}>
          <Icon name={lang === 'ar' ? 'undo' : 'redo'} />
        </button>
      </div>
      </div>
    </div>
  );
}
