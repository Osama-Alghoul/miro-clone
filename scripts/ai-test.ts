// Tests the AI layer with no network: diagram layout, the request each provider receives
// (against a fake fetch), and how model answers become board changes.
// Run: npm run test:ai
import './ai-globals';
import { Board } from '../src/store/board';
import { useUI } from '../src/store/ui';
import type { El } from '../src/types';
import { asDiagram, layoutDiagram, type Diagram } from '../src/ai/layout';
import { AIError, generateJSON, parseJSON, type AIRequest } from '../src/ai/providers';
import { updateAISettings, useAISettings } from '../src/ai/settings';
import { apply, prepare, runTask, setRemoteRunner } from '../src/ai/tasks';

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? `\n      ${JSON.stringify(detail)}` : ''}`);
}
async function rejects(fn: () => Promise<unknown>, match: RegExp) {
  try {
    await fn();
    return false;
  } catch (e) {
    return e instanceof Error && match.test(e.message);
  }
}

type Box = { x: number; y: number; w: number; h: number };
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (o: Box, i: Box) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
const anyOverlap = (els: Box[]) => els.some((a, i) => els.some((b, j) => j > i && overlap(a, b)));

// ---------- layout ----------

const node = (id: string, text = id, shape = 'sticky', group = '') => ({ id, text, shape, color: 'yellow', group }) as Diagram['nodes'][0];

{
  const d: Diagram = {
    title: 'm',
    layout: 'mindmap',
    nodes: ['root', 'a', 'b', 'c', 'a1', 'a2', 'b1', 'c1', 'c2', 'c3'].map((id) => node(id)),
    edges: [
      ['root', 'a'], ['root', 'b'], ['root', 'c'], ['a', 'a1'], ['a', 'a2'], ['b', 'b1'], ['c', 'c1'], ['c', 'c2'], ['c', 'c3'],
    ].map(([from, to]) => ({ from, to })),
    groups: [],
  };
  const els = layoutDiagram(d, 500, 300);
  const boxes = els.filter((e) => e.type !== 'arrow');
  const arrows = els.filter((e) => e.type === 'arrow');
  const ids = new Set(boxes.map((e) => e.id));
  check('mindmap: one element per node and per edge', boxes.length === 10 && arrows.length === 9);
  check('mindmap: arrows are bound to the drawn nodes', arrows.every((a) => ids.has(a.startId!) && ids.has(a.endId!)));
  check('mindmap: no nodes overlap', !anyOverlap(boxes));
  const minX = Math.min(...boxes.map((e) => e.x));
  const maxX = Math.max(...boxes.map((e) => e.x + e.w));
  check('mindmap: centred on the requested point', Math.abs((minX + maxX) / 2 - 500) < 1);
  const rootEl = boxes.find((e) => e.text === 'root')!;
  const sides = boxes.filter((e) => e !== rootEl).map((e) => Math.sign(e.x - rootEl.x));
  check('mindmap: branches on both sides of the root', sides.includes(1) && sides.includes(-1));
}

{
  const d: Diagram = {
    title: 'f',
    layout: 'flowchart',
    nodes: [node('s', 'Start', 'ellipse'), node('q', 'OK?', 'diamond'), node('y', 'Ship', 'rect'), node('n', 'Fix', 'rect')],
    edges: [
      { from: 's', to: 'q' },
      { from: 'q', to: 'y' },
      { from: 'q', to: 'n' },
      { from: 'n', to: 'q' }, // a loop back must not hang the layout
    ],
    groups: [],
  };
  const els = layoutDiagram(d, 0, 0);
  const by = (t: string) => els.find((e) => e.text === t)!;
  check('flowchart: steps go down the page', by('Start').y < by('OK?').y && by('OK?').y < by('Ship').y);
  check('flowchart: shapes keep their type', by('OK?').type === 'diamond' && by('Start').type === 'ellipse');
  check('flowchart: no nodes overlap', !anyOverlap(els.filter((e) => e.type !== 'arrow')));
}

{
  const d: Diagram = {
    title: 'k',
    layout: 'columns',
    nodes: [node('1', 'a', 'sticky', 'todo'), node('2', 'b', 'sticky', 'todo'), node('3', 'c', 'sticky', 'todo'), node('4', 'd', 'sticky', 'done'), node('5', 'e', 'sticky', 'nope')],
    edges: [],
    groups: [
      { id: 'todo', title: 'To do' },
      { id: 'done', title: 'Done' },
    ],
  };
  const els = layoutDiagram(d, 0, 0);
  const frames = els.filter((e) => e.type === 'frame');
  const notes = els.filter((e) => e.type === 'sticky');
  check('columns: one frame per group, titled', frames.length === 2 && frames[0].name === 'To do' && frames[1].name === 'Done');
  check('columns: every note sits inside its column', notes.filter((n) => n.text !== 'd').every((n) => inside(frames[0], n)) && inside(frames[1], notes.find((n) => n.text === 'd')!));
  check('columns: notes do not overlap', !anyOverlap(notes));
}

{
  const d = asDiagram({
    layout: 'spiral',
    nodes: [{ id: 'a', text: 'A', shape: 'star', color: 'neon' }, { id: 'a', text: 'dupe' }, { id: 'b', text: '   ' }, { text: 'no id' }],
    edges: [{ from: 'a', to: 'zzz' }],
  });
  check('asDiagram: unknown layout, shape and colour fall back', d.layout === 'grid' && d.nodes[0].shape === 'sticky' && d.nodes[0].color === 'yellow');
  const els = layoutDiagram(d, 0, 0);
  check('layout: duplicate ids, empty text and dangling edges are dropped', els.length === 2 && els.every((e) => e.type === 'sticky'));
  check('layout: an empty diagram gives no elements', layoutDiagram(asDiagram(null), 0, 0).length === 0);
}

// ---------- providers (fake fetch) ----------

interface Sent {
  url: string;
  headers: Headers;
  body: any;
}
let sent: Sent[] = [];
let respond: (s: Sent) => Response = () => new Response('{}');
(globalThis as any).fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const s: Sent = { url, headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined };
  sent.push(s);
  return respond(s);
};

function sse(text: string, stop = 'end_turn') {
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const body =
    ev('message_start', {
      message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } },
    }) +
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(0, 5) } }) +
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(5) } }) +
    ev('content_block_stop', { index: 0 }) +
    ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }) +
    ev('message_stop', {});
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const jsonRes = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const req: AIRequest = {
  system: 'sys',
  user: 'hello',
  images: [{ mediaType: 'image/png', data: 'AAAA' }],
  schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
};
const settings = (patch: Partial<ReturnType<typeof useAISettings.getState>>) => ({ ...useAISettings.getState(), ...patch });

{
  sent = [];
  respond = () => sse('{"ok": true}');
  const r = await generateJSON(req, settings({ provider: 'anthropic', keys: { anthropic: 'sk-test' }, models: {} }));
  const s = sent[0];
  check('anthropic: parsed JSON comes back', (r as any)?.ok === true, r);
  check('anthropic: calls the Messages API with the key', s.url.startsWith('https://api.anthropic.com/v1/messages') && s.headers.get('authorization') === 'Bearer sk-test');
  check('anthropic: allows direct browser access', s.headers.get('anthropic-dangerous-direct-browser-access') === 'true');
  check('anthropic: defaults to claude-opus-5-5, streaming', s.body.model === 'claude-opus-5-5' && s.body.stream === true);
  check('anthropic: structured output with the schema, medium effort', s.body.output_config?.format?.type === 'json_schema' && s.body.output_config.format.schema?.required?.[0] === 'ok' && s.body.output_config.effort === 'medium');
  check('anthropic: refusal fallbacks on', s.body.fallbacks === 'default' && (s.headers.get('anthropic-beta') ?? '').includes('server-side-fallback-2026-07-01'));
  check('anthropic: image sent before the text', s.body.messages[0].content[0].type === 'image' && s.body.messages[0].content[1].text === 'hello');

  sent = [];
  await generateJSON(req, settings({ provider: 'anthropic', keys: { anthropic: 'sk-test' }, models: { anthropic: 'claude-haiku-5-5' } }));
  check('anthropic: no fallbacks for models that do not take them', sent[0].body.model === 'claude-haiku-5-5' && sent[0].body.fallbacks === undefined && !sent[0].headers.get('anthropic-beta'));

  respond = () => sse('', 'refusal');
  check('anthropic: a refusal becomes a clear error', await rejects(() => generateJSON(req, settings({ provider: 'anthropic', keys: { anthropic: 'k' } })), /declined/));
  respond = () => jsonRes(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
  check('anthropic: a bad key becomes a clear error', await rejects(() => generateJSON(req, settings({ provider: 'anthropic', keys: { anthropic: 'k' } })), /rejected the API key/));
}

{
  sent = [];
  let n = 0;
  respond = () => (n++ === 0 ? jsonRes(400, { error: { message: 'response_format json_schema not supported' } }) : jsonRes(200, { choices: [{ message: { content: '```json\n{"ok": true}\n```' } }] }));
  const r = await generateJSON(req, settings({ provider: 'openai', keys: { openai: 'sk-o' }, models: { openai: 'some-model' } }));
  check('openai: asks for a JSON schema first', sent[0].body.response_format.type === 'json_schema' && sent[0].headers.get('authorization') === 'Bearer sk-o');
  check('openai: falls back to JSON mode when schemas are refused', sent[1].body.response_format.type === 'json_object' && (r as any).ok === true);
  check('openai: image sent as a data URL', sent[0].body.messages[1].content[1].image_url.url === 'data:image/png;base64,AAAA');
  check('openai: no model chosen is a clear error', await rejects(() => generateJSON(req, settings({ provider: 'openai', models: {} })), /Choose a model/));
}

{
  sent = [];
  respond = () => jsonRes(200, { candidates: [{ content: { parts: [{ text: '{"ok": true}' }] } }] });
  const r = await generateJSON(req, settings({ provider: 'gemini', keys: { gemini: 'g-key' }, models: { gemini: 'gem-x' } }));
  const s = sent[0];
  check('gemini: key in header, not in the URL', s.headers.get('x-goog-api-key') === 'g-key' && !s.url.includes('g-key') && s.url.includes('/models/gem-x:generateContent'));
  check('gemini: JSON response mode and inline image', s.body.generationConfig.responseMimeType === 'application/json' && s.body.contents[0].parts[0].inlineData.data === 'AAAA' && (r as any).ok);
}

{
  sent = [];
  respond = () => jsonRes(200, { message: { content: '{"ok": true}' } });
  const r = await generateJSON(req, settings({ provider: 'ollama', ollamaUrl: 'http://localhost:11434/', models: { ollama: 'llama3.2' } }));
  const s = sent[0];
  check('ollama: local chat API with schema-constrained format', s.url === 'http://localhost:11434/api/chat' && s.body.format.required[0] === 'ok' && s.body.stream === false);
  check('ollama: images passed as base64', s.body.messages[1].images[0] === 'AAAA' && (r as any).ok);
}

check('parseJSON: tolerates text around the object', (parseJSON('Sure! {"a": 1} hope that helps') as any).a === 1);
check('parseJSON: garbage is a clear error', (() => { try { parseJSON('nope'); return false; } catch (e) { return e instanceof AIError; } })());

// ---------- tasks on a real board ----------

const board = new Board('ai-test');
useUI.setState({ board, readOnly: false, viewport: { x: 0, y: 0, scale: 1 } });
const sticky = (text: string, x: number, y: number) => board.add({ type: 'sticky', x, y, w: 160, h: 160, rotation: 0, text, fill: '#fef08a' });

{
  const ids = apply({ task: 'generate', prompt: 'p', kind: 'auto' }, { title: 't', layout: 'grid', nodes: [node('a'), node('b'), node('c')], edges: [{ from: 'a', to: 'b' }], groups: [] }, board);
  const els = ids.map((id) => board.get(id)!);
  const boxes = els.filter((e) => e.type !== 'arrow');
  const cx = (Math.min(...boxes.map((e) => e.x)) + Math.max(...boxes.map((e) => e.x + e.w))) / 2;
  check('generate: adds the diagram to the board', els.length === 4 && els.every(Boolean));
  check('generate: centred in the current view', Math.abs(cx - 600) < 1);
  board.remove(ids);
}

{
  const notes = [sticky('apple', 0, 0), sticky('pear', 200, 0), sticky('car', 400, 0), sticky('bus', 600, 0), sticky('blue', 800, 0)];
  const [apple, pear, car, bus, blue] = notes.map((n) => n.id);
  const ids = notes.map((n) => n.id);
  const r = prepare({ task: 'cluster', ids }, board);
  check('cluster: the prompt lists every note with its id', ids.every((id) => r.user.includes(id)) && r.user.includes('apple'));
  const out = apply({ task: 'cluster', ids }, { groups: [{ title: 'Fruit', ids: [apple, pear, 'made-up'] }, { title: 'Vehicles', ids: [car, bus, apple] }] }, board);
  const frames = out.map((id) => board.get(id)!).filter((e) => e.type === 'frame');
  const titles = frames.map((f) => f.name);
  check('cluster: one frame per theme, plus "Other" for notes the model skipped', titles.join() === 'Fruit,Vehicles,Other', titles);
  const frameOf = (id: string) => frames.find((f) => inside(f, board.get(id)!))?.name;
  check('cluster: each note moved into its theme (first group wins)', frameOf(apple) === 'Fruit' && frameOf(pear) === 'Fruit' && frameOf(car) === 'Vehicles' && frameOf(bus) === 'Vehicles' && frameOf(blue) === 'Other');
  check('cluster: frames sit behind the notes', Math.max(...frames.map((f) => f.z)) < Math.min(...ids.map((id) => board.get(id)!.z)));
  check('cluster: themes do not overlap', !anyOverlap(frames));
  check('cluster: fewer than two notes is refused', (() => { try { prepare({ task: 'cluster', ids: [apple] }, board); return false; } catch (e) { return e instanceof AIError; } })());
  board.remove(out);
}

{
  board.replaceAll([]);
  const a = sticky('Launch plan', 0, 0);
  const out = apply({ task: 'summarize', ids: [] }, { title: 'Summary', summary: 'We launch in May.', points: ['Hire', 'Build'] }, board);
  const card = board.get(out[0])!;
  check('summarize: adds a card to the right of the board', card.x >= a.x + a.w && card.text!.startsWith('Summary') && card.text!.includes('• Hire'));
}

{
  board.replaceAll([]);
  const src = sticky('Coffee shop', 0, 0);
  const out = apply({ task: 'expand', id: src.id, prompt: '' }, { ideas: ['Menu', 'Location', 'Staff'] }, board);
  const els = out.map((id) => board.get(id)!);
  const notes = els.filter((e) => e.type === 'sticky');
  const arrows = els.filter((e) => e.type === 'arrow');
  check('expand: one note and one bound arrow per idea', notes.length === 3 && arrows.length === 3 && arrows.every((a) => a.startId === src.id && notes.some((n) => n.id === a.endId)));
  check('expand: new notes do not cover the source', notes.every((n) => !overlap(n, src)));
  const r = prepare({ task: 'expand', id: src.id, prompt: 'cheap ideas' }, board);
  check('expand: the user direction reaches the prompt', r.user.includes('Coffee shop') && r.user.includes('cheap ideas'));
}

{
  board.replaceAll([]);
  const img = board.add({ type: 'image', x: 0, y: 0, w: 300, h: 200, rotation: 0, src: 'data:image/jpeg;base64,/9j/AAA' });
  const r = prepare({ task: 'image', id: img.id }, board);
  check('image: the picture is sent with its media type', r.images?.[0].mediaType === 'image/jpeg' && r.images[0].data === '/9j/AAA');
  const out = apply({ task: 'image', id: img.id }, { title: '', layout: 'grid', nodes: [node('a'), node('b')], edges: [], groups: [] }, board);
  check('image: the rebuilt board appears to the right of the picture', out.map((id) => board.get(id)!).every((e) => e.x >= img.x + img.w));
}

// ---------- runTask routing ----------

{
  board.replaceAll([]);
  updateAISettings({ provider: 'anthropic', keys: {}, models: {} });
  setRemoteRunner(null);
  check('runTask: no AI and no host AI is a clear error', await rejects(() => runTask({ task: 'generate', prompt: 'x', kind: 'auto' }), /Set up AI/));

  let asked: unknown = null;
  setRemoteRunner(async (args) => {
    asked = args;
    return { title: '', layout: 'grid', nodes: [node('a')], edges: [], groups: [] };
  });
  await runTask({ task: 'generate', prompt: 'x', kind: 'brainstorm' });
  check('runTask: without a key, the host runs it and the result lands here', (asked as any)?.kind === 'brainstorm' && board.all().length === 1);
  check('runTask: what goes to the host carries no key', !JSON.stringify(asked).includes('sk-'));
  check('runTask: the new items are selected', useUI.getState().selection.length === 1);

  sent = [];
  respond = () => sse(JSON.stringify({ title: '', layout: 'grid', nodes: [node('own')], edges: [], groups: [] }));
  updateAISettings({ keys: { anthropic: 'sk-mine' } });
  await runTask({ task: 'generate', prompt: 'y', kind: 'auto' });
  check('runTask: with a key of my own, my AI is used, not the host', sent.length === 1 && board.all().some((e) => e.text === 'own'));

  useUI.setState({ readOnly: true });
  check('runTask: view-only people cannot run AI', await rejects(() => runTask({ task: 'generate', prompt: 'z', kind: 'auto' }), /view-only/));
  useUI.setState({ readOnly: false });
  setRemoteRunner(null);
}

check('settings: the key is stored only under lawha.ai', localStorage.getItem('lawha.ai')!.includes('sk-mine') && !localStorage.getItem('lawha.boards')?.includes('sk-mine'));

console.log(`\n${failed ? 'FAILED' : 'ALL'} ${failed ? `${failed} of ${passed + failed}` : passed} CHECKS ${failed ? '' : 'PASSED'}`);
process.exit(failed ? 1 : 0);
