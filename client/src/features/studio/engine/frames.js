/*
 * Where video frames come from.
 *  PreviewFrames: one muted <video> per nearby clip for playback, plus exact WebCodecs frames
 *                 while paused / scrubbing. Clips the element can't follow (speed ramps,
 *                 reverse, extreme speeds, frame blending / optical flow) play from a
 *                 decode-ahead FrameStream instead (see retime.js).
 *  ExportFrames:  mediabunny decodes exactly the frames each clip needs, in order (two per
 *                 output frame for interpolated clips).
 * All decoding and interpolation runs on the viewer's device (WebCodecs + WebGL).
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { getBlob, getMediaUrl } from '../media';
import { clipEnd, rateAt, sourceTimeAt } from '../model';
import { decoderOptionsFor, perfProfile } from './perf';
import { FrameStream, composePair, createRetimer, getRetimer, needsStream, retimeMode } from './retime';

/** Every video clip in the document, including those inside compound clips (with timeline offsets). */
export function flattenVideoClips(clips, offset = 0, out = [], path = '', from = -Infinity, to = Infinity) {
  for (const c of clips) {
    if (c.kind === 'video') out.push({ clip: c, offset, key: path + c.id, from, to }); // from..to: when its pre-comp is on screen
    if (c.kind === 'compound' && c.nested) flattenVideoClips(c.nested.clips, offset + c.start - c.in, out, `${path}${c.id}/`, Math.max(from, offset + c.start), Math.min(to, offset + clipEnd(c)));
  }
  return out;
}

const playable = new Map(); // media id -> can this browser decode it (a file never changes)
async function canPlay(mediaId, blob) {
  if (!blob) return false;
  if (!playable.has(mediaId)) {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    playable.set(mediaId, await input.getPrimaryVideoTrack().then((t) => !!t && t.canDecode()).catch(() => false));
    input.dispose?.();
  }
  return playable.get(mediaId);
}

/** Names of the video files used that this browser can't show (HEVC on some computers), or doesn't have. */
export async function unplayableVideos(doc) {
  const out = [];
  for (const id of new Set(flattenVideoClips(doc.clips).map(({ clip }) => clip.mediaId))) {
    const media = doc.media.find((m) => m.id === id);
    if (media && !(await canPlay(id, await getBlob(id)))) out.push(media.name);
  }
  return out;
}

// seek a hair past the frame's start: an exact boundary can round down to the previous frame
const EPS = 0.001;

/**
 * Exact frames for a paused / scrubbed clip, decoded with WebCodecs. Only the newest request is
 * kept, so dragging the playhead never queues up stale decodes.
 */
class FrameDecoder {
  constructor(blob, maxSide, onFail, key = 'm') {
    this.key = key;
    // the longest side this decoder outputs (re-created when the viewer needs more)
    this.decodeSide = maxSide;
    this.want = null;
    this.busy = false;
    this.failed = false;
    this.ready = this.init(blob, maxSide).catch(() => {
      this.failed = true;
      onFail?.();
    });
  }

  async init(blob, maxSide) {
    if (typeof VideoDecoder === 'undefined' || !blob) throw new Error('no decoder');
    this.input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await this.input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('cannot decode');
    const k = Math.min(1, maxSide / Math.max(track.displayWidth, track.displayHeight));
    const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
    this.size = `${even(track.displayWidth)}x${even(track.displayHeight)}`;
    // scrubbing wants each frame as soon as possible: low-latency decode, on the GPU when it can
    const decoderOptions = await decoderOptionsFor(track, { latency: true });
    // the frame (or pair) on screen while the next one is drawn
    this.sink = new CanvasSink(track, { width: even(track.displayWidth), height: even(track.displayHeight), fit: 'fill', poolSize: 4, decoderOptions });
  }

  /** done(canvas, time, pair): pair = { a, b, k, ka, kb } when `pair` is asked for (interpolation). */
  request(time, done, pair = false) {
    this.want = { time, done, pair };
    if (!this.busy) this.pump();
  }

