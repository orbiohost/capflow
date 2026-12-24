/*
 * Audio for the Studio. The same graph is built in a live AudioContext (preview) and in an
 * OfflineAudioContext (export), so the mix you hear is the mix you get.
 *
 * Per clip: buffer (reversed / pitch-shifted copies cached) -> rate (speed, ramps) -> gain
 * (volume keyframes, fades, ducking) -> EQ -> clean-up -> voice effect -> master.
 */
import { DYNAMICS, dynamicsNode, prepareDynamics } from './dynamics';
import { getAudioBuffer } from '../media';
import { clipEnd, rateAt, sourceTimeAt, valueAt } from '../model';
import { audioSoloTest } from './visibility';
import { withEssentials } from '../advanced/essentials';

const processedCache = new Map(); // key -> AudioBuffer

/**
 * Every clip that makes sound, including inside pre-comps: { clip, offset, from, to, media, bus }.
 * from..to is the part of the timeline its pre-comp plays (a split or trimmed one shows only some).
 */
export function audibleClips(doc, clips = doc.clips, tracks = doc.tracks, offset = 0, out = [], bus = null, from = 0, to = Infinity, depth = 0) {
  if (depth > 6) return out; // deeper than the compositor draws
  const soloed = audioSoloTest(tracks, clips);
  for (const c of clips) {
    const track = tracks.find((t) => t.id === c.trackId);
    if (!track || track.muted || (soloed && !soloed(track))) continue;
    if (c.kind === 'compound' && c.nested) {
      // a compound's sound goes through the mixer channel of the track it sits on
      audibleClips(doc, withEssentials(c), c.nested.tracks, offset + c.start - c.in, out, bus ?? c.trackId, Math.max(from, offset + c.start), Math.min(to, offset + clipEnd(c), c.nested.fixed ? offset + c.start - c.in + c.nested.duration : Infinity), depth + 1);
      continue;
    }
    if (c.freeze || !c.mediaId || offset + c.start >= to || offset + clipEnd(c) <= from) continue;
    const media = doc.media.find((m) => m.id === c.mediaId);
    if (!media?.hasAudio) continue;
    if (c.kind !== 'audio' && !(c.kind === 'video' && !c.audioDetached)) continue;
    out.push({ clip: c, offset, from, to, media, bus: bus ?? c.trackId });
  }
  return out;
}

