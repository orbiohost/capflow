/*
 * Device performance profile: what this computer / phone can take, so the editor uses as much of
 * its GPU and video hardware as it can without stuttering.
 *
 * Browsers can't reach CUDA, Metal or Vulkan directly, but everything we use runs on them:
 * WebGL2 is backed by Direct3D 11/12 (Windows), Metal (macOS / iOS) and OpenGL ES / Vulkan
 * (Android), and WebCodecs decodes / encodes on the GPU's video block (NVDEC / NVENC, AMD VCN,
 * Intel Quick Sync, Apple VideoToolbox, Qualcomm / MediaTek codecs) when asked to prefer hardware.
 * So per device we:
 *   1. identify the GPU from the WebGL renderer string (NVIDIA / AMD / Intel / Apple / Adreno /
 *      Mali + Immortalis (MediaTek, Exynos, Tensor) / PowerVR / software rendering),
 *   2. ask for the fast GPU on dual-GPU laptops (powerPreference: 'high-performance'),
 *   3. check hardware video decode / encode,
 *   4. run a short GPU benchmark once (cached per GPU), and
 *   5. turn that into a tier with concrete budgets: preview resolution, decode sizes and buffers,
 *      optical-flow resolution while playing, when to use proxies.
 * The player then adapts at run time (see player.js): resolution steps down when frames run late
 * and back up when there is headroom, and battery saver kicks in on a low, unplugged battery.
 */

const CACHE_KEY = 'studio.perf.v1';
const TIERS = ['low', 'medium', 'high', 'ultra'];

/**
 * Budgets per tier. Sides are the longest side in pixels. proxyPixels: bigger videos play from a light
 * copy. That includes 4K on the fastest GPUs: they play one 4K file well, but every jump (a scrub, a
 * cut) has to decode from the last key frame, 60-300 ms against 2-10 ms in a copy.
 */
const PROFILES = {
  ultra: { previewMax: 3840, dprCap: 2, startScale: 1, minScale: 0.5, streamSide: 1920, reverseSide: 1280, forwardBuffer: 10, flowBase: 512, flowPlaying: 'full', proxyPixels: 1920 * 1088 },
  high: { previewMax: 2560, dprCap: 2, startScale: 1, minScale: 0.375, streamSide: 1600, reverseSide: 1080, forwardBuffer: 8, flowBase: 384, flowPlaying: 'full', proxyPixels: 1920 * 1088 },
  medium: { previewMax: 1920, dprCap: 1.75, startScale: 0.75, minScale: 0.25, streamSide: 1280, reverseSide: 854, forwardBuffer: 6, flowBase: 320, flowPlaying: 'half', proxyPixels: 1920 * 1088 },
  low: { previewMax: 1280, dprCap: 1.25, startScale: 0.5, minScale: 0.25, streamSide: 854, reverseSide: 640, forwardBuffer: 5, flowBase: 224, flowPlaying: 'blend', proxyPixels: 1280 * 720 },
};

/**
 * Phones: the preview is a few hundred pixels wide, and decoding, the editor and the timeline share
 * a chip that slows down when it gets hot. So they start lower than a computer of the same tier
 * (Auto climbs back when there is headroom), and play light copies of 1080p files too.
 */
function phoneBudget(tier) {
  const p = PROFILES[tier];
  return { startScale: Math.min(p.startScale, 0.75), proxyPixels: Math.min(p.proxyPixels, 1900 * 1060) };
}

const isBrowser = () => typeof window !== 'undefined' && typeof document !== 'undefined';

export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || '')) || !!navigator.userAgentData?.mobile;
}

// ---- lost GPU contexts ---------------------------------------------------------------------

const lostListeners = new Set();
/** fn(engine): the browser took the GPU context of this WebGL engine away. Returns unsubscribe(). */
export function onContextLost(fn) {
  lostListeners.add(fn);
  return () => lostListeners.delete(fn);
}
export const reportContextLost = (engine) => lostListeners.forEach((fn) => fn(engine));

// ---- user settings (the footer's performance panel) ---------------------------------------

