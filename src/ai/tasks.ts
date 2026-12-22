import { nanoid } from 'nanoid';
import type { Board } from '../store/board';
import { useUI } from '../store/ui';
import type { El } from '../types';
import { useLang } from '../i18n';
import { bounds, hasText, isConnector, unionBox } from '../canvas/geom';
import { viewportCenterWorld, zoomToFit } from '../canvas/actions';
import { generateJSON, AIError, type AIRequest } from './providers';
import { DIAGRAM_SCHEMA, asDiagram, layoutDiagram, COLOR_HEX } from './layout';
import { hasOwnAI } from './settings';

/*
 * Each AI action is split in two:
 *   prepare(): builds the model request from the board (no side effects)
 *   apply():   turns the model's JSON into board changes
 * so that in a live session a guest can ask the host's browser to run prepare + the
 * model call with the host's key, and then apply the returned JSON on their own side.
 */

export type GenerateKind = 'auto' | 'mindmap' | 'flowchart' | 'brainstorm' | 'kanban';

export type TaskArgs =
  | { task: 'generate'; prompt: string; kind: GenerateKind }
  | { task: 'cluster'; ids: string[] }
  | { task: 'summarize'; ids: string[] }
  | { task: 'expand'; id: string; prompt: string }
  | { task: 'image'; id: string };

const BASE_SYSTEM = `You help people think visually on a whiteboard app.
Keep every note short: a few words, at most one short sentence.
Write all text in the same language as the user's request. If there is no request text, use the main language of the board content.`;

function langHint() {
  return useLang.getState().lang === 'ar' ? 'The app is set to Arabic.' : 'The app is set to English.';
}

/** A compact text view of board elements for the model. */
export function describe(els: El[], all: El[]): string {
  const ids = new Set(els.map((e) => e.id));
  const lines = els
    .filter((e) => !isConnector(e))
    .slice(0, 400)
    .map((e) => {
      const label = e.type === 'frame' ? e.name : e.text;
      return `- [${e.type} id=${e.id}] ${(label ?? '').replace(/\s+/g, ' ').slice(0, 300)}`;
    });
  const links = all
    .filter((e) => isConnector(e) && e.startId && e.endId && ids.has(e.startId) && ids.has(e.endId))
    .slice(0, 400)
    .map((e) => `- ${e.startId} -> ${e.endId}`);
  return `Elements:\n${lines.join('\n') || '(none)'}${links.length ? `\nConnections:\n${links.join('\n')}` : ''}`;
}

const KIND_HINT: Record<GenerateKind, string> = {
  auto: 'Choose the layout that fits best: mindmap for exploring a topic, flowchart for processes and decisions, columns for categories or kanban, grid for a loose set of ideas.',
  mindmap: 'Use layout "mindmap": one central node (ellipse), main branches as rect, details as sticky. Connect parent to child with edges. 12 to 30 nodes.',
  flowchart: 'Use layout "flowchart": rect for steps, diamond for decisions, ellipse for start and end. Edges follow the flow. 5 to 20 nodes.',
  brainstorm: 'Use layout "grid" with sticky notes only, in varied colors, no edges. Give 12 to 24 distinct, concrete ideas.',
  kanban: 'Use layout "columns" with groups as the columns (e.g. To do, Doing, Done) and sticky notes as cards in each group. No edges.',
};