function reversed(buffer, key) {
  if (processedCache.has(key)) return processedCache.get(key);
  const out = new AudioBuffer({ length: buffer.length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = out.getChannelData(ch);
    for (let i = 0, n = src.length; i < n; i++) dst[i] = src[n - 1 - i];
  }
  processedCache.set(key, out);
  return out;
}

/**
 * Pitch shift by `semitones` keeping the length: overlap-add time stretch, then resample.
 * Simple and robust; good enough for voice effects.
 */
export function pitchShift(buffer, semitones, key) {
  if (!semitones) return buffer;
  if (key && processedCache.has(key)) return processedCache.get(key);
  const ratio = Math.pow(2, semitones / 12);
  const N = 2048;
  const hopS = N / 4;
  const hopA = hopS / ratio;
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const out = new AudioBuffer({ length: buffer.length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const x = buffer.getChannelData(ch);
    const stretchedLen = Math.ceil(x.length * ratio) + N;
    const y = new Float32Array(stretchedLen);
    const norm = new Float32Array(stretchedLen);
    for (let s = 0, a = 0; a + N < x.length; s += hopS, a += hopA) {
      const ai = Math.floor(a);
      for (let i = 0; i < N; i++) {
        y[s + i] += x[ai + i] * win[i];
        norm[s + i] += win[i];
      }
    }
    for (let i = 0; i < stretchedLen; i++) if (norm[i] > 1e-3) y[i] /= norm[i];
    // resample back to the original length (this is what moves the pitch)
    const dst = out.getChannelData(ch);
    for (let i = 0; i < dst.length; i++) {
      const p = i * ratio;
      const j = Math.floor(p);
      const f = p - j;
      dst[i] = (y[j] || 0) * (1 - f) + (y[j + 1] || 0) * f;
    }
  }
  if (key) processedCache.set(key, out);
  return out;
}

function impulse(ctx, seconds = 2.5, decay = 3) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

function distortion(ctx, amount) {
  const ws = ctx.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / n) * 2 - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  ws.curve = curve;
  return ws;
}

/** Chain of nodes for a clip's EQ / clean-up / voice effect. Returns [input, output]. */
function effectChain(ctx, audio) {
  const nodes = [];
  const add = (n) => (nodes.push(n), n);
  const eq = audio.eq || {};
  if (eq.low) { const f = add(ctx.createBiquadFilter()); f.type = 'lowshelf'; f.frequency.value = 220; f.gain.value = eq.low; }
  if (eq.mid) { const f = add(ctx.createBiquadFilter()); f.type = 'peaking'; f.frequency.value = 1200; f.Q.value = 0.9; f.gain.value = eq.mid; }
  if (eq.high) { const f = add(ctx.createBiquadFilter()); f.type = 'highshelf'; f.frequency.value = 4500; f.gain.value = eq.high; }
  if (audio.denoise) {
    const hp = add(ctx.createBiquadFilter()); hp.type = 'highpass'; hp.frequency.value = 85;
    const lp = add(ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 9000;
    const hum = add(ctx.createBiquadFilter()); hum.type = 'notch'; hum.frequency.value = 50; hum.Q.value = 8;
    const hum2 = add(ctx.createBiquadFilter()); hum2.type = 'notch'; hum2.frequency.value = 60; hum2.Q.value = 8;
  }
  if (audio.enhance) {
    const hp = add(ctx.createBiquadFilter()); hp.type = 'highpass'; hp.frequency.value = 90;
    const pres = add(ctx.createBiquadFilter()); pres.type = 'peaking'; pres.frequency.value = 3200; pres.Q.value = 1; pres.gain.value = 4;
    const air = add(ctx.createBiquadFilter()); air.type = 'highshelf'; air.frequency.value = 9000; air.gain.value = 2;
    const comp = add(ctx.createDynamicsCompressor()); comp.threshold.value = -26; comp.ratio.value = 3.5; comp.attack.value = 0.005; comp.release.value = 0.2;
    const makeup = add(ctx.createGain()); makeup.gain.value = 1.6;
  }
  let tailIn = null, tailOut = null;
  switch (audio.voice) {
    case 'radio': {
      const bp = add(ctx.createBiquadFilter()); bp.type = 'bandpass'; bp.frequency.value = 1600; bp.Q.value = 0.8;
      add(distortion(ctx, 30));
      break;
    }
    case 'telephone': {
      const bp = add(ctx.createBiquadFilter()); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 2.2;
      break;
    }
    case 'megaphone': {
      const bp = add(ctx.createBiquadFilter()); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 1.4;
      add(distortion(ctx, 120));
      const g = add(ctx.createGain()); g.gain.value = 0.6;
      break;
    }
    case 'robot': {
      // ring modulation: multiply the signal by a 55 Hz sine
      const ring = ctx.createGain();
      ring.gain.value = 0;
      const osc = ctx.createOscillator();
      osc.frequency.value = 55;
      osc.connect(ring.gain);
      osc.start();
      nodes.push(ring);
      break;
    }
    case 'echo':
    case 'cave': {
      // dry + wet branch
      const input = ctx.createGain();
      const output = ctx.createGain();
      input.connect(output);
      if (audio.voice === 'echo') {
        const delay = ctx.createDelay(2);
        delay.delayTime.value = 0.28;
        const fb = ctx.createGain();
        fb.gain.value = 0.42;
        input.connect(delay);
        delay.connect(fb);
        fb.connect(delay);
        delay.connect(output);
      } else {
        const conv = ctx.createConvolver();
        conv.buffer = impulse(ctx, 3, 2.5);
        const wet = ctx.createGain();
        wet.gain.value = 0.7;
        input.connect(conv);
        conv.connect(wet);
        wet.connect(output);
      }
      tailIn = input;
      tailOut = output;
      break;
    }
    default:
  }
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  if (tailIn) {
    if (nodes.length) nodes[nodes.length - 1].connect(tailIn);
    else nodes.push(tailIn);
    return [nodes[0], tailOut];
  }
  return nodes.length ? [nodes[0], nodes[nodes.length - 1]] : [null, null];
}

const VOICE_PITCH = { chipmunk: 7, deep: -5 };

/** One chain after another ([in, out] pairs; [null, null] = nothing). */
function joinChains([aIn, aOut], [bIn, bOut]) {
  if (!aIn) return [bIn, bOut];
  if (!bIn) return [aIn, aOut];
  aOut.connect(bIn);
  return [aIn, bOut];
}

/** A dry + wet pair around `wetIn -> wetOut`, mixed by `mix` (0..1). */
function dryWet(ctx, wetIn, wetOut, mix) {
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  dry.gain.value = 1 - mix * 0.5;
  wet.gain.value = mix;
  input.connect(dry).connect(output);
  input.connect(wetIn);
  wetOut.connect(wet).connect(output);
  return [input, output];
}

/** Advanced mode audio effects (clip.gfx entries of the Audio group), top to bottom. */
function audioFxChain(ctx, clip, dynamics, voice) {
  if (clip.fxOff || !clip.gfx?.length) return [null, null];
  let chain = [null, null];
  const biquad = (type, f, gain = 0, q = 1) => {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.gain.value = gain;
    b.Q.value = q;
    return b;
  };
  const one = (node) => [node, node];
  // something that hums for as long as this piece of the clip plays, stopped with it
  const hum = (wave, hz) => {
    const o = ctx.createOscillator();
    o.type = ['sine', 'square', 'triangle', 'sawtooth'][wave] || 'sine';
    o.frequency.value = hz;
    o.start(voice.at);
    o.stop(voice.end);
    voice.started.push(o);
    return o;
  };
  const amount = (value) => {
    const g = ctx.createGain();
    g.gain.value = value;
    return g;
  };
  const db = (v) => Math.pow(10, v / 20);
  const mixed = (inp, out, mix) => {
    const input = ctx.createGain(), output = ctx.createGain();
    input.connect(amount(1 - mix)).connect(output);
    input.connect(inp);
    out.connect(amount(mix)).connect(output);
    return [input, output];
  };
  const series = (...nodes) => {
    for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
    return [nodes[0], nodes[nodes.length - 1]];
  };
  for (const e of clip.gfx) {
    if (e.enabled === false) continue;
    const v = e.params || {};
    let part = null;
    switch (e.type) {
      case 'bassTreble': part = series(biquad('lowshelf', 200, v.bass || 0), biquad('highshelf', 4000, v.treble || 0)); break;
      case 'highLowPass': part = one(biquad(v.mode ? 'lowpass' : 'highpass', v.cutoff || 2000, 0, 0.707)); break;
      case 'parametricEq': part = series(biquad('peaking', v.f1 || 120, v.g1 || 0, v.q || 1), biquad('peaking', v.f2 || 1000, v.g2 || 0, v.q || 1), biquad('peaking', v.f3 || 6000, v.g3 || 0, v.q || 1)); break;
      case 'audioDelay': {
        const d = ctx.createDelay(2.5), fb = ctx.createGain();
        d.delayTime.value = Math.max(0.01, Math.min(2.4, v.time ?? 0.3));
        fb.gain.value = Math.max(0, Math.min(0.95, (v.feedback ?? 40) / 100));
        d.connect(fb).connect(d);
        part = dryWet(ctx, d, d, (v.mix ?? 35) / 100);
        break;
      }
      case 'reverb': {
        const conv = ctx.createConvolver();
        conv.buffer = impulse(ctx, Math.max(0.1, v.size ?? 2), v.decay ?? 3);
        part = dryWet(ctx, conv, conv, (v.mix ?? 30) / 100);
        break;
      }
      case 'compressor':
      case 'gate':
      case 'deesser': {
        const node = dynamics ? dynamicsNode(ctx, e.type, v) : null;
        if (node) part = one(node);
        break;
      }
      case 'distortion': {
        const shape = ctx.createWaveShaper(), n = 2048, curve = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * 2 - 1;
          curve[i] = v.kind === 1 ? Math.max(-0.8, Math.min(0.8, x * 4)) : v.kind === 2 ? Math.sign(x) * (1 - Math.exp(-Math.abs(x) * 8)) : (Math.tanh(x * 3 + 0.3) - Math.tanh(0.3)) / 1.3;
        }
        shape.curve = curve;
        shape.oversample = '4x';
        const pre = amount(db(v.drive ?? 18) / 2), tone = biquad('lowpass', v.tone ?? 6000, 0, 0.707), post = amount(db(v.level ?? -6));
        series(pre, shape, tone, post);
        part = mixed(pre, post, (v.mix ?? 100) / 100);
        break;
      }
      case 'flangeChorus': {
        const inp = ctx.createGain(), out = ctx.createGain(), voices = Math.max(1, Math.min(6, Math.round(v.voices ?? 2)));
        for (let i = 0; i < voices; i++) {
          const d = ctx.createDelay(0.5), base = ((v.delay ?? 12) * (i + 1)) / voices / 1000, deep = Math.min((v.depth ?? 3) / 1000, base * 0.95);
          d.delayTime.value = Math.max(0.0005, base);
          // each voice at a pace of its own, so they don't move together
          hum(0, (v.rate ?? 0.6) * (1 + i * 0.17)).connect(amount(deep)).connect(d.delayTime);
          inp.connect(d);
          d.connect(amount(1 / Math.sqrt(voices))).connect(out);
          if (v.feedback > 0) d.connect(amount(Math.min(0.9, v.feedback / 100) / voices)).connect(d);
        }
        part = mixed(inp, out, (v.mix ?? 50) / 100);
        break;
      }
      case 'modulator': {
        const lfo = hum(v.wave ? 2 : 0, v.rate ?? 5), d = ctx.createDelay(0.1), g = ctx.createGain(), deep = Math.max(0, v.pitch ?? 2) / 1000, trem = Math.max(0, Math.min(1, (v.level ?? 40) / 100));
        d.delayTime.value = deep + 0.0005;
        lfo.connect(amount(deep)).connect(d.delayTime);
        g.gain.value = 1 - trem / 2;
        lfo.connect(amount(trem / 2)).connect(g.gain);
        part = series(d, g);
        break;
      }
      case 'tone': {
        const input = ctx.createGain(), out = ctx.createGain(), notes = [v.f1, v.f2, v.f3].filter((f) => f > 0);
        if (!v.only) input.connect(out);
        for (const f of notes) hum(v.wave || 0, f).connect(amount((v.level ?? 30) / 100 / notes.length)).connect(out);
        part = [input, out];
        break;
      }
      case 'stereoMixer': {
        const g = ctx.createGain();
        g.gain.value = Math.max(0, (v.level ?? 100) / 100);
        const pan = ctx.createStereoPanner();
        pan.pan.value = Math.max(-1, Math.min(1, (v.pan || 0) / 100));
        part = series(g, pan);
        break;
      }
      default:
    }
    if (part) chain = joinChains(chain, part);
  }
  return chain;
}

/** RMS envelope of a buffer at `hop` seconds. */
export function envelope(buffer, hop = 0.02) {
  const step = Math.max(1, Math.floor(buffer.sampleRate * hop));
  const n = Math.ceil(buffer.length / step);
  const out = new Float32Array(n);
  const chs = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  for (let i = 0; i < n; i++) {
    let sum = 0, count = 0;
    const end = Math.min(buffer.length, (i + 1) * step);
    for (let j = i * step; j < end; j += 2) {
      for (const ch of chs) sum += ch[j] * ch[j];
      count += chs.length;
    }
    out[i] = Math.sqrt(sum / Math.max(1, count));
  }
  return out;
}

const ENV_HOP = 0.05;
const envCache = new Map();

/** Decode everything the mix needs, so scheduling afterwards is instant. */
export async function prepareMix(doc) {
  await Promise.all(audibleClips(doc).map((i) => getAudioBuffer(i.clip.mediaId)));
}
/**
 * Ducking: where any voice clip is talking, clips with `audio.duck` drop by `depth`.
 * Returns fn(timelineTime) -> multiplier, or null when nothing ducks.
 */
export async function duckingCurve(doc, items, depth = 0.25) {
  const ducked = items.filter((i) => i.clip.audio?.duck);
  if (!ducked.length) return null;
  // what ducks the rest: speech (type "Dialogue" in Properties > Audio, or untagged clips)
  const voices = items.filter((i) => !i.clip.audio?.duck && !['music', 'sfx', 'ambience'].includes(i.clip.audio?.role));
  const end = Math.max(...items.map((i) => clipEnd(i.clip) + i.offset), 0);
  const n = Math.ceil(end / ENV_HOP) + 1;
  const active = new Float32Array(n);
  for (const { clip, offset, from, to } of voices) {
    const buf = await getAudioBuffer(clip.mediaId);
    if (!buf) continue;
    if (!envCache.has(clip.mediaId)) envCache.set(clip.mediaId, envelope(buf, ENV_HOP / 2));
    const env = envCache.get(clip.mediaId);
    const start = clip.start + offset;
    for (let i = Math.floor(Math.max(from, start) / ENV_HOP); i < Math.min(n, Math.ceil(Math.min(to, start + clip.duration) / ENV_HOP)); i++) {
      const src = sourceTimeAt(clip, i * ENV_HOP - start);
      const v = env[Math.floor(src / (ENV_HOP / 2))] || 0;
      if (v * clip.audio.volume > 0.02) active[i] = 1;
    }
  }
  // attack 0.1 s, release 0.5 s
  const g = new Float32Array(n);
  let level = 0;
  for (let i = 0; i < n; i++) {
    const target = active[i];
    level += (target - level) * (target > level ? ENV_HOP / 0.1 : ENV_HOP / 0.5);
    level = Math.max(0, Math.min(1, level));
    g[i] = 1 - (1 - depth) * level;
  }
  return (t) => g[Math.max(0, Math.min(n - 1, Math.round(t / ENV_HOP)))];
}

/**
 * Schedule the project's audio in `ctx`, starting at context time `when`, playing timeline
 * [from, to). Returns the started nodes (to stop them later).
 */
export async function scheduleMix(ctx, doc, { from, to, when, destination, busFor }) {
  const items = audibleClips(doc);
  // the mixer: each track's channel (volume, pan) into the master fader
  if (!busFor) {
    const buses = makeBuses(ctx, doc, destination);
    busFor = (id) => buses.track(id);
  }
  const duck = await duckingCurve(doc, items);
  const usesDynamics = items.some(({ clip }) => !clip.fxOff && clip.gfx?.some((e) => e.enabled !== false && DYNAMICS.includes(e.type)));
  const dynamics = usesDynamics && (await prepareDynamics(ctx));
  const started = [];
  for (const { clip, offset, bus: busId, from: shownFrom, to: shownTo } of items) {
    const start = clip.start + offset;
    const end = start + clip.duration;
    if (Math.min(end, shownTo) <= from || Math.max(start, shownFrom) >= to) continue;
    let buffer = await getAudioBuffer(clip.mediaId);
    if (!buffer) continue;
    const pitch = (clip.audio.pitch || 0) + (VOICE_PITCH[clip.audio.voice] || 0);
    if (pitch) buffer = pitchShift(buffer, pitch, `${clip.mediaId}:p${pitch}`);
    // the Backwards audio effect (Advanced mode) turns the sound around, the picture stays
    const backwards = clip.gfx?.some((e) => e.type === 'backwards' && e.enabled !== false) && !clip.fxOff;
    const rev = !!clip.reverse !== !!backwards;
    if (rev) buffer = reversed(buffer, `${clip.mediaId}:r${pitch}`);
    // time remapping drives the rate the way a speed ramp does
    const curved = clip.ramp || clip.keyframes?.remap?.length;

    const playFrom = Math.max(from, start, shownFrom);
    const playTo = Math.min(to, end, shownTo);
    const local0 = playFrom - start;
    const srcT = sourceTimeAt(clip, local0);
    const offsetInBuffer = rev ? buffer.duration - srcT : srcT;
    if (offsetInBuffer < 0 || offsetInBuffer >= buffer.duration) continue;
    const at = when + (playFrom - from);
    const dur = playTo - playFrom;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (curved) {
      const steps = Math.max(2, Math.ceil(dur * 20));
      const curve = new Float32Array(steps).map((_, i) => Math.max(0.0625, rateAt(clip, local0 + (i / (steps - 1)) * dur)));
      src.playbackRate.setValueCurveAtTime(curve, at, Math.max(0.01, dur));
    } else src.playbackRate.value = clip.speed;

    const gain = ctx.createGain();
    const steps = Math.max(2, Math.ceil(dur * 30));
    const fadeIn = clip.audio.fadeIn || 0;
    const fadeOut = clip.audio.fadeOut || 0;
    const curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const local = local0 + (i / (steps - 1)) * dur;
      let v = valueAt(clip, 'volume', local);
      if (fadeIn > 0 && local < fadeIn) v *= local / fadeIn;
      if (fadeOut > 0 && clip.duration - local < fadeOut) v *= Math.max(0, (clip.duration - local) / fadeOut);
      if (duck && clip.audio.duck) v *= duck(start + local);
      curve[i] = Math.max(0, v);
    }
    gain.gain.setValueCurveAtTime(curve, at, Math.max(0.01, dur));

    src.connect(gain);
    const bus = busFor(busId) || destination;
    const [fxIn, fxOut] = joinChains(effectChain(ctx, clip.audio), audioFxChain(ctx, clip, dynamics, { at, end: at + dur + 0.01, started }));
    if (fxIn) {
      gain.connect(fxIn);
      fxOut.connect(bus);
    } else gain.connect(bus);
    src.start(at, offsetInBuffer, rev || curved ? undefined : Math.max(0.01, dur * clip.speed));
    src.stop(at + dur + 0.01);
    started.push(src);
  }
  return started;
}