  frameKey(r) {
    return `${this.key}:${this.size}:${r.timestamp.toFixed(5)}`;
  }

  async pump() {
    this.busy = true;
    await this.ready;
    while (this.want && !this.failed && !this.closed) {
      const { time, done, pair } = this.want;
      this.want = null;
      try {
        const r = await this.sink.getCanvas(time + EPS);
        let p = null;
        if (r && pair) {
          // the next frame, to draw the in-between one
          const rb = await this.sink.getCanvas(r.timestamp + Math.max(r.duration, 1e-3) + EPS);
          const ok = rb && rb.timestamp > r.timestamp + 1e-6;
          p = { a: r.canvas, b: ok ? rb.canvas : null, k: ok ? Math.max(0, Math.min(1, (time - r.timestamp) / (rb.timestamp - r.timestamp))) : 0, ka: this.frameKey(r), kb: ok ? this.frameKey(rb) : null };
        }
        if (r && !this.closed) done(r.canvas, time, p);
      } catch {
        this.failed = true;
        this.onFail?.();
      }
    }
    this.busy = false;
  }

  get idle() {
    return !this.busy && !this.want;
  }

  close() {
    this.closed = true;
    this.input?.dispose?.();
  }
}

export class PreviewFrames {
  constructor(onFrame) {
    this.els = new Map(); // key -> { el, mediaId, proxy, still, stillTime, dec, broken }
    this.onFrame = onFrame;
    this.keyOf = new WeakMap();
    this.playing = false;
    this.maxSide = Math.min(1920, perfProfile().previewMax);
    // paused exact frames from the original file even when the element plays a proxy
    this.originalsWhenPaused = true;
    this.lastResize = 0;
  }

  /** The viewer changed size a lot (full screen, another monitor): rebuild decoders that are too small, soon. */
  refreshSizes() {
    this.lastResize = performance.now();
    this.sizeCheckAt = this.lastResize + 250;
    clearTimeout(this.sizeTimer);
    this.sizeTimer = setTimeout(() => this.onFrame?.(), 270);
  }

  /** Decoders / streams decoding smaller than the view needs (more than 1.25x): close them so they are made again. */
  dropSmall() {
    const need = this.maxSide;
    for (const e of this.els.values()) {
      if (e.dec && !e.dec.pending && e.dec.decodeSide && need > e.dec.decodeSide * 1.25 && e.dec.idle) {
        // keep the current frame on screen while the sharper one decodes
        e.dec.close();
        e.dec = null;
        e.stillTime = -1;
        e.reqTime = null;
      }
      if (e.stream && e.stream.decodeSide && need > e.stream.decodeSide * 1.25 && !this.playing) {
        e.stream.close();
        e.stream = null;
      }
    }
  }

  /** Whether a frame on screen right now comes from a proxy file (for the viewer's badge). */
  showingProxy() {
    for (const e of this.els.values()) {
      if (!e.proxy) continue;
      // paused with an exact frame from the original: not a proxy
      if (!this.playing && e.dec && !e.dec.pending && !e.dec.proxy && e.still && e.stillTime >= 0) continue;
      return true;
    }
    return false;
  }

  /**
   * What to draw for a clip. While playing: the <video> itself. Paused, or while the element is
   * seeking / loading: the last good frame we hold for it, so the preview never flashes black or
   * jumps to an old frame between frames.
   */
  frame(clip) {
    const e = this.els.get(this.keyOf.get(clip) || clip.id);
    if (!e) return null;
    const live = !e.broken && e.el.readyState >= 2 && e.el.videoWidth && !e.el.seeking;
    if (this.playing && e.live && live) return e.el;
    // streamed / interpolated frames (a closed bitmap has no size: fall back to the held frame)
    if (e.pair && e.pair.a.width) {
      const out = composePair(getRetimer(), e.pair, e.mode, this.playing && e.streaming);
      if (out?.width) return out;
    }
    if (e.still) return e.still;
    return live ? e.el : null;
  }

