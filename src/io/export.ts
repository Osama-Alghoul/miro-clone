import Konva from 'konva';
import type { Board } from '../store/board';
import type { Box, El } from '../types';
import { bounds, connectorPoints, isConnector, unionBox } from '../canvas/geom';
import { FONT, TEXT_PAD } from '../canvas/ElementShape';
import { useUI } from '../store/ui';
import { isRTL } from '../i18n';
import { download, toBoardFile } from './file';

const PAD = 40;
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'board';

function exportSet(board: Board): { els: El[]; box: Box } | null {
  const { selection } = useUI.getState();
  const all = board.all();
  const els = selection.length ? all.filter((e) => selection.includes(e.id)) : all;
  const box = unionBox(els.map((e) => bounds(e, (id) => board.get(id))));
  if (!box) return null;
  return { els, box: { x: box.x - PAD, y: box.y - PAD, w: box.w + PAD * 2, h: box.h + PAD * 2 } };
}

/** Renders the board (or selection) from the live Konva stage onto a white canvas. */
function renderCanvas(board: Board, maxPx = 8000): HTMLCanvasElement | null {
  const set = exportSet(board);
  const stage = Konva.stages[0];
  if (!set || !stage) return null;
  const { box } = set;
  const vp = useUI.getState().viewport;
  const ratio = Math.min(2, maxPx / Math.max(box.w, box.h));
  const overlay = stage.getLayers()[1];
  overlay?.hide();
  const src = stage.toCanvas({
    x: box.x * vp.scale + vp.x,
    y: box.y * vp.scale + vp.y,
    width: box.w * vp.scale,
    height: box.h * vp.scale,
    pixelRatio: ratio / vp.scale,
  });
  overlay?.show();
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0);
  return out;
}

export function exportPNG(board: Board) {
  const c = renderCanvas(board);
  c?.toBlob((b) => b && download(b, `${safe(board.name)}.png`), 'image/png');
}

export async function exportPDF(board: Board) {
  const c = renderCanvas(board, 4000);
  if (!c) return;
  const { jsPDF } = await import('jspdf');
  const landscape = c.width >= c.height;
  const pdf = new jsPDF({ orientation: landscape ? 'l' : 'p', unit: 'px', format: [c.width, c.height], hotfixes: ['px_scaling'] });
  pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, c.width, c.height);
  pdf.save(`${safe(board.name)}.pdf`);
}

export function exportJSON(board: Board) {
  download(new Blob([JSON.stringify(toBoardFile(board), null, 2)], { type: 'application/json' }), `${safe(board.name)}.lawha.json`);
}

// ---------- SVG ----------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let measureCtx: CanvasRenderingContext2D | null = null;
function wrap(text: string, fontSize: number, maxWidth: number): string[] {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  measureCtx.font = `${fontSize}px ${FONT}`;
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const test = line + word;
      if (line && measureCtx.measureText(test).width > maxWidth) {
        lines.push(line.trimEnd());
        line = word.trimStart();
      } else line = test;
    }
    lines.push(line);
  }
  return lines;
}

function svgText(e: El): string {
  if (!e.text) return '';
  const fs = e.fontSize ?? 20;
  const pad = e.type === 'text' ? 2 : e.type === 'diamond' ? e.w * 0.18 : TEXT_PAD;
  const maxW = Math.max(1, e.w - pad * 2);
  const lines = wrap(e.text, fs, maxW);
  const lh = fs * 1.25;
  const rtl = isRTL(e.text);
  const align = e.align ?? (e.type === 'text' ? (rtl ? 'right' : 'left') : 'center');
  const anchor = align === 'center' ? 'middle' : (align === 'right') !== rtl ? 'end' : 'start';
  const x = align === 'center' ? e.w / 2 : align === 'right' ? e.w - pad : pad;
  const top = e.type === 'text' ? 0 : (e.h - lines.length * lh) / 2;
  const tspans = lines
    .map((l, i) => `<tspan x="${x}" y="${top + lh * i + fs}">${esc(l) || ' '}</tspan>`)
    .join('');
  return `<text font-family="${esc(FONT)}" font-size="${fs}" fill="${e.textColor ?? '#1e293b'}" text-anchor="${anchor}" direction="${rtl ? 'rtl' : 'ltr'}">${tspans}</text>`;
}

