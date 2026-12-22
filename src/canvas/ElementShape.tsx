import { memo, useEffect, useState } from 'react';
import { Arrow, Ellipse, Group, Image as KImage, Line, Rect, Text } from 'react-konva';
import type Konva from 'konva';
import type { El } from '../types';
import { isRTL } from '../i18n';
import { connectorPoints } from './geom';

export const FONT = "'Segoe UI', Tahoma, 'Noto Sans Arabic', 'Geeza Pro', system-ui, sans-serif";
export const TEXT_PAD = 14;

const imageCache = new Map<string, HTMLImageElement>();

function useImage(src?: string) {
  const [img, setImg] = useState<HTMLImageElement | undefined>(() => (src ? imageCache.get(src) : undefined));
  useEffect(() => {
    if (!src) return;
    const cached = imageCache.get(src);
    if (cached?.complete) return setImg(cached);
    const el = cached ?? new window.Image();
    el.onload = () => setImg(el);
    if (!cached) {
      el.src = src;
      imageCache.set(src, el);
    }
  }, [src]);
  return img;
}

interface Props {
  el: El;
  getEl: (id: string) => El | undefined;
  draggable: boolean;
  editing: boolean;
  onDragStart: (e: Konva.KonvaEventObject<DragEvent>, el: El) => void;
  onDragMove: (e: Konva.KonvaEventObject<DragEvent>, el: El) => void;
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>, el: El) => void;
}

function ShapeText({ el, hidden }: { el: El; hidden: boolean }) {
  if (!el.text || hidden) return null;
  const rtl = isRTL(el.text);
  const pad = el.type === 'text' ? 2 : el.type === 'diamond' ? el.w * 0.18 : TEXT_PAD;
  return (
    <Text
      x={pad}
      y={el.type === 'text' ? 0 : pad}
      width={Math.max(1, el.w - pad * 2)}
      height={el.type === 'text' ? undefined : Math.max(1, el.h - pad * 2)}
      text={el.text}
      fontFamily={FONT}
      fontSize={el.fontSize ?? 20}
      lineHeight={1.25}
      fill={el.textColor ?? '#1e293b'}
      align={el.align ?? (el.type === 'text' ? (rtl ? 'right' : 'left') : 'center')}
      verticalAlign={el.type === 'text' ? 'top' : 'middle'}
      direction={rtl ? 'rtl' : 'ltr'}
      wrap="word"
      listening={false}
    />
  );
}

function ElementShapeImpl({ el, getEl, draggable, editing, onDragStart, onDragMove, onDragEnd }: Props) {
  const img = useImage(el.type === 'image' ? el.src : undefined);
  const common = {
    id: el.id,
    name: 'element',
    draggable,
    onDragStart: (e: Konva.KonvaEventObject<DragEvent>) => onDragStart(e, el),
    onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => onDragMove(e, el),
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => onDragEnd(e, el),
  };

  if (el.type === 'arrow' || el.type === 'line') {
    // group sits at the start point so dragging writes x/y like any other element
    const abs = connectorPoints(el, getEl);
    const props = {
      points: [abs[0] - el.x, abs[1] - el.y, abs[2] - el.x, abs[3] - el.y],
      stroke: el.stroke ?? '#1e293b',
      strokeWidth: el.strokeWidth ?? 2,
      hitStrokeWidth: 16,
      lineCap: 'round' as const,
      lineJoin: 'round' as const,
    };
    return (
      <Group {...common} x={el.x} y={el.y}>
        {el.type === 'arrow' ? (
          <Arrow
            {...props}
            fill={el.stroke ?? '#1e293b'}
            pointerLength={12}
            pointerWidth={12}
            pointerAtBeginning={!!el.arrowStart}
            pointerAtEnding={el.arrowEnd !== false}
          />
        ) : (
          <Line {...props} />
        )}
      </Group>
    );
  }

  if (el.type === 'pen') {
    return (
      <Group {...common} x={el.x} y={el.y} rotation={el.rotation}>
        <Line
          points={el.points ?? []}
          stroke={el.stroke ?? '#1e293b'}
          strokeWidth={el.strokeWidth ?? 3}
          hitStrokeWidth={Math.max(14, (el.strokeWidth ?? 3) + 8)}
          tension={0.4}
          lineCap="round"
          lineJoin="round"
        />
      </Group>
    );
  }

  const groupProps = { ...common, x: el.x, y: el.y, rotation: el.rotation };

  switch (el.type) {
    case 'sticky':
      return (
        <Group {...groupProps}>
          <Rect
            width={el.w}
            height={el.h}
            fill={el.fill ?? '#fef08a'}
            cornerRadius={3}
            shadowColor="#000"
            shadowOpacity={0.18}
            shadowBlur={10}
            shadowOffsetY={4}
          />
          <ShapeText el={el} hidden={editing} />
        </Group>
      );
    case 'rect':
      return (
        <Group {...groupProps}>
          <Rect
            width={el.w}
            height={el.h}
            fill={el.fill}
            stroke={el.stroke}
            strokeWidth={el.strokeWidth ?? 2}
            cornerRadius={8}
          />
          <ShapeText el={el} hidden={editing} />
        </Group>
      );
    case 'ellipse':
      return (
        <Group {...groupProps}>
          <Ellipse
            x={el.w / 2}
            y={el.h / 2}
            radiusX={el.w / 2}
            radiusY={el.h / 2}
            fill={el.fill}
            stroke={el.stroke}
            strokeWidth={el.strokeWidth ?? 2}
          />
          <ShapeText el={el} hidden={editing} />
        </Group>
      );
    case 'diamond':
      return (
        <Group {...groupProps}>
          <Line
            points={[el.w / 2, 0, el.w, el.h / 2, el.w / 2, el.h, 0, el.h / 2]}
            closed
            fill={el.fill}
            stroke={el.stroke}
            strokeWidth={el.strokeWidth ?? 2}
            lineJoin="round"
          />
          <ShapeText el={el} hidden={editing} />
        </Group>
      );
    case 'text':
      return (
        <Group {...groupProps}>
          <Rect width={el.w} height={el.h} fill="transparent" />
          <ShapeText el={el} hidden={editing} />
        </Group>
      );
    case 'image':
      return (
        <Group {...groupProps}>
          {img ? (
            <KImage image={img} width={el.w} height={el.h} />
          ) : (
            <Rect width={el.w} height={el.h} fill="#e2e8f0" />
          )}
        </Group>
      );
    case 'frame':
      return (
        <Group {...groupProps}>
          {/* only the title grabs the frame, so clicks inside it reach the canvas */}
          <Text
            name="frame-title"
            y={-24}
            text={el.name || 'Frame'}
            fontFamily={FONT}
            fontSize={15}
            fill="#64748b"
            padding={2}
          />
          <Rect
            width={el.w}
            height={el.h}
            fill={el.fill ?? '#ffffff'}
            stroke="#cbd5e1"
            strokeWidth={1}
            cornerRadius={4}
            listening={false}
          />
        </Group>
      );
    default:
      return null;
  }
}

export const ElementShape = memo(ElementShapeImpl);
