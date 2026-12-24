// The kit that sound made with code calculates with ("Code" in the Sound panel, generate_sound in the
// MCP connector). A Web Worker has no Web Audio, so every sample is calculated here.
//
// It is kept as text because it runs inside a sandboxed worker, next to code that nobody has checked
// (client audio/codeSound.js). Never run that code on the page or in Node.
export const SOUND_RATE = 48000;
export const MAX_CODE_SOUND = 180; // seconds
export const MAX_SOUND_CODE = 60_000; // characters

export const KIT_SOURCE = `
function makeKit(rate, duration, seed) {
  const N = Math.ceil(rate * duration);
  let s = seed >>> 0 || 1;
  const random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const midi = (n) => 440 * 2 ** ((n - 69) / 12);
  const WAVES = {
    sine: (p) => Math.sin(2 * Math.PI * p),
    square: (p) => (p < 0.5 ? 1 : -1),
    saw: (p) => 2 * p - 1,
    triangle: (p) => 1 - 4 * Math.abs(p - 0.5),
  };
  // a wrong number stops with its name, instead of filling the sound with NaN
  const need = (v, name, min, max) => {
    if (typeof v !== 'number' || !(v >= min && v <= max)) throw new Error(name + ' must be a number from ' + min + ' to ' + max);
    return v;
  };
  const hertz = (v, name) => need(v, name, 1, rate / 2);
  const len = (d) => Math.max(1, Math.ceil(need(d, 'd (seconds)', 0.001, duration) * rate));
  // attack a, then an exponential fall that reaches -60 dB at the end; no click at either end
  const shaped = (out, a, gain) => {
    need(gain, 'gain', 0, 4);
    const up = Math.max(1, Math.round(Math.max(need(a, 'a (attack)', 0, duration), 0.002) * rate)), fall = 0.001 ** (1 / Math.max(1, out.length - up));
    for (let i = 0, g = gain; i < out.length; i++) out[i] *= i < up ? (gain * i) / up : (g *= fall);
    return out;
  };
  const kit = {
    rate, duration, random, midi,
    tone({ f, f2, d = 0.3, a = 0.005, wave = 'sine', gain = 0.5 } = {}) {
      hertz(f, 'f (hertz)');
      if (f2 !== undefined) hertz(f2, 'f2 (hertz)');
      const out = new Float32Array(len(d)), w = Object.hasOwn(WAVES, wave) && WAVES[wave];
      if (!w) throw new Error('wave: ' + Object.keys(WAVES).join(', '));
      const step = f2 ? (f2 / f) ** (1 / out.length) : 1;
      for (let i = 0, p = 0, dp = f / rate; i < out.length; i++, dp *= step) {
        out[i] = w(p);
        p = (p + dp) % 1;
      }
      return shaped(out, a, gain);
    },
    noise({ d = 0.3, a = 0.005, gain = 0.5 } = {}) {
      const out = new Float32Array(len(d));
      for (let i = 0; i < out.length; i++) out[i] = random() * 2 - 1;
      return shaped(out, a, gain);
    },
    // two-pole state variable filter; f2 sweeps it
    filter(x, { type = 'lowpass', f = 1000, f2, q = 0.7 } = {}) {
      if (!['lowpass', 'highpass', 'bandpass'].includes(type)) throw new Error('filter type: lowpass, highpass, bandpass');
      hertz(f, 'f (hertz)');
      if (f2 !== undefined) hertz(f2, 'f2 (hertz)');
      need(q, 'q', 0.1, 30);
      const out = new Float32Array(x.length), k = 1 / q, step = f2 ? (f2 / f) ** (1 / x.length) : 1;
      const coef = (hz) => Math.tan((Math.PI * Math.min(hz, rate * 0.45)) / rate);
      let b = 0, c = 0, hz = f, g = coef(f);
      for (let i = 0; i < x.length; i++) {
        if (f2 && i % 16 === 0) (g = coef(hz)), (hz *= step ** 16);
        const v1 = (b + g * (x[i] - c)) / (1 + g * (g + k)), v2 = c + g * v1;
        b = 2 * v1 - b;
        c = 2 * v2 - c;
        out[i] = type === 'lowpass' ? v2 : type === 'bandpass' ? v1 * k : x[i] - k * v1 - v2;
      }
      return out;
    },
    left: new Float32Array(N),
    right: new Float32Array(N),
    add(x, at = 0, { gain = 1, pan = 0 } = {}) {
      need(at, 'at (seconds)', -duration, duration), need(gain, 'gain', 0, 4), need(pan, 'pan', -1, 1);
      const o = Math.round(at * rate), l = gain * Math.cos(((pan + 1) * Math.PI) / 4), r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
      for (let i = Math.max(0, -o); i < x.length && o + i < N; i++) (kit.left[o + i] += x[i] * l), (kit.right[o + i] += x[i] * r);
    },
  };
  return kit;
}
`;

export const KIT_HELP = `kit.tone({ f, f2, d, a, wave, gain }) -> samples: a note of f hertz, gliding to f2, d seconds long, attack a, wave sine | square | saw | triangle; it always fades out
kit.noise({ d, a, gain }) -> samples: white noise
kit.filter(samples, { type, f, f2, q }) -> samples: lowpass | highpass | bandpass at f hertz, sweeping to f2
kit.add(samples, at, { gain, pan }): puts it into the sound at a time in seconds; pan -1 left .. 1 right
kit.midi(60) -> hertz of a note number; kit.random() -> 0..1, the same each time for the same seed; kit.duration, kit.rate
kit.left, kit.right: the two channels (Float32Array), to write samples yourself`;

export const KIT_EXAMPLE = `// whoosh that lands on a hit at 0.6 s
const air = kit.filter(kit.noise({ d: 0.9, a: 0.55, gain: 0.9 }), { type: 'bandpass', f: 300, f2: 6000, q: 1.5 });
kit.add(air, 0, { pan: -0.3 });
kit.add(kit.tone({ f: 90, f2: 35, d: 0.9, gain: 0.8 }), 0.6);
for (const [i, n] of [72, 76, 79].entries())
  kit.add(kit.tone({ f: kit.midi(n), d: 0.8, gain: 0.15 }), 0.6 + i * 0.05, { pan: 0.3 });`;
