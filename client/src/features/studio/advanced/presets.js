/*
 * Effect presets (After Effects "Animation Presets"): a stack of effects with their settings, and
 * the keyframes / expressions on their parameters. Built-in looks below; the user's own are saved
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

/** Put a preset's effects on the layers. Returns how many layers took at least one effect. */
export function applyPreset(cd, ids, preset) {
  let applied = 0;
  for (const id of ids) {
    const c = cd.clips.find((x) => x.id === id);
    if (!c) continue;
    let any = false;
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
