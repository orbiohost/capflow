/* The 100 ready-made animations (shared/studio/moves.js): every one starts and ends where it should. npm run check:moves */
import assert from 'node:assert/strict';
import { animatedState, makeClip, newProject } from '@framity/shared/studio/model';
import { splitAt } from '@framity/shared/studio/ops';
import { MOVES, cleanMove, movesAt, plainSlots, setMove } from '@framity/shared/studio/moves';
import { movesToKeyframes } from '@framity/shared/studio/moveKeys';

const addText = (doc, start, duration) => { const c = makeClip('text', { start, duration, trackId: doc.tracks[0].id }); doc.clips.push(c); return c; };
let bad = 0;
const check = (name, fn) => { try { fn(); console.log('ok   ', name); } catch (e) { bad++; console.log('BAD  ', name, '\n     ', e.message); } };
const still = (v) => !v || (Math.abs(v.x) < 1e-3 && Math.abs(v.y) < 1e-3 && Math.abs(v.sx - 1) < 0.02 && Math.abs(v.sy - 1) < 0.02 && Math.abs(((v.r % 360) + 360) % 360) < 0.5 && v.o > 0.999 && !v.blur && !v.cuts && !v.flash && Math.abs(v.rx || 0) < 0.5 && Math.abs(v.ry || 0) < 0.5);
const clip = (moves, duration = 4) => ({ id: 'c', kind: 'text', duration, moves });

check('40 in, 25 loop, 25 out, 10 emphasis, no name twice', () => {
  assert.deepEqual(Object.values(MOVES).map((l) => l.length), [40, 25, 25, 10]);
  for (const l of Object.values(MOVES)) assert.equal(new Set(l.map((m) => m.id)).size, l.length);
});
check('coming in: away at first, there afterwards', () => {
  for (const m of MOVES.in) {
    assert.ok(!still(movesAt(clip({ in: { id: m.id } }), 0.0)), `${m.id} is there at once`);
    assert.ok(still(movesAt(clip({ in: { id: m.id } }), m.dur + 0.001)), `${m.id} is not in its place afterwards`);
    assert.equal(movesAt(clip({ in: { id: m.id, delay: 1 } }), 0.5).o, 0, `${m.id} shows before its delay is over`);
    const near = movesAt(clip({ in: { id: m.id } }), m.dur * 0.9999);
    assert.ok(Math.abs(near.x) < 0.02 && Math.abs(near.y) < 0.02 && Math.abs(near.sx - 1) < 0.03, `${m.id} jumps at its end`);
  }
});
check('leaving: there at first, gone at the end', () => {
  for (const m of MOVES.out) {
    assert.ok(still(movesAt(clip({ out: { id: m.id } }), 4 - m.dur - 0.01)), `${m.id} starts too early`);
    const v = movesAt(clip({ out: { id: m.id } }), 4 - m.dur * 0.02);
    assert.ok(v.o < 0.2 || Math.min(v.sx, v.sy) < 0.12 || Math.abs(v.x) > 0.6 || Math.abs(v.y) > 0.6 || v.cuts || Math.abs(v.rx || v.ry || 0) > 80, `${m.id} is still there`);
    assert.equal(movesAt(clip({ out: { id: m.id } }), 4).o, 0);
  }
});
check('loops go on and never lose the clip; moments end', () => {
  for (const m of MOVES.loop) {
    const seen = new Set();
    for (let t = 0; t < 4; t += 0.037) { const v = movesAt(clip({ loop: { id: m.id } }), t); for (const x of Object.values(v)) assert.ok(typeof x !== 'number' || Number.isFinite(x), m.id); seen.add(JSON.stringify(v)); }
    assert.ok(seen.size > 1, `${m.id} does nothing`);
  }
  for (const m of MOVES.hit) {
    assert.ok(still(movesAt(clip({ hit: { id: m.id, delay: 1 } }), 0.9)) && still(movesAt(clip({ hit: { id: m.id, delay: 1 } }), 1 + m.dur + 0.01)), m.id);
    assert.ok(!still(movesAt(clip({ hit: { id: m.id, delay: 1 } }), 1 + m.dur * 0.3)), `${m.id} does nothing`);
    assert.ok(!still(movesAt(clip({ hit: { id: m.id, delay: 1, every: 0.5 } }), 1 + m.dur * 1.3 + 0.5)), `${m.id} does not come again`);
  }
});
check('a clip that is too short shares its time', () => {
  const c = clip({ in: { id: 'fade', dur: 2 }, out: { id: 'fade', dur: 2 } }, 1);
  assert.ok(movesAt(c, 0.5).o > 0.99);
});
check('only sane settings are kept', () => {
  assert.equal(cleanMove('in', { id: 'nothing' }), null);
  assert.deepEqual(cleanMove('in', { id: 'spin', dur: 99, power: -3, dir: -1, ease: 'x', evil: 1 }), { id: 'spin', dur: 5, power: 0.1, dir: -1 });
  const c = { duration: 3 };
  setMove(c, 'in', { id: 'pop' }); setMove(c, 'in', null);
  assert.ok(!('moves' in c));
});
check('split: in stays left, out goes right, the loop goes on', () => {
  const doc = newProject({}), c = addText(doc, 0, 4);
  c.moves = { in: { id: 'pop' }, out: { id: 'fade' }, loop: { id: 'slowZoom' }, hit: { id: 'punch', delay: 3 } };
  const before = animatedState(c, 2.5).transform.scale;
  splitAt(doc, 2, [c.id]);
  const [a, b] = doc.clips.filter((x) => x.kind === 'text').sort((x, y) => x.start - y.start);
  assert.ok(a.moves.in && !a.moves.out && !b.moves.in && b.moves.out);
  assert.equal(b.moves.hit.delay, 1);
  assert.ok(Math.abs(animatedState(b, 0.5).transform.scale - before) < 1e-6);
});
check('as keyframes it looks the same', () => {
  for (const [slot, id] of [['in', 'pop'], ['in', 'fadeUp'], ['in', 'drop'], ['out', 'fall'], ['loop', 'float'], ['hit', 'tada'], ['in', 'squash']]) {
    const doc = newProject({}), c = addText(doc, 0, 3);
    c.transform.x = 0.1; c.transform.scale = 1.4; c.moves = { [slot]: { id } };
    assert.deepEqual(plainSlots(c), [slot]);
    const at = [3, 10, 24, 51, 75, 87].map((f) => f / 30), was = at.map((t) => animatedState(c, t).transform);
    movesToKeyframes(c);
    assert.ok(!c.moves);
    at.forEach((t, i) => { const now = animatedState(c, t).transform; for (const k of ['x', 'y', 'scale', 'scaleY', 'rotation', 'opacity']) assert.ok(Math.abs(now[k] - was[i][k]) < (k === 'rotation' ? 1 : 0.02), `${id} ${k} at ${t}: ${was[i][k]} -> ${now[k]}`); });
  }
});
console.log(bad ? `\n${bad} wrong` : '\nAll good');
process.exit(bad ? 1 : 0);