const SETTINGS_KEY = 'studio.perf.settings';
/**
 *  gpu          'auto' | 'fast' | 'battery'  which GPU WebGL asks for (applies after a reload)
 *  hwVideo      true: the GPU's video decoder / encoder; false: software (rare driver bugs)
 *  tier         'auto' or a fixed tier
 *  batterySaver lower the tier on a low, unplugged battery
 *  engine       'auto' | 'webgpu' | 'webgl'  what draws effects (gpu/device.js)
 */
// default: the device's full performance (fast GPU, hardware video, no battery throttling)
const DEFAULT_SETTINGS = { gpu: 'auto', hwVideo: true, tier: 'auto', batterySaver: false, engine: 'auto' };
let settings = null;

export function perfSettings() {
  if (settings) return settings;
  try {
    settings = { ...DEFAULT_SETTINGS, ...(typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') : {}) };
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
  return settings;
}

/** The GPU WebGL asks for: the fast GPU unless the user picked battery mode. */
export function glPowerPreference() {
  return perfSettings().gpu === 'battery' ? 'low-power' : 'high-performance';
}
// the GPU the contexts of this page were created with (a change needs a reload)
let startedWith = null;

// ---- GPU identification --------------------------------------------------------------------

function readGl() {
  try {
    const c = document.createElement('canvas');
    startedWith = glPowerPreference();
    const gl = c.getContext('webgl2', { powerPreference: startedWith }) || c.getContext('webgl');
    if (!gl) return null;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const out = {
      webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
      renderer: String((dbg && gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || ''),
      vendor: String((dbg && gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)) || gl.getParameter(gl.VENDOR) || ''),
      maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      floatTargets: !!gl.getExtension('EXT_color_buffer_float'),
    };
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return out;
  } catch {
    return null;
  }
}

const num = (s, re) => {
  const m = s.match(re);
  return m ? Number(m[1]) : null;
};

/**
 * What kind of GPU a renderer string names, and roughly how strong it is (score 0..5).
 * Examples: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU ... Direct3D11 ...)",
 * "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, ...)", "Adreno (TM) 740", "Mali-G710 MC10".
 */
export function classifyGpu(renderer = '', vendorStr = '') {
  const r = `${renderer} ${vendorStr}`;
  const low = r.toLowerCase();
  const api = /direct3d12|d3d12/i.test(r) ? 'Direct3D 12' : /direct3d|d3d11/i.test(r) ? 'Direct3D 11' : /metal/i.test(r) ? 'Metal' : /vulkan/i.test(r) ? 'Vulkan' : /opengl es|gles/i.test(r) ? 'OpenGL ES' : /opengl/i.test(r) ? 'OpenGL' : '';
  // "ANGLE (Vendor, Name (0x1234) Direct3D11 ..., D3D11)" -> "Name"
  const inner = renderer.match(/^ANGLE \((.*)\)$/)?.[1];
  const name = (inner ? inner.split(', ')[1] || inner : renderer)
    .replace(/ANGLE Metal Renderer: /, '')
    .replace(/\s*\(0x[0-9a-f]+\)/i, '')
    .replace(/\s+(Direct3D|OpenGL|Vulkan).*$/i, '')
    .replace(/\((R|TM)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const g = { vendor: 'unknown', name: name || 'Unknown GPU', api, score: 2, discrete: false, software: false };

  if (/swiftshader|llvmpipe|softpipe|basic render|software|lavapipe/i.test(r)) return { ...g, vendor: 'software', score: 0, software: true };

  if (/nvidia|geforce|quadro|tesla|rtx/i.test(low)) {
    g.vendor = 'nvidia';
    g.discrete = !/tegra/i.test(low);
    const series = num(r, /(?:RTX|GTX)\s?(\d{3,4})/i);
    if (/rtx|quadro|rtx a\d/i.test(low)) g.score = 5;
    else if (series && series >= 1060) g.score = 4;
    else if (/gtx/i.test(low)) g.score = 3;
    else if (/mx\s?\d/i.test(low)) g.score = 3;
    else g.score = 3;
    return g;
  }
  if (/amd|radeon|ati /i.test(low)) {
    g.vendor = 'amd';
    const rx = num(r, /RX\s?(\d{3,4})/i);
    const igpu = num(r, /Radeon\s?(\d{3})M/i);
    if (rx) {
      g.discrete = true;
      g.score = rx >= 5000 ? 5 : rx >= 470 ? 4 : 3;
    } else if (igpu) g.score = igpu >= 680 ? 4 : 3; // 680M / 780M / 890M are strong iGPUs
    else if (/vega|radeon\(tm\) graphics|radeon graphics/i.test(low)) g.score = 3;
    else if (/pro|w\d{4}/i.test(low)) {
      g.discrete = true;
      g.score = 4;
    } else g.score = 3;
    return g;
  }
  if (/intel/i.test(low)) {
    g.vendor = 'intel';
    if (/arc/i.test(low)) {
      // Arc desktop / laptop GPUs (A380, A770, B580...) and Core Ultra's Arc iGPU
      g.discrete = /\b[ab]\d{3}\b/i.test(low);
      g.score = 4;
    } else if (/iris/i.test(low)) g.score = 3;
    else g.score = 2; // UHD / HD Graphics
    return g;
  }
  if (/apple/i.test(low)) {
    g.vendor = 'apple';
    if (/m\d (pro|max|ultra)/i.test(low)) g.score = 5;
    else if (/apple m\d/i.test(low)) g.score = 4;
    else g.score = isMobileDevice() ? 3 : 4; // Safari only says "Apple GPU"
    g.api = g.api || 'Metal';
    return g;
  }
  if (/adreno/i.test(low)) {
    g.vendor = 'qualcomm';
    const n = num(r, /Adreno[^\d]*(\d{3})/i);
    g.score = n == null ? 2 : n >= 730 ? 4 : n >= 640 ? 3 : n >= 600 ? 2 : 1;
    return g;
  }
  if (/mali|immortalis/i.test(low)) {
    // ARM GPUs: MediaTek Dimensity / Helio, Samsung Exynos, Google Tensor
    g.vendor = 'arm';
    const n = num(r, /Mali-G(\d{2,3})/i);
    if (/immortalis/i.test(low)) g.score = 4;
    else if (n && n >= 700) g.score = n >= 715 ? 4 : 3; // G710 / G715 / G720
    else if (n && n >= 76) g.score = 3; // G76 / G77 / G78
    else if (n && n >= 51) g.score = 2;
    else g.score = 1;
    return g;
  }
  if (/powervr|imagination/i.test(low)) return { ...g, vendor: 'imagination', score: 2 };
  if (/samsung xclipse/i.test(low)) return { ...g, vendor: 'samsung', score: 4 };
  return g;
}

const LABELS = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', apple: 'Apple', qualcomm: 'Qualcomm Adreno', arm: 'ARM Mali (MediaTek / Exynos / Tensor)', imagination: 'PowerVR', samsung: 'Samsung Xclipse', software: 'Software rendering', unknown: 'GPU' };

// ---- the profile ---------------------------------------------------------------------------

let profile = null;
const listeners = new Set();

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {
    return null;
  }
}

function writeCache(patch) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...(readCache() || {}), ...patch }));
  } catch {}
}