/* ---- mixer ------------------------------------------------------------------------------- */

/** Fader dB -> gain. At or below -60 dB the channel is off. */
export const dbGain = (db) => (db == null ? 1 : db <= -60 ? 0 : Math.pow(10, db / 20));
const trackPan = (t) => Math.max(-1, Math.min(1, (t?.pan || 0) / 100));

/** One channel strip: volume -> pan, optionally metered, into `out`. */
function makeChannel(ctx, out, meter) {
  const gain = ctx.createGain();
  const pan = ctx.createStereoPanner();
  gain.connect(pan).connect(out);
  let analyser = null;
  if (meter) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    pan.connect(analyser);
  }
  return { gain, pan, analyser };
}

/** Buses for an offline render (export): built once, set to the project's mixer settings. */
function makeBuses(ctx, doc, destination) {
  const master = ctx.createGain();
  master.gain.value = dbGain(doc.settings?.masterVolume ?? 0);
  master.connect(destination);
  const map = new Map();
  return {
    track(id) {
      if (!map.has(id)) {
        const t = doc.tracks.find((x) => x.id === id);
        const ch = makeChannel(ctx, master, false);
        ch.gain.gain.value = dbGain(t?.volume ?? 0);
        ch.pan.pan.value = trackPan(t);
        map.set(id, ch);
      }
      return map.get(id).gain;
    },
  };
}

