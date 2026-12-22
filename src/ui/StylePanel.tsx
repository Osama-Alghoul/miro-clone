import { useT } from '../i18n';
import { useElements, useUI } from '../store/ui';
import type { El } from '../types';
import { deleteSelection, duplicateSelection, zOrder } from '../canvas/actions';
import { hasText, isConnector } from '../canvas/geom';
import { COLORS, STICKY_COLORS } from './Toolbar';
import { Icon } from './icons';

const FONT_SIZES = [12, 16, 20, 24, 32, 48, 64];

function Swatches({ colors, value, onPick, allowNone }: { colors: string[]; value?: string; onPick: (c: string | undefined) => void; allowNone?: boolean }) {
  return (
    <div className="swatches">
      {allowNone && (
        <button className={'swatch none' + (!value || value === 'transparent' ? ' active' : '')} onClick={() => onPick(undefined)} aria-label="none" />
      )}
      {colors.map((c) => (
        <button key={c} className={'swatch' + (value === c ? ' active' : '')} style={{ background: c }} onClick={() => onPick(c)} aria-label={c} />
      ))}
    </div>
  );
}

export function StylePanel() {
  const t = useT();
  const els = useElements();
  const board = useUI((s) => s.board)!;
  const selection = useUI((s) => s.selection);
  const editingId = useUI((s) => s.editingId);
  const setDefaults = useUI((s) => s.setDefaults);
  const readOnly = useUI((s) => s.readOnly);
  const sel = els.filter((e) => selection.includes(e.id));
  if (!sel.length || editingId || readOnly) return null;

  const first = sel[0];
  const types = new Set(sel.map((e) => e.type));
  const only = (...ts: El['type'][]) => [...types].every((x) => ts.includes(x));
  const anyLocked = sel.some((e) => e.locked);

  const apply = (patch: Partial<El>, filter: (e: El) => boolean = () => true) =>
    board.updateMany(sel.filter(filter).map((e) => [e.id, patch]));

  const isShape = (e: El) => e.type === 'rect' || e.type === 'ellipse' || e.type === 'diamond';
  const showFill = sel.some((e) => isShape(e) || e.type === 'sticky' || e.type === 'frame');
  const showStroke = sel.some((e) => isShape(e) || isConnector(e) || e.type === 'pen');
  const showText = sel.some(hasText);

  return (
    <div className="style-panel panel" onPointerDown={(e) => e.stopPropagation()}>
      {only('frame') && sel.length === 1 && (
        <input
          className="frame-name"
          value={first.name ?? ''}
          placeholder={t('frameName')}
          onChange={(e) => board.update(first.id, { name: e.target.value })}
          onKeyDown={(e) => e.stopPropagation()}
        />
      )}

      {showFill && (
        <div className="group">
          <span className="label">{t('fill')}</span>
          {only('sticky') ? (
            <Swatches colors={STICKY_COLORS} value={first.fill} onPick={(c) => { apply({ fill: c }); if (c) setDefaults({ stickyColor: c }); }} />
          ) : (
            <Swatches
              colors={['#ffffff', ...STICKY_COLORS.slice(0, 6), '#1e293b']}
              value={first.fill}
              allowNone
              onPick={(c) => { apply({ fill: c ?? 'transparent' }, (e) => e.type !== 'pen' && !isConnector(e)); setDefaults({ fill: c ?? 'transparent' }); }}
            />
          )}
        </div>
      )}

      {showStroke && (
        <div className="group">
          <span className="label">{t('stroke')}</span>
          <Swatches
            colors={COLORS.slice(0, 9)}
            value={first.stroke}
            onPick={(c) => { apply({ stroke: c }, (e) => isShape(e) || isConnector(e) || e.type === 'pen'); if (c) setDefaults({ stroke: c }); }}
          />
          <select
            value={first.strokeWidth ?? 2}
            onChange={(e) => apply({ strokeWidth: Number(e.target.value) }, (x) => isShape(x) || isConnector(x) || x.type === 'pen')}
            title={t('thickness')}
          >
            {[0, 1, 2, 3, 4, 6, 8, 12].map((w) => (
              <option key={w} value={w}>{w}px</option>
            ))}
          </select>
        </div>
      )}

      {sel.some((e) => e.type === 'arrow' || e.type === 'line') && (
        <div className="group">
          <button className={'tool small' + (first.arrowStart ? ' active' : '')} title={t('arrowStart')} onClick={() => apply({ type: 'arrow', arrowStart: !first.arrowStart }, isConnector)}>
            ←
          </button>
          <button className={'tool small' + (first.type === 'arrow' && first.arrowEnd !== false ? ' active' : '')} title={t('arrowEnd')} onClick={() => apply({ type: 'arrow', arrowEnd: !(first.type === 'arrow' && first.arrowEnd !== false) }, isConnector)}>
            →
          </button>
        </div>
      )}

      {showText && (
        <div className="group">
          <span className="label">{t('textColor')}</span>
          <Swatches colors={COLORS.slice(0, 9)} value={first.textColor ?? '#1e293b'} onPick={(c) => apply({ textColor: c }, hasText)} />
          <select value={first.fontSize ?? 20} onChange={(e) => apply({ fontSize: Number(e.target.value) }, hasText)} title={t('fontSize')}>
            {[...new Set([...FONT_SIZES, first.fontSize ?? 20])].sort((a, b) => a - b).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      )}

      <div className="group">
        <button className="tool small" title={t('duplicate')} onClick={duplicateSelection}><Icon name="copy" size={18} /></button>
        <button className="tool small" title={t('bringFront')} onClick={() => zOrder(true)}><Icon name="front" size={18} /></button>
        <button className="tool small" title={t('sendBack')} onClick={() => zOrder(false)}><Icon name="back" size={18} /></button>
        <button className="tool small" title={anyLocked ? t('unlock') : t('lock')} onClick={() => apply({ locked: !anyLocked })}>
          <Icon name={anyLocked ? 'unlock' : 'lock'} size={18} />
        </button>
        <button className="tool small danger" title={t('delete')} onClick={deleteSelection} disabled={anyLocked}><Icon name="trash" size={18} /></button>
      </div>
    </div>
  );
}
