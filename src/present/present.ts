import { create } from 'zustand';
import type { El, Viewport } from '../types';
import { useUI } from '../store/ui';
import { useLang } from '../i18n';
import { fitViewport } from '../canvas/geom';
import { screen } from '../canvas/actions';

/*
 * Presentation mode: every frame is a slide. Slides follow reading order: rows from top
 * to bottom, and within a row left to right (right to left in Arabic).
 */

/** Orders frames like lines of text. Frames whose tops are close enough share a row. */
export function slideOrder(frames: El[], rtl: boolean): El[] {
  const sorted = [...frames].sort((a, b) => a.y - b.y);
  const rows: El[][] = [];
  for (const f of sorted) {
    const row = rows[rows.length - 1];
    // same row when this frame starts above the middle of the row's first frame
    if (row && f.y < row[0].y + row[0].h / 2) row.push(f);
    else rows.push([f]);
  }
  return rows.flatMap((r) => r.sort((a, b) => (rtl ? b.x + b.w - (a.x + a.w) : a.x - b.x)));
}

interface PresentState {
  active: boolean;
  index: number;
  slides: string[];
}

export const usePresent = create<PresentState>(() => ({ active: false, index: 0, slides: [] }));

let onChange: ((presenting: boolean) => void) | null = null;
/** Lets the session module tell peers when we start or stop presenting. */
export function onPresentChange(fn: typeof onChange) {
  onChange = fn;
}

export function frameSlides(): El[] {
  const board = useUI.getState().board;
  if (!board) return [];
  return slideOrder(
    board.all().filter((e) => e.type === 'frame'),
    useLang.getState().lang === 'ar',
  );
}

/** Starts presenting; returns false when the board has no frames. */
export function startPresenting(fromSelection = true): boolean {
  const slides = frameSlides();
  if (!slides.length) return false;
  const { selection } = useUI.getState();
  const start = fromSelection ? Math.max(0, slides.findIndex((f) => selection.includes(f.id))) : 0;
  useUI.getState().select([]);
  useUI.getState().setEditing(null);
  usePresent.setState({ active: true, index: start, slides: slides.map((f) => f.id) });
  document.documentElement.requestFullscreen?.().catch(() => {});
  onChange?.(true);
  // the screen size changes when fullscreen kicks in
  requestAnimationFrame(() => show(start, false));
  return true;
}

export function stopPresenting() {
  if (!usePresent.getState().active) return;
  usePresent.setState({ active: false });
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  onChange?.(false);
}

export function goTo(index: number, animate = true) {
  const { slides, active } = usePresent.getState();
  if (!active) return;
  const i = Math.max(0, Math.min(slides.length - 1, index));
  usePresent.setState({ index: i });
  show(i, animate);
}

export function step(d: number) {
  goTo(usePresent.getState().index + d);
}

/** Fits the slide to the screen, gliding there unless animate is false. */
function show(i: number, animate: boolean) {
  const board = useUI.getState().board;
  const id = usePresent.getState().slides[i];
  const f = id ? board?.get(id) : undefined;
  if (!f) return;
  // leave room for the frame title above it
  const target = fitViewport({ x: f.x, y: f.y - 30, w: f.w, h: f.h + 30 }, screen.w, screen.h, 32);
  if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    useUI.getState().setViewport(target);
    return;
  }
  glide(useUI.getState().viewport, target);
}

let raf = 0;
function glide(from: Viewport, to: Viewport) {
  cancelAnimationFrame(raf);
  const t0 = performance.now();
  const D = 450;
  const tick = (now: number) => {
    const k = Math.min(1, (now - t0) / D);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; // ease in-out
    // interpolate the scale geometrically so zooming feels even
    const scale = from.scale * Math.pow(to.scale / from.scale, e);
    // keep the world point at the screen centre moving in a straight line
    const cx = (screen.w / 2 - from.x) / from.scale + ((screen.w / 2 - to.x) / to.scale - (screen.w / 2 - from.x) / from.scale) * e;
    const cy = (screen.h / 2 - from.y) / from.scale + ((screen.h / 2 - to.y) / to.scale - (screen.h / 2 - from.y) / from.scale) * e;
    useUI.getState().setViewport({ scale, x: screen.w / 2 - cx * scale, y: screen.h / 2 - cy * scale });
    if (k < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

/** Re-fits the current slide (after the window or fullscreen state changes). */
export function refit() {
  if (usePresent.getState().active) show(usePresent.getState().index, false);
}