  /** Copy what a clip shows now into its own canvas (before its frame source changes). */
  hold(e, clip) {
    const src = clip ? this.frame(clip) : e.still;
    e.pair = null;
    if (!src || src === e.el) return;
    const w = src.videoWidth || src.width, h = src.videoHeight || src.height;
    if (!w || !h) return;
    let c = e.snap;
    if (!c || c === src) c = e.snap = document.createElement('canvas');
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    try {
      c.getContext('2d').drawImage(src, 0, 0, w, h);
      e.still = c;
    } catch {}
  }

  streamFor(e, clip) {
    const reverse = !!clip.reverse;
    if (e.stream && e.stream.reverse !== reverse) {
      e.stream.close();
      e.stream = null;
    }
    if (!e.stream && !e.streamPending) {
      e.streamPending = true;
      const key = e.proxy ? `${e.mediaId}:proxy` : e.mediaId;
      getBlob(key).then((blob) => {
        e.streamPending = false;
        if (e.released) return;
        e.stream = new FrameStream(blob, { maxSide: this.maxSide, reverse, key, onFrame: () => this.onFrame?.() });
        e.stream.decodeSide = this.maxSide;
        this.onFrame?.();
      });
    }
    return e.stream && !e.stream.failed ? e.stream : null;
  }

  /** Keep a copy of the element's current frame as the clip's held frame. */
  grab(e) {
    const el = e.el;
    if (e.broken || el.readyState < 2 || !el.videoWidth || el.seeking) return;
    const k = Math.min(1, this.maxSide / Math.max(el.videoWidth, el.videoHeight));
    const w = Math.max(2, Math.round(el.videoWidth * k)), h = Math.max(2, Math.round(el.videoHeight * k));
    let c = e.snap;
    if (!c) c = e.snap = document.createElement('canvas');
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    try {
      c.getContext('2d').drawImage(el, 0, 0, w, h);
      e.still = c;
      e.stillTime = el.currentTime;
    } catch {}
  }

  async ensure(key, mediaId, proxy) {
    let e = this.els.get(key);
    if (e && e.mediaId === mediaId && e.proxy === proxy) return e;
    // keep the old frame on screen until the new source has one
    const keep = e?.still;
    if (e) this.release(key);
    const el = document.createElement('video');
    el.muted = true;
    el.playsInline = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    e = { el, mediaId, proxy, still: keep || null, stillTime: -1, dec: null, broken: false, stream: null, pair: null, mode: null };
    this.els.set(key, e);
    const url = await getMediaUrl(mediaId, proxy);
    if (this.els.get(key) !== e) return e;
    if (!url) {
      e.broken = true;
      return e;
    }
    el.src = url;
    const notify = () => {
      // without an exact decoder the element's own frame is the best we have
      if (el.paused && (!e.dec || e.dec.failed)) this.grab(e);
      this.onFrame?.();
    };
    el.addEventListener('loadeddata', notify);
    el.addEventListener('seeked', notify);
    // a codec <video> can't play (HEVC / ProRes in some browsers): fall back to decoded frames
    el.addEventListener('error', () => {
      e.broken = true;
      this.onFrame?.();
    });
    return e;
  }

