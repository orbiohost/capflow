/*
 * The most-wanted After Effects effects (docs/STUDIO-AFTER-EFFECTS-GAP-PLAN.md, phase 3), written
 * like gfx/effectsMore.js: GLSL passes here, their WGSL twins in gpu/effectsProWgsl.js.
 *   mesh        a bent mesh over the frame (Bezier Warp, Mesh Warp, Liquify: gfx/warps.js)
 *   near        needs the layer at other times (Pixel Motion Blur, Remove Grain, Deflicker): the
 *               compositor passes `near(seconds)`, see Compositor.nearPicture
 */
import { ang, aval, chk, col, colorFx, num, pct, pt, sel, shader } from './fxKit';
import { bezierMesh, gridMesh, liquifyMesh } from './warps';
import { drawLightning } from './lightning';
import { drawVegas } from './vegas';
import { deflickerFrame, drawPixelMotionBlur } from './nearFx';

const layer = (key, label) => ({ key, label, type: 'layer', def: null });
// a handle in the viewer: its value is how far it was moved from its own place (u, v of the frame)
const handle = (key, label, u, v) => ({ ...pt(key, label, 0, 0), at: [u, v] });

const CHANNEL = `float channelOf(vec4 c, float k) {
  if (k < 0.5) return luma(c.rgb);
  if (k < 1.5) return c.r;
  if (k < 2.5) return c.g;
  if (k < 3.5) return c.b;
  return c.a;
}`;

// smallest / largest value along one direction; colours are compared without their transparency
const minimaxPass = (dir, second) => ({
  fs: shader(`uniform float u_operation, u_radius, u_channel, u_direction;
uniform vec2 u_dir;
uniform float u_second;
void main() {
  vec4 c = texture(u_tex, v_uv);
  // the first step does Minimum or Maximum; "then" kinds do the other one in the second step
  bool two = u_operation > 1.5;
  bool off = u_radius < 0.05 || (u_second > 0.5 && !two) || (u_direction > 1.5 && u_dir.x > 0.5) || (u_direction > 0.5 && u_direction < 1.5 && u_dir.y > 0.5);
  if (off) { o = c; return; }
  float kind = mod(u_operation, 2.0);
  bool low = (u_second > 0.5 ? 1.0 - kind : kind) < 0.5;
  float r = u_radius * u_unit;
  int n = int(clamp(ceil(r), 1.0, u_lite > 0.5 ? 12.0 : 40.0));
  vec4 me = unp(c);
  vec4 best = me.a > 0.0 ? me : vec4(low ? 1e4 : 0.0);
  float a = me.a;
  for (int i = -n; i <= n; i++) {
    vec4 s = unp(texture(u_tex, v_uv + u_dir * (float(i) * r / float(n)) / u_res));
    a = low ? min(a, s.a) : max(a, s.a);
    if (s.a > 0.0) best = low ? min(best, s) : max(best, s);
  }
  if (best.r > 9e3) best = me;
  vec4 v = me;
  if (u_channel < 0.5) v = vec4(best.rgb, me.a);
  else if (u_channel < 1.5) v = vec4(best.rgb, a);
  else if (u_channel < 2.5) v.r = best.r;
  else if (u_channel < 3.5) v.g = best.g;
  else if (u_channel < 4.5) v.b = best.b;
  else v.a = a;
  o = pre(v);
}`),
  uniforms: () => ({ u_dir: dir, u_second: second }),
});

