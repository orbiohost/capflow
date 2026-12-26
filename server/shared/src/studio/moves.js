/*
 * Ready-made animations of a whole clip: how it comes in, what it does all the time, how it leaves, and a
 * moment that draws the eye. clip.moves = { in, loop, out, hit }, each { id, dur, power, dir, ease, delay, every }
 * (only id is needed). They sit on top of the clip's own position, size and keyframes, which stay as they are,
 * and are worked out from the clip's length, so trimming keeps them right.
 *
 * movesAt() gives what they do at a moment: x, y (parts of the frame), sx, sy, r (degrees), o (opacity),
 * and for the picture itself: rx, ry (degrees in 3D, with hinge), blur, zoomBlur, glitch, glow, wave, flash, cuts.
 * The editor's preview, the export and the assistants all use this one file.
 */
const TAU = Math.PI * 2, { abs, cos, floor, max, min, pow, sin } = Math;
const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const noise = (n) => { const v = sin(n * 127.1 + 311.7) * 43758.5453; return (v - floor(v)) * 2 - 1; };

const bounceOut = (k) => {
  const n = 7.5625, d = 2.75;
  if (k < 1 / d) return n * k * k;
  if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75;
  if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375;
  return n * (k -= 2.625 / d) * k + 0.984375;
};
const CURVES = {
  smooth: (k) => 1 - pow(1 - k, 3),
  soft: (k) => k * k * (3 - 2 * k),
  sharp: (k) => 1 - pow(1 - k, 5),
  bouncy: (k) => 1 + 2.7 * pow(k - 1, 3) + 1.7 * pow(k - 1, 2),
  even: (k) => k,
  bounce: bounceOut,
  elastic: (k) => (k <= 0 ? 0 : k >= 1 ? 1 : pow(2, -10 * k) * sin((k * 10 - 0.75) * (TAU / 3)) + 1),
};
/** Smoothness, as the user picks it. '' = what suits the animation. */
export const MOVE_EASES = [['', 'Automatic'], ['soft', 'Soft'], ['sharp', 'Snappy'], ['bouncy', 'Bouncy'], ['even', 'Even']];

// ---- the animations ------------------------------------------------------------------------------
// In and out: f(q, s, d, p) with q how far it still is from its place (1 = away, 0 = there, below 0 = past it),
// s the strength, d the direction (1 or -1), p the time gone (0..1). Loops: f(a, s, d, n, k): a the angle of the
// round, n the rounds done, k how much of the clip is over. Moments: f(p, s, d).
const RL = ['Right', 'Left'], TURN = ['Clockwise', 'Anticlockwise'], AXIS = ['Across', 'Down'];
const M = (id, name, f, more = {}) => ({ id, name, f, dur: 0.6, ...more });
const quick = (p, n = 5) => min(1, p * n);

