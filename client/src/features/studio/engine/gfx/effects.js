/*
 * Advanced mode effects, After Effects style. Each effect is a plugin:
 *   { type, name, group, params: [{ key, label, type, def, min, max, step, options }], passes | draw }
 * Parameter types: number (keyframeable), angle (degrees, keyframeable), percent (0..100,
 * keyframeable), point (two keyframeable numbers keyX / keyY in project pixels), color, checkbox,
 * select (options: [[value, label]] with numeric values), layer (another layer of the comp),
 * gradient (a paint from engine/paint.js, handed to the shader as the u_lut ramp texture).
 * GPU effects have `passes` (fragment shaders, see engine.js); a few draw with the 2D canvas
 * instead (`draw(ctx, values, info)`), for things shaders do badly (particles).
 */
import { COMMON } from './engine';
import { fitHomography } from '../track/klt';
import { pinIndexes, puppetMesh } from './puppet';
import { isGradient, renderStops, rgba, sampleRamp } from '../paint';
import { attachWgsl } from '../gpu/effectsWgsl';
import { liveParticles } from '../gpu/particles';
import { DEFAULT_SHADER, customPasses } from '../gpu/customShader';
import { SHADER_SLOTS, applyShaderSource, parseShaderParams } from '@framity/shared/studio/customShader';

const shader = (body) => `${COMMON}\n${body}`;

// one direction of a separable gaussian blur, radius from `radiusExpr` (in canvas pixels)
const blurPass = (radiusExpr, dir) => ({
  fs: shader(`uniform vec2 u_dir;
${radiusExpr.decl || ''}
void main() {
  float r = max(0.0, ${radiusExpr.expr});
  if (r < 0.5) { o = texture(u_tex, v_uv); return; }
  float sigma = r / 2.0;
  int n = u_lite > 0.5 ? 12 : 24;
  float stepPx = max(1.0, r / float(n));
  vec4 sum = vec4(0.0); float wsum = 0.0;
  for (int i = -n; i <= n; i++) {
    float x = float(i) * stepPx;
    if (abs(x) > r * 1.5) continue;
    float w = exp(-0.5 * x * x / (sigma * sigma));
    sum += texture(u_tex, v_uv + u_dir * x / u_res) * w;
    wsum += w;
  }
  o = sum / wsum;
}`),
  uniforms: () => ({ u_dir: dir }),
});

const H = [1, 0], V = [0, 1];
// a box mean of radius u_radius (canvas px) along H or V, for the guided filter
const boxPass = (dir) => ({
  fs: shader(`uniform float u_radius;
uniform vec2 u_dir;
void main() {
  float r = max(1.0, u_radius * u_unit);
  int taps = u_lite > 0.5 ? 8 : 16;
  float stepPx = max(1.0, r / float(taps));
  vec4 sum = vec4(0.0); float n = 0.0;
  for (int i = -taps; i <= taps; i++) {
    float x = float(i) * stepPx;
    if (abs(x) > r) continue;
    sum += texture(u_tex, v_uv + u_dir * x / u_res);
    n += 1.0;
  }
  o = sum / n;
}`),
  uniforms: () => ({ u_dir: dir === 'H' ? [1, 0] : [0, 1] }),
});
const num = (key, label, def, min, max, step = 0.1, extra = {}) => ({ key, label, type: 'number', def, min, max, step, ...extra });
const pct = (key, label, def) => ({ key, label, type: 'percent', def, min: 0, max: 100, step: 0.5 });
const ang = (key, label, def = 0) => ({ key, label, type: 'angle', def, step: 0.5 });
const col = (key, label, def) => ({ key, label, type: 'color', def });
const chk = (key, label, def = 0) => ({ key, label, type: 'checkbox', def });
const sel = (key, label, options, def = 0) => ({ key, label, type: 'select', options, def });
const grad = (key, label, colors = ['#000000', '#ffffff']) => ({ key, label, type: 'gradient', def: { type: 'linear', angle: 90, center: [0.5, 0.5], stops: colors.map((color, i) => ({ pos: i / (colors.length - 1), color })) } });
const pt = (key, label, x = 960, y = 540) => ({ key, label, type: 'point', def: [x, y] });
// a plain value that isn't keyframed (audio settings)
const aval = (key, label, def, min, max, step = 0.5) => ({ key, label, type: 'value', def, min, max, step });

/** A colour effect: `body` maps an unpremultiplied colour `c` (vec4) to the new colour. */
const colorFx = (decl, body) => ({
  passes: [{ fs: shader(`${decl}
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  if (c.a <= 0.0) { o = vec4(0.0); return; }
  ${body}
  o = pre(clamp(c, 0.0, 1e4));
}`) }],
});

/** A distortion: `body` sets `vec2 q` (where to sample, in pixels) from `vec2 p`. */
const warpFx = (decl, body) => ({
  passes: [{ fs: shader(`${decl}
void main() {
  vec2 p = pxOf();
  vec2 q = p;
  ${body}
  o = at(u_tex, q);
}`) }],
});

