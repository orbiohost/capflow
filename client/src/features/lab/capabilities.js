/**
 * What this browser/device can do for on-device editing and export.
 * Everything is probed for real (isConfigSupported, contexts, worker tests), never guessed
 * from the user agent, except the platform label used for messages.
 */

// Codec strings: profile/level high enough for the size we test at
const VIDEO_CODECS = [
  { id: 'h264-baseline', label: 'H.264 Baseline', codec: 'avc1.42E01F', width: 1280, height: 720 },
  { id: 'h264-main', label: 'H.264 Main', codec: 'avc1.4D4028', width: 1920, height: 1080 },
  { id: 'h264-high', label: 'H.264 High', codec: 'avc1.640028', width: 1920, height: 1080 },
  { id: 'h264-high-4k', label: 'H.264 High 4K', codec: 'avc1.640033', width: 3840, height: 2160 },
  { id: 'hevc', label: 'HEVC', codec: 'hvc1.1.6.L123.B0', width: 1920, height: 1080 },
  { id: 'vp9', label: 'VP9', codec: 'vp09.00.40.08', width: 1920, height: 1080 },
  { id: 'av1', label: 'AV1', codec: 'av01.0.08M.08', width: 1920, height: 1080 },
];

const AUDIO_CODECS = [
  { id: 'aac', label: 'AAC', codec: 'mp4a.40.2' },
  { id: 'opus', label: 'Opus', codec: 'opus' },
];

async function supported(Api, config) {
  if (!Api?.isConfigSupported) return false;
  try {
    return (await Api.isConfigSupported(config)).supported === true;
  } catch {
    return false;
  }
}

async function videoCodecs() {
  const rows = [];
  for (const { id, label, codec, width, height } of VIDEO_CODECS) {
    const base = { codec, width, height, bitrate: (width * height * 30 * 0.1) | 0, framerate: 30 };
    const decodeConfig = { codec, codedWidth: width, codedHeight: height };
    // Chrome answers "prefer-hardware" with false when no hardware codec exists, which is the only
    // way to tell; other browsers may ignore the hint, so "hardware" can read true there too.
    const [decode, decodeHw, encode, encodeHw] = await Promise.all([
      supported(globalThis.VideoDecoder, decodeConfig),
      supported(globalThis.VideoDecoder, { ...decodeConfig, hardwareAcceleration: 'prefer-hardware' }),
      supported(globalThis.VideoEncoder, base),
      supported(globalThis.VideoEncoder, { ...base, hardwareAcceleration: 'prefer-hardware' }),
    ]);
    rows.push({ id, label, codec, size: `${width}x${height}`, decode, decodeHw, encode, encodeHw });
  }
  // transparent export needs VP9 with an alpha channel
  const vp9Alpha = await supported(globalThis.VideoEncoder, {
    codec: 'vp09.00.10.08',
    width: 1080,
    height: 1920,
    bitrate: 8e6,
    framerate: 30,
    alpha: 'keep',
  });
  return { rows, vp9Alpha };
}

async function audioCodecs() {
  const rows = [];
  for (const { id, label, codec } of AUDIO_CODECS) {
    const config = { codec, sampleRate: 48000, numberOfChannels: 2 };
    const [decode, encode] = await Promise.all([
      supported(globalThis.AudioDecoder, config),
      supported(globalThis.AudioEncoder, { ...config, bitrate: 128000 }),
    ]);
    rows.push({ id, label, codec, decode, encode });
  }
  return rows;
}

async function webgpu() {
  if (!navigator.gpu) return { available: false };
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { available: false, reason: 'no adapter' };
    const info = adapter.info ?? (await adapter.requestAdapterInfo?.()) ?? {};
    return {
      available: true,
      vendor: info.vendor || '',
      architecture: info.architecture || '',
      maxTextureSize: adapter.limits?.maxTextureDimension2D ?? null,
      fallbackAdapter: Boolean(adapter.isFallbackAdapter ?? info.isFallbackAdapter),
    };
  } catch (error) {
    return { available: false, reason: String(error?.message ?? error) };
  }
}