const IN = [
  M('fade', 'Fade', (q) => ({ o: 1 - q })),
  M('fadeUp', 'Fade up', (q, s) => ({ o: 1 - q, y: 0.1 * s * q })),
  M('fadeDown', 'Fade down', (q, s) => ({ o: 1 - q, y: -0.1 * s * q })),
  M('fadeLeft', 'Fade left', (q, s) => ({ o: 1 - q, x: 0.12 * s * q })),
  M('fadeRight', 'Fade right', (q, s) => ({ o: 1 - q, x: -0.12 * s * q })),
  M('slideUp', 'Slide up', (q, s) => ({ y: max(1, s) * q })),
  M('slideDown', 'Slide down', (q, s) => ({ y: -max(1, s) * q })),
  M('slideLeft', 'Slide left', (q, s) => ({ x: max(1, s) * q })),
  M('slideRight', 'Slide right', (q, s) => ({ x: -max(1, s) * q })),
  M('pop', 'Pop', (q, s, d, p) => ({ size: 1 - q * (q < 0 ? s : 1), o: quick(p) }), { ease: 'bouncy', dur: 0.45 }),
  M('softPop', 'Soft pop', (q, s, d, p) => ({ size: 1 - 0.3 * s * q, o: quick(p, 3) }), { ease: 'bouncy', dur: 0.5 }),
  M('bounce', 'Bounce', (q, s, d, p) => ({ size: 1 - min(1, 0.9 * s) * q, o: quick(p) }), { ease: 'bounce', dur: 0.9 }),
  M('drop', 'Drop', (q, s) => ({ y: -max(0.8, s) * q }), { ease: 'bounce', dur: 0.9 }),
  M('elastic', 'Elastic', (q, s, d, p) => ({ size: 1 - q * (q < 0 ? s : 1), o: quick(p) }), { ease: 'elastic', dur: 1.1 }),
  M('zoomIn', 'Zoom in', (q, s) => ({ o: 1 - q, size: 1 - min(0.95, 0.6 * s) * q })),
  M('zoomOut', 'Zoom out', (q, s) => ({ o: 1 - q, size: 1 + 0.6 * s * q })),
  M('zoomBlur', 'Zoom blur', (q, s) => ({ o: 1 - q, size: 1 + 0.8 * s * q, zoomBlur: 45 * s * q })),
  M('spin', 'Spin', (q, s, d, p) => ({ r: -360 * s * d * q, size: 1 - q, o: quick(p, 3) }), { dirs: TURN, dur: 0.8 }),
  M('roll', 'Roll', (q, s, d) => ({ x: -d * q, r: -360 * s * d * q }), { dirs: RL, dur: 0.9 }),
  M('swing', 'Swing', (q, s, d, p) => ({ r: 32 * s * d * pow(1 - p, 1.6) * cos(p * TAU * 1.6), o: quick(p) }), { dirs: TURN, dur: 1.1 }),
  M('flipAcross', 'Flip across', (q, s, d, p) => ({ ry: 90 * d * max(1, s) * q, o: quick(p, 6) }), { dirs: RL, dur: 0.7 }),
  M('flipUp', 'Flip up', (q, s, d, p) => ({ rx: 90 * max(1, s) * q, o: quick(p, 6) }), { dur: 0.7 }),
  M('door', 'Door', (q, s, d, p) => ({ ry: 92 * d * q, hx: -d, o: quick(p, 6) }), { dirs: RL, dur: 0.8 }),
  M('fold', 'Fold', (q, s, d, p) => ({ rx: 92 * d * q, hy: -d, o: quick(p, 6) }), { dirs: ['Down', 'Up'], dur: 0.8 }),
  M('tilt', 'Tilt', (q, s, d) => ({ rx: 32 * s * q, ry: -36 * s * d * q, size: 1 - 0.15 * q, o: 1 - q }), { dirs: RL, dur: 0.8 }),
  M('rise3d', '3D rise', (q, s) => ({ rx: 68 * min(1.2, s) * q, y: 0.2 * s * q, size: 1 - 0.2 * q, o: 1 - q }), { dur: 0.9 }),
  M('push3d', '3D push', (q, s, d) => ({ ry: -58 * min(1.3, s) * d * q, x: -0.35 * s * d * q, size: 1 - 0.45 * q, o: 1 - q }), { dirs: RL, dur: 0.9 }),
  M('blur', 'Blur', (q, s) => ({ blur: 45 * s * q, o: 1 - q })),
  M('focus', 'Focus', (q, s) => ({ blur: 60 * s * q, size: 1 + 0.12 * s * q }), { dur: 0.9 }),
  M('wipeLeft', 'Wipe left', (q) => ({ cut: ['left', 1 - q] })),
  M('wipeUp', 'Wipe up', (q) => ({ cut: ['up', 1 - q] })),
  M('circleOpen', 'Circle open', (q) => ({ cut: ['circle', 1 - q] }), { dur: 0.8 }),
  M('splitOpen', 'Split open', (q, s, d) => ({ cut: [d > 0 ? 'splitX' : 'splitY', 1 - q] }), { dirs: AXIS, dur: 0.7 }),
  M('blinds', 'Blinds', (q, s, d) => ({ cut: [d > 0 ? 'blindsX' : 'blindsY', 1 - q] }), { dirs: AXIS, dur: 0.8 }),
  M('stretch', 'Stretch', (q, s, d) => { const a = 1 + 2 * s * q, b = max(0.02, 1 - 0.85 * q); return { sx: d > 0 ? a : b, sy: d > 0 ? b : a, o: 1 - q }; }, { dirs: AXIS }),
  M('squash', 'Squash', (q, s, d, p) => ({ sx: 1 + 0.45 * s * q, sy: max(0.02, 1 - q), o: quick(p) }), { ease: 'elastic', dur: 0.9 }),
  M('glitch', 'Glitch', (q, s, d, p) => ({ glitch: 90 * s * (1 - p), x: 0.02 * s * (1 - p) * noise(floor(p * 14)), o: p < 0.5 && noise(floor(p * 18) + 5) > 0.35 ? 0.2 : quick(p, 6) }), { dur: 0.5 }),
  M('flash', 'Flash', (q, s, d, p) => ({ flash: min(1, s) * (1 - p), size: 1 + 0.08 * s * q, o: quick(p, 6) }), { dur: 0.4 }),
  M('shakeIn', 'Shake in', (q, s, d, p) => ({ x: 0.03 * s * (1 - p) * noise(floor(p * 16)), y: 0.02 * s * (1 - p) * noise(floor(p * 16) + 40), r: 4 * s * (1 - p) * noise(floor(p * 16) + 80), o: quick(p) }), { dur: 0.5 }),
  M('stamp', 'Stamp', (q, s, d, p) => { const a = min(1, p / 0.45), b = max(0, (p - 0.45) / 0.55); return { size: 1 + 1.6 * s * (1 - a * a) - (b ? 0.07 * sin(b * TAU / 2) * (1 - b) : 0), r: -12 * s * (1 - a), o: quick(p, 6) }; }, { dur: 0.5 }),
];

