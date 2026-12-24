/*
 * Scripting API (After Effects' ExtendScript, in JavaScript). A script runs in a Web Worker that
 * lives inside a sandboxed iframe with an opaque origin: it can't touch the page, the user's
 * cookies, storage or session, and an endless loop can't freeze the editor (Stop removes it).
 * The script talks to the editor only through the `framity` object below; every call is checked
 * here, and a whole run is one undo step.
 *
 *   const { layers } = await framity.comp();
 *   const id = await framity.addLayer('text', { name: 'Title', text: { content: 'Hello' } });
 *   await framity.keyframe(id, 'opacity', 0, 0);
 *   await framity.keyframe(id, 'opacity', 1, 1, 'easeOut');
 */
import { useStudio } from '../store';
import * as ops from '../ops';
import { baseValue, frameSize, setBaseValue, valueAt } from '../model';
import { GFX_BY_TYPE } from '../engine/gfx/effects';
import { timelineWords } from '@framity/shared/studio/transcript';
import { addEffect, compAt, duplicateLayers, layersOf, mutateComp, newLayer, run, setExpression, setParent, toCompTime, toProjectTime } from './comp';
import { placeOnTop } from '@framity/shared/studio/layers';
import { setSwitch } from '@framity/shared/studio/visibility';
import { queueItemFor, useRenderQueue } from './renderQueue';

const S = useStudio.getState;

// the worker: a `framity` proxy whose calls become messages, a console that reports back
export const WORKER = `
let seq = 0;
const waiting = new Map();
const call = (method, args) => new Promise((resolve, reject) => {
  const id = ++seq;
  waiting.set(id, { resolve, reject });
  postMessage({ type: 'call', id, method, args });
});
const framity = new Proxy({}, { get: (_, method) => (typeof method === 'string' ? (...args) => call(method, args) : undefined) });
const show = (v) => { try { return typeof v === 'string' ? v : JSON.stringify(v, null, 1); } catch { return String(v); } };
const log = (level) => (...a) => postMessage({ type: 'log', level, text: a.map(show).join(' ') });
const console = { log: log('log'), info: log('log'), warn: log('warn'), error: log('error') };
onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'result') {
    const p = waiting.get(m.id);
    waiting.delete(m.id);
    if (p) m.error ? p.reject(new Error(m.error)) : p.resolve(m.value);
    return;
  }
  if (m.type !== 'run') return;
  try {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    // scripts written before the rename call capflow.*: same object under its old name
    const fn = new AsyncFunction('framity', 'capflow', 'console', m.code);
    const out = await fn(framity, framity, console);
    postMessage({ type: 'done', text: out === undefined ? null : show(out) });
  } catch (err) {
    const line = /<anonymous>:(\\d+)/.exec(err && err.stack || '');
    postMessage({ type: 'fail', text: String(err && err.message || err), line: line ? Number(line[1]) - 2 : null });
  }
};`;

// the iframe only starts the worker and passes messages both ways
/* eslint-disable no-useless-escape -- the escaped closing script tag is deliberate */
export const frameHtml = (policy, worker = WORKER) => `<!doctype html><meta charset="utf-8">${policy ? `<meta http-equiv="Content-Security-Policy" content="${policy}">` : ''}<script>
const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(worker)}], { type: 'text/javascript' })));
w.onmessage = (e) => parent.postMessage(e.data, '*');
w.onerror = (e) => parent.postMessage({ type: 'fail', text: e.message || 'Script error', line: e.lineno ? e.lineno - 2 : null }, '*');
addEventListener('message', (e) => { if (e.source === parent) w.postMessage(e.data); });
parent.postMessage({ type: 'ready' }, '*');
<\/script>`;
/* eslint-enable no-useless-escape */

// what scripts may set on a layer through addLayer / update
const FIELDS = ['name', 'start', 'duration', 'hidden', 'locked', 'shy', 'solo', 'blend', 'label', 'fill', 'threeD', 'motionBlur', 'guide', 'fxOff'];
const MERGE = ['text', 'shape', 'transform', 'cam', 'light', 'material', 'extrude', 'model'];
const KINDS = ['text', 'color', 'shape', 'null', 'adjustment', 'camera', 'light', 'model'];
const EASES = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'backOut', 'hold', 'elasticOut', 'bounceOut'];

const plain = (v) => JSON.parse(JSON.stringify(v ?? null));

