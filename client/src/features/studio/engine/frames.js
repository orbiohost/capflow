/*
 * Where video frames come from.
 *  PreviewFrames: one muted <video> per nearby clip for playback, plus exact WebCodecs frames
 *                 while paused / scrubbing (see scrub.js). Clips the element can't follow (speed ramps,
 *                 reverse, extreme speeds, frame blending / optical flow) play from a
 *                 decode-ahead FrameStream instead (see retime.js).
 *  ExportFrames:  mediabunny decodes exactly the frames each clip needs, in order (two per
 *                 output frame for interpolated clips).
 * All decoding and interpolation runs on the viewer's device (WebCodecs + WebGL).
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { getBlob, getMediaUrl, playsMisread } from '../media';
import { pieceAt } from '../proxyPieces';
import { openVideoTrack } from '../videoTrack';
import { NearFrames } from './nearFrames';
import { clipEnd, rateAt, sourceTimeAt } from '../model';
import { withEssentials } from '../advanced/essentials';
import { perfProfile } from './perf';
import { FrameStream, composePair, createRetimer, getRetimer, needsStream, retimeMode } from './retime';
import { FrameDecoder, onHeldFrames } from './scrub';

/** Every video clip in the document, including those inside compound clips (with timeline offsets). */
export function flattenVideoClips(clips, offset = 0, out = [], path = '', from = -Infinity, to = Infinity, depth = 0) {
  // deeper than the compositor draws (a loop of pre-comp hooks can't run away)
  if (depth > 6) return out;
  for (const c of clips) {
    if (c.kind === 'video') out.push({ clip: c, offset, key: path + c.id, from, to }); // from..to: when its pre-comp is on screen
    // a pre-comp's layers as it draws them: with its hooks' media (the same objects the compositor asks for)
    if (c.kind === 'compound' && c.nested) flattenVideoClips(withEssentials(c), offset + c.start - c.in, out, `${path}${c.id}/`, Math.max(from, offset + c.start), Math.min(to, offset + clipEnd(c)), depth + 1);
  }
  return out;
}

// how long before its first frame a clip's file is opened (seconds)
const PREPARE = { low: 3, medium: 2, high: 1.5, ultra: 1.5 };

