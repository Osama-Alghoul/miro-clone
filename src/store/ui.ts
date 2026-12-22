import { create } from 'zustand';
import { useEffect, useState } from 'react';
import type { Board } from './board';
import type { El, Tool, Viewport } from '../types';

export interface Defaults {
  stickyColor: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  penColor: string;
  penWidth: number;
}

interface UIState {
  board: Board | null;
  tool: Tool;
  selection: string[];
  editingId: string | null;
  viewport: Viewport;
  defaults: Defaults;
  /** in a live session without edit rights */
  readOnly: boolean;
  /** userId whose view we are following, if any */
  following: string | null;
  showCursors: boolean;
  setReadOnly: (v: boolean) => void;
  setFollowing: (id: string | null) => void;
  setShowCursors: (v: boolean) => void;
  setBoard: (b: Board | null) => void;
  setTool: (t: Tool) => void;
  select: (ids: string[]) => void;
  setEditing: (id: string | null) => void;
  /** any viewport change not coming from follow mode stops following */
  setViewport: (v: Viewport, opts?: { follow?: boolean }) => void;
  setDefaults: (d: Partial<Defaults>) => void;
}

export const useUI = create<UIState>((set) => ({
  board: null,
  tool: 'select',
  selection: [],
  editingId: null,
  viewport: { x: 0, y: 0, scale: 1 },
  defaults: {
    stickyColor: '#fef08a',
    fill: '#ffffff',
    stroke: '#1e293b',
    strokeWidth: 2,
    penColor: '#1e293b',
    penWidth: 3,
  },
  readOnly: false,
  following: null,
  showCursors: localStorage.getItem('lawha.showCursors') !== '0',
  setReadOnly: (readOnly) =>
    set((s) => {
      if (s.board) s.board.readOnly = readOnly;
      return readOnly
        ? { readOnly, editingId: null, tool: s.tool === 'hand' ? 'hand' : 'select' }
        : { readOnly };
    }),
  setFollowing: (following) => set({ following }),
  setShowCursors: (showCursors) => {
    localStorage.setItem('lawha.showCursors', showCursors ? '1' : '0');
    set({ showCursors });
  },
  setBoard: (board) =>
    set((s) => {
      if (board) board.readOnly = s.readOnly;
      return { board, selection: [], editingId: null };
    }),
  setTool: (tool) =>
    set((s) => {
      if (s.readOnly && tool !== 'select' && tool !== 'hand') return {};
      return { tool, editingId: null, ...(tool !== 'select' ? { selection: [] } : {}) };
    }),
  select: (selection) => set({ selection }),
  setEditing: (editingId) => set({ editingId }),
  setViewport: (viewport, opts) =>
    set((s) => (opts?.follow || !s.following ? { viewport } : { viewport, following: null })),
  setDefaults: (d) => set((s) => ({ defaults: { ...s.defaults, ...d } })),
}));

/** All elements of the current board, sorted by z, re-rendered on any change (local or remote). */
export function useElements(): El[] {
  const board = useUI((s) => s.board);
  const [els, setEls] = useState<El[]>(() => board?.all() ?? []);
  useEffect(() => {
    if (!board) return setEls([]);
    const update = () => setEls(board.all());
    update();
    board.elements.observe(update);
    return () => board.elements.unobserve(update);
  }, [board]);
  return els;
}

/** Undo / redo availability. */
export function useUndoState() {
  const board = useUI((s) => s.board);
  const [state, setState] = useState({ canUndo: false, canRedo: false });
  useEffect(() => {
    if (!board) return;
    const update = () =>
      setState({ canUndo: board.undo.canUndo(), canRedo: board.undo.canRedo() });
    update();
    board.undo.on('stack-item-added', update);
    board.undo.on('stack-item-popped', update);
    board.undo.on('stack-cleared', update);
    return () => {
      board.undo.off('stack-item-added', update);
      board.undo.off('stack-item-popped', update);
      board.undo.off('stack-cleared', update);
    };
  }, [board]);
  return state;
}