/**
 * Only the mixer settings changed (faders, pan, master): the live mix can follow without a restart.
 * Every commit copies the whole document, so this compares content: first the small parts (tracks,
 * settings) to see that a mixer value moved at all, then the rest to see that nothing else did.
 */
export function mixOnlyChange(prev, doc) {
  if (!prev || !doc || prev.tracks.length !== doc.tracks.length) return false;
  const { masterVolume: a, ...sa } = prev.settings || {};
  const { masterVolume: b, ...sb } = doc.settings || {};
  if (JSON.stringify(sa) !== JSON.stringify(sb)) return false;
  let moved = a !== b;
  for (let i = 0; i < doc.tracks.length; i++) {
    const { volume: v1, pan: p1, ...r1 } = prev.tracks[i];
    const { volume: v2, pan: p2, ...r2 } = doc.tracks[i];
    if (JSON.stringify(r1) !== JSON.stringify(r2)) return false;
    if (v1 !== v2 || p1 !== p2) moved = true;
  }
  if (!moved) return false;
  const rest = (d) => JSON.stringify({ ...d, tracks: null, settings: null, updatedAt: null });
  return rest(prev) === rest(doc);
}

/** Live preview audio with a level meter. */
// dragging the playhead: how much sound each moment plays, and how often (seconds)
const GRAIN = 0.12;
const GRAIN_EVERY = 0.07;