function tierFrom(gpu, extra) {
  const fixed = perfSettings().tier;
  if (fixed !== 'auto' && TIERS.includes(fixed)) return fixed;
  const mobile = isMobileDevice();
  const mem = typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined; // Chromium only, capped at 8
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  let score = gpu.score + (extra.benchBump || 0);
  if (gpu.software) score = 0;
  let t = score >= 5 ? 3 : score >= 4 ? 2 : score >= 3 ? 1 : 0;
  // memory and CPU limit what the GPU can be fed
  if (mem && mem <= 2) t = Math.min(t, 0);
  else if (mem && mem <= 4) t = Math.min(t, 1);
  if (cores <= 2) t = Math.min(t, 0);
  else if (cores <= 4 && gpu.vendor !== 'apple') t = Math.min(t, 1);
  // phones: never "ultra"; iOS Safari kills tabs that use much memory
  if (mobile) t = Math.min(t, /iPhone|iPad|iPod/i.test(navigator.userAgent || '') || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform || '')) ? 1 : 2);
  if (extra.battery && perfSettings().batterySaver) t = Math.max(0, t - 1);
  return TIERS[t];
}

function build(gl, extra = {}) {
  const gpu = classifyGpu(gl?.renderer, gl?.vendor);
  const tier = tierFrom(gpu, extra);
  return {
    tier,
    gpu: { ...gpu, label: LABELS[gpu.vendor], renderer: gl?.renderer || '', vendorStr: gl?.vendor || '', maxTexture: gl?.maxTexture || 4096, floatTargets: !!gl?.floatTargets, webgl2: !!gl?.webgl2 },
    mobile: isMobileDevice(),
    hwDecode: extra.hwDecode ?? null, // H.264 / HEVC on the GPU's video block (null: not known yet)
    hwEncode: extra.hwEncode ?? null,
    bench: extra.bench ?? null, // GPU ms per 1080p shader pass (lower is faster)
    benchBump: extra.benchBump || 0,
    battery: !!extra.battery && perfSettings().batterySaver,
    batteryLow: !!extra.battery,
    adapters: extra.adapters ?? null, // WebGPU's fast / low-power adapters (dual-GPU detection)
    ...PROFILES[tier],
    ...(isMobileDevice() ? phoneBudget(tier) : {}),
  };
}

