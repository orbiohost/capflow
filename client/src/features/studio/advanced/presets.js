/*
 * Effect presets (After Effects "Animation Presets"): a stack of effects with their settings, and
 * the keyframes / expressions on their parameters, or a layer's whole animation. Built-in ones below; the user's own are saved
 * in the studio preferences (prefs.fxPresets).
 */
import { GFX_BY_TYPE, makeEffect } from '../engine/gfx/effects';
import { effectFits } from './comp';

const fx = (type, params = {}, expr) => ({ type, params, ...(expr ? { expr } : {}) });

export const BUILT_IN_PRESETS = [
  { name: 'Soft glow', group: 'Looks', effects: [fx('glow', { threshold: 55, radius: 40, intensity: 0.8 })] },
  { name: 'Neon', group: 'Looks', effects: [fx('hueSaturation', { saturation: 40 }), fx('glow', { threshold: 30, radius: 30, intensity: 2.2 })] },
  { name: 'Cinematic', group: 'Looks', effects: [fx('lumetri', { contrast: 18, saturation: 88, temperature: -6, faded: 8, vignette: -1.2 })] },
  { name: 'Teal & orange', group: 'Looks', effects: [fx('curves', { curve: { m: [[0, 0], [0.25, 0.2], [0.75, 0.82], [1, 1]], r: [[0, 0], [0.5, 0.52], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0.04], [0.5, 0.5], [1, 0.92]] } }), fx('vibrance', { vibrance: 25 })] },
  { name: 'Black & white film', group: 'Looks', effects: [fx('blackWhite'), fx('levels', { inBlack: 14, inWhite: 238, gamma: 1.05 }), fx('addGrain', { intensity: 0.6 }), fx('vignette', { amount: 45 })] },
  { name: 'Dreamy', group: 'Looks', effects: [fx('gaussianBlur', { blurriness: 3 }), fx('glow', { threshold: 45, radius: 60, intensity: 1 }), fx('lumetri', { faded: 20, saturation: 90 })] },
  { name: 'Retro VHS', group: 'Looks', effects: [fx('waveWarp', { height: 2, width: 300, speed: 0.6 }), fx('noise', { amount: 8 }), fx('lumetri', { saturation: 130, faded: 15, temperature: 10 })] },
  { name: 'Soft drop shadow', group: 'Layer styles', effects: [fx('dropShadow', { opacity: 55, distance: 18, softness: 30 })] },
  { name: 'Hard shadow', group: 'Layer styles', effects: [fx('dropShadow', { opacity: 85, distance: 10, softness: 0 })] },
  { name: 'Heat haze', group: 'Animated', effects: [fx('turbulentDisplace', { amount: 8, size: 60, complexity: 2 }, { evolution: 'time * 180' })] },
  { name: 'Wobble', group: 'Animated', effects: [fx('waveWarp', { height: 6, width: 120, speed: 1.5 })] },
  { name: 'Flicker', group: 'Animated', effects: [fx('exposure', {}, { exposure: 'wiggle(12, 0.4)' })] },
  { name: 'Drift (fractal clouds)', group: 'Animated', effects: [fx('fractalNoise', { scale: 300, contrast: 140, complexity: 5 }, { evolution: 'time * 60', offsetX: 'time * 40' })] },
  { name: 'Sparkle burst', group: 'Animated', effects: [fx('particles', { rate: 120, life: 1.4, velocity: 420, spread: 360, gravity: 200, size: 8, sizeEnd: 0, color: '#fff3b0', colorEnd: '#ff6b35', composite: 1 })] },
  { name: 'Wipe in', group: 'Transitions', effects: [fx('linearWipe', { completion: 0, angle: 90, feather: 60 })], keys: { 0: { completion: [{ t: 0, v: 100, ease: 'easeOut' }, { t: 0.8, v: 0, ease: 'linear' }] } } },
];

/**
 * Behaviours: movement made of expressions, with its settings as controls on the layer (Expression
 * controls), so nothing needs keyframes. `layer` presets can hold anything of a layer's animation:
 *   { controls, expr, keys, transform, text, masks }
 * keys / expr use the layer's own keys; an expression finds its control by name.
 */