export class AudioPlayer {
  constructor() {
    this.ctx = null;
    this.sources = [];
    this.startCtx = 0;
    this.startTime = 0;
    this.generation = 0;
  }

  init() {
    if (this.ctx) return this.ctx;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    const splitter = ctx.createChannelSplitter(2);
    this.analysers = [ctx.createAnalyser(), ctx.createAnalyser()];
    this.analysers.forEach((a) => (a.fftSize = 1024));
    this.master.connect(splitter);
    splitter.connect(this.analysers[0], 0);
    splitter.connect(this.analysers[1], 1);
    // monitor level: after the meter, so muting the preview never changes what the meter shows
    this.monitor = ctx.createGain();
    this.master.connect(this.monitor);
    this.monitor.connect(ctx.destination);
    this.applyMonitor();
    // mixer: track channels -> master fader -> the meters / monitor above
    this.masterBus = ctx.createGain();
    this.masterBus.connect(this.master);
    this.channels = new Map();
    this.buf = new Float32Array(1024);
    return ctx;
  }

  async play(doc, from, to) {
    const ctx = this.init();
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    this.stop();
    const gen = ++this.generation;
    // hold the clock at `from` until the sound actually starts
    this.startTime = from;
    this.startCtx = Number.POSITIVE_INFINITY;
    await prepareMix(doc);
    if (gen !== this.generation) return;
    const when = ctx.currentTime + 0.06;
    this.startCtx = when;
    this.startTime = from;
    this.applyMix(doc, true);
    const sources = await scheduleMix(ctx, doc, { from, to, when, destination: this.masterBus, busFor: (id) => this.channel(id).gain });
    if (gen !== this.generation) sources.forEach((s) => s.stop());
    else this.sources = sources;
  }

