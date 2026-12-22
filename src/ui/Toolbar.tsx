import { useState } from 'react';
import { useT, type TKey } from '../i18n';
import { TemplatesDialog } from '../templates/TemplatesUI';
import { useUI } from '../store/ui';
import type { Tool } from '../types';
import { pickImages } from '../canvas/actions';
import { Icon } from './icons';

const TOOLS: Tool[] = ['select', 'hand', 'sticky', 'text', 'rect', 'ellipse', 'diamond', 'arrow', 'line', 'pen', 'eraser', 'frame'];

export const STICKY_COLORS = ['#fef08a', '#fdba74', '#f9a8d4', '#c4b5fd', '#93c5fd', '#86efac', '#e2e8f0', '#ffffff'];
export const COLORS = ['#1e293b', '#64748b', '#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff'];

export function Toolbar() {
  const t = useT();
  const tool = useUI((s) => s.tool);
  const setTool = useUI((s) => s.setTool);
  const defaults = useUI((s) => s.defaults);
  const setDefaults = useUI((s) => s.setDefaults);
  const readOnly = useUI((s) => s.readOnly);
  const tools = readOnly ? TOOLS.slice(0, 2) : TOOLS;
  const [templates, setTemplates] = useState(false);

  return (
    <>
      <div className="toolbar panel" role="toolbar">
        {tools.map((tl) => (
          <button
            key={tl}
            className={'tool' + (tool === tl ? ' active' : '')}
            title={t(tl as TKey)}
            aria-label={t(tl as TKey)}
            onClick={() => setTool(tl)}
          >
            <Icon name={tl} />
          </button>
        ))}
        {!readOnly && (
          <>
            <button className="tool" title={t('image')} aria-label={t('image')} onClick={pickImages}>
              <Icon name="image" />
            </button>
            <button className="tool" title={t('templates')} aria-label={t('templates')} onClick={() => setTemplates(true)}>
              <Icon name="template" />
            </button>
          </>
        )}
      </div>
      {templates && <TemplatesDialog mode="insert" onClose={() => setTemplates(false)} />}

      {/* quick options for the active drawing tool */}
      {(tool === 'sticky' || tool === 'pen') && (
        <div className="tool-options panel">
          {tool === 'sticky' &&
            STICKY_COLORS.map((c) => (
              <button
                key={c}
                className={'swatch' + (defaults.stickyColor === c ? ' active' : '')}
                style={{ background: c }}
                onClick={() => setDefaults({ stickyColor: c })}
                aria-label={c}
              />
            ))}
          {tool === 'pen' && (
            <>
              {COLORS.slice(0, 9).map((c) => (
                <button
                  key={c}
                  className={'swatch' + (defaults.penColor === c ? ' active' : '')}
                  style={{ background: c }}
                  onClick={() => setDefaults({ penColor: c })}
                  aria-label={c}
                />
              ))}
              <span className="sep" />
              {[2, 4, 8].map((w) => (
                <button
                  key={w}
                  className={'tool small' + (defaults.penWidth === w ? ' active' : '')}
                  onClick={() => setDefaults({ penWidth: w })}
                  title={`${t('thickness')} ${w}`}
                >
                  <span className="dot" style={{ width: w + 2, height: w + 2 }} />
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