const OUT = [
  M('fade', 'Fade', (q) => ({ o: 1 - q })),
  M('fadeUp', 'Fade up', (q, s) => ({ o: 1 - q, y: -0.1 * s * q })),
  M('fadeDown', 'Fade down', (q, s) => ({ o: 1 - q, y: 0.1 * s * q })),
  M('slideUp', 'Slide up', (q, s) => ({ y: -max(1, s) * q })),
  M('slideDown', 'Slide down', (q, s) => ({ y: max(1, s) * q })),
  M('slideLeft', 'Slide left', (q, s) => ({ x: -max(1, s) * q })),
  M('slideRight', 'Slide right', (q, s) => ({ x: max(1, s) * q })),
  M('shrink', 'Shrink', (q, s, d, p) => ({ size: max(0.001, 1 - q), o: quick(p) })),
  M('popOut', 'Pop out', (q, s, d, p) => ({ size: max(0.001, 1 - q * (q < 0 ? s : 1)), o: quick(p) }), { ease: 'bouncy', dur: 0.4 }),
  M('zoomThrough', 'Zoom through', (q, s) => ({ size: 1 + 2.2 * s * q, o: 1 - q })),
  M('zoomBlur', 'Zoom blur', (q, s) => ({ o: 1 - q, size: 1 + 0.8 * s * q, zoomBlur: 45 * s * q })),
  M('spinOut', 'Spin out', (q, s, d, p) => ({ r: 360 * s * d * q, size: max(0.001, 1 - q), o: quick(p, 3) }), { dirs: TURN, dur: 0.8 }),
  M('rollAway', 'Roll away', (q, s, d) => ({ x: d * q, r: 360 * s * d * q }), { dirs: RL, dur: 0.9 }),
  M('flipAcross', 'Flip across', (q, s, d, p) => ({ ry: -90 * d * q, o: quick(p, 6) }), { dirs: RL }),
  M('flipUp', 'Flip up', (q, s, d, p) => ({ rx: -90 * q, o: quick(p, 6) })),
  M('fold', 'Fold', (q, s, d, p) => ({ rx: 92 * d * q, hy: -d, o: quick(p, 6) }), { dirs: ['Up', 'Down'], dur: 0.7 }),
  M('fall', 'Fall', (q, s, d) => ({ y: 1.2 * q, r: 38 * s * d * q }), { dirs: TURN, dur: 0.8 }),
  M('flyAway', 'Fly away', (q, s, d) => ({ x: 0.9 * d * q, y: -0.8 * q, r: 24 * s * d * q, size: max(0.001, 1 - 0.7 * q) }), { dirs: RL, dur: 0.8 }),
  M('blur', 'Blur', (q, s) => ({ blur: 45 * s * q, o: 1 - q })),
  M('wipeLeft', 'Wipe left', (q) => ({ cut: ['right', 1 - q] })),
  M('wipeUp', 'Wipe up', (q) => ({ cut: ['down', 1 - q] })),
  M('circleClose', 'Circle close', (q) => ({ cut: ['circle', 1 - q] }), { dur: 0.8 }),
  M('squash', 'Squash', (q, s, d, p) => ({ sx: 1 + 0.6 * s * q, sy: max(0.02, 1 - q), o: quick(p) }), { dur: 0.4 }),
  M('glitch', 'Glitch', IN.find((m) => m.id === 'glitch').f, { dur: 0.5 }),
  M('flash', 'Flash', IN.find((m) => m.id === 'flash').f, { dur: 0.4 }),
];