export const GFX = [
  // ---- Blur & Sharpen ----
  {
    type: 'gaussianBlur', heavy: true, name: 'Gaussian Blur', group: 'Blur & Sharpen',
    params: [num('blurriness', 'Blurriness', 10, 0, 500, 0.5), sel('dims', 'Blur Dimensions', [[0, 'Horizontal and Vertical'], [1, 'Horizontal'], [2, 'Vertical']])],
    passes: [
      blurPass({ decl: 'uniform float u_blurriness, u_dims;', expr: 'u_dims == 2.0 ? 0.0 : u_blurriness * u_unit' }, H),
      blurPass({ decl: 'uniform float u_blurriness, u_dims;', expr: 'u_dims == 1.0 ? 0.0 : u_blurriness * u_unit' }, V),
    ],
  },
  {
    type: 'directionalBlur', heavy: true, name: 'Directional Blur', group: 'Blur & Sharpen',
    params: [ang('direction', 'Direction', 0), num('length', 'Blur Length', 20, 0, 1000, 0.5)],
    passes: [{ fs: shader(`uniform float u_direction, u_length;
void main() {
  float a = radians(u_direction);
  vec2 d = vec2(sin(a), -cos(a)) * u_length * u_unit;
  vec4 sum = vec4(0.0);
  int n = u_lite > 0.5 ? 20 : 48;
  for (int i = 0; i < n; i++) sum += at(u_tex, pxOf() + d * (float(i) / float(n - 1) - 0.5));
  o = sum / float(n);
}`) }],
  },
  {
    type: 'radialBlur', heavy: true, name: 'Radial Blur', group: 'Blur & Sharpen',
    params: [num('amount', 'Amount', 10, 0, 100, 0.1), pt('center', 'Center'), sel('kind', 'Type', [[0, 'Spin'], [1, 'Zoom']])],
    passes: [{ fs: shader(`uniform float u_amount, u_kind, u_centerX, u_centerY;
void main() {
  vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  vec2 p = pxOf() - c;
  vec4 sum = vec4(0.0);
  int n = u_lite > 0.5 ? 20 : 48;
  for (int i = 0; i < n; i++) {
    float k = float(i) / float(n - 1) - 0.5;
    vec2 q;
    if (u_kind < 0.5) { float a = k * radians(u_amount); q = vec2(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }
    else q = p * (1.0 + k * u_amount / 100.0);
    sum += at(u_tex, c + q);
  }
  o = sum / float(n);
}`) }],
  },
  {
    type: 'sharpen', name: 'Sharpen', group: 'Blur & Sharpen',
    params: [num('amount', 'Sharpen Amount', 20, 0, 500, 0.5)],
    passes: [{ fs: shader(`uniform float u_amount;
void main() {
  vec2 p = pxOf();
  vec4 c = at(u_tex, p);
  vec4 b = (at(u_tex, p + vec2(1, 0)) + at(u_tex, p - vec2(1, 0)) + at(u_tex, p + vec2(0, 1)) + at(u_tex, p - vec2(0, 1))) * 0.25;
  o = clamp(c + (c - b) * u_amount / 25.0, 0.0, 1e4);
  o.rgb = min(o.rgb, vec3(o.a));
}`) }],
  },

  // ---- Color Correction ----
  {
    type: 'brightnessContrast', name: 'Brightness & Contrast', group: 'Color Correction',
    params: [num('brightness', 'Brightness', 0, -150, 150, 0.5), num('contrast', 'Contrast', 0, -100, 100, 0.5)],
    ...colorFx('uniform float u_brightness, u_contrast;', 'c.rgb = (c.rgb - 0.5) * (1.0 + u_contrast / 100.0) + 0.5 + u_brightness / 255.0;'),
  },
  {
    type: 'hueSaturation', name: 'Hue/Saturation', group: 'Color Correction',
    params: [ang('hue', 'Master Hue', 0), num('saturation', 'Master Saturation', 0, -100, 100, 0.5), num('lightness', 'Master Lightness', 0, -100, 100, 0.5), chk('colorize', 'Colorize')],
    ...colorFx('uniform float u_hue, u_saturation, u_lightness, u_colorize;', `vec3 h = rgb2hsv(c.rgb);
  if (u_colorize > 0.5) { h.x = fract(u_hue / 360.0); h.y = clamp(0.25 + u_saturation / 200.0, 0.0, 1.0); }
  else { h.x = fract(h.x + u_hue / 360.0); h.y = clamp(h.y * (1.0 + u_saturation / 100.0), 0.0, 1.0); }
  c.rgb = hsv2rgb(h);
  c.rgb = u_lightness > 0.0 ? mix(c.rgb, vec3(1.0), u_lightness / 100.0) : c.rgb * (1.0 + u_lightness / 100.0);`),
  },
  {
    type: 'levels', name: 'Levels', group: 'Color Correction',
    params: [num('inBlack', 'Input Black', 0, 0, 255, 1), num('inWhite', 'Input White', 255, 0, 255, 1), num('gamma', 'Gamma', 1, 0.1, 10, 0.01), num('outBlack', 'Output Black', 0, 0, 255, 1), num('outWhite', 'Output White', 255, 0, 255, 1)],
    ...colorFx('uniform float u_inBlack, u_inWhite, u_gamma, u_outBlack, u_outWhite;', `vec3 v = clamp((c.rgb - u_inBlack / 255.0) / max(1e-3, (u_inWhite - u_inBlack) / 255.0), 0.0, 1.0);
  v = pow(v, vec3(1.0 / max(0.01, u_gamma)));
  c.rgb = mix(vec3(u_outBlack / 255.0), vec3(u_outWhite / 255.0), v);`),
  },
  {
    type: 'exposure', name: 'Exposure', group: 'Color Correction',
    params: [num('exposure', 'Exposure', 0, -20, 20, 0.01), num('offset', 'Offset', 0, -2, 2, 0.001), num('gamma', 'Gamma Correction', 1, 0.1, 10, 0.01)],
    ...colorFx('uniform float u_exposure, u_offset, u_gamma;', 'c.rgb = pow(max(vec3(0.0), c.rgb * exp2(u_exposure) + u_offset), vec3(1.0 / max(0.01, u_gamma)));'),
  },
  {
    type: 'tint', name: 'Tint', group: 'Color Correction',
    params: [col('black', 'Map Black To', '#000000'), col('white', 'Map White To', '#ffffff'), pct('amount', 'Amount to Tint', 100)],
    ...colorFx('uniform vec3 u_black, u_white; uniform float u_amount;', 'c.rgb = mix(c.rgb, mix(u_black, u_white, luma(c.rgb)), u_amount / 100.0);'),
  },
  {
    type: 'tritone', name: 'Tritone', group: 'Color Correction',
    params: [col('highlights', 'Highlights', '#ffffff'), col('midtones', 'Midtones', '#b28a5c'), col('shadows', 'Shadows', '#000000'), pct('blend', 'Blend With Original', 0)],
    ...colorFx('uniform vec3 u_highlights, u_midtones, u_shadows; uniform float u_blend;', `float l = luma(c.rgb);
  vec3 t = l < 0.5 ? mix(u_shadows, u_midtones, l * 2.0) : mix(u_midtones, u_highlights, l * 2.0 - 1.0);
  c.rgb = mix(t, c.rgb, u_blend / 100.0);`),
  },
  {
    type: 'gradientMap', name: 'Gradient Map', group: 'Color Correction',
    params: [grad('ramp', 'Gradient', ['#1e1b4b', '#ff3b8b', '#ffd60a']), chk('reverse', 'Reverse'), pct('blend', 'Blend With Original', 0)],
    // each pixel's brightness picks a colour along the gradient
    textures: (v) => ({ u_lut: rampLut(v.ramp) }),
    ...colorFx('uniform float u_reverse, u_blend;', `float l = clamp(luma(c.rgb), 0.0, 1.0);
  if (u_reverse > 0.5) l = 1.0 - l;
  vec4 g = texture(u_lut, vec2(l * 0.99609 + 0.00195, 0.5));
  c.rgb = mix(mix(c.rgb, g.rgb, g.a), c.rgb, u_blend / 100.0);`),
  },
  {
    type: 'blackWhite', name: 'Black & White', group: 'Color Correction',
    params: [pct('amount', 'Amount', 100), col('tint', 'Tint Color', '#ffffff')],
    ...colorFx('uniform float u_amount; uniform vec3 u_tint;', 'c.rgb = mix(c.rgb, vec3(luma(c.rgb)) * u_tint, u_amount / 100.0);'),
  },
  {
    type: 'vibrance', name: 'Vibrance', group: 'Color Correction',
    params: [num('vibrance', 'Vibrance', 30, -100, 100, 0.5), num('saturation', 'Saturation', 0, -100, 100, 0.5)],
    ...colorFx('uniform float u_vibrance, u_saturation;', `float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float s = mx - mn;
  float k = 1.0 + u_saturation / 100.0 + (u_vibrance / 100.0) * (1.0 - s);
  float l = luma(c.rgb);
  c.rgb = clamp(vec3(l) + (c.rgb - vec3(l)) * k, 0.0, 1.0);`),
  },
  {
    type: 'photoFilter', name: 'Photo Filter', group: 'Color Correction',
    params: [col('color', 'Color', '#ec8a00'), pct('density', 'Density', 25), chk('preserve', 'Preserve Luminosity', 1)],
    ...colorFx('uniform vec3 u_color; uniform float u_density, u_preserve;', `float l = luma(c.rgb);
  vec3 f = mix(c.rgb, c.rgb * u_color * 1.6, u_density / 100.0);
  if (u_preserve > 0.5) f *= l / max(1e-3, luma(f));
  c.rgb = f;`),
  },
  {
    type: 'invert', name: 'Invert', group: 'Channel',
    params: [pct('blend', 'Blend With Original', 0)],
    ...colorFx('uniform float u_blend;', 'c.rgb = mix(1.0 - c.rgb, c.rgb, u_blend / 100.0);'),
  },
  {
    type: 'posterize', name: 'Posterize', group: 'Stylize',
    params: [num('levels', 'Level', 6, 2, 255, 0.1)],
    ...colorFx('uniform float u_levels;', 'float n = max(2.0, floor(u_levels)); c.rgb = floor(c.rgb * n) / (n - 1.0);'),
  },
  {
    type: 'threshold', name: 'Threshold', group: 'Stylize',
    params: [num('level', 'Level', 128, 0, 255, 1)],
    ...colorFx('uniform float u_level;', 'c.rgb = vec3(step(u_level / 255.0, luma(c.rgb)));'),
  },

  // ---- Distort ----
  {
    type: 'waveWarp', name: 'Wave Warp', group: 'Distort',
    params: [num('height', 'Wave Height', 10, -500, 500, 0.5), num('width', 'Wave Width', 40, 1, 2000, 0.5), ang('direction', 'Direction', 90), num('speed', 'Wave Speed', 1, -20, 20, 0.05), ang('phase', 'Phase', 0)],
    ...warpFx('uniform float u_height, u_width, u_direction, u_speed, u_phase;', `float a = radians(u_direction);
  vec2 dir = vec2(sin(a), -cos(a));
  vec2 nrm = vec2(-dir.y, dir.x);
  float s = dot(p, nrm) / (u_width * u_unit);
  q = p + dir * sin(s * 2.0 * PI + radians(u_phase) - u_time * u_speed * 2.0 * PI) * u_height * u_unit;`),
  },
  {
    type: 'twirl', name: 'Twirl', group: 'Distort',
    params: [ang('angle', 'Angle', 180), num('radius', 'Twirl Radius', 30, 0, 100, 0.1), pt('center', 'Twirl Center')],
    ...warpFx('uniform float u_angle, u_radius, u_centerX, u_centerY;', `vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  float R = u_radius / 100.0 * max(u_res.x, u_res.y) * 0.5;
  vec2 d = p - c; float r = length(d);
  if (r < R) { float k = 1.0 - r / R; float a = radians(u_angle) * k * k; d = vec2(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a)); }
  q = c + d;`),
  },
  {
    type: 'bulge', name: 'Bulge', group: 'Distort',
    params: [num('radius', 'Radius', 300, 0, 4000, 1), num('height', 'Bulge Height', 1, -4, 4, 0.01), pt('center', 'Bulge Center')],
    ...warpFx('uniform float u_radius, u_height, u_centerX, u_centerY;', `vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  vec2 d = p - c; float r = length(d) / max(1.0, u_radius * u_unit);
  if (r < 1.0 && r > 1e-3) q = c + d * mix(1.0, pow(r, clamp(u_height * 0.6, -0.9, 3.0)) , 1.0 - smoothstep(0.0, 1.0, r));`),
  },
  {
    type: 'ripple', name: 'Ripple', group: 'Distort',
    params: [num('radius', 'Radius', 50, 0, 100, 0.1), pt('center', 'Center of Ripple'), num('wavelength', 'Wave Width', 40, 1, 1000, 0.5), num('amplitude', 'Wave Height', 10, 0, 400, 0.5), num('speed', 'Ripple Phase Speed', 1, -20, 20, 0.05)],
    ...warpFx('uniform float u_radius, u_centerX, u_centerY, u_wavelength, u_amplitude, u_speed;', `vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  vec2 d = p - c; float r = length(d);
  float R = u_radius / 100.0 * max(u_res.x, u_res.y);
  float fall = 1.0 - smoothstep(0.0, R, r);
  if (r > 0.5) q = p + normalize(d) * sin(r / (u_wavelength * u_unit) * 2.0 * PI - u_time * u_speed * 2.0 * PI) * u_amplitude * u_unit * fall;`),
  },
  {
    // Puppet: pins on the picture; moving a pin bends it naturally around the others
    type: 'puppet', name: 'Puppet', group: 'Distort', heavy: true, puppet: true,
    params: [num('rigidity', 'Rigidity', 1, 0.3, 3, 0.05), num('density', 'Triangles', 40, 4, 120, 0.25), num('expansion', 'Expansion', 0.04, 0, 0.5, 0.005)],
    mesh: puppetMesh,
  },
  {
    // maps the frame's four corners onto four points: screen replacement, signs, perspective
    type: 'cornerPin', name: 'Corner Pin', group: 'Distort',
    params: [pt('ul', 'Upper Left', 0, 0), pt('ur', 'Upper Right', 1920, 0), pt('lr', 'Lower Right', 1920, 1080), pt('ll', 'Lower Left', 0, 1080)],
    passes: [{
      fs: shader(`uniform vec3 u_h0, u_h1, u_h2;
void main() {
  vec3 p = vec3(pxOf(), 1.0);
  vec3 q = vec3(dot(u_h0, p), dot(u_h1, p), dot(u_h2, p));
  if (q.z <= 1e-6) { o = vec4(0.0); return; }
  vec2 s = q.xy / q.z;
  if (s.x < 0.0 || s.y < 0.0 || s.x > u_res.x || s.y > u_res.y) { o = vec4(0.0); return; }
  o = at(u_tex, s);
}`),
      // where each output pixel comes from: the homography from the pinned corners to the frame's
      uniforms: (v, { w, h, unit }) => {
        const dst = [[v.ulX, v.ulY], [v.urX, v.urY], [v.lrX, v.lrY], [v.llX, v.llY]].map(([x, y]) => [x * unit, y * unit]);
        const H = fitHomography(dst, [[0, 0], [w, 0], [w, h], [0, h]]) || [1, 0, 0, 0, 1, 0, 0, 0, 1];
        return { u_h0: H.slice(0, 3), u_h1: H.slice(3, 6), u_h2: H.slice(6, 9) };
      },
    }],
  },
  {
    type: 'mirror', name: 'Mirror', group: 'Distort',
    params: [pt('center', 'Reflection Center'), ang('angle', 'Reflection Angle', 0)],
    ...warpFx('uniform float u_centerX, u_centerY, u_angle;', `vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  float a = radians(u_angle);
  vec2 n = vec2(cos(a), sin(a));
  float s = dot(p - c, n);
  if (s > 0.0) q = p - 2.0 * s * n;`),
  },
  {
    type: 'offset', name: 'Offset', group: 'Distort',
    params: [num('shiftX', 'Shift Center X', 0, -10000, 10000, 1), num('shiftY', 'Shift Center Y', 0, -10000, 10000, 1)],
    ...warpFx('uniform float u_shiftX, u_shiftY;', 'q = mod(p - vec2(u_shiftX, u_shiftY) * u_unit, u_res);'),
  },
  {
    type: 'turbulentDisplace', name: 'Turbulent Displace', group: 'Distort',
    params: [num('amount', 'Amount', 50, -1000, 1000, 0.5), num('size', 'Size', 100, 2, 1000, 0.5), num('complexity', 'Complexity', 1, 1, 10, 0.05), num('evolution', 'Evolution', 0, -1e5, 1e5, 1)],
    ...warpFx('uniform float u_amount, u_size, u_complexity, u_evolution;', `vec2 s = p / (u_size * u_unit);
  float e = u_evolution / 90.0;
  vec2 d = vec2(fbm(s, u_complexity, e), fbm(s + vec2(31.7, 11.3), u_complexity, e)) - 0.5;
  q = p + d * u_amount * u_unit * 2.0;`),
  },
  {
    type: 'displacementMap', name: 'Displacement Map', group: 'Distort',
    params: [{ key: 'mapLayer', label: 'Displacement Map Layer', type: 'layer', def: null }, num('maxH', 'Max Horizontal Displacement', 20, -2000, 2000, 0.5), num('maxV', 'Max Vertical Displacement', 20, -2000, 2000, 0.5)],
    passes: [{ fs: shader(`uniform float u_maxH, u_maxV, u_mapLayer;
void main() {
  vec2 p = pxOf();
  vec4 m = unp(at(u_map, p));
  float l = u_mapLayer > 0.5 ? luma(m.rgb) * m.a + 0.5 * (1.0 - m.a) : 0.5;
  o = at(u_tex, p + (vec2(l) - 0.5) * 2.0 * vec2(u_maxH, u_maxV) * u_unit);
}`) }],
  },

  // ---- Generate ----
  {
    type: 'fill', name: 'Fill', group: 'Generate',
    params: [col('color', 'Color', '#ff3333'), pct('opacity', 'Opacity', 100)],
    ...colorFx('uniform vec3 u_color; uniform float u_opacity;', 'c.rgb = mix(c.rgb, u_color, u_opacity / 100.0);'),
  },
  {
    type: 'gradientRamp', name: 'Gradient Ramp', group: 'Generate',
    params: [
      pt('start', 'Start of Ramp', 960, 0), col('startColor', 'Start Color', '#000000'), pt('end', 'End of Ramp', 960, 1080), col('endColor', 'End Color', '#ffffff'),
      sel('shape', 'Ramp Shape', [[0, 'Linear Ramp'], [1, 'Radial Ramp'], [2, 'Angular Ramp'], [3, 'Diamond Ramp']]),
      chk('useStops', 'Use Gradient Stops'), grad('stops', 'Gradient Stops'), pct('blend', 'Blend With Original', 0),
    ],
    // with "Use Gradient Stops" the colours come from the stops (any number, with opacity)
    textures: (v) => ({ u_lut: rampLut(v.stops) }),
    passes: [{ fs: shader(`uniform float u_startX, u_startY, u_endX, u_endY, u_shape, u_blend, u_useStops;
uniform vec3 u_startColor, u_endColor;
void main() {
  vec2 p = pxOf();
  vec2 a = vec2(u_startX, u_startY) * u_unit, b = vec2(u_endX, u_endY) * u_unit;
  vec2 d = b - a;
  float k;
  if (u_shape < 0.5) k = dot(p - a, d) / max(1.0, dot(d, d));
  else if (u_shape < 1.5) k = length(p - a) / max(1.0, length(d));
  else if (u_shape < 2.5) k = fract((atan(p.y - a.y, p.x - a.x) - atan(d.y, d.x)) / (2.0 * PI) + 1.0);
  else {
    // diamond: |x| + |y| in the frame of the start -> end line
    vec2 u = normalize(d + vec2(1e-5)), q = p - a;
    k = (abs(dot(q, u)) + abs(dot(q, vec2(-u.y, u.x)))) / max(1.0, length(d));
  }
  k = clamp(k, 0.0, 1.0);
  vec4 c = unp(texture(u_tex, v_uv));
  vec4 g = u_useStops > 0.5 ? texture(u_lut, vec2(k * 0.99609 + 0.00195, 0.5)) : vec4(mix(u_startColor, u_endColor, k), 1.0);
  // a see-through stop shows the layer under the ramp
  vec3 rgb = mix(c.rgb, g.rgb, g.a);
  o = pre(vec4(mix(rgb, c.rgb, u_blend / 100.0), c.a));
}`) }],
  },
  {
    type: 'fourColorGradient', name: '4-Color Gradient', group: 'Generate',
    params: [
      pt('p1', 'Point 1', 192, 108), col('c1', 'Color 1', '#ffd60a'), pt('p2', 'Point 2', 1728, 108), col('c2', 'Color 2', '#30d158'),
      pt('p3', 'Point 3', 192, 972), col('c3', 'Color 3', '#ff3b8b'), pt('p4', 'Point 4', 1728, 972), col('c4', 'Color 4', '#0a84ff'),
      num('blend', 'Blend', 100, 1, 1000, 0.5), pct('opacity', 'Opacity', 100),
      sel('mode', 'Blending Mode', [[0, 'Normal'], [1, 'Multiply'], [2, 'Screen'], [3, 'Overlay'], [4, 'Soft Light']]),
    ],
    passes: [{ fs: shader(`uniform float u_p1X, u_p1Y, u_p2X, u_p2Y, u_p3X, u_p3Y, u_p4X, u_p4Y, u_blend, u_opacity, u_mode;
uniform vec3 u_c1, u_c2, u_c3, u_c4;
void main() {
  vec2 p = pxOf();
  // inverse distance weighting: a higher Blend spreads each colour further
  float e = 2.0 * 100.0 / max(1.0, u_blend);
  float w1 = 1.0 / pow(max(1.0, distance(p, vec2(u_p1X, u_p1Y) * u_unit)), e);
  float w2 = 1.0 / pow(max(1.0, distance(p, vec2(u_p2X, u_p2Y) * u_unit)), e);
  float w3 = 1.0 / pow(max(1.0, distance(p, vec2(u_p3X, u_p3Y) * u_unit)), e);
  float w4 = 1.0 / pow(max(1.0, distance(p, vec2(u_p4X, u_p4Y) * u_unit)), e);
  vec3 g = (u_c1 * w1 + u_c2 * w2 + u_c3 * w3 + u_c4 * w4) / (w1 + w2 + w3 + w4);
  vec4 c = unp(texture(u_tex, v_uv));
  vec3 b = c.rgb, r = g;
  if (u_mode > 0.5 && u_mode < 1.5) r = b * g;
  else if (u_mode < 2.5 && u_mode > 1.5) r = 1.0 - (1.0 - b) * (1.0 - g);
  else if (u_mode < 3.5 && u_mode > 2.5) r = mix(2.0 * b * g, 1.0 - 2.0 * (1.0 - b) * (1.0 - g), step(0.5, b));
  else if (u_mode > 3.5) r = mix(b - (1.0 - 2.0 * g) * b * (1.0 - b), b + (2.0 * g - 1.0) * (sqrt(b) - b), step(0.5, g));
  o = pre(vec4(mix(b, r, u_opacity / 100.0), c.a));
}`) }],
  },
  {
    type: 'fractalNoise', name: 'Fractal Noise', group: 'Generate',
    params: [num('contrast', 'Contrast', 100, 0, 1000, 0.5), num('brightness', 'Brightness', 0, -200, 200, 0.5), num('scale', 'Scale', 100, 1, 10000, 0.5), num('complexity', 'Complexity', 6, 1, 10, 0.05), num('evolution', 'Evolution', 0, -1e5, 1e5, 1), num('offsetX', 'Offset Turbulence X', 0, -1e5, 1e5, 1), num('offsetY', 'Offset Turbulence Y', 0, -1e5, 1e5, 1), chk('invert', 'Invert'), sel('blend', 'Blending Mode', [[0, 'None (replace)'], [1, 'Multiply'], [2, 'Screen'], [3, 'Overlay'], [4, 'Add']])],
    passes: [{ fs: shader(`uniform float u_contrast, u_brightness, u_scale, u_complexity, u_evolution, u_offsetX, u_offsetY, u_invert, u_blend;
void main() {
  vec2 p = pxOf() / u_unit;
  float n = fbm((p + vec2(u_offsetX, u_offsetY)) / (u_scale * 0.5), u_complexity, u_evolution / 90.0);
  n = clamp((n - 0.5) * u_contrast / 100.0 * 2.0 + 0.5 + u_brightness / 100.0, 0.0, 1.0);
  if (u_invert > 0.5) n = 1.0 - n;
  vec4 c = unp(texture(u_tex, v_uv));
  vec3 r = vec3(n);
  if (u_blend > 3.5) r = c.rgb + n;
  else if (u_blend > 2.5) r = mix(2.0 * c.rgb * n, 1.0 - 2.0 * (1.0 - c.rgb) * (1.0 - n), step(0.5, c.rgb));
  else if (u_blend > 1.5) r = 1.0 - (1.0 - c.rgb) * (1.0 - n);
  else if (u_blend > 0.5) r = c.rgb * n;
  o = pre(vec4(clamp(r, 0.0, 1.0), c.a));
}`) }],
  },
  {
    type: 'checkerboard', name: 'Checkerboard', group: 'Generate',
    params: [num('size', 'Size', 64, 2, 2000, 0.5), col('color', 'Color', '#ffffff'), pct('opacity', 'Opacity', 100)],
    passes: [{ fs: shader(`uniform float u_size, u_opacity; uniform vec3 u_color;
void main() {
  vec2 g = floor(pxOf() / (u_size * u_unit));
  float on = mod(g.x + g.y, 2.0);
  vec4 c = unp(texture(u_tex, v_uv));
  o = pre(vec4(mix(c.rgb, u_color, on * u_opacity / 100.0), c.a));
}`) }],
  },

  // ---- Matte ----
  {
    // Refine Edge (After Effects' Refine Soft Matte): a guided filter on the layer's alpha, using
    // its own picture as the guide, so a rough roto / mask matte snaps to real edges and keeps
    // hair and soft detail; then feather, contrast and shift the edge.
    type: 'refineEdge', name: 'Refine Edge', group: 'Matte', heavy: true, float: true,
    params: [num('radius', 'Edge Radius', 8, 1, 60, 0.25), num('smooth', 'Smooth', 10, 0, 100, 0.5), num('feather', 'Feather', 0, 0, 50, 0.1), num('contrast', 'Contrast', 0, 0, 100, 0.5), num('shift', 'Shift Edge', 0, -100, 100, 0.5), chk('decontaminate', 'Decontaminate Edge Colors', 1)],
    passes: [
      // 1: guide I (luma of the layer before its masks, in u_map) and matte p, packed as [I, p, I*p, I*I]
      { fs: shader(`void main() {
  vec4 c = texture(u_tex, v_uv);
  vec4 g = unp(texture(u_map, v_uv));
  float a = c.a, I = luma(g.rgb) * g.a;
  o = vec4(I, a, I * a, I * I);
}`) },
      // 2-3: box means
      boxPass('H'), boxPass('V'),
      // 4: the local linear model alpha = a * I + b
      { fs: shader(`uniform float u_smooth;
void main() {
  vec4 m = texture(u_tex, v_uv);
  float varI = m.w - m.x * m.x, cov = m.z - m.x * m.y;
  float a = cov / (varI + 0.0001 + u_smooth * u_smooth * 0.00002);
  float b = m.y - a * m.x;
  o = vec4(a, b, 0.0, 1.0);
}`) },
      boxPass('H'), boxPass('V'),
      // 7: refined alpha from the averaged model, then feather / contrast / shift
      { fs: shader(`uniform float u_contrast, u_shift, u_decontaminate;
void main() {
  vec4 ab = texture(u_tex, v_uv);
  vec4 cu = unp(texture(u_in, v_uv));
  vec4 orig = unp(texture(u_map, v_uv));
  float I = luma(orig.rgb) * orig.a;
  float q = clamp(ab.x * I + ab.y, 0.0, 1.0);
  q = clamp(q + u_shift / 200.0, 0.0, 1.0);
  float k = 1.0 + u_contrast / 25.0;
  q = clamp((q - 0.5) * k + 0.5, 0.0, 1.0);
  // where the matte grew, take the colour from inside the edge (no dark / background fringe)
  // the real picture where the refined matte reaches past the rough one (hair, soft edges)
  vec3 rgb = orig.a > 0.01 ? orig.rgb : cu.rgb;
  if (u_decontaminate > 0.5 && cu.a < 0.5 && q > 0.0) {
    vec3 sum = vec3(0.0); float n = 0.0;
    for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++) {
      vec4 s = unp(at(u_in, pxOf() + vec2(float(i), float(j)) * 2.0));
      if (s.a > 0.6) { sum += s.rgb; n += 1.0; }
    }
    if (n > 0.0) rgb = sum / n;
  }
  o = pre(vec4(rgb, q));
}`) },
      blurPass({ decl: 'uniform float u_feather;', expr: 'u_feather * u_unit' }, H),
      blurPass({ decl: 'uniform float u_feather;', expr: 'u_feather * u_unit' }, V),
    ],
  },
  {
    // shrink (positive) or grow (negative) the matte: a min / max filter on alpha
    type: 'simpleChoker', name: 'Simple Choker', group: 'Matte',
    params: [num('choke', 'Choke Matte', 2, -50, 50, 0.1)],
    passes: [{ fs: shader(`uniform float u_choke;
void main() {
  vec2 p = pxOf();
  float r = abs(u_choke) * u_unit;
  float a = texture(u_tex, v_uv).a;
  int n = u_lite > 0.5 ? 3 : 6;
  for (int i = -n; i <= n; i++) for (int j = -n; j <= n; j++) {
    // inside the circle, decided exactly (a float length() lands either way on its edge)
    if (i * i + j * j > n * n) continue;
    vec2 d = vec2(float(i), float(j)) / float(n) * r;
    float s = at(u_tex, p + d).a;
    a = u_choke > 0.0 ? min(a, s) : max(a, s);
  }
  vec4 c = unp(texture(u_tex, v_uv));
  if (c.a < 0.01) { vec4 s = unp(at(u_tex, p + vec2(r, 0.0))); c.rgb = s.rgb; }
  o = pre(vec4(c.rgb, a));
}`) }],
  },

  // ---- Keying ----
  {
    type: 'keylight', name: 'Keylight (Color Key)', group: 'Keying',
    params: [col('screen', 'Screen Colour', '#00ff00'), num('tolerance', 'Screen Gain', 30, 0, 100, 0.25), num('softness', 'Screen Softness', 10, 0, 100, 0.25), pct('spill', 'Despill', 70), chk('matte', 'View Matte')],
    passes: [{ fs: shader(`uniform vec3 u_screen; uniform float u_tolerance, u_softness, u_spill, u_matte;
vec2 cbcr(vec3 c) { return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  float d = distance(cbcr(c.rgb), cbcr(u_screen));
  float tol = u_tolerance / 200.0, soft = max(1e-3, u_softness / 200.0);
  float a = smoothstep(tol, tol + soft, d);
  // spill: pull the screen's main channel down to the others
  vec3 s = u_screen;
  if (s.g >= s.r && s.g >= s.b) c.g = mix(c.g, min(c.g, max(c.r, c.b)), u_spill / 100.0);
  else if (s.b >= s.r) c.b = mix(c.b, min(c.b, max(c.r, c.g)), u_spill / 100.0);
  else c.r = mix(c.r, min(c.r, max(c.g, c.b)), u_spill / 100.0);
  c.a *= a;
  o = u_matte > 0.5 ? vec4(vec3(c.a), 1.0) : pre(c);
}`) }],
  },

  // ---- Stylize ----
  {
    type: 'glow', heavy: true, name: 'Glow', group: 'Stylize',
    params: [pct('threshold', 'Glow Threshold', 60), num('radius', 'Glow Radius', 25, 0, 1000, 0.5), num('intensity', 'Glow Intensity', 1, 0, 20, 0.01), col('tint', 'Glow Color', '#ffffff')],
    passes: [
      { fs: shader(`uniform float u_threshold; uniform vec3 u_tint;
void main() {
  vec4 c = unp(texture(u_tex, v_uv));
  float k = smoothstep(u_threshold / 100.0 - 0.05, u_threshold / 100.0 + 0.05, luma(c.rgb));
  o = pre(vec4(c.rgb * u_tint, c.a * k));
}`) },
      blurPass({ decl: 'uniform float u_radius;', expr: 'u_radius * u_unit' }, H),
      blurPass({ decl: 'uniform float u_radius;', expr: 'u_radius * u_unit' }, V),
      { fs: shader(`uniform float u_intensity;
void main() {
  vec4 base = texture(u_in, v_uv), g = texture(u_tex, v_uv) * u_intensity;
  o = vec4(base.rgb + g.rgb, max(base.a, min(1.0, g.a)));
}`) },
    ],
  },
  {
    type: 'findEdges', name: 'Find Edges', group: 'Stylize',
    params: [chk('invert', 'Invert'), pct('blend', 'Blend With Original', 0)],
    passes: [{ fs: shader(`uniform float u_invert, u_blend;
float L(vec2 p) { return luma(unp(at(u_tex, p)).rgb); }
void main() {
  vec2 p = pxOf();
  float gx = L(p + vec2(1, -1)) + 2.0 * L(p + vec2(1, 0)) + L(p + vec2(1, 1)) - L(p + vec2(-1, -1)) - 2.0 * L(p + vec2(-1, 0)) - L(p + vec2(-1, 1));
  float gy = L(p + vec2(-1, 1)) + 2.0 * L(p + vec2(0, 1)) + L(p + vec2(1, 1)) - L(p + vec2(-1, -1)) - 2.0 * L(p + vec2(0, -1)) - L(p + vec2(1, -1));
  float e = clamp(length(vec2(gx, gy)), 0.0, 1.0);
  vec4 c = unp(at(u_tex, p));
  vec3 r = vec3(u_invert > 0.5 ? e : 1.0 - e);
  o = pre(vec4(mix(r, c.rgb, u_blend / 100.0), c.a));
}`) }],
  },
  {
    type: 'emboss', name: 'Emboss', group: 'Stylize',
    params: [ang('direction', 'Direction', 45), num('relief', 'Relief', 2, 0, 10, 0.05), pct('blend', 'Blend With Original', 0)],
    passes: [{ fs: shader(`uniform float u_direction, u_relief, u_blend;
void main() {
  vec2 p = pxOf();
  float a = radians(u_direction);
  vec2 d = vec2(cos(a), -sin(a)) * max(1.0, u_relief * u_unit);
  vec4 c = unp(at(u_tex, p));
  float e = 0.5 + (luma(unp(at(u_tex, p + d)).rgb) - luma(unp(at(u_tex, p - d)).rgb)) * 2.0;
  o = pre(vec4(mix(vec3(e), c.rgb, u_blend / 100.0), c.a));
}`) }],
  },
  {
    type: 'mosaic', name: 'Mosaic', group: 'Stylize',
    params: [num('h', 'Horizontal Blocks', 40, 1, 4000, 0.5), num('v', 'Vertical Blocks', 24, 1, 4000, 0.5)],
    ...warpFx('uniform float u_h, u_v;', 'vec2 cell = u_res / vec2(max(1.0, u_h), max(1.0, u_v)); q = (floor(p / cell) + 0.5) * cell;'),
  },
  {
    type: 'vignette', name: 'Vignette', group: 'Stylize',
    params: [pct('amount', 'Amount', 50), pct('size', 'Size', 60), pct('softness', 'Softness', 50)],
    ...colorFx('uniform float u_amount, u_size, u_softness;', `vec2 d = (v_uv - 0.5) * vec2(u_res.x / u_res.y, 1.0);
  float r = length(d) / 0.8;
  float k = smoothstep(u_size / 100.0, u_size / 100.0 + max(0.01, u_softness / 100.0), r);
  c.rgb *= 1.0 - k * u_amount / 100.0;`),
  },

  // ---- Perspective ----
  {
    type: 'dropShadow', heavy: true, name: 'Drop Shadow', group: 'Perspective',
    params: [col('color', 'Shadow Color', '#000000'), pct('opacity', 'Opacity', 50), ang('direction', 'Direction', 135), num('distance', 'Distance', 15, 0, 2000, 0.5), num('softness', 'Softness', 20, 0, 1000, 0.5), chk('only', 'Shadow Only')],
    passes: [
      { fs: shader(`uniform vec3 u_color; uniform float u_opacity, u_direction, u_distance;
void main() {
  float a = radians(u_direction);
  vec2 off = vec2(sin(a), -cos(a)) * u_distance * u_unit;
  float al = at(u_in, pxOf() - off).a * u_opacity / 100.0;
  o = vec4(u_color * al, al);
}`) },
      blurPass({ decl: 'uniform float u_softness;', expr: 'u_softness * u_unit' }, H),
      blurPass({ decl: 'uniform float u_softness;', expr: 'u_softness * u_unit' }, V),
      { fs: shader(`uniform float u_only;
void main() {
  vec4 s = texture(u_tex, v_uv), c = texture(u_in, v_uv);
  o = u_only > 0.5 ? s : c + s * (1.0 - c.a);
}`) },
    ],
  },

  // ---- Noise & Grain ----
  {
    type: 'noise', name: 'Noise', group: 'Noise & Grain',
    params: [pct('amount', 'Amount of Noise', 20), chk('color', 'Use Color Noise', 1), chk('animated', 'Animate', 1)],
    ...colorFx('uniform float u_amount, u_color, u_animated;', `vec2 s = floor(pxOf()) + (u_animated > 0.5 ? floor(u_time * 30.0) * vec2(17.0, 31.0) : vec2(0.0));
  vec3 n = u_color > 0.5 ? vec3(hash(s), hash(s + 3.1), hash(s + 7.7)) : vec3(hash(s));
  c.rgb = mix(c.rgb, n, u_amount / 100.0);`),
  },
  {
    type: 'addGrain', name: 'Add Grain', group: 'Noise & Grain',
    params: [num('intensity', 'Intensity', 0.4, 0, 4, 0.01), num('size', 'Size', 1.2, 0.5, 10, 0.01), chk('animated', 'Animate', 1)],
    ...colorFx('uniform float u_intensity, u_size, u_animated;', `vec2 s = pxOf() / (u_size * u_unit) + (u_animated > 0.5 ? floor(u_time * 24.0) * vec2(13.0, 7.0) : vec2(0.0));
  float g = vnoise(s) - 0.5;
  float l = luma(c.rgb);
  c.rgb += g * u_intensity * 0.35 * (1.0 - abs(l - 0.5));`),
  },

  // ---- Transition ----
  {
    type: 'linearWipe', name: 'Linear Wipe', group: 'Transition',
    params: [pct('completion', 'Transition Completion', 0), ang('angle', 'Wipe Angle', 90), num('feather', 'Feather', 0, 0, 2000, 0.5)],
    passes: [{ fs: shader(`uniform float u_completion, u_angle, u_feather;
void main() {
  float a = radians(u_angle);
  vec2 d = vec2(sin(a), -cos(a));
  vec2 p = pxOf() - u_res * 0.5;
  float span = abs(d.x) * u_res.x + abs(d.y) * u_res.y;
  float s = dot(p, d) / span + 0.5;
  float f = max(1e-3, u_feather * u_unit / span);
  float k = u_completion / 100.0 * (1.0 + f);
  o = texture(u_tex, v_uv) * smoothstep(k - f, k, s);
}`) }],
  },
  {
    type: 'radialWipe', name: 'Radial Wipe', group: 'Transition',
    params: [pct('completion', 'Transition Completion', 0), ang('start', 'Start Angle', 0), pt('center', 'Wipe Center'), num('feather', 'Feather', 0, 0, 180, 0.5)],
    passes: [{ fs: shader(`uniform float u_completion, u_start, u_centerX, u_centerY, u_feather;
void main() {
  vec2 d = pxOf() - vec2(u_centerX, u_centerY) * u_unit;
  float a = fract((atan(d.x, -d.y) - radians(u_start)) / (2.0 * PI));
  float f = max(1e-3, u_feather / 360.0);
  float k = u_completion / 100.0 * (1.0 + f);
  o = texture(u_tex, v_uv) * smoothstep(k - f, k, a);
}`) }],
  },
  {
    type: 'venetianBlinds', name: 'Venetian Blinds', group: 'Transition',
    params: [pct('completion', 'Transition Completion', 0), ang('direction', 'Direction', 0), num('width', 'Width', 60, 2, 2000, 0.5), num('feather', 'Feather', 0, 0, 500, 0.5)],
    passes: [{ fs: shader(`uniform float u_completion, u_direction, u_width, u_feather;
void main() {
  float a = radians(u_direction);
  float s = fract(dot(pxOf(), vec2(cos(a), sin(a))) / (u_width * u_unit));
  float f = max(1e-3, u_feather / max(1.0, u_width));
  float k = u_completion / 100.0 * (1.0 + f);
  o = texture(u_tex, v_uv) * smoothstep(k - f, k, s);
}`) }],
  },

  // ---- phase 3b ----
  {
    type: 'curves', name: 'Curves', group: 'Color Correction',
    params: [{ key: 'curve', label: 'Curves', type: 'curve', def: { m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] } }],
    // the curves are baked into a 256 x 1 lookup texture (master first, then each channel)
    textures: (v) => ({ u_lut: curveLut(v.curve) }),
    ...colorFx('', `c.r = texture(u_lut, vec2(c.r * 0.99609 + 0.00195, 0.5)).r;
  c.g = texture(u_lut, vec2(c.g * 0.99609 + 0.00195, 0.5)).g;
  c.b = texture(u_lut, vec2(c.b * 0.99609 + 0.00195, 0.5)).b;`),
  },
  {
    type: 'lumetri', name: 'Lumetri Color', group: 'Color Correction',
    params: [
      num('temperature', 'Temperature', 0, -100, 100, 0.5), num('tint', 'Tint', 0, -100, 100, 0.5), num('exposure', 'Exposure', 0, -5, 5, 0.01),
      num('contrast', 'Contrast', 0, -100, 100, 0.5), num('highlights', 'Highlights', 0, -100, 100, 0.5), num('shadows', 'Shadows', 0, -100, 100, 0.5),
      num('whites', 'Whites', 0, -100, 100, 0.5), num('blacks', 'Blacks', 0, -100, 100, 0.5), num('saturation', 'Saturation', 100, 0, 200, 0.5),
      num('vibrance', 'Vibrance', 0, -100, 100, 0.5), num('faded', 'Faded Film', 0, 0, 100, 0.5),
      num('vignette', 'Vignette Amount', 0, -3, 3, 0.01), num('vigMid', 'Vignette Midpoint', 50, 0, 100, 0.5), num('vigFeather', 'Vignette Feather', 50, 0, 100, 0.5),
    ],
    ...colorFx('uniform float u_temperature, u_tint, u_exposure, u_contrast, u_highlights, u_shadows, u_whites, u_blacks, u_saturation, u_vibrance, u_faded, u_vignette, u_vigMid, u_vigFeather;', `vec3 x = c.rgb;
  // white balance, then exposure
  x *= vec3(1.0 + u_temperature / 300.0, 1.0 - u_tint / 300.0, 1.0 - u_temperature / 300.0);
  x *= exp2(u_exposure);
  float l = luma(x);
  // tones: each slider moves its own range of brightness
  x += (u_highlights / 250.0) * smoothstep(0.45, 1.0, l) + (u_shadows / 250.0) * (1.0 - smoothstep(0.0, 0.55, l));
  x += (u_whites / 300.0) * smoothstep(0.7, 1.0, l) + (u_blacks / 300.0) * (1.0 - smoothstep(0.0, 0.3, l));
  x = (x - 0.5) * (1.0 + u_contrast / 100.0) + 0.5;
  l = luma(x);
  float s = max(x.r, max(x.g, x.b)) - min(x.r, min(x.g, x.b));
  x = vec3(l) + (x - vec3(l)) * (u_saturation / 100.0 + (u_vibrance / 100.0) * (1.0 - s));
  x = mix(x, x * 0.85 + 0.12, u_faded / 100.0);
  vec2 d = (v_uv - 0.5) * vec2(u_res.x / u_res.y, 1.0);
  float vig = smoothstep(u_vigMid / 100.0, u_vigMid / 100.0 + 0.05 + u_vigFeather / 100.0, length(d) * 1.3);
  x = u_vignette < 0.0 ? x * (1.0 + u_vignette * vig * 0.33) : mix(x, vec3(1.0), u_vignette * vig * 0.33);
  c.rgb = clamp(x, 0.0, 1e4);`),
  },
  {
    type: 'lensBlur', heavy: true, name: 'Camera Lens Blur', group: 'Blur & Sharpen',
    params: [num('radius', 'Blur Radius', 15, 0, 300, 0.5), num('gain', 'Specular Brightness', 1, 0, 10, 0.05), pct('threshold', 'Specular Threshold', 80)],
    passes: [{ fs: shader(`uniform float u_radius, u_gain, u_threshold;
void main() {
  float r = u_radius * u_unit;
  if (r < 0.5) { o = texture(u_tex, v_uv); return; }
  vec2 p = pxOf();
  vec4 sum = vec4(0.0); float wsum = 0.0;
  // a disc of samples on a golden-angle spiral: round bokeh; bright samples weigh more (highlights bloom)
  int n = u_lite > 0.5 ? 40 : 96;
  for (int i = 0; i < n; i++) {
    float k = (float(i) + 0.5) / float(n);
    float a = float(i) * 2.39996;
    vec4 c = at(u_tex, p + vec2(cos(a), sin(a)) * sqrt(k) * r);
    float w = 1.0 + u_gain * smoothstep(u_threshold / 100.0, 1.0, luma(unp(c).rgb)) * 4.0;
    sum += c * w;
    wsum += w;
  }
  o = sum / wsum;
}`) }],
  },
  {
    type: 'echo', name: 'Echo', group: 'Time', time: true,
    params: [num('echoTime', 'Echo Time (seconds)', -0.06, -5, 5, 0.005), num('echoes', 'Number Of Echoes', 4, 0, 30, 0.05), num('intensity', 'Starting Intensity', 1, 0, 1, 0.01), num('decay', 'Decay', 0.6, 0, 1, 0.01), sel('operator', 'Echo Operator', [[0, 'Add'], [1, 'Maximum'], [2, 'Composite In Back'], [3, 'Composite In Front']])],
  },
  {
    type: 'posterizeTime', name: 'Posterize Time', group: 'Time', time: true,
    params: [num('fps', 'Frame Rate', 8, 0.5, 60, 0.1)],
  },
  // ---- Creator effects (Basic lists them too; `cat` is their chip in the effects library) ----
  {
    // an outline round the layer's shape: cut-outs, stickers, logos, text
    type: 'stroke', name: 'Stroke / Outline', group: 'Perspective', cat: 'Stylize', hot: true,
    params: [col('color', 'Color', '#ffffff'), num('size', 'Size', 8, 0, 200, 0.5), pct('opacity', 'Opacity', 100), chk('only', 'Outline Only')],
    passes: [{ fs: shader(`uniform vec3 u_color; uniform float u_size, u_opacity, u_only;
void main() {
  vec2 p = pxOf();
  vec4 c = texture(u_tex, v_uv);
  float r = u_size * u_unit;
  float a = c.a;
  if (r >= 0.5) {
    int n = u_lite > 0.5 ? 12 : 24;
    for (int i = 0; i < n; i++) {
      float t = float(i) / float(n) * 2.0 * PI;
      vec2 d = vec2(cos(t), sin(t));
      a = max(a, at(u_tex, p + d * r).a);
      a = max(a, at(u_tex, p + d * r * 0.55).a);
    }
  }
  float s = a * u_opacity / 100.0;
  vec4 st = vec4(u_color * s, s);
  o = u_only > 0.5 ? st * (1.0 - c.a) : c + st * (1.0 - c.a);
}`) }],
  },
  {
    type: 'longShadow', name: 'Long Shadow', group: 'Perspective', cat: 'Stylize',
    params: [col('color', 'Shadow Color', '#000000'), pct('opacity', 'Opacity', 45), ang('direction', 'Direction', 135), num('length', 'Length', 140, 0, 1500, 0.5), pct('fade', 'Fade', 80)],
    passes: [{ fs: shader(`uniform vec3 u_color; uniform float u_opacity, u_direction, u_length, u_fade;
void main() {
  vec2 p = pxOf();
  vec4 c = texture(u_tex, v_uv);
  float a = radians(u_direction);
  vec2 d = vec2(sin(a), -cos(a));
  float L = u_length * u_unit;
  float s = 0.0;
  int n = u_lite > 0.5 ? 24 : 48;
  for (int i = 1; i <= n; i++) {
    float k = float(i) / float(n);
    s = max(s, at(u_tex, p - d * L * k).a * (1.0 - k * u_fade / 100.0));
  }
  s *= u_opacity / 100.0;
  o = c + vec4(u_color * s, s) * (1.0 - c.a);
}`) }],
  },
  {
    // letterbox / pillarbox bars; animate Amount for bars that slide in
    type: 'letterbox', name: 'Cinematic Bars', group: 'Generate', cat: 'Stylize', hot: true,
    params: [sel('ratio', 'Aspect', [[2.39, '2.39:1 Scope'], [2, '2:1'], [1.85, '1.85:1'], [1.33, '4:3'], [1, '1:1'], [0.5625, '9:16']], 2.39), pct('amount', 'Amount', 100), col('color', 'Bar Color', '#000000')],
    passes: [{ fs: shader(`uniform float u_ratio, u_amount; uniform vec3 u_color;
void main() {
  vec4 c = texture(u_tex, v_uv);
  vec2 p = pxOf();
  if (u_ratio <= 0.0) { o = c; return; }
  float fr = u_res.x / u_res.y, k = u_amount / 100.0;
  bool bar = false;
  if (u_ratio >= fr) { float bh = (u_res.y - u_res.x / u_ratio) * 0.5 * k; bar = p.y < bh || p.y > u_res.y - bh; }
  else { float bw = (u_res.x - u_res.y * u_ratio) * 0.5 * k; bar = p.x < bw || p.x > u_res.x - bw; }
  o = bar ? vec4(u_color, 1.0) : c;
}`) }],
  },
  {
    // warm light leaking in from an edge, drifting (screen blend)
    type: 'lightLeak', name: 'Light Leak', group: 'Generate', cat: 'Light', hot: true,
    params: [col('color1', 'Color 1', '#ff7a18'), col('color2', 'Color 2', '#ffd36e'), pct('intensity', 'Intensity', 70), num('speed', 'Speed', 1, 0, 10, 0.05), num('seed', 'Variation', 1, 0, 100, 1)],
    ...colorFx('uniform vec3 u_color1, u_color2; uniform float u_intensity, u_speed, u_seed;', `vec2 uv = v_uv;
  float t = u_time * u_speed * 0.2 + u_seed * 7.13;
  float n = fbm(uv * vec2(2.0, 1.4) + vec2(t, -t * 0.7), 4.0, t);
  float side = max(smoothstep(0.6, 0.0, uv.x + 0.15 * sin(t)), 0.8 * smoothstep(0.55, 1.0, uv.y + 0.1 * cos(t * 1.3)));
  float k = clamp(n * 1.7 - 0.55 + side * 0.6, 0.0, 1.0) * side * u_intensity / 100.0;
  vec3 leak = mix(u_color1, u_color2, smoothstep(0.3, 0.8, n));
  c.rgb = 1.0 - (1.0 - c.rgb) * (1.0 - leak * k);`),
  },
  {
    type: 'scanlines', name: 'Scan Lines', group: 'Noise & Grain', cat: 'Retro',
    params: [num('count', 'Lines', 270, 20, 1200, 1), pct('intensity', 'Intensity', 35), num('speed', 'Roll Speed', 1, 0, 20, 0.05)],
    ...colorFx('uniform float u_count, u_intensity, u_speed;', `float y = pxOf().y / max(1e-3, u_unit);
  float l = 0.5 + 0.5 * sin(y / max(1.0, 1080.0 / u_count) * PI * 2.0 + u_time * u_speed * 6.0);
  c.rgb *= 1.0 - u_intensity / 100.0 * l * 0.6;
  float roll = fract(v_uv.y + u_time * u_speed * 0.1);
  c.rgb += smoothstep(0.97, 1.0, roll) * 0.1 * u_intensity / 100.0;`),
  },
  {
    // barrel (positive) / pincushion (negative), like a wide or long lens
    type: 'lensDistortion', name: 'Lens Distortion', group: 'Distort',
    params: [num('amount', 'Curvature', 30, -100, 100, 0.5), num('zoom', 'Zoom (%)', 100, 50, 300, 0.5)],
    ...warpFx('uniform float u_amount, u_zoom;', `vec2 c = u_res * 0.5;
  float R = 0.5 * length(u_res);
  vec2 d = (p - c) / R;
  q = c + d * (1.0 + u_amount / 100.0 * dot(d, d)) * R / max(0.01, u_zoom / 100.0);`),
  },
  {
    type: 'multiScreen', name: 'Multi-Screen', group: 'Stylize',
    params: [sel('tiles', 'Grid', [[2, '2 × 2'], [3, '3 × 3'], [4, '4 × 4']], 2), chk('mirror', 'Mirror Neighbours')],
    ...warpFx('uniform float u_tiles, u_mirror;', `float n = max(1.0, u_tiles);
  vec2 cell = u_res / n;
  vec2 i = floor(p / cell);
  vec2 f = mod(p, cell) / cell;
  if (u_mirror > 0.5) f = mix(f, 1.0 - f, mod(i, 2.0));
  q = f * u_res;`),
  },
  {
    // a slow push in (or pull out) from the clip's start, eased: Ken Burns without keyframes
    type: 'autoZoom', name: 'Auto Zoom', group: 'Distort', cat: 'Motion', hot: true,
    params: [num('amount', 'Zoom (%)', 20, 0, 300, 0.5), num('duration', 'Over (seconds)', 4, 0.1, 60, 0.05), sel('direction', 'Direction', [[0, 'Zoom in'], [1, 'Zoom out']]), pt('center', 'Center')],
    ...warpFx('uniform float u_amount, u_duration, u_direction, u_centerX, u_centerY;', `float k = smoothstep(0.0, 1.0, clamp(u_time / max(0.05, u_duration), 0.0, 1.0));
  if (u_direction > 0.5) k = 1.0 - k;
  float s = 1.0 + u_amount / 100.0 * k;
  vec2 c = vec2(u_centerX, u_centerY) * u_unit;
  q = c + (p - c) / s;`),
  },
  {
    // smooth random handheld drift (Shake in the Basic list is the hard, punchy one)
    type: 'handheld', name: 'Handheld Camera', group: 'Distort', cat: 'Motion', hot: true,
    params: [num('amount', 'Amount', 14, 0, 300, 0.5), num('speed', 'Speed', 1, 0, 10, 0.05), num('rotation', 'Rotation (°)', 1, 0, 20, 0.05), num('zoom', 'Zoom (%)', 6, 0, 50, 0.1), num('seed', 'Random Seed', 1, 0, 9999, 1)],
    ...warpFx('uniform float u_amount, u_speed, u_rotation, u_zoom, u_seed;', `float t = u_time * u_speed;
  vec2 off = vec2(fbm(vec2(t, u_seed), 3.0, 0.0) - 0.5, fbm(vec2(u_seed + 5.0, t), 3.0, 0.0) - 0.5) * 2.0 * u_amount * u_unit;
  float rot = radians((fbm(vec2(t * 0.7, u_seed + 11.0), 3.0, 0.0) - 0.5) * 2.0 * u_rotation);
  vec2 c = u_res * 0.5;
  vec2 d = (p - c) / (1.0 + u_zoom / 100.0);
  d = vec2(d.x * cos(rot) - d.y * sin(rot), d.x * sin(rot) + d.y * cos(rot));
  q = c + d + off;`),
  },

  // ---- Audio (Web Audio nodes in engine/audio.js; settings are not keyframed) ----
  { type: 'bassTreble', name: 'Bass & Treble', group: 'Audio', audio: true, params: [aval('bass', 'Bass (dB)', 0, -24, 24), aval('treble', 'Treble (dB)', 0, -24, 24)] },
  { type: 'highLowPass', name: 'High-Low Pass', group: 'Audio', audio: true, params: [sel('mode', 'Filter Options', [[0, 'High Pass'], [1, 'Low Pass']]), aval('cutoff', 'Cut Off Frequency (Hz)', 2000, 20, 20000, 10)] },
  {
    type: 'parametricEq', name: 'Parametric EQ', group: 'Audio', audio: true,
    params: [aval('f1', 'Band 1 Frequency', 120, 20, 20000, 5), aval('g1', 'Band 1 Gain (dB)', 0, -24, 24), aval('f2', 'Band 2 Frequency', 1000, 20, 20000, 5), aval('g2', 'Band 2 Gain (dB)', 0, -24, 24), aval('f3', 'Band 3 Frequency', 6000, 20, 20000, 5), aval('g3', 'Band 3 Gain (dB)', 0, -24, 24), aval('q', 'Bandwidth (Q)', 1, 0.1, 18, 0.05)],
  },
  { type: 'audioDelay', name: 'Delay', group: 'Audio', audio: true, params: [aval('time', 'Delay Time (seconds)', 0.3, 0.01, 2, 0.01), aval('feedback', 'Feedback (%)', 40, 0, 95), aval('mix', 'Dry Out / Wet Out (%)', 35, 0, 100)] },
  { type: 'reverb', name: 'Reverb', group: 'Audio', audio: true, params: [aval('size', 'Reverb Time (seconds)', 2, 0.1, 10, 0.05), aval('decay', 'Diffusion', 3, 0.5, 10, 0.05), aval('mix', 'Dry Out / Wet Out (%)', 30, 0, 100)] },
  { type: 'stereoMixer', name: 'Stereo Mixer', group: 'Audio', audio: true, params: [aval('level', 'Level (%)', 100, 0, 200), aval('pan', 'Pan (-100 left, 100 right)', 0, -100, 100)] },
  { type: 'backwards', name: 'Backwards', group: 'Audio', audio: true, params: [] },

  // ---- Simulation (drawn with the 2D canvas: every particle is placed from its birth time, so
  // scrubbing anywhere shows exactly the frame playback would) ----
  {
    type: 'particles', name: 'Particle World', group: 'Simulation',
    params: [
      pt('emitter', 'Producer Position'), num('radius', 'Producer Radius', 20, 0, 4000, 0.5), num('rate', 'Birth Rate', 60, 0, 100000, 0.5),
      num('life', 'Longevity (sec)', 2, 0.05, 30, 0.01), num('velocity', 'Velocity', 300, 0, 5000, 1), ang('direction', 'Direction', 0),
      num('spread', 'Spread', 60, 0, 360, 0.5), num('gravity', 'Gravity', 400, -5000, 5000, 1), num('size', 'Birth Size', 12, 0, 400, 0.1),
      num('sizeEnd', 'Death Size', 2, 0, 400, 0.1), col('color', 'Birth Color', '#ffd166'), col('colorEnd', 'Death Color', '#ff3377'),
      num('seed', 'Random Seed', 1, 0, 9999, 1), sel('composite', 'Composite', [[0, 'Particles only'], [1, 'Over the layer']]),
    ],
    draw: drawParticles,
    // WebGPU draws it instanced (gpu/particles.js), up to a million alive at once
    gpuParticles: true,
  },
];

