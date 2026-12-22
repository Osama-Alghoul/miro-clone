import { useT } from '../i18n';
import { useUI } from '../store/ui';
import { zoomBy, zoomTo, zoomToFit } from '../canvas/actions';
import { Icon } from './icons';

export function ZoomControls() {
  const t = useT();
  const scale = useUI((s) => s.viewport.scale);
  return (
    <div className="zoom panel row" dir="ltr">
      <button className="tool" title={t('zoomOut')} aria-label={t('zoomOut')} onClick={() => zoomBy(1 / 1.2)}>
        <Icon name="minus" />
      </button>
      <button className="zoom-value" onClick={() => zoomTo(1)} title="100%">
        {Math.round(scale * 100)}%
      </button>
      <button className="tool" title={t('zoomIn')} aria-label={t('zoomIn')} onClick={() => zoomBy(1.2)}>
        <Icon name="plus" />
      </button>
      <button className="tool" title={t('zoomFit')} aria-label={t('zoomFit')} onClick={() => zoomToFit()}>
        <Icon name="fit" />
      </button>
    </div>
  );
}
