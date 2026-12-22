import { useMemo } from 'react';
import { useLang, useT } from '../i18n';
import { useUI } from '../store/ui';
import type { El } from '../types';
import { viewportCenterWorld, zoomToFit } from '../canvas/actions';
import { openImportedBoard } from '../app/navigation';
import { Modal } from '../ui/Modal';
import { TEMPLATES, buildTemplate, centreOn, type NewEl, type Template } from './templates';

/** Adds a template to the open board, in the middle of the view. */
export function insertTemplate(tpl: Template) {
  const { board, select } = useUI.getState();
  if (!board || board.readOnly) return;
  const c = viewportCenterWorld();
  const created = board.add(centreOn(buildTemplate(tpl, useLang.getState().lang), c.x, c.y));
  select(created.map((e) => e.id));
  zoomToFit(true);
}

/** Starts a new board from a template. */
export function newBoardFromTemplate(tpl: Template) {
  const lang = useLang.getState().lang;
  const els = centreOn(buildTemplate(tpl, lang), 0, 0).map((e, i): El => ({ ...e, z: i + 1 }));
  openImportedBoard({ app: 'lawha', version: 1, name: tpl.name[lang === 'ar' ? 1 : 0], elements: els });
}

export function TemplatesDialog({ onClose, mode }: { onClose: () => void; mode: 'insert' | 'new' }) {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const i = lang === 'ar' ? 1 : 0;
  return (
    <Modal title={t('templates')} onClose={onClose} wide>
      <p className="muted small">{mode === 'insert' ? t('templatesInsertHelp') : t('templatesNewHelp')}</p>
      <div className="template-grid">
        {TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            className="template-card"
            onClick={() => {
              onClose();
              mode === 'insert' ? insertTemplate(tpl) : newBoardFromTemplate(tpl);
            }}
          >
            <Preview tpl={tpl} />
            <b>{tpl.name[i]}</b>
            <span className="muted small">{tpl.desc[i]}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** A small SVG drawing of a template, built from the same elements it inserts. */
function Preview({ tpl }: { tpl: Template }) {
  const lang = useLang((s) => s.lang);
  const els = useMemo(() => buildTemplate(tpl, lang), [tpl, lang]);
  const boxes = els.filter((e) => e.type !== 'arrow');
  const minX = Math.min(...boxes.map((e) => e.x)) - 20;
  const minY = Math.min(...boxes.map((e) => e.y - (e.type === 'frame' ? 30 : 0))) - 20;
  const maxX = Math.max(...boxes.map((e) => e.x + e.w)) + 20;
  const maxY = Math.max(...boxes.map((e) => e.y + e.h)) + 20;
  const sw = (maxX - minX) / 160; // about 1px at preview size
  return (
    <svg className="template-preview" viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
      {els.map((e) => shape(e, sw))}
    </svg>
  );
}

function shape(e: NewEl, sw: number) {
  const stroke = e.stroke ?? '#94a3b8';
  switch (e.type) {
    case 'frame':
      return <rect key={e.id} x={e.x} y={e.y} width={e.w} height={e.h} rx={4 * sw} fill="#fff" stroke="#cbd5e1" strokeWidth={sw} />;
    case 'sticky':
      return <rect key={e.id} x={e.x} y={e.y} width={e.w} height={e.h} fill={e.fill} />;
    case 'rect':
      return <rect key={e.id} x={e.x} y={e.y} width={e.w} height={e.h} rx={3 * sw} fill={e.fill} stroke={stroke} strokeWidth={sw * 1.5} />;
    case 'ellipse':
      return <ellipse key={e.id} cx={e.x + e.w / 2} cy={e.y + e.h / 2} rx={e.w / 2} ry={e.h / 2} fill={e.fill} stroke={stroke} strokeWidth={sw * 1.5} />;
    case 'diamond': {
      const { x, y, w, h } = e;
      return <polygon key={e.id} points={`${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`} fill={e.fill} stroke={stroke} strokeWidth={sw * 1.5} />;
    }
    case 'text': {
      // a grey bar standing in for the words
      const len = Math.min(e.w, (e.text?.length ?? 4) * (e.fontSize ?? 20) * 0.55);
      const x = e.align === 'right' ? e.x + e.w - len : e.x;
      return <rect key={e.id} x={x} y={e.y + (e.fontSize ?? 20) * 0.3} width={len} height={(e.fontSize ?? 20) * 0.7} rx={sw * 2} fill="#94a3b8" />;
    }
    case 'arrow': {
      const p = e.points ?? [0, 0, 0, 0];
      return <line key={e.id} x1={e.x + p[0]} y1={e.y + p[1]} x2={e.x + p[2]} y2={e.y + p[3]} stroke="#64748b" strokeWidth={sw * 1.5} />;
    }
    default:
      return null;
  }
}