  decoderFor(e, media) {
    // paused at Full: decode the original even when playback uses the proxy (unless the browser
    // can't decode the original at all)
    const proxy = e.proxy && !(this.originalsWhenPaused && media?.playable !== false && !e.origFailed);
    if (e.dec && !e.dec.pending && e.dec.proxy !== proxy) {
      e.dec.close();
      e.dec = null;
    }
    if (!e.dec) {
      // stand-in while the file is read; the element shows frames meanwhile
      const stand = { pending: true, failed: false, idle: true, proxy, close() {} };
      e.dec = stand;
      const key = proxy ? `${e.mediaId}:proxy` : e.mediaId;
      getBlob(key).then((blob) => {
        if (e.released || e.dec !== stand) return;
        if (!blob && !proxy && e.proxy) {
          // the original isn't on this device: stay on the proxy
          e.origFailed = true;
          e.dec = null;
          this.onFrame?.();
          return;
        }
        const dec = new FrameDecoder(blob, this.maxSide, () => {
          if (!proxy && e.proxy && e.dec === dec) {
            e.origFailed = true;
            e.dec = null;
          }
          this.onFrame?.();
        }, key);
        dec.proxy = proxy;
        e.dec = dec;
        // a new (sharper / original) decoder: decode the frame on screen again
        e.stillTime = -1;
        e.reqTime = null;
        e.dec.onFail = () => this.onFrame?.();
        this.onFrame?.();
      });
    }
    return e.dec;
  }

  release(key) {
    const e = this.els.get(key);
    if (!e) return;
    e.released = true;
    e.el.pause();
    e.el.removeAttribute('src');
    e.el.load();
    e.dec?.close();
    e.stream?.close();
    this.els.delete(key);
  }

  /** Keep elements near the playhead loaded, playing or parked on the right frame. */
  sync(doc, t, playing, proxies) {
    this.playing = playing;
    // after a resize settles (or whenever the view outgrows the decoders), decode bigger
    if (this.sizeCheckAt && performance.now() >= this.sizeCheckAt) this.sizeCheckAt = 0;
    if (!this.sizeCheckAt) this.dropSmall();
    const items = flattenVideoClips(doc.clips);
    const wanted = new Set();
    for (const { clip, offset, key, from, to } of items) {
      if (t < from - 2 || t > to + 3.5) continue;
      const start = clip.start + offset;
      const end = clipEnd(clip) + offset;
      const lead = clip.transitionIn?.duration || 0;
      // a transition aligned to start at the cut plays the end of this clip up to 3s past its end
      if (t < start - 1.5 - lead || t > end + 3.5) continue;
      const media = doc.media.find((m) => m.id === clip.mediaId);
      if (!media) continue;
      wanted.add(key);
      this.keyOf.set(clip, key);
      // a file the browser can't play itself always previews from its proxy once there is one
      const useProxy = media.proxy === 'ready' && (proxies || media.playable === false);
      const e = this.els.get(key);
      if (!e || e.mediaId !== clip.mediaId || e.proxy !== useProxy) {
        this.ensure(key, clip.mediaId, useProxy);
        continue;
      }
      const el = e.el;
      const srcEnd = (el.duration || media.duration) - 0.001;
      const active = t >= start - lead && t < end + lead;
      // a clip that isn't on screen yet waits on its first frame (or its last one after it ends),
      // instead of chasing the playhead and being caught mid-seek at the cut
      const local = active ? Math.max(-clip.in, Math.min(clip.duration + 1, t - start)) : t < start ? Math.max(-clip.in, -lead) : clip.duration;
      const target = Math.max(0, Math.min(srcEnd, sourceTimeAt(clip, local)));
      const rate = rateAt(clip, Math.max(0, Math.min(clip.duration, local)));
      const mode = retimeMode(clip);
      e.mode = mode;
      if (!mode && e.pair && !e.streaming) e.pair = null;

      // ramps, reverse, extreme speeds and interpolation: decoded frames, buffered ahead
      const stream = needsStream(clip) ? this.streamFor(e, clip) : null;
      if (!stream && e.stream) {
        e.stream.close();
        e.stream = null;
      }
      if (stream && playing && active) {
        if (!el.paused) el.pause();
        e.live = false;
        e.parked = null;
        stream.update(target, clip.reverse ? -rate : rate);
        const p = stream.pairAt(target);
        if (p) {
          e.pair = p;
          e.streaming = true;
        }
        continue;
      }
      if (e.streaming) {
        // leaving the stream: keep its last frame on screen until the exact one is decoded
        e.streaming = false;
        this.hold(e, clip);
        e.stillTime = -1;
        e.reqTime = null;
      }
      // a clip coming up while playing starts decoding before its cut; paused, once the playhead settles
      if (stream && playing) stream.update(target, clip.reverse ? -rate : rate);
      else if (stream && active) stream.prime(target);

      const canPlay = playing && active && !e.broken && !clip.reverse && !clip.freeze && rate >= 0.0625 && rate <= 16;
      e.live = canPlay;

      if (canPlay) {
        if (el.readyState < 1) continue;
        const drift = el.currentTime - target;
        e.parked = null;
        // (play() takes a moment to start: don't re-seek while it does)
        if (Math.abs(drift) > 0.5 || (el.paused && !e.starting && Math.abs(drift) > 0.08)) {
          // hold the frame we have while the element jumps
          this.grab(e);
          el.currentTime = target + EPS;
        }
        // small drift: speed up / slow down a little instead of seeking, so the picture stays smooth
        // and in step with the playhead (and the sound)
        const nudge = Math.abs(drift) > 0.03 ? Math.max(-0.15, Math.min(0.15, -drift * 1.5)) : 0;
        const want = rate * (1 + nudge);
        if (Math.abs(el.playbackRate - want) > 0.005) el.playbackRate = want;
        if (el.paused && !e.starting) {
          e.starting = true;
          el.play().catch(() => {}).finally(() => (e.starting = false));
        }
        continue;
      }

      if (!el.paused) {
        el.pause();
        this.grab(e);
      }
      // the exact frame comes from the decoder; the element follows once it's done, so it is
      // parked on the right spot when playback starts
      const dec = active ? this.decoderFor(e, media) : null;
      const exact = dec && !dec.failed && !dec.pending;
      const wantPair = !!mode;
      if (exact && (Math.abs(e.stillTime - target) > 1e-4 || e.stillPair !== wantPair) && (e.reqTime !== target || e.reqPair !== wantPair)) {
        e.reqTime = target;
        e.reqPair = wantPair;
        dec.request(target, (canvas, time, pair) => {
          e.still = canvas;
          e.stillTime = time;
          e.stillPair = wantPair;
          e.pair = wantPair && pair ? pair : null;
          if (e.reqTime === time) e.reqTime = null;
          this.onFrame?.();
        }, wantPair);
      }
      if (el.readyState < 1 || el.seeking) continue;
      // no exact decoder (old browser, odd codec): the element's frame is what we show
      if (!exact && el.readyState >= 2 && Math.abs(e.stillTime - el.currentTime) > 1e-4) this.grab(e);
      if ((exact && !dec.idle) || e.parked === target) continue;
      e.parked = target;
      el.currentTime = target + EPS;
    }
    for (const key of [...this.els.keys()]) if (!wanted.has(key)) this.release(key);
  }