  /**
   * Play the moment at `t` (the playhead is being dragged). The playback clock isn't touched. Calls
   * that come while one is being prepared wait for it, and only the last of them plays.
   */
  async scrub(doc, t) {
    this.scrubNext = { doc, t };
    if (this.scrubbing) return;
    this.scrubbing = true;
    try {
      while (this.scrubNext) {
        const { doc: d, t: at } = this.scrubNext;
        this.scrubNext = null;
        const gen = this.generation;
        const ctx = this.init();
        if (ctx.state !== 'running') await ctx.resume().catch(() => {});
        if (!audibleClips(d).some(({ clip, offset }) => at + GRAIN > clip.start + offset && at < clipEnd(clip) + offset)) {
          this.stopGrains();
          continue;
        }
        this.applyMix(d, true);
        const when = ctx.currentTime + 0.01;
        // each moment fades in and out, so cutting from one to the next never clicks
        const fades = new Map();
        const fade = (id) => {
          if (!fades.has(id)) {
            const g = ctx.createGain();
            g.connect(this.channel(id).gain);
            fades.set(id, g);
          }
          return fades.get(id);
        };
        const sources = await scheduleMix(ctx, d, { from: at, to: at + GRAIN, when, destination: this.masterBus, busFor: fade });
        const now = ctx.currentTime;
        // playback started, or decoding took so long that this moment is over
        if (gen !== this.generation || now > when + GRAIN / 2) {
          sources.forEach((s) => s.stop());
          fades.forEach((g) => g.disconnect());
          continue;
        }
        this.stopGrains();
        for (const g of fades.values()) {
          g.gain.setValueAtTime(0, now);
          g.gain.linearRampToValueAtTime(1, Math.max(now, when) + 0.01);
          g.gain.setValueAtTime(1, when + GRAIN - 0.03);
          g.gain.linearRampToValueAtTime(0, when + GRAIN);
        }
        const grain = { sources, fades: [...fades.values()] };
        this.grain = grain;
        setTimeout(() => {
          if (this.grain === grain) this.grain = null;
          grain.fades.forEach((g) => g.disconnect());
        }, (GRAIN + 0.1) * 1000);
        await new Promise((r) => setTimeout(r, GRAIN_EVERY * 1000));
      }
    } catch (e) {
      console.warn('[studio] scrub sound', e);
    } finally {
      this.scrubbing = false;
    }
  }

  /** Fade out the moment that is playing. */
  stopGrains() {
    const g = this.grain;
    if (!g) return;
    this.grain = null;
    const now = this.ctx.currentTime;
    for (const f of g.fades) {
      f.gain.cancelScheduledValues(now);
      f.gain.setTargetAtTime(0, now, 0.005);
    }
    for (const s of g.sources) s.stop(now + 0.03);
  }

  /** A track's channel strip in the live mix (made on first use). */
  channel(id) {
    if (!this.channels.has(id)) this.channels.set(id, makeChannel(this.ctx, this.masterBus, true));
    return this.channels.get(id);
  }

  /** Follow the mixer's faders and pan (smoothly, so moving a fader while playing never clicks). */
  applyMix(doc, instant = false) {
    if (!this.ctx || !doc) return;
    const now = this.ctx.currentTime;
    const to = (param, v) => (instant ? param.setValueAtTime(v, now) : param.setTargetAtTime(v, now, 0.02));
    to(this.masterBus.gain, dbGain(doc.settings?.masterVolume ?? 0));
    for (const t of doc.tracks) {
      const ch = this.channel(t.id);
      to(ch.gain.gain, dbGain(t.volume ?? 0));
      to(ch.pan.pan, trackPan(t));
    }
  }

  /** Peak level of each track's channel in dBFS (after its fader), for the mixer's meters. */
  trackLevels() {
    const out = {};
    if (!this.channels) return out;
    const buf = this.mbuf || (this.mbuf = new Float32Array(512));
    for (const [id, ch] of this.channels) {
      ch.analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
      out[id] = 20 * Math.log10(peak || 1e-6);
    }
    return out;
  }

  /** Preview volume (0..1) and mute; only what you hear, never the export. */
  setMonitor(volume, muted) {
    this.monitorLevel = muted ? 0 : Math.max(0, Math.min(1, volume));
    this.applyMonitor();
  }

  applyMonitor() {
    if (!this.monitor) return;
    const v = this.monitorLevel ?? 1;
    // a short ramp so changing it never clicks
    this.monitor.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.015);
  }

  /** Jump the clock to `t` now and hold it there until playback is scheduled again (a seek while playing). */
  hold(t) {
    this.stop();
    this.startTime = t;
    this.startCtx = Number.POSITIVE_INFINITY;
  }

  /** Timeline time from the audio clock (falls back to the start time before it begins). */
  now() {
    if (!this.ctx) return this.startTime;
    return this.startTime + Math.max(0, this.ctx.currentTime - this.startCtx);
  }

  /** Is the clock moving, or about to within `lead` seconds? (It waits at the start time until the sound is ready.) */
  running(lead = 0) {
    return !!this.ctx && this.ctx.currentTime >= this.startCtx - lead;
  }

  stop() {
    this.generation++;
    this.scrubNext = null;
    this.stopGrains();
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {}
    }
    this.sources = [];
  }

  /** Peak level per channel in dBFS. */
  levels() {
    if (!this.analysers) return [-Infinity, -Infinity];
    return this.analysers.map((a) => {
      a.getFloatTimeDomainData(this.buf);
      let peak = 0;
      for (let i = 0; i < this.buf.length; i++) peak = Math.max(peak, Math.abs(this.buf[i]));
      return 20 * Math.log10(peak || 1e-6);
    });
  }
}

/** Render the whole mix offline (export / audio-only export). */
export async function renderMix(doc, from, to, sampleRate = 48000) {
  const length = Math.max(1, Math.ceil((to - from) * sampleRate));
  const ctx = new OfflineAudioContext(2, length, sampleRate);
  await scheduleMix(ctx, doc, { from, to, when: 0, destination: ctx.destination });
  return ctx.startRendering();
}

