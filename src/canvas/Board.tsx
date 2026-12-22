import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Arrow, Circle, Group, Layer, Line, Rect, Stage, Transformer } from 'react-konva';
import type Konva from 'konva';
import { useElements, useUI } from '../store/ui';
import type { El } from '../types';
import { ElementShape } from './ElementShape';
import { TextEditor } from './TextEditor';
import {
  bounds,
  clampScale,
  connectorPoints,
  contains,
  hasText,
  intersects,
  isConnector,
  normBox,
  screenToWorld,
} from './geom';
import { bindTargetAt, insertImages, screen } from './actions';
import { getSession, useSession } from '../session/session';
import { RemoteCursors } from '../session/RemoteCursors';

type Mode =
  | { kind: 'pan'; startScreen: { x: number; y: number }; startVp: { x: number; y: number } }
  | { kind: 'marquee'; start: { x: number; y: number }; additive: boolean }
  | { kind: 'create'; start: { x: number; y: number } }
  | { kind: 'pen' }
  | { kind: 'erase' }
  | { kind: 'pinch'; dist: number; mid: { x: number; y: number } };

const SELECT_COLOR = '#4f46e5';

export function Board() {
  const els = useElements();
  const board = useUI((s) => s.board)!;
  const tool = useUI((s) => s.tool);
  const selection = useUI((s) => s.selection);
  const editingId = useUI((s) => s.editingId);
  const viewport = useUI((s) => s.viewport);
  const readOnly = useUI((s) => s.readOnly);
  const peers = useSession((s) => s.peers);
  const { select, setViewport, setTool, setEditing } = useUI.getState();

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const [size, setSize] = useState({ w: screen.w, h: screen.h });
  const [draft, setDraft] = useState<El | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const mode = useRef<Mode | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const spaceDown = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);

  const byId = useMemo(() => new Map(els.map((e) => [e.id, e])), [els]);
  const getEl = useCallback((id: string) => byId.get(id), [byId]);

  // frames always sit underneath everything else
  const ordered = useMemo(
    () => [...els].sort((a, b) => (a.type === 'frame' ? 0 : 1) - (b.type === 'frame' ? 0 : 1) || a.z - b.z),
    [els],
  );

  // ---------- resize ----------
  useEffect(() => {
    const el = containerRef.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      screen.w = r.width;
      screen.h = r.height;
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    // stop the browser's own ctrl+wheel page zoom over the canvas
    const noZoom = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', noZoom, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', noZoom);
    };
  }, []);

  // ---------- space-to-pan ----------
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTyping(e.target)) {
        e.preventDefault();
        if (!spaceDown.current) {
          spaceDown.current = true;
          setSpaceHeld(true);
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDown.current = false;
        setSpaceHeld(false);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // ---------- transformer ----------
  const selectedEls = useMemo(() => selection.map(getEl).filter(Boolean) as El[], [selection, getEl]);
  const transformable = readOnly ? [] : selectedEls.filter((e) => !isConnector(e) && !e.locked);
  const singleConnector =
    !readOnly && selectedEls.length === 1 && isConnector(selectedEls[0]) && !selectedEls[0].locked ? selectedEls[0] : null;

  useEffect(() => {
    const tr = trRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    const nodes = transformable
      .filter((e) => e.id !== editingId)
      .map((e) => stage.findOne('#' + e.id))
      .filter(Boolean) as Konva.Node[];
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  });

  const onTransformEnd = () => {
    const tr = trRef.current;
    if (!tr) return;
    const patches: [string, Partial<El>][] = [];
    for (const node of tr.nodes()) {
      const el = getEl(node.id());
      if (!el) continue;
      const sx = node.scaleX();
      const sy = node.scaleY();
      node.scaleX(1);
      node.scaleY(1);
      if (el.type === 'pen') {
        patches.push([
          el.id,
          {
            x: node.x(),
            y: node.y(),
            rotation: node.rotation(),
            points: (el.points ?? []).map((v, i) => (i % 2 === 0 ? v * sx : v * sy)),
          },
        ]);
      } else {
        const patch: Partial<El> = {
          x: node.x(),
          y: node.y(),
          rotation: node.rotation(),
          w: Math.max(10, el.w * sx),
          h: Math.max(10, el.h * sy),
        };
        // corner-scaling a text box scales its font, like most whiteboards
        if (el.type === 'text' && Math.abs(sx - sy) < 0.01 && Math.abs(sx - 1) > 0.01) {
          patch.fontSize = Math.max(6, Math.round((el.fontSize ?? 20) * sy));
        }
        patches.push([el.id, patch]);
      }
    }
    board.updateMany(patches);
  };

  // ---------- element dragging (live, so peers see it move) ----------
  const drag = useRef<{ ids: string[]; start: Map<string, { x: number; y: number }>; raf: number } | null>(null);

  const onDragStart = useCallback(
    (e: Konva.KonvaEventObject<DragEvent>, el: El) => {
      if (pointers.current.size > 1) {
        e.target.stopDrag();
        return;
      }
      let sel = useUI.getState().selection;
      if (!sel.includes(el.id)) {
        sel = [el.id];
        select(sel);
      }
      const ids = new Set(sel.filter((id) => !board.get(id)?.locked));
      // moving a frame carries everything inside it
      for (const id of [...ids]) {
        const f = board.get(id);
        if (f?.type !== 'frame') continue;
        board.elements.forEach((o) => {
          if (o.id !== f.id && !o.locked && contains(f, bounds(o, (i) => board.get(i)))) ids.add(o.id);
        });
      }
      const start = new Map<string, { x: number; y: number }>();
      ids.forEach((id) => {
        const o = board.get(id);
        if (o) start.set(id, { x: o.x, y: o.y });
      });
      board.undo.stopCapturing();
      drag.current = { ids: [...ids], start, raf: 0 };
    },
    [board, select],
  );

  const writeDrag = useCallback(
    (node: Konva.Node, el: El) => {
      const d = drag.current;
      if (!d) return;
      const s = d.start.get(el.id);
      if (!s) return;
      const dx = node.x() - s.x;
      const dy = node.y() - s.y;
      board.updateMany(d.ids.map((id) => [id, { x: d.start.get(id)!.x + dx, y: d.start.get(id)!.y + dy }]));
    },
    [board],
  );

  const onDragMove = useCallback(
    (e: Konva.KonvaEventObject<DragEvent>, el: El) => {
      const d = drag.current;
      if (!d) return;
      const node = e.target;
      cancelAnimationFrame(d.raf);
      d.raf = requestAnimationFrame(() => writeDrag(node, el));
    },
    [writeDrag],
  );

  const onDragEnd = useCallback(
    (e: Konva.KonvaEventObject<DragEvent>, el: El) => {
      const d = drag.current;
      if (!d) return;
      cancelAnimationFrame(d.raf);
      writeDrag(e.target, el);
      drag.current = null;
    },
    [writeDrag],
  );

  // ---------- pointer helpers ----------
  const toWorld = (p: { x: number; y: number }) => screenToWorld(useUI.getState().viewport, p);

  const elementAt = (target: Konva.Node): El | undefined => {
    const node = target.findAncestor?.('.element', true) as Konva.Node | undefined;
    return node ? getEl(node.id()) : undefined;
  };

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    mode.current = {
      kind: 'pinch',
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
    setDraft(null);
    setMarquee(null);
    stageRef.current?.find('.element').forEach((n) => n.isDragging() && n.stopDrag());
  };

  const onPointerDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const stage = stageRef.current!;
    stage.setPointersPositions(e.evt);
    const pos = stage.getPointerPosition()!;
    pointers.current.set(e.evt.pointerId, pos);
    // keep receiving moves even if the pointer leaves the canvas mid-gesture
    try {
      stage.content.setPointerCapture(e.evt.pointerId);
    } catch {
      /* not supported */
    }
    if (pointers.current.size === 2) return startPinch();
    if (pointers.current.size > 2) return;

    const world = toWorld(pos);
    const vp = useUI.getState().viewport;
    const isTouch = e.evt.pointerType === 'touch';

    // clicks on transformer anchors or connector handles are handled by them
    if (e.target.getParent()?.className === 'Transformer' || e.target.name() === 'handle') return;

    if (e.evt.button === 1 || tool === 'hand' || spaceDown.current) {
      mode.current = { kind: 'pan', startScreen: pos, startVp: { x: vp.x, y: vp.y } };
      return;
    }

    const hit = e.target === stage ? undefined : elementAt(e.target);

    switch (tool) {
      case 'select': {
        if (hit) {
          const sel = useUI.getState().selection;
          if (e.evt.shiftKey || e.evt.ctrlKey || e.evt.metaKey) {
            select(sel.includes(hit.id) ? sel.filter((i) => i !== hit.id) : [...sel, hit.id]);
          } else if (!sel.includes(hit.id)) {
            select([hit.id]);
          }
          return;
        }
        if (isTouch) {
          select([]);
          mode.current = { kind: 'pan', startScreen: pos, startVp: { x: vp.x, y: vp.y } };
          return;
        }
        const additive = e.evt.shiftKey;
        if (!additive) select([]);
        mode.current = { kind: 'marquee', start: world, additive };
        return;
      }
      case 'eraser':
        mode.current = { kind: 'erase' };
        eraseAt(e.target);
        return;
      case 'pen': {
        const d = useUI.getState().defaults;
        mode.current = { kind: 'pen' };
        setDraft({
          id: 'draft',
          type: 'pen',
          x: world.x,
          y: world.y,
          w: 0,
          h: 0,
          rotation: 0,
          z: 0,
          points: [0, 0],
          stroke: d.penColor,
          strokeWidth: d.penWidth,
        });
        return;
      }
      case 'sticky':
      case 'text': {
        createTextual(tool, world);
        return;
      }
      case 'arrow':
      case 'line': {
        const d = useUI.getState().defaults;
        const target = bindTargetAt(world);
        mode.current = { kind: 'create', start: world };
        setDraft({
          id: 'draft',
          type: tool,
          x: world.x,
          y: world.y,
          w: 0,
          h: 0,
          rotation: 0,
          z: 0,
          points: [0, 0, 0, 0],
          stroke: d.stroke,
          strokeWidth: d.strokeWidth,
          startId: target?.id,
          arrowEnd: tool === 'arrow',
        });
        return;
      }
      default: {
        // rect, ellipse, diamond, frame: drag out a box
        const d = useUI.getState().defaults;
        mode.current = { kind: 'create', start: world };
        setDraft({
          id: 'draft',
          type: tool,
          x: world.x,
          y: world.y,
          w: 0,
          h: 0,
          rotation: 0,
          z: 0,
          fill: tool === 'frame' ? '#ffffff' : d.fill,
          stroke: d.stroke,
          strokeWidth: d.strokeWidth,
          name: tool === 'frame' ? 'Frame' : undefined,
        });
      }
    }
  };

  const createTextual = (type: 'sticky' | 'text', world: { x: number; y: number }) => {
    const d = useUI.getState().defaults;
    const el =
      type === 'sticky'
        ? board.add({
            type: 'sticky',
            x: world.x - 100,
            y: world.y - 100,
            w: 200,
            h: 200,
            rotation: 0,
            fill: d.stickyColor,
            text: '',
            fontSize: 20,
          })
        : board.add({
            type: 'text',
            x: world.x,
            y: world.y - 16,
            w: 260,
            h: 32,
            rotation: 0,
            text: '',
            fontSize: 24,
          });
    setTool('select');
    select([el.id]);
    setEditing(el.id);
  };

  const eraseAt = (target: Konva.Node) => {
    const hit = elementAt(target);
    if (hit && hit.type === 'pen' && !hit.locked) board.remove([hit.id]);
  };

  const onPointerMove = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const stage = stageRef.current!;
    stage.setPointersPositions(e.evt);
    const pos = stage.getPointerPosition();
    if (!pos) return;
    if (pointers.current.has(e.evt.pointerId)) pointers.current.set(e.evt.pointerId, pos);
    if (e.evt.pointerType !== 'touch') {
      const w = toWorld(pos);
      getSession()?.setCursor([w.x, w.y]);
    }
    const m = mode.current;
    if (!m) return;

    if (m.kind === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const vp = useUI.getState().viewport;
      const scale = clampScale(vp.scale * (dist / m.dist));
      const world = screenToWorld(vp, m.mid);
      setViewport({ scale, x: mid.x - world.x * scale, y: mid.y - world.y * scale });
      mode.current = { kind: 'pinch', dist, mid };
      return;
    }
    if (m.kind === 'pan') {
      setViewport({
        ...useUI.getState().viewport,
        x: m.startVp.x + pos.x - m.startScreen.x,
        y: m.startVp.y + pos.y - m.startScreen.y,
      });
      return;
    }
    const world = toWorld(pos);
    if (m.kind === 'marquee') {
      setMarquee(normBox(m.start.x, m.start.y, world.x, world.y));
      return;
    }
    if (m.kind === 'erase') {
      const shape = stage.getIntersection(pos);
      if (shape) eraseAt(shape);
      return;
    }
    if (m.kind === 'pen') {
      setDraft((d) => {
        if (!d?.points) return d;
        const px = world.x - d.x;
        const py = world.y - d.y;
        const n = d.points.length;
        const min = 1.5 / useUI.getState().viewport.scale;
        if (Math.abs(d.points[n - 2] - px) < min && Math.abs(d.points[n - 1] - py) < min) return d;
        return { ...d, points: [...d.points, px, py] };
      });
      return;
    }
    if (m.kind === 'create') {
      setDraft((d) => {
        if (!d) return d;
        if (isConnector(d)) {
          let end = world;
          if (e.evt.shiftKey) {
            // snap to 45°
            const ang = Math.round(Math.atan2(world.y - d.y, world.x - d.x) / (Math.PI / 4)) * (Math.PI / 4);
            const len = Math.hypot(world.x - d.x, world.y - d.y);
            end = { x: d.x + Math.cos(ang) * len, y: d.y + Math.sin(ang) * len };
          }
          const target = bindTargetAt(world, d.startId);
          return { ...d, points: [0, 0, end.x - d.x, end.y - d.y], endId: target?.id };
        }
        let { x: x2, y: y2 } = world;
        if (e.evt.shiftKey) {
          const s = Math.max(Math.abs(x2 - m.start.x), Math.abs(y2 - m.start.y));
          x2 = m.start.x + Math.sign(x2 - m.start.x || 1) * s;
          y2 = m.start.y + Math.sign(y2 - m.start.y || 1) * s;
        }
        const b = normBox(m.start.x, m.start.y, x2, y2);
        return { ...d, ...b };
      });
    }
  };

  const onPointerUp = (e: Konva.KonvaEventObject<PointerEvent>) => {
    pointers.current.delete(e.evt.pointerId);
    const m = mode.current;
    if (m?.kind === 'pinch') {
      if (pointers.current.size === 0) mode.current = null;
      return;
    }
    mode.current = null;
    if (!m) return;

    if (m.kind === 'marquee') {
      if (marquee && marquee.w + marquee.h > 2) {
        const hits = els
          .filter((el) => {
            const b = bounds(el, getEl);
            return el.type === 'frame' ? contains(marquee, b) : intersects(marquee, b);
          })
          .map((el) => el.id);
        const sel = m.additive ? [...new Set([...useUI.getState().selection, ...hits])] : hits;
        select(sel);
      }
      setMarquee(null);
      return;
    }

    if (m.kind === 'pen') {
      if (draft?.points && draft.points.length >= 4) {
        const { id: _id, z: _z, ...rest } = draft;
        board.add(rest);
      }
      setDraft(null);
      return;
    }

    if (m.kind === 'create' && draft) {
      const { id: _id, z: _z, ...rest } = draft;
      if (isConnector(draft)) {
        const p = draft.points!;
        if (Math.hypot(p[2], p[3]) > 8 || (draft.endId && draft.endId !== draft.startId)) {
          const el = board.add(rest);
          select([el.id]);
          setTool('select');
        }
      } else {
        let box = { x: draft.x, y: draft.y, w: draft.w, h: draft.h };
        if (draft.w < 8 && draft.h < 8) {
          // a click: drop a default-sized shape centred on the pointer
          const size = draft.type === 'frame' ? { w: 800, h: 600 } : { w: 160, h: 120 };
          box = { x: m.start.x - size.w / 2, y: m.start.y - size.h / 2, ...size };
        }
        const el = board.add({ ...rest, ...box });
        select([el.id]);
        setTool('select');
      }
      setDraft(null);
    }
  };

  // ---------- wheel: pan, or zoom with ctrl / pinch-trackpad / mouse wheel ----------
  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current!;
    const pos = stage.getPointerPosition() ?? { x: size.w / 2, y: size.h / 2 };
    const vp = useUI.getState().viewport;
    const ev = e.evt;
    const looksLikeMouseWheel = ev.deltaMode === 1 || (ev.deltaX === 0 && Math.abs(ev.deltaY) >= 50 && Number.isInteger(ev.deltaY));
    if (ev.ctrlKey || ev.metaKey || looksLikeMouseWheel) {
      const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
      const factor = Math.exp(-delta * (ev.ctrlKey && !looksLikeMouseWheel ? 0.01 : 0.0015));
      const scale = clampScale(vp.scale * factor);
      const world = screenToWorld(vp, pos);
      setViewport({ scale, x: pos.x - world.x * scale, y: pos.y - world.y * scale });
    } else {
      const dx = ev.shiftKey && ev.deltaX === 0 ? ev.deltaY : ev.deltaX;
      const dy = ev.shiftKey && ev.deltaX === 0 ? 0 : ev.deltaY;
      setViewport({ ...vp, x: vp.x - dx, y: vp.y - dy });
    }
  };

  // ---------- double click: edit text, or add a sticky ----------
  const onDblClick = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if (tool !== 'select' || useUI.getState().readOnly) return;
    const stage = stageRef.current!;
    const hit = e.target === stage ? undefined : elementAt(e.target);
    if (hit) {
      if (hasText(hit) && !hit.locked) {
        select([hit.id]);
        setEditing(hit.id);
      }
      return;
    }
    const pos = stage.getPointerPosition();
    if (pos) createTextual('sticky', toWorld(pos));
  };

  // ---------- drag & drop images ----------
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    const r = containerRef.current!.getBoundingClientRect();
    insertImages(files, toWorld({ x: e.clientX - r.left, y: e.clientY - r.top }));
  };

  // ---------- connector endpoint handles ----------
  const connectorHandle = (end: 'start' | 'end') => {
    if (!singleConnector) return null;
    const abs = connectorPoints(singleConnector, getEl);
    const [hx, hy] = end === 'start' ? [abs[0], abs[1]] : [abs[2], abs[3]];
    const r = 7 / viewport.scale;
    return (
      <Circle
        key={end}
        name="handle"
        x={hx}
        y={hy}
        radius={r}
        fill="#fff"
        stroke={SELECT_COLOR}
        strokeWidth={2 / viewport.scale}
        hitStrokeWidth={12 / viewport.scale}
        draggable
        onDragStart={() => board.undo.stopCapturing()}
        onDragMove={(ev) => {
          const el = board.get(singleConnector.id);
          if (!el) return;
          const p = { x: ev.target.x(), y: ev.target.y() };
          const target = bindTargetAt(p, el.id);
          const cur = connectorPoints(el, (i) => board.get(i));
          const rawEnd = { x: el.x + (el.points?.[2] ?? 0), y: el.y + (el.points?.[3] ?? 0) };
          if (end === 'start') {
            const other = el.endId ? rawEnd : { x: cur[2], y: cur[3] };
            board.update(el.id, {
              x: p.x,
              y: p.y,
              points: [0, 0, other.x - p.x, other.y - p.y],
              startId: target && target.id !== el.endId ? target.id : undefined,
            });
          } else {
            board.update(el.id, {
              points: [0, 0, p.x - el.x, p.y - el.y],
              endId: target && target.id !== el.startId ? target.id : undefined,
            });
          }
        }}
        onDragEnd={(ev) => {
          // snap the handle back onto the (possibly bound) end point
          const el = board.get(singleConnector.id);
          if (!el) return;
          const pts = connectorPoints(el, (i) => board.get(i));
          ev.target.position(end === 'start' ? { x: pts[0], y: pts[1] } : { x: pts[2], y: pts[3] });
        }}
      />
    );
  };

  // ---------- render ----------
  const grid = 24 * viewport.scale * (viewport.scale < 0.4 ? 4 : 1);
  const cursor =
    tool === 'hand' || spaceHeld ? 'grab' : tool === 'select' ? 'default' : tool === 'eraser' ? 'cell' : 'crosshair';
  const draggable = tool === 'select' && !spaceHeld && !readOnly;
  const hiddenId = editingId;

  return (
    <div
      ref={containerRef}
      className="board"
      style={{
        cursor,
        backgroundSize: `${grid}px ${grid}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      onContextMenu={(e) => e.preventDefault()}
      onPointerLeave={() => getSession()?.setCursor(null)}
    >
      <Stage
        ref={stageRef}
        width={size.w}
        height={size.h}
        x={viewport.x}
        y={viewport.y}
        scaleX={viewport.scale}
        scaleY={viewport.scale}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onDblClick={onDblClick}
        onDblTap={onDblClick}
      >
        <Layer>
          {ordered.map((el) => (
            <ElementShape
              key={el.id}
              el={el}
              getEl={getEl}
              editing={el.id === hiddenId}
              draggable={
                draggable &&
                !el.locked &&
                !(isConnector(el) && (el.startId || el.endId))
              }
              onDragStart={onDragStart}
              onDragMove={onDragMove}
              onDragEnd={onDragEnd}
            />
          ))}
        </Layer>
        <Layer>
          {draft && (
            <Group listening={false}>
              <DraftShape el={draft} getEl={getEl} />
            </Group>
          )}
          {selectedEls
            .filter((e) => isConnector(e) || e.locked)
            .map((e) => {
              const b = bounds(e, getEl);
              return (
                <Rect
                  key={'sel-' + e.id}
                  x={b.x - 4 / viewport.scale}
                  y={b.y - 4 / viewport.scale}
                  width={b.w + 8 / viewport.scale}
                  height={b.h + 8 / viewport.scale}
                  stroke={SELECT_COLOR}
                  strokeWidth={1 / viewport.scale}
                  dash={[4 / viewport.scale, 4 / viewport.scale]}
                  listening={false}
                />
              );
            })}
          {Object.values(peers).flatMap((p) =>
            p.sel.map((id) => {
              const el = getEl(id);
              if (!el) return null;
              const b = bounds(el, getEl);
              const pad = 5 / viewport.scale;
              return (
                <Rect
                  key={`peer-${p.userId}-${id}`}
                  x={b.x - pad}
                  y={b.y - pad}
                  width={b.w + pad * 2}
                  height={b.h + pad * 2}
                  rotation={0}
                  stroke={p.color}
                  strokeWidth={2 / viewport.scale}
                  cornerRadius={4 / viewport.scale}
                  listening={false}
                />
              );
            }),
          )}
          {marquee && (
            <Rect
              {...{ x: marquee.x, y: marquee.y, width: marquee.w, height: marquee.h }}
              fill="rgba(79,70,229,0.08)"
              stroke={SELECT_COLOR}
              strokeWidth={1 / viewport.scale}
              listening={false}
            />
          )}
          <Transformer
            ref={trRef}
            rotateEnabled
            flipEnabled={false}
            ignoreStroke
            anchorSize={10}
            anchorCornerRadius={5}
            borderStroke={SELECT_COLOR}
            anchorStroke={SELECT_COLOR}
            rotateAnchorOffset={28}
            keepRatio={transformable.length === 1 && transformable[0].type === 'image'}
            enabledAnchors={
              transformable.length === 1 && transformable[0].type === 'text'
                ? ['middle-left', 'middle-right', 'top-left', 'top-right', 'bottom-left', 'bottom-right']
                : undefined
            }
            boundBoxFunc={(oldBox, newBox) => (newBox.width < 10 || newBox.height < 10 ? oldBox : newBox)}
            onTransformEnd={onTransformEnd}
          />
          {connectorHandle('start')}
          {connectorHandle('end')}
        </Layer>
      </Stage>
      {editingId && <TextEditor id={editingId} />}
      <RemoteCursors />
    </div>
  );
}

function DraftShape({ el, getEl }: { el: El; getEl: (id: string) => El | undefined }) {
  if (el.type === 'pen') {
    return (
      <Line
        x={el.x}
        y={el.y}
        points={el.points}
        stroke={el.stroke}
        strokeWidth={el.strokeWidth}
        tension={0.4}
        lineCap="round"
        lineJoin="round"
      />
    );
  }
  if (isConnector(el)) {
    const pts = connectorPoints(el, getEl);
    return el.type === 'arrow' ? (
      <Arrow points={pts} stroke={el.stroke} fill={el.stroke} strokeWidth={el.strokeWidth} pointerLength={12} pointerWidth={12} />
    ) : (
      <Line points={pts} stroke={el.stroke} strokeWidth={el.strokeWidth} lineCap="round" />
    );
  }
  return (
    <ElementShape
      el={el}
      getEl={getEl}
      editing={false}
      draggable={false}
      onDragStart={() => {}}
      onDragMove={() => {}}
      onDragEnd={() => {}}
    />
  );
}
