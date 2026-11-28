/**
 * Device benchmarks for a real clip, so on-device preview/export can be compared before and after.
 *
 *   playback  - today's editor preview: a <video> element (fps, dropped frames, seek latency)
 *   decode    - WebCodecs via Mediabunny: frames/s and time to show a random frame
 *   transcode - decode -> H.264 encode, captions not included: the ceiling for on-device export speed
 *
 * Every VideoSample / VideoFrame is closed as soon as it is used; GPU memory leaks otherwise.
 */
import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';

const MB = 2 ** 20;
const now = () => performance.now();
const round = (value, digits = 1) => (value == null || !Number.isFinite(value) ? null : Number(value.toFixed(digits)));

/** JS heap (Chromium only). Video frames live outside it, so this is a lower bound. */
export function memorySnapshot() {
  return performance.memory ? round(performance.memory.usedJSHeapSize / MB) : null;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

const average = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function once(target, event, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} timed out`)), timeoutMs);
    target.addEventListener(
      event,
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * Resolves when the next video frame has been presented. The callback doesn't always fire
 * (a seek that lands on the frame already shown, background tabs), so give up after a while.
 */
function nextFrame(video, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(done);
    else requestAnimationFrame(done);
  });
}

/** Random timestamps spread over the clip (same seed each run, so runs are comparable). */
function seekPoints(duration, count) {
  let seed = 42;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: count }, () => random() * Math.max(0, duration - 0.5));
}

export async function benchPlayback(file, host, { seconds = 10, seeks = 10, onStatus } = {}) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.width = '100%';
  host.replaceChildren(video);
  const url = URL.createObjectURL(file);

  try {
    const memoryBefore = memorySnapshot();
    video.src = url;
    await once(video, 'loadeddata');

    onStatus?.(`Playing ${seconds}s…`);
    const quality = () => video.getVideoPlaybackQuality?.() ?? {};
    const startQuality = quality();
    let presented = 0;
    let stop = false;
    const count = () => {
      if (stop) return;
      presented += 1;
      video.requestVideoFrameCallback?.(count);
    };
    video.requestVideoFrameCallback?.(count);

    const started = now();
    const mediaStart = video.currentTime;
    await video.play();
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    video.pause();
    stop = true;
    const elapsed = (now() - started) / 1000;
    const endQuality = quality();
    const mediaPlayed = video.currentTime - mediaStart;

    onStatus?.('Seeking…');
    const seekTimes = [];
    for (const time of seekPoints(video.duration, seeks)) {
      const t0 = now();
      video.currentTime = time;
      await once(video, 'seeked');
      await nextFrame(video);
      seekTimes.push(now() - t0);
    }

    return {
      size: `${video.videoWidth}x${video.videoHeight}`,
      duration: round(video.duration),
      fps: video.requestVideoFrameCallback ? round(presented / elapsed) : null,
      realtime: round(mediaPlayed / elapsed, 2), // < 1 means it could not keep up
      droppedFrames: (endQuality.droppedVideoFrames ?? 0) - (startQuality.droppedVideoFrames ?? 0),
      totalFrames: (endQuality.totalVideoFrames ?? 0) - (startQuality.totalVideoFrames ?? 0),
      seekAvgMs: round(average(seekTimes), 0),
      seekP95Ms: round(percentile(seekTimes, 95), 0),
      memoryBeforeMb: memoryBefore,
      memoryAfterMb: memorySnapshot(),
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
    host.replaceChildren();
  }
}

async function openVideo(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) {
    input.dispose();
    throw new Error('No video track in this file');
  }
  if (!(await track.canDecode())) {
    const codec = await track.getCodec();
    input.dispose();
    throw new Error(`This browser cannot decode ${codec ?? 'this codec'} with WebCodecs`);
  }
  return { input, track };
}

export async function benchDecode(file, { seconds = 10, seeks = 10, onStatus } = {}) {
  const { input, track } = await openVideo(file);
  try {
    const memoryBefore = memorySnapshot();
    const duration = await input.computeDuration();
    const span = Math.min(seconds, duration);
    const sink = new VideoSampleSink(track);

    onStatus?.(`Decoding ${round(span)}s…`);
    let frames = 0;
    const t0 = now();
    for await (const sample of sink.samples(0, span)) {
      frames += 1;
      sample.close();
    }
    const elapsed = (now() - t0) / 1000;

    onStatus?.('Random access…');
    const seekTimes = [];
    for (const time of seekPoints(duration, seeks)) {
      const s0 = now();
      const sample = await sink.getSample(time);
      seekTimes.push(now() - s0);
      sample?.close();
    }

    return {
      codec: await track.getCodec(),
      size: `${track.displayWidth}x${track.displayHeight}`,
      duration: round(duration),
      frames,
      fps: round(frames / elapsed),
      realtime: round(span / elapsed, 2),
      seekAvgMs: round(average(seekTimes), 0),
      seekP95Ms: round(percentile(seekTimes, 95), 0),
      memoryBeforeMb: memoryBefore,
      memoryAfterMb: memorySnapshot(),
    };
  } finally {
    input.dispose();
  }
}

const even = (value) => Math.max(2, Math.floor(value / 2) * 2);

/** Best H.264 config this device takes for the size: hardware first, then software, High -> Baseline. */
export async function pickH264Config(width, height, framerate = 30) {
  const bitrate = Math.round(width * height * framerate * 0.12); // ~7.5 Mbps at 1080p30
  const profiles = ['avc1.640033', 'avc1.640028', 'avc1.4D4028', 'avc1.42E01F'];
  for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
    for (const codec of profiles) {
      const config = { codec, width, height, bitrate, framerate, hardwareAcceleration, avc: { format: 'avc' } };
      try {
        if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
      } catch {}
    }
  }
  return null;
}

export async function benchTranscode(file, { seconds = 10, onStatus } = {}) {
  if (typeof VideoEncoder !== 'function') throw new Error('No WebCodecs VideoEncoder in this browser');
  const { input, track } = await openVideo(file);
  let encoder;
  try {
    const memoryBefore = memorySnapshot();
    const duration = await input.computeDuration();
    const span = Math.min(seconds, duration);
    const width = even(track.displayWidth);
    const height = even(track.displayHeight);
    const config = await pickH264Config(width, height);
    if (!config) throw new Error(`No H.264 encoder for ${width}x${height} on this device`);

    let bytes = 0;
    let failure = null;
    encoder = new VideoEncoder({
      output: (chunk) => {
        bytes += chunk.byteLength;
      },
      error: (error) => {
        failure = error;
      },
    });
    encoder.configure(config);

    onStatus?.(`Re-encoding ${round(span)}s (${config.hardwareAcceleration === 'prefer-hardware' ? 'hardware' : 'software'})…`);
    const sink = new VideoSampleSink(track);
    let frames = 0;
    let lastKey = -Infinity;
    const t0 = now();
    for await (const sample of sink.samples(0, span)) {
      if (failure) {
        sample.close();
        break;
      }
      // keep the encoder's queue short so decoded frames don't pile up in GPU memory
      while (encoder.encodeQueueSize > 4) await new Promise((resolve) => setTimeout(resolve, 1));
      const frame = sample.toVideoFrame();
      const keyFrame = sample.timestamp - lastKey >= 2;
      if (keyFrame) lastKey = sample.timestamp;
      encoder.encode(frame, { keyFrame });
      frame.close();
      sample.close();
      frames += 1;
    }
    await encoder.flush();
    if (failure) throw failure;
    const elapsed = (now() - t0) / 1000;

    return {
      codec: config.codec,
      hardware: config.hardwareAcceleration === 'prefer-hardware',
      size: `${width}x${height}`,
      frames,
      fps: round(frames / elapsed),
      realtime: round(span / elapsed, 2),
      // how long a full export of this clip would take at this speed (captions add a little)
      projectedExportSec: round(duration / (span / elapsed), 0),
      outputMbps: round((bytes * 8) / span / 1e6, 2),
      memoryBeforeMb: memoryBefore,
      memoryAfterMb: memorySnapshot(),
    };
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close();
    input.dispose();
  }
}
