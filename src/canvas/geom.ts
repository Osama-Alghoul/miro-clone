import type { Box, El, Viewport } from '../types';

export const isConnector = (e: El) => e.type === 'arrow' || e.type === 'line';
export const isBoxType = (e: El) => !isConnector(e) && e.type !== 'pen';
export const canBind = (e: El) => isBoxType(e) && e.type !== 'frame';
export const hasText = (e: El) =>
  e.type === 'sticky' || e.type === 'text' || e.type === 'rect' || e.type === 'ellipse' || e.type === 'diamond';

export function center(e: El) {
  return { x: e.x + e.w / 2, y: e.y + e.h / 2 };
}

/** Where a ray from the element's centre toward `to` leaves its outline. */
export function boundaryPoint(e: El, to: { x: number; y: number }, gap = 6) {
  const c = center(e);
  const dx = to.x - c.x;
  const dy = to.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const hw = e.w / 2 + gap;
  const hh = e.h / 2 + gap;
  let t: number;
  if (e.type === 'ellipse') {
    t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  } else if (e.type === 'diamond') {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  } else {
    t = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
  }
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Absolute [x1, y1, x2, y2] of a connector, following bound elements. */
export function connectorPoints(e: El, getEl: (id: string) => El | undefined): number[] {
  const pts = e.points ?? [0, 0, 0, 0];
  let p1 = { x: e.x + pts[0], y: e.y + pts[1] };
  let p2 = { x: e.x + pts[2], y: e.y + pts[3] };
  const a = e.startId ? getEl(e.startId) : undefined;
  const b = e.endId ? getEl(e.endId) : undefined;
  if (a) p1 = boundaryPoint(a, b ? center(b) : p2);
  if (b) p2 = boundaryPoint(b, a ? center(a) : p1);
  return [p1.x, p1.y, p2.x, p2.y];
}

export function bounds(e: El, getEl: (id: string) => El | undefined): Box {
  if (isConnector(e)) {
    const [x1, y1, x2, y2] = connectorPoints(e, getEl);
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
  }
  if (e.type === 'pen' && e.points) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < e.points.length; i += 2) {
      minX = Math.min(minX, e.points[i]);
      maxX = Math.max(maxX, e.points[i]);
      minY = Math.min(minY, e.points[i + 1]);
      maxY = Math.max(maxY, e.points[i + 1]);
    }
    return { x: e.x + minX, y: e.y + minY, w: maxX - minX, h: maxY - minY };
  }
  return { x: e.x, y: e.y, w: e.w, h: e.h };
}

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function intersects(a: Box, b: Box) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

export function contains(outer: Box, inner: Box) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

export function normBox(x1: number, y1: number, x2: number, y2: number): Box {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

export function screenToWorld(v: Viewport, p: { x: number; y: number }) {
  return { x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale };
}

export function worldToScreen(v: Viewport, p: { x: number; y: number }) {
  return { x: p.x * v.scale + v.x, y: p.y * v.scale + v.y };
}

export const MIN_SCALE = 0.05;
export const MAX_SCALE = 8;
export const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

/** Viewport that fits `box` into a screen of size w×h. */
export function fitViewport(box: Box | null, w: number, h: number, pad = 80): Viewport {
  if (!box || box.w + box.h === 0) return { x: w / 2 - (box?.x ?? 0), y: h / 2 - (box?.y ?? 0), scale: 1 };
  const scale = clampScale(Math.min((w - pad * 2) / Math.max(box.w, 1), (h - pad * 2) / Math.max(box.h, 1), 2));
  return {
    scale,
    x: w / 2 - (box.x + box.w / 2) * scale,
    y: h / 2 - (box.y + box.h / 2) * scale,
  };
}