const beat = (n) => { const p = n - floor(n); const one = (at) => (p > at && p < at + 0.18 ? sin(((p - at) / 0.18) * Math.PI) : 0); return one(0) + 0.7 * one(0.24); };
const LOOP = [
  M('float', 'Float', (a, s) => ({ y: -0.018 * s * sin(a), r: 1.2 * s * sin(a * 0.5) }), { dur: 3 }),
  M('drift', 'Drift', (a, s) => ({ x: 0.022 * s * sin(a), y: 0.014 * s * sin(a * 0.7) }), { dur: 6 }),
  M('sway', 'Sway', (a, s) => ({ r: 3.5 * s * sin(a), x: 0.008 * s * sin(a) }), { dur: 3 }),
  M('pulse', 'Pulse', (a, s) => ({ size: 1 + 0.035 * s * (1 - cos(a)) }), { dur: 1 }),
  M('heartbeat', 'Heartbeat', (a, s, d, n) => ({ size: 1 + 0.12 * s * beat(n) }), { dur: 1.1 }),
  M('breathe', 'Breathe', (a, s) => ({ size: 1 + 0.02 * s * (1 - cos(a)), o: 1 - 0.08 * s * (1 - cos(a)) }), { dur: 4 }),
  M('wiggle', 'Wiggle', (a, s) => ({ r: 6 * s * sin(a) }), { dur: 0.45 }),
  M('jitter', 'Jitter', (a, s, d, n) => ({ x: 0.003 * s * noise(floor(n * 2)), y: 0.003 * s * noise(floor(n * 2) + 40), r: 0.8 * s * noise(floor(n * 2) + 80) }), { dur: 0.25 }),
  M('shake', 'Shake', (a, s, d, n) => ({ x: 0.012 * s * noise(floor(n * 2)), y: 0.009 * s * noise(floor(n * 2) + 40), r: 2 * s * noise(floor(n * 2) + 80) }), { dur: 0.1 }),
  M('swing', 'Swing', (a, s) => ({ r: 13 * s * sin(a) }), { dur: 1.8 }),
  M('spin', 'Spin', (a, s, d, n) => ({ r: 360 * d * n }), { dur: 2, dirs: TURN, plain: true }),
  M('slowSpin', 'Slow spin', (a, s, d, n) => ({ r: 360 * d * n }), { dur: 14, dirs: TURN, plain: true }),
  M('bounce', 'Bounce', (a, s) => ({ y: -0.045 * s * abs(sin(a / 2)) }), { dur: 0.7 }),
  M('hop', 'Hop', (a, s, d, n) => { const p = (n - floor(n)) / 0.5, up = p < 1 ? 4 * p * (1 - p) : 0, land = p >= 1 && p < 1.3 ? sin(((p - 1) / 0.3) * Math.PI) : 0; return { y: -0.06 * s * up, sx: 1 + 0.08 * s * land, sy: 1 - 0.1 * s * land }; }, { dur: 1.2 }),
  M('jelly', 'Jelly', (a, s) => ({ sx: 1 + 0.05 * s * sin(a), sy: 1 - 0.05 * s * sin(a) }), { dur: 0.8 }),
  M('tilt', 'Tilt', (a, s) => ({ rx: 11 * s * sin(a), ry: 13 * s * sin(a * 0.5) }), { dur: 3 }),
  M('turn3d', '3D turn', (a, s, d, n) => ({ ry: 360 * d * n }), { dur: 4, dirs: RL, plain: true }),
  M('rock3d', '3D rock', (a, s) => ({ ry: 26 * s * sin(a) }), { dur: 3 }),
  M('orbit', 'Orbit', (a, s, d, n, k, W, H) => ({ x: ((0.03 * s * min(W, H)) / W) * sin(a) * d, y: ((0.03 * s * min(W, H)) / H) * (1 - cos(a)) }), { dur: 3, dirs: TURN }),
  M('slowZoom', 'Slow zoom', (a, s, d, n, k) => ({ size: 1 + 0.18 * s * (d > 0 ? k : 1 - k) }), { whole: true, dirs: ['In', 'Out'] }),
  M('pan', 'Pan', (a, s, d, n, k) => ({ x: 0.05 * s * d * (2 * k - 1), size: 1 + 0.11 * s }), { whole: true, dirs: RL }),
  M('flicker', 'Flicker', (a, s, d, n) => ({ o: 1 - 0.55 * min(1.6, s) * max(0, noise(floor(n * 6))) }), { dur: 0.6 }),
  M('blink', 'Blink', (a, s, d, n) => ({ o: n - floor(n) < 0.6 ? 1 : max(0, 1 - s) }), { dur: 1 }),
  M('glowPulse', 'Glow pulse', (a, s) => ({ glow: 0.9 * s * (1 - cos(a)) }), { dur: 1.6 }),
  M('wave', 'Wave', (a, s) => ({ wave: 9 * s, phase: (a * 360) / TAU }), { dur: 1.4 }),
];