export function prepare(args: TaskArgs, board: Board): AIRequest {
  const all = board.all();
  const pick = (ids: string[]) => ids.map((id) => board.get(id)).filter((e): e is El => !!e);
  switch (args.task) {
    case 'generate':
      return {
        system: `${BASE_SYSTEM}\nYou turn a request into a diagram made of nodes and edges. ${langHint()}`,
        user: `${KIND_HINT[args.kind]}\n\nRequest: ${args.prompt}`,
        schema: DIAGRAM_SCHEMA,
      };
    case 'image': {
      const el = board.get(args.id);
      const m = el?.src?.match(/^data:([^;]+);base64,(.*)$/);
      if (!m) throw new AIError('Select an image first.');
      return {
        system: `${BASE_SYSTEM}\nYou read photos and screenshots of whiteboards, sketches, notes and diagrams, and rebuild them as editable diagrams. ${langHint()}`,
        user: 'Rebuild the content of this image as a diagram. Keep the original wording. Use sticky notes for handwritten notes, rect/diamond/ellipse for drawn shapes, and edges for drawn arrows or lines. Pick the layout that matches the picture.',
        images: [{ mediaType: m[1], data: m[2] }],
        schema: DIAGRAM_SCHEMA,
      };
    }
    case 'cluster': {
      const els = pick(args.ids).filter(hasText);
      if (els.length < 2) throw new AIError('Select at least two notes to group.');
      return {
        system: `${BASE_SYSTEM}\nYou group notes into clear themes. ${langHint()}`,
        user: `Group these notes into 2 to 7 themes. Every id must appear in exactly one group. Give each theme a short title.\n\n${describe(els, all)}`,
        schema: CLUSTER_SCHEMA,
      };
    }
    case 'summarize': {
      const els = args.ids.length ? pick(args.ids) : all;
      if (!els.some((e) => e.text || e.name)) throw new AIError('There is no text to summarize yet.');
      return {
        system: `${BASE_SYSTEM}\nYou summarize whiteboards: the main points, decisions and open questions. ${langHint()}`,
        user: `Summarize ${args.ids.length ? 'the selected part of the board' : 'this board'}. Give a short title, a two or three sentence summary, and up to 7 key points.\n\n${describe(els, all)}`,
        schema: SUMMARY_SCHEMA,
      };
    }
    case 'expand': {
      const el = board.get(args.id);
      const text = el?.text || el?.name;
      if (!el || !text) throw new AIError('Select one note or shape with text to expand.');
      return {
        system: `${BASE_SYSTEM}\nYou expand an idea into related ideas. ${langHint()}`,
        user: `Give 4 to 8 ideas that build on this one: "${text}".${args.prompt ? `\nDirection from the user: ${args.prompt}` : ''}\n\nRest of the board for context:\n${describe(all.slice(0, 150), all)}`,
        schema: IDEAS_SCHEMA,
      };
    }
  }
}

