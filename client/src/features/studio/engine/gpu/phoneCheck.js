/*
 * WebGPU on phones: is it good enough here? Chrome (Android 12+) and Safari (iOS 26+) have it, but
 * drivers differ from phone to phone. So before the studio uses it, one picture is drawn on it: the
 * colours have to be right and it has to be quick. The answer is kept until the browser is updated.
 *
 * It also remembers trouble: a page that died while WebGPU started or drew, or a device that was
 * lost, puts this phone back on WebGL.
 */
const KEY = 'studio.webgpu.phone';
const W = 1280, H = 720;
const SLOW = 25; // ms for a 720p picture with 25 texture reads a pixel, there and back
const LONGEST = 4000;

const agent = () => navigator.userAgent;

/** { ok, ms, why, trying } from an earlier visit with this browser version, or null. */
export function phoneVerdict() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v?.agent === agent() ? v : null;
  } catch {
    return null;
  }
}
export function setPhoneVerdict(v) {
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify({ ...v, agent: agent() }));
    else localStorage.removeItem(KEY);
  } catch {}
}

const CODE = `
@group(0) @binding(0) var s: sampler; @group(0) @binding(1) var t: texture_2d<f32>;
struct O { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> O { let c = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: O; o.pos = vec4f(c * 2.0 - 1.0, 0.0, 1.0); o.uv = vec2f(c.x, 1.0 - c.y); return o; }
@fragment fn fs(i: O) -> @location(0) vec4f {
  var sum: vec4f = vec4f(0.0);
  for (var y: i32 = -2; y <= 2; y++) { for (var x: i32 = -2; x <= 2; x++) { sum += textureSampleLevel(t, s, i.uv + vec2f(f32(x), f32(y)) * 0.004, 0.0); } }
  return sum / 25.0;
}`;
// one colour a quarter: top left, top right, bottom left, bottom right
const COLOURS = [[220, 40, 40], [40, 200, 60], [40, 70, 220], [230, 210, 50]];

async function measure(device) {
  const make = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const source = make(W, H), g = source.getContext('2d');
  const canvas = make(W, H), ctx = canvas.getContext('webgpu');
  const small = make(16, 16), read = small.getContext('2d', { willReadFrequently: true });
  ctx.configure({ device, format: 'rgba8unorm', alphaMode: 'premultiplied' });
  const texture = device.createTexture({ size: [W, H], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
  try {
    const module = device.createShaderModule({ code: CODE });
    const pipe = await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format: 'rgba8unorm' }] } });
    const group = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) }, { binding: 1, resource: texture.createView() }] });
    const times = [];
    for (let n = 0; n < 7; n++) {
      // the colours move round, so an old picture is not taken for a new one
      const colour = (i) => COLOURS[(i + n) % 4];
      for (let i = 0; i < 4; i++) {
        g.fillStyle = `rgb(${colour(i).join()})`;
        g.fillRect((i % 2) * W / 2, Math.floor(i / 2) * H / 2, W / 2, H / 2);
      }
      const t0 = performance.now();
      device.queue.copyExternalImageToTexture({ source }, { texture, premultipliedAlpha: true }, [W, H]);
      const enc = device.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
      pass.setPipeline(pipe);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      device.queue.submit([enc.finish()]);
      read.drawImage(canvas, 0, 0, 16, 16);
      await device.queue.onSubmittedWorkDone();
      times.push(performance.now() - t0);
      const px = read.getImageData(0, 0, 16, 16).data;
      for (let i = 0; i < 4; i++) {
        const at = ((i < 2 ? 4 : 12) * 16 + (i % 2 ? 12 : 4)) * 4;
        if (colour(i).some((v, k) => Math.abs(px[at + k] - v) > 10)) return { ok: false, why: 'it drew wrong colours in a test' };
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    // the first ones include starting up
    const ms = Math.round(times.slice(2).sort((a, b) => a - b)[2] * 10) / 10;
    return ms > SLOW ? { ok: false, ms, why: `it was slow in a test (${ms} ms a picture)` } : { ok: true, ms };
  } finally {
    texture.destroy();
    ctx.unconfigure();
  }
}

/** Resolves { ok, ms, why }: may this phone draw with this device? Never throws. */
export async function checkPhone(device) {
  const late = new Promise((r) => setTimeout(r, LONGEST, { ok: false, why: 'it did not answer in time' }));
  return Promise.race([measure(device).catch((e) => ({ ok: false, why: `a test failed: ${e?.message || e}` })), late]);
}