const HIT = [
  M('punch', 'Punch', (p, s) => ({ size: 1 + 0.28 * s * (p < 0.25 ? CURVES.smooth(p / 0.25) : 1 - CURVES.soft((p - 0.25) / 0.75)) }), { dur: 0.45 }),
  M('tada', 'Tada', (p, s) => { const e = sin(p * Math.PI); return { size: 1 + 0.12 * s * min(1, e * 2), r: 5 * s * min(1, e * 2) * sin(p * TAU * 4) }; }, { dur: 0.9 }),
  M('jump', 'Jump', (p, s) => ({ y: -0.09 * s * (p < 0.6 ? 4 * (p / 0.6) * (1 - p / 0.6) : 0.25 * 4 * ((p - 0.6) / 0.4) * (1 - (p - 0.6) / 0.4)) }), { dur: 0.7 }),
  M('shake', 'Shake', (p, s) => ({ x: 0.022 * s * (1 - p) * sin(p * TAU * 6), r: 2 * s * (1 - p) * sin(p * TAU * 5) }), { dur: 0.5 }),
  M('flash', 'Flash', (p, s) => ({ flash: min(1, 0.9 * s) * sin(min(1, p * 1.4) * Math.PI) }), { dur: 0.35 }),
  M('wobble', 'Wobble', (p, s) => ({ x: 0.03 * s * (1 - p) * sin(p * TAU * 2.5), r: 7 * s * (1 - p) * sin(p * TAU * 2.5) }), { dur: 0.9 }),
  M('rubberBand', 'Rubber band', (p, s) => { const w = (1 - p) * sin(p * TAU * 2.5); return { sx: 1 + 0.28 * s * w, sy: 1 - 0.22 * s * w }; }, { dur: 0.9 }),
  M('spinOnce', 'Spin once', (p, s, d) => ({ r: 360 * d * CURVES.soft(p) }), { dur: 0.8, dirs: TURN, plain: true }),
  M('nod', 'Nod', (p, s) => ({ rx: 30 * s * (1 - p) * sin(p * TAU * 2) }), { dur: 0.9 }),
  M('spotZoom', 'Spotlight zoom', (p, s) => ({ size: 1 + 0.35 * s * (p < 0.25 ? CURVES.soft(p / 0.25) : p > 0.75 ? 1 - CURVES.soft((p - 0.75) / 0.25) : 1) }), { dur: 1.6 }),
];

/** slot -> its animations, in the order they are shown. */
export const MOVES = { in: IN, loop: LOOP, out: OUT, hit: HIT };
export const MOVE_SLOTS = [['in', 'In'], ['loop', 'Loop'], ['out', 'Out'], ['hit', 'Emphasis']];
const BY = Object.fromEntries(Object.entries(MOVES).map(([slot, list]) => [slot, new Map(list.map((m) => [m.id, m]))]));
export const moveOf = (slot, id) => BY[slot]?.get(id) || null;

/** Which clips can have them: everything with a picture of its own. */
export const canMove = (clip) => !!clip && !['audio', 'null', 'camera', 'light', 'adjustment', 'model'].includes(clip.kind);
export const hasMoves = (clip) => !!clip?.moves && Object.keys(MOVES).some((s) => clip.moves[s]?.id);