export function apply(args: TaskArgs, result: unknown, board: Board): string[] {
  const getEl = (id: string) => board.get(id);
  switch (args.task) {
    case 'generate':
    case 'image': {
      const d = asDiagram(result);
      let center = viewportCenterWorld();
      if (args.task === 'image') {
        const img = board.get(args.id);
        if (img) center = { x: img.x + img.w + 120 + 400, y: img.y + img.h / 2 };
      }
      const els = layoutDiagram(d, center.x, center.y);
      if (!els.length) throw new AIError('The model returned an empty diagram.');
      if (args.task === 'image' && els.length) {
        // keep the result fully to the right of the picture
        const img = board.get(args.id)!;
        const minX = Math.min(...els.filter((e) => e.type !== 'arrow').map((e) => e.x));
        const shift = img.x + img.w + 120 - minX;
        els.forEach((e) => (e.x += shift));
      }
      return board.add(els).map((e) => e.id);
    }
    case 'cluster': {
      const r = result as { groups?: { title?: string; ids?: string[] }[] };
      const els = args.ids.map(getEl).filter((e): e is El => !!e && hasText(e));
      const known = new Set(els.map((e) => e.id));
      const used = new Set<string>();
      const groups = (r.groups ?? [])
        .map((g) => ({ title: String(g.title ?? ''), ids: (g.ids ?? []).filter((id) => known.has(id) && !used.has(id) && used.add(id)) }))
        .filter((g) => g.ids.length);
      const rest = els.filter((e) => !used.has(e.id)).map((e) => e.id);
      if (rest.length) groups.push({ title: useLang.getState().lang === 'ar' ? 'أخرى' : 'Other', ids: rest });
      if (!groups.length) throw new AIError('The model returned no groups.');

      const box = unionBox(els.map((e) => bounds(e, getEl)))!;
      const cell = Math.max(...els.map((e) => Math.max(e.w, e.h))) + 20;
      const PAD = 30;
      const frames: Omit<El, 'z' | 'id'>[] = [];
      const moves: [string, Partial<El>][] = [];
      let x = box.x;
      for (const g of groups) {
        const cols = g.ids.length > 6 ? 3 : g.ids.length > 1 ? 2 : 1;
        const rows = Math.ceil(g.ids.length / cols);
        const w = cols * cell + PAD * 2 - 20;
        frames.push({ type: 'frame', x, y: box.y, w, h: rows * cell + PAD * 2 - 20, rotation: 0, fill: '#ffffff', name: g.title });
        g.ids.forEach((id, i) => moves.push([id, { x: x + PAD + (i % cols) * cell, y: box.y + PAD + Math.floor(i / cols) * cell, rotation: 0 }]));
        x += w + 60;
      }
      board.updateMany(moves);
      const created = board.add(frames.map((f) => ({ ...f, z: board.minZ() - 1 })));
      return [...created.map((f) => f.id), ...moves.map(([id]) => id)];
    }
    case 'summarize': {
      const r = result as { title?: string; summary?: string; points?: string[] };
      const lines = [r.title ?? '', '', r.summary ?? '', '', ...(r.points ?? []).map((p) => `• ${p}`)].join('\n').trim();
      const els = args.ids.length ? args.ids.map(getEl).filter((e): e is El => !!e) : board.all();
      const box = unionBox(els.map((e) => bounds(e, getEl)));
      const x = box ? box.x + box.w + 80 : viewportCenterWorld().x - 220;
      const y = box ? box.y : viewportCenterWorld().y - 150;
      const lineCount = lines.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 40)), 0);
      const el = board.add({
        type: 'rect',
        x,
        y,
        w: 440,
        h: Math.max(160, lineCount * 23 + 40),
        rotation: 0,
        text: lines,
        fill: '#f8fafc',
        stroke: '#94a3b8',
        strokeWidth: 1,
        fontSize: 16,
        align: useLang.getState().lang === 'ar' ? 'right' : 'left',
      });
      return [el.id];
    }
    case 'expand': {
      const r = result as { ideas?: string[] };
      const src = board.get(args.id);
      const ideas = (r.ideas ?? []).map(String).filter((s) => s.trim()).slice(0, 10);
      if (!src || !ideas.length) throw new AIError('The model returned no ideas.');
      const cx = src.x + src.w / 2;
      const cy = src.y + src.h / 2;
      const radius = Math.max(src.w, src.h) / 2 + 260;
      const fill = src.type === 'sticky' ? src.fill : COLOR_HEX.yellow;
      const notes: Omit<El, 'z'>[] = [];
      const arrows: Omit<El, 'z'>[] = [];
      ideas.forEach((text, i) => {
        // fan out to the right of the source, from -60° to +60°
        const a = ideas.length === 1 ? 0 : (-Math.PI / 3) + (i * (2 * Math.PI / 3)) / (ideas.length - 1);
        const id = nanoid(10);
        const nx = cx + Math.cos(a) * radius;
        const ny = cy + Math.sin(a) * radius * 1.3;
        notes.push({ id, type: 'sticky', x: nx - 80, y: ny - 80, w: 160, h: 160, rotation: 0, text, fill, fontSize: text.length > 50 ? 15 : 18 });
        arrows.push({
          id: nanoid(10),
          type: 'arrow',
          x: cx,
          y: cy,
          w: 0,
          h: 0,
          rotation: 0,
          points: [0, 0, nx - cx, ny - cy],
          startId: src.id,
          endId: id,
          stroke: '#64748b',
          strokeWidth: 2,
          arrowEnd: true,
        });
      });
      return board.add([...notes, ...arrows]).map((e) => e.id);
    }
  }
}

const CLUSTER_SCHEMA = {
  type: 'object',
  properties: {
    groups: {
      type: 'array',
      items: {
        type: 'object',
        properties: { title: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } },
        required: ['title', 'ids'],
        additionalProperties: false,
      },
    },
  },
  required: ['groups'],
  additionalProperties: false,
};

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, summary: { type: 'string' }, points: { type: 'array', items: { type: 'string' } } },
  required: ['title', 'summary', 'points'],
  additionalProperties: false,
};

const IDEAS_SCHEMA = {
  type: 'object',
  properties: { ideas: { type: 'array', items: { type: 'string' } } },
  required: ['ideas'],
  additionalProperties: false,
};

// ---------- running ----------

/** Asks the host's browser to run a task (set by the session module). */
let remoteRunner: ((args: TaskArgs) => Promise<unknown>) | null = null;
export function setRemoteRunner(fn: typeof remoteRunner) {
  remoteRunner = fn;
}
export function canUseHostAI() {
  return !!remoteRunner;
}

/** Runs an AI action end to end and selects what it made. */
export async function runTask(args: TaskArgs): Promise<void> {
  const { board, readOnly, select } = useUI.getState();
  if (!board) return;
  if (readOnly) throw new AIError('You are view-only in this session.');
  let result: unknown;
  if (hasOwnAI()) {
    result = await generateJSON(prepare(args, board));
  } else if (remoteRunner) {
    prepare(args, board); // validate the selection locally first
    result = await remoteRunner(args);
  } else {
    throw new AIError('Set up AI first.');
  }
  const ids = apply(args, result, board);
  if (ids.length) {
    select(ids);
    zoomToFit(true);
  }
}
