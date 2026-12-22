import { nanoid } from 'nanoid';
import { useUI } from '../store/ui';
import type { El } from '../types';
import { bounds, canBind, clampScale, fitViewport, isConnector, screenToWorld, unionBox } from './geom';

/** Size of the canvas on screen, kept current by the Board component. */
export const screen = { w: window.innerWidth, h: window.innerHeight };

const ui = () => useUI.getState();
const getEl = (id: string) => ui().board?.get(id);

export function viewportCenterWorld() {
  return screenToWorld(ui().viewport, { x: screen.w / 2, y: screen.h / 2 });
}

/** Topmost element under a world point that a connector can attach to. */
export function bindTargetAt(p: { x: number; y: number }, exclude?: string): El | undefined {
  const board = ui().board;
  if (!board) return;
  const els = board.all().reverse();
  return els.find(
    (e) =>
      e.id !== exclude &&
      canBind(e) &&
      p.x >= e.x - 4 &&
      p.x <= e.x + e.w + 4 &&
      p.y >= e.y - 4 &&
      p.y <= e.y + e.h + 4,
  );
}

export function deleteSelection() {
  const { board, selection, select } = ui();
  if (!board || !selection.length) return;
  board.remove(selection.filter((id) => !board.get(id)?.locked));
  select([]);
}

/** Copies elements with fresh ids, keeping connector bindings inside the copied set. */
function cloneSet(els: El[], dx: number, dy: number): Omit<El, 'z'>[] {
  const idMap = new Map(els.map((e) => [e.id, nanoid(10)]));
  return els.map((e) => {
    const copy: El = { ...e, id: idMap.get(e.id)!, x: e.x + dx, y: e.y + dy, locked: false };
    if (isConnector(e)) {
      if (e.startId) {
        if (idMap.has(e.startId)) copy.startId = idMap.get(e.startId);
        else delete copy.startId;
      }
      if (e.endId) {
        if (idMap.has(e.endId)) copy.endId = idMap.get(e.endId);
        else delete copy.endId;
      }
    }
    const { z: _z, ...rest } = copy;
    return rest;
  });
}

export function duplicateSelection() {
  const { board, selection, select } = ui();
  if (!board || !selection.length) return;
  const els = selection.map((id) => board.get(id)).filter(Boolean) as El[];
  const created = board.add(cloneSet(els.sort((a, b) => a.z - b.z), 24, 24));
  select(created.map((e) => e.id));
}

const CLIP_PREFIX = 'lawha-clipboard:';

export function serializeSelection(): string | null {
  const { board, selection } = ui();
  if (!board || !selection.length) return null;
  const els = selection.map((id) => board.get(id)).filter(Boolean) as El[];
  return CLIP_PREFIX + JSON.stringify(els);
}

let pasteCount = 0;
export function pasteText(text: string) {
  const { board, select } = ui();
  if (!board) return;
  if (text.startsWith(CLIP_PREFIX)) {
    try {
      const els = JSON.parse(text.slice(CLIP_PREFIX.length)) as El[];
      const box = unionBox(els.map((e) => bounds(e, (id) => els.find((x) => x.id === id))));
      const c = viewportCenterWorld();
      pasteCount++;
      const dx = box ? c.x - (box.x + box.w / 2) + (pasteCount % 5) * 16 : 0;
      const dy = box ? c.y - (box.y + box.h / 2) + (pasteCount % 5) * 16 : 0;
      const created = board.add(cloneSet(els.sort((a, b) => a.z - b.z), dx, dy));
      select(created.map((e) => e.id));
    } catch {
      /* ignore malformed clipboard */
    }
    return;
  }
  const c = viewportCenterWorld();
  const long = text.length > 140;
  const el = board.add({
    type: long ? 'text' : 'sticky',
    x: c.x - (long ? 200 : 100),
    y: c.y - 100,
    w: long ? 400 : 200,
    h: long ? 200 : 200,
    rotation: 0,
    text,
    fontSize: long ? 18 : 20,
    fill: long ? undefined : ui().defaults.stickyColor,
  });
  select([el.id]);
}

export function selectAll() {
  const { board, select } = ui();
  if (board) select(board.all().map((e) => e.id));
}

export function nudge(dx: number, dy: number) {
  const { board, selection } = ui();
  if (!board) return;
  board.updateMany(
    selection
      .map((id) => board.get(id))
      .filter((e): e is El => !!e && !e.locked)
      .map((e) => [e.id, { x: e.x + dx, y: e.y + dy }]),
  );
}

export function zOrder(front: boolean) {
  const { board, selection } = ui();
  if (!board || !selection.length) return;
  const els = (selection.map((id) => board.get(id)).filter(Boolean) as El[]).sort((a, b) => a.z - b.z);
  let z = front ? board.maxZ() : board.minZ() - els.length;
  board.updateMany(els.map((e) => [e.id, { z: ++z }]));
}

export function zoomBy(factor: number, at = { x: screen.w / 2, y: screen.h / 2 }) {
  const { viewport, setViewport } = ui();
  const scale = clampScale(viewport.scale * factor);
  const world = screenToWorld(viewport, at);
  setViewport({ scale, x: at.x - world.x * scale, y: at.y - world.y * scale });
}

export function zoomTo(scale: number) {
  zoomBy(scale / ui().viewport.scale);
}

export function zoomToFit(onlySelection = false) {
  const { board, selection, setViewport } = ui();
  if (!board) return;
  const els = onlySelection && selection.length ? (selection.map(getEl).filter(Boolean) as El[]) : board.all();
  const box = unionBox(els.map((e) => bounds(e, getEl)));
  setViewport(fitViewport(box, screen.w, screen.h));
}

// ---------- images ----------

const MAX_IMAGE_PX = 1600;

export function fileToDataURL(file: File): Promise<{ src: string; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(1, MAX_IMAGE_PX / Math.max(img.width, img.height));
      const w = Math.round(img.width * ratio);
      const h = Math.round(img.height * ratio);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
      const keepAlpha = file.type === 'image/png' || file.type === 'image/gif' || file.type === 'image/svg+xml';
      const src = keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85);
      URL.revokeObjectURL(url);
      resolve({ src, w, h });
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

export async function insertImages(files: File[], at?: { x: number; y: number }) {
  const { board, select, setTool } = ui();
  if (!board) return;
  const p = at ?? viewportCenterWorld();
  const ids: string[] = [];
  let offset = 0;
  for (const f of files.filter((f) => f.type.startsWith('image/'))) {
    const { src, w, h } = await fileToDataURL(f);
    const s = Math.min(1, 600 / Math.max(w, h));
    const el = board.add({
      type: 'image',
      x: p.x - (w * s) / 2 + offset,
      y: p.y - (h * s) / 2 + offset,
      w: w * s,
      h: h * s,
      rotation: 0,
      src,
    });
    ids.push(el.id);
    offset += 30;
  }
  if (ids.length) {
    setTool('select');
    select(ids);
  }
}

export function pickImages() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.onchange = () => input.files && insertImages(Array.from(input.files));
  input.click();
}
