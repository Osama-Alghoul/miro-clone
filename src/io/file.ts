import type { Board } from '../store/board';
import type { BoardFile, El } from '../types';

/* File System Access API (Chrome, Edge, Opera). Other browsers fall back to download / upload. */
const w = window as any;
export const hasFS = typeof w.showSaveFilePicker === 'function';

const handles = new Map<string, any>(); // board id -> file handle

export function toBoardFile(board: Board): BoardFile {
  return { app: 'lawha', version: 1, name: board.name, elements: board.all() };
}

export function parseBoardFile(text: string): BoardFile | null {
  try {
    const data = JSON.parse(text);
    if (data?.app !== 'lawha' || !Array.isArray(data.elements)) return null;
    const elements = (data.elements as El[]).filter(
      (e) => e && typeof e.id === 'string' && typeof e.type === 'string' && typeof e.x === 'number',
    );
    return {
      app: 'lawha',
      version: 1,
      name: String(data.name || 'Untitled board'),
      elements,
      ...(typeof data.id === 'string' ? { id: data.id } : {}),
      ...(typeof data.ydoc === 'string' ? { ydoc: data.ydoc } : {}),
    };
  } catch {
    return null;
  }
}

const safeName = (name: string) => name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'board';

export function download(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Saves the board to a file. Re-uses the last file for this board unless `saveAs`. Returns false if cancelled. */
export async function saveBoardToFile(board: Board, saveAs = false): Promise<boolean> {
  const json = JSON.stringify(toBoardFile(board));
  const filename = `${safeName(board.name)}.lawha.json`;
  if (!hasFS) {
    download(new Blob([json], { type: 'application/json' }), filename);
    return true;
  }
  try {
    let handle = saveAs ? undefined : handles.get(board.id);
    if (!handle) {
      handle = await w.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: 'Lawha board', accept: { 'application/json': ['.json'] } }],
      });
      handles.set(board.id, handle);
    }
    const writable = await handle.createWritable();
    await writable.write(json);
    await writable.close();
    return true;
  } catch (e: any) {
    if (e?.name === 'AbortError') return false;
    throw e;
  }
}

/** Lets the user pick a board file. Resolves with its contents, or null if cancelled. */
export async function openBoardFile(): Promise<{ file: BoardFile; handle?: any } | null | 'invalid'> {
  if (hasFS) {
    try {
      const [handle] = await w.showOpenFilePicker({
        types: [{ description: 'Lawha board', accept: { 'application/json': ['.json'] } }],
      });
      const text = await (await handle.getFile()).text();
      const file = parseBoardFile(text);
      return file ? { file, handle } : 'invalid';
    } catch (e: any) {
      if (e?.name === 'AbortError') return null;
      throw e;
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const file = parseBoardFile(await f.text());
      resolve(file ? { file } : 'invalid');
    };
    input.click();
  });
}

export function rememberHandle(boardId: string, handle: any) {
  if (handle) handles.set(boardId, handle);
}