function smoothPath(pts: number[]): string {
  if (pts.length < 4) return '';
  let d = `M${pts[0]} ${pts[1]}`;
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = (pts[i] + pts[i + 2]) / 2;
    const my = (pts[i + 1] + pts[i + 3]) / 2;
    d += ` Q${pts[i]} ${pts[i + 1]} ${mx} ${my}`;
  }
  d += ` L${pts[pts.length - 2]} ${pts[pts.length - 1]}`;
  return d;
}

function svgElement(e: El, getEl: (id: string) => El | undefined): string {
  const stroke = e.stroke ?? 'none';
  const sw = e.strokeWidth ?? 2;
  if (isConnector(e)) {
    const [x1, y1, x2, y2] = connectorPoints(e, getEl);
    const c = e.stroke ?? '#1e293b';
    const end = e.type === 'arrow' && e.arrowEnd !== false ? ' marker-end="url(#ah)"' : '';
    const start = e.type === 'arrow' && e.arrowStart ? ' marker-start="url(#ahs)"' : '';
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" color="${c}"${end}${start}/>`;
  }
  const tf = `translate(${e.x} ${e.y}) rotate(${e.rotation || 0})`;
  switch (e.type) {
    case 'pen':
      return `<path transform="${tf}" d="${smoothPath(e.points ?? [])}" fill="none" stroke="${stroke}" stroke-width="${e.strokeWidth ?? 3}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'sticky':
      return `<g transform="${tf}"><rect width="${e.w}" height="${e.h}" rx="3" fill="${e.fill ?? '#fef08a'}" filter="url(#sh)"/>${svgText(e)}</g>`;
    case 'rect':
      return `<g transform="${tf}"><rect width="${e.w}" height="${e.h}" rx="8" fill="${e.fill ?? 'none'}" stroke="${stroke}" stroke-width="${sw}"/>${svgText(e)}</g>`;
    case 'ellipse':
      return `<g transform="${tf}"><ellipse cx="${e.w / 2}" cy="${e.h / 2}" rx="${e.w / 2}" ry="${e.h / 2}" fill="${e.fill ?? 'none'}" stroke="${stroke}" stroke-width="${sw}"/>${svgText(e)}</g>`;
    case 'diamond':
      return `<g transform="${tf}"><polygon points="${e.w / 2},0 ${e.w},${e.h / 2} ${e.w / 2},${e.h} 0,${e.h / 2}" fill="${e.fill ?? 'none'}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>${svgText(e)}</g>`;
    case 'text':
      return `<g transform="${tf}">${svgText(e)}</g>`;
    case 'image':
      return `<image transform="${tf}" width="${e.w}" height="${e.h}" href="${esc(e.src ?? '')}" preserveAspectRatio="none"/>`;
    case 'frame':
      return `<g transform="${tf}"><text y="-8" font-family="${esc(FONT)}" font-size="15" fill="#64748b">${esc(e.name || 'Frame')}</text><rect width="${e.w}" height="${e.h}" rx="4" fill="${e.fill ?? '#fff'}" stroke="#cbd5e1"/></g>`;
    default:
      return '';
  }
}

export function boardToSVG(board: Board): string | null {
  const set = exportSet(board);
  if (!set) return null;
  const { els, box } = set;
  const getEl = (id: string) => board.get(id);
  const ordered = [...els].sort((a, b) => (a.type === 'frame' ? 0 : 1) - (b.type === 'frame' ? 0 : 1) || a.z - b.z);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.x} ${box.y} ${box.w} ${box.h}" width="${box.w}" height="${box.h}">
<defs>
<marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker>
<marker id="ahs" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker>
<filter id="sh" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="4" stdDeviation="5" flood-opacity="0.18"/></filter>
</defs>
<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" fill="#ffffff"/>
${ordered.map((e) => svgElement(e, getEl)).join('\n')}
</svg>`;
}

export function exportSVG(board: Board) {
  const svg = boardToSVG(board);
  if (svg) download(new Blob([svg], { type: 'image/svg+xml' }), `${safe(board.name)}.svg`);
}
