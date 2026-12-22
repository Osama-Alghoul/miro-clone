import { nanoid } from 'nanoid';
import type { El } from '../types';
import type { Lang } from '../i18n';

/*
 * Templates are plain element lists built in the current language, laid out around
 * (0, 0). Inserting one shifts it to the middle of the view (or of a new board).
 */

export type NewEl = Omit<El, 'z'>;

export interface Template {
  id: string;
  name: [string, string]; // [en, ar]
  desc: [string, string];
  build: (L: (en: string, ar: string) => string) => NewEl[];
}

const YELLOW = '#fef08a';
const ORANGE = '#fdba74';
const PINK = '#f9a8d4';
const PURPLE = '#c4b5fd';
const BLUE = '#93c5fd';
const GREEN = '#86efac';
const GRAY = '#e2e8f0';

const base = (x: number, y: number, w: number, h: number) => ({ id: nanoid(10), x, y, w, h, rotation: 0 });

const frame = (x: number, y: number, w: number, h: number, name: string, fill = '#ffffff'): NewEl => ({ ...base(x, y, w, h), type: 'frame', name, fill });
const sticky = (x: number, y: number, text: string, fill = YELLOW, size = 160): NewEl => ({
  ...base(x, y, size, size),
  type: 'sticky',
  text,
  fill,
  fontSize: text.length > 40 ? 15 : 18,
});
const text = (x: number, y: number, w: number, value: string, fontSize = 28, align: El['align'] = 'left'): NewEl => ({
  ...base(x, y, w, fontSize * 1.6),
  type: 'text',
  text: value,
  fontSize,
  align,
});
const box = (type: 'rect' | 'ellipse' | 'diamond', x: number, y: number, w: number, h: number, value: string, fill = '#ffffff', fontSize = 18): NewEl => ({
  ...base(x, y, w, h),
  type,
  text: value,
  fill,
  stroke: '#1e293b',
  strokeWidth: 2,
  fontSize,
});
/** A coloured band with a heading, used for table headers and matrix cells. */
const band = (x: number, y: number, w: number, h: number, value: string, fill: string, fontSize = 20): NewEl => ({
  ...base(x, y, w, h),
  type: 'rect',
  text: value,
  fill,
  stroke: fill,
  strokeWidth: 1,
  fontSize,
});
const arrow = (a: NewEl, b: NewEl, label?: string): NewEl => {
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  return {
    ...base(ax, ay, 0, 0),
    type: 'arrow',
    points: [0, 0, b.x + b.w / 2 - ax, b.y + b.h / 2 - ay],
    startId: a.id,
    endId: b.id,
    stroke: '#64748b',
    strokeWidth: 2,
    arrowEnd: true,
    ...(label ? { text: label } : {}),
  };
};

/** Columns of frames, each with example notes. */
function columns(cols: { title: string; notes: string[]; color: string }[], colW = 400, minRows = 3): NewEl[] {
  const els: NewEl[] = [];
  const rows = Math.max(minRows, ...cols.map((c) => Math.ceil(c.notes.length / 2)));
  const h = rows * 180 + 40;
  cols.forEach((c, i) => {
    const x = i * (colW + 40);
    els.push(frame(x, 0, colW, h, c.title));
    c.notes.forEach((n, j) => els.push(sticky(x + 25 + (j % 2) * 180, 20 + Math.floor(j / 2) * 180, n, c.color)));
  });
  return els;
}

/** A 2×2 matrix of tinted cells with headings. */
function matrix(cells: { title: string; hint: string; color: string }[], size = 460): NewEl[] {
  return cells.flatMap((c, i) => {
    const x = (i % 2) * (size + 20);
    const y = Math.floor(i / 2) * (size + 20);
    return [
      { ...band(x, y, size, size, '', c.color), fill: c.color + '55', stroke: c.color },
      text(x + 20, y + 16, size - 40, c.title, 26),
      text(x + 20, y + 62, size - 40, c.hint, 15),
    ];
  });
}

