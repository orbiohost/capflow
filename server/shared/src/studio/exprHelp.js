/*
 * What expressions can ask for, as the editor's suggestions, its colours and the MCP catalog show it.
 * Every name here is one expressions.js or exprLang.js knows (check:mcp tries them).
 */
import { KEYWORDS, LIST_METHODS, NUMBER_METHODS, TEXT_METHODS, tokenize } from './exprLang.js';

const list = (group, rows) => rows.map(([sig, help]) => ({ name: /^[\w.]+/.exec(sig)[0], sig, help, group }));

export const EXPRESSION_HELP = [
  ...list('Time', [
    ['time', 'The current time of the composition, in seconds'],
    ['inPoint', 'When this layer starts'],
    ['outPoint', 'When this layer ends'],
    ['posterizeTime(fps)', 'From here on, time moves in steps of this many a second'],
    ['framesToTime(frames)', 'Frames as seconds'],
    ['timeToFrames(t)', 'Seconds as frames'],
    ['timeToTimecode(t)', 'A time as 00:00:00:00'],
  ]),
  ...list('This property', [
    ['value', 'Its value without the expression'],
    ['valueAtTime(t)', 'Its value at another time'],
    ['velocity', 'How fast it changes, per second'],
    ['velocityAtTime(t)', 'How fast it changes at another time'],
    ['speed', 'The size of its velocity'],
    ['speedAtTime(t)', 'The size of its velocity at another time'],
    ['numKeys', 'How many keyframes it has'],
    ['key(n)', 'Keyframe number n: .time, .value, .index'],
    ['nearestKey(t)', 'The keyframe closest to a time'],
    ['wiggle(freq, amp)', 'Shakes the value: times a second, how far'],
    ['temporalWiggle(freq, amp)', 'Shakes the time it is read at, so it stays on its path'],
    ['smooth(width, samples)', 'The average over a moment'],
    ['loopOut("cycle")', 'Repeats after the last keyframe: cycle, pingpong, offset, continue'],
    ['loopIn("cycle")', 'Repeats before the first keyframe'],
    ['loopOutDuration("cycle", 1)', 'Repeats the last seconds'],
    ['loopInDuration("cycle", 1)', 'Repeats the first seconds'],
  ]),
  ...list('Layers', [
    ['thisComp', 'This composition: .layer("Name"), .width, .height, .duration, .numLayers, .activeCamera, .marker'],
    ['comp("Name")', 'Another composition of the project'],
    ['thisLayer', 'This layer'],
    ['thisProperty', 'This property'],
    ['parent', 'The layer this one is linked to'],
    ['index', 'The number of this layer'],
    ['name', 'The name of this layer'],
    ['transform', '.position, .scale, .rotation, .opacity, .anchorPoint, .zPosition, .xRotation, .yRotation'],
    ['position', 'Position of this layer, [x, y] in pixels'],
    ['scale', 'Scale of this layer, [x, y] in %'],
    ['rotation', 'Rotation of this layer, in degrees'],
    ['opacity', 'Opacity of this layer, 0 to 100'],
    ['anchorPoint', 'Anchor point of this layer'],
    ['width', 'Width of this layer before its scale'],
    ['height', 'Height of this layer before its scale'],
    ['sourceRectAtTime(t)', 'The size of the layer: .width, .height, .left, .top'],
    ['marker', 'The markers of this layer: .key(1), .nearestKey(time), .numKeys'],
    ['effect("Name")("Setting")', 'An expression control, or a setting of an effect'],
    ['mask("Mask 1")', 'A mask: .maskPath, .maskFeather, .maskOpacity (0 to 1), .maskExpansion'],
    ['hook("Name")', 'A control of the pre-comp this layer is in'],
    ['sampleImage([x, y], [rx, ry])', 'The colour of the layer around a point, [r, g, b, a]'],
  ]),
  ...list('Space', [
    ['toComp([0, 0])', 'Where a point of the layer shows in the picture'],
    ['fromComp([x, y])', 'The point of the layer that shows there'],
    ['toWorld([0, 0, 0])', 'Where a point of a 3D layer is'],
    ['fromWorld([x, y, z])', 'The point of the layer that is there'],
    ['toWorldVec([x, y, z])', 'A direction of the layer in the world'],
    ['fromWorldVec([x, y, z])', 'A direction of the world in the layer'],
    ['lookAt(from, to)', 'The [X, Y, Z] rotation that looks at a point'],
  ]),
  ...list('Numbers', [
    ['linear(t, tMin, tMax, a, b)', 'Goes from a to b while t goes from tMin to tMax'],
    ['ease(t, tMin, tMax, a, b)', 'The same, slow at both ends'],
    ['easeIn(t, tMin, tMax, a, b)', 'The same, slow at the start'],
    ['easeOut(t, tMin, tMax, a, b)', 'The same, slow at the end'],
    ['clamp(v, min, max)', 'Keeps a value between two others'],
    ['random(min, max)', 'A new number every frame'],
    ['gaussRandom(min, max)', 'A new number every frame'],
    ['seedRandom(seed, true)', 'Other random numbers; true: the same ones every frame'],
    ['noise(x)', 'Smooth noise, -1 to 1'],
    ['length(a, b)', 'The distance between two points'],
    ['normalize(v)', 'The same direction, one long'],
    ['add(a, b)', 'Adds two lists'],
    ['sub(a, b)', 'Takes one list from another'],
    ['mul(a, n)', 'A list times a number'],
    ['div(a, n)', 'A list divided by a number'],
    ['degreesToRadians(d)', 'Degrees as radians'],
    ['radiansToDegrees(r)', 'Radians as degrees'],
    ['Math', 'Math.sin, Math.round, Math.PI…'],
  ]),
  ...list('Colours and paths', [
    ['rgbToHsl(color)', 'A colour as [hue, saturation, lightness, alpha], each 0 to 1'],
    ['hslToRgb([h, s, l, a])', 'And back'],
    ['hexToRgb("#ff0000")', 'A colour code as [r, g, b, a]'],
    ['createPath(points, ins, outs, closed)', 'An outline, for the Path of a shape or a mask'],
  ]),
  ...list('Data', [
    ['data("file")', 'The rows of an imported CSV or JSON file'],
    ['dataValue("file", row, "column")', 'One value of it'],
  ]),
];
const BY_NAME = new Map(EXPRESSION_HELP.map((x) => [x.name, x]));

