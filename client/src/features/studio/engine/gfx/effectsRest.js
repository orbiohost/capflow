/*
 * The rest of After Effects' useful effects (docs/STUDIO-AFTER-EFFECTS-GAP-PLAN.md, phases 8 and
 * 9). Shaders are written once for both engines (dual.js); meshes are in shatter.js, the ones
 * drawn on a 2D canvas in drawnFx.js.
 */
import { dual, gauss } from './dual';
import { ang, aval, chk, col, num, pct, pt, sel } from './fxKit';
import { cardDanceMesh, shatterMesh } from './shatter';
import { drawFoam, drawHair, drawNumbers, drawPaintBucket, drawPlayground, drawScribble, drawTimeDisplace, drawTimecode, drawTimewarp, drawWideTime, equalizeLut, lutStrip } from './drawnFx';

const layer = (key, label) => ({ key, label, type: 'layer', def: null });
const CHANNELS = [[0, 'Red'], [1, 'Green'], [2, 'Blue'], [3, 'Alpha'], [4, 'Brightness'], [5, 'Full'], [6, 'Off']];
// one channel of an unpremultiplied colour
const CHAN = `float chan(vec4 c, float k) {
  if (k < 0.5) { return c.r; }
  if (k < 1.5) { return c.g; }
  if (k < 2.5) { return c.b; }
  if (k < 3.5) { return c.a; }
  if (k < 4.5) { return luma(c.rgb); }
  return pick(k < 5.5, 1.0, 0.0);
}
`;
const TURN = `vec2 turn(vec2 v, float a) { return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
`;
// a colour change that leaves the transparency alone: \`c\` in, \`v\` out
const colour = (body, help = '') => `${help}vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p));
  if (c.a <= 0.0) { return vec4(0.0); }
  vec3 v = c.rgb;
  ${body}
  return pre(vec4(sat(v), c.a));
}`;
// light on a raised surface, its height from \`bump(p)\` (0..1)
const RELIEF = `vec3 slope(vec2 p, float deep) {
  float e = max(1.0, u_softness * u_unit);
  float dx = bump(p + vec2(e, 0.0)) - bump(p - vec2(e, 0.0)), dy = bump(p + vec2(0.0, e)) - bump(p - vec2(0.0, e));
  return normalize(vec3(-dx * deep, -dy * deep, 1.0));
}
`;

