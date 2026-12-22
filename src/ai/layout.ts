import { nanoid } from 'nanoid';
import type { El } from '../types';

/*
 * The AI describes *what* to draw (nodes, edges, groups); this file decides *where*.
 * Keeping layout here makes results tidy and consistent whatever model produced them.
 */

export type Shape = 'sticky' | 'rect' | 'ellipse' | 'diamond' | 'text';
export type Color = 'yellow' | 'orange' | 'pink' | 'purple' | 'blue' | 'green' | 'gray' | 'white';
export type Layout = 'mindmap' | 'flowchart' | 'grid' | 'columns';

export interface DiagramNode {
  id: string;
  text: string;
  shape: Shape;
  color: Color;
  group: string;
}
export interface Diagram {
  title: string;
  layout: Layout;
  nodes: DiagramNode[];
  edges: { from: string; to: string }[];
  groups: { id: string; title: string }[];
}

export const COLOR_HEX: Record<Color, string> = {
  yellow: '#fef08a',
  orange: '#fdba74',
  pink: '#f9a8d4',
  purple: '#c4b5fd',
  blue: '#93c5fd',
  green: '#86efac',
  gray: '#e2e8f0',
  white: '#ffffff',
};

type NewEl = Omit<El, 'z'>;

const size = (n: DiagramNode, root = false) => {
  if (n.shape === 'sticky') return { w: 180, h: 180 };
  if (n.shape === 'diamond') return { w: 180, h: 130 };
  if (n.shape === 'text') return { w: 260, h: 40 };
  return root ? { w: 240, h: 120 } : { w: 200, h: 96 };
};

function nodeEl(n: DiagramNode, x: number, y: number, root = false): NewEl {
  const { w, h } = size(n, root);
  const fill = COLOR_HEX[n.color] ?? COLOR_HEX.yellow;
  const base = { id: nanoid(10), x: x - w / 2, y: y - h / 2, w, h, rotation: 0, text: n.text };
  if (n.shape === 'sticky') return { ...base, type: 'sticky', fill, fontSize: n.text.length > 60 ? 16 : 20 };
  if (n.shape === 'text') return { ...base, type: 'text', fontSize: 24 };
  return {
    ...base,
    type: n.shape,
    fill,
    stroke: '#1e293b',
    strokeWidth: 2,
    fontSize: root ? 22 : n.text.length > 50 ? 15 : 18,
  };
}

function arrow(a: NewEl, b: NewEl): NewEl {
  return {
    id: nanoid(10),
    type: 'arrow',
    x: a.x + a.w / 2,
    y: a.y + a.h / 2,
    w: 0,
    h: 0,
    rotation: 0,
    points: [0, 0, b.x + b.w / 2 - (a.x + a.w / 2), b.y + b.h / 2 - (a.y + a.h / 2)],
    startId: a.id,
    endId: b.id,
    stroke: '#64748b',
    strokeWidth: 2,
    arrowEnd: true,
  };
}

/** Lays out a diagram with its centre at (cx, cy). Returns new elements, ready for board.add. */
export function layoutDiagram(d: Diagram, cx: number, cy: number): NewEl[] {
  const nodes = dedupe(d.nodes).slice(0, 150);
  if (!nodes.length) return [];
  const ids = new Set(nodes.map((n) => n.id));
  const edges = d.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
  let placed: Map<string, NewEl>;
  let extra: NewEl[] = [];
  switch (d.layout) {
    case 'mindmap':
      placed = mindmap(nodes, edges);
      break;
    case 'flowchart':
      placed = flowchart(nodes, edges);
      break;
    case 'columns': {
      const r = columns(nodes, d.groups);
      placed = r.placed;
      extra = r.frames;
      break;
    }
    default:
      placed = grid(nodes);
  }
  const els = [...extra, ...placed.values()];
  const arrows = edges.filter((e) => placed.has(e.from) && placed.has(e.to)).map((e) => arrow(placed.get(e.from)!, placed.get(e.to)!));
  return recentre([...els, ...arrows], cx, cy);
}

function dedupe(nodes: DiagramNode[]) {
  const seen = new Set<string>();
  return nodes.filter((n) => n.id && n.text?.trim() && !seen.has(n.id) && seen.add(n.id));
}

function recentre(els: NewEl[], cx: number, cy: number): NewEl[] {
  const boxes = els.filter((e) => e.type !== 'arrow');
  const minX = Math.min(...boxes.map((e) => e.x));
  const minY = Math.min(...boxes.map((e) => e.y));
  const maxX = Math.max(...boxes.map((e) => e.x + e.w));
  const maxY = Math.max(...boxes.map((e) => e.y + e.h));
  const dx = cx - (minX + maxX) / 2;
  const dy = cy - (minY + maxY) / 2;
  return els.map((e) => ({ ...e, x: e.x + dx, y: e.y + dy }));
}