const PROPERTY = ['value', 'valueAtTime', 'velocity', 'velocityAtTime', 'speed', 'speedAtTime', 'numKeys', 'key', 'nearestKey', 'loopOut', 'loopIn', 'loopOutDuration', 'loopInDuration', 'wiggle', 'temporalWiggle', 'smooth'];
const TRANSFORM = ['position', 'scale', 'rotation', 'opacity', 'anchorPoint', 'zPosition', 'xRotation', 'yRotation'];
const LAYER = ['transform', 'position', 'scale', 'rotation', 'opacity', 'anchorPoint', 'effect', 'mask', 'marker', 'text', 'path', 'name', 'index', 'inPoint', 'outPoint', 'startTime', 'width', 'height', 'sourceRectAtTime', 'parent', 'hasParent', 'active', 'enabled', 'toComp', 'fromComp', 'toWorld', 'fromWorld', 'sampleImage'];
const MATH = ['sin', 'cos', 'tan', 'abs', 'round', 'floor', 'ceil', 'min', 'max', 'pow', 'sqrt', 'exp', 'log', 'atan2', 'sign', 'hypot', 'PI'];
const COMP = ['layer', 'width', 'height', 'duration', 'frameDuration', 'numLayers', 'marker', 'activeCamera', 'name'];
const PATHS = ['points', 'inTangents', 'outTangents', 'isClosed', 'pointOnPath', 'tangentOnPath', 'normalOnPath'];
const METHODS = [...new Set([TEXT_METHODS, LIST_METHODS, NUMBER_METHODS].flatMap((m) => Object.keys(m)))].filter((x) => x !== 'valueOf');
// these open a bracket when picked
const PLAIN = new Set(['time', 'value', 'velocity', 'speed', 'numKeys', ...TRANSFORM, 'transform', 'marker', 'text', 'path', 'name', 'index', 'inPoint', 'outPoint', 'startTime', 'width', 'height', 'parent', 'hasParent', 'active', 'enabled', 'duration', 'frameDuration', 'numLayers', 'activeCamera', 'thisComp', 'thisLayer', 'thisProperty', 'Math', 'PI', 'length']);

/** What can follow the "." after this piece of code. */
function membersAfter(before) {
  const code = before.replace(/\s+/g, '');
  if (/(^|[^\w.])Math$/.test(code)) return MATH;
  if (/(^|[^\w.])(thisComp|comp\([^()]*\))$/.test(code)) return COMP;
  if (/(layer\([^()]*\)|thisLayer|parent|activeCamera)$/.test(code)) return LAYER;
  if (/transform$/.test(code)) return TRANSFORM;
  if (/(maskPath|\.path|createPath\(.*\))$/.test(code)) return PATHS;
  if (/mask\([^()]*\)$/.test(code)) return ['maskPath', 'maskFeather', 'maskOpacity', 'maskExpansion', 'name', 'inverted'];
  if (/marker$/.test(code)) return ['key', 'nearestKey', 'numKeys'];
  if (/key\([^()]*\)$/i.test(code)) return ['time', 'value', 'index', 'comment'];
  if (/sourceRectAtTime\([^()]*\)$/.test(code)) return ['width', 'height', 'left', 'top'];
  if (/\.text$/.test(code)) return ['sourceText'];
  if (/(position|scale|rotation|opacity|anchorPoint|thisProperty|effect\([^()]*\)\([^()]*\))$/.test(code)) return PROPERTY;
  return [...new Set([...METHODS, 'length'])];
}

