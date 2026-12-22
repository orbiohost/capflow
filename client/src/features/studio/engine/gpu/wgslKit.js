/* The WGSL pass makers the effects' WebGPU twins are written with (gpu/effectsWgsl.js, gpu/effectsMoreWgsl.js). */

export const H = [1, 0], V = [0, 1];

// separable gaussian, radius `expr` in canvas pixels (twin of blurPass)
// `radius(values, unit)`: the same radius in JS, for the compute version of big blurs (compute.js)
export const blur = (expr, dir, radius) => ({
  cblur: radius && { dir, radius },
  fs: /* wgsl */ `fn fx(uv: vec2f) -> vec4f {
  let r = max(0.0, ${expr});
  if (r < 0.5) { return smp(t_tex, uv); }
  let sigma = r / 2.0;
  let n = select(24, 12, u.lite > 0.5);
  let stepPx = max(1.0, r / f32(n));
  var sum = vec4f(0.0); var wsum = 0.0;
  for (var i = -n; i <= n; i++) {
    let x = f32(i) * stepPx;
    if (abs(x) > r * 1.5) { continue; }
    let w = exp(-0.5 * x * x / (sigma * sigma));
    sum += smp(t_tex, uv + u.dir * x / u.res) * w;
    wsum += w;
  }
  return sum / wsum;
}`,
  uniforms: () => ({ u_dir: dir }),
});

// box mean of radius u.radius along dir (twin of boxPass, for the guided filter)
export const box = (dir) => ({
  cblur: { dir, box: true, min: 16, radius: (v, unit) => Math.max(1, (Number(v.radius) || 0) * unit) },
  fs: /* wgsl */ `fn fx(uv: vec2f) -> vec4f {
  let r = max(1.0, u.radius * u.unit);
  let taps = select(16, 8, u.lite > 0.5);
  let stepPx = max(1.0, r / f32(taps));
  var sum = vec4f(0.0); var n = 0.0;
  for (var i = -taps; i <= taps; i++) {
    let x = f32(i) * stepPx;
    if (abs(x) > r) { continue; }
    sum += smp(t_tex, uv + u.dir * x / u.res);
    n += 1.0;
  }
  return sum / n;
}`,
  uniforms: () => ({ u_dir: dir }),
});

/** A colour effect: `body` changes the unpremultiplied colour `c` (a var vec4f). */
export const color = (body, helpers = '') => [{
  fs: /* wgsl */ `${helpers}
fn fx(uv: vec2f) -> vec4f {
  var c = unp(smp(t_tex, uv));
  if (c.a <= 0.0) { return vec4f(0.0); }
  ${body}
  return pre(clamp(c, vec4f(0.0), vec4f(1e4)));
}`,
}];

/** A distortion: `body` sets `q` (where to sample, in pixels) from `p`. */
export const warp = (body) => [{
  fs: /* wgsl */ `fn fx(uv: vec2f) -> vec4f {
  let p = pxOf(uv);
  var q = p;
  ${body}
  return at(t_tex, q);
}`,
}];

export const one = (fs) => [{ fs }];
