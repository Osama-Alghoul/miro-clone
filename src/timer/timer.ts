import type { Board } from '../store/board';
import { LOCAL } from '../store/board';

/*
 * A shared countdown kept in the board's meta map, so everyone in a session sees the
 * same timer. Only the end time is stored (or the time left while paused): each peer
 * counts down on its own clock, so clocks that disagree by a second or two show it.
 */

export interface TimerState {
  /** full length, for the progress ring */
  duration: number;
  /** epoch ms when it reaches zero; null while paused */
  endsAt: number | null;
  /** ms left when paused */
  remaining: number;
}

export const MAX_TIMER = 3 * 60 * 60 * 1000;

export function startTimer(duration: number, now = Date.now()): TimerState {
  const d = Math.max(1000, Math.min(MAX_TIMER, duration));
  return { duration: d, endsAt: now + d, remaining: d };
}

export function pauseTimer(t: TimerState, now = Date.now()): TimerState {
  return t.endsAt === null ? t : { ...t, endsAt: null, remaining: Math.max(0, t.endsAt - now) };
}

export function resumeTimer(t: TimerState, now = Date.now()): TimerState {
  return t.endsAt !== null || t.remaining <= 0 ? t : { ...t, endsAt: now + t.remaining };
}

export function addTime(t: TimerState, ms: number, now = Date.now()): TimerState {
  const left = Math.min(MAX_TIMER, timeLeft(t, now) + ms);
  return t.endsAt === null
    ? { ...t, remaining: left, duration: Math.max(t.duration, left) }
    : { ...t, endsAt: now + left, duration: Math.max(t.duration, left) };
}

export function timeLeft(t: TimerState, now = Date.now()): number {
  return Math.max(0, t.endsAt === null ? t.remaining : t.endsAt - now);
}

export function formatTime(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function getTimer(board: Board): TimerState | null {
  return (board.meta.get('timer') as TimerState | undefined) ?? null;
}

export function setTimer(board: Board, t: TimerState | null) {
  if (board.readOnly) return;
  board.doc.transact(() => (t ? board.meta.set('timer', t) : board.meta.delete('timer')), LOCAL);
}