/** Limits of the settings: [min, max]. */
export const MOVE_LIMITS = { dur: [0.1, 5], loopDur: [0.1, 20], power: [0.1, 2], delay: [0, 60], every: [0, 30] };

/** A move as it is kept, checked: only known names and sane numbers; null for none. */
export function cleanMove(slot, m) {
  const def = moveOf(slot, m?.id);
  if (!def) return null;
  const out = { id: def.id }, num = (k, [lo, hi], dflt) => { if (Number.isFinite(m[k]) && m[k] !== dflt) out[k] = clamp(m[k], lo, hi); };
  num('dur', slot === 'loop' ? MOVE_LIMITS.loopDur : MOVE_LIMITS.dur, def.dur);
  num('power', MOVE_LIMITS.power, 1);
  num('delay', MOVE_LIMITS.delay, 0);
  if (slot === 'hit') num('every', MOVE_LIMITS.every, 0);
  if (slot === 'loop') { num('t0', [0, 1e5], 0); num('len', [0, 1e5], 0); }
  if (def.dirs && m.dir === -1) out.dir = -1;
  if (slot !== 'loop' && slot !== 'hit' && MOVE_EASES.some(([id]) => id && id === m.ease)) out.ease = m.ease;
  return out;
}

/** Put a move on a clip (a draft), or take it off with null. */
export function setMove(clip, slot, move) {
  const next = move ? cleanMove(slot, move) : null;
  const moves = { ...clip.moves };
  if (next) moves[slot] = next; else delete moves[slot];
  if (Object.keys(moves).length) clip.moves = moves; else delete clip.moves;
  return next;
}

/** Where in and out play inside the clip: { in: [from, to], out: [from, to] }; they share a clip that is too short. */
export function moveTimes(clip) {
  const D = max(0.01, clip.duration), m = clip.moves || {}, len = (slot) => { const d = moveOf(slot, m[slot]?.id); return d ? m[slot].dur ?? d.dur : 0; };
  const waitIn = m.in ? min(m.in.delay || 0, D * 0.8) : 0, waitOut = m.out ? min(m.out.delay || 0, D * 0.8) : 0;
  const room = max(0.05, D - waitIn - waitOut), a = len('in'), b = len('out'), k = a + b > room ? room / (a + b) : 1;
  return { in: [waitIn, waitIn + a * k], out: [D - waitOut - b * k, D - waitOut] };
}

const add = (into, v) => {
  if (!v) return;
  for (const k of ['x', 'y', 'r', 'rx', 'ry', 'blur', 'zoomBlur', 'glitch', 'glow', 'wave', 'flash']) if (v[k]) into[k] = (into[k] || 0) + v[k];
  if (v.size !== undefined) { into.sx *= v.size; into.sy *= v.size; }
  if (v.sx !== undefined) into.sx *= v.sx;
  if (v.sy !== undefined) into.sy *= v.sy;
  if (v.o !== undefined) into.o *= clamp(v.o);
  if (v.hx) into.hx = v.hx;
  if (v.hy) into.hy = v.hy;
  if (v.phase !== undefined) into.phase = v.phase;
  if (v.cut && v.cut[1] < 0.9999) (into.cuts ||= []).push([v.cut[0], clamp(v.cut[1])]);
};

/** What the clip's animations do at clip-local time lt, or null when they do nothing. only: some of the slots. */
export function movesAt(clip, lt, { only = null, W = 1920, H = 1080 } = {}) {
  const m = clip.moves;
  if (!m) return null;
  if (clip.movesTime !== undefined) lt = clip.movesTime; // tried on the canvas while the playhead stands still
  const use = (slot) => (!only || only.includes(slot)) && m[slot] && moveOf(slot, m[slot].id);
  const out = { x: 0, y: 0, sx: 1, sy: 1, r: 0, o: 1 };
  const times = m.in || m.out ? moveTimes(clip) : null;
  for (const slot of ['in', 'out']) {
    const def = use(slot);
    if (!def) continue;
    const [from, to] = times[slot], set = m[slot];
    const p = slot === 'in' ? (lt - from) / max(1e-6, to - from) : (to - lt) / max(1e-6, to - from);
    if (p >= 1) continue;
    if (p < 0 || (p <= 0 && slot === 'out')) { out.o = 0; continue; } // not here yet, or gone
    const k = CURVES[set.ease || def.ease || 'smooth'](clamp(p));
    add(out, def.f(1 - k, set.power ?? 1, set.dir || 1, clamp(p)));
  }
  let def = use('loop');
  if (def) {
    // (t0, len: the second half of a clip that was split goes on where the first one stops)
    const set = m.loop, at = lt + (set.t0 || 0), wait = set.delay || 0, n = max(0, at - wait) / (set.dur ?? def.dur);
    if (at >= wait) add(out, def.f(n * TAU, set.power ?? 1, set.dir || 1, n, clamp(at / max(0.01, set.len || clip.duration)), W, H));
  }
  def = use('hit');
  if (def) {
    const set = m.hit, dur = set.dur ?? def.dur, t = lt - (set.delay || 0), round = set.every > 0 ? dur + set.every : Infinity;
    const p = (round === Infinity ? t : t % round) / dur;
    if (t >= 0 && p < 1) add(out, def.f(p, set.power ?? 1, set.dir || 1));
  }
  return out;
}