/**
 * Suggestions for the word being typed at `caret`: { from, items: [{ label, insert, sig, help }] }.
 * names: { layers: [name], effects(layerName | null): [name], masks(layerName | null): [name], hooks, comps }.
 */
export function suggest(code, caret, names = {}) {
  const before = code.slice(0, caret);
  const none = { from: caret, items: [] };
  // inside the name of a layer, an effect…
  const str = /(?:^|[^\w.]|\.)(layer|effect|mask|hook|comp)\(\s*(["'])([^"'\n]*)$/.exec(before);
  if (str) {
    const [, what, quote, typed] = str;
    const owner = /layer\(\s*["']([^"'\n]*)["']\s*\)\s*\.\s*\w*\(\s*["'][^"'\n]*$/.exec(before)?.[1] ?? null;
    const all = { layer: names.layers, effect: names.effects?.(owner), mask: names.masks?.(owner), hook: names.hooks, comp: names.comps }[what] || [];
    const close = code[caret] === quote ? '' : `${quote})`;
    return { from: caret - typed.length, items: all.filter((x) => x.toLowerCase().includes(typed.toLowerCase())).slice(0, 12).map((x) => ({ label: x, insert: x + close, sig: x, help: '' })) };
  }
  try {
    // not inside other text or a comment
    if (tokenize(before, { comments: true }).at(-2)?.t === 'comment') return none;
  } catch {
    return none;
  }
  const word = /[A-Za-z_$][\w$]*$/.exec(before)?.[0] || '';
  const head = before.slice(0, before.length - word.length);
  const dotted = /\.\s*$/.test(head) && !/\d\.\s*$/.test(head);
  if (!word && !dotted) return none;
  const all = dotted ? membersAfter(head.replace(/\.\s*$/, '')) : [...EXPRESSION_HELP.map((x) => x.name), ...declared(before), 'function', 'return', 'while', 'else'];
  const low = word.toLowerCase();
  const rank = (x) => (x.startsWith(word) ? 0 : x.toLowerCase().startsWith(low) ? 1 : 2);
  const hits = [...new Set(all)].filter((x) => x !== word && (rank(x) < 2 || (low.length > 1 && x.toLowerCase().includes(low)))).sort((a, b) => rank(a) - rank(b));
  return {
    from: caret - word.length,
    items: hits.slice(0, 12).map((x) => {
      const h = BY_NAME.get(x);
      const call = !PLAIN.has(x) && !KEYWORDS.has(x) && (h ? h.sig.includes('(') : dotted && !['key', 'maskPath', 'maskFeather', 'maskOpacity', 'maskExpansion', 'inverted', 'left', 'top', 'comment', 'sourceText'].includes(x)) || (dotted && x === 'key');
      return { label: x, insert: call && code[caret] !== '(' ? `${x}(` : x, sig: h?.sig || x, help: h?.help || '' };
    }),
  };
}
const declared = (code) => [...code.matchAll(/(?:^|[\n;{(])\s*(?:var|let|const|function)?\s*([A-Za-z_$][\w$]*)\s*(?==[^=]|\()/g)].map((m) => m[1]).filter((x) => !KEYWORDS.has(x) && x.length > 1);

/** The code in coloured pieces: [{ text, kind }], kind: 'key' | 'num' | 'str' | 'name' | 'comment' | ''. */
export function highlight(code) {
  let toks;
  try {
    toks = tokenize(code, { comments: true });
  } catch {
    return [{ text: code, kind: '' }]; // half a string: no colours until it is closed
  }
  const out = [];
  let at = 0;
  for (const t of toks) {
    if (t.at > at) out.push({ text: code.slice(at, t.at), kind: '' });
    const kind = t.t === 'kw' ? 'key' : t.t === 'num' ? 'num' : t.t === 'str' || t.t === 'tpl' || t.t === 're' ? 'str' : t.t === 'comment' ? 'comment' : t.t === 'id' && BY_NAME.has(t.v) ? 'name' : '';
    if (t.end > t.at) out.push({ text: code.slice(t.at, t.end), kind });
    at = t.end;
  }
  if (at < code.length) out.push({ text: code.slice(at), kind: '' });
  return out;
}