// ---------- mind map: root in the middle, branches split left and right ----------

function mindmap(nodes: DiagramNode[], edges: { from: string; to: string }[]) {
  const children = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const e of edges) {
    if (hasParent.has(e.to)) continue; // keep it a tree
    hasParent.add(e.to);
    children.set(e.from, [...(children.get(e.from) ?? []), e.to]);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const root = nodes.find((n) => !hasParent.has(n.id) && children.has(n.id)) ?? nodes[0];
  // orphans hang off the root
  for (const n of nodes) if (n !== root && !hasParent.has(n.id)) children.set(root.id, [...(children.get(root.id) ?? []), n.id]);

  const visited = new Set<string>([root.id]);
  const kids = (id: string) => (children.get(id) ?? []).filter((c) => !visited.has(c) && visited.add(c));
  const tree = new Map<string, string[]>();
  const build = (id: string) => {
    const k = kids(id);
    tree.set(id, k);
    k.forEach(build);
  };
  build(root.id);

  const leaves = (id: string): number => {
    const k = tree.get(id) ?? [];
    return k.length ? k.reduce((s, c) => s + leaves(c), 0) : 1;
  };
  // spacing from the biggest node, so tall stickies never collide
  const maxW = Math.max(...nodes.map((n) => size(n).w));
  const maxH = Math.max(...nodes.map((n) => size(n).h));
  const GAP_X = Math.max(maxW, size(root, true).w) + 90;
  const GAP_Y = maxH + 30;
  const placed = new Map<string, NewEl>();
  placed.set(root.id, nodeEl(root, 0, 0, true));

  const top = tree.get(root.id) ?? [];
  const right: string[] = [];
  const left: string[] = [];
  let rl = 0;
  let ll = 0;
  for (const c of top) {
    // balance the two sides by number of leaves
    if (rl <= ll) {
      right.push(c);
      rl += leaves(c);
    } else {
      left.push(c);
      ll += leaves(c);
    }
  }
  const place = (id: string, depth: number, yStart: number, dir: 1 | -1) => {
    const n = leaves(id);
    const y = yStart + (n * GAP_Y) / 2;
    placed.set(id, nodeEl(byId.get(id)!, dir * depth * GAP_X, y));
    let cur = yStart;
    for (const c of tree.get(id) ?? []) {
      place(c, depth + 1, cur, dir);
      cur += leaves(c) * GAP_Y;
    }
  };
  const side = (list: string[], total: number, dir: 1 | -1) => {
    let cur = (-total * GAP_Y) / 2;
    for (const c of list) {
      place(c, 1, cur, dir);
      cur += leaves(c) * GAP_Y;
    }
  };
  side(right, rl, 1);
  side(left, ll, -1);
  return placed;
}

// ---------- flowchart: layers top to bottom ----------

