import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUI } from '../store/ui';
import { isRTL } from '../i18n';
import { FONT, TEXT_PAD } from './ElementShape';
import { worldToScreen } from './geom';
import type { El } from '../types';

/** An HTML textarea laid over the element being edited, matching its size and font. */
export function TextEditor({ id }: { id: string }) {
  const board = useUI((s) => s.board)!;
  const viewport = useUI((s) => s.viewport);
  const setEditing = useUI((s) => s.setEditing);
  const el = board.get(id);
  const [value, setValue] = useState(el?.text ?? '');
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    ta.focus();
    ta.select();
  }, []);

  // grow free text boxes with their content
  useLayoutEffect(() => {
    const ta = ref.current;
    if (!ta || el?.type !== 'text') return;
    ta.style.height = '0px';
    ta.style.height = ta.scrollHeight + 'px';
  }, [value, el?.type, viewport.scale]);

  if (!el) return null;

  const commit = () => {
    if (done.current) return;
    done.current = true;
    const cur = board.get(id);
    if (cur) {
      if (cur.type === 'text' && !value.trim()) {
        board.remove([id]);
      } else {
        const patch: Partial<El> = { text: value };
        if (cur.type === 'text' && ref.current) {
          patch.h = Math.max(20, ref.current.scrollHeight / viewport.scale);
        }
        board.update(id, patch);
      }
    }
    setEditing(null);
  };

  const s = viewport.scale;
  const p = worldToScreen(viewport, { x: el.x, y: el.y });
  const pad = el.type === 'text' ? 2 : el.type === 'diamond' ? el.w * 0.18 : TEXT_PAD;
  const rtl = isRTL(value);

  return (
    <textarea
      ref={ref}
      className="text-editor"
      value={value}
      dir="auto"
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          commit();
        }
      }}
      style={{
        left: p.x,
        top: p.y,
        width: el.w * s,
        height: el.type === 'text' ? undefined : el.h * s,
        padding: `${(el.type === 'text' ? 0 : pad) * s}px ${pad * s}px`,
        fontFamily: FONT,
        fontSize: (el.fontSize ?? 20) * s,
        lineHeight: 1.25,
        color: el.textColor ?? '#1e293b',
        textAlign: el.align ?? (el.type === 'text' ? (rtl ? 'right' : 'left') : 'center'),
        transform: `rotate(${el.rotation}deg)`,
        background: el.type === 'sticky' ? el.fill : 'transparent',
      }}
    />
  );
}