export const TEMPLATES: Template[] = [
  {
    id: 'kanban',
    name: ['Kanban board', 'لوحة كانبان'],
    desc: ['Track work from to-do to done', 'تتبّع المهام من البداية حتى الإنجاز'],
    build: (L) =>
      columns([
        { title: L('To do', 'للتنفيذ'), notes: [L('Write the brief', 'كتابة الملخص'), L('Book a room', 'حجز قاعة'), L('Invite the team', 'دعوة الفريق')], color: YELLOW },
        { title: L('In progress', 'قيد التنفيذ'), notes: [L('Design the logo', 'تصميم الشعار')], color: BLUE },
        { title: L('Done', 'تم'), notes: [L('Pick a name', 'اختيار اسم')], color: GREEN },
      ]),
  },
  {
    id: 'retro',
    name: ['Retrospective', 'اجتماع المراجعة'],
    desc: ['What went well, what to improve, next steps', 'ما نجح، وما يحتاج تحسينًا، والخطوات التالية'],
    build: (L) => [
      text(0, -90, 900, L('Sprint retrospective', 'مراجعة الدورة'), 36),
      ...columns(
        [
          { title: L('Went well 🎉', 'ما نجح 🎉'), notes: ['', ''], color: GREEN },
          { title: L('To improve 🔧', 'ما يحتاج تحسينًا 🔧'), notes: ['', ''], color: PINK },
          { title: L('Ideas 💡', 'أفكار 💡'), notes: ['', ''], color: YELLOW },
          { title: L('Actions ✅', 'إجراءات ✅'), notes: ['', ''], color: BLUE },
        ],
        380,
      ),
    ],
  },
  {
    id: 'swot',
    name: ['SWOT analysis', 'تحليل SWOT'],
    desc: ['Strengths, weaknesses, opportunities, threats', 'نقاط القوة والضعف والفرص والتهديدات'],
    build: (L) => [
      text(0, -80, 940, L('SWOT analysis', 'تحليل SWOT'), 36),
      ...matrix([
        { title: L('Strengths', 'نقاط القوة'), hint: L('What do we do well?', 'ما الذي نجيده؟'), color: '#22c55e' },
        { title: L('Weaknesses', 'نقاط الضعف'), hint: L('Where are we lacking?', 'أين نقصّر؟'), color: '#ef4444' },
        { title: L('Opportunities', 'الفرص'), hint: L('What could we use to our advantage?', 'ما الذي يمكن أن نستفيد منه؟'), color: '#3b82f6' },
        { title: L('Threats', 'التهديدات'), hint: L('What could hurt us?', 'ما الذي قد يضرّنا؟'), color: '#f97316' },
      ]),
    ],
  },
  {
    id: 'eisenhower',
    name: ['Priority matrix', 'مصفوفة الأولويات'],
    desc: ['Sort tasks by urgency and importance', 'رتّب المهام حسب الإلحاح والأهمية'],
    build: (L) => [
      text(0, -80, 940, L('Urgent / important', 'عاجل / مهم'), 36),
      ...matrix([
        { title: L('Do now', 'نفّذ الآن'), hint: L('Urgent and important', 'عاجل ومهم'), color: '#ef4444' },
        { title: L('Plan', 'خطّط'), hint: L('Important, not urgent', 'مهم وغير عاجل'), color: '#3b82f6' },
        { title: L('Delegate', 'فوّض'), hint: L('Urgent, not important', 'عاجل وغير مهم'), color: '#eab308' },
        { title: L('Drop', 'استبعد'), hint: L('Neither urgent nor important', 'غير عاجل وغير مهم'), color: '#64748b' },
      ]),
    ],
  },
  {
    id: 'mindmap',
    name: ['Mind map', 'خريطة ذهنية'],
    desc: ['A central idea with branches', 'فكرة مركزية تتفرّع منها الأفكار'],
    build: (L) => {
      const root = box('ellipse', -130, -70, 260, 140, L('Main idea', 'الفكرة الرئيسية'), PURPLE, 24);
      const spots = [
        [-460, -260],
        [260, -260],
        [-460, 160],
        [260, 160],
      ];
      const colors = [YELLOW, BLUE, GREEN, PINK];
      const branches = spots.map(([x, y], i) => box('rect', x, y, 200, 90, L(`Branch ${i + 1}`, `فرع ${i + 1}`), colors[i]));
      const leaves = branches.map((b, i) => sticky(b.x + (i % 2 ? 240 : -200), b.y - 35, '', colors[i], 160));
      return [root, ...branches, ...leaves, ...branches.map((b) => arrow(root, b)), ...branches.map((b, i) => arrow(b, leaves[i]))];
    },
  },
  {
    id: 'flowchart',
    name: ['Flowchart', 'مخطط انسيابي'],
    desc: ['Steps and decisions in a process', 'خطوات وقرارات العملية'],
    build: (L) => {
      const start = box('ellipse', -90, 0, 180, 80, L('Start', 'البداية'), GREEN);
      const step = box('rect', -110, 160, 220, 90, L('Do something', 'نفّذ خطوة'));
      const q = box('diamond', -110, 330, 220, 150, L('Did it work?', 'هل نجحت؟'), YELLOW);
      const yes = box('rect', -110, 560, 220, 90, L('Next step', 'الخطوة التالية'));
      const no = box('rect', 230, 360, 200, 90, L('Fix it', 'أصلحها'), PINK);
      const end = box('ellipse', -90, 730, 180, 80, L('End', 'النهاية'), GRAY);
      return [start, step, q, yes, no, end, arrow(start, step), arrow(step, q), arrow(q, yes), arrow(q, no), arrow(no, step), arrow(yes, end)];
    },
  },
  {
    id: 'brainstorm',
    name: ['Brainstorm', 'عصف ذهني'],
    desc: ['A question and room for lots of ideas', 'سؤال ومساحة لأفكار كثيرة'],
    build: (L) => {
      const els: NewEl[] = [frame(0, 0, 1000, 640, L('Ideas', 'الأفكار'))];
      els.push(text(30, 20, 940, L('How might we…?', 'كيف يمكننا…؟'), 36));
      const colors = [YELLOW, ORANGE, PINK, PURPLE, BLUE, GREEN];
      for (let i = 0; i < 10; i++) els.push(sticky(30 + (i % 5) * 190, 110 + Math.floor(i / 5) * 190, '', colors[i % colors.length], 170));
      return els;
    },
  },
  {
    id: 'journey',
    name: ['User journey map', 'رحلة المستخدم'],
    desc: ['Stages, actions, feelings and pain points', 'المراحل والأفعال والمشاعر ونقاط الألم'],
    build: (L) => {
      const stages = [L('Discover', 'الاكتشاف'), L('Consider', 'المقارنة'), L('Buy', 'الشراء'), L('Use', 'الاستخدام'), L('Recommend', 'التوصية')];
      const rows = [
        [L('Actions', 'الأفعال'), YELLOW],
        [L('Thoughts', 'الأفكار'), BLUE],
        [L('Feelings', 'المشاعر'), PINK],
        [L('Pain points', 'نقاط الألم'), ORANGE],
        [L('Ideas', 'الفرص'), GREEN],
      ];
      const LABEL = 180;
      const COL = 220;
      const ROW = 200;
      const els: NewEl[] = [text(0, -90, 1200, L('User journey', 'رحلة المستخدم'), 36)];
      stages.forEach((s, i) => els.push(band(LABEL + 20 + i * (COL + 10), 0, COL, 60, s, '#1e293b')));
      els.forEach((e) => e.type === 'rect' && (e.textColor = '#ffffff'));
      rows.forEach(([label, color], r) => {
        const y = 80 + r * (ROW + 10);
        els.push(band(0, y, LABEL, ROW, label, GRAY, 18));
        stages.forEach((_, i) => els.push(sticky(LABEL + 20 + i * (COL + 10) + 30, y + 20, '', color, 160)));
      });
      return els;
    },
  },
  {
    id: 'lean',
    name: ['Lean canvas', 'نموذج العمل المرن'],
    desc: ['A one-page business plan', 'خطة عمل في صفحة واحدة'],
    build: (L) => {
      const W = 260;
      const H = 260;
      const G = 10;
      const cell = (col: number, row: number, w: number, h: number, title: string, color: string) => [
        { ...band(col * (W + G), row * (H + G), w, h, '', color + '55'), stroke: color },
        text(col * (W + G) + 14, row * (H + G) + 10, w - 28, title, 18),
      ];
      return [
        text(0, -80, 5 * W, L('Lean canvas', 'نموذج العمل المرن'), 36),
        ...cell(0, 0, W, 2 * H + G, L('Problem', 'المشكلة'), '#ef4444'),
        ...cell(1, 0, W, H, L('Solution', 'الحل'), '#22c55e'),
        ...cell(1, 1, W, H, L('Key metrics', 'المؤشرات الرئيسية'), '#3b82f6'),
        ...cell(2, 0, W, 2 * H + G, L('Unique value proposition', 'القيمة الفريدة'), '#8b5cf6'),
        ...cell(3, 0, W, H, L('Unfair advantage', 'الميزة التنافسية'), '#eab308'),
        ...cell(3, 1, W, H, L('Channels', 'القنوات'), '#06b6d4'),
        ...cell(4, 0, W, 2 * H + G, L('Customer segments', 'شرائح العملاء'), '#ec4899'),
        ...[
          { ...band(0, 2 * (H + G), 2.5 * W + 2 * G, H * 0.8, '', '#64748b55'), stroke: '#64748b' },
          text(14, 2 * (H + G) + 10, 2.5 * W, L('Cost structure', 'هيكل التكاليف'), 18),
          { ...band(2.5 * W + 3 * G, 2 * (H + G), 2.5 * W + G, H * 0.8, '', '#16a34a55'), stroke: '#16a34a' },
          text(2.5 * W + 3 * G + 14, 2 * (H + G) + 10, 2.5 * W, L('Revenue streams', 'مصادر الدخل'), 18),
        ],
      ];
    },
  },
  {
    id: 'week',
    name: ['Weekly planner', 'مخطط أسبوعي'],
    desc: ['One column per day', 'عمود لكل يوم'],
    build: (L) =>
      columns(
        [
          [L('Sunday', 'الأحد'), YELLOW],
          [L('Monday', 'الاثنين'), ORANGE],
          [L('Tuesday', 'الثلاثاء'), PINK],
          [L('Wednesday', 'الأربعاء'), PURPLE],
          [L('Thursday', 'الخميس'), BLUE],
          [L('Friday', 'الجمعة'), GREEN],
          [L('Saturday', 'السبت'), GRAY],
        ].map(([title, color]) => ({ title, color, notes: [''] })),
        210,
        3,
      ),
  },
  {
    id: 'meeting',
    name: ['Meeting notes', 'محضر اجتماع'],
    desc: ['Agenda, notes, decisions and action items', 'جدول الأعمال والملاحظات والقرارات والمهام'],
    build: (L) => [
      text(0, -90, 1200, L('Meeting — date', 'اجتماع — التاريخ'), 36),
      ...columns(
        [
          { title: L('Agenda', 'جدول الأعمال'), notes: [L('Topic 1', 'البند 1'), L('Topic 2', 'البند 2')], color: GRAY },
          { title: L('Notes', 'ملاحظات'), notes: [''], color: YELLOW },
          { title: L('Decisions', 'القرارات'), notes: [''], color: GREEN },
          { title: L('Action items', 'المهام'), notes: [L('Who · what · when', 'من · ماذا · متى')], color: BLUE },
        ],
        380,
        2,
      ),
    ],
  },
];