function webgl2() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return { available: false };
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const result = {
      available: true,
      renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    };
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return result;
  } catch {
    return { available: false };
  }
}

/** Things only a worker can tell us: OffscreenCanvas contexts, OPFS sync handles, WebCodecs in workers. */
function workerProbe() {
  const source = `
    (async () => {
      const result = {};
      try { result.offscreen2d = !!new OffscreenCanvas(1, 1).getContext('2d'); } catch { result.offscreen2d = false; }
      try { result.offscreenWebgl2 = !!new OffscreenCanvas(1, 1).getContext('webgl2'); } catch { result.offscreenWebgl2 = false; }
      result.webgpu = !!self.navigator.gpu;
      result.webcodecs = typeof VideoDecoder === 'function' && typeof VideoEncoder === 'function';
      result.opfsSyncHandle = false;
      try {
        const root = await navigator.storage.getDirectory();
        const file = await root.getFileHandle('capflow-probe.tmp', { create: true });
        const handle = await file.createSyncAccessHandle();
        handle.close();
        await root.removeEntry('capflow-probe.tmp');
        result.opfsSyncHandle = true;
      } catch {}
      postMessage(result);
    })();
  `;
  return new Promise((resolve) => {
    let worker;
    try {
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      worker = new Worker(url);
      URL.revokeObjectURL(url);
    } catch {
      return resolve({ available: false });
    }
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ available: true, timedOut: true });
    }, 4000);
    worker.onmessage = (event) => {
      clearTimeout(timer);
      worker.terminate();
      resolve({ available: true, ...event.data });
    };
    worker.onerror = () => {
      clearTimeout(timer);
      worker.terminate();
      resolve({ available: false });
    };
  });
}

async function storage() {
  const result = { opfs: Boolean(navigator.storage?.getDirectory) };
  try {
    const { usage, quota } = await navigator.storage.estimate();
    Object.assign(result, { usage, quota });
  } catch {}
  try {
    result.persisted = await navigator.storage.persisted();
  } catch {}
  return result;
}

function platform() {
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const brands = navigator.userAgentData?.brands?.map((b) => `${b.brand} ${b.version}`).join(', ');
  let browser = 'Unknown';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Chrome\//.test(ua) || /CriOS\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  return {
    os: iOS ? 'iOS' : android ? 'Android' : navigator.userAgentData?.platform || navigator.platform || 'Unknown',
    browser,
    mobile: iOS || android || Boolean(navigator.userAgentData?.mobile),
    userAgent: ua,
    brands: brands || null,
  };
}

/** Run every probe. Takes a second or two (codec checks are async). */
export async function detectCapabilities() {
  const [video, audio, gpu, worker, store] = await Promise.all([
    videoCodecs(),
    audioCodecs(),
    webgpu(),
    workerProbe(),
    storage(),
  ]);

  const caps = {
    takenAt: new Date().toISOString(),
    platform: platform(),
    hardware: {
      cores: navigator.hardwareConcurrency ?? null,
      memoryGb: navigator.deviceMemory ?? null, // Chromium only
      jsHeapLimitMb: performance.memory ? Math.round(performance.memory.jsHeapSizeLimit / 2 ** 20) : null,
      screen: `${screen.width}x${screen.height} @${window.devicePixelRatio}x`,
      touch: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    },
    webcodecs: {
      videoDecoder: typeof VideoDecoder === 'function',
      videoEncoder: typeof VideoEncoder === 'function',
      audioDecoder: typeof AudioDecoder === 'function',
      audioEncoder: typeof AudioEncoder === 'function',
      video: video.rows,
      vp9Alpha: video.vp9Alpha,
      audio,
    },
    graphics: { webgpu: gpu, webgl2: webgl2() },
    workers: worker,
    storage: store,
    apis: {
      wakeLock: 'wakeLock' in navigator,
      videoFrameCallback: 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
      audioWorklet: typeof AudioWorkletNode === 'function',
      serviceWorker: 'serviceWorker' in navigator,
      indexedDB: typeof indexedDB !== 'undefined',
      crossOriginIsolated: Boolean(window.crossOriginIsolated),
      sharedArrayBuffer: typeof SharedArrayBuffer === 'function',
      mediaSource: typeof MediaSource === 'function' || typeof ManagedMediaSource === 'function',
      compressionStreams: typeof CompressionStream === 'function',
    },
  };
  caps.verdict = verdict(caps);
  return caps;
}