export const PRO_GFX = [
  // ---- Distort ----
  {
    // the Transform properties as an effect: before other effects, and for adjustment layers
    type: 'transform', name: 'Transform', group: 'Distort', cat: 'Motion',
    params: [pt('anchor', 'Anchor Point'), pt('position', 'Position'), num('scale', 'Scale (%)', 100, -10000, 10000, 0.1), num('stretch', 'Scale Width (%)', 100, -10000, 10000, 0.1), num('skew', 'Skew', 0, -85, 85, 0.1), ang('skewAxis', 'Skew Axis', 0), ang('rotation', 'Rotation', 0), pct('opacity', 'Opacity', 100)],
    passes: [{ fs: shader(`uniform float u_anchorX, u_anchorY, u_positionX, u_positionY, u_scale, u_stretch, u_skew, u_skewAxis, u_rotation, u_opacity;
vec2 turn(vec2 v, float a) { return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
void main() {
  vec2 d = turn(pxOf() - vec2(u_positionX, u_positionY) * u_unit, -radians(u_rotation));
  float ax = radians(u_skewAxis);
  d = turn(d, -ax);
  d.x += d.y * tan(radians(u_skew));
  d = turn(d, ax);
  vec2 s = vec2(u_scale * u_stretch / 100.0, u_scale) / 100.0;
  if (abs(s.x) < 1e-5 || abs(s.y) < 1e-5) { o = vec4(0.0); return; }
  vec2 q = d / s + vec2(u_anchorX, u_anchorY) * u_unit;
  // the frame's edge, softened by a pixel
  vec2 e = min(q, u_res - q) * abs(s) + 0.5;
  o = at(u_tex, q) * clamp(e.x, 0.0, 1.0) * clamp(e.y, 0.0, 1.0) * u_opacity / 100.0;
}`) }],
  },
  {
    // the frame's outline as four curves: 4 corners and 8 handles
    type: 'bezierWarp', name: 'Bezier Warp', group: 'Distort', handles: 'bezier',
    params: [
      handle('tl', 'Top Left Corner', 0, 0), handle('t1', 'Top Left Handle', 1 / 3, 0), handle('t2', 'Top Right Handle', 2 / 3, 0), handle('tr', 'Right Top Corner', 1, 0),
      handle('r1', 'Right Top Handle', 1, 1 / 3), handle('r2', 'Right Bottom Handle', 1, 2 / 3), handle('br', 'Bottom Right Corner', 1, 1),
      handle('b1', 'Bottom Right Handle', 2 / 3, 1), handle('b2', 'Bottom Left Handle', 1 / 3, 1), handle('bl', 'Left Bottom Corner', 0, 1),
      handle('l1', 'Left Bottom Handle', 0, 2 / 3), handle('l2', 'Left Top Handle', 0, 1 / 3),
    ],
    mesh: bezierMesh,
  },
  {
    // a grid of points over the frame (g<row>_<column>X / Y: how far each was moved, project px)
    type: 'meshWarp', name: 'Mesh Warp', group: 'Distort', handles: 'grid',
    params: [aval('rows', 'Rows', 3, 1, 8, 1), aval('columns', 'Columns', 4, 1, 8, 1), pct('amount', 'Amount', 100)],
    mesh: gridMesh,
  },
  {
    // pushed about with a brush in the viewer; the strokes are kept, so it can be faded in or edited
    type: 'liquify', name: 'Liquify', group: 'Distort', brush: true,
    params: [{ key: 'strokes', label: 'Brush strokes', type: 'strokes', def: [] }, num('amount', 'Distortion (%)', 100, -200, 200, 0.5)],
    mesh: liquifyMesh,
  },

  // ---- Channel / Matte ----
  {
    type: 'setMatte', name: 'Set Matte', group: 'Matte',
    params: [layer('mapLayer', 'Take Matte From Layer'), sel('channel', 'Use For Matte', [[4, 'Alpha Channel'], [0, 'Luminance'], [1, 'Red Channel'], [2, 'Green Channel'], [3, 'Blue Channel']], 4), chk('invert', 'Invert Matte'), chk('combine', 'Keep the Layer’s Own Transparency', 1)],
    passes: [{ fs: shader(`uniform float u_mapLayer, u_channel, u_invert, u_combine;
${CHANNEL}
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  vec4 raw = u_mapLayer > 0.5 ? texture(u_map, v_uv) : texture(u_tex, v_uv);
  // (colours of the matte layer count for as much as it covers)
  float k = clamp(channelOf(raw, u_channel), 0.0, 1.0);
  if (u_invert > 0.5) k = 1.0 - k;
  o = pre(vec4(c.rgb, u_combine > 0.5 ? c.a * k : (c.a > 0.0 ? k : 0.0)));
}`) }],
  },
  {
    // black turns see-through, light stays: fire, smoke and flares filmed on black
    type: 'unmult', name: 'Unmult (Remove Black)', group: 'Keying', cat: 'Matte',
    params: [pct('black', 'Black Level', 0), num('gain', 'Strength', 1, 0, 8, 0.01)],
    passes: [{ fs: shader(`uniform float u_black, u_gain;
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  float b = u_black / 100.0;
  vec3 v = max(c.rgb - b, vec3(0.0)) / max(1e-3, 1.0 - b);
  float m = max(v.r, max(v.g, v.b));
  float k = clamp(m * u_gain, 0.0, 1.0);
  o = m > 0.0 ? pre(vec4(min(v / m, vec3(1.0)), c.a * k)) : vec4(0.0);
}`) }],
  },
  {
    type: 'minimax', name: 'Minimax', group: 'Channel', heavy: true,
    params: [sel('operation', 'Operation', [[0, 'Minimum'], [1, 'Maximum'], [2, 'Minimum Then Maximum'], [3, 'Maximum Then Minimum']]), num('radius', 'Radius', 6, 0, 200, 0.5), sel('channel', 'Channel', [[0, 'Color'], [1, 'Alpha and Color'], [2, 'Red'], [3, 'Green'], [4, 'Blue'], [5, 'Alpha']]), sel('direction', 'Direction', [[0, 'Horizontal & Vertical'], [1, 'Just Horizontal'], [2, 'Just Vertical']])],
    passes: [minimaxPass([1, 0], 0), minimaxPass([0, 1], 0), minimaxPass([1, 0], 1), minimaxPass([0, 1], 1)],
  },

  // ---- Keying ----
  {
    type: 'lumaKey', name: 'Luma Key', group: 'Keying', cat: 'Matte',
    params: [sel('kind', 'Key Type', [[0, 'Key Out Darker'], [1, 'Key Out Brighter'], [2, 'Key Out Similar'], [3, 'Key Out Dissimilar']]), num('threshold', 'Threshold', 40, 0, 255, 0.5), num('tolerance', 'Tolerance', 20, 0, 255, 0.5), num('softness', 'Edge Softness', 20, 0, 255, 0.5)],
    ...colorFx('uniform float u_kind, u_threshold, u_tolerance, u_softness;', `float l = luma(c.rgb) * 255.0;
  float s = max(0.5, u_softness);
  float d = abs(l - u_threshold) - u_tolerance;
  float k;
  if (u_kind < 0.5) k = smoothstep(u_threshold - s * 0.5, u_threshold + s * 0.5, l);
  else if (u_kind < 1.5) k = 1.0 - smoothstep(u_threshold - s * 0.5, u_threshold + s * 0.5, l);
  else { k = smoothstep(0.0, s, d); if (u_kind > 2.5) k = 1.0 - k; }
  c.a *= k;`),
  },
  {
    type: 'extract', name: 'Extract', group: 'Keying', cat: 'Matte',
    params: [sel('channel', 'Channel', [[0, 'Luminance'], [1, 'Red'], [2, 'Green'], [3, 'Blue'], [4, 'Alpha']]), num('black', 'Black Point', 0, 0, 255, 0.5), num('white', 'White Point', 255, 0, 255, 0.5), num('blackSoft', 'Black Softness', 0, 0, 255, 0.5), num('whiteSoft', 'White Softness', 0, 0, 255, 0.5), chk('invert', 'Invert')],
    ...colorFx(`uniform float u_channel, u_black, u_white, u_blackSoft, u_whiteSoft, u_invert;
${CHANNEL}`, `float v = channelOf(c, u_channel) * 255.0;
  float lo = clamp((v - u_black + u_blackSoft + 0.5) / max(0.5, u_blackSoft), 0.0, 1.0);
  float hi = clamp((u_white + u_whiteSoft + 0.5 - v) / max(0.5, u_whiteSoft), 0.0, 1.0);
  float k = lo * hi;
  c.a *= u_invert > 0.5 ? 1.0 - k : k;`),
  },

  // ---- Generate (2D canvas) ----
  {
    type: 'advancedLightning', name: 'Advanced Lightning', group: 'Generate', cat: 'Light', canvas2d: true,
    params: [
      sel('kind', 'Lightning Type', [[0, 'Direction (stops on the way)'], [1, 'Strike (reaches the end)'], [2, 'Two-Way Strike'], [3, 'Breaking (branches a lot)'], [4, 'All Around'], [5, 'Vertical']], 1),
      pt('origin', 'Origin', 480, 200), pt('target', 'Direction / End', 1440, 880),
      num('evolution', 'Conductivity State', 0, -1e5, 1e5, 0.1), num('speed', 'Flicker (changes a second)', 0, 0, 60, 0.1),
      num('coreWidth', 'Core Radius', 3, 0, 100, 0.1), pct('coreOpacity', 'Core Opacity', 90), col('coreColor', 'Core Color', '#ffffff'),
      num('glowRadius', 'Glow Radius', 40, 0, 500, 0.5), pct('glowOpacity', 'Glow Opacity', 60), col('glowColor', 'Glow Color', '#5b7cff'),
      num('turbulence', 'Turbulence', 1, 0, 5, 0.01), pct('forking', 'Forking', 30), num('decay', 'Decay', 0.3, 0, 2, 0.01), num('detail', 'Complexity', 7, 2, 10, 1),
      chk('over', 'Composite on Original', 1), num('seed', 'Random Seed', 1, 0, 9999, 1),
    ],
    draw: drawLightning,
  },
  {
    // lights running along the layer's outline, or along one of its masks
    type: 'vegas', name: 'Vegas', group: 'Generate', cat: 'Light', canvas2d: true, masks: true,
    params: [
      sel('source', 'Stroke', [[0, 'The layer’s outline'], [1, 'Mask / Path']]), aval('mask', 'Mask (1 = the first, 0 = all)', 0, 0, 20, 1),
      num('segments', 'Segments', 8, 1, 100, 1), pct('length', 'Length', 50), ang('rotation', 'Rotation', 0), num('speed', 'Turns a Second', 0, -10, 10, 0.01), chk('random', 'Random Phase'),
      num('width', 'Width', 6, 0.1, 200, 0.1), pct('hardness', 'Hardness', 50), col('color', 'Color', '#ffef7a'),
      num('startOpacity', 'Start Opacity', 0, 0, 1, 0.01), num('midOpacity', 'Mid-point Opacity', 0.7, 0, 1, 0.01), num('endOpacity', 'End Opacity', 1, 0, 1, 0.01),
      sel('blend', 'Blend Mode', [[0, 'Over'], [1, 'On transparent'], [2, 'Under'], [3, 'Reveal the layer']]),
    ],
    draw: drawVegas,
  },

  // ---- several frames at once ----
  {
    // the shutter blur the camera didn't have: made from the movement between this frame and the ones around it
    type: 'pixelMotionBlur', name: 'Pixel Motion Blur', group: 'Time', cat: 'Blur', canvas2d: true, near: true, heavy: true,
    params: [num('shutter', 'Shutter Angle', 180, 0, 720, 1), aval('samples', 'Shutter Samples', 8, 2, 32, 1)],
    draw: drawPixelMotionBlur,
  },
  {
    // grain is different in every frame, the picture isn't: averages what stays, smooths what is left
    type: 'removeGrain', name: 'Remove Grain', group: 'Noise & Grain', cat: 'Retro', near: true, nearPair: true, heavy: true,
    params: [pct('amount', 'Noise Reduction', 50), num('size', 'Grain Size', 2, 0.5, 10, 0.1), pct('temporal', 'Use Neighbouring Frames', 70), pct('sharpen', 'Sharpen After', 0)],
    passes: [
      // where the frames before and after (left / right half of u_map) agree with this one, average them
      { fs: shader(`uniform float u_amount, u_temporal, u_pair;
void main() {
  vec4 c = texture(u_tex, v_uv);
  if (u_pair < 0.5 || u_temporal <= 0.0) { o = c; return; }
  vec4 sum = c; float w = 1.0;
  float s = 0.03 + 0.3 * u_amount / 100.0;
  vec2 px = 1.0 / u_res;
  for (int k = 0; k < 2; k++) {
    float side = 0.5 * float(k);
    vec4 f = texture(u_map, vec2(v_uv.x * 0.5 + side, v_uv.y));
    // compared over a small area, so the grain itself doesn't count as movement
    vec3 d = vec3(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 q = clamp(v_uv + vec2(float(i), float(j)) * px * 1.5, px, 1.0 - px);
      d += texture(u_tex, q).rgb - texture(u_map, vec2(q.x * 0.5 + side, q.y)).rgb;
    }
    float e = length(d / 9.0) / s;
    float g = exp(-e * e * 4.0) * u_temporal / 100.0;
    sum += f * g; w += g;
  }
  o = sum / w;
}`), uniforms: (v, { frame }) => ({ u_pair: frame?.pair ? 1 : 0 }) },
      { fs: shader(`uniform float u_amount, u_size, u_sharpen;
void main() {
  vec4 c = texture(u_tex, v_uv);
  if (u_amount <= 0.0) { o = c; return; }
  float r = max(0.5, u_size * u_unit);
  float s = 0.015 + 0.42 * u_amount * u_amount / 10000.0;
  vec4 sum = vec4(0.0), wide = vec4(0.0); float w = 0.0;
  int n = u_lite > 0.5 ? 2 : 4;
  for (int j = -n; j <= n; j++) for (int i = -n; i <= n; i++) {
    vec2 d = vec2(float(i), float(j)) * (r * 2.0 / float(n));
    vec4 t = at(u_tex, pxOf() + d);
    vec4 e = (t - c) / s;
    float k = exp(-dot(d, d) / (2.0 * r * r) - dot(e, e) * 0.5);
    sum += t * k; wide += t; w += k;
  }
  sum /= w;
  wide /= float((2 * n + 1) * (2 * n + 1));
  vec4 v = clamp(sum + (sum - wide) * u_sharpen / 50.0, 0.0, 1e4);
  o = vec4(min(v.rgb, vec3(max(sum.a, 0.0))), sum.a);
}`) },
    ],
  },
  {
    // brightness that jumps from frame to frame (old film, time-lapse, lamps) brought to the average around it
    type: 'deflicker', name: 'Deflicker', group: 'Time', cat: 'Color', near: true,
    params: [pct('amount', 'Amount', 100), aval('window', 'Frames Looked At (each side)', 4, 1, 12, 1), chk('color', 'Also Colour Flicker', 1)],
    frame: deflickerFrame,
    passes: [{ fs: shader(`uniform vec3 u_gain;
void main() {
  vec4 c = texture(u_tex, v_uv);
  o = vec4(min(c.rgb * u_gain, vec3(c.a)), c.a);
}`), uniforms: (v, { frame }) => ({ u_gain: frame?.gain || [1, 1, 1] }) }],
  },

  // ---- Depth (a map layer: white is near, black is far; advanced/aiVideo.js makes one of a video) ----
  {
    type: 'depthBlur', name: 'Depth Blur', group: 'Depth', heavy: true,
    params: [layer('mapLayer', 'Depth Layer'), pct('focus', 'Focus (0 far, 100 near)', 80), pct('range', 'In Focus Range', 15), num('radius', 'Blur Radius', 18, 0, 120, 0.25), num('gain', 'Highlights', 1, 0, 10, 0.05), chk('invert', 'White Is Far')],
    passes: [{ fs: shader(`uniform float u_mapLayer, u_focus, u_range, u_radius, u_gain, u_invert;
float near(vec2 uv) {
  float z = luma(texture(u_map, uv).rgb);
  return u_invert > 0.5 ? 1.0 - z : z;
}
float coc(float z) {
  float d = abs(z - u_focus / 100.0) - u_range / 200.0;
  return clamp(d / max(0.05, 1.0 - u_range / 100.0) * 1.6, 0.0, 1.0) * u_radius * u_unit;
}
void main() {
  vec4 c0 = texture(u_tex, v_uv);
  float R = u_radius * u_unit;
  if (u_mapLayer < 0.5 || R < 0.5) { o = c0; return; }
  vec2 p = pxOf();
  float z0 = near(v_uv), r0 = coc(z0);
  vec4 sum = c0; float wsum = 1.0;
  int n = u_lite > 0.5 ? 40 : 96;
  for (int i = 0; i < n; i++) {
    float k = sqrt((float(i) + 0.5) / float(n)) * R;
    float a = float(i) * 2.39996;
    vec2 q = p + vec2(cos(a), sin(a)) * k;
    vec2 uv = vec2(q.x / u_res.x, 1.0 - q.y / u_res.y);
    float z = near(uv), r = coc(z);
    // what is behind doesn't spread over what is in front of it
    if (z < z0 - 0.02) r = min(r, r0);
    float w = smoothstep(k - 1.0, k + 1.0, r);
    vec4 c = at(u_tex, q);
    w *= 1.0 + u_gain * smoothstep(0.75, 1.0, luma(unp(c).rgb)) * 3.0;
    sum += c * w;
    wsum += w;
  }
  o = sum / wsum;
}`) }],
  },
  {
    type: 'depthFog', name: 'Depth Fog', group: 'Depth',
    params: [layer('mapLayer', 'Depth Layer'), col('color', 'Fog Colour', '#c8d4e0'), pct('start', 'Starts At (0 near, 100 far)', 30), pct('end', 'Full At', 100), pct('density', 'Density', 85), chk('invert', 'White Is Far')],
    passes: [{ fs: shader(`uniform float u_mapLayer, u_start, u_end, u_density, u_invert; uniform vec3 u_color;
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  float z = luma(texture(u_map, v_uv).rgb);
  float far = u_invert > 0.5 ? z : 1.0 - z;
  float a = min(u_start, u_end) / 100.0, b = max(u_start, u_end) / 100.0;
  float k = u_mapLayer > 0.5 ? smoothstep(a, max(a + 0.001, b), far) * u_density / 100.0 : 0.0;
  o = pre(vec4(mix(c.rgb, u_color, k), c.a));
}`) }],
  },
  {
    type: 'depthLight', name: 'Depth Light', group: 'Depth',
    params: [layer('mapLayer', 'Depth Layer'), pt('light', 'Lamp'), num('height', 'Lamp Distance In Front', 40, -100, 200, 0.5), num('intensity', 'Brightness', 1.2, 0, 5, 0.01), num('reach', 'Reach', 700, 10, 4000, 1), col('color', 'Lamp Colour', '#ffd9a0'), pct('ambient', 'Light That Was There', 55), num('relief', 'Relief', 1, 0, 5, 0.01), num('soften', 'Smooth Surface', 28, 2, 120, 0.5), chk('invert', 'White Is Far')],
    passes: [{ fs: shader(`uniform float u_mapLayer, u_lightX, u_lightY, u_height, u_intensity, u_reach, u_ambient, u_relief, u_soften, u_invert; uniform vec3 u_color;
float near(vec2 q) {
  float z = luma(texture(u_map, vec2(q.x / u_res.x, 1.0 - q.y / u_res.y)).rgb);
  return u_invert > 0.5 ? 1.0 - z : z;
}
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  if (u_mapLayer < 0.5) { o = pre(c); return; }
  vec2 p = pxOf();
  float deep = 500.0 * u_unit, s = max(1.5, u_soften * u_unit);
  float z0 = near(p), z = z0 * deep;
  // the slope of the surface round this point: a plane through many samples, not past an edge (a map has only 256 steps)
  float sx = 0.0, sy = 0.0, sw = 1e-4;
  int n0 = u_lite > 0.5 ? 24 : 64;
  for (int i = 0; i < n0; i++) {
    float r = sqrt((float(i) + 0.5) / float(n0)) * s, a = float(i) * 2.39996;
    vec2 d = vec2(cos(a), sin(a)) * r;
    float dz = near(p + d) - z0, w = 1.0 - smoothstep(0.03, 0.1, abs(dz));
    sx += w * dz * d.x; sy += w * dz * d.y; sw += w * r * r * 0.5;
  }
  float dx = sx * deep / sw, dy = sy * deep / sw;
  vec3 n = normalize(vec3(-dx * u_relief, -dy * u_relief, 1.0));
  vec3 l = vec3(vec2(u_lightX, u_lightY) * u_unit - p, near(vec2(u_lightX, u_lightY) * u_unit) * deep + u_height * u_unit * 5.0 - z);
  float d = length(l);
  float k = max(0.0, dot(n, l / max(d, 1e-3))) / (1.0 + pow(d / (u_reach * u_unit), 2.0) * 3.0);
  o = pre(vec4(c.rgb * (u_ambient / 100.0 + u_color * k * u_intensity * 1.5), c.a));
}`) }],
  },

  // ---- Audio (engine/dynamics.js: an AudioWorklet, the same live and in the export) ----
  { type: 'compressor', name: 'Compressor', group: 'Audio', audio: true, params: [aval('threshold', 'Threshold (dB)', -24, -60, 0), aval('ratio', 'Ratio', 4, 1, 20, 0.1), aval('attack', 'Attack (ms)', 5, 0.1, 200, 0.1), aval('release', 'Release (ms)', 120, 5, 2000, 1), aval('knee', 'Knee (dB)', 6, 0, 24), aval('makeup', 'Make-up Gain (dB)', 0, -12, 24)] },
  { type: 'gate', name: 'Gate', group: 'Audio', audio: true, params: [aval('threshold', 'Threshold (dB)', -45, -80, 0), aval('reduction', 'Reduction (dB)', -40, -80, 0), aval('attack', 'Attack (ms)', 2, 0.1, 100, 0.1), aval('hold', 'Hold (ms)', 80, 0, 2000, 1), aval('release', 'Release (ms)', 150, 5, 2000, 1)] },
  { type: 'deesser', name: 'De-esser', group: 'Audio', audio: true, params: [aval('frequency', 'Above (Hz)', 5500, 2000, 12000, 10), aval('threshold', 'Threshold (dB)', -32, -60, 0), aval('reduction', 'Most Reduction (dB)', -10, -30, 0), aval('listen', 'Hear Only What Is Removed (0 / 1)', 0, 0, 1, 1)] },
];

/** Texture reads a pixel, as COST in gfx/effects.js. */
export const PRO_COST = { depthBlur: 195, depthLight: 66, minimax: 324, removeGrain: 104, pixelMotionBlur: 60, transform: 2 };
