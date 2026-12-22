import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { useUI } from '../store/ui';
import type { Board } from '../store/board';
import { Icon } from '../ui/icons';
import { Modal } from '../ui/Modal';
import { toast } from '../ui/Toast';
import { addTime, formatTime, getTimer, pauseTimer, resumeTimer, setTimer, startTimer, timeLeft, type TimerState } from './timer';

function useTimer(board: Board | null) {
  const [timer, setState] = useState<TimerState | null>(() => (board ? getTimer(board) : null));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!board) return;
    const update = () => setState(getTimer(board));
    update();
    board.meta.observe(update);
    return () => board.meta.unobserve(update);
  }, [board]);
  useEffect(() => {
    if (!timer?.endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [timer?.endsAt]);
  return { timer, left: timer ? timeLeft(timer, now) : 0 };
}

/** Three short beeps, made with WebAudio (no sound files). */
function chime() {
  try {
    const ctx = new AudioContext();
    [0, 0.35, 0.7].forEach((at) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.3);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch {
    /* no audio available */
  }
}

export function TimerButton() {
  const t = useT();
  const board = useUI((s) => s.board);
  const { timer, left } = useTimer(board);
  const [open, setOpen] = useState(false);

  // ring once when this timer reaches zero (each peer rings on its own)
  const rung = useRef<number | null>(null);
  useEffect(() => {
    if (timer?.endsAt && left === 0 && rung.current !== timer.endsAt) {
      rung.current = timer.endsAt;
      chime();
      toast(t('timeUp'));
    }
  }, [timer?.endsAt, left, t]);

  const running = !!timer?.endsAt && left > 0;
  const showing = timer && (left > 0 || timer.endsAt);
  return (
    <>
      <button
        className={`tool timer-btn${showing ? ' on' : ''}${showing && left === 0 ? ' done' : ''}${timer && !timer.endsAt ? ' paused' : ''}`}
        title={t('timer')}
        aria-label={t('timer')}
        onClick={() => setOpen(true)}
      >
        <Icon name="timer" />
        {showing && (
          <span className="timer-text" aria-live={running ? 'off' : 'polite'}>
            {formatTime(left)}
          </span>
        )}
      </button>
      {open && board && <TimerDialog board={board} timer={timer} left={left} onClose={() => setOpen(false)} />}
    </>
  );
}

function TimerDialog({ board, timer, left, onClose }: { board: Board; timer: TimerState | null; left: number; onClose: () => void }) {
  const t = useT();
  const readOnly = useUI((s) => s.readOnly);
  const [minutes, setMinutes] = useState('5');
  const set = (s: TimerState | null) => setTimer(board, s);
  const running = !!timer?.endsAt && left > 0;
  const paused = !!timer && !timer.endsAt && timer.remaining > 0;

  return (
    <Modal title={t('timer')} onClose={onClose}>
      {timer && (left > 0 || paused) ? (
        <>
          <div className="timer-big" dir="ltr">
            {formatTime(left)}
          </div>
          <div className="chips timer-actions">
            {running ? (
              <button className="btn" disabled={readOnly} onClick={() => set(pauseTimer(timer))}>
                {t('pause')}
              </button>
            ) : (
              <button className="btn primary" disabled={readOnly} onClick={() => set(resumeTimer(timer))}>
                {t('resume')}
              </button>
            )}
            <button className="btn" disabled={readOnly} onClick={() => set(addTime(timer, 60_000))}>
              +1 {t('min')}
            </button>
            <button className="btn danger" disabled={readOnly} onClick={() => set(null)}>
              {t('stopTimer')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted small">{t('timerIntro')}</p>
          <div className="chips">
            {[1, 3, 5, 10, 15, 30].map((m) => (
              <button
                key={m}
                className="chip"
                disabled={readOnly}
                onClick={() => {
                  set(startTimer(m * 60_000));
                  onClose();
                }}
              >
                {m} {t('min')}
              </button>
            ))}
          </div>
          <div className="copy-row">
            <label className="field" style={{ flex: 1 }}>
              <span>{t('customMinutes')}</span>
              <input type="number" min={1} max={180} value={minutes} onChange={(e) => setMinutes(e.target.value)} dir="ltr" />
            </label>
            <button
              className="btn primary"
              style={{ alignSelf: 'flex-end' }}
              disabled={readOnly || !(Number(minutes) > 0)}
              onClick={() => {
                set(startTimer(Number(minutes) * 60_000));
                onClose();
              }}
            >
              {t('startTimer')}
            </button>
          </div>
          {timer && (
            <button className="btn ghost" disabled={readOnly} onClick={() => set(null)}>
              {t('clearTimer')}
            </button>
          )}
        </>
      )}
      {readOnly && <p className="muted small">{t('timerViewOnly')}</p>}
    </Modal>
  );
}
