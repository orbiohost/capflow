/*
 * Which effects of a project only WebGPU can draw (Pixel Sort, Custom Shader): on WebGL they
 * pass the layer through. The open project's answer lets the device take a software adapter
 * (a server, a computer without a usable GPU), which 'auto' otherwise refuses as slower than WebGL;
 * the export dialog names them when WebGPU is off.
 */
import { effectDefsOf } from '../gfx/engine';
import { GFX_BY_TYPE } from '../gfx/effects';

/** Names of the effects in `doc` (pre-comps included) that need WebGPU. */
export function webgpuOnlyEffects(doc) {
  if (!doc) return [];
  return [...new Set(effectDefsOf(doc, GFX_BY_TYPE).filter((d) => d.needsWebGPU).map((d) => d.name))];
}
