// Tests Phase 5 logic offline: templates, slide order, dot voting and the timer.
// Run: npm run test:features
import './ai-globals';
import * as Y from 'yjs';
import { Board, REMOTE } from '../src/store/board';
import type { El } from '../src/types';
import { TEMPLATES, buildTemplate, centreOn } from '../src/templates/templates';
import { slideOrder } from '../src/present/present';
import { addTime, formatTime, pauseTimer, resumeTimer, startTimer, timeLeft } from '../src/timer/timer';

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== undefined ? `\n      ${JSON.stringify(detail)}` : ''}`);
}

// ---------- templates ----------

for (const lang of ['en', 'ar'] as const) {
  const bad: string[] = [];
  for (const tpl of TEMPLATES) {
    const els = buildTemplate(tpl, lang);
    const ids = new Set(els.map((e) => e.id));
    const nums = els.flatMap((e) => [e.x, e.y, e.w, e.h, ...(e.points ?? [])]);
    if (els.length < 3) bad.push(`${tpl.id}: too few elements`);
    if (ids.size !== els.length) bad.push(`${tpl.id}: duplicate ids`);
    if (nums.some((n) => !Number.isFinite(n))) bad.push(`${tpl.id}: non-finite geometry`);
    for (const a of els.filter((e) => e.type === 'arrow')) {
      if (!ids.has(a.startId!) || !ids.has(a.endId!)) bad.push(`${tpl.id}: dangling arrow`);
      const s = els.find((e) => e.id === a.startId)!;
      if (Math.abs(a.x - (s.x + s.w / 2)) > 0.01) bad.push(`${tpl.id}: arrow not starting at its shape`);
    }
    if (lang === 'ar' && /[A-Za-z]{4,}/.test(els.map((e) => (e.text ?? '') + (e.name ?? '')).join(' ').replace(/SWOT|Who/g, '')))
      bad.push(`${tpl.id}: English text in the Arabic version`);
  }
  check(`templates (${lang}): all ${TEMPLATES.length} build cleanly`, bad.length === 0, bad);
}

{
  const kanban = TEMPLATES.find((t) => t.id === 'kanban')!;
  const frames = (lang: 'en' | 'ar') => buildTemplate(kanban, lang).filter((e) => e.type === 'frame');
  const en = frames('en');
  const ar = frames('ar');
  check('templates: Arabic columns run right to left', en[0].x < en[2].x && ar[0].x > ar[2].x, ar.map((f) => f.x));
  const centred = centreOn(buildTemplate(kanban, 'en'), 1000, -500);
  const minX = Math.min(...centred.map((e) => e.x));
  const maxX = Math.max(...centred.map((e) => e.x + e.w));
  check('templates: centreOn puts the middle on the point', Math.abs((minX + maxX) / 2 - 1000) < 0.01);
  const a = buildTemplate(kanban, 'en');
  const b = buildTemplate(kanban, 'en');
  check('templates: every insert gets fresh ids', a.every((e) => !b.some((f) => f.id === e.id)));
}

// ---------- slide order ----------

{
  const f = (id: string, x: number, y: number, w = 400, h = 300) => ({ id, type: 'frame', x, y, w, h, rotation: 0, z: 0 }) as El;
  // two rows; the second frame of the top row starts a little lower
  const frames = [f('d', 0, 400), f('b', 500, 40), f('a', 0, 0), f('e', 500, 420), f('c', 1000, 0)];
  check('slides: reading order, left to right', slideOrder(frames, false).map((x) => x.id).join('') === 'abcde', slideOrder(frames, false).map((x) => x.id));
  check('slides: right to left in Arabic', slideOrder(frames, true).map((x) => x.id).join('') === 'cbaed', slideOrder(frames, true).map((x) => x.id));
  check('slides: no frames, no slides', slideOrder([], false).length === 0);
}

// ---------- dot voting ----------

{
  const board = new Board('vote-a');
  const [n1, n2] = board.add([
    { type: 'sticky', x: 0, y: 0, w: 160, h: 160, rotation: 0, text: 'one' },
    { type: 'sticky', x: 200, y: 0, w: 160, h: 160, rotation: 0, text: 'two' },
  ]);
  check('voting: no votes before voting starts', !board.vote(n1.id, 'me', 1));
  board.startVoting(2);
  check('voting: first two votes count', board.vote(n1.id, 'me', 1) && board.vote(n1.id, 'me', 1));
  check('voting: a third vote is refused', !board.vote(n2.id, 'me', 1));
  check('voting: taking one back frees it', board.vote(n1.id, 'me', -1) && board.vote(n2.id, 'me', 1));
  check('voting: cannot take back a vote you did not cast', !board.vote(n1.id, 'someone', -1));
  check('voting: totals per element', board.voteTotals().get(n1.id) === 1 && board.voteTotals().get(n2.id) === 1);
  board.undo.stopCapturing();
  board.update(n1.id, { text: 'edited' });
  board.undoStep();
  check('voting: undo reverts edits but leaves votes alone', board.get(n1.id)?.text === 'one' && board.voteTotals().get(n1.id) === 1);

  // a second peer votes at the same moment
  const peer = new Board('vote-b');
  Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(board.doc), REMOTE);
  board.vote(n2.id, 'me', -1);
  board.vote(n2.id, 'me', 1); // same key churn on our side
  peer.vote(n2.id, 'them', 1);
  peer.vote(n2.id, 'them', 1);
  Y.applyUpdate(board.doc, Y.encodeStateAsUpdate(peer.doc), REMOTE);
  Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(board.doc), REMOTE);
  check('voting: concurrent votes from two people both count', board.voteTotals().get(n2.id) === 3 && peer.voteTotals().get(n2.id) === 3, [...board.voteTotals()]);
  check('voting: each person has their own budget', board.myVotes('them').get(n2.id) === 2 && !peer.vote(n1.id, 'them', 1));

  board.remove([n1.id]);
  check('voting: votes on deleted elements stop counting', !board.voteTotals().has(n1.id));
  board.endVoting();
  check('voting: after it ends, no more votes, results kept', !board.vote(n2.id, 'me', 1) && board.voteTotals().get(n2.id) === 3 && board.voting?.active === false);
  board.readOnly = true;
  board.clearVotes();
  check('voting: view-only people cannot clear votes', board.voteTotals().size === 1);
  board.readOnly = false;
  board.clearVotes();
  check('voting: clearing removes votes and the voting state', board.voteTotals().size === 0 && board.voting === null);
}

// ---------- timer ----------

{
  const t0 = 1_000_000;
  const t = startTimer(5 * 60_000, t0);
  check('timer: counts down from the start', timeLeft(t, t0 + 60_000) === 4 * 60_000);
  const p = pauseTimer(t, t0 + 60_000);
  check('timer: pausing freezes it', p.endsAt === null && timeLeft(p, t0 + 10 * 60_000) === 4 * 60_000);
  const r = resumeTimer(p, t0 + 10 * 60_000);
  check('timer: resuming continues from where it stopped', timeLeft(r, t0 + 11 * 60_000) === 3 * 60_000);
  check('timer: +1 minute while running', timeLeft(addTime(r, 60_000, t0 + 11 * 60_000), t0 + 11 * 60_000) === 4 * 60_000);
  check('timer: +1 minute while paused', timeLeft(addTime(p, 60_000, t0), t0) === 5 * 60_000);
  check('timer: never below zero', timeLeft(t, t0 + 99 * 60_000) === 0);
  check('timer: length is clamped', startTimer(10 ** 12, t0).duration === 3 * 3600_000 && startTimer(0, t0).duration === 1000);
  check('timer: formatting', formatTime(65_000) === '1:05' && formatTime(59_001) === '1:00' && formatTime(3_725_000) === '1:02:05' && formatTime(0) === '0:00');
}

console.log(`\n${failed ? 'FAILED' : 'ALL'} ${failed ? `${failed} of ${passed + failed}` : passed} CHECKS ${failed ? '' : 'PASSED'}`);
process.exit(failed ? 1 : 0);