// ---- analysis ------------------------------------------------------------------------------

/** Onset / beat times in seconds of the buffer. */
export function detectBeats(buffer, sensitivity = 1.4) {
  const hop = 0.0116;
  const env = envelope(buffer, hop);
  const flux = new Float32Array(env.length);
  for (let i = 1; i < env.length; i++) flux[i] = Math.max(0, env[i] - env[i - 1]);
  const beats = [];
  const win = 43; // ~0.5 s
  let last = -1;
  for (let i = 1; i < flux.length - 1; i++) {
    let sum = 0;
    for (let j = Math.max(0, i - win); j < Math.min(flux.length, i + win); j++) sum += flux[j];
    const mean = sum / (Math.min(flux.length, i + win) - Math.max(0, i - win));
    const t = i * hop;
    if (flux[i] > mean * sensitivity + 0.002 && flux[i] >= flux[i - 1] && flux[i] >= flux[i + 1] && t - last > 0.22) {
      beats.push(t);
      last = t;
    }
  }
  return beats;
}

/** Quiet stretches [start, end] (source seconds) longer than `minDur`, shrunk by `pad`. */
export function detectSilence(buffer, thresholdDb = -38, minDur = 0.6, pad = 0.12) {
  const hop = 0.02;
  const env = envelope(buffer, hop);
  const th = Math.pow(10, thresholdDb / 20);
  const out = [];
  let startI = -1;
  for (let i = 0; i <= env.length; i++) {
    const quiet = i < env.length && env[i] < th;
    if (quiet && startI < 0) startI = i;
    if (!quiet && startI >= 0) {
      const a = startI * hop, b = i * hop;
      if (b - a >= minDur) out.push([a + pad, b - pad]);
      startI = -1;
    }
  }
  return out;
}

// ---- encoding ------------------------------------------------------------------------------