function flowchart(nodes: DiagramNode[], edges: { from: string; to: string }[]) {
  // drop edges that loop back (found by depth-first search), then rank by longest path
  const out = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  const indeg = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  for (const e of edges) {
    out.get(e.from)!.push(e.to);
    indeg.set(e.to, indeg.get(e.to)! + 1);
  }
  const state = new Map<string, 1 | 2>(); // 1 = on the stack, 2 = done
  const forward: { from: string; to: string }[] = [];
  const visit = (id: string) => {
    state.set(id, 1);
    for (const to of out.get(id)!) {
      if (state.get(to) === 1) continue; // back edge
      forward.push({ from: id, to });
      if (!state.has(to)) visit(to);
    }
    state.set(id, 2);
  };
  for (const n of nodes) if (indeg.get(n.id) === 0 && !state.has(n.id)) visit(n.id);
  for (const n of nodes) if (!state.has(n.id)) visit(n.id);

  const rank = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  for (let i = 0; i < nodes.length; i++) {
    let changed = false;
    for (const e of forward) {
      const r = rank.get(e.from)! + 1;
      if (r > rank.get(e.to)!) {
        rank.set(e.to, r);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const layers = new Map<number, DiagramNode[]>();
  for (const n of nodes) layers.set(rank.get(n.id)!, [...(layers.get(rank.get(n.id)!) ?? []), n]);
  const maxW = Math.max(...nodes.map((n) => size(n).w));
  const maxH = Math.max(...nodes.map((n) => size(n).h));
  const placed = new Map<string, NewEl>();
  for (const [r, list] of layers) {
    list.forEach((n, i) => placed.set(n.id, nodeEl(n, (i - (list.length - 1) / 2) * (maxW + 60), r * (maxH + 70))));
  }
  return placed;
}

// ---------- grid ----------

function grid(nodes: DiagramNode[]) {
  const cols = Math.ceil(Math.sqrt(nodes.length * 1.5));
  const placed = new Map<string, NewEl>();
  nodes.forEach((n, i) => placed.set(n.id, nodeEl(n, (i % cols) * 220, Math.floor(i / cols) * 220)));
  return placed;
}

// ---------- columns: one frame per group (kanban, themes, pros/cons…) ----------

function columns(nodes: DiagramNode[], groups: { id: string; title: string }[]) {
  const order = groups.length ? groups : [{ id: '', title: '' }];
  const byGroup = new Map<string, DiagramNode[]>(order.map((g) => [g.id, []]));
  for (const n of nodes) {
    const g = byGroup.has(n.group) ? n.group : order[0].id;
    byGroup.get(g)!.push(n);
  }
  const placed = new Map<string, NewEl>();
  const frames: NewEl[] = [];
  const COL_W = 440;
  const PAD = 30;
  order.forEach((g, gi) => {
    const list = byGroup.get(g.id)!;
    const x0 = gi * (COL_W + 60);
    const rows = Math.max(1, Math.ceil(list.length / 2));
    frames.push({
      id: nanoid(10),
      type: 'frame',
      x: x0,
      y: 0,
      w: COL_W,
      h: rows * 200 + PAD * 2 - 20,
      rotation: 0,
      fill: '#ffffff',
      name: g.title || 'Ideas',
    });
    list.forEach((n, i) => {
      const el = nodeEl({ ...n, shape: n.shape === 'text' ? 'sticky' : n.shape }, 0, 0);
      el.w = 180;
      el.h = 180;
      el.x = x0 + PAD + (i % 2) * 200;
      el.y = PAD + Math.floor(i / 2) * 200;
      placed.set(n.id, el);
    });
  });
  return { placed, frames };
}

// ---------- JSON schema the model must follow ----------

export const DIAGRAM_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short title for what was drawn' },
    layout: { type: 'string', enum: ['mindmap', 'flowchart', 'grid', 'columns'] },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Unique short id, e.g. n1' },
          text: { type: 'string', description: 'The words on the note or shape; keep it short' },
          shape: { type: 'string', enum: ['sticky', 'rect', 'ellipse', 'diamond', 'text'] },
          color: { type: 'string', enum: ['yellow', 'orange', 'pink', 'purple', 'blue', 'green', 'gray', 'white'] },
          group: { type: 'string', description: 'Id of the group (column) this node belongs to, or empty' },
        },
        required: ['id', 'text', 'shape', 'color', 'group'],
        additionalProperties: false,
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        properties: { from: { type: 'string' }, to: { type: 'string' } },
        required: ['from', 'to'],
        additionalProperties: false,
      },
    },
    groups: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, title: { type: 'string' } },
        required: ['id', 'title'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'layout', 'nodes', 'edges', 'groups'],
  additionalProperties: false,
};

/** Validates a model's answer enough to lay it out safely. */
export function asDiagram(v: unknown): Diagram {
  const d = (v ?? {}) as Partial<Diagram>;
  const layouts: Layout[] = ['mindmap', 'flowchart', 'grid', 'columns'];
  const shapes: Shape[] = ['sticky', 'rect', 'ellipse', 'diamond', 'text'];
  return {
    title: String(d.title ?? ''),
    layout: layouts.includes(d.layout as Layout) ? (d.layout as Layout) : 'grid',
    nodes: (Array.isArray(d.nodes) ? d.nodes : []).map((n: any, i) => ({
      id: String(n?.id ?? `n${i}`),
      text: String(n?.text ?? '').slice(0, 500),
      shape: shapes.includes(n?.shape) ? n.shape : 'sticky',
      color: (n?.color in COLOR_HEX ? n.color : 'yellow') as Color,
      group: String(n?.group ?? ''),
    })),
    edges: (Array.isArray(d.edges) ? d.edges : []).map((e: any) => ({ from: String(e?.from ?? ''), to: String(e?.to ?? '') })),
    groups: (Array.isArray(d.groups) ? d.groups : []).map((g: any) => ({ id: String(g?.id ?? ''), title: String(g?.title ?? '') })),
  };
}