function patch(c, props) {
  if (!props || typeof props !== 'object') return;
  for (const k of FIELDS) if (k in props) c[k] = props[k];
  for (const k of MERGE) if (props[k] && typeof props[k] === 'object') c[k] = { ...(c[k] || {}), ...plain(props[k]) };
  if (typeof c.start === 'number') c.start = Math.max(0, c.start);
  if (typeof c.duration === 'number') c.duration = Math.max(1 / 60, c.duration);
}

/** The open project, changed as the script goes: one undo step, taken on the first change. */
function openProject(path) {
  let changed = false;
  return {
    get doc() {
      return S().doc;
    },
    get time() {
      return S().time;
    },
    mutate(fn) {
      if (!changed) S().checkpoint();
      changed = true;
      return mutateComp(path, fn);
    },
  };
}

/** A copy nobody sees until the script is done (an AI assistant's script: all of it or nothing). */
export function privateCopy(doc, time) {
  const draft = structuredClone(doc);
  return { doc: draft, time, hidden: true, mutate: (fn) => run(draft, [], fn) };
}

/** The calls a script can make, working on the composition at `path` of `host`. */
export function makeApi(path, host = openProject(path)) {
  const comp = () => compAt(host.doc, path);
  const mutate = (fn) => host.mutate(fn);
  const need = (id) => {
    const c = comp().clips.find((x) => x.id === id);
    if (!c) throw new Error(`No layer with id "${id}" in this composition`);
    return c;
  };
  const knownKey = (c, key) => {
    if (typeof key !== 'string') throw new Error('A property key must be a string, like "opacity" or "x"');
    const v = baseValue(c, key);
    if (typeof v !== 'number' && !Array.isArray(v)) throw new Error(`"${key}" isn't a property that takes a number`);
  };
  const { width: W, height: H } = frameSize(host.doc.settings);

  const api = {
    comp() {
      const c = comp();
      const d = host.doc;
      return {
        name: c.chain[c.chain.length - 1].name, width: W, height: H, fps: d.settings.fps || 30,
        duration: c.duration, time: toCompTime(c, host.time), workArea: c.holder.workArea || null,
        layers: layersOf(c).map((l) => ({ id: l.clip.id, index: l.index, name: l.clip.name || l.clip.kind, kind: l.clip.kind, start: l.clip.start, duration: l.clip.duration, parentId: l.clip.parentId || null })),
      };
    },
    layer: (id) => plain(need(id)),
    addLayer(kind, props) {
      if (!KINDS.includes(kind)) throw new Error(`addLayer kinds: ${KINDS.join(', ')}`);
      return mutate((cd, c, d) => {
        const id = newLayer(cd, c, kind, d.workArea, { W, H, lightType: props?.light?.type, mesh: props?.model?.primitive });
        patch(cd.clips.find((x) => x.id === id), props);
        return id;
      });
    },
    update(id, props) {
      need(id);
      mutate((cd) => {
        patch(cd.clips.find((x) => x.id === id), props);
        // off means off, also when it comes from the layer's track
        for (const k of ['hidden', 'solo']) if (props && k in props) setSwitch(cd, [id], k, !!props[k]);
      });
      return true;
    },
    duplicate(id) {
      need(id);
      return mutate((cd) => duplicateLayers(cd, [id])[0]);
    },
    remove(id) {
      need(id);
      mutate((cd) => {
        ops.deleteClips(cd, [id], false);
        for (const c of cd.clips) {
          if (c.parentId === id) c.parentId = null;
          if (c.matte?.id === id) c.matte = null;
        }
      });
      return true;
    },
    /** A value: at comp time `time` as a keyframe when given, else the property's value now. */
    set(id, key, value, time) {
      const c = need(id);
      knownKey(c, key);
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('set() takes a number');
      if (time != null) return api.keyframe(id, key, time, value);
      mutate((cd) => {
        const x = cd.clips.find((y) => y.id === id);
        if (x.keyframes?.[key]?.length) ops.setAnimated(cd, id, key, value, toCompTime(comp(), host.time) - x.start);
        else setBaseValue(x, key, value);
      });
      return true;
    },
    get(id, key, time) {
      const c = need(id);
      knownKey(c, key);
      const t = time == null ? toCompTime(comp(), host.time) : time;
      return plain(valueAt(c, key, t - c.start));
    },
    keyframe(id, key, time, value, ease = 'linear') {
      const c = need(id);
      knownKey(c, key);
      if (typeof time !== 'number' || typeof value !== 'number') throw new Error('keyframe(id, key, time, value, ease?) takes numbers');
      if (!EASES.includes(ease) && !(Array.isArray(ease) && ease.length === 4 && ease.every((n) => typeof n === 'number'))) throw new Error(`Eases: ${EASES.join(', ')} or [x1, y1, x2, y2]`);
      mutate((cd) => {
        const x = cd.clips.find((y) => y.id === id);
        const lt = Math.max(0, Math.min(x.duration, time - x.start));
        x.keyframes ||= {};
        const list = (x.keyframes[key] ||= []);
        const at = list.findIndex((f) => Math.abs(f.t - lt) < 1 / 240);
        const kf = { t: lt, v: value, ease };
        if (at >= 0) list[at] = kf;
        else list.push(kf);
        list.sort((a, b) => a.t - b.t);
      });
      return true;
    },
    clearKeyframes(id, key) {
      const c = need(id);
      mutate((cd) => {
        const x = cd.clips.find((y) => y.id === id);
        if (!x.keyframes?.[key]?.length) return;
        const v = x.keyframes[key][0].v;
        delete x.keyframes[key];
        if (typeof v === 'number') setBaseValue(x, key, v);
      });
      return !!c;
    },
    expression(id, prop, code) {
      need(id);
      if (code != null && typeof code !== 'string') throw new Error('expression(id, prop, code) takes the code as a string (null removes it)');
      mutate((cd) => setExpression(cd, id, prop, code == null ? null : { code }));
      return true;
    },
    addEffect(id, type, params) {
      need(id);
      if (!GFX_BY_TYPE[type]) throw new Error(`Unknown effect "${type}". Types: ${Object.keys(GFX_BY_TYPE).join(', ')}`);
      return mutate((cd) => {
        const [eid] = addEffect(cd, [id], type);
        const e = eid && cd.clips.find((x) => x.id === id).gfx.find((x) => x.id === eid);
        if (e && params) Object.assign(e.params, plain(params));
        return eid || null;
      });
    },
    parent(id, parentId) {
      need(id);
      if (parentId) need(parentId);
      const ok = mutate((cd) => setParent(cd, id, parentId || null, toCompTime(comp(), host.time), W, H));
      if (!ok) throw new Error("That parent would make a loop");
      return true;
    },
    select(ids) {
      S().select((Array.isArray(ids) ? ids : [ids]).filter((id) => comp().clips.some((c) => c.id === id)));
      return true;
    },
    time(t) {
      if (t == null) return toCompTime(comp(), host.time);
      S().setPlaying(false);
      S().scrubTo(toProjectTime(comp(), Math.max(0, t)));
      return true;
    },
    data(name) {
      const src = (host.doc.dataSources || []).find((d) => d.name === name || d.name.replace(/\.[^.]+$/, '') === name);
      if (!src) throw new Error(`No data file named "${name}"`);
      return plain(src.rows);
    },
    /** Every word said, in this timeline's seconds (captions must have been made). */
    words() {
      if (!comp().root) throw new Error('words() works on the main timeline, not inside a composition');
      return timelineWords(host.doc).map((w) => ({ word: w.word, start: w.start, end: w.end }));
    },
    /** The files of the project. */
    media: () => host.doc.media.map((x) => ({ id: x.id, name: x.name, type: x.type, duration: x.duration, width: x.width, height: x.height })),
    /** Put a media file on the timeline as a layer on top. `source` = where in the file to start. */
    addMedia(mediaId, { source = 0, ...props } = {}) {
      const file = host.doc.media.find((x) => x.id === mediaId);
      if (!file) throw new Error(`No media "${mediaId}". media() lists the files`);
      return mutate((cd) => {
        const clip = ops.clipFromMedia(file, { in: Math.max(0, Number(source) || 0) });
        patch(clip, props);
        if (file.duration && file.type !== 'image') clip.duration = Math.max(1 / 60, Math.min(clip.duration, file.duration - clip.in));
        if (file.type === 'audio') return ops.placeClip(cd, clip, { start: clip.start }).id;
        return placeOnTop(cd, clip);
      });
    },
    /** Cut layers in two at `time` (all of them when no ids are given). Returns the new layers' ids. */
    split(time, ids) {
      if (typeof time !== 'number') throw new Error('split(time, ids?) takes the time in seconds');
      return mutate((cd) => {
        const had = new Set(cd.clips.map((x) => x.id));
        ops.splitAt(cd, time, ids ? [ids].flat() : undefined);
        return cd.clips.filter((x) => !had.has(x.id)).map((x) => x.id);
      });
    },
    effects: () => Object.values(GFX_BY_TYPE).map((d) => ({ type: d.type, name: d.name, group: d.group, params: d.params.map((p) => p.key) })),
    notify(text) {
      S().notify(String(text).slice(0, 300));
      return true;
    },
    render(opts = {}) {
      const item = { ...queueItemFor(S().doc, path), ...plain(opts) };
      useRenderQueue.getState().add(item);
      return true;
    },
  };
  // nothing that touches what the user sees or starts a render while the copy is worked on
  if (host.hidden) {
    api.time = () => toCompTime(comp(), host.time);
    for (const k of ['select', 'notify', 'render']) delete api[k];
  }
  return api;
}