// ---- Custom Shader: the user's own WGSL (WebGPU only; on WebGL the layer passes through) ----
GFX.push({
  type: 'customShader', name: 'Custom Shader', group: 'Custom', needsWebGPU: true,
  params: [
    { key: 'source', label: 'Shader', type: 'code', def: DEFAULT_SHADER },
    // the slots the shader's declared controls are stored in (gpu/customShader.js)
    ...SHADER_SLOTS.number.map((k, i) => num(k, `Value ${i + 1}`, 0, -1e6, 1e6, 0.01)),
    ...SHADER_SLOTS.color.map((k, i) => col(k, `Colour ${i + 1}`, '#ffffff')),
    ...SHADER_SLOTS.point.map((k, i) => pt(k, `Point ${i + 1}`)),
  ],
  passes: [], // WebGL: nothing to run, the layer is drawn as it is
  wgslFor: (values) => customPasses(values?.source),
});

/**
 * The controls an effect instance shows (Effect Controls, the timeline's property rows). Most
 * effects show their definition's params; a Custom Shader shows its source button and the
 * controls its source declares, named as declared, in the slots they are stored in.
 */
export function effectParams(def, e) {
  if (def?.type !== 'customShader') return def?.params || [];
  const declared = parseShaderParams(e?.params?.source ?? DEFAULT_SHADER).params;
  return [
    def.params[0],
    ...declared.map((p) => ({ key: p.slot, label: p.name, type: p.type, def: p.def, min: p.min, max: p.max, step: p.type === 'number' ? Math.max(0.001, (p.max - p.min) / 1000) : undefined })),
  ];
}