  pauseAll() {
    this.playing = false;
    for (const e of this.els.values()) {
      if (!e.el.paused) {
        e.el.pause();
        this.grab(e);
      }
    }
  }

  /** A media file arrived on the device: drop the elements that gave up on it, so they load it now. */
  retry(mediaId) {
    let any = false;
    for (const [key, e] of [...this.els]) {
      if (e.mediaId !== mediaId || !(e.broken || e.dec?.failed || !e.el.src)) continue;
      this.release(key);
      any = true;
    }
    return any;
  }

  destroy() {
    clearTimeout(this.sizeTimer);
    for (const key of [...this.els.keys()]) this.release(key);
  }
}

/**
 * Export frames. For each video clip the list of source timestamps for every output frame is
 * known up front, so each clip gets one in-order decode stream.
 */
export class ExportFrames {
  /** lenient: leave out files that are missing or can't be decoded here, instead of failing. */
  constructor({ lenient = false } = {}) {
    this.lenient = lenient;
    this.streams = new Map(); // key -> { clip, iter, indices, times, pos, canvas, mode, pair }
    this.inputs = [];
    this.current = new Map(); // clip -> canvas (or frame pair) for this frame
    this.retimer = null;
  }

  /** frameTimes: output frame times (seconds). maxSize: longest side we ever need. */
  async init(doc, frameTimes, maxSize) {
    const items = flattenVideoClips(doc.clips);
    for (const { clip, offset, key, from, to } of items) {
      const start = clip.start + offset;
      const lead = clip.transitionIn?.duration || 0;
      const media = doc.media.find((m) => m.id === clip.mediaId);
      if (!media) continue;
      const indices = [];
      const times = [];
      frameTimes.forEach((ft, i) => {
        // transitions need a little of the clip before its start / after its end
        if (ft >= start - lead && ft < clipEnd(clip) + offset + 3.5 && ft >= from - 2 && ft < to + 3.5) {
          const local = Math.max(-clip.in, ft - start);
          indices.push(i);
          times.push(Math.max(0, Math.min(media.duration - 0.001, sourceTimeAt(clip, Math.min(local, clip.duration + 3.5)) + EPS)));
        }
      });
      if (!indices.length) continue;
      const blob = await getBlob(clip.mediaId);
      if (this.lenient && !(await canPlay(clip.mediaId, blob))) continue;
      const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      this.inputs.push(input);
      const track = await input.getPrimaryVideoTrack();
      if (!track) continue;
      const big = Math.max(track.displayWidth, track.displayHeight);
      const k = Math.min(1, maxSize / big);
      // (the browser already decodes on the GPU when it can; no hints that could fail an export)
      const sink = new CanvasSink(track, { width: Math.round(track.displayWidth * k / 2) * 2 || 2, height: Math.round(track.displayHeight * k / 2) * 2 || 2, fit: 'fill' });
      const mode = retimeMode(clip);
      let wanted = times;
      if (mode) {
        // each output frame needs the source frame at its time and the one after
        const stats = await track.computePacketStats(90).catch(() => null);
        const step = 1 / Math.max(1, stats?.averagePacketRate || 30);
        wanted = times.flatMap((t) => [t, Math.min(media.duration - 0.001, t + step)]);
        if (!this.retimer || this.retimer.lost) this.retimer = createRetimer();
      }
      const iter = sink.canvasesAtTimestamps(wanted)[Symbol.asyncIterator]();
      this.streams.set(key, { key, clip, iter, indices, times, pos: 0, canvas: null, mode, pair: null });
    }
  }