/** One call from a script: only the API's own methods, plain data in and out. */
export async function callApi(api, method, args) {
  try {
    const fn = typeof method === 'string' && Object.prototype.hasOwnProperty.call(api, method) ? api[method] : null;
    if (!fn) throw new Error(`framity.${method} doesn't exist. Calls: ${Object.keys(api).join(', ')}`);
    return { value: plain(await fn(...(Array.isArray(args) ? args : []))) };
  } catch (err) {
    return { error: err.message || String(err) };
  }
}

// an assistant's script may have been talked into something by a web page it read: no network at all
export const NO_NETWORK = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:";

/**
 * Run a script. hooks: { log(level, text), done(text), fail(text, line) }. Returns stop().
 * host: privateCopy() to work on a copy, without network and with a shorter `limit` (ms).
 */
export function runScript(code, hooks, { host, limit = 120_000 } = {}) {
  const api = makeApi(host ? [] : S().compPath, host);
  let finished = false;
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.display = 'none';
  frame.srcdoc = frameHtml(host ? NO_NETWORK : '');
  let timer = null;
  const stop = (why) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    window.removeEventListener('message', onMessage);
    frame.remove();
    if (why) hooks.fail?.(why, null);
  };
  const onMessage = async (e) => {
    if (e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return;
    const m = e.data;
    if (m.type === 'ready') frame.contentWindow.postMessage({ type: 'run', code: String(code) }, '*');
    else if (m.type === 'log') hooks.log?.(m.level, String(m.text));
    else if (m.type === 'done') {
      hooks.done?.(m.text);
      stop();
    } else if (m.type === 'fail') {
      hooks.fail?.(String(m.text), m.line);
      stop();
    } else if (m.type === 'call') {
      const { value, error } = await callApi(api, m.method, m.args);
      if (!finished) frame.contentWindow.postMessage({ type: 'result', id: m.id, value, error }, '*');
    }
  };
  window.addEventListener('message', onMessage);
  document.body.appendChild(frame);
  timer = setTimeout(() => stop(`Stopped after ${Math.round(limit / 1000)} seconds`), limit);
  return () => stop('Stopped');
}

