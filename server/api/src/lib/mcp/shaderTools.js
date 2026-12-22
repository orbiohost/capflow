// Custom Shader (the Advanced editor's user-written WGSL effect) for AI assistants: write or fix a
// shader on a clip, and get the compile errors back from the user's editor, which compiles it on
// its own GPU (WebGPU). The server can't compile WGSL: with no WebGPU editor to ask, only the
// header (the controls) is checked.
import { badRequest, notFound } from '../errors.js';
import { SHADER_MAX_BYTES, applyShaderSource, parseShaderParams, slotKeys } from '@framity/shared/studio/customShader';
import { edit } from './edit.js';
import { ask } from './editorLink.js';
import { BASE, P, editableClip, num, obj, projectId, str } from './helpers.js';

const MAX_EFFECTS = 40;

const WRITING = `Write WGSL with fn fx(uv: vec2f) -> vec4f that returns the premultiplied colour at uv (0..1, (0,0) top left).
Declare controls in header comments, one per line: "// @param amount number 0 1 0.5" (name type min max default); other types: angle <deg>, percent <0..100>, checkbox <0|1>, color <#hex>, point <x> <y> (project pixels). At most 8 number-like, 4 colours, 2 points.
Use them as u.<name> (colours vec3f 0..1, points vec2f in canvas pixels). Also: u.res (frame px), u.time (layer seconds), u.unit (canvas px per project px), t_tex (the layer), smp(t, uv), at(t, px), pxOf(uv), unp(c) / pre(c) (un/premultiply), luma, hash, vnoise, fbm(p, octaves, evolution), rgb2hsv, hsv2rgb, mod1, mod2, PI.
WGSL rules: no swizzle assignment (c = vec4f(x, c.a)), select(f, t, cond) instead of ?:, sample only with smp / at.`;

function controlValue(p, v, what) {
  if (p.type === 'color') {
    if (typeof v !== 'string' || !/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.test(v)) throw badRequest(`${what} must be a #hex colour`);
    const h = v.replace('#', '');
    return { [p.slot]: `#${h.length === 3 ? h.split('').map((x) => x + x).join('') : h}`.toLowerCase() };
  }
  if (p.type === 'point') {
    if (!Array.isArray(v) || v.length !== 2) throw badRequest(`${what} must be [x, y] in project pixels`);
    const [kx, ky] = slotKeys(p);
    return { [kx]: num(v[0], what), [ky]: num(v[1], what) };
  }
  if (p.type === 'checkbox') return { [p.slot]: v === true || v === 1 || v === 'true' ? 1 : 0 };
  return { [p.slot]: num(v, what, { min: p.min, max: p.max }) };
}

const controlsOut = (params, effectId) => params.map((p) => ({
  name: p.name, type: p.type, default: p.def, ...(p.min !== undefined && p.type !== 'checkbox' ? { min: p.min, max: p.max } : {}),
  ...(['number', 'angle', 'percent', 'point'].includes(p.type) ? { animate_as: slotKeys(p).map((k) => `gfx.${effectId}.${k}`) } : {}),
}));

export const SHADER_TOOLS = [
  {
    name: 'set_custom_shader',
    title: 'Write a custom shader',
    description: `Put a Custom Shader effect (your own WGSL, run on the GPU in the editor) on a clip, or replace the source of one (effect_id). It is compiled in the user's editor first: if it has mistakes nothing changes and the errors come back with their line numbers, so fix them and call again. settings sets the declared controls by name. The controls are keyframed like other effect settings, with set_keyframes on animate_as. Shows on WebGPU (desktop Chrome / Edge / Safari); elsewhere the layer is drawn without it.\n${WRITING}`,
    scope: 'write',
    inputSchema: obj({
      ...P, ...BASE,
      clip_id: { type: 'string' },
      effect_id: { type: 'string', description: 'A Custom Shader already on the clip, to replace its source; leave out to add a new one' },
      source: { type: 'string', description: 'The WGSL source with its // @param header' },
      settings: { type: 'object', description: 'Declared control name -> value' },
    }, ['project_id', 'clip_id', 'source']),
    run: async (user, a) => {
      const id = projectId(a);
      const source = str(a.source, 'source', SHADER_MAX_BYTES + 1);
      if (source.length > SHADER_MAX_BYTES) throw badRequest(`The shader must be under ${SHADER_MAX_BYTES / 1024} KB`);
      const header = parseShaderParams(source);
      if (header.errors.length) return { project_id: id, applied: false, errors: header.errors, writing: WRITING };
      if (!/\bfn\s+fx\s*\(/.test(source)) return { project_id: id, applied: false, errors: [{ line: 0, message: 'The shader needs fn fx(uv: vec2f) -> vec4f' }], writing: WRITING };
      // compiled where it will run: the user's editor (or the one on the server, without WebGPU)
      let compiled = null;
      try {
        compiled = await ask(user.id, id, 'compileShader', { source }, 20_000);
      } catch (e) {
        compiled = { ok: true, gpu: false, note: `Not compiled: ${String(e.message || e).slice(0, 200)}` };
      }
      if (!compiled.ok) return { project_id: id, applied: false, errors: (compiled.errors || []).slice(0, 30), writing: WRITING };
      return edit(user, a, (doc) => {
        const clip = editableClip(doc, a.clip_id);
        if (['audio', 'null', 'camera', 'light'].includes(clip.kind)) throw badRequest(`A shader can't go on a ${clip.kind} clip`);
        let e;
        if (a.effect_id) {
          e = clip.gfx?.find((x) => x.id === a.effect_id);
          if (!e) throw notFound(`This clip has no effect ${String(a.effect_id).slice(0, 40)}`);
          if (e.type !== 'customShader') throw badRequest('That effect is not a Custom Shader');
          e.params = applyShaderSource(e.params, source);
        } else {
          if ((clip.gfx?.length || 0) >= MAX_EFFECTS) throw badRequest(`That clip already has ${MAX_EFFECTS} effects`);
          e = { id: Math.random().toString(36).slice(2, 8).padEnd(6, '0'), type: 'customShader', enabled: true, params: applyShaderSource({}, source, '') };
          (clip.gfx ||= []).push(e);
        }
        if (a.settings !== undefined) {
          if (!a.settings || typeof a.settings !== 'object' || Array.isArray(a.settings)) throw badRequest('settings must be an object');
          for (const [name, v] of Object.entries(a.settings)) {
            const p = header.params.find((x) => x.name === name);
            if (!p) throw badRequest(`The shader declares no control "${name.slice(0, 40)}". It has: ${header.params.map((x) => x.name).join(', ') || 'none'}`);
            Object.assign(e.params, controlValue(p, v, name));
          }
        }
        return {
          clip_id: clip.id, effect_id: e.id, applied: true,
          compiled: compiled.gpu ? 'on the editor’s GPU: no errors' : compiled.note || 'not compiled (no WebGPU editor): only the controls were checked',
          controls: controlsOut(header.params, e.id),
        };
      });
    },
  },
];