  /** Advance every stream to output frame `index`. */
  async prepare(index) {
    for (const s of this.streams.values()) {
      while (s.pos < s.indices.length && s.indices[s.pos] <= index) {
        const { value } = await s.iter.next();
        if (s.mode) {
          const { value: next } = await s.iter.next();
          if (value) {
            const ok = next && next.timestamp > value.timestamp + 1e-6;
            const t = s.times[s.pos];
            s.pair = {
              a: value.canvas, b: ok ? next.canvas : null,
              k: ok ? Math.max(0, Math.min(1, (t - value.timestamp) / (next.timestamp - value.timestamp))) : 0,
              ka: `${s.key}:${value.timestamp}`, kb: ok ? `${s.key}:${next.timestamp}` : null,
            };
          }
        } else if (value) s.canvas = value.canvas;
        s.pos++;
      }
      // keyed by the clip object: copies of a compound clip share nested clip ids
      const here = s.pos > 0 && s.indices[s.pos - 1] === index;
      this.current.set(s.clip, here ? (s.mode ? { pair: s.pair, mode: s.mode } : s.canvas) : null);
    }
  }

  frame(clip) {
    const f = this.current.get(clip);
    if (f && f.pair !== undefined) return f.pair ? composePair(this.retimer, f.pair, f.mode) : null;
    return f || null;
  }

  destroy() {
    for (const s of this.streams.values()) s.iter.return?.();
    for (const input of this.inputs) input.dispose?.();
    this.streams.clear();
  }
}