/** Does it do more than move, resize, turn and fade (then the picture itself is drawn again)? */
export const movesPicture = (v) => !!v && !!(v.rx || v.ry || v.blur > 0.05 || v.zoomBlur > 0.05 || v.glitch > 0.5 || v.glow > 0.01 || v.wave || v.flash > 0.004 || v.cuts);
/** The moves of a clip that keyframes can do just as well. */
export const plainSlots = (clip) => Object.keys(MOVES).filter((slot) => {
  const set = clip.moves?.[slot], def = set && moveOf(slot, set.id);
  if (!def) return false;
  for (let i = 0; i <= 12; i++) {
    const v = { x: 0, y: 0, sx: 1, sy: 1, r: 0, o: 1 }, p = i / 12;
    add(v, slot === 'loop' ? def.f(p * TAU, 1, 1, p, p, 1920, 1080) : slot === 'hit' ? def.f(p, 1, 1) : def.f(1 - p, 1, 1, p));
    if (movesPicture(v)) return false;
  }
  return true;
});

// ---- as keyframes ------------------------------------------------------------------------------
/** Leave out the points a straight line passes anyway. */
function thin(list, tol) {
  if (list.length < 3) return list;
  const keep = new Set([0, list.length - 1]), stack = [[0, list.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const k = (list[i].t - list[a].t) / (list[b].t - list[a].t), off = abs(list[i].v - (list[a].v + (list[b].v - list[a].v) * k));
      if (off > worst) { worst = off; at = i; }
    }
    if (worst > tol) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  return list.filter((_, i) => keep.has(i));
}
export const BAKE_KEYS = { x: 0.0008, y: 0.0008, scale: 0.002, scaleY: 0.002, rotation: 0.15, opacity: 0.006 };
/**
 * The clip's motion with `slots` worked in, as straight keyframes: { x: [{ t, v, ease }], ... } for what changes.
 * state(t): the clip's own { x, y, scale, scaleY, rotation, opacity } at t, without its moves.
 */
export function bakeMoves(clip, slots, state, { fps = 30, W = 1920, H = 1080 } = {}) {
  const step = max(1 / fps, clip.duration / 1500), n = max(1, Math.ceil(clip.duration / step)), lists = Object.fromEntries(Object.keys(BAKE_KEYS).map((k) => [k, []])), moved = new Set();
  for (let i = 0; i <= n; i++) {
    const t = min(clip.duration, i * step), was = state(t), v = movesAt(clip, t, { only: slots, W, H });
    const now = withMoves({ ...was }, v);
    for (const k of Object.keys(BAKE_KEYS)) {
      if (abs(now[k] - was[k]) > 1e-6) moved.add(k);
      lists[k].push({ t: Math.round(t * 1e4) / 1e4, v: Math.round(now[k] * 1e5) / 1e5, ease: 'linear' });
    }
  }
  if (moved.has('scale') || moved.has('scaleY')) { moved.add('scale'); moved.add('scaleY'); }
  return Object.fromEntries([...moved].map((k) => [k, thin(lists[k], BAKE_KEYS[k])]));
}

/** The clip's transform with a moment of its animations on top. */
export function withMoves(tr, v) {
  if (!v) return tr;
  tr.x += v.x; tr.y += v.y; tr.scale *= v.sx; tr.scaleY *= v.sy; tr.rotation += v.r; tr.opacity *= v.o;
  return tr;
}