const ctl = (name, value, type = 'slider') => ({ name, value, type });
const S2 = (name) => `effect("${name}")()`;
export const BEHAVIOURS = [
  { name: 'Drift over', controls: [ctl('Drift speed', 60), ctl('Drift direction', 0, 'angle')], expr: { position: `a = degreesToRadians(${S2('Drift direction')})\nd = (time - inPoint) * ${S2('Drift speed')}\n[value[0] + Math.cos(a) * d, value[1] + Math.sin(a) * d]` } },
  { name: 'Wiggle position', controls: [ctl('Wiggles a second', 1.5), ctl('Wiggle distance', 40)], expr: { position: `wiggle(${S2('Wiggles a second')}, ${S2('Wiggle distance')})` } },
  { name: 'Wiggle rotation', controls: [ctl('Turns a second', 1), ctl('Turn angle', 12)], expr: { rotation: `wiggle(${S2('Turns a second')}, ${S2('Turn angle')})` } },
  { name: 'Wiggle scale', controls: [ctl('Pulses a second', 1.5), ctl('Pulse size', 10)], expr: { scale: `w = noise((time - inPoint) * ${S2('Pulses a second')}) * ${S2('Pulse size')}\n[value[0] + w, value[1] + w]` } },
  { name: 'Shake that settles', controls: [ctl('Shake distance', 60), ctl('Shake time', 0.6)], expr: { position: `k = clamp(1 - (time - inPoint) / Math.max(0.01, ${S2('Shake time')}), 0, 1)\nw = wiggle(14, ${S2('Shake distance')})\nvalue + (w - value) * k` } },
  { name: 'Fade in and out', controls: [ctl('Fade in time', 0.5), ctl('Fade out time', 0.5)], expr: { opacity: `a = linear(time, inPoint, inPoint + Math.max(0.001, ${S2('Fade in time')}), 0, 1)\nb = linear(time, outPoint - Math.max(0.001, ${S2('Fade out time')}), outPoint, 1, 0)\nvalue * a * b` } },
  { name: 'Pop in with a bounce', controls: [ctl('Bounce', 3), ctl('Settle', 6)], expr: { scale: `t = Math.max(0, time - inPoint)\nk = 1 - Math.cos(${S2('Bounce')} * t * 2 * Math.PI) * Math.exp(-${S2('Settle')} * t)\nvalue * k` } },
  { name: 'Overshoot after keyframes (position)', controls: [ctl('Overshoot', 5), ctl('Swings a second', 3), ctl('Overshoot settle', 5)], expr: { position: overshoot() } },
  { name: 'Overshoot after keyframes (scale)', controls: [ctl('Overshoot', 5), ctl('Swings a second', 3), ctl('Overshoot settle', 5)], expr: { scale: overshoot() } },
  { name: 'Spin', controls: [ctl('Spin speed', 90)], expr: { rotation: `value + (time - inPoint) * ${S2('Spin speed')}` } },
  { name: 'Swing', controls: [ctl('Swing angle', 15), ctl('Swings a second', 0.6)], expr: { rotation: `value + Math.sin((time - inPoint) * ${S2('Swings a second')} * 2 * Math.PI) * ${S2('Swing angle')}` } },
  { name: 'Float up and down', controls: [ctl('Float height', 20), ctl('Floats a second', 0.4)], expr: { position: `[value[0], value[1] + Math.sin((time - inPoint) * ${S2('Floats a second')} * 2 * Math.PI) * ${S2('Float height')}]` } },
  { name: 'Orbit its place', controls: [ctl('Orbit size', 120), ctl('Rounds a second', 0.25)], expr: { position: `a = (time - inPoint) * ${S2('Rounds a second')} * 2 * Math.PI\nvalue + [Math.cos(a) * ${S2('Orbit size')}, Math.sin(a) * ${S2('Orbit size')}]` } },
  { name: 'Heartbeat', controls: [ctl('Beats a minute', 70), ctl('Beat size', 12)], expr: { scale: `b = ((time - inPoint) * ${S2('Beats a minute')} / 60) % 1\nk = Math.exp(-b * 14) + 0.6 * (b > 0.22 ? Math.exp(-(b - 0.22) * 14) : 0)\nvalue * (1 + k * ${S2('Beat size')} / 100)` } },
  { name: 'Blink', controls: [ctl('Blinks a second', 2)], expr: { opacity: `((time - inPoint) * ${S2('Blinks a second')}) % 1 < 0.5 ? value : 0` } },
  { name: 'Slow zoom', controls: [ctl('Zoom a second', 3)], expr: { scale: `value * (1 + (time - inPoint) * ${S2('Zoom a second')} / 100)` } },
  { name: 'Move in steps', controls: [ctl('Steps a second', 8)], expr: { position: `n = Math.max(0.1, ${S2('Steps a second')})\nvalueAtTime(Math.floor(time * n) / n)` } },
].map(({ name, ...layer }) => ({ name, group: 'Behaviours', effects: [], layer }));
function overshoot() {
  return `n = numKeys ? nearestKey(time).index : 0
if (n > 0 && key(n).time > time) n--
since = n > 0 ? time - key(n).time : 0
if (n > 0 && since < 3)
  value + velocityAtTime(key(n).time - 0.002) * ${S2('Overshoot')} / 100 * Math.sin(since * ${S2('Swings a second')} * 2 * Math.PI) / Math.exp(${S2('Overshoot settle')} * since)
else value`;
}

const TEXT_KEYS = ['animators', 'advanced'];
const MOVES = ['x', 'y', 'z', 'scale', 'scaleY', 'rotation', 'rx', 'ry', 'opacity', 'ax', 'ay'];