// WebGPU versions (gpu/effectsWgsl.js): an effect with them runs on WebGPU where it can
attachWgsl(GFX);

export const GFX_BY_TYPE = Object.fromEntries(GFX.map((d) => [d.type, d]));

/**
 * Texture reads a pixel (all passes) of the effects that make many, for the phone preview's budget
 * (gpuGuard.js); the noise ones count their arithmetic. Anything not listed makes a few.
 */
const COST = {
  gaussianBlur: 98, directionalBlur: 48, radialBlur: 48, glow: 102, dropShadow: 102, lensBlur: 110, refineEdge: 280,
  simpleChoker: 170, stroke: 49, longShadow: 49, fractalNoise: 50, turbulentDisplace: 60, findEdges: 14, lumetri: 14, particles: 20,
};
export const fxCost = (type) => COST[type] ?? 4;
/** A layer's effects that together cost no more than this always run at the frame's own size. */
export const LIGHT_COST = 16;

export const GFX_GROUPS = [...new Set(GFX.map((d) => d.group))];

/** The keys an effect's parameter is stored / keyframed under (points have two). */
export const paramKeys = (p) => (p.type === 'point' ? [`${p.key}X`, `${p.key}Y`] : [p.key]);
export const isAnimatable = (p) => ['number', 'angle', 'percent', 'point'].includes(p.type);