/** The largest canvas side this device can draw and export (its GPU's texture limit, at most 8192). */
export function deviceCanvasMax() {
  try {
    return Math.min(8192, perfProfile()?.gpu?.maxTexture || 4096);
  } catch {
    return 4096;
  }
}

/** The profile (detected synchronously the first time; refined later by probePerformance()). */
export function perfProfile() {
  if (profile) return profile;
  if (!isBrowser()) return build(null);
  const cached = readCache();
  const gl = readGl();
  const sameGpu = cached && gl && cached.renderer === gl.renderer;
  profile = build(gl, sameGpu ? { bench: cached.bench, benchBump: cached.benchBump, hwDecode: cached.hwDecode, hwEncode: cached.hwEncode, adapters: cached.adapters } : {});
  return profile;
}

export function onPerfChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function refine(extra) {
  const gl = { renderer: profile.gpu.renderer, vendor: profile.gpu.vendorStr, maxTexture: profile.gpu.maxTexture, floatTargets: profile.gpu.floatTargets, webgl2: profile.gpu.webgl2 };
  const prev = profile;
  const next = build(gl, {
    bench: extra.bench ?? prev.bench, benchBump: extra.benchBump ?? prev.benchBump ?? 0,
    hwDecode: extra.hwDecode ?? prev.hwDecode, hwEncode: extra.hwEncode ?? prev.hwEncode,
    battery: extra.battery ?? prev.batteryLow,
    adapters: extra.adapters ?? prev.adapters,
  });
  profile = next;
  for (const fn of listeners) fn(next, prev);
}

/**
 * Change a performance setting. Returns { reload: true } when it only takes effect after the
 * page reloads (the GPU a WebGL context runs on is fixed when it is created).
 */
