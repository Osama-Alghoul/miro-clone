import { useEffect } from 'react';
import { useUI } from '../store/ui';
import type { Tool } from '../types';
import {
  deleteSelection,
  duplicateSelection,
  insertImages,
  nudge,
  pasteText,
  pickImages,
  selectAll,
  serializeSelection,
  zOrder,
  zoomBy,
  zoomTo,
  zoomToFit,
} from '../canvas/actions';
import { hasText } from '../canvas/geom';
import { openBoardFile, saveBoardToFile } from '../io/file';
import { openImportedBoard } from './navigation';
import { t } from '../i18n';
import { toast } from '../ui/Toast';
import { openShortcutsHelp } from '../ui/ShortcutsDialog';

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  h: 'hand',
  n: 'sticky',
  t: 'text',
  r: 'rect',
  o: 'ellipse',
  d: 'diamond',
  a: 'arrow',
  l: 'line',
  p: 'pen',
  e: 'eraser',
  f: 'frame',
};

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

export function useShortcuts() {
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const ui = useUI.getState();
      const board = ui.board;
      if (!board) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();

      if (mod) {
        if (k === 'z') {
          e.preventDefault();
          e.shiftKey ? board.redoStep() : board.undoStep();
        } else if (k === 'y') {
          e.preventDefault();
          board.redoStep();
        } else if (k === 'd') {
          e.preventDefault();
          duplicateSelection();
        } else if (k === 'a') {
          e.preventDefault();
          selectAll();
        } else if (k === 's') {
          e.preventDefault();
          try {
            if (await saveBoardToFile(board, e.shiftKey)) toast(t('savedToFile'));
          } catch (err) {
            toast(String(err));
          }
        } else if (k === 'o') {
          e.preventDefault();
          const res = await openBoardFile();
          if (res === 'invalid') toast(t('invalidFile'));
          else if (res) openImportedBoard(res.file, res.handle);
        } else if (k === '=' || k === '+') {
          e.preventDefault();
          zoomBy(1.2);
        } else if (k === '-') {
          e.preventDefault();
          zoomBy(1 / 1.2);
        } else if (k === '0') {
          e.preventDefault();
          zoomTo(1);
        }
        return;
      }

      if (e.shiftKey && (e.code === 'Digit1' || e.code === 'Digit2')) {
        e.preventDefault();
        zoomToFit(e.code === 'Digit2');
        return;
      }

      switch (e.key) {
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          deleteSelection();
          return;
        case 'Escape':
          if (ui.selection.length) ui.select([]);
          else ui.setTool('select');
          return;
        case 'Enter': {
          const el = ui.selection.length === 1 ? board.get(ui.selection[0]) : undefined;
          if (el && hasText(el) && !el.locked) {
            e.preventDefault();
            ui.setEditing(el.id);
          }
          return;
        }
        case 'ArrowLeft':
        case 'ArrowRight':
        case 'ArrowUp':
        case 'ArrowDown': {
          if (!ui.selection.length) return;
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          nudge(dx, dy);
          return;
        }
        case ']':
          zOrder(true);
          return;
        case '[':
          zOrder(false);
          return;
      }
      if (e.key === '?') return openShortcutsHelp();
      if (e.altKey) return;
      if (k === 'i') return pickImages();
      const tool = TOOL_KEYS[k];
      if (tool) ui.setTool(tool);
    };

    // clipboard uses the native events, so it works without permission prompts
    const onCopy = (e: ClipboardEvent) => {
      if (isTyping(e.target)) return;
      const data = serializeSelection();
      if (!data) return;
      e.preventDefault();
      e.clipboardData?.setData('text/plain', data);
      if (e.type === 'cut') deleteSelection();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target) || !useUI.getState().board) return;
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        insertImages(files);
        return;
      }
      const text = e.clipboardData?.getData('text/plain');
      if (text) {
        e.preventDefault();
        pasteText(text);
      }
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, []);
}