const playable = new Map(); // media id -> can this browser decode it (a file never changes)
async function canPlay(mediaId, blob) {
  if (!blob) return false;
  if (!playable.has(mediaId)) {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    playable.set(mediaId, await openVideoTrack(input).then((t) => !!t && t.canDecode()).catch(() => false));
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

const lateListeners = new Set();
/** fn(mediaId) when a video can't be decoded as fast as it plays (from its original file). */
export function onVideoLate(fn) {
  lateListeners.add(fn);
  return () => lateListeners.delete(fn);
}

// seek a hair past the frame's start: an exact boundary can round down to the previous frame
const EPS = 0.001;

/** Source time of the very frame a <video> shows (currentTime runs on between frames), or null. */
function frameTimeOf(el) {
  if (typeof VideoFrame === 'undefined') return null;
  try {
    const f = new VideoFrame(el);
    const at = f.timestamp / 1e6;
    f.close();
    // (browsers that stamp it with something else)
    return Math.abs(at - el.currentTime) < 0.5 ? at : null;
  } catch {
    return null;
  }
}

export class PreviewFrames {
  constructor(onFrame) {
    this.els = new Map(); // key -> { el, mediaId, proxy, still, stillTime, shownAt, dec, broken }
    this.onFrame = onFrame;
    this.keyOf = new WeakMap();
    this.playing = false;
    this.maxSide = Math.min(1920, perfProfile().previewMax);
    // paused exact frames from the original file even when the element plays a proxy
    this.originalsWhenPaused = true;
    this.scrubbing = false; // the playhead moves while paused: no <video> work until it rests
    this.loose = false; // ... and keeps moving: quick, near frames are fine
    this.offHeld = onHeldFrames(() => {
      const out = [];
      for (const e of this.els.values()) out.push(e.still, e.pair?.a, e.pair?.b);
      return out;
    });
    this.around = new NearFrames(this.maxSide);
    this.lastResize = 0;
    this.seekMs = 150; // how long a seek takes on this device (running average)
    this.startMs = 40; // and a parked video's play() until it moves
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
      if (e.alt && e.alt.decodeSide && need > e.alt.decodeSide * 1.25) {
        e.alt.close();
        e.alt = null;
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
      if (!e.proxy || !e.active) continue; // (clips waiting near the playhead aren't on screen)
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
    if (this.playing && e.live && live) {
      if (this.noting) e.drawnAt = frameTimeOf(e.el);
      return e.el;
    }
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
      e.stillTime = e.shownAt = el.currentTime;
    } catch {}
  }

  /** The clip's entry, with a new <video> when its file changed. The video loads now, or in `load` later. */
  ensure(key, mediaId, proxy) {
    let e = this.els.get(key);
    if (e && e.mediaId === mediaId && e.proxy === proxy) return e;
    // keep the old frame on screen until the new source has one
    const keep = e?.still;
    const keepAt = e?.mediaId === mediaId ? e.shownAt : null;
    if (e) this.release(key);
    const el = document.createElement('video');
    el.muted = true;
    el.playsInline = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    e = { el, mediaId, proxy, still: keep || null, stillTime: -1, shownAt: keepAt ?? null, dec: null, broken: false, stream: null, pair: null, mode: null };
    this.els.set(key, e);
    const notify = () => {
      // without an exact decoder the element's own frame is the best we have
      if (el.paused && (!e.dec || e.dec.failed)) this.grab(e);
      this.onFrame?.();
    };
    el.addEventListener('loadeddata', notify);
    el.addEventListener('seeked', () => {
      if (e.seekAt) this.seekMs += (Math.min(1000, performance.now() - e.seekAt) - this.seekMs) * 0.3;
      e.seekAt = 0;
      notify();
    });
    // a codec <video> can't play (HEVC / ProRes in some browsers): fall back to decoded frames
    el.addEventListener('error', () => {
      e.broken = true;
      this.onFrame?.();
    });
    return e;
  }

  /** Open the clip's <video>. Not while scrubbing: the frames come from the decoder, and opening takes a while. */
  load(e) {
    if (e.loaded) return;
    e.loaded = true;
    getMediaUrl(e.mediaId, e.proxy).then((url) => {
      if (e.released) return;
      e.misread = playsMisread(e.mediaId, e.proxy);
      if (url) e.el.src = url;
      else {
        e.broken = true;
        this.onFrame?.();
      }
    });
  }

  /** Scrubbed onto a clip whose first picture is still being decoded (the frame before stays up meanwhile). */
  waiting() {
    for (const e of this.els.values()) {
      if (e.active && !e.still && !e.pair && e.dec && !e.dec.failed && !(e.el.readyState >= 2 && !e.el.seeking)) return true;
    }
    return false;
  }

  /** Paused: a clip on screen doesn't have its exact frame yet. */
  settling() {
    for (const e of this.els.values()) {
      if (e.active && e.dec && !e.dec.failed && (e.dec.pending || e.reqTime != null || !(e.stillTime >= 0))) return true;
    }
    return false;
  }

  /** Which file the paused frame at source time t comes from: { key, proxy, offset, blob }. */
  sourceOf(e, media, t) {
    const bad = (key) => e.bad?.has(key);
    const light = `${e.mediaId}:proxy`;
    const useOriginal = media?.playable !== false && !bad(e.mediaId);
    // paused at Full: decode the original even when playback uses the proxy (unless the browser
    // can't decode the original at all)
    if (this.originalsWhenPaused && useOriginal) return { key: e.mediaId, proxy: false, offset: 0 };
    // scrubbing: the light copy answers faster, also when playback doesn't use it
    if ((e.proxy || (this.scrubbing && media?.proxy === 'ready')) && !bad(light)) return { key: light, proxy: true, offset: 0 };
    // ... or the part of it that is done
    const piece = this.scrubbing || !useOriginal ? pieceAt(e.mediaId, t) : null;
    if (piece) {
      const key = `${e.mediaId}:piece:${piece.from}`;
      if (!bad(key)) return { key, proxy: true, offset: piece.from, blob: piece.blob };
    }
    return { key: e.mediaId, proxy: false, offset: 0 };
  }

  decoderFor(e, media, t) {
    const src = this.sourceOf(e, media, t);
    // scrubbing shows the proxy and the original follows when the playhead rests: keep both open
    if (e.dec && e.dec.srcKey !== src.key) {
      const other = e.alt?.srcKey === src.key ? e.alt : null;
      if (e.alt && !other) e.alt.close();
      e.alt = e.dec.pending ? null : e.dec;
      e.dec = other;
      e.stillTime = -1;
      e.reqTime = null;
    }
    if (!e.dec) {
      const give = (blob) => {
        const dec = new FrameDecoder(blob, this.maxSide, () => {
          // can't be read: another file of this clip, if there is one
          if (src.key !== e.mediaId || e.proxy) (e.bad ||= new Set()).add(src.key);
          if (e.bad?.has(src.key) && !(e.bad.has(e.mediaId) && e.bad.has(`${e.mediaId}:proxy`))) {
            if (e.dec === dec) e.dec = null;
            if (e.alt === dec) e.alt = null;
            dec.close();
          }
          this.onFrame?.();
        }, src.key, src.offset);
        dec.proxy = src.proxy;
        dec.srcKey = src.key;
        // the <video> follows once the decoder is done (see the end of sync)
        dec.onIdle = () => !this.scrubbing && this.onFrame?.();
        e.dec = dec;
        // a new (sharper / original) decoder: decode the frame on screen again
        e.stillTime = -1;
        e.reqTime = null;
      };
      if (src.blob) {
        give(src.blob);
        return e.dec;
      }
      // stand-in while the file is read; the element shows frames meanwhile
      const stand = { pending: true, failed: false, idle: true, proxy: src.proxy, srcKey: src.key, close() {} };
      e.dec = stand;
      getBlob(src.key).then((blob) => {
        if (e.released || e.dec !== stand) return;
        if (!blob && (src.proxy || e.proxy)) {
          // not on this device: use the other one
          (e.bad ||= new Set()).add(src.key);
          e.dec = null;
        } else give(blob);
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
    e.alt?.close();
    e.stream?.close();
    this.els.delete(key);
  }

  /**
   * Keep a playing <video> on its newest frame by itself. It isn't on the page, so otherwise the
   * browser only moves it on when asked for its picture: asking which frame it shows (noteDrawn)
   * would then change the one drawn a moment later.
   */
  follow(e) {
    if (e.following || !e.el.requestVideoFrameCallback) return;
    e.following = true;
    const next = () => {
      e.following = false;
      if (this.playing && e.live && !e.released && !e.el.paused) this.follow(e);
    };
    e.el.requestVideoFrameCallback(next);
  }

  /** Start a video, and learn how long that takes here. */
  start(e) {
    const t0 = performance.now();
    e.starting = true;
    e.el.play().then(() => (this.startMs += (Math.min(400, performance.now() - t0) - this.startMs) * 0.3)).catch(() => {}).finally(() => (e.starting = false));
  }

  /** Playback keeps skipping though drawing is quick: big files playing from the original are the likely cause. */
  blameOriginals() {
    for (const e of this.els.values()) {
      if (e.live && !e.proxy && e.el.videoWidth * e.el.videoHeight > 1920 * 1088) for (const fn of lateListeners) fn(e.mediaId);
    }
  }

  /** A video on screen is being decoded slower than it plays. */
  get late() {
    for (const e of this.els.values()) if (e.live && e.watch?.bad >= 2) return true;
    return false;
  }

  /** The playhead jumped or the edit changed: videos may seek right away again. */
  jumped() {
    for (const e of this.els.values()) e.nextSeek = e.lateSeeks = 0;
  }

  /**
   * Is a playing video's decoder behind? Compares the frames it showed with the ones that went by,
   * over about two seconds; twice in a row means the device can't take this file.
   */
  watchDecoder(e, media, rate) {
    const q = e.el.getVideoPlaybackQuality?.();
    if (!q) return;
    const now = performance.now();
    const w = e.watch;
    const shown = q.totalVideoFrames - q.droppedVideoFrames;
    if (!w || now - w.last > 400) return void (e.watch = { at: now, last: now, shown, bad: 0 });
    w.last = now;
    if (now - w.at < 2000) return;
    const want = Math.min(media.fps || 30, e.proxy ? 30 : 60) * Math.min(rate, 2) * ((now - w.at) / 1000);
    w.bad = shown - w.shown < want * 0.7 ? w.bad + 1 : 0;
    w.at = now;
    w.shown = shown;
    if (w.bad >= 2 && !e.proxy) for (const fn of lateListeners) fn(e.mediaId);
  }

  /** Keep elements near the playhead loaded, playing or parked on the right frame. */
  sync(doc, t, playing, proxies, clock = true) {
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
      // (a slow device needs longer to open the next file before its cut)
      if (t < start - PREPARE[perfProfile().tier] - lead || t > end + 3.5) continue;
      const media = doc.media.find((m) => m.id === clip.mediaId);
      if (!media) continue;
      wanted.add(key);
      this.keyOf.set(clip, key);
      // a file the browser can't play itself always previews from its proxy once there is one
      const useProxy = media.proxy === 'ready' && (proxies || media.playable === false);
      let e = this.els.get(key);
      // a light copy that got ready while its clip plays well takes over at the next pause: swapping
      // files under a moving picture would freeze it for a moment
      const keepPlaying = playing && e?.live && e.active && !e.broken && !(e.watch?.bad >= 2);
      if (!e || e.mediaId !== clip.mediaId || (e.proxy !== useProxy && !keepPlaying)) e = this.ensure(key, clip.mediaId, useProxy);
      if (!e.loaded && (!this.scrubbing || e.dec?.failed)) this.load(e);
      const el = e.el;
      const srcEnd = (el.duration || media.duration) - 0.001;
      const active = t >= start - lead && t < end + lead;
      e.active = active;
      e.clip = clip;
      e.start = start;
      e.fps = media.fps || 30;
      // a clip that isn't on screen yet waits on its first frame (or its last one after it ends),
      // instead of chasing the playhead and being caught mid-seek at the cut
      const local = active ? Math.max(-clip.in, Math.min(clip.duration + 1, t - start)) : t < start ? Math.max(-clip.in, -lead) : clip.duration;
      const target = Math.max(0, Math.min(srcEnd, sourceTimeAt(clip, local)));
      const rate = rateAt(clip, Math.max(0, Math.min(clip.duration, local)));
      const mode = retimeMode(clip);
      e.mode = mode;
      if (!mode && e.pair && !e.streaming) e.pair = null;

      // ramps, reverse, extreme speeds and interpolation, and files a <video> shows in the wrong
      // colours: decoded frames, buffered ahead
      const stream = needsStream(clip) || (e.misread && !clip.freeze) ? this.streamFor(e, clip) : null;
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
          e.shownAt = target;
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
        // the sound isn't running yet: a video that set off now would be ahead of it
        if (!clock && Math.abs(drift) < 0.3) {
          if (!el.paused && drift > 0.12) el.pause();
          if (el.paused) continue;
        }
        e.parked = null;
        // a seek freezes the picture while it lasts, so a device that can't keep up must not seek
        // again and again: each late jump makes the next one wait longer (up to 6 s), and jumps aim
        // ahead by what a seek takes here. A start that is a little late is caught up by speed.
        // (play() takes a moment to start: don't re-seek while it does)
        const now = performance.now();
        const behind = -drift / Math.max(0.25, rate);
        const start0 = el.paused && !e.starting && (behind > 0.3 || behind < -0.08);
        if (!el.seeking && (start0 || (Math.abs(drift) > 0.5 && now >= (e.nextSeek || 0)))) {
          // hold the frame we have while the element jumps
          this.grab(e);
          if (!start0 && behind > 0) {
            e.lateSeeks = (e.lateSeeks || 0) + 1;
            e.nextSeek = now + Math.min(6000, 1500 * 2 ** (e.lateSeeks - 1));
          }
          e.seekAt = now;
          el.currentTime = Math.min(srcEnd, target + EPS + (start0 ? 0 : rate * Math.min(0.5, this.seekMs / 1000)));
        }
        this.follow(e);
        this.watchDecoder(e, media, rate);
        // small drift: speed up / slow down a little instead of seeking, so the picture stays smooth
        // and in step with the playhead (and the sound)
        // (in steps, and only until it is back in step: every change of speed can cost a frame)
        e.nudging = Math.abs(drift) > (e.nudging ? 0.015 : 0.045);
        const nudge = e.nudging ? Math.max(-0.15, Math.min(0.25, Math.sign(-drift) * Math.ceil(Math.abs(drift) * 30) * 0.05)) : 0;
        const want = rate * (1 + nudge);
        if (Math.abs(el.playbackRate - want) > 0.005) el.playbackRate = want;
        if (el.paused && !e.starting) this.start(e);
        continue;
      }

      // a moment before its cut: start the parked video, so it is already moving when it shows
      if (playing && !active && t < start && !lead && !stream && !e.broken && !clip.reverse && !clip.freeze && rate >= 0.0625 && rate <= 16 && e.parked === target && !el.seeking && el.readyState >= 3 && start - t <= this.startMs / 1000) {
        if (el.paused && !e.starting) this.start(e);
        continue;
      }

      if (!el.paused) {
        el.pause();
        this.grab(e);
      }
      // the exact frame comes from the decoder; the element follows once it's done, so it is
      // parked on the right spot when playback starts
      // (scrubbing towards a cut: the clip behind it opens now, not when it shows)
      const near = this.scrubbing && (t < start ? start - lead - t : t - end - lead) < 1;
      const dec = active || near ? this.decoderFor(e, media, target) : null;
      const exact = dec && !dec.failed && !dec.pending;
      const wantPair = !!mode;
      const loose = this.loose;
      const right = Math.abs(e.stillTime - target) <= 1e-4 && e.stillPair === wantPair && (loose || !e.stillSoft);
      const asked = e.reqTime === target && e.reqPair === wantPair && (loose || !e.reqLoose);
      if (exact && !right && !asked) {
        e.reqTime = target;
        e.reqPair = wantPair;
        e.reqLoose = loose;
        // the source time of the picture up now (nothing held: the element's own frame shows)
        const shown = e.still || e.pair ? e.shownAt : !e.broken && el.readyState >= 2 && !el.seeking ? el.currentTime : null;
        dec.request(target, (canvas, time, pair, how) => {
          if (e.dec !== dec) return; // the proxy's answer after the original took over (or the other way round)
          e.still = canvas;
          e.shownAt = how?.at ?? time;
          if (how?.part) {
            // a frame near it, until the right one is there
            e.stillTime = -1;
            e.pair = null;
            this.onFrame?.();
            return;
          }
          e.stillTime = time;
          e.stillSoft = !!how?.soft || (loose && wantPair);
          e.stillPair = wantPair;
          e.pair = wantPair && pair ? pair : null;
          if (e.reqTime === time) e.reqTime = null;
          this.onFrame?.();
        }, wantPair, loose, shown);
      }
      if (el.readyState < 1 || el.seeking) continue;
      // no exact decoder (old browser, odd codec): the element's frame is what we show
      if (!exact && el.readyState >= 2 && Math.abs(e.stillTime - el.currentTime) > 1e-4) this.grab(e);
      if ((exact && (!dec.idle || this.scrubbing)) || e.parked === target) continue;
      e.parked = target;
      el.currentTime = target + EPS;
    }
    for (const key of [...this.els.keys()]) if (!wanted.has(key)) this.release(key);
  }

  pauseAll() {
    this.playing = false;
    this.jumped();
    for (const e of this.els.values()) {
      e.watch = null;
      e.pausedAt = e.streaming ? e.drawnAt ?? null : null;
      if (!e.el.paused) {
        e.el.pause();
        // (the frame drawn last: the video may have moved on to the next one since)
        const at = e.drawnAt ?? frameTimeOf(e.el) ?? Math.floor(e.el.currentTime * (e.fps || 30) + 1e-3) / (e.fps || 30);
        const before = e.still;
        e.still = null;
        this.grab(e);
        // (nothing to copy while it seeks: the picture held before stays)
        if (e.still) e.pausedAt = at;
        else e.still = before;
      }
    }
  }

  /** Playing: the preview is about to be drawn. Remember which frame of each video goes in (see frame()). */
  noteDrawn() {
    this.noting = true;
    // (blended / interpolated pictures lie between two frames: nothing to match)
    for (const e of this.els.values()) e.drawnAt = e.streaming && e.pair && !e.mode ? e.pair.at : null;
  }

  /**
   * Just paused at `time`: the timeline frame (its number) whose exact picture is the one on screen.
   * A playing <video> runs up to a few frames beside the clock, so the playhead's own frame can be
   * another one, and the picture would jump to it. With several videos: the frame right for most.
   */
  frameUp(time, fps) {
    const here = Math.floor(time * fps + 1e-6);
    const up = [];
    for (const e of this.els.values()) if (e.active && e.clip && e.pausedAt != null) up.push(e);
    if (!up.length) return here;
    const fits = (i) => up.filter((e) => {
      const local = i / fps - e.start;
      if (local < 0 || local >= e.clip.duration) return false;
      const src = sourceTimeAt(e.clip, local) + EPS;
      return src >= e.pausedAt && src < e.pausedAt + 1 / e.fps;
    }).length;
    let best = here, most = fits(here);
    for (let d = 1; d <= fps / 2 && most < up.length; d++) {
      for (const i of [here - d, here + d]) {
        const n = i >= 0 ? fits(i) : 0;
        if (n > most) (best = i), (most = n);
      }
    }
    if (most) return best;
    // sped up, the video also shows frames that no timeline frame has: the nearest that one does
    const off = (i) => Math.min(...up.map((e) => {
      const local = i / fps - e.start;
      return local < 0 || local >= e.clip.duration ? Infinity : Math.abs(sourceTimeAt(e.clip, local) - e.pausedAt);
    }));
    for (let d = 1; d <= fps / 2; d++) for (const i of [here - d, here + d]) if (i >= 0 && off(i) < off(best) - 1e-6) best = i;
    return best;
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

  /** The clip's frame at another moment (source seconds): { frame, wait? }, see nearFrames.js. */
  near(clip, t) {
    return this.around.get(clip.mediaId, t);
  }

  destroy() {
    this.around.close();
    clearTimeout(this.sizeTimer);
    this.offHeld();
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
    this.around = new NearFrames();
    this.inputs = [];
    this.current = new Map(); // clip -> canvas (or frame pair) for this frame
    this.retimer = null;
  }

  /** frameTimes: output frame times (seconds). maxSize: longest side we ever need. */
  async init(doc, frameTimes, maxSize) {
    this.around.maxSide = maxSize;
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
      const track = await openVideoTrack(input);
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
        if (!this.retimer || this.retimer.lost) {
          this.retimer = createRetimer();
          // the WebGPU shaders built first, so every exported frame uses the same engine
          await this.retimer?.prepare?.();
        }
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

  near(clip, t) {
    return this.around.get(clip.mediaId, t);
  }

  destroy() {
    this.around.close();
    for (const s of this.streams.values()) s.iter.return?.();
    for (const input of this.inputs) input.dispose?.();
    this.streams.clear();
    this.retimer?.dispose?.();
    this.retimer = null;
  }
}
