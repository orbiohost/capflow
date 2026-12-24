/*
 * How every built-in sound effect is made: id (soundEffects.js) -> a function that builds it with the
 * kit (sfxKit.js). Its length comes from soundEffects.js; loudness is set afterwards (loudnessMeter.js).
 */
import { RATE, makeSfxKit } from './sfxKit.js';
import { SOUND_EFFECTS } from './soundEffects.js';

// ---- parts used by several sounds ----------------------------------------------------------------

/** Moving air: a band of noise that sweeps, with a lighter layer above it. */
function air(k, { at = 0, d, top = 0.5, f, q = 1.1, gain = 1, pan = 0, up = 2.4, down = 1.8, colour = 'pink', hiss = 0.35 }) {
  k.add(k.swell(k.filt(k.noise(d, colour), 'band', f, q), top, up, down), at, gain, pan);
  if (hiss) k.add(k.swell(k.filt(k.noise(d), 'band', f.map((x) => Math.min(15000, x * 2.6)), 0.8), top, up * 1.3, down * 1.3), at, gain * hiss * 0.4, pan);
}
/** A low drum: the pitch falls fast, then stays. */
function kick(k, { at = 0, d = 0.8, from = 180, to = 45, gain = 1, dirt = 1.5 }) {
  k.add(k.drive(k.hit(k.osc(d, (p) => to + (from - to) * Math.exp(-p * d * 28)), 0.001, 0.8), dirt), at, gain);
}
const thump = (k, at, d, f, gain, pan = 0) => k.add(k.hit(k.filt(k.noise(d, 'pink'), 'low', f), 0.001), at, gain, pan);
/** A short click with a body: a switch, a key. */
function tick(k, { at = 0, f = 2600, body = 420, gain = 1, pan = 0, d = 0.03 }) {
  k.add(k.hit(k.filt(k.noise(d), 'band', f, 1.6), 0.0003), at, gain, pan);
  k.add(k.hit(k.osc(d * 1.6, [body * 1.3, body]), 0.0005), at, gain * 0.35, pan);
}
/** One key of a keyboard: down, the bottom, and a quieter way up. */
function key(k, at, gain = 1, big = false) {
  const pan = k.between(-0.35, 0.35), low = big ? 0.72 : 1;
  tick(k, { at, f: k.between(2300, 3600) * low, body: k.between(280, 420) * low, gain, pan, d: 0.022 });
  thump(k, at + 0.004, 0.045, 620 * low, gain * 1.1, pan);
  tick(k, { at: at + k.between(0.055, 0.085), f: k.between(3000, 4400) * low, body: 520, gain: gain * 0.28, pan, d: 0.014 });
}
/** A soft electric bell: the sound of modern apps. */
const bell = (k, note, at, { d = 0.9, gain = 0.5, pan = 0, index = 1.6, ratio = 3.5 } = {}) => {
  const f = k.midi(note);
  k.add(k.hit(k.osc(d, f, 'sine', { fm: { ratio, index: (p) => index * Math.exp(-p * 9) } }), 0.002), at, gain, pan);
  k.add(k.hit(k.osc(d * 0.6, f * 2.001), 0.002), at, gain * 0.18, pan);
};
/** A soft wooden bar (marimba): friendly, never sharp. */
const wood = (k, note, at, { d = 0.5, gain = 0.6, pan = 0 } = {}) => {
  const f = k.midi(note);
  k.add(k.ring([[f, 1, d], [f * 3.93, 0.22, d * 0.3], [f * 9.2, 0.06, d * 0.12]], 0.0015), at, gain, pan);
};
/** A held chord of slightly mistuned saws behind a filter. */
function pad(k, notes, { at = 0, d, gain = 0.2, f = [600, 3000], top = 0.5, up = 1.5, down = 1.5, wave = 'saw' }) {
  notes.forEach((n, i) => {
    for (const [cents, side] of [[-7, -0.7], [6, 0.7]]) {
      k.add(k.swell(k.filt(k.osc(d, k.midi(n + cents / 100), wave), 'low', f, 0.8), top, up, down), at, gain / Math.sqrt(notes.length), side * (i % 2 ? 1 : 0.6));
    }
  });
}
function sparkles(k, { at = 0, d, count, low = 84, high = 108, gain = 0.25, rise = false, scale = [0, 2, 4, 7, 9] }) {
  for (let i = 0; i < count; i++) {
    const p = i / count, span = high - low;
    const n = low + (rise ? p * span * 0.8 + k.random() * span * 0.2 : k.random() * span);
    const tuned = Math.floor(n / 12) * 12 + scale[Math.floor(k.random() * scale.length)];
    bell(k, tuned, at + (p + k.random() / count) * d, { d: k.between(0.35, 0.8), gain: gain * k.between(0.4, 1), pan: k.between(-0.9, 0.9), index: 0.9, ratio: 2.76 });
  }
}
/** Brushed metal: many notes that do not fit together. */
const cymbal = (k, d, low = 3000) => {
  const x = k.noise(d);
  for (const f of [317, 461, 551, 743, 967, 1187]) {
    const y = k.osc(d, f * 3.1, 'square');
    for (let i = 0; i < x.length; i++) x[i] += y[i] * 0.22;
  }
  return k.filt(x, 'high', low);
};
const clapAt = (k, at, gain, pan = 0, f = 1300) => {
  for (const o of [0, 0.009, 0.019]) k.add(k.hit(k.filt(k.noise(0.018), 'band', f, 1.1), 0.0004), at + o, gain * 0.7, pan);
  k.add(k.hit(k.filt(k.noise(0.16), 'band', f * 0.95, 1), 0.0005), at + 0.027, gain, pan);
};

// ---- the sounds ------------------------------------------------------------------------------------

