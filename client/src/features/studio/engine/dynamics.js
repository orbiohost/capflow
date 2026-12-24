/*
 * Compressor, Gate and De-esser: an AudioWorklet, so the live preview and the offline export run
 * the very same code and give the same sound.
 */
const PROCESSOR = `
const dB = (x) => 20 * Math.log10(Math.max(1e-7, x));
const lin = (d) => Math.pow(10, d / 20);
registerProcessor('framity-dynamics', class extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.p = processorOptions;
    this.gain = 0; // the change in dB now
    this.level = 0;
    this.held = 0;
    this.lp = []; // the De-esser's crossover, per channel
  }
  coef(ms) { return Math.exp(-1 / Math.max(1, (ms / 1000) * sampleRate)); }
  process([input], [output]) {
    const p = this.p, n = output[0].length, chans = output.length;
    if (!input.length) {
      for (const o of output) o.fill(0);
      return true;
    }
    const src = (c) => input[Math.min(c, input.length - 1)];
    if (p.kind === 'deesser') return this.deess(p, src, output, n, chans);
    const up = this.coef(p.attack), down = this.coef(p.release), fast = this.coef(1.5);
    for (let i = 0; i < n; i++) {
      let peak = 0;
      for (let c = 0; c < chans; c++) peak = Math.max(peak, Math.abs(src(c)[i]));
      // (a short memory, so the gain follows the loudness and not each wave)
      this.level = Math.max(peak, this.level * fast);
      const l = dB(this.level);
      let want = 0;
      if (p.kind === 'gate') {
        if (l >= p.threshold) this.held = (p.hold / 1000) * sampleRate;
        else if (this.held > 0) this.held--;
        want = this.held > 0 || l >= p.threshold ? 0 : p.reduction;
        const k = want > this.gain ? up : down;
        this.gain = want + (this.gain - want) * k;
      } else {
        const over = l - p.threshold, k2 = p.knee / 2, slope = 1 / p.ratio - 1;
        if (p.knee > 0 && Math.abs(over) <= k2) want = (slope * (over + k2) * (over + k2)) / (2 * p.knee);
        else if (over > 0) want = slope * over;
        const k = want < this.gain ? up : down;
        this.gain = want + (this.gain - want) * k;
      }
      const g = lin(this.gain + (p.makeup || 0));
      for (let c = 0; c < chans; c++) output[c][i] = src(c)[i] * g;
    }
    return true;
  }
  // only what is above the crossover gets quieter, and only while it is loud
  deess(p, src, output, n, chans) {
    const a = 1 - Math.exp((-2 * Math.PI * p.frequency) / sampleRate), up = this.coef(1), down = this.coef(60), fast = this.coef(2);
    for (let i = 0; i < n; i++) {
      let peak = 0;
      const high = [];
      for (let c = 0; c < chans; c++) {
        const s = (this.lp[c] ||= [0, 0]), x = src(c)[i];
        s[0] += (x - s[0]) * a;
        s[1] += (s[0] - s[1]) * a;
        high[c] = x - s[1];
        peak = Math.max(peak, Math.abs(high[c]));
      }
      this.level = Math.max(peak, this.level * fast);
      const want = Math.max(p.reduction, Math.min(0, p.threshold - dB(this.level)));
      this.gain = want + (this.gain - want) * (want < this.gain ? up : down);
      const g = lin(this.gain);
      for (let c = 0; c < chans; c++) output[c][i] = p.listen ? high[c] * (1 - g) : src(c)[i] - high[c] * (1 - g);
    }
    return true;
  }
});`;

export const DYNAMICS = ['compressor', 'gate', 'deesser'];
const loaded = new WeakMap(); // context -> promise of true / false
let url = null;

/** Get a context ready for these effects; false where the browser has no AudioWorklet. */
export function prepareDynamics(ctx) {
  let p = loaded.get(ctx);
  if (!p) {
    url ||= URL.createObjectURL(new Blob([PROCESSOR], { type: 'text/javascript' }));
    p = ctx.audioWorklet
      ? ctx.audioWorklet.addModule(url).then(() => true, (e) => {
        console.warn('[audio] dynamics effects are off:', e.message);
        return false;
      })
      : Promise.resolve(false);
    loaded.set(ctx, p);
  }
  return p;
}

const LIMITS = { threshold: [-80, 0, -24], ratio: [1, 100, 4], attack: [0.1, 500, 5], release: [1, 5000, 120], knee: [0, 40, 6], makeup: [-40, 40, 0], reduction: [-80, 0, -20], hold: [0, 5000, 80], frequency: [500, 16000, 5500], listen: [0, 1, 0] };

/** The node of one effect (call prepareDynamics first). */
export function dynamicsNode(ctx, kind, values) {
  const p = { kind };
  for (const [k, [lo, hi, def]] of Object.entries(LIMITS)) p[k] = Math.max(lo, Math.min(hi, Number(values?.[k] ?? def)));
  if (!Object.values(p).every((x) => typeof x === 'string' || Number.isFinite(x))) return null;
  // (as many channels out as in: a mono clip that turned stereo would come out of the panner 3 dB louder)
  return new AudioWorkletNode(ctx, 'framity-dynamics', { numberOfInputs: 1, numberOfOutputs: 1, processorOptions: p });
}