export function encodeWav(buffer) {
  const ch = buffer.numberOfChannels;
  const len = buffer.length;
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  out.setUint32(4, 36 + len * ch * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, buffer.sampleRate, true);
  out.setUint32(28, buffer.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  w(36, 'data');
  out.setUint32(40, len * ch * 2, true);
  const data = Array.from({ length: ch }, (_, i) => buffer.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

// ---- built-in libraries (synthesised) -------------------------------------------------------

function noiseBuffer(ctx, seconds) {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function env(param, t, a, peak, d, end = 0.0001) {
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(peak, t + a);
  param.exponentialRampToValueAtTime(end, t + a + d);
}

function tone(ctx, out, { type = 'sine', f, f2, t, a = 0.005, d = 0.3, peak = 0.5 }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  const g = ctx.createGain();
  env(g.gain, t, a, peak, d);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + a + d + 0.05);
}

function noise(ctx, out, { t, a = 0.005, d = 0.2, peak = 0.4, type = 'highpass', f = 1000, f2, q = 1 }) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx, a + d + 0.1);
  const filt = ctx.createBiquadFilter();
  filt.type = type;
  filt.Q.value = q;
  filt.frequency.setValueAtTime(f, t);
  if (f2) filt.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  const g = ctx.createGain();
  env(g.gain, t, a, peak, d);
  s.connect(filt).connect(g).connect(out);
  s.start(t);
}

const SFX = {
  whoosh: [1.2, (c, o) => noise(c, o, { t: 0, a: 0.5, d: 0.6, peak: 0.6, type: 'bandpass', f: 300, f2: 4000, q: 2 })],
  swoosh: [1.0, (c, o) => noise(c, o, { t: 0, a: 0.3, d: 0.6, peak: 0.6, type: 'bandpass', f: 5000, f2: 250, q: 2 })],
  pop: [0.3, (c, o) => tone(c, o, { f: 900, f2: 200, t: 0, d: 0.12, peak: 0.8 })],
  ding: [1.6, (c, o) => { tone(c, o, { f: 1318, t: 0, d: 1.4, peak: 0.4 }); tone(c, o, { f: 2636, t: 0, d: 0.8, peak: 0.12 }); }],
  click: [0.15, (c, o) => noise(c, o, { t: 0, d: 0.03, peak: 0.8, f: 2000 })],
  boom: [2.2, (c, o) => { tone(c, o, { f: 90, f2: 30, t: 0, d: 1.8, peak: 1 }); noise(c, o, { t: 0, d: 0.8, peak: 0.5, type: 'lowpass', f: 600, f2: 80 }); }],
  riser: [3.2, (c, o) => { noise(c, o, { t: 0, a: 2.9, d: 0.2, peak: 0.5, type: 'bandpass', f: 200, f2: 6000, q: 3 }); tone(c, o, { type: 'sawtooth', f: 110, f2: 880, t: 0, a: 2.9, d: 0.2, peak: 0.12 }); }],
  notification: [0.8, (c, o) => { tone(c, o, { f: 880, t: 0, d: 0.25, peak: 0.4 }); tone(c, o, { f: 1320, t: 0.15, d: 0.4, peak: 0.4 }); }],
  typing: [2.0, (c, o) => { for (let i = 0; i < 16; i++) noise(c, o, { t: i * 0.11 + Math.random() * 0.04, d: 0.025, peak: 0.5, f: 2500 + Math.random() * 1500 }); }],
  heartbeat: [2.0, (c, o) => { for (const t of [0, 0.25, 1, 1.25]) tone(c, o, { f: 60, f2: 40, t, d: 0.18, peak: t % 1 ? 0.6 : 1 }); }],
  camera: [0.5, (c, o) => { noise(c, o, { t: 0, d: 0.05, peak: 0.8, f: 3000 }); noise(c, o, { t: 0.12, d: 0.08, peak: 0.6, f: 1500 }); }],
  glitch: [1.0, (c, o) => { for (let i = 0; i < 10; i++) tone(c, o, { type: 'square', f: 100 + Math.random() * 1500, t: i * 0.08, d: 0.05, peak: 0.2 }); }],
};

/** Render a built-in sound effect to an AudioBuffer. */
export async function synthSfx(id) {
  const [len, fn] = SFX[id] || SFX.pop;
  const ctx = new OfflineAudioContext(2, Math.ceil(48000 * len), 48000);
  const out = ctx.createGain();
  out.connect(ctx.destination);
  fn(ctx, out);
  return ctx.startRendering();
}

const CHORDS = [[0, 4, 7, 11], [5, 9, 12, 16], [9, 12, 16, 19], [7, 11, 14, 17]];
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

const CHORDS_B = [CHORDS[2], CHORDS[1], CHORDS[0], CHORDS[3]];

/**
 * Render a built-in music bed to an AudioBuffer of exactly `seconds`. Long ones start without drums,
 * change every eight bars (other chords, a small melody on top), and all end on the home chord at the
 * start of a bar and fade, instead of stopping in the middle.
 */
export async function synthMusic(style, bpm, seconds) {
  const beat = 60 / bpm;
  const bar = beat * 4;
  const ctx = new OfflineAudioContext(2, Math.ceil(48000 * seconds), 48000);
  const bus = ctx.createGain();
  bus.gain.value = 0.7;
  const comp = ctx.createDynamicsCompressor();
  bus.connect(comp).connect(ctx.destination);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = style === 'lofi' ? 1800 : 9000;
  lp.connect(bus);
  const root = { lofi: 57, upbeat: 60, cinematic: 50, trap: 54, corporate: 62, ambient: 48 }[style] || 60;
  const pad = style === 'cinematic' || style === 'ambient';

  // the last chord: at the last bar that leaves it time to ring
  let bars = Math.floor(seconds / bar);
  if (bars > 1 && seconds - bars * bar < 1.5) bars -= 1;
  const end = bars * bar;
  const tail = seconds - end;
  const intro = bars >= 12 ? 2 : 0;

  for (let i = 0; i < bars; i++) {
    const t0 = i * bar;
    const other = Math.floor(i / 8) % 2 === 1;
    const chord = (other ? CHORDS_B : CHORDS)[i % 4];
    // pads / keys
    for (const n of chord) {
      tone(ctx, lp, { type: pad ? 'sawtooth' : 'triangle', f: midi(root + n), t: t0, a: pad ? 1.2 : 0.01, d: Math.max(0.3, bar - (pad ? 1.2 : 0.2)), peak: pad ? 0.05 : 0.08 });
      if (style === 'corporate') for (let k = 1; k < 4; k++) tone(ctx, lp, { type: 'triangle', f: midi(root + n + 12), t: t0 + k * beat, d: beat * 0.8, peak: 0.04 });
    }
    // the melody of the second part
    if (other) for (let k = 0; k < (pad ? 2 : 8); k++) tone(ctx, lp, { type: 'sine', f: midi(root + 12 + chord[(k * 3 + i) % 4]), t: t0 + (k * bar) / (pad ? 2 : 8), a: pad ? 0.4 : 0.01, d: pad ? beat : beat * 0.45, peak: 0.07 });
    // bass
    if (style !== 'ambient') tone(ctx, lp, { type: style === 'trap' ? 'sine' : 'square', f: midi(root - 24 + chord[0]), t: t0, d: beat * (style === 'trap' ? 3 : 1.8), peak: style === 'trap' ? 0.6 : 0.12 });
    if (pad || i < intro) continue;
    const fill = i % 8 === 7; // the drums make room before the next part
    for (let b = 0; b < 4; b++) {
      const t = t0 + b * beat;
      const kick = style === 'upbeat' || style === 'corporate' || b % 2 === 0;
      if (kick && !(fill && b > 1)) tone(ctx, bus, { f: 120, f2: 45, t, d: 0.25, peak: 0.9 });
      if (b % 2 === 1) noise(ctx, bus, { t, d: style === 'lofi' ? 0.12 : 0.18, peak: 0.35, type: 'bandpass', f: 1800, q: 0.8 });
      const hats = style === 'trap' ? 6 : 2;
      for (let h = 0; h < hats; h++) noise(ctx, bus, { t: t + (h * beat) / hats, d: 0.03, peak: 0.12, f: 7000 });
    }
  }

  const ring = Math.max(0.2, tail - 0.1);
  for (const n of [0, 4, 7, 12]) tone(ctx, lp, { type: pad ? 'sawtooth' : 'triangle', f: midi(root + n), t: end, a: pad ? Math.min(0.6, ring / 3) : 0.01, d: ring, peak: pad ? 0.06 : 0.1 });
  if (style !== 'ambient') tone(ctx, lp, { type: 'sine', f: midi(root - 24), t: end, d: ring, peak: 0.35 });
  const fade = Math.min(2, tail * 0.7);
  bus.gain.setValueAtTime(0.7, seconds - fade);
  bus.gain.linearRampToValueAtTime(0, seconds);
  return ctx.startRendering();
}