export const SOUNDS = {
  // whooshes
  whoosh: (k) => { air(k, { d: 1.1, top: 0.55, f: [220, 900, 3800], pan: [-0.6, 0.6] }); air(k, { d: 1.1, top: 0.5, f: [90, 260, 180], q: 0.8, gain: 0.7, hiss: 0 }); k.room(0.12, 0.6); },
  swoosh: (k) => { air(k, { d: 0.9, top: 0.32, f: [4800, 1500, 240], pan: [0.6, -0.6] }); k.room(0.12, 0.6); },
  whooshSoft: (k) => { air(k, { d: 0.95, top: 0.48, f: [300, 1100, 700], q: 0.7, up: 2, down: 2.2, hiss: 0.15, pan: [-0.35, 0.35] }); k.room(0.1, 0.5, 3000); },
  whooshFast: (k) => { air(k, { d: 0.42, top: 0.5, f: [500, 2600, 5200], pan: [-0.8, 0.8], up: 3 }); air(k, { d: 0.4, top: 0.5, f: [140, 420, 300], q: 0.8, gain: 0.6, hiss: 0 }); },
  whooshDeep: (k) => {
    air(k, { d: 1.5, top: 0.45, f: [60, 240, 90], q: 0.9, gain: 1.3, hiss: 0, colour: 'brown', pan: [-0.4, 0.4] });
    air(k, { d: 1.4, top: 0.45, f: [180, 800, 300], gain: 0.6, hiss: 0.1, pan: [-0.7, 0.7] });
    k.add(k.swell(k.osc(1.4, [48, 70, 42]), 0.45, 2, 2), 0, 0.5);
    k.room(0.2, 1, 2500);
  },
  whooshLong: (k) => { air(k, { d: 2.3, top: 0.55, f: [200, 700, 2400, 900], q: 1.3, pan: [-1, 1], up: 2.8, down: 2.4 }); air(k, { d: 2.2, top: 0.5, f: [80, 220, 100], q: 0.8, gain: 0.7, hiss: 0, pan: [-0.5, 0.5] }); k.room(0.15, 0.9); },
  whooshDouble: (k) => { air(k, { d: 0.45, top: 0.5, f: [400, 1900, 2900], pan: [-0.9, 0.3], up: 3 }); air(k, { at: 0.38, d: 0.55, top: 0.45, f: [700, 3200, 900], pan: [0.9, -0.4], up: 3, gain: 1.15 }); k.room(0.1, 0.5); },
  whip: (k) => {
    air(k, { d: 0.26, top: 0.85, f: [500, 1600, 6500], up: 4, down: 0.8, q: 1.6, pan: [-0.7, 0.4] });
    k.add(k.hit(k.filt(k.noise(0.07), 'high', 2200), 0.0004), 0.215, 1.1, 0.3);
    k.add(k.hit(k.filt(k.noise(0.12, 'pink'), 'band', [1800, 700], 1), 0.001), 0.22, 0.5, 0.3);
    k.room(0.15, 0.5);
  },
  spin: (k) => {
    for (const [i, at] of [0, 0.19, 0.39, 0.63, 0.9].entries()) air(k, { at, d: 0.3 + i * 0.03, top: 0.5, f: [500 - i * 50, 2200 - i * 260, 600 - i * 60], pan: i % 2 ? [0.9, -0.9] : [-0.9, 0.9], gain: 1 - i * 0.17, up: 2 });
    k.room(0.12, 0.6);
  },
  flyby: (k) => {
    const bend = (hi, lo) => (p) => lo + (hi - lo) / (1 + Math.exp((p - 0.5) * 16));
    for (const [f, g] of [[210, 0.5], [317, 0.35], [424, 0.2]]) k.add(k.swell(k.filt(k.osc(1.75, bend(f, f * 0.62), 'saw'), 'low', [500, 2600, 500]), 0.5, 3.5, 3), 0, g * 0.6, [-1, 1]);
    air(k, { d: 1.75, top: 0.5, f: [500, 2600, 400], up: 4, down: 3, gain: 1.1, pan: [-1, 1] });
    k.room(0.14, 0.8);
  },
  suckIn: (k) => { k.add(k.reverse(k.hit(k.filt(k.noise(0.82, 'pink'), 'band', [3600, 300], 0.9), 0.002, 0.9)), 0, 1.2); k.add(k.reverse(k.hit(k.osc(0.8, [260, 70], 'triangle'), 0.002)), 0.02, 0.35); },
  zoomIn: (k) => { air(k, { d: 0.75, top: 0.72, f: [250, 900, 4200], up: 2, down: 1.2 }); k.add(k.swell(k.filt(k.osc(0.72, [110, 460], 'saw'), 'low', [300, 2400]), 0.75, 2, 1.2), 0, 0.22); k.room(0.1, 0.5); },
  zoomOut: (k) => { air(k, { d: 0.75, top: 0.2, f: [4200, 1000, 220], up: 1.5, down: 1.8 }); k.add(k.swell(k.filt(k.osc(0.74, [460, 95], 'saw'), 'low', [2400, 250]), 0.18, 1.2, 2), 0, 0.22); k.room(0.1, 0.5); },

  // hits
  boom: (k) => { kick(k, { d: 1.9, from: 150, to: 38, dirt: 2 }); thump(k, 0, 0.7, [900, 90], 1); k.add(k.hit(k.filt(k.noise(0.05), 'band', 1800, 0.8), 0.0005), 0, 0.35); k.room(0.25, 1.6, 1800); },
  cinematicHit: (k) => {
    kick(k, { d: 2.4, from: 120, to: 32, dirt: 3 });
    thump(k, 0, 1.2, [3600, 160], 2.6);
    for (const f of [58, 87, 116.5, 175]) k.add(k.hit(k.filt(k.osc(2.2, f, 'saw'), 'low', [2600, 200]), 0.004), 0, 0.5, f % 2 ? -0.5 : 0.5);
    k.add(k.hit(cymbal(k, 1.6, 5000), 0.002), 0, 0.3);
    k.room(0.45, 2.6, 2600);
  },
  metalHit: (k) => {
    k.add(k.ring([[187, 0.9, 1.9], [312, 0.7, 1.7], [521, 0.8, 1.4], [743, 0.5, 1.2], [1139, 0.5, 0.9], [1753, 0.35, 0.7], [2617, 0.25, 0.45], [3911, 0.15, 0.3]]), 0, 0.5);
    k.add(k.hit(k.filt(k.noise(0.08), 'high', 1500), 0.0004), 0, 0.8);
    kick(k, { d: 0.6, from: 160, to: 55, gain: 0.8 });
    k.room(0.3, 1.8, 5000);
  },
  subDrop: (k) => { k.add(k.drive(k.hit(k.osc(1.95, [130, 62, 34, 26]), 0.004, 1.3), 2.2), 0, 1); thump(k, 0, 0.12, 900, 0.6); },
  punch: (k) => { kick(k, { d: 0.3, from: 260, to: 62, dirt: 3 }); k.add(k.drive(k.hit(k.filt(k.noise(0.12), 'band', [1700, 500], 0.8), 0.0005), 2), 0, 0.9); k.room(0.08, 0.35, 2500); },
  slam: (k) => {
    kick(k, { d: 0.7, from: 200, to: 48, dirt: 3 });
    k.add(k.hit(k.filt(k.noise(0.35, 'pink'), 'low', [3500, 250]), 0.0006), 0, 1.5);
    k.add(k.ring([[143, 0.7, 0.5], [271, 0.5, 0.35], [402, 0.4, 0.25], [655, 0.25, 0.15]]), 0.004, 0.5);
    k.room(0.3, 0.9, 2600);
  },
  thud: (k) => { kick(k, { d: 0.4, from: 130, to: 58, dirt: 1.3 }); thump(k, 0, 0.12, 500, 0.9); k.room(0.06, 0.3, 1500); },
  braam: (k) => {
    for (const [f, side] of [[41.2, 0], [41.5, -0.7], [82.1, 0.7], [82.7, -0.4], [123.4, 0.4], [164.9, 0]]) {
      k.add(k.drive(k.vol(k.filt(k.osc(3, [f * 1.012, f, f * 0.99], 'saw'), 'low', [250, 2600, 1300, 500, 200], 1.3), [0.02, 1, 0.8, 0.45, 0.12, 0.002]), 2.4), 0, 0.3, side);
    }
    kick(k, { d: 1.4, from: 110, to: 34, gain: 0.8 });
    k.room(0.35, 2.2, 2200);
  },
  stomp: (k) => { kick(k, { d: 0.4, from: 150, to: 52, dirt: 2 }); thump(k, 0, 0.16, [1500, 300], 1.4); thump(k, 0.035, 0.1, 900, 0.6, 0.3); k.room(0.28, 0.6, 2200); },
  glassBreak: (k) => {
    k.add(k.hit(k.filt(k.noise(0.12), 'high', 2500), 0.0003), 0, 1);
    for (let i = 0; i < 46; i++) {
      const at = i < 14 ? k.random() * 0.05 : 0.04 + k.random() ** 1.8 * 1.05, f = k.between(1900, 8200), d = k.between(0.05, 0.3);
      k.add(k.ring([[f, 1, d], [f * 1.47, 0.6, d * 0.7], [f * 2.09, 0.35, d * 0.5]], 0.0004), at, k.between(0.08, 0.32) * (1 - at * 0.6), k.between(-0.8, 0.8));
    }
    k.room(0.14, 0.7, 8000);
  },

  // risers
  riser: (k) => { air(k, { d: 3.12, top: 0.975, f: [180, 900, 6500], q: 1.8, up: 2, down: 1 }); for (const c of [1, 1.006]) k.add(k.swell(k.filt(k.osc(3.1, [98 * c, 784 * c], 'saw'), 'low', [300, 5000]), 0.98, 2.2, 1), 0, 0.2, c > 1 ? 0.6 : -0.6); k.room(0.12, 0.5); },
  riserShort: (k) => { air(k, { d: 1.34, top: 0.95, f: [300, 1400, 7000], q: 1.4, up: 2.2, down: 1 }); k.add(k.swell(k.filt(k.osc(1.32, [146, 880], 'saw'), 'low', [500, 6000]), 0.96, 2, 1), 0, 0.18); },
  riserLong: (k) => {
    air(k, { d: 5.4, top: 0.985, f: [120, 500, 1800, 8000], q: 1.5, up: 2.4, down: 1 });
    for (const [c, side] of [[1, -0.7], [1.005, 0.7], [1.5, 0]]) k.add(k.swell(k.filt(k.osc(5.4, [55 * c, 110 * c, 440 * c], 'saw'), 'low', [200, 1200, 7000]), 0.985, 2.4, 1), 0, 0.17, side);
    for (let t = 0.6, gap = 0.5; t < 5.3; t += gap, gap = Math.max(0.055, gap * 0.9)) { const p = t / 5.4; kick(k, { at: t, d: Math.max(0.09, gap * 0.9), from: 150 + p * 160, to: 60 + p * 90, gain: 0.12 + p * 0.55 }); }
  },
  riserTone: (k) => {
    for (const n of [50, 57, 62, 66]) for (const c of [0.997, 1.003]) k.add(k.swell(k.filt(k.osc(2.9, [k.midi(n) * c, k.midi(n) * c, k.midi(n + 12) * c], 'saw', { vib: { rate: 6, depth: 0.004 } }), 'low', [250, 900, 7000], 1.4), 0.97, 2, 1), 0, 0.16, c > 1 ? 0.7 : -0.7);
    air(k, { d: 2.9, top: 0.97, f: [800, 2500, 9000], gain: 0.35, up: 2.6, down: 1 });
    k.room(0.15, 0.6);
  },
  reverseCymbal: (k) => { k.add(k.reverse(k.hit(cymbal(k, 2.12, 2500), 0.002, 0.85)), 0, 0.6, -0.25); k.add(k.reverse(k.hit(cymbal(k, 2.12, 4200), 0.002, 0.75)), 0, 0.4, 0.35); },
  drumRoll: (k) => {
    for (let t = 0, i = 0; t < 2.3; t += 0.045 + k.random() * 0.006, i++) {
      const p = t / 2.3, g = (0.25 + 0.6 * p * p) * (i % 2 ? 0.85 : 1);
      k.add(k.hit(k.filt(k.noise(0.09), 'band', 2400, 0.6), 0.0008), t, g * 0.6, i % 2 ? 0.2 : -0.2);
      k.add(k.hit(k.osc(0.08, [230, 175], 'triangle'), 0.001), t, g * 0.45);
    }
    kick(k, { at: 2.36, d: 0.6, from: 170, to: 50, dirt: 2 });
    k.add(k.hit(k.filt(k.noise(0.25), 'high', 900), 0.0005), 2.36, 0.7);
    k.add(k.hit(cymbal(k, 0.62, 4500), 0.001, 0.8), 2.36, 0.3);
    k.room(0.16, 0.7);
  },
  downlifter: (k) => { air(k, { d: 2.7, top: 0.03, f: [7500, 1800, 300, 120], q: 1.3, up: 1, down: 1.7 }); for (const c of [1, 1.007]) k.add(k.swell(k.filt(k.osc(2.7, [620 * c, 160 * c, 48 * c], 'saw'), 'low', [5000, 200]), 0.02, 1, 1.8), 0, 0.2, c > 1 ? 0.6 : -0.6); k.room(0.2, 1.2); },

  // app and interface
  click: (k) => tick(k, { f: 2900, body: 700, d: 0.026 }),
  clickSoft: (k) => { k.add(k.hit(k.osc(0.05, [900, 520]), 0.0012), 0, 0.8); k.add(k.hit(k.filt(k.noise(0.018, 'pink'), 'band', 1500, 0.8), 0.0008), 0, 0.5); },
  mouseClick: (k) => { tick(k, { f: 3300, body: 900, d: 0.016 }); thump(k, 0.001, 0.03, 800, 0.8); tick(k, { at: 0.095, f: 4200, body: 1100, d: 0.012, gain: 0.55 }); k.room(0.03, 0.15); },
  doubleClick: (k) => { for (const at of [0, 0.16]) { tick(k, { at, f: 3300, body: 900, d: 0.016 }); thump(k, at + 0.001, 0.03, 800, 0.8); tick(k, { at: at + 0.07, f: 4200, body: 1100, d: 0.012, gain: 0.5 }); } k.room(0.03, 0.15); },
  tap: (k) => { k.add(k.hit(k.osc(0.07, [310, 150]), 0.001), 0, 0.9); k.add(k.hit(k.filt(k.noise(0.02, 'pink'), 'low', 1600), 0.0006), 0, 1); },
  toggleOn: (k) => { tick(k, { f: 2400, body: 500, d: 0.018, gain: 0.7 }); wood(k, 76, 0.02, { d: 0.12, gain: 0.45 }); wood(k, 83, 0.09, { d: 0.22, gain: 0.55 }); },
  toggleOff: (k) => { tick(k, { f: 2000, body: 420, d: 0.018, gain: 0.7 }); wood(k, 79, 0.02, { d: 0.12, gain: 0.5 }); wood(k, 71, 0.09, { d: 0.22, gain: 0.5 }); },
  hover: (k) => { k.add(k.hit(k.osc(0.045, [1500, 1250]), 0.002), 0, 0.6); k.add(k.hit(k.filt(k.noise(0.012), 'band', 4200, 1), 0.001), 0, 0.15); },
  select: (k) => { wood(k, 81, 0, { d: 0.22, gain: 0.6 }); bell(k, 88, 0.045, { d: 0.22, gain: 0.25, index: 0.6 }); },
  open: (k) => { k.add(k.swell(k.osc(0.24, [330, 720]), 0.5, 1.2, 1.4), 0, 0.45); air(k, { d: 0.3, top: 0.5, f: [500, 2200], gain: 0.45, up: 1.6 }); wood(k, 84, 0.16, { d: 0.26, gain: 0.35 }); },
  close: (k) => { k.add(k.swell(k.osc(0.24, [700, 280]), 0.25, 1, 1.6), 0, 0.5); air(k, { d: 0.28, top: 0.3, f: [2200, 420], gain: 0.45, up: 1.4 }); k.add(k.hit(k.osc(0.08, [190, 110]), 0.001), 0.2, 0.5); },
  swipe: (k) => air(k, { d: 0.3, top: 0.4, f: [1100, 3400, 1700], q: 0.8, pan: [0.5, -0.5], up: 1.8, down: 2, hiss: 0.5 }),
  refresh: (k) => { air(k, { d: 0.5, top: 0.6, f: [600, 2600], gain: 0.4, pan: [-0.5, 0.5] }); [72, 76, 79, 84].forEach((n, i) => wood(k, n, 0.06 + i * 0.085, { d: 0.3, gain: 0.35 + i * 0.06, pan: -0.45 + i * 0.3 })); },
  send: (k) => { air(k, { d: 0.5, top: 0.35, f: [700, 2600, 6500], pan: [-0.2, 0.9], up: 1.8, gain: 0.9 }); k.add(k.swell(k.osc(0.32, [420, 1500]), 0.3, 1.2, 1.8), 0, 0.35, [0, 0.6]); },
  delete: (k) => {
    for (let i = 0; i < 26; i++) { const at = k.random() ** 1.3 * 0.36; k.add(k.hit(k.filt(k.noise(k.between(0.008, 0.035)), 'band', k.between(1400, 5200), 1.2), 0.0005), at, k.between(0.25, 0.8) * (1 - at * 1.6), k.between(-0.3, 0.3)); }
    k.add(k.hit(k.osc(0.14, [260, 90]), 0.002), 0.27, 0.6);
  },

  // success and alerts
  notification: (k) => { bell(k, 81, 0, { d: 0.5, gain: 0.45, index: 1.2 }); bell(k, 88, 0.13, { d: 0.75, gain: 0.5, index: 1.2 }); k.room(0.1, 0.6); },
  ding: (k) => { k.add(k.ring([[1318.5, 0.7, 1.5], [2637, 0.22, 1], [3955, 0.12, 0.6], [7120, 0.07, 0.25]]), 0, 0.6); k.room(0.1, 0.8, 7000); },
  success: (k) => { [72, 76, 79, 84].forEach((n, i) => bell(k, n, i * 0.055, { d: 1.05, gain: 0.32, pan: -0.45 + i * 0.3, index: 1 })); k.room(0.16, 0.9); },
  complete: (k) => { [[67, 0], [74, 0.15], [79, 0.3]].forEach(([n, at], i) => { wood(k, n, at, { d: 0.5, gain: 0.4 }); bell(k, n + 12, at, { d: 0.5 + i * 0.35, gain: 0.3 }); }); k.room(0.16, 0.9); },
  levelUp: (k) => { [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => k.add(k.hit(k.filt(k.osc(i === 6 ? 0.8 : 0.13, k.midi(n), 'square', i === 6 ? { vib: { rate: 7, depth: 0.006 } } : {}), 'low', 5200), 0.002), i * 0.075, 0.3, i % 2 ? 0.25 : -0.25)); k.echo(0.16, 0.22); },
  correct: (k) => { bell(k, 84, 0, { d: 0.25, gain: 0.45, index: 1 }); bell(k, 91, 0.09, { d: 0.6, gain: 0.5, index: 1 }); k.room(0.08, 0.5); },
  error: (k) => { for (const at of [0, 0.2]) for (const f of [155, 164.5]) k.add(k.vol(k.filt(k.osc(at ? 0.34 : 0.15, at ? f * 0.84 : f, 'saw'), 'low', 1500), [0.01, 1, 1, 0.9, 0.7, 0.01]), at, 0.45); },
  warning: (k) => { for (const at of [0, 0.27, 0.54]) { k.add(k.vol(k.filt(k.osc(0.16, 932, 'square'), 'low', 2600), [0.01, 1, 1, 1, 0.01]), at, 0.3); k.add(k.vol(k.osc(0.16, 1245), [0.01, 1, 1, 1, 0.01]), at, 0.35); } k.room(0.14, 0.7); },
  message: (k) => { k.add(k.hit(k.osc(0.12, [420, 880]), 0.004), 0, 0.7); wood(k, 86, 0.075, { d: 0.32, gain: 0.45 }); },
  payment: (k) => {
    for (let i = 0; i < 5; i++) tick(k, { at: i * 0.028, f: 2300 + i * 260, body: 500, gain: 0.35, d: 0.014 });
    thump(k, 0.13, 0.12, 700, 1); tick(k, { at: 0.13, f: 1700, body: 300, gain: 0.7 });
    for (const [at, g] of [[0.2, 1], [0.32, 0.75]]) k.add(k.ring([[2093, 0.6, 1.1], [4190, 0.35, 0.8], [5587, 0.3, 0.5], [8372, 0.12, 0.3]]), at, 0.45 * g, 0.15);
    for (let i = 0; i < 9; i++) k.add(k.ring([[k.between(4200, 7600), 0.6, 0.16], [k.between(7600, 9800), 0.3, 0.1]], 0.0004), 0.36 + k.random() * 0.4, 0.14, k.between(-0.6, 0.6));
    k.room(0.1, 0.6, 7000);
  },
  coin: (k) => { k.add(k.vol(k.osc(0.085, 987.8, 'square'), [0.6, 1, 0.9]), 0, 0.3); k.add(k.hit(k.osc(0.75, 1318.5, 'square'), 0.001, 0.8), 0.08, 0.32); k.add(k.hit(k.osc(0.6, 2637), 0.001), 0.08, 0.15); },
  bell: (k) => { const f = 330; k.add(k.ring([[f * 0.5, 0.35, 2.8], [f, 0.7, 2.6], [f * 1.19, 0.5, 2.2], [f * 1.5, 0.3, 1.8], [f * 2, 0.55, 1.9], [f * 2.74, 0.3, 1.2], [f * 3.76, 0.22, 0.8], [f * 5.4, 0.14, 0.4]], 0.0015), 0, 0.5); k.room(0.22, 1.6, 5000); },
  unlock: (k) => { tick(k, { f: 1900, body: 360, d: 0.03 }); tick(k, { at: 0.11, f: 2700, body: 520, d: 0.035, gain: 1.1 }); k.add(k.ring([[1420, 0.4, 0.12], [2310, 0.3, 0.09]]), 0.112, 0.5); bell(k, 79, 0.2, { d: 0.35, gain: 0.3 }); bell(k, 86, 0.28, { d: 0.5, gain: 0.32 }); k.room(0.08, 0.4); },

  // typing and writing
  typing: (k) => { for (let t = 0.02; t < 1.85; t += k.between(0.075, 0.17)) key(k, t, k.between(0.6, 1), k.random() < 0.12); k.room(0.04, 0.2, 3500); },
  typingFast: (k) => { for (let t = 0.01; t < 1.48; t += k.between(0.045, 0.085)) key(k, t, k.between(0.5, 1), k.random() < 0.1); k.room(0.04, 0.2, 3500); },
  keyPress: (k) => key(k, 0),
  enterKey: (k) => { key(k, 0, 1, true); thump(k, 0.004, 0.09, 380, 1.3); k.room(0.05, 0.2, 3000); },
  typewriter: (k) => {
    for (let t = 0.02; t < 1.35; t += k.between(0.1, 0.19)) { const pan = k.between(-0.3, 0.3); tick(k, { at: t, f: k.between(1900, 2600), body: 240, d: 0.04, pan }); k.add(k.ring([[k.between(2900, 3500), 0.4, 0.05], [k.between(5200, 6100), 0.25, 0.035]]), t, 0.35, pan); thump(k, t, 0.05, 900, 1, pan); }
    k.add(k.ring([[2349, 0.6, 0.8], [4710, 0.3, 0.5], [7040, 0.12, 0.25]]), 1.5, 0.45, 0.4);
    for (let i = 0; i < 16; i++) tick(k, { at: 1.78 + i * 0.019, f: 2100 + i * 40, body: 300, d: 0.012, gain: 0.35, pan: 0.6 - i * 0.075 });
    thump(k, 2.1, 0.12, 600, 1.2, -0.5);
    k.room(0.08, 0.35);
  },
  pencil: (k) => { for (let t = 0.02, i = 0; t < 1.16; i++) { const d = k.between(0.07, 0.19), f = k.between(2600, 4200); k.add(k.vol(k.swell(k.filt(k.filt(k.noise(d), 'band', i % 2 ? [f, f * 1.35] : [f * 1.3, f], 1.4), 'high', 900), 0.4, 0.8, 1), (p) => 0.65 + 0.35 * Math.sin(p * d * 420)), t, k.between(0.6, 1), i % 2 ? 0.12 : -0.12); t += d + (k.random() < 0.2 ? 0.09 : 0.012); } },

  // pops and cartoon
  pop: (k) => { k.add(k.hit(k.osc(0.11, (p) => 300 + 620 * Math.exp(-((p - 0.18) ** 2) * 60)), 0.002), 0, 0.9); k.add(k.hit(k.filt(k.noise(0.012), 'band', 2200, 0.8), 0.0005), 0, 0.3); },
  popBubble: (k) => { k.add(k.hit(k.osc(0.075, [480, 1650]), 0.003), 0, 0.9); },
  popCork: (k) => { k.add(k.hit(k.osc(0.09, [620, 240]), 0.0008), 0, 1); k.add(k.hit(k.filt(k.noise(0.05), 'band', 1100, 0.8), 0.0004), 0, 1); k.add(k.swell(k.filt(k.noise(0.36), 'high', 4500), 0.1, 1, 2), 0.05, 0.12); k.room(0.12, 0.35); },
  boing: (k) => { k.add(k.hit(k.osc(0.95, (p) => 150 * (1 + 0.5 * Math.exp(-p * 3) * Math.sin(p * 62)) + 60 * p, 'triangle', { fm: { ratio: 2, index: (p) => 2.4 * Math.exp(-p * 3) } }), 0.002, 0.9), 0, 0.8); tick(k, { f: 1500, body: 260, gain: 0.4 }); },
  bounce: (k) => { for (let t = 0, gap = 0.36, g = 1; t < 1.28 && g > 0.05; t += gap, gap *= 0.7, g *= 0.68) { k.add(k.hit(k.osc(0.12, [210 + 90 * (1 - g), 110 + 70 * (1 - g)]), 0.0012), t, g); k.add(k.hit(k.filt(k.noise(0.02, 'pink'), 'low', 2000), 0.0005), t, g * 0.7); if (gap < 0.03) break; } k.room(0.08, 0.3); },
  blip: (k) => k.add(k.hit(k.filt(k.osc(0.09, [880, 1046], 'square'), 'low', 4200), 0.001), 0, 0.5),
  plop: (k) => { k.add(k.hit(k.osc(0.05, [900, 520]), 0.001), 0, 0.35); k.add(k.hit(k.osc(0.16, (p) => 480 + 900 * p ** 1.6), 0.006), 0.045, 0.8); k.room(0.22, 0.6, 5000); },
  slideUp: (k) => { k.add(k.vol(k.osc(0.74, [420, 1750], 'sine', { vib: { rate: 7, depth: 0.012 } }), [0.05, 0.9, 1, 1, 0.8, 0.03]), 0, 0.6); k.add(k.vol(k.filt(k.noise(0.74), 'band', [900, 3500], 3), [0.05, 1, 1, 0.05]), 0, 0.12); k.room(0.1, 0.5); },
  slideDown: (k) => { k.add(k.vol(k.osc(0.84, [1650, 330], 'sine', { vib: { rate: 6, depth: 0.018 } }), [0.05, 1, 1, 0.9, 0.7, 0.03]), 0, 0.6); k.add(k.vol(k.filt(k.noise(0.84), 'band', [3300, 700], 3), [0.05, 1, 1, 0.05]), 0, 0.12); k.room(0.1, 0.5); },

  // shine and reveal
  sparkle: (k) => { sparkles(k, { d: 0.75, count: 14 }); k.room(0.3, 1.2, 9000); },
  shimmer: (k) => { pad(k, [72, 76, 79, 83], { d: 2.5, gain: 0.16, f: [900, 5000, 1500], top: 0.4, wave: 'triangle' }); sparkles(k, { at: 0.1, d: 1.6, count: 22, gain: 0.1, low: 88 }); air(k, { d: 2.4, top: 0.4, f: [5000, 9000, 6000], gain: 0.1, hiss: 0 }); k.room(0.4, 1.8, 8000); },
  chime: (k) => { for (let i = 0; i < 15; i++) { const f = 3300 * 0.93 ** i, at = i * 0.062 + k.random() * 0.02; k.add(k.ring([[f, 0.7, 1.1], [f * 2.76, 0.25, 0.5], [f * 5.4, 0.08, 0.2]]), at, 0.26, -0.8 + i * 0.11); } k.room(0.25, 1.4, 9000); },
  magicWand: (k) => { sparkles(k, { d: 0.85, count: 24, low: 76, high: 110, rise: true, gain: 0.24 }); air(k, { d: 1, top: 0.75, f: [900, 3000, 9000], gain: 0.3, pan: [-0.6, 0.6] }); bell(k, 96, 0.9, { d: 0.65, gain: 0.35, index: 0.8 }); bell(k, 103, 0.92, { d: 0.65, gain: 0.2, index: 0.8 }); k.room(0.3, 1.1, 9000); },
  glow: (k) => { pad(k, [48, 60, 67, 71, 76], { d: 2.1, gain: 0.3, f: [200, 1900, 400], top: 0.5, up: 1.8, down: 1.8 }); k.add(k.swell(k.osc(2.1, 130.8), 0.5, 1.8, 1.8), 0, 0.3); k.room(0.25, 1.4); },
  reveal: (k) => {
    air(k, { d: 0.95, top: 0.92, f: [300, 1200, 5500], gain: 0.6, up: 2.4, down: 0.8 });
    k.add(k.reverse(k.hit(cymbal(k, 0.9, 4000), 0.002)), 0, 0.18);
    kick(k, { at: 0.88, d: 1, from: 110, to: 49, gain: 0.7 });
    pad(k, [55, 62, 67, 71, 74], { at: 0.86, d: 1.65, gain: 0.36, f: [5000, 1600, 500], top: 0.03, up: 1, down: 1.6 });
    [79, 83, 86, 91].forEach((n, i) => bell(k, n, 0.88 + i * 0.06, { d: 1.2, gain: 0.17, pan: -0.6 + i * 0.4 }));
    k.room(0.28, 1.6);
  },
  logoSting: (k) => {
    kick(k, { d: 1.2, from: 130, to: 44, gain: 0.8 }); thump(k, 0, 0.4, [1800, 200], 0.6);
    pad(k, [50, 57, 62, 66, 69], { d: 2.7, gain: 0.32, f: [3600, 1500, 400], top: 0.05, up: 1, down: 1.7 });
    [[74, 0], [78, 0.16], [81, 0.32], [86, 0.52]].forEach(([n, at], i) => bell(k, n, at, { d: i === 3 ? 2 : 1, gain: i === 3 ? 0.42 : 0.3, pan: -0.4 + i * 0.25 }));
    sparkles(k, { at: 0.6, d: 0.9, count: 9, low: 90, high: 108, gain: 0.08, scale: [2, 6, 9] });
    k.room(0.28, 1.8, 6500);
  },

  // tech and glitch
  glitch: (k) => {
    for (let t = 0; t < 0.82;) {
      const d = k.between(0.015, 0.05), pan = k.between(-0.8, 0.8), kind = k.random();
      const x = kind < 0.4 ? k.crush(k.osc(d, k.between(70, 1900), 'square'), k.between(3, 26), 4) : kind < 0.75 ? k.crush(k.noise(d), k.between(6, 70), 3) : k.osc(d, [k.between(300, 3000), k.between(80, 900)], 'saw');
      const n = k.random() < 0.35 ? 3 : 1; // a stutter
      for (let i = 0; i < n; i++) k.add(k.vol(x.slice(), [0.7, 1, 1, 0.6]), t + i * d, k.between(0.25, 0.55), pan);
      t += d * n + (k.random() < 0.3 ? 0.045 : 0.003);
    }
  },
  glitchShort: (k) => { const x = k.crush(k.osc(0.035, [900, 180], 'square'), 9, 4), y = k.crush(k.noise(0.03), 24, 3); [0, 0.036, 0.072, 0.14, 0.176, 0.24].forEach((at, i) => k.add((i % 2 ? y : x).slice(), at, 0.45, i % 2 ? 0.6 : -0.6)); k.add(k.hit(k.osc(0.09, [140, 60]), 0.001), 0, 0.6); },
  dataStream: (k) => { for (let t = 0; t < 1.85; t += 0.042) { if (k.random() < 0.22) continue; const n = [72, 75, 79, 82, 84, 87, 91][Math.floor(k.random() * 7)]; k.add(k.hit(k.osc(0.036, k.midi(n + 12), k.random() < 0.3 ? 'square' : 'sine'), 0.0015), t, k.between(0.15, 0.42), k.between(-0.8, 0.8)); } k.room(0.08, 0.35, 7000); },
  scan: (k) => {
    for (const [f, g] of [[1, 0.4], [1.503, 0.22], [2.01, 0.12]]) k.add(k.vol(k.osc(1.5, [340 * f, 1250 * f, 420 * f], 'sine', { vib: { rate: 24, depth: 0.02 } }), [0.02, 0.8, 1, 0.8, 0.02]), 0, g, [-0.9, 0.9]);
    air(k, { d: 1.5, top: 0.5, f: [900, 5200, 1100], q: 3, gain: 0.5, up: 1.2, down: 1.2, pan: [-0.9, 0.9] });
    k.room(0.15, 0.7);
  },
  powerUp: (k) => { for (const c of [1, 1.008, 2.003]) k.add(k.vol(k.filt(k.osc(1.6, [46 * c, 120 * c, 392 * c], 'saw'), 'low', [180, 900, 4200], 2), [0.03, 0.5, 0.9, 1, 0.9, 0.01]), 0, 0.28, c === 1 ? -0.5 : 0.4); bell(k, 79, 1.28, { d: 0.5, gain: 0.35 }); k.room(0.14, 0.7); },
  powerDown: (k) => { for (const c of [1, 1.008, 2.003]) k.add(k.vol(k.filt(k.osc(1.7, [392 * c, 130 * c, 30 * c], 'saw'), 'low', [4200, 700, 120], 2), [0.5, 1, 0.8, 0.5, 0.2, 0.004]), 0, 0.28, c === 1 ? -0.5 : 0.4); tick(k, { f: 1800, body: 300 }); k.room(0.14, 0.8); },
  static: (k) => { k.add(k.vol(k.filt(k.noise(0.95), 'high', 700), (p) => (Math.sin(p * 37) + Math.sin(p * 91) > -0.6 ? 1 : 0.35) * (p > 0.93 ? (1 - p) / 0.07 : 1)), 0, 0.5, -0.2); k.add(k.filt(k.osc(0.9, 100, 'saw'), 'band', 1200, 2), 0, 0.3, 0.2); for (let i = 0; i < 12; i++) k.add(k.hit(k.noise(0.006), 0.0003), k.random() * 0.9, 0.7, k.between(-0.8, 0.8)); },
  laser: (k) => { k.add(k.hit(k.filt(k.osc(0.36, (p) => 180 + 3000 * Math.exp(-p * 6), 'saw'), 'low', [8000, 1500]), 0.001), 0, 0.5); k.add(k.hit(k.osc(0.3, (p) => 120 + 1800 * Math.exp(-p * 7), 'square'), 0.001), 0, 0.2); k.echo(0.09, 0.25); },
  teleport: (k) => {
    k.add(k.vol(k.osc(0.62, [260, 2600], 'sine', { fm: { ratio: 1.41, index: [0.5, 4] } }), (p) => p * (0.55 + 0.45 * Math.sin(p * 130))), 0, 0.4, [-0.8, 0]);
    k.add(k.vol(k.osc(0.6, [2600, 240], 'sine', { fm: { ratio: 1.41, index: [4, 0.4] } }), (p) => (1 - p) ** 1.5 * (0.55 + 0.45 * Math.sin(p * 120))), 0.64, 0.4, [0, 0.8]);
    k.add(k.hit(k.filt(k.noise(0.2, 'pink'), 'band', [5000, 700], 0.8), 0.001), 0.62, 0.7);
    k.room(0.25, 1);
  },
  tapeStop: (k) => { for (const n of [48, 60, 64, 67, 71]) k.add(k.vol(k.filt(k.osc(1.02, (p) => Math.max(8, k.midi(n) * (1 - p) ** 1.5), 'saw'), 'low', [3800, 1800, 200], 0.8), [0.8, 1, 1, 0.9, 0.5, 0.01]), 0, 0.24, (n % 5) / 5 - 0.4); k.add(k.vol(k.filt(k.noise(1, 'pink'), 'band', [2500, 200], 1), [0.5, 0.6, 0.01]), 0, 0.25); },

  // everyday
  camera: (k) => { tick(k, { f: 3000, body: 520, d: 0.03 }); thump(k, 0.002, 0.04, 1000, 0.8); air(k, { at: 0.03, d: 0.1, top: 0.4, f: [2200, 3800], gain: 0.4, hiss: 0.2, up: 1, down: 1 }); tick(k, { at: 0.125, f: 2300, body: 380, d: 0.045, gain: 0.9 }); thump(k, 0.128, 0.06, 700, 0.7); k.room(0.06, 0.25); },
  heartbeat: (k) => { for (const t of [0, 0.95]) for (const [o, g, f] of [[0, 1, 62], [0.24, 0.75, 72]]) { k.add(k.hit(k.osc(0.24, [f * 1.5, f * 0.75]), 0.006), t + o, g); thump(k, t + o, 0.1, 190, g * 1.4); } k.room(0.08, 0.4, 700); },
  clockTick: (k) => { for (let i = 0; i < 6; i++) { const at = i * 0.5, low = i % 2 ? 0.8 : 1; k.add(k.ring([[2450 * low, 0.6, 0.04], [3900 * low, 0.4, 0.028], [1250 * low, 0.5, 0.05]], 0.0004), at, 0.7); k.add(k.hit(k.filt(k.noise(0.008), 'high', 2500), 0.0003), at, 0.5); } k.room(0.12, 0.45, 5000); },
  clap: (k) => { clapAt(k, 0, 1); k.room(0.16, 0.45, 5000); },
  applause: (k) => {
    for (let i = 0; i < 520; i++) { const at = k.random() * 3.75, p = at / 3.85, g = Math.min(1, p * 7) * Math.min(1, (1 - p) * 2.2); k.add(k.hit(k.filt(k.noise(k.between(0.018, 0.045)), 'band', k.between(750, 2300), k.between(0.9, 2)), 0.0006), at, k.between(0.12, 0.6) * g, k.between(-1, 1)); }
    k.room(0.3, 1.1, 4200);
  },
  pageTurn: (k) => {
    air(k, { d: 0.62, top: 0.55, f: [1500, 3200, 5200], q: 0.7, gain: 0.8, up: 1.4, down: 1.4, pan: [0.6, -0.6], colour: 'white', hiss: 0 });
    for (let i = 0; i < 22; i++) { const at = 0.05 + k.random() * 0.55; k.add(k.hit(k.filt(k.noise(k.between(0.006, 0.02)), 'band', k.between(1800, 5200), 1.3), 0.0005), at, k.between(0.15, 0.5), 0.5 - at * 1.6); }
    thump(k, 0.58, 0.07, 1100, 0.6, -0.5);
  },
  fingerSnap: (k) => { k.add(k.hit(k.filt(k.noise(0.05), 'band', 2300, 2.6), 0.0003), 0, 1.2); k.add(k.ring([[1950, 0.7, 0.05], [2700, 0.4, 0.035]], 0.0003), 0, 0.7); k.add(k.hit(k.filt(k.noise(0.015), 'high', 3500), 0.0002), 0, 0.4); k.room(0.22, 0.4, 5500); },
  vinylScratch: (k) => {
    const pull = (at, d, f, gain) => { k.add(k.swell(k.filt(k.noise(d), 'band', f, 2.4), 0.45, 0.8, 1), at, gain); k.add(k.swell(k.filt(k.osc(d, f.map((x) => x * 0.33), 'saw'), 'band', f, 1.5), 0.45, 0.8, 1), at, gain * 0.7); };
    pull(0, 0.13, [700, 2600], 0.9); pull(0.14, 0.11, [2400, 600], 0.8); pull(0.27, 0.38, [900, 3600, 380], 1.1);
    for (let i = 0; i < 8; i++) k.add(k.hit(k.noise(0.004), 0.0003), 0.3 + k.random() * 0.45, 0.25);
  },
  knock: (k) => { for (const [at, g] of [[0, 0.9], [0.2, 1], [0.42, 0.95]]) { k.add(k.ring([[172, 0.9, 0.12], [305, 0.6, 0.09], [540, 0.35, 0.05], [910, 0.2, 0.03]], 0.0008), at, g); thump(k, at, 0.04, 1500, g * 0.7); } k.room(0.2, 0.5, 2600); },
  lightSwitch: (k) => { tick(k, { f: 1600, body: 300, d: 0.03 }); thump(k, 0.002, 0.05, 700, 1); k.add(k.ring([[2150, 0.35, 0.05], [3420, 0.2, 0.03]]), 0.004, 0.5); k.room(0.1, 0.25, 3000); },
};

const known = new Map(SOUND_EFFECTS.map((s, i) => [s.id, { ...s, seed: i + 7 }]));

/** A sound effect as { channels: [left, right], rate }. An unknown id gives the pop. */
export function makeEffect(id) {
  const { seconds, seed, id: name } = known.get(id) || known.get('pop');
  const kit = makeSfxKit(seconds, seed);
  SOUNDS[name](kit);
  return { channels: kit.finish(), rate: RATE };
}