/** The part of a preset that is the layer's own: controls, expressions, keyframes, masks, text looks. */
function applyLayerPart(c, layer) {
  if (c.kind === 'audio') return false;
  const names = new Map();
  for (const x of layer.controls || []) {
    let name = x.name, n = 1;
    while (c.controls?.some((k) => k.name === name)) name = `${x.name} ${++n}`;
    names.set(x.name, name);
    (c.controls ||= []).push({ ...structuredClone(x), id: Math.random().toString(36).slice(2, 8), name });
  }
  // an expression of the preset reads the control it came with, also when that had to be renamed
  const own = (code) => [...names].reduce((s, [was, now]) => (was === now ? s : s.replaceAll(`effect("${was}")`, `effect("${now}")`)), code);
  const masks = new Map();
  for (const m of layer.masks || []) {
    const id = Math.random().toString(36).slice(2, 8);
    masks.set(m.id, id);
    (c.masks ||= []).push({ ...structuredClone(m), id });
  }
  const key = (k) => k.replace(/^mask\.([^.]+)/, (all, id) => (masks.has(id) ? `mask.${masks.get(id)}` : all));
  const fits = (k) => (!k.startsWith('text') || c.kind === 'text') && (!k.startsWith('ta.') || c.kind === 'text') && (!k.startsWith('shape.') || c.kind === 'shape');
  if (layer.text && c.kind === 'text') Object.assign(c.text, structuredClone(layer.text));
  Object.assign(c.transform, structuredClone(layer.transform || {}));
  for (const [k, frames] of Object.entries(layer.keys || {})) if (fits(k)) (c.keyframes ||= {})[key(k)] = structuredClone(frames).filter((f) => f.t <= c.duration + 1e-6 || frames.length === 1);
  for (const [k, code] of Object.entries(layer.expr || {})) if (fits(k)) (c.expr ||= {})[key(k)] = { code: own(code), on: true };
  return true;
}

/** Put a preset's effects on the layers. Returns how many layers took at least one effect. */
export function applyPreset(cd, ids, preset) {
  let applied = 0;
  for (const id of ids) {
    const c = cd.clips.find((x) => x.id === id);
    if (!c) continue;
    let any = preset.layer ? applyLayerPart(c, preset.layer) : false;
    preset.effects.forEach((p, i) => {
      if (!GFX_BY_TYPE[p.type] || !effectFits(c, p.type)) return;
      const e = makeEffect(p.type);
      Object.assign(e.params, structuredClone(p.params || {}));
      (c.gfx ||= []).push(e);
      any = true;
      const keys = p.keys || preset.keys?.[i] || {};
      for (const [param, frames] of Object.entries(keys)) (c.keyframes ||= {})[`gfx.${e.id}.${param}`] = structuredClone(frames);
      for (const [param, code] of Object.entries(p.expr || {})) (c.expr ||= {})[`gfx.${e.id}.${param}`] = { code, on: true };
    });
    if (any) applied++;
  }
  return applied;
}

/** A layer's effect stack as a preset. */
export function presetFrom(clip, name) {
  return {
    name,
    effects: (clip.gfx || []).map((e) => {
      const prefix = `gfx.${e.id}.`;
      const keys = {}, expr = {};
      for (const [k, frames] of Object.entries(clip.keyframes || {})) if (k.startsWith(prefix)) keys[k.slice(prefix.length)] = structuredClone(frames);
      for (const [k, x] of Object.entries(clip.expr || {})) if (k.startsWith(prefix) && x?.code) expr[k.slice(prefix.length)] = x.code;
      return { type: e.type, params: structuredClone(e.params), keys, expr };
    }),
  };
}

/** Does a layer have an animation of its own to save (not only effects)? */
export const hasAnimation = (c) => !!(c && (Object.keys(c.keyframes || {}).some((k) => !k.startsWith('gfx.') && !k.startsWith('fx.') && c.keyframes[k]?.length) || Object.keys(c.expr || {}).some((k) => !k.startsWith('gfx.')) || c.masks?.length || c.text?.animators?.length));

/** A layer's whole animation as a preset: effects, movement, expressions with their controls, masks, text looks. */
export function animationFrom(clip, name) {
  const keys = {}, expr = {};
  for (const [k, frames] of Object.entries(clip.keyframes || {})) if (frames?.length && !/^(gfx|fx|text\.content|remap)(\.|$)/.test(k)) keys[k] = structuredClone(frames);
  for (const [k, x] of Object.entries(clip.expr || {})) if (x?.code && !k.startsWith('gfx.') && k !== 'text') expr[k] = x.code;
  const moved = MOVES.filter((k) => keys[k]?.length || Object.keys(expr).includes({ x: 'position', y: 'position', ax: 'anchor', ay: 'anchor', scaleY: 'scale' }[k] || k));
  return {
    ...presetFrom(clip, name),
    layer: {
      controls: structuredClone(clip.controls || []).map(({ id: _id, ...x }) => x),
      expr, keys,
      transform: Object.fromEntries(moved.filter((k) => clip.transform[k] !== undefined).map((k) => [k, clip.transform[k]])),
      ...(clip.masks?.length ? { masks: structuredClone(clip.masks) } : {}),
      ...(clip.kind === 'text' && clip.text?.animators?.length ? { text: Object.fromEntries(TEXT_KEYS.filter((k) => clip.text[k] !== undefined).map((k) => [k, structuredClone(clip.text[k])])) } : {}),
    },
  };
}