export const EXAMPLE_SCRIPTS = [
  {
    name: 'Stagger all layers',
    code: `// shift each layer a little later than the one above it
const { layers } = await framity.comp();
let t = 0;
for (const l of layers) {
  await framity.update(l.id, { start: t });
  t += 0.25;
}
console.log('Staggered', layers.length, 'layers');`,
  },
  {
    name: 'Grid of solids',
    code: `const { width, height } = await framity.comp();
const cols = 4, rows = 3;
for (let r = 0; r < rows; r++) {
  for (let c = 0; c < cols; c++) {
    const id = await framity.addLayer('shape', {
      name: 'Tile ' + (r * cols + c + 1),
      shape: { type: 'roundRect', fill: 'hsl(' + (c * 40 + r * 90) + ', 80%, 60%)', w: 300, h: 220 },
      transform: { x: (c + 0.5) / cols - 0.5, y: (r + 0.5) / rows - 0.5 },
    });
    // pop in, one after another
    const t = (r * cols + c) * 0.08;
    await framity.keyframe(id, 'scale', t, 0, 'backOut');
    await framity.keyframe(id, 'scale', t + 0.5, 1);
  }
}`,
  },
  {
    name: 'Counter title',
    code: `const id = await framity.addLayer('text', { name: 'Counter', text: { content: '0', size: 140 } });
// counts from 0 to 1000 over two seconds, driven by an expression
await framity.expression(id, 'text', 'Math.round(linear(time, inPoint, inPoint + 2, 0, 1000)) + ""');`,
  },
  {
    name: 'Wiggle everything',
    code: `const { layers } = await framity.comp();
for (const l of layers) if (l.kind !== 'audio') await framity.expression(l.id, 'rotation', 'wiggle(3, 4)');`,
  },
];
