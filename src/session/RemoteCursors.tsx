import { useUI } from '../store/ui';
import { worldToScreen } from '../canvas/geom';
import { useSession } from './session';

/** Other people's cursors, drawn as HTML over the canvas so labels stay crisp at any zoom. */
export function RemoteCursors() {
  const peers = useSession((s) => s.peers);
  const viewport = useUI((s) => s.viewport);
  const show = useUI((s) => s.showCursors);
  if (!show) return null;
  return (
    <div className="cursors" aria-hidden>
      {Object.values(peers).map((p) => {
        if (!p.cursor) return null;
        const s = worldToScreen(viewport, { x: p.cursor[0], y: p.cursor[1] });
        return (
          <div key={p.userId} className="cursor" style={{ transform: `translate(${s.x}px, ${s.y}px)`, ['--c' as string]: p.color }}>
            <svg width="18" height="18" viewBox="0 0 18 18">
              <path d="M1 1l6 15 2.2-6.2L16 7.5z" fill={p.color} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            <span className="cursor-label">{p.name}</span>
          </div>
        );
      })}
    </div>
  );
}
