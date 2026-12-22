import { useEffect } from 'react';
import { useLang, useT } from '../i18n';
import { useUI } from '../store/ui';
import { useSession } from '../session/session';
import { Icon } from '../ui/icons';
import { toast } from '../ui/Toast';
import { goTo, refit, startPresenting, step, stopPresenting, usePresent } from './present';

export function PresentButton() {
  const t = useT();
  return (
    <button
      className="tool"
      title={t('present')}
      aria-label={t('present')}
      onClick={() => {
        if (!startPresenting()) toast(t('presentNoFrames'));
      }}
    >
      <Icon name="play" />
    </button>
  );
}

/** Slide controls and keyboard handling while presenting. */
export function PresentControls() {
  const t = useT();
  const active = usePresent((s) => s.active);
  const index = usePresent((s) => s.index);
  const slides = usePresent((s) => s.slides);
  const board = useUI((s) => s.board);
  const rtl = useLang((s) => s.lang === 'ar');

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const fwd = rtl ? 'ArrowLeft' : 'ArrowRight';
      const back = rtl ? 'ArrowRight' : 'ArrowLeft';
      let handled = true;
      if (e.key === fwd || e.key === 'PageDown' || e.key === ' ' || e.key === 'ArrowDown') step(1);
      else if (e.key === back || e.key === 'PageUp' || e.key === 'ArrowUp') step(-1);
      else if (e.key === 'Home') goTo(0);
      else if (e.key === 'End') goTo(Infinity);
      else if (e.key === 'Escape') stopPresenting();
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation(); // keep the editor's shortcuts out of it
      }
    };
    // leaving fullscreen with the browser's own Esc ends the presentation too
    let wasFull = !!document.fullscreenElement;
    const onFull = () => {
      if (wasFull && !document.fullscreenElement) stopPresenting();
      wasFull = !!document.fullscreenElement;
      refit();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', refit);
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', refit);
      document.removeEventListener('fullscreenchange', onFull);
    };
  }, [active, rtl]);

  // a frame deleted mid-presentation
  useEffect(() => {
    if (active && board && slides.length && !board.get(slides[index])) stopPresenting();
  }, [active, board, slides, index]);

  if (!active) return null;
  const name = board?.get(slides[index])?.name || t('untitledFrame');
  return (
    <div className="present-bar panel" role="toolbar" aria-label={t('present')}>
      <button className="tool" onClick={() => step(-1)} disabled={index === 0} aria-label={t('prevSlide')} title={t('prevSlide')}>
        <Icon name={rtl ? 'chevronRight' : 'chevronLeft'} />
      </button>
      <span className="present-count" dir="auto">
        {index + 1} / {slides.length} · {name}
      </span>
      <button className="tool" onClick={() => step(1)} disabled={index === slides.length - 1} aria-label={t('nextSlide')} title={t('nextSlide')}>
        <Icon name={rtl ? 'chevronLeft' : 'chevronRight'} />
      </button>
      <button className="tool" onClick={stopPresenting} aria-label={t('stopPresenting')} title={t('stopPresenting')}>
        <Icon name="x" />
      </button>
    </div>
  );
}

/** Tells everyone else in a session who is presenting, with a one-click follow. */
export function PresenterBanner() {
  const t = useT();
  const peers = useSession((s) => s.peers);
  const following = useUI((s) => s.following);
  const presenting = usePresent((s) => s.active);
  const p = Object.values(peers).find((x) => x.presenting);
  if (!p || presenting || following === p.userId) return null;
  return (
    <div className="presenter-banner panel" style={{ ['--c' as string]: p.color }}>
      <Icon name="play" size={16} /> <b>{p.name}</b> {t('isPresenting')}
      <button className="btn primary" onClick={() => useUI.getState().setFollowing(p.userId)}>
        {t('followPresenter')}
      </button>
    </div>
  );
}