const MOBILE_PROXY = { low: 360, mid: 540, high: 540 };

/**
 * What the editor should do on this device. The same rules will drive the editor itself in
 * later phases; here they are shown so they can be checked on real devices first.
 */
export function verdict(caps) {
  const { platform: p, hardware, webcodecs, graphics, workers, storage: store } = caps;
  const h264 = (id) => webcodecs.video.find((row) => row.id === id) ?? {};
  const encodeH264 = h264('h264-high').encode || h264('h264-main').encode || h264('h264-baseline').encode;
  const hwEncode = h264('h264-high').encodeHw || h264('h264-main').encodeHw;
  const memory = hardware.memoryGb; // null on Safari/Firefox
  const cores = hardware.cores ?? 4;

  let tier = 'mid';
  if ((memory !== null && memory <= 4) || cores <= 4 || !encodeH264) tier = 'low';
  else if (!p.mobile && cores >= 8 && (memory === null || memory >= 8) && hwEncode) tier = 'high';
  if (p.os === 'iOS' && tier === 'high') tier = 'mid'; // Safari kills tabs that use too much memory

  const canExport = webcodecs.videoEncoder && encodeH264 && store.opfs;
  return {
    tier,
    renderer: graphics.webgpu.available && !graphics.webgpu.fallbackAdapter ? 'webgpu' : graphics.webgl2.available ? 'webgl2' : 'canvas2d',
    workerRendering: Boolean(workers.offscreenWebgl2 || workers.offscreen2d),
    exportOnDevice: Boolean(canExport),
    exportCodec: h264('h264-high').encode ? 'H.264 High' : h264('h264-main').encode ? 'H.264 Main' : h264('h264-baseline').encode ? 'H.264 Baseline' : 'none',
    hardwareEncode: Boolean(hwEncode),
    audioEncode: webcodecs.audio.find((a) => a.id === 'aac')?.encode ? 'AAC' : webcodecs.audio.find((a) => a.id === 'opus')?.encode ? 'Opus' : 'copy only',
    transparentExport: webcodecs.vp9Alpha,
    proxyHeight: p.mobile ? MOBILE_PROXY[tier] : 720,
    previewMaxHeight: { low: 540, mid: 720, high: 1080 }[tier],
    warnings: warnings(caps, canExport),
  };
}

function warnings(caps, canExport) {
  const list = [];
  if (!caps.webcodecs.videoDecoder) list.push('No WebCodecs: preview and export stay on the current (server) path.');
  else if (!canExport) list.push('Cannot encode H.264 here: exports will run on the server.');
  if (!caps.storage.opfs) list.push('No Origin Private File System: big files cannot be cached on this device.');
  // Chrome answers isConfigSupported({ alpha: 'keep' }) with false: "Alpha encoding is not currently supported"
  if (!caps.webcodecs.vp9Alpha) list.push('Transparent (alpha) WebM exports run on the server: this browser cannot encode alpha.');
  if (!caps.graphics.webgpu.available && !caps.graphics.webgl2.available) list.push('No GPU canvas: preview uses the slower 2D canvas.');
  if (caps.platform.os === 'iOS') list.push('iOS Safari: memory is tight, proxies and exports use smaller buffers.');
  if (caps.storage.quota && caps.storage.quota < 2 * 2 ** 30) list.push('Less than 2 GB of storage quota: only proxies will be cached.');
  return list;
}