export function buildTemplate(tpl: Template, lang: Lang): NewEl[] {
  const L = (en: string, ar: string) => (lang === 'ar' ? ar : en);
  const els = tpl.build(L);
  if (lang === 'ar') {
    // mirror for right-to-left reading, keeping each element's own shape
    const maxX = Math.max(...els.filter((e) => e.type !== 'arrow').map((e) => e.x + e.w));
    const minX = Math.min(...els.filter((e) => e.type !== 'arrow').map((e) => e.x));
    const byId = new Map<string, NewEl>();
    const mirrored = els.map((e) => {
      if (e.type === 'arrow') return e;
      const m: NewEl = { ...e, x: minX + maxX - e.x - e.w, ...(e.type === 'text' ? { align: 'right' as const } : {}) };
      byId.set(m.id, m);
      return m;
    });
    return mirrored.map((e) => {
      if (e.type !== 'arrow' || !e.startId || !e.endId) return e;
      const a = byId.get(e.startId)!;
      const b = byId.get(e.endId)!;
      const ax = a.x + a.w / 2;
      const ay = a.y + a.h / 2;
      return { ...e, x: ax, y: ay, points: [0, 0, b.x + b.w / 2 - ax, b.y + b.h / 2 - ay] };
    });
  }
  return els;
}

/** Moves elements so their bounding box is centred on (cx, cy). */
export function centreOn(els: NewEl[], cx: number, cy: number): NewEl[] {
  const boxes = els.filter((e) => e.type !== 'arrow');
  const minX = Math.min(...boxes.map((e) => e.x));
  const minY = Math.min(...boxes.map((e) => e.y));
  const maxX = Math.max(...boxes.map((e) => e.x + e.w));
  const maxY = Math.max(...boxes.map((e) => e.y + e.h));
  const dx = cx - (minX + maxX) / 2;
  const dy = cy - (minY + maxY) / 2;
  return els.map((e) => ({ ...e, x: e.x + dx, y: e.y + dy }));
}