export const REST_GFX = [
  // ---- Simulation ----
  {
    type: 'shatter', name: 'Shatter', group: 'Simulation', smooth: true, hot: true,
    params: [
      sel('pattern', 'Pattern', [[0, 'Glass'], [1, 'Bricks'], [2, 'Squares'], [3, 'Triangles'], [4, 'Planks']]), num('pieces', 'Pieces', 120, 4, 600, 1), num('depth', 'Thickness', 12, 0, 300, 0.5),
      pt('force', 'Break Point'), num('start', 'Breaks After (sec)', 0.5, 0, 600, 0.01), num('radius', 'Reach', 2400, 10, 10000, 5), num('spread', 'Crack Speed', 4000, 50, 50000, 10),
      num('strength', 'Strength', 700, 0, 6000, 5), num('toward', 'Toward the Viewer (%)', 60, -200, 200, 1), num('random', 'Randomness (%)', 50, 0, 100, 1), num('spin', 'Spin', 220, 0, 2000, 1),
      num('gravity', 'Gravity', 900, -5000, 5000, 5), ang('gravityAngle', 'Gravity Direction', 180), num('drag', 'Air Drag', 0.6, 0, 10, 0.05),
      num('camera', 'Camera Distance', 1800, 200, 20000, 10), num('light', 'Light', 60, 0, 100, 0.5), aval('seed', 'Random Seed', 1, 0, 9999, 1),
    ],
    mesh: shatterMesh,
  },
  {
    type: 'pixelPolly', name: 'Pixel Polly', group: 'Simulation', smooth: true,
    params: [
      sel('pattern', 'Object', [[2, 'Squares'], [3, 'Triangles']], 3), num('grid', 'Grid Size', 60, 12, 400, 0.5), num('start', 'Starts After (sec)', 0, 0, 600, 0.01), pt('force', 'Centre'),
      num('strength', 'Force', 500, 0, 6000, 5), num('gravity', 'Gravity', 900, -5000, 5000, 5), num('spin', 'Spin', 360, 0, 2000, 1), num('random', 'Speed Randomness (%)', 50, 0, 100, 1), aval('seed', 'Random Seed', 1, 0, 9999, 1),
    ],
    mesh: (v, info) => shatterMesh({ ...v, pieces: (((info.w * info.h) / info.unit ** 2) / Math.max(12, v.grid) ** 2) * (v.pattern === 3 ? 2 : 1), depth: 0, radius: 1e5, spread: 1e6, toward: 40, gravityAngle: 180, drag: 0, camera: 2000, light: 0 }, info),
  },
  {
    type: 'cardDance', name: 'Card Dance', group: 'Simulation', smooth: true,
    params: [
      num('rows', 'Rows', 9, 1, 100, 1), num('columns', 'Columns', 16, 1, 100, 1), layer('mapLayer', 'Driven By Layer (its brightness)'),
      sel('source', 'Or Driven By', [[0, 'Wave'], [1, 'Left to right'], [2, 'Top to bottom'], [3, 'From the middle'], [4, 'Random'], [5, 'Noise']]), num('speed', 'Wave Speed', 1, -20, 20, 0.05), num('cycles', 'Waves', 1.5, 0, 20, 0.05),
      num('x', 'Move X', 0, -4000, 4000, 1), num('y', 'Move Y', 0, -4000, 4000, 1), num('z', 'Move Z', -400, -5000, 5000, 1), num('rx', 'Turn X', 0, -1080, 1080, 0.5), num('ry', 'Turn Y', 60, -1080, 1080, 0.5), num('rz', 'Turn Z', 0, -1080, 1080, 0.5),
      num('scale', 'Size Change (%)', 0, -100, 400, 0.5), num('camera', 'Camera Distance', 1800, 200, 20000, 10), num('light', 'Light', 50, 0, 100, 0.5),
    ],
    mesh: cardDanceMesh,
  },
  {
    type: 'foam', name: 'Foam', group: 'Simulation', canvas2d: true,
    params: [
      pt('emitter', 'Producer Point', 960, 1000), num('width', 'Producer Width', 700, 0, 6000, 1), num('rate', 'Bubbles a Second', 30, 0, 600, 0.5), num('life', 'Lifespan (sec)', 4, 0.1, 30, 0.05), num('size', 'Size', 70, 1, 800, 0.5), num('sizeRandom', 'Size Randomness (%)', 70, 0, 100, 1),
      num('rise', 'Rise Speed', 220, -3000, 3000, 1), num('wobble', 'Wobble', 40, 0, 600, 0.5), num('wind', 'Wind', 0, -2000, 2000, 1), num('opacity', 'Body Opacity (%)', 18, 0, 100, 0.5), col('color', 'Colour', '#bfe8ff'), chk('pop', 'Pop at the End', 1), chk('only', 'Bubbles Only'), aval('seed', 'Random Seed', 1, 0, 9999, 1),
    ],
    draw: drawFoam,
  },
  dual({
    type: 'waveWorld', name: 'Wave World', group: 'Simulation',
    params: [
      sel('view', 'View', [[0, 'The layer under water'], [1, 'Height map (for other effects)']]), pt('one', 'Producer 1', 640, 540), pt('two', 'Producer 2', 1280, 540), chk('second', 'Use Producer 2', 1), num('amplitude', 'Wave Height', 40, 0, 400, 0.5),
      num('wavelength', 'Wavelength', 140, 4, 4000, 0.5), num('speed', 'Wave Speed', 300, 0, 5000, 1), num('damping', 'Damping', 0.8, 0, 20, 0.01), chk('reflect', 'Edges Reflect', 1), num('gloss', 'Gloss (%)', 40, 0, 200, 0.5),
    ],
    code: `float ring(vec2 p, vec2 c) {
  float d = length(p - c), front = u_time * u_speed;
  float w = max(1.0, u_wavelength);
  return sin((d - front) / w * 2.0 * PI) * exp(-u_damping * d / 1000.0) * smoothstep(0.0, w * 0.5, front - d);
}
float source(vec2 p, vec2 c) {
  float h = ring(p, c);
  vec2 s = u_res / u_unit;
  if (u_reflect > 0.5) {
    h += (ring(p, vec2(-c.x, c.y)) + ring(p, vec2(2.0 * s.x - c.x, c.y)) + ring(p, vec2(c.x, -c.y)) + ring(p, vec2(c.x, 2.0 * s.y - c.y))) * 0.7;
  }
  return h;
}
float level(vec2 p) {
  float h = source(p, vec2(u_oneX, u_oneY));
  if (u_second > 0.5) { h += source(p, vec2(u_twoX, u_twoY)); }
  return h;
}
vec4 fx(vec2 p) {
  vec2 q = p / u_unit;
  if (u_view > 0.5) { return vec4(vec3(sat(0.5 + level(q) * u_amplitude / 160.0)), 1.0); }
  float e = 2.0;
  vec2 g = vec2(level(q + vec2(e, 0.0)) - level(q - vec2(e, 0.0)), level(q + vec2(0.0, e)) - level(q - vec2(0.0, e))) / (2.0 * e) * u_amplitude;
  vec4 c = at(u_tex, p - g * 30.0 * u_unit);
  float shine = pow(sat(dot(normalize(vec3(-g * 2.0, 1.0)), normalize(vec3(-0.5, -0.6, 0.8)))), 40.0) - pow(0.8 / 1.118, 40.0);
  return vec4(max(c.rgb + vec3(max(shine, 0.0) * u_gloss / 100.0 * c.a), vec3(0.0)), c.a);
}`,
  }),
  dual({
    type: 'mrMercury', name: 'Liquid Blobs (Mr. Mercury)', group: 'Simulation', heavy: true,
    params: [
      pt('emitter', 'Producer', 960, 400), num('radiusX', 'Producer Width', 300, 0, 4000, 1), num('radiusY', 'Producer Height', 60, 0, 4000, 1), num('count', 'Blobs', 24, 1, 48, 1), num('life', 'Longevity (sec)', 2, 0.1, 30, 0.05),
      num('velocity', 'Velocity', 300, 0, 4000, 1), num('gravity', 'Gravity', 700, -4000, 4000, 1), num('size', 'Blob Size', 90, 2, 1000, 0.5), num('refract', 'See-through Bend', 60, -400, 400, 0.5), num('gloss', 'Shine (%)', 80, 0, 200, 0.5),
      num('metal', 'Metal (%)', 0, 0, 100, 0.5), chk('only', 'Blobs Only'), num('seed', 'Random Seed', 1, 0, 9999, 1),
    ],
    code: `vec4 fx(vec2 p) {
  vec2 q = p / u_unit, g = vec2(0.0);
  float f = 0.0, n = floor(u_count);
  for (float i = 0.0; i < n; i += 1.0) {
    float turn = u_time / u_life + i / n, born = floor(turn), age = fract(turn) * u_life;
    if (age <= u_time) {
      vec2 id = vec2(i, born);
      float a = rnd(id, u_seed) * 2.0 * PI, s = sqrt(rnd(id, u_seed + 1.0)), b = rnd(id, u_seed + 2.0) * 2.0 * PI, k = age / u_life;
      vec2 c = vec2(u_emitterX, u_emitterY) + vec2(cos(a) * u_radiusX, sin(a) * u_radiusY) * s + vec2(cos(b), sin(b)) * u_velocity * (0.3 + 0.7 * rnd(id, u_seed + 3.0)) * age + vec2(0.0, 0.5 * u_gravity * age * age);
      float r = u_size * (0.5 + 0.5 * rnd(id, u_seed + 4.0)) * smoothstep(0.0, 0.1, k) * (1.0 - smoothstep(0.7, 1.0, k));
      vec2 d = q - c;
      float w = sat(1.0 - dot(d, d) / max(1.0, 4.0 * r * r));
      f += w * w * w * pick(r > 0.5, 1.0, 0.0);
      g += -6.0 * w * w * d / max(1.0, 4.0 * r * r) * pick(r > 0.5, 1.0, 0.0);
    }
  }
  vec4 base = at(u_tex, p);
  vec4 bg = base * pick(u_only > 0.5, 0.0, 1.0);
  float edge = 0.42, soft = max(0.002, length(g) / u_unit);
  float cover = sat((f - edge) / soft + 0.5);
  if (cover <= 0.0) { return bg; }
  float h = sqrt(sat((f - edge) / 0.6));
  vec3 nrm = normalize(vec3(-g * u_size * (1.0 - h * 0.9) * 1.6, 0.25 + h));
  vec4 c = at(u_tex, p - vec2(nrm.x, nrm.y) * u_refract * u_unit);
  vec3 body = mix(c.rgb, vec3(luma(c.rgb) * 0.5 + 0.35 + nrm.y * -0.35), u_metal / 100.0);
  float shine = pow(sat(dot(nrm, normalize(vec3(-0.45, -0.6, 0.8)))), 30.0) + 0.25 * pow(sat(1.0 - nrm.z), 3.0);
  vec4 blob = vec4(sat(body * (0.75 + 0.25 * nrm.z) + vec3(shine * u_gloss / 100.0)), 1.0);
  return mix(bg, blob, cover);
}`,
  }),
  dual({
    type: 'ballAction', name: 'Ball Action', group: 'Simulation', heavy: true,
    params: [num('size', 'Ball Size', 40, 4, 400, 0.5), num('gap', 'Ball Fill (%)', 95, 5, 100, 0.5), num('scatter', 'Scatter', 0, 0, 1000, 0.5), num('twist', 'Twist', 0, -1440, 1440, 0.5), ang('rotation', 'Rotation', 0), num('jitter', 'Movement Over Time', 0, 0, 10, 0.01), num('light', 'Shading (%)', 70, 0, 100, 0.5), num('seed', 'Random Seed', 1, 0, 9999, 1)],
    code: `${TURN}vec2 place(vec2 id, float s) {
  float a = rnd(id, u_seed) * 2.0 * PI + u_time * u_jitter * (rnd(id, u_seed + 1.0) - 0.5) * 6.0;
  return (id + vec2(0.5)) * s + vec2(cos(a), sin(a)) * min(u_scatter * u_unit, s * 1.4) * rnd(id, u_seed + 2.0);
}
vec4 fx(vec2 p) {
  float s = max(2.0, u_size * u_unit), best = -1.0;
  vec2 mid = u_res * 0.5, d = p - mid;
  float a = radians(u_rotation) + radians(u_twist) * sat(1.0 - length(d) / length(mid));
  vec2 q = turn(d, -a) + mid, cell = floor(q / s);
  vec4 res = vec4(0.0);
  for (float j = -2.0; j <= 2.0; j += 1.0) {
    for (float i = -2.0; i <= 2.0; i += 1.0) {
      vec2 id = cell + vec2(i, j);
      float r = s * 0.5 * u_gap / 100.0;
      vec2 v = (q - place(id, s)) / r;
      float k = 1.0 - dot(v, v), z = rnd(id, u_seed + 5.0);
      if (k > 0.0 && z > best) {
        vec4 c = at(u_tex, clamp((id + vec2(0.5)) * s, vec2(0.0), u_res));
        if (c.a > 0.02) {
          vec3 n = vec3(v, sqrt(k));
          float l = mix(1.0, 0.35 + 0.85 * sat(dot(n, normalize(vec3(-0.5, -0.6, 0.7)))), u_light / 100.0), hot = pow(sat(dot(n, normalize(vec3(-0.35, -0.45, 1.0)))), 40.0) * u_light / 150.0;
          float cover = sat(sqrt(k) * r * 0.5);
          best = z;
          res = mix(res, vec4(min(c.rgb * l + vec3(hot * c.a), vec3(c.a)), c.a), cover);
        }
      }
    }
  }
  return res;
}`,
  }),
  {
    type: 'hair', name: 'Hair', group: 'Simulation', canvas2d: true, heavy: true,
    params: [num('length', 'Length', 60, 1, 1000, 0.5), num('density', 'Density', 40, 1, 100, 0.5), num('thickness', 'Thickness', 2.5, 0.2, 40, 0.05), ang('angle', 'Combed Towards', 180), num('mess', 'Messiness (%)', 35, 0, 100, 0.5), num('curl', 'Curl', 0.4, -4, 4, 0.01), num('wind', 'Wind', 0.3, 0, 4, 0.01), chk('own', 'The Layer’s Own Colours', 1), col('color', 'Hair Colour', '#8a5a2b'), chk('only', 'Hair Only'), aval('seed', 'Random Seed', 1, 0, 9999, 1)],
    draw: drawHair,
  },
  {
    type: 'particlePlayground', name: 'Letter Particles (Playground)', group: 'Simulation', canvas2d: true,
    params: [
      { key: 'text', label: 'Letters or Words', type: 'words', def: '★ ♥ ●' }, sel('mode', 'Made By', [[0, 'Cannon'], [1, 'Rain from the top'], [2, 'Grid that falls apart']]), pt('emitter', 'Cannon Position', 960, 900), num('radius', 'Barrel Width', 60, 0, 4000, 0.5), num('rate', 'A Second', 20, 0, 1000, 0.5), num('life', 'Longevity (sec)', 3, 0.05, 60, 0.05),
      ang('direction', 'Direction', 0), num('spread', 'Spread', 50, 0, 360, 0.5), num('velocity', 'Velocity', 900, 0, 6000, 1), num('gravity', 'Gravity', 900, -5000, 5000, 1), num('size', 'Font Size', 60, 2, 800, 0.5), num('sizeRandom', 'Size Randomness (%)', 40, 0, 100, 1), num('spin', 'Spin', 120, 0, 2000, 1),
      col('color', 'Colour 1', '#ffffff'), col('color2', 'Colour 2', '#ffcc00'), chk('only', 'Particles Only'), aval('seed', 'Random Seed', 1, 0, 9999, 1),
    ],
    draw: drawPlayground,
  },

  // ---- Distort ----
  dual({
    type: 'bendIt', name: 'Bend It', group: 'Distort',
    params: [num('bend', 'Bend', 60, -180, 180, 0.5), pt('from', 'Start', 960, 900), pt('to', 'End', 960, 200), sel('before', 'Before the Start', [[0, 'Stays'], [1, 'Hidden']])],
    code: `vec4 fx(vec2 p) {
  vec2 s = vec2(u_fromX, u_fromY) * u_unit, e = vec2(u_toX, u_toY) * u_unit, along = e - s;
  float len = max(1.0, length(along)), b = abs(radians(u_bend));
  // n: the side it bends towards
  vec2 t = along / len, n = vec2(-t.y, t.x) * pick(u_bend < 0.0, -1.0, 1.0), d = p - s;
  if (b < 0.001) { return at(u_tex, p); }
  if (dot(d, t) <= 0.0) { return at(u_tex, p) * pick(u_before > 0.5, 0.0, 1.0); }
  // a point turned about the middle of the bend lies as far along it as its angle says
  float r = len / b;
  vec2 v = d - n * r;
  float a = atan2(dot(v, t), -dot(v, n)), x = a * r, y = r - length(v);
  if (a > b) {
    // past the end: straight on
    vec2 q = d - n * r * (1.0 - cos(b)) - t * r * sin(b);
    x = len + dot(q, t * cos(b) + n * sin(b));
    y = dot(q, n * cos(b) - t * sin(b));
    if (x < len) { return vec4(0.0); }
  }
  vec2 q2 = s + t * x + n * y, m = min(q2, u_res - q2) + vec2(0.5);
  return at(u_tex, q2) * sat(m.x) * sat(m.y);
}`,
  }),
  dual({
    type: 'magnify', name: 'Magnify', group: 'Distort',
    params: [sel('shape', 'Shape', [[0, 'Circle'], [1, 'Square']]), pt('center', 'Centre'), num('amount', 'Magnification (%)', 200, 10, 2000, 0.5), num('size', 'Size', 220, 1, 4000, 0.5), num('feather', 'Feather', 4, 0, 500, 0.5), num('ring', 'Rim', 0, 0, 100, 0.25), col('ringColor', 'Rim Colour', '#ffffff'), num('opacity', 'Opacity (%)', 100, 0, 100, 0.5)],
    code: `vec4 fx(vec2 p) {
  vec2 c = vec2(u_centerX, u_centerY) * u_unit, d = p - c;
  float r = u_size * u_unit, k = pick(u_shape > 0.5, max(abs(d.x), abs(d.y)), length(d));
  float inside = 1.0 - smoothstep(r - max(1.0, u_feather * u_unit), r, k);
  vec4 base = at(u_tex, p), big = at(u_tex, c + d * 100.0 / u_amount);
  vec4 res = mix(base, big, inside * u_opacity / 100.0);
  float w = u_ring * u_unit, rim = sat(0.5 * w - abs(k - r) + 0.5) * pick(w > 0.0, 1.0, 0.0);
  return mix(res, vec4(u_ringColor, 1.0), rim);
}`,
  }),

  // ---- Time ----
  { type: 'timewarp', name: 'Timewarp', group: 'Time', canvas2d: true, near: true, params: [sel('mode', 'Adjust By', [[0, 'Speed'], [1, 'Frame time (sec)']]), num('speed', 'Speed (%)', 50, -400, 400, 0.5), num('at', 'Frame Time (sec)', 0, 0, 3600, 0.01), chk('blend', 'Mix Neighbouring Frames', 1)], draw: drawTimewarp },
  { type: 'timeDisplace', name: 'Time Displacement', group: 'Time', canvas2d: true, near: true, heavy: true, params: [sel('shape', 'Later Towards', [[0, 'The bottom'], [1, 'The top'], [2, 'The right'], [3, 'The left'], [4, 'The edges']]), num('max', 'Most Seconds Apart', 0.5, -10, 10, 0.01), aval('steps', 'Steps', 16, 2, 48, 1)], draw: drawTimeDisplace },
  { type: 'wideTime', name: 'Wide Time', group: 'Time', canvas2d: true, near: true, heavy: true, params: [aval('before', 'Frames Before', 4, 0, 16, 1), aval('after', 'Frames After', 0, 0, 16, 1), num('mix', 'Mix With the Layer (%)', 0, 0, 100, 0.5)], draw: drawWideTime },

  // ---- Channel ----
  dual({
    type: 'setChannels', name: 'Set Channels', group: 'Channel',
    params: [layer('mapLayer', 'Second Layer'), ...[['r', 'Red', 0], ['g', 'Green', 1], ['b', 'Blue', 2], ['a', 'Alpha', 3]].flatMap(([k, n, d]) => [sel(`${k}From`, `${n} From`, [[0, 'This layer'], [1, 'Second layer']]), sel(`${k}Ch`, `${n} Channel`, CHANNELS, d)])],
    code: `${CHAN}vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p)), m = unp(at(u_map, p));
  if (u_mapLayer < 0.5) { m = c; }
  vec4 v = vec4(chan(pick(u_rFrom > 0.5, m, c), u_rCh), chan(pick(u_gFrom > 0.5, m, c), u_gCh), chan(pick(u_bFrom > 0.5, m, c), u_bCh), chan(pick(u_aFrom > 0.5, m, c), u_aCh));
  return pre(v);
}`,
  }),
  dual({
    type: 'shiftChannels', name: 'Shift Channels', group: 'Channel',
    params: [sel('r', 'Take Red From', CHANNELS, 0), sel('g', 'Take Green From', CHANNELS, 1), sel('b', 'Take Blue From', CHANNELS, 2), sel('a', 'Take Alpha From', CHANNELS, 3)],
    code: `${CHAN}vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p));
  return pre(vec4(chan(c, u_r), chan(c, u_g), chan(c, u_b), chan(c, u_a)));
}`,
  }),
  dual({
    type: 'calculations', name: 'Calculations', group: 'Channel',
    params: [
      sel('one', 'First Channel', CHANNELS, 4), layer('mapLayer', 'Second Layer'), sel('two', 'Second Channel', CHANNELS, 4), chk('invert', 'Invert Second'),
      sel('op', 'Blend', [[0, 'Multiply'], [1, 'Screen'], [2, 'Add'], [3, 'Subtract'], [4, 'Difference'], [5, 'Darken'], [6, 'Lighten'], [7, 'Overlay']]), num('mix', 'Strength (%)', 100, 0, 100, 0.5), sel('out', 'Result Goes To', [[0, 'A grey picture'], [1, 'The layer’s transparency']]),
    ],
    code: `${CHAN}vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p)), m = unp(at(u_map, p));
  if (u_mapLayer < 0.5) { m = c; }
  float a = chan(c, u_one), b = chan(m, u_two), v = a * b;
  if (u_invert > 0.5) { b = 1.0 - b; v = a * b; }
  if (u_op > 6.5) { v = pick(a < 0.5, 2.0 * a * b, 1.0 - 2.0 * (1.0 - a) * (1.0 - b)); }
  else if (u_op > 5.5) { v = max(a, b); }
  else if (u_op > 4.5) { v = min(a, b); }
  else if (u_op > 3.5) { v = abs(a - b); }
  else if (u_op > 2.5) { v = a - b; }
  else if (u_op > 1.5) { v = a + b; }
  else if (u_op > 0.5) { v = a + b - a * b; }
  v = sat(mix(a, v, u_mix / 100.0));
  return pre(pick(u_out > 0.5, vec4(c.rgb, c.a * v), vec4(vec3(v), c.a)));
}`,
  }),
  dual({
    type: 'blendLayer', name: 'Blend', group: 'Channel',
    params: [layer('mapLayer', 'Blend With Layer'), sel('mode', 'Mode', [[0, 'Cross-fade'], [1, 'Colour only'], [2, 'Tint only'], [3, 'Darken only'], [4, 'Lighten only']]), num('original', 'Keep of the Layer (%)', 50, 0, 100, 0.5)],
    code: `vec4 fx(vec2 p) {
  vec4 a = at(u_tex, p), b = at(u_map, p), x = unp(a), y = unp(b);
  if (u_mapLayer < 0.5) { return a; }
  float k = 1.0 - u_original / 100.0;
  if (u_mode < 0.5) { return mix(a, b, k); }
  vec3 h1 = rgb2hsv(x.rgb), h2 = rgb2hsv(y.rgb), v = min(x.rgb, y.rgb);
  if (u_mode > 3.5) { v = max(x.rgb, y.rgb); }
  else if (u_mode < 1.5) { v = hsv2rgb(vec3(h2.x, h2.y, h1.z)); }
  else if (u_mode < 2.5) { v = pick(h1.y > 0.02, hsv2rgb(vec3(h2.x, h1.y, h1.z)), x.rgb); }
  return pre(vec4(mix(x.rgb, v, k * y.a), x.a));
}`,
  }),

  // ---- Generate ----
  { type: 'scribble', name: 'Scribble', group: 'Generate', canvas2d: true, masks: true, params: [sel('source', 'Fill', [[0, 'The layer’s outline'], [1, 'Its masks']]), col('color', 'Colour', '#ffffff'), num('opacity', 'Opacity (%)', 100, 0, 100, 0.5), ang('angle', 'Angle', 45), num('width', 'Stroke Width', 6, 0.2, 200, 0.1), num('spacing', 'Spacing', 14, 1, 300, 0.25), num('curviness', 'Curviness (%)', 30, 0, 100, 0.5), num('variation', 'Variation (%)', 40, 0, 100, 0.5), num('start', 'Start (%)', 0, 0, 100, 0.25), num('end', 'End (%)', 100, 0, 100, 0.25), num('wiggles', 'Wiggles a Second', 5, 0, 60, 0.5), sel('composite', 'Composite', [[0, 'Over the layer'], [1, 'On transparent'], [2, 'Reveal the layer']]), aval('seed', 'Random Seed', 1, 0, 9999, 1)], draw: drawScribble },
  { type: 'timecode', name: 'Timecode', group: 'Generate', canvas2d: true, params: [sel('format', 'Show', [[0, 'Hours:minutes:seconds:frames'], [1, 'Minutes:seconds'], [2, 'Frame number'], [3, 'Seconds.hundredths']]), pt('position', 'Position', 960, 990), num('size', 'Text Size', 48, 4, 600, 0.5), col('color', 'Text Colour', '#ffffff'), chk('box', 'Box Behind', 1), num('boxOpacity', 'Box Opacity (%)', 60, 0, 100, 0.5), num('offset', 'Starts At (sec)', 0, -36000, 36000, 0.01), aval('fps', 'Frames a Second', 30, 1, 120, 1), chk('only', 'On Transparent')], draw: drawTimecode },
  { type: 'numbers', name: 'Numbers', group: 'Generate', canvas2d: true, params: [sel('format', 'Type', [[0, 'Number'], [1, 'Number with commas'], [2, 'Date'], [3, 'Time'], [4, 'Hexadecimal']]), num('value', 'Value', 0, -1e9, 1e9, 0.01), num('random', 'Random Up To', 0, 0, 1e9, 1), num('perSecond', 'New Random Number a Second', 12, 0, 60, 0.5), aval('decimals', 'Decimals', 0, 0, 8, 1), { key: 'before', label: 'Before', type: 'words', def: '' }, { key: 'after', label: 'After', type: 'words', def: '' }, pt('position', 'Position'), num('size', 'Text Size', 120, 4, 1200, 0.5), col('color', 'Colour', '#ffffff'), sel('align', 'Align', [[0, 'Middle'], [1, 'Left'], [2, 'Right']]), chk('only', 'On Transparent')], draw: drawNumbers },
  { type: 'paintBucket', name: 'Paint Bucket', group: 'Generate', canvas2d: true, params: [pt('point', 'Fill Point'), num('tolerance', 'Tolerance', 20, 0, 255, 0.5), sel('by', 'Fills', [[0, 'Alike colours'], [1, 'Where it is see-through'], [2, 'Up to transparency']]), num('spread', 'Grow', 0, -40, 100, 0.25), num('soften', 'Soften', 1, 0, 100, 0.25), col('color', 'Colour', '#ff3b30'), num('opacity', 'Opacity (%)', 100, 0, 100, 0.5)], draw: drawPaintBucket },

  // ---- Blur & Sharpen ----
  dual({
    type: 'compoundBlur', name: 'Compound Blur', group: 'Blur & Sharpen', heavy: true,
    params: [layer('mapLayer', 'Blur Layer (white blurs most)'), num('max', 'Maximum Blur', 20, 0, 300, 0.5), chk('invert', 'Invert Blur')],
    code: `float much(vec2 p) {
  vec4 m = at(u_map, p);
  float k = luma(m.rgb);
  return pick(u_invert > 0.5, 1.0 - k, k);
}
vec4 fx(vec2 p) {
  float r = u_max * u_unit * much(p), n = pick(u_lite > 0.5, 24.0, 64.0), w = 0.0;
  if (r < 0.5) { return at(u_tex, p); }
  vec4 sum = vec4(0.0);
  for (float i = 0.0; i < n; i += 1.0) {
    float d = sqrt((i + 0.5) / n), a = i * 2.39996, k = exp(-2.0 * d * d);
    sum += at(u_tex, p + vec2(cos(a), sin(a)) * d * r) * k;
    w += k;
  }
  return sum / w;
}`,
  }),
  dual({
    type: 'bilateralBlur', name: 'Bilateral Blur (Keeps Edges)', group: 'Blur & Sharpen', heavy: true,
    params: [num('radius', 'Radius', 12, 0, 100, 0.25), num('threshold', 'Threshold', 15, 0.5, 100, 0.25), chk('colorize', 'Keep Colours', 1)],
    code: `vec4 fx(vec2 p) {
  vec4 c = at(u_tex, p), sum = vec4(0.0);
  float r = u_radius * u_unit, s = max(0.005, u_threshold / 100.0), w = 0.0, n = pick(u_lite > 0.5, 2.0, 5.0);
  if (r >= 0.5) {
    for (float j = -n; j <= n; j += 1.0) {
      for (float i = -n; i <= n; i += 1.0) {
        vec2 o1 = vec2(i, j) / n;
        vec4 t = at(u_tex, p + o1 * r), e = (t - c) / s;
        float k = exp(-2.0 * dot(o1, o1) - 0.5 * dot(e, e));
        sum += t * k;
        w += k;
      }
    }
    c = sum / w;
  }
  return pick(u_colorize > 0.5, c, vec4(vec3(luma(c.rgb)), c.a));
}`,
  }),
  dual({
    type: 'unsharpMask', name: 'Unsharp Mask', group: 'Blur & Sharpen', heavy: true,
    params: [num('amount', 'Amount (%)', 80, 0, 500, 0.5), num('radius', 'Radius', 3, 0.1, 200, 0.1), num('threshold', 'Threshold', 0, 0, 255, 0.5)],
    code: [gauss('u_radius * 2.0 * u_unit', [1, 0]), gauss('u_radius * 2.0 * u_unit', [0, 1]), `vec4 fx(vec2 p) {
  vec4 c = at(u_in, p), b = at(u_tex, p);
  vec3 d = c.rgb - b.rgb;
  float k = smoothstep(u_threshold / 255.0 * 0.8, u_threshold / 255.0 * 1.2 + 0.0001, max(abs(d.r), max(abs(d.g), abs(d.b))));
  return vec4(clamp(c.rgb + d * k * u_amount / 100.0, vec3(0.0), vec3(c.a)), c.a);
}`],
  }),
  dual({
    type: 'channelBlur', name: 'Channel Blur', group: 'Blur & Sharpen', heavy: true,
    params: [num('red', 'Red', 0, 0, 300, 0.5), num('green', 'Green', 0, 0, 300, 0.5), num('blue', 'Blue', 20, 0, 300, 0.5), num('alpha', 'Alpha', 0, 0, 300, 0.5)],
    code: [[1, 0], [0, 1]].map((dir) => ({
      code: `vec4 fx(vec2 p) {
  vec4 r = max(vec4(u_red, u_green, u_blue, u_alpha) * u_unit, vec4(0.01)), sum = vec4(0.0), w = vec4(0.0);
  float most = max(max(r.x, r.y), max(r.z, r.w)), n = pick(u_lite > 0.5, 12.0, 24.0), gap = max(1.0, most / n);
  for (float i = -n; i <= n; i += 1.0) {
    vec4 e = vec4(i * gap) / (r * 0.5), k = exp(e * e * -0.5);
    sum += at(u_tex, p + u_dir * i * gap) * k;
    w += k;
  }
  return sum / w;
}`,
      uniforms: () => ({ u_dir: dir }),
    })),
  }),
  dual({
    type: 'vectorBlur', name: 'Vector Blur', group: 'Blur & Sharpen', heavy: true,
    params: [layer('mapLayer', 'Direction From Layer (none: this one)'), num('amount', 'Amount', 24, 0, 300, 0.5), ang('angle', 'Angle Offset', 0), num('smooth', 'Smoothness', 6, 1, 60, 0.25), sel('kind', 'Follow', [[0, 'Along the edges'], [1, 'Across the edges']])],
    code: `float tone(vec2 p) {
  if (u_mapLayer > 0.5) { return luma(at(u_map, p).rgb); }
  return luma(at(u_in, p).rgb);
}
vec2 way(vec2 p) {
  float e = max(1.0, u_smooth * u_unit), x = 0.0, y = 0.0;
  for (float i = 0.0; i < 8.0; i += 1.0) {
    float a = i * PI / 4.0, t = tone(p + vec2(cos(a), sin(a)) * e);
    x += cos(a) * t;
    y += sin(a) * t;
  }
  float turn = radians(u_angle) + pick(u_kind < 0.5, PI * 0.5, 0.0);
  vec2 g = vec2(x * cos(turn) - y * sin(turn), x * sin(turn) + y * cos(turn));
  float l = length(g);
  return g / (l + 0.02);
}
vec4 fx(vec2 p) {
  vec4 sum = at(u_tex, p);
  vec2 d = way(p);
  float r = u_amount * u_unit, n = pick(u_lite > 0.5, 6.0, 12.0), w = 1.0;
  for (float i = 1.0; i <= n; i += 1.0) {
    float k = 1.0 - i / (n + 1.0);
    sum += (at(u_tex, p + d * r * i / n) + at(u_tex, p - d * r * i / n)) * k;
    w += 2.0 * k;
  }
  return sum / w;
}`,
  }),

  // ---- Colour ----
  dual({
    type: 'shadowHighlight', name: 'Shadow / Highlight', group: 'Color Correction', heavy: true,
    params: [num('shadows', 'Shadow Amount (%)', 50, 0, 100, 0.5), num('highlights', 'Highlight Amount (%)', 0, 0, 100, 0.5), num('shadowWidth', 'Shadow Range (%)', 50, 1, 100, 0.5), num('highlightWidth', 'Highlight Range (%)', 50, 1, 100, 0.5), num('radius', 'Radius', 30, 0, 300, 0.5), num('color', 'Colour Correction', 20, -100, 100, 0.5)],
    code: [gauss('u_radius * 2.0 * u_unit', [1, 0]), gauss('u_radius * 2.0 * u_unit', [0, 1]), `vec4 fx(vec2 p) {
  vec4 c = unp(at(u_in, p));
  if (c.a <= 0.0) { return vec4(0.0); }
  float l = luma(unp(at(u_tex, p)).rgb);
  float dark = 1.0 - smoothstep(0.0, u_shadowWidth / 100.0, l), light = smoothstep(1.0 - u_highlightWidth / 100.0, 1.0, l);
  vec3 up = pow(max(c.rgb, vec3(0.0)), vec3(1.0 / (1.0 + 1.6 * u_shadows / 100.0 * dark)));
  vec3 v = pow(max(up, vec3(0.0)), vec3(1.0 + 1.6 * u_highlights / 100.0 * light));
  float k = (dark * u_shadows + light * u_highlights) / 100.0;
  v = mix(vec3(luma(v)), v, 1.0 + u_color / 100.0 * k);
  return pre(vec4(sat(v), c.a));
}`],
  }),
  dual({
    type: 'colorama', name: 'Colorama', group: 'Color Correction',
    params: [
      sel('source', 'Colour By', [[0, 'Brightness'], [1, 'Hue'], [2, 'Saturation'], [3, 'Red'], [4, 'Green'], [5, 'Blue'], [6, 'Alpha']]), sel('palette', 'Colours', [[0, 'Rainbow'], [1, 'Fire'], [2, 'Ocean'], [3, 'Your own four']]),
      num('cycles', 'Repeats', 1, 0.1, 30, 0.05), ang('shift', 'Phase Shift', 0), num('speed', 'Turns a Second', 0, -10, 10, 0.01), col('c1', 'Colour 1', '#1b1464'), col('c2', 'Colour 2', '#ed1e79'), col('c3', 'Colour 3', '#ffcc00'), col('c4', 'Colour 4', '#ffffff'), num('blend', 'Blend With Original (%)', 0, 0, 100, 0.5),
    ],
    code: colour(`float x = luma(c.rgb);
  vec3 h = rgb2hsv(c.rgb);
  if (u_source > 5.5) { x = c.a; } else if (u_source > 4.5) { x = c.b; } else if (u_source > 3.5) { x = c.g; } else if (u_source > 2.5) { x = c.r; } else if (u_source > 1.5) { x = h.y; } else if (u_source > 0.5) { x = h.x; }
  // (a whole turn from 0 to 1 stops just short, or white would start again at black)
  float t = fract(x * u_cycles * 0.999 + u_shift / 360.0 + u_time * u_speed);
  vec3 a = hsv2rgb(vec3(t, 1.0, 1.0));
  if (u_palette > 2.5) { a = four(t, u_c1, u_c2, u_c3, u_c4); }
  else if (u_palette > 1.5) { a = four(t, vec3(0.0, 0.03, 0.15), vec3(0.0, 0.3, 0.6), vec3(0.1, 0.75, 0.8), vec3(0.95, 1.0, 1.0)); }
  else if (u_palette > 0.5) { a = four(t, vec3(0.05, 0.0, 0.0), vec3(0.8, 0.1, 0.0), vec3(1.0, 0.7, 0.05), vec3(1.0, 1.0, 0.9)); }
  v = mix(a, c.rgb, u_blend / 100.0);`, `vec3 four(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  if (t < 0.3333333) { return mix(a, b, t * 3.0); }
  if (t < 0.6666667) { return mix(b, c, t * 3.0 - 1.0); }
  return mix(c, d, t * 3.0 - 2.0);
}
`),
  }),
  {
    ...dual({
      type: 'equalize', name: 'Equalize', group: 'Color Correction',
      params: [sel('mode', 'Equalize', [[0, 'Brightness'], [1, 'Red, green and blue']]), num('amount', 'Amount (%)', 100, 0, 100, 0.5)],
      code: colour(`float l = luma(c.rgb);
  vec3 e = vec3(lut(c.r).r, lut(c.g).g, lut(c.b).b);
  if (u_mode < 0.5) { e = c.rgb * (lut(l).a / max(l, 0.004)); }
  v = mix(c.rgb, e, u_amount / 100.0);`),
    }),
    frame: ({ source }) => ({ lut: equalizeLut(source) }),
  },
  dual({
    type: 'changeToColor', name: 'Change to Color', group: 'Color Correction',
    params: [col('from', 'From', '#0a84ff'), col('to', 'To', '#ff2d55'), sel('change', 'Change', [[0, 'Hue'], [1, 'Hue and brightness'], [2, 'Hue and saturation'], [3, 'Hue, brightness and saturation']], 2), num('hue', 'Hue Tolerance (%)', 12, 0, 100, 0.25), num('light', 'Brightness Tolerance (%)', 70, 0, 100, 0.25), num('saturation', 'Saturation Tolerance (%)', 70, 0, 100, 0.25), num('softness', 'Softness (%)', 40, 0, 100, 0.5), chk('matte', 'View Matte')],
    code: colour(`vec3 h = rgb2hsv(c.rgb), a = rgb2hsv(u_from), b = rgb2hsv(u_to);
  float dh = abs(fract(h.x - a.x + 0.5) - 0.5) * 2.0;
  float k = inside(dh, u_hue / 100.0) * inside(abs(h.z - a.z), u_light / 100.0) * inside(abs(h.y - a.y), u_saturation / 100.0) * smoothstep(0.02, 0.08, h.y);
  float value = h.z, much = h.y;
  if (u_change > 2.5 || (u_change > 0.5 && u_change < 1.5)) { value = sat(h.z + b.z - a.z); }
  if (u_change > 1.5) { much = sat(h.y * b.y / max(a.y, 0.01)); }
  v = mix(c.rgb, hsv2rgb(vec3(b.x + fract(h.x - a.x + 0.5) - 0.5, much, value)), k);
  if (u_matte > 0.5) { v = vec3(k); }`, `float inside(float d, float t) { return 1.0 - smoothstep(t * (1.0 - u_softness / 100.0), t + 0.0001, d); }
`),
  }),
  dual({
    type: 'colorLink', name: 'Color Link', group: 'Color Correction', heavy: true,
    params: [layer('mapLayer', 'Source Layer'), sel('mode', 'Blend', [[0, 'Colour'], [1, 'Multiply'], [2, 'Screen'], [3, 'Fill']]), num('amount', 'Amount (%)', 60, 0, 100, 0.5)],
    code: `vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p)), sum = vec4(0.0);
  if (u_mapLayer < 0.5 || c.a <= 0.0) { return pre(c); }
  for (float j = 0.0; j < 8.0; j += 1.0) {
    for (float i = 0.0; i < 8.0; i += 1.0) { sum += at(u_map, (vec2(i, j) + vec2(0.5)) / 8.0 * u_res); }
  }
  vec3 a = unp(sum / 64.0).rgb, v = a;
  if (u_mode < 0.5) { v = c.rgb * a / max(luma(a), 0.02); }
  else if (u_mode < 1.5) { v = c.rgb * a; }
  else if (u_mode < 2.5) { v = c.rgb + a - c.rgb * a; }
  return pre(vec4(sat(mix(c.rgb, v, u_amount / 100.0)), c.a));
}`,
  }),
  dual({
    type: 'videoLimiter', name: 'Video Limiter', group: 'Color Correction',
    params: [num('low', 'Darkest (%)', 0, 0, 50, 0.1), num('high', 'Brightest (%)', 100, 50, 100, 0.1), num('knee', 'Squeeze Starts Before (%)', 5, 0, 40, 0.5), num('chroma', 'Most Saturation (%)', 100, 0, 100, 0.5), chk('warn', 'Show What Was Out of Range')],
    code: colour(`float l = luma(c.rgb), lo = u_low / 100.0, hi = u_high / 100.0, k = max(0.0001, u_knee / 100.0), t = l;
  if (l > hi - k) { t = hi - k * exp(-(l - hi + k) / k); }
  if (l < lo + k) { t = lo + k * exp((l - lo - k) / k); }
  // the colour as a whole gets darker or lighter, so its hue stays
  v = c.rgb * t / max(l, 0.0001);
  v = v * min(1.0, hi / max(max(max(v.r, v.g), v.b), 0.0001));
  v = max(v, vec3(lo));
  float g = luma(v), s = max(max(v.r, v.g), v.b) - min(min(v.r, v.g), v.b), cap = u_chroma / 100.0;
  v = mix(vec3(g), v, pick(s > cap, cap / max(s, 0.0001), 1.0));
  if (u_warn > 0.5 && length(v - c.rgb) > 0.02) { v = vec3(1.0, 0.1, 0.4); }`),
  }),
  {
    ...dual({
      type: 'applyLut', name: 'Apply Color LUT', group: 'Color Correction',
      params: [{ key: 'lutId', label: 'LUT', type: 'lut', def: '' }, num('amount', 'Amount (%)', 100, 0, 100, 0.5)],
      code: [{
        code: colour(`if (u_n > 1.5) {
    vec3 x = sat(c.rgb) * (u_n - 1.0), f = fract(x), b = floor(x);
    // the cube as a strip of slices, one for each blue
    vec3 lo = slice(x.x, x.y, b.z), hi = slice(x.x, x.y, min(b.z + 1.0, u_n - 1.0));
    v = mix(c.rgb, mix(lo, hi, f.z), u_amount / 100.0);
  }`, `vec3 cell(float r, float g, float b) { return strip(vec2((b * u_n + r + 0.5) / (u_n * u_n), (g + 0.5) / u_n)).rgb; }
vec3 slice(float r, float g, float b) {
  float r0 = floor(r), g0 = floor(g), r1 = min(r0 + 1.0, u_n - 1.0), g1 = min(g0 + 1.0, u_n - 1.0);
  return mix(mix(cell(r0, g0, b), cell(r1, g0, b), r - r0), mix(cell(r0, g1, b), cell(r1, g1, b), r - r0), g - g0);
}
`),
        uniforms: (v, ctx) => ({ u_n: ctx?.frame?.n || 0 }),
      }],
    }),
    frame: ({ values, lut }) => lutStrip(lut?.(values.lutId)),
  },

  // ---- Noise & Grain ----
  dual({
    type: 'median', name: 'Median', group: 'Noise & Grain', heavy: true,
    params: [num('radius', 'Radius', 3, 0, 40, 0.25)],
    code: `vec4 fx(vec2 p) {
  float r = u_radius * u_unit;
  if (r < 0.3) { return at(u_tex, p); }
  // the middle value: halved in on, 7 times, by counting how many samples are below
  vec4 lo = vec4(0.0), hi = vec4(1.0);
  for (float k = 0.0; k < 7.0; k += 1.0) {
    vec4 mid = (lo + hi) * 0.5, below = vec4(0.0);
    for (float j = -2.0; j <= 2.0; j += 1.0) {
      for (float i = -2.0; i <= 2.0; i += 1.0) { below += step(at(u_tex, p + vec2(i, j) * r * 0.5), mid); }
    }
    vec4 up = step(below, vec4(12.5));
    lo = mix(lo, mid, up);
    hi = mix(mid, hi, up);
  }
  vec4 v = (lo + hi) * 0.5;
  return vec4(min(v.rgb, vec3(v.a)), v.a);
}`,
  }),
  dual({
    type: 'dustScratches', name: 'Dust & Scratches', group: 'Noise & Grain', heavy: true,
    params: [num('radius', 'Radius', 3, 0.5, 40, 0.25), num('threshold', 'Threshold', 20, 0, 255, 0.5)],
    code: `vec4 fx(vec2 p) {
  float r = u_radius * u_unit;
  vec4 c = at(u_tex, p), lo = vec4(0.0), hi = vec4(1.0);
  for (float k = 0.0; k < 7.0; k += 1.0) {
    vec4 mid = (lo + hi) * 0.5, below = vec4(0.0);
    for (float j = -2.0; j <= 2.0; j += 1.0) {
      for (float i = -2.0; i <= 2.0; i += 1.0) { below += step(at(u_tex, p + vec2(i, j) * r * 0.5), mid); }
    }
    vec4 up = step(below, vec4(12.5));
    lo = mix(lo, mid, up);
    hi = mix(mid, hi, up);
  }
  vec4 m = (lo + hi) * 0.5, d = abs(c - m);
  float t = u_threshold / 255.0, k2 = smoothstep(t * 0.7, t * 1.3 + 0.002, max(max(d.r, d.g), d.b));
  vec4 v = mix(c, m, k2);
  return vec4(min(v.rgb, vec3(v.a)), v.a);
}`,
  }),
  dual({
    type: 'matchGrain', name: 'Match Grain', group: 'Noise & Grain', cat: 'Retro',
    params: [layer('mapLayer', 'Grain From Layer'), num('amount', 'Intensity (%)', 100, 0, 500, 0.5), num('size', 'Size (%)', 100, 25, 400, 1), num('shadows', 'In Shadows (%)', 100, 0, 200, 1), num('highlights', 'In Highlights (%)', 60, 0, 200, 1), chk('mono', 'One Colour')],
    code: `vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p));
  if (u_mapLayer < 0.5 || c.a <= 0.0) { return pre(c); }
  vec2 q = p * 100.0 / u_size;
  q = vec2(mod1(q.x, u_res.x), mod1(q.y, u_res.y));
  vec3 sum = vec3(0.0);
  for (float j = -1.0; j <= 1.0; j += 1.0) {
    for (float i = -1.0; i <= 1.0; i += 1.0) { sum += at(u_map, q + vec2(i, j) * 1.5).rgb; }
  }
  // what stands out of its surroundings by a little is grain; by a lot, it is the picture
  vec3 g = at(u_map, q).rgb - sum / 9.0;
  g = g * exp(-dot(g, g) * 60.0);
  if (u_mono > 0.5) { g = vec3(luma(g)); }
  float k = mix(u_shadows, u_highlights, luma(c.rgb)) / 100.0 * u_amount / 100.0;
  return pre(vec4(sat(c.rgb + g * k * 1.125), c.a));
}`,
  }),

  // ---- Keying ----
  dual({
    type: 'colorDifferenceKey', name: 'Color Difference Key', group: 'Keying',
    params: [col('key', 'Key Colour', '#00b140'), num('aBlack', 'Matte Black (%)', 5, 0, 100, 0.25), num('aWhite', 'Matte White (%)', 90, 0, 100, 0.25), num('gamma', 'Matte Gamma', 1, 0.1, 5, 0.01), num('spill', 'Remove Colour Spill (%)', 100, 0, 100, 0.5), sel('view', 'View', [[0, 'Result'], [1, 'Matte']])],
    code: `float lead(vec3 c, vec3 k) {
  if (k.g >= k.r && k.g >= k.b) { return c.g - max(c.r, c.b); }
  if (k.b >= k.r) { return c.b - max(c.r, c.g); }
  return c.r - max(c.g, c.b);
}
vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p));
  float whole = max(0.02, lead(u_key, u_key)), d = max(0.0, lead(c.rgb, u_key));
  float m = 1.0 - sat(d / whole), lo = u_aBlack / 100.0;
  m = pow(sat((m - lo) / max(0.01, u_aWhite / 100.0 - lo)), 1.0 / u_gamma);
  if (u_view > 0.5) { return vec4(vec3(m * c.a), 1.0); }
  vec3 k = step(vec3(max(max(u_key.r, u_key.g), u_key.b)), u_key);
  return pre(vec4(max(c.rgb - k * d * u_spill / 100.0, vec3(0.0)), c.a * m));
}`,
  }),

  // ---- Perspective ----
  dual({
    type: 'sphere', name: 'Sphere', group: 'Perspective',
    params: [num('radius', 'Radius', 400, 1, 4000, 0.5), pt('center', 'Centre'), ang('rx', 'Turn X', 0), ang('ry', 'Turn Y', 0), ang('rz', 'Turn Z', 0), num('light', 'Light (%)', 70, 0, 200, 0.5), ang('lightAngle', 'Light Direction', -45), num('ambient', 'Ambient (%)', 35, 0, 100, 0.5), num('shine', 'Shine (%)', 30, 0, 200, 0.5), sel('render', 'Show', [[0, 'Whole ball'], [1, 'Outside only'], [2, 'Inside only']])],
    code: `${TURN}vec4 skin(vec3 n) {
  vec2 a = turn(vec2(n.x, n.y), -radians(u_rz)), b = turn(vec2(a.y, n.z), radians(u_rx)), c = turn(vec2(a.x, b.y), radians(u_ry));
  float x = fract(atan2(c.x, c.y) / (2.0 * PI) + 0.5), y = asin(clamp(b.x, -1.0, 1.0)) / PI + 0.5;
  return at(u_tex, clamp(vec2(x, y) * u_res, vec2(0.5), u_res - vec2(0.5)));
}
vec4 fx(vec2 p) {
  float r = u_radius * u_unit;
  vec2 d = (p - vec2(u_centerX, u_centerY) * u_unit) / r;
  float k = 1.0 - dot(d, d), cover = sat((1.0 - length(d)) * r + 0.5);
  if (cover <= 0.0) { return vec4(0.0); }
  vec3 n = vec3(d, sqrt(max(k, 0.0)));
  float a = radians(u_lightAngle - 90.0);
  vec3 l = normalize(vec3(cos(a), sin(a), 0.9));
  vec4 front = skin(n), back = skin(vec3(d, -n.z));
  float lit = u_ambient / 100.0 + sat(dot(n, l)) * u_light / 100.0, dim = u_ambient / 100.0 + sat(-dot(vec3(d, -n.z), l)) * u_light / 100.0;
  front = vec4(min(front.rgb * lit + vec3(pow(sat(n.z * 0.4 + dot(n, l) * 0.6), 40.0) * u_shine / 100.0 * front.a), vec3(front.a)), front.a);
  back = vec4(min(back.rgb * dim, vec3(back.a)), back.a);
  vec4 res = front + back * (1.0 - front.a);
  if (u_render > 1.5) { res = back; } else if (u_render > 0.5) { res = front; }
  return res * cover;
}`,
  }),
  dual({
    type: 'cylinder', name: 'Cylinder', group: 'Perspective',
    params: [num('radius', 'Radius', 400, 1, 4000, 0.5), pt('center', 'Centre'), ang('turn', 'Turn', 0), num('height', 'Height (%)', 100, 1, 400, 0.5), num('wrap', 'Picture Goes Round (%)', 100, 5, 100, 0.5), num('light', 'Light (%)', 60, 0, 200, 0.5), num('ambient', 'Ambient (%)', 40, 0, 100, 0.5), num('tilt', 'Tilt', 0, -60, 60, 0.25), sel('render', 'Show', [[0, 'Whole'], [1, 'Outside only'], [2, 'Inside only']])],
    code: `vec4 side(float x, float y, float z) {
  // where a point of the round surface is on the picture
  float a = atan2(x, z) / (2.0 * PI) + u_turn / 360.0;
  a = fract(a + 0.5) - 0.5;
  float w = u_wrap / 100.0;
  if (abs(a) > w * 0.5 || abs(y) > 0.5) { return vec4(0.0); }
  vec4 c = at(u_tex, vec2(a / w + 0.5, y + 0.5) * u_res);
  float lit = u_ambient / 100.0 + sat(z * 0.8 - x * 0.5) * u_light / 100.0;
  return vec4(min(c.rgb * lit, vec3(c.a)), c.a);
}
vec4 fx(vec2 p) {
  float r = u_radius * u_unit, h = u_res.y * u_height / 100.0, t = sin(radians(u_tilt)), c = cos(radians(u_tilt));
  vec2 d = p - vec2(u_centerX, u_centerY) * u_unit;
  float x = d.x / r, z = sqrt(max(0.0, 1.0 - x * x)), cover = sat((1.0 - abs(x)) * r + 0.5);
  vec4 a = side(x, (d.y - z * r * t) / c / h, z), b = side(x, (d.y + z * r * t) / c / h, -z);
  vec4 res = a + b * (1.0 - a.a);
  if (u_render > 1.5) { res = b; } else if (u_render > 0.5) { res = a; }
  return res * cover;
}`,
  }),
  dual({
    type: 'spotlight', name: 'Spotlight', group: 'Perspective', cat: 'Light',
    params: [pt('from', 'From', 300, 100), pt('to', 'To'), num('height', 'Height', 600, 1, 5000, 1), num('cone', 'Cone Angle', 35, 1, 160, 0.25), num('softness', 'Edge Softness (%)', 50, 0, 100, 0.5), num('intensity', 'Intensity (%)', 100, 0, 400, 0.5), col('color', 'Colour', '#ffffff'), num('ambient', 'Ambient (%)', 15, 0, 100, 0.5), sel('render', 'Show', [[0, 'Light on the layer'], [1, 'Light only'], [2, 'As transparency']])],
    code: `vec4 fx(vec2 p) {
  vec4 c = at(u_tex, p);
  vec3 lamp = vec3(u_fromX, u_fromY, u_height), aim = normalize(vec3(u_toX, u_toY, 0.0) - lamp), ray = vec3(p / u_unit, 0.0) - lamp;
  float d = length(ray), a = acos(clamp(dot(ray / d, aim), -1.0, 1.0)), half2 = radians(u_cone) * 0.5;
  float k = (1.0 - smoothstep(half2 * (1.0 - u_softness / 100.0), half2 + 0.002, a)) * u_intensity / 100.0;
  k = pick(k < 0.004, 0.0, k);
  if (u_render > 1.5) { return c * sat(k); }
  if (u_render > 0.5) { return vec4(sat(u_color * k), sat(k)); }
  return vec4(min(c.rgb * (vec3(u_ambient / 100.0) + u_color * k), vec3(c.a)), c.a);
}`,
  }),
  dual({
    type: 'radialShadow', name: 'Radial Shadow', group: 'Perspective', cat: 'Light', heavy: true,
    params: [col('color', 'Shadow Colour', '#000000'), num('opacity', 'Opacity (%)', 60, 0, 100, 0.5), pt('light', 'Light Source', 500, 200), num('distance', 'Distance', 15, 0, 200, 0.25), num('softness', 'Softness', 20, 0, 400, 0.5), chk('own', 'Coloured by the Layer (glass)'), chk('only', 'Shadow Only')],
    code: `vec4 fx(vec2 p) {
  vec4 c = at(u_tex, p), sum = vec4(0.0);
  vec2 l = vec2(u_lightX, u_lightY) * u_unit;
  vec2 q = l + (p - l) / (1.0 + u_distance / 100.0);
  float r = u_softness * u_unit, n = pick(u_lite > 0.5, 16.0, 48.0), w = 0.0;
  for (float i = 0.0; i < n; i += 1.0) {
    float d = sqrt((i + 0.5) / n), a = i * 2.39996, k = exp(-2.0 * d * d);
    vec2 s = q + vec2(cos(a), sin(a)) * d * r;
    if (s.x > 0.0 && s.y > 0.0 && s.x < u_res.x && s.y < u_res.y) { sum += at(u_tex, s) * k; }
    w += k;
  }
  sum = sum / w;
  vec4 sh = vec4(pick(u_own > 0.5, sum.rgb, u_color * sum.a), sum.a) * u_opacity / 100.0;
  if (u_only > 0.5) { return sh; }
  return c + sh * (1.0 - c.a);
}`,
  }),

  // ---- Stylize ----
  dual({
    type: 'texturize', name: 'Texturize', group: 'Stylize',
    params: [layer('mapLayer', 'Texture Layer (none: canvas weave)'), ang('light', 'Light Direction', -45), num('contrast', 'Texture Contrast (%)', 100, 0, 400, 1), num('scale', 'Texture Scale (%)', 100, 10, 1000, 1)],
    code: `float tone(vec2 q) {
  if (u_mapLayer > 0.5) { return luma(at(u_map, vec2(mod1(q.x, u_res.x), mod1(q.y, u_res.y))).rgb); }
  vec2 t = q / u_unit / 8.0 * PI;
  return 0.5 + 0.25 * (sin(t.x) * cos(t.y * 0.5) + cos(t.x * 0.5) * sin(t.y));
}
vec4 fx(vec2 p) {
  vec4 c = at(u_tex, p);
  float a = radians(u_light - 90.0);
  vec2 q = p * 100.0 / u_scale, d = vec2(cos(a), sin(a)) * max(0.75, u_unit);
  float k = (tone(q - d) - tone(q + d)) * u_contrast / 100.0;
  return vec4(clamp(c.rgb - vec3(k * c.a), vec3(0.0), vec3(c.a)), c.a);
}`,
  }),
  dual({
    type: 'brushStrokes', name: 'Brush Strokes', group: 'Stylize', heavy: true,
    params: [ang('angle', 'Stroke Angle', 60), num('size', 'Brush Size', 10, 2, 100, 0.25), num('length', 'Stroke Length', 40, 2, 400, 0.5), num('random', 'Stroke Randomness (%)', 40, 0, 100, 0.5), chk('follow', 'Follow the Picture'), num('blend', 'Blend With Original (%)', 0, 0, 100, 0.5), num('seed', 'Random Seed', 1, 0, 9999, 1)],
    code: `${TURN}float tone(vec2 p) { return luma(at(u_tex, p).rgb); }
vec4 fx(vec2 p) {
  vec4 c = at(u_tex, p), res = c;
  float top = -1.0, wide = max(1.0, u_size * u_unit), len = max(wide, u_length * u_unit), base = radians(u_angle - 90.0);
  if (u_follow > 0.5) {
    float e = wide * 1.5;
    vec2 g = vec2(tone(p + vec2(e, 0.0)) - tone(p - vec2(e, 0.0)), tone(p + vec2(0.0, e)) - tone(p - vec2(0.0, e)));
    if (length(g) > 0.03) { base = floor((atan2(g.y, g.x) + PI * 0.5) / (PI / 8.0) + 0.5) * PI / 8.0; }
  }
  vec2 cell = vec2(len * 0.5, wide * 0.7), q = turn(p, -base);
  vec2 at0 = floor(q / cell);
  for (float j = -2.0; j <= 2.0; j += 1.0) {
    for (float i = -2.0; i <= 2.0; i += 1.0) {
      vec2 id = at0 + vec2(i, j);
      float r1 = rnd(id, u_seed), r2 = rnd(id, u_seed + 1.0), r3 = rnd(id, u_seed + 2.0), z = rnd(id, u_seed + 3.0);
      vec2 mid = (id + vec2(r1, r2) * 0.8 + vec2(0.1)) * cell, d = turn(q - mid, -(r3 - 0.5) * u_random / 100.0 * 1.6);
      float l = len * 0.5 * (1.0 - 0.6 * r2 * u_random / 100.0), x = abs(d.x) / l, y = abs(d.y) / (wide * 0.6);
      float bristle = 0.75 + 0.25 * sin(d.y / wide * 14.0 + r1 * 30.0);
      if (z > top && x * x * x + y * y < 1.0) {
        float cover = smoothstep(0.0, 0.25, 1.0 - x * x * x - y * y);
        res = mix(res, at(u_tex, turn(mid, base)) * mix(1.0, bristle, 0.35), cover);
        top = z;
      }
    }
  }
  res = vec4(res.rgb * c.a / max(res.a, 0.001), c.a);
  return mix(vec4(min(res.rgb, vec3(c.a)), c.a), c, u_blend / 100.0);
}`,
  }),
  dual({
    type: 'glassSurface', name: 'Glass Surface', group: 'Stylize', cat: 'Light',
    params: [layer('mapLayer', 'Bump Layer (none: this one)'), num('softness', 'Softness', 6, 0.5, 100, 0.25), num('height', 'Height', 40, -200, 200, 0.5), num('displace', 'Displacement', 60, -600, 600, 0.5), num('light', 'Light (%)', 80, 0, 300, 0.5), ang('angle', 'Light Direction', -45), num('ambient', 'Ambient (%)', 60, 0, 200, 0.5), num('shine', 'Shine (%)', 60, 0, 300, 0.5)],
    code: `float bump(vec2 p) {
  float e = max(1.0, u_softness * u_unit) * 0.7;
  if (u_mapLayer > 0.5) { return luma((at(u_map, p + vec2(e, e)) + at(u_map, p + vec2(-e, e)) + at(u_map, p + vec2(e, -e)) + at(u_map, p - vec2(e, e)) + at(u_map, p)).rgb) / 5.0; }
  return luma((at(u_tex, p + vec2(e, e)) + at(u_tex, p + vec2(-e, e)) + at(u_tex, p + vec2(e, -e)) + at(u_tex, p - vec2(e, e)) + at(u_tex, p)).rgb) / 5.0;
}
${RELIEF}vec4 fx(vec2 p) {
  vec3 n = slope(p, u_height / 10.0);
  vec4 c = at(u_tex, p + vec2(n.x, n.y) * u_displace * u_unit);
  float a = radians(u_angle - 90.0);
  vec3 l = normalize(vec3(cos(a), sin(a), 0.8));
  float k = u_ambient / 100.0 + sat(dot(n, l)) * u_light / 100.0 * 0.64, s = pow(sat(dot(n, normalize(l + vec3(0.0, 0.0, 1.0)))), 50.0) * u_shine / 100.0;
  return vec4(clamp(c.rgb * k + vec3(s * c.a), vec3(0.0), vec3(c.a)), c.a);
}`,
  }),
  dual({
    type: 'plastic', name: 'Plastic', group: 'Stylize', cat: 'Light',
    params: [layer('mapLayer', 'Bump Layer (none: this one)'), sel('by', 'Height From', [[0, 'Brightness'], [1, 'Transparency']]), num('softness', 'Softness', 8, 0.5, 100, 0.25), num('height', 'Height', 60, -200, 200, 0.5), num('light', 'Light (%)', 70, 0, 300, 0.5), ang('angle', 'Light Direction', -45), col('lightColor', 'Light Colour', '#ffffff'), num('ambient', 'Ambient (%)', 50, 0, 200, 0.5), num('shine', 'Shine (%)', 90, 0, 300, 0.5), num('dust', 'Roughness (%)', 10, 0, 100, 0.5)],
    code: `float tone(vec2 p) {
  vec4 c = pick(u_mapLayer > 0.5, at(u_map, p), at(u_tex, p));
  return pick(u_by > 0.5, c.a, luma(c.rgb));
}
float bump(vec2 p) {
  float e = max(1.0, u_softness * u_unit), s = tone(p);
  for (float i = 0.0; i < 8.0; i += 1.0) { s += tone(p + vec2(cos(i * PI / 4.0), sin(i * PI / 4.0)) * e * (0.5 + 0.5 * mod1(i, 2.0))); }
  return s / 9.0;
}
${RELIEF}vec4 fx(vec2 p) {
  vec4 c = at(u_tex, p);
  vec3 n = slope(p, u_height / 6.0);
  float a = radians(u_angle - 90.0);
  vec3 l = normalize(vec3(cos(a), sin(a), 0.7));
  float k = sat(dot(n, l)) * u_light / 100.0, s = pow(sat(dot(n, normalize(l + vec3(0.0, 0.0, 1.0)))), mix(120.0, 8.0, u_dust / 100.0)) * u_shine / 100.0;
  return vec4(clamp(c.rgb * (vec3(u_ambient / 100.0) + u_lightColor * k) + u_lightColor * s * c.a, vec3(0.0), vec3(c.a)), c.a);
}`,
  }),
  dual({
    type: 'burnFilm', name: 'Burn Film', group: 'Stylize', cat: 'Retro',
    params: [num('burn', 'Burn (%)', 35, 0, 100, 0.25), pt('center', 'Starts At'), num('scale', 'Hole Size', 160, 10, 2000, 1), num('edge', 'Charred Edge', 12, 0, 100, 0.25), num('glow', 'Glow (%)', 80, 0, 300, 0.5), num('seed', 'Random Seed', 1, 0, 9999, 1)],
    code: `float value(vec2 p, float k) {
  vec2 i = floor(p), f = fract(p), s = f * f * (vec2(3.0) - 2.0 * f);
  return mix(mix(rnd(i, k), rnd(i + vec2(1.0, 0.0), k), s.x), mix(rnd(i + vec2(0.0, 1.0), k), rnd(i + vec2(1.0, 1.0), k), s.x), s.y);
}
vec4 fx(vec2 p) {
  vec4 c = at(u_tex, p);
  vec2 q = p / u_unit, n0 = q / u_scale + vec2(100.0);
  float far = length(q - vec2(u_centerX, u_centerY)) / max(1.0, length(u_res / u_unit) * 0.6);
  float n = (value(n0, u_seed) * 16.0 + value(n0 * 2.03, u_seed + 1.0) * 8.0 + value(n0 * 4.1, u_seed + 2.0) * 4.0 + value(n0 * 8.3, u_seed + 3.0) * 2.0 + value(n0 * 16.7, u_seed + 4.0)) / 31.0;
  // the picture burns where this passes the edge, first near the middle
  float k = u_burn / 100.0 * 1.9 - 0.25 - far * 0.55 - n * 0.7, w = u_edge / 100.0;
  float hole = smoothstep(0.0, 0.012, k), burnt = smoothstep(-w - 0.0001, 0.0, k), warm = smoothstep(-w * 3.0 - 0.0001, -w * 0.6, k);
  vec3 v = c.rgb * mix(vec3(1.0), vec3(0.75, 0.42, 0.15), warm);
  v = v * (1.0 - burnt * 0.95) + vec3(1.0, 0.42, 0.08) * smoothstep(-w * 0.35 - 0.0001, 0.0, k) * u_glow / 100.0 * c.a;
  return vec4(min(v, vec3(c.a)), c.a) * (1.0 - hole);
}`,
  }),

  // ---- Transition ----
  dual({
    type: 'pageTurn', name: 'Page Turn', group: 'Transition',
    params: [pct('completion', 'Completion', 30), ang('angle', 'Turns Towards', -60), num('radius', 'Fold Radius', 120, 4, 1000, 0.5), layer('mapLayer', 'Back of the Page (none: this one)'), col('paper', 'Paper Colour', '#ffffff'), num('paperMix', 'Paper Colour (%)', 60, 0, 100, 0.5), num('shade', 'Shadow (%)', 60, 0, 100, 0.5)],
    code: `vec4 piece(vec2 q, float back) {
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= u_res.x || q.y >= u_res.y) { return vec4(0.0); }
  vec4 c = at(u_tex, q);
  if (back < 0.5) { return c; }
  if (u_mapLayer > 0.5) { c = at(u_map, q); }
  return vec4(mix(c.rgb, u_paper * c.a, u_paperMix / 100.0), c.a);
}
vec4 fx(vec2 p) {
  float a = radians(u_angle - 90.0), r = max(1.0, u_radius * u_unit);
  vec2 d = vec2(cos(a), sin(a));
  // the page rolls up along d. Past the fold it lies flat; before it, it goes up round a roll, and
  // from the top of the roll it lies back over itself, showing its back
  float far = (abs(d.x) * u_res.x + abs(d.y) * u_res.y) * 0.5;
  float x = dot(p - u_res * 0.5, d), fold = mix(-far, far + r * 2.6, u_completion / 100.0), k = (fold - x) / r;
  if (k >= 1.0) { return vec4(0.0); }
  float t = asin(max(0.0, k)), dark = u_shade / 100.0 * smoothstep(0.0, 0.03, u_completion / 100.0);
  float low = pick(k > 0.0, fold - r * t, x), high = pick(k > 0.0, fold - r * (PI - t), 2.0 * fold - r * PI - x);
  vec4 under = piece(p + d * (low - x), 0.0), over = piece(p + d * (high - x), 1.0);
  under = vec4(under.rgb * (1.0 - dark * 0.6 * exp(-max(0.0, x - fold) / (r * 1.5))), under.a);
  float round2 = pick(k > 0.0, 0.25 + 0.65 * k * k, 0.25 * exp(-(x - fold) / r));
  over = vec4(over.rgb * (1.0 - dark * round2), over.a);
  return over + under * (1.0 - over.a);
}`,
  }),
  dual({
    type: 'twister', name: 'Twister', group: 'Transition',
    params: [pct('completion', 'Completion', 50), layer('mapLayer', 'Back Layer'), sel('axis', 'Twists', [[0, 'Top to bottom'], [1, 'Left to right']]), num('waves', 'Lag (%)', 60, 0, 100, 0.5), num('shade', 'Shading (%)', 60, 0, 100, 0.5)],
    code: `vec4 fx(vec2 p) {
  vec2 s = pick(u_axis > 0.5, vec2(u_res.y, u_res.x), u_res), q = pick(u_axis > 0.5, vec2(p.y, p.x), p);
  float lag = u_waves / 100.0, k = sat(u_completion / 100.0 * (1.0 + lag) - q.y / s.y * lag);
  float a = smoothstep(0.0, 1.0, k) * PI, c = cos(a), x = (q.x - s.x * 0.5) / (s.x * 0.5);
  if (abs(c) < 0.004 || abs(x / c) > 1.0) { return vec4(0.0); }
  // (the back is seen from behind: turned round again, so it reads the right way)
  vec2 t = vec2((x / abs(c) * 0.5 + 0.5) * s.x, q.y);
  t = pick(u_axis > 0.5, vec2(t.y, t.x), t);
  vec4 v = pick(c > 0.0, at(u_tex, t), at(u_map, t) * pick(u_mapLayer > 0.5, 1.0, 0.0));
  float l = 1.0 - u_shade / 100.0 * (1.0 - abs(c)) * (0.6 + 0.4 * x * sin(a));
  return vec4(v.rgb * l, v.a);
}`,
  }),
  dual({
    type: 'jaws', name: 'Jaws', group: 'Transition',
    params: [pct('completion', 'Completion', 30), pt('center', 'Centre'), ang('direction', 'Direction', 0), num('height', 'Tooth Height (%)', 20, 0, 100, 0.5), num('width', 'Tooth Width', 120, 4, 2000, 0.5), sel('shape', 'Shape', [[0, 'Spikes'], [1, 'Blocks'], [2, 'Waves'], [3, 'Half round']])],
    code: `${TURN}vec4 fx(vec2 p) {
  vec2 q = turn(p - vec2(u_centerX, u_centerY) * u_unit, -radians(u_direction));
  float w = max(2.0, u_width * u_unit), x = fract(q.x / w), t = abs(x * 2.0 - 1.0);
  if (u_shape > 2.5) { t = 1.0 - sqrt(max(0.0, 1.0 - (x * 2.0 - 1.0) * (x * 2.0 - 1.0))); }
  else if (u_shape > 1.5) { t = 0.5 + 0.5 * cos(x * 2.0 * PI); }
  else if (u_shape > 0.5) { t = step(0.5, x); }
  // how far the frame reaches from the centre, the way the jaws open
  vec2 way = abs(turn(vec2(0.0, 1.0), radians(u_direction))), off = abs(vec2(u_centerX, u_centerY) * u_unit - u_res * 0.5) + u_res * 0.5;
  float far = dot(way, off), tooth = far * u_height / 100.0;
  float open = u_completion / 100.0 * (far + tooth) - tooth * 0.5, edge = (t - 0.5) * tooth;
  // two rows of teeth that fit each other, moving apart
  float gap = sat(open - abs(q.y - edge) + 0.5);
  return at(u_tex, p) * (1.0 - pick(u_completion > 0.0, gap, 0.0));
}`,
  }),

  // ---- Layer styles ----
  dual({
    type: 'satin', name: 'Satin', group: 'Perspective', cat: 'Light', heavy: true,
    params: [col('color', 'Colour', '#000000'), sel('blend', 'Blend', [[0, 'Multiply'], [1, 'Screen'], [2, 'Normal']]), num('opacity', 'Opacity (%)', 50, 0, 100, 0.5), ang('angle', 'Angle', 20), num('distance', 'Distance', 24, 0, 500, 0.25), num('size', 'Size', 28, 0, 300, 0.25), chk('invert', 'Invert', 1)],
    code: `float shape(vec2 p) {
  float s = 0.0, w = 0.0, n = pick(u_lite > 0.5, 12.0, 32.0);
  for (float i = 0.0; i < n; i += 1.0) {
    float d = sqrt((i + 0.5) / n), a = i * 2.39996, k = exp(-2.0 * d * d);
    s += at(u_tex, p + vec2(cos(a), sin(a)) * d * u_size * u_unit).a * k;
    w += k;
  }
  return s / w;
}
vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p));
  float a = radians(u_angle - 90.0);
  vec2 d = vec2(cos(a), sin(a)) * u_distance * u_unit;
  float k = abs(shape(p + d) - shape(p - d));
  if (u_invert > 0.5) { k = 1.0 - k; }
  k = k * u_opacity / 100.0;
  vec3 v = u_color;
  if (u_blend < 0.5) { v = c.rgb * u_color; } else if (u_blend < 1.5) { v = c.rgb + u_color - c.rgb * u_color; }
  return pre(vec4(mix(c.rgb, v, k), c.a));
}`,
  }),
  dual({
    type: 'patternOverlay', name: 'Pattern Overlay', group: 'Generate',
    params: [layer('mapLayer', 'Pattern Layer (none: a drawn one)'), sel('pattern', 'Drawn Pattern', [[0, 'Dots'], [1, 'Stripes'], [2, 'Checks'], [3, 'Cross lines'], [4, 'Zigzag']]), num('scale', 'Scale (%)', 100, 5, 1000, 0.5), ang('angle', 'Angle', 0), num('moveX', 'Move X a Second', 0, -2000, 2000, 1), num('moveY', 'Move Y a Second', 0, -2000, 2000, 1), col('color', 'Pattern Colour', '#ffffff'), sel('blend', 'Blend', [[0, 'Normal'], [1, 'Multiply'], [2, 'Screen'], [3, 'Overlay']]), num('opacity', 'Opacity (%)', 50, 0, 100, 0.5)],
    code: `${TURN}vec4 fx(vec2 p) {
  vec4 c = unp(at(u_tex, p)), t = vec4(u_color, 0.0);
  vec2 q = turn(p / u_unit - vec2(u_moveX, u_moveY) * u_time, -radians(u_angle)) * 100.0 / u_scale;
  if (u_mapLayer > 0.5) { t = unp(at(u_map, vec2(mod1(q.x * u_unit, u_res.x), mod1(q.y * u_unit, u_res.y)))); }
  else {
    vec2 f = fract(q / 40.0) - vec2(0.5);
    float e = 40.0 * u_scale / 100.0 * u_unit, k = (0.28 - length(f)) * e;
    if (u_pattern > 3.5) { k = (0.14 - abs(fract(q.y / 40.0 + abs(f.x)) - 0.5)) * e; }
    else if (u_pattern > 2.5) { k = (0.06 - min(abs(f.x), abs(f.y))) * e; }
    else if (u_pattern > 1.5) { k = f.x * f.y * 4.0 * e; }
    else if (u_pattern > 0.5) { k = (0.25 - abs(f.x)) * e; }
    t = vec4(u_color, sat(k + 0.5));
  }
  vec3 v = t.rgb;
  if (u_blend > 2.5) { v = mix(2.0 * c.rgb * t.rgb, vec3(1.0) - 2.0 * (vec3(1.0) - c.rgb) * (vec3(1.0) - t.rgb), step(vec3(0.5), c.rgb)); }
  else if (u_blend > 1.5) { v = c.rgb + t.rgb - c.rgb * t.rgb; }
  else if (u_blend > 0.5) { v = c.rgb * t.rgb; }
  return pre(vec4(mix(c.rgb, v, t.a * u_opacity / 100.0), c.a));
}`,
  }),

  // ---- Audio (engine/audio.js) ----
  { type: 'distortion', name: 'Distortion', group: 'Audio', audio: true, params: [aval('drive', 'Drive (dB)', 18, 0, 60), sel('kind', 'Kind', [[0, 'Warm (tube)'], [1, 'Hard clip'], [2, 'Fuzz']]), aval('tone', 'Tone (Hz)', 6000, 200, 20000, 10), aval('level', 'Output (dB)', -6, -40, 12), aval('mix', 'Dry Out / Wet Out (%)', 100, 0, 100)] },
  { type: 'flangeChorus', name: 'Flange & Chorus', group: 'Audio', audio: true, params: [aval('voices', 'Voices', 2, 1, 6, 1), aval('delay', 'Separation (ms)', 12, 0.5, 60, 0.1), aval('depth', 'Depth (ms)', 3, 0, 20, 0.05), aval('rate', 'Rate (Hz)', 0.6, 0.01, 10, 0.01), aval('feedback', 'Feedback (%)', 0, 0, 90), aval('mix', 'Dry Out / Wet Out (%)', 50, 0, 100)] },
  { type: 'modulator', name: 'Modulator', group: 'Audio', audio: true, params: [sel('wave', 'Shape', [[0, 'Sine'], [1, 'Triangle']]), aval('rate', 'Rate (Hz)', 5, 0.05, 60, 0.05), aval('pitch', 'Vibrato (ms)', 2, 0, 20, 0.05), aval('level', 'Tremolo (%)', 40, 0, 100)] },
  { type: 'tone', name: 'Tone', group: 'Audio', audio: true, params: [sel('wave', 'Wave', [[0, 'Sine'], [1, 'Square'], [2, 'Triangle'], [3, 'Saw']]), ...[1, 2, 3].map((i) => aval(`f${i}`, `Note ${i} (Hz, 0 = off)`, i === 1 ? 440 : 0, 0, 20000, 1)), aval('level', 'Level (%)', 30, 0, 100), chk('only', 'Tone Only')] },
];

/** Texture reads a pixel, as COST in gfx/effects.js. */
export const REST_COST = {
  mrMercury: 60, ballAction: 26, compoundBlur: 65, bilateralBlur: 122, unsharpMask: 100, channelBlur: 98, vectorBlur: 34, shadowHighlight: 100, colorLink: 65,
  median: 175, dustScratches: 176, matchGrain: 12, radialShadow: 50, brushStrokes: 30, glassSurface: 22, plastic: 38, satin: 66, waveWorld: 40, burnFilm: 20,
};