/** A new effect instance with every parameter at its default. */
export function makeEffect(type) {
  const def = GFX_BY_TYPE[type];
  if (!def) return null;
  const params = {};
  for (const p of def.params) {
    if (p.type === 'point') {
      params[`${p.key}X`] = p.def[0];
      params[`${p.key}Y`] = p.def[1];
    } else params[p.key] = structuredClone(p.def);
  }
  // a Custom Shader's declared controls start at the defaults its source gives them
  const ready = type === 'customShader' ? applyShaderSource(params, params.source, '') : params;
  return { id: Math.random().toString(36).slice(2, 8), type, enabled: true, params: ready };
}

const hx = (s) => {
  const n = parseInt(String(s || '#fff').replace('#', '').padEnd(6, '0').slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/**
 * 0..1 from (seed, particle, k): a PCG-style integer hash, the twin of rnd() in gpu/particles.js,
 * so the 2D canvas and WebGPU place every particle in the same spot.
 */
function rand(seed, i, k) {
  let h = (Math.imul(i, 747796405) + Math.imul(Math.max(0, Math.round(seed)), 1013904223) + Math.imul(k, -1403630843)) >>> 0;
  h = Math.imul((h >>> ((h >>> 28) + 4)) ^ h, 277803737) >>> 0;
  h = ((h >>> 22) ^ h) >>> 0;
  return (h >>> 8) / 16777216;
}

// the most particles the 2D canvas draws at once; past it an even share of them (WebGPU: 1M)
const MAX_2D_PARTICLES = 20000;

function drawParticles(ctx, v, info) {
  const { time, unit } = info;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  // "particles only" replaces the layer; on an adjustment layer they always go over what is below
  if (!v.composite && !info.adjustment) ctx.clearRect(0, 0, W, H);
  const life = Math.max(0.05, v.life);
  // only the particles still alive can show: born in (time - life, time]; past the cap (a
  // phone's preview while something moves: a smaller one) every n-th of them, spread evenly
  const { first, every, count } = liveParticles(v, time, info.lite ? 2500 : MAX_2D_PARTICLES);
  if (!count) return;
  const rate = v.rate, last = first + (count - 1) * every;
  const c0 = hx(v.color), c1 = hx(v.colorEnd);
  const dir = ((v.direction - 90) * Math.PI) / 180;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  for (let i = first; i <= last; i += every) {
    const born = i / rate;
    const age = time - born;
    if (age < 0 || age > life) continue;
    const k = age / life;
    const r = Math.sqrt(rand(v.seed, i, 1)) * v.radius, ra = rand(v.seed, i, 2) * Math.PI * 2;
    const a = dir + (rand(v.seed, i, 3) - 0.5) * ((v.spread * Math.PI) / 180);
    const sp = v.velocity * (0.6 + rand(v.seed, i, 4) * 0.8);
    const x = v.emitterX + Math.cos(ra) * r + Math.cos(a) * sp * age;
    const y = v.emitterY + Math.sin(ra) * r + Math.sin(a) * sp * age + 0.5 * v.gravity * age * age;
    const size = Math.max(0, (v.size + (v.sizeEnd - v.size) * k) * unit);
    if (size < 0.2) continue;
    const col = c0.map((c, j) => Math.round(c + (c1[j] - c) * k));
    ctx.globalAlpha = Math.min(1, (1 - k) * 1.4);
    ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
    ctx.beginPath();
    ctx.arc(x * unit, y * unit, size / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---- curves --------------------------------------------------------------------------------

/** A curve through its points (x 0..1 sorted), monotone so it never overshoots. Returns y at x. */
export function curveAt(points, x) {
  const p = [...(points || [[0, 0], [1, 1]])].sort((a, b) => a[0] - b[0]);
  if (x <= p[0][0]) return p[0][1];
  if (x >= p[p.length - 1][0]) return p[p.length - 1][1];
  const n = p.length;
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  let i = 0;
  while (i < n - 2 && x > p[i + 1][0]) i++;
  const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
}

const lutCache = new Map();
/** 256 x 1 RGBA bytes: master curve then the red / green / blue curves. */
export function curveLut(curve) {
  const key = JSON.stringify(curve);
  let lut = lutCache.get(key);
  if (lut) return lut;
  const data = new Uint8Array(256 * 4);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let i = 0; i < 256; i++) {
    const m = Math.max(0, Math.min(1, curveAt(curve?.m, i / 255)));
    data[i * 4] = clamp(curveAt(curve?.r, m));
    data[i * 4 + 1] = clamp(curveAt(curve?.g, m));
    data[i * 4 + 2] = clamp(curveAt(curve?.b, m));
    data[i * 4 + 3] = 255;
  }
  lut = { width: 256, height: 1, data };
  if (lutCache.size > 50) lutCache.clear();
  lutCache.set(key, lut);
  return lut;
}

/** 256 x 1 RGBA bytes (not premultiplied): a paint's colours from 0 to 1, for gradient parameters. */
export function rampLut(paint) {
  const key = `ramp:${JSON.stringify(paint)}`;
  let lut = lutCache.get(key);
  if (lut) return lut;
  const stops = isGradient(paint) && paint.stops.length ? renderStops(paint) : [{ pos: 0, color: typeof paint === 'string' ? paint : '#000000' }, { pos: 1, color: typeof paint === 'string' ? paint : '#ffffff' }];
  const data = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const [r, g, b, a] = rgba(sampleRamp(stops, i / 255));
    data.set([r, g, b, Math.round(a * 255)], i * 4);
  }
  lut = { width: 256, height: 1, data };
  if (lutCache.size > 50) lutCache.clear();
  lutCache.set(key, lut);
  return lut;
}

/** Effects that apply to the picture on the GPU or the 2D canvas (not audio, not time). */
export const isPictureFx = (def) => !!def && !def.audio && !def.time;

/** Pin indexes in use on a Puppet effect. */
export const puppetPins = (e) => pinIndexes(e?.params);