export function setPerfSettings(patch) {
  settings = { ...perfSettings(), ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {}
  if (profile) refine({});
  return { reload: startedWith != null && glPowerPreference() !== startedWith };
}

/** Whether the page still runs on the GPU it was opened with (false: reload to switch). */
export const gpuChangePending = () => startedWith != null && glPowerPreference() !== startedWith;

/** Forget the cached benchmark and measure again. */
export function rerunBenchmark() {
  writeCache({ bench: null, benchBump: 0 });
  probing = null;
  refine({ bench: null, benchBump: 0 });
  return probePerformance(true);
}

// ---- probes (async, once per session; results cached per GPU) ------------------------------

async function supported(Api, config) {
  try {
    return !!Api && (await Api.isConfigSupported(config)).supported === true;
  } catch {
    return false;
  }
}

async function probeCodecs() {
  if (typeof VideoDecoder === 'undefined') return { hwDecode: false, hwEncode: false };
  const dec = { codec: 'avc1.640028', codedWidth: 1920, codedHeight: 1080, hardwareAcceleration: 'prefer-hardware' };
  const [h264, hevc, enc] = await Promise.all([
    supported(globalThis.VideoDecoder, dec),
    supported(globalThis.VideoDecoder, { ...dec, codec: 'hvc1.1.6.L123.B0' }),
    supported(globalThis.VideoEncoder, { codec: 'avc1.640028', width: 1920, height: 1080, bitrate: 8e6, framerate: 30, hardwareAcceleration: 'prefer-hardware' }),
  ]);
  return { hwDecode: h264 || hevc, hwEncode: enc };
}

/** A short fragment-shader load (about what grading + optical flow cost), timed with a readback. */
function benchGpu() {
  try {
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    const gl = c.getContext('webgl2', { powerPreference: glPowerPreference(), antialias: false, preserveDrawingBuffer: false });
    if (!gl) return null;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0,1);}'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `#version 300 es
precision highp float;out vec4 o;uniform float u;
void main(){vec2 p=gl_FragCoord.xy*0.001+u;float s=0.0;for(int i=0;i<48;i++){p=vec2(sin(p.y*1.7+s),cos(p.x*1.3-s));s+=dot(p,p)*0.02;}o=vec4(fract(s),p,1.0);}`));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    gl.useProgram(p);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const px = new Uint8Array(4);
    const pass = (n) => {
      for (let i = 0; i < n; i++) {
        gl.uniform1f(gl.getUniformLocation(p, 'u'), i * 0.37);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits for the GPU
    };
    pass(2); // warm-up (shader compile, clocks)
    const t0 = performance.now();
    pass(8);
    const ms = (performance.now() - t0) / 8;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ms;
  } catch {
    return null;
  }
}

/**
 * Dual-GPU laptops: WebGPU can name both the fast and the low-power adapter. If the fast one is a
 * different GPU from the one WebGL (the preview) runs on, the browser is on the slower GPU and
 * the OS setting has to change (Windows: Settings > Display > Graphics; macOS switches by itself).
 */
async function probeAdapters() {
  if (!navigator.gpu?.requestAdapter) return null;
  const info = async (powerPreference) => {
    try {
      const a = await navigator.gpu.requestAdapter({ powerPreference });
      if (!a) return null;
      const i = a.info ?? (await a.requestAdapterInfo?.()) ?? {};
      return { vendor: String(i.vendor || '').toLowerCase(), architecture: String(i.architecture || ''), description: String(i.description || ''), fallback: !!(a.isFallbackAdapter ?? i.isFallbackAdapter) };
    } catch {
      return null;
    }
  };
  const [fast, low] = await Promise.all([info('high-performance'), info('low-power')]);
  if (!fast) return null;
  const norm = (v) => ({ 'advanced micro devices': 'amd', ati: 'amd' })[v] || v;
  const dual = !!(low && fast.vendor && low.vendor && norm(fast.vendor) !== norm(low.vendor));
  return { fast: { ...fast, vendor: norm(fast.vendor) }, low: low && { ...low, vendor: norm(low.vendor) }, dual };
}

async function probeBattery() {
  try {
    const b = await navigator.getBattery?.();
    if (!b) return;
    const check = () => {
      const low = !b.charging && b.level <= 0.2;
      batteryState = { level: b.level, charging: b.charging };
      if (low !== profile.batteryLow) refine({ battery: low });
    };
    b.addEventListener('levelchange', check);
    b.addEventListener('chargingchange', check);
    check();
  } catch {}
}

let probing = null;
let batteryState = null;
/** Battery level / charging (null where the browser doesn't say). */
export const batteryInfo = () => batteryState;

/** Refine the profile in the background (codec hardware, dual GPUs, GPU benchmark, battery). */
export function probePerformance(force = false) {
  if (!isBrowser() || (probing && !force)) return probing;
  const p = perfProfile();
  const cached = readCache();
  const sameGpu = cached && cached.renderer === p.gpu.renderer;
  probing = (async () => {
    probeBattery();
    const [codecs, adapters] = await Promise.all([probeCodecs(), probeAdapters()]);
    refine({ ...codecs, adapters });
    writeCache({ renderer: p.gpu.renderer, ...codecs, adapters });
    if (sameGpu && cached.bench != null) return profile;
    // run the benchmark when the page is idle, so it never delays the editor opening
    await new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 4000 }) : setTimeout(r, 1500)));
    const ms = benchGpu();
    if (ms != null) {
      // the shader is tuned so a mid-range laptop GPU takes about 4 ms
      const benchBump = ms < 1.2 ? 1 : ms > 14 ? -1 : 0;
      refine({ bench: Math.round(ms * 100) / 100, benchBump });
      writeCache({ renderer: p.gpu.renderer, bench: Math.round(ms * 100) / 100, benchBump });
    }
    return profile;
  })();
  return probing;
}

/** WebCodecs decoder options for a track: the GPU's video decoder when it takes this file. */
export async function decoderOptionsFor(track, { latency = false } = {}) {
  const opts = { optimizeForLatency: latency };
  if (!perfSettings().hwVideo) return { ...opts, hardwareAcceleration: 'prefer-software' };
  if (typeof VideoDecoder === 'undefined') return opts;
  try {
    const cfg = await track.getDecoderConfig();
    if (cfg && (await supported(globalThis.VideoDecoder, { ...cfg, hardwareAcceleration: 'prefer-hardware', optimizeForLatency: latency }))) opts.hardwareAcceleration = 'prefer-hardware';
  } catch {}
  return opts;
}

/** One line for the UI: "NVIDIA GeForce RTX 3060 · Direct3D 11 · High · HW decode". */
export function describePerf(p = perfProfile()) {
  const parts = [p.gpu.software ? 'Software rendering (no GPU)' : p.gpu.name, p.gpu.api, `${p.tier[0].toUpperCase()}${p.tier.slice(1)} tier`];
  if (p.hwDecode) parts.push('hardware decode');
  if (p.battery) parts.push('battery saver');
  return parts.filter(Boolean).join(' · ');
}

// ---- what the GPU is doing right now (for the footer) --------------------------------------

/** The GPU's video engines by vendor (what WebCodecs runs on when it uses hardware). */
const VIDEO_ENGINES = {
  nvidia: ['NVDEC', 'NVENC'],
  amd: ['AMD VCN', 'AMD VCN'],
  intel: ['Intel Quick Sync', 'Intel Quick Sync'],
  apple: ['Apple VideoToolbox', 'Apple VideoToolbox'],
  qualcomm: ['Snapdragon video (MediaCodec)', 'Snapdragon video (MediaCodec)'],
  arm: ['MediaTek / Exynos video (MediaCodec)', 'MediaTek / Exynos video (MediaCodec)'],
  imagination: ['SoC video (MediaCodec)', 'SoC video (MediaCodec)'],
  samsung: ['Exynos video (MediaCodec)', 'Exynos video (MediaCodec)'],
};
export const videoEngines = (p = perfProfile()) => VIDEO_ENGINES[p.gpu.vendor] || ['GPU video decoder', 'GPU video encoder'];

/** Phone / tablet chip families behind a mobile GPU name. */
const SOC = { qualcomm: 'Snapdragon', arm: 'MediaTek Dimensity / Helio, Exynos or Tensor', apple: 'Apple A / M series', imagination: 'MediaTek Helio / Unisoc', samsung: 'Exynos' };
export const socFamily = (p = perfProfile()) => (p.mobile ? SOC[p.gpu.vendor] || null : null);

const activity = new Map(); // key -> { label, at }
/** Mark something the GPU is working on (key: 'flow', 'export', ...); expires after `ttl` ms. */
export function markActivity(key, label, ttl = 1500) {
  activity.set(key, { label, until: performance.now() + ttl });
}
export function clearActivity(key) {
  activity.delete(key);
}
export function currentActivity() {
  const now = performance.now();
  const out = [];
  for (const [k, a] of activity) {
    if (a.until < now) activity.delete(k);
    else out.push(a.label);
  }
  return out;
}

const VENDOR_NAMES = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', apple: 'Apple', qualcomm: 'Qualcomm', arm: 'ARM' };

/**
 * Is the editor on this device's fast GPU, and what could the user turn on?
 * Returns { state: 'fast' | 'ok' | 'slow' | 'software', message, tips: [{ title, steps }] }.
 */
export function gpuAdvice(p = perfProfile()) {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const windows = /Windows/i.test(ua);
  const mac = /Macintosh/i.test(ua) && !p.mobile;
  const android = /Android/i.test(ua);
  const ios = p.mobile && !android;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'your browser';
  const tips = [];
  const accelSteps = browser === 'Firefox'
    ? ['Open Settings > General > Performance', 'Untick "Use recommended performance settings"', 'Tick "Use hardware acceleration when available"', 'Restart Firefox']
    : browser === 'Safari'
      ? ['Safari uses the GPU by itself: update macOS / iOS if the preview is slow']
      : [`Open ${browser === 'Edge' ? 'edge://settings/system' : 'chrome://settings/system'}`, 'Turn on "Use graphics acceleration when available"', `Relaunch ${browser}`];

  if (p.gpu.software) {
    tips.push({ title: 'Turn on hardware acceleration', steps: accelSteps });
    return { state: 'software', message: 'The browser is drawing without the GPU: playback is slow.', tips };
  }

  const fast = p.adapters?.fast;
  const onFast = !p.adapters?.dual || !fast?.vendor || fast.vendor === p.gpu.vendor;
  if (p.adapters?.dual && !onFast) {
    const name = VENDOR_NAMES[fast.vendor] || fast.vendor.toUpperCase();
    if (windows) {
      tips.push({
        title: `Run ${browser} on the ${name} GPU`,
        steps: ['Open Windows Settings > System > Display > Graphics', `Find ${browser} (Add an app > Browse if it isn't listed)`, 'Options > High performance > Save', `Restart ${browser}, then reload the editor`],
      });
      if (fast.vendor === 'nvidia') tips.push({ title: 'Or in the NVIDIA Control Panel', steps: ['Manage 3D settings > Program settings', `Pick ${browser}`, 'Preferred graphics processor: High-performance NVIDIA processor'] });
      if (fast.vendor === 'amd') tips.push({ title: 'Or in AMD Software', steps: ['System > Switchable Graphics', `Set ${browser} to High Performance`] });
    } else if (mac) {
      tips.push({ title: `Use the ${name} GPU`, steps: ['System Settings > Battery > Options', 'Turn off "Automatic graphics switching"', `Restart ${browser}`] });
    }
    return { state: 'slow', message: `The editor is on the ${p.gpu.label} GPU, but this device also has a faster ${name} GPU.`, tips };
  }

  if (perfSettings().gpu === 'battery') tips.push({ title: 'Battery mode is on', steps: ['Switch GPU to "Fast" here for full speed (the editor reloads)'] });
  if (p.battery) tips.push({ title: 'Battery saver is lowering quality', steps: ['Plug in the charger for full speed', 'Or turn off "Battery saver" here'] });
  if (p.hwDecode === false && perfSettings().hwVideo) tips.push({ title: 'No hardware video decoding', steps: ['Update the graphics driver / OS', 'Turn on Optimized playback for big files'] });
  if (android) tips.push({ title: 'Phone tips', steps: ['Keep the phone charging for full GPU clocks', 'Battery saver / power saving mode slows the GPU: turn it off while editing', 'Close other apps to free memory', 'Optimized playback keeps 4K clips smooth'] });
  if (ios) tips.push({ title: 'iPhone / iPad tips', steps: ['Low Power Mode slows the GPU: turn it off while editing', 'Safari limits memory per tab: keep Optimized playback on for 4K clips', 'Keep the device cool: it slows down when hot'] });
  const strong = p.tier === 'ultra' || p.tier === 'high';
  return { state: strong ? 'fast' : 'ok', message: strong ? 'Running on the fast GPU with full-quality preview.' : 'Running on the GPU; preview quality is tuned to this device.', tips };
}
