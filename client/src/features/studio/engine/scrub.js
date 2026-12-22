/*
 * Exact frames for a paused or scrubbed clip, decoded with WebCodecs.
 *
 * Every clip has a FrameDecoder (its own newest request); clips of the same file share one
 * FileFrames: one open file, one video decoder and the frames shown lately. So dragging over many
 * cuts of one video never opens it again, and dragging back over a spot costs nothing.
 *
 * While the playhead is being dragged ("loose" requests) a picture now beats the right picture later:
 * on files where a frame is expensive (4K with a key frame a second) the nearest frame we have, then
 * the key frame, show first, and the frames decoded on the way to the right one are kept.
 *
 * The video decoder is driven directly rather than through mediabunny's sinks: on Android those copy
 * every decoded frame and wait for the copy (a workaround for https://issues.chromium.org/issues/579043455,
 * where a frame's memory is overwritten by later ones). Here only a frame that is kept is copied, and
 * the same wait is done for it alone.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, EncodedPacketSink, Input, VideoSample } from 'mediabunny';
import { openVideoTrack } from '../videoTrack';
import { decoderOptionsFor, perfProfile } from './perf';

// seek a hair past the frame's start: an exact boundary can round down to the previous frame
const EPS = 0.001;
// at rest (paused, a step) with a picture this near already up (microseconds): it stays until the exact one is there
const NEAR_ENOUGH = 1e6;
const LOOK_AHEAD = 0.6; // seconds decoded past the playhead while it is dragged forward
const MB = 1024 * 1024;
// looking a frame up: from the file's index, without reading the frame itself
const INFO = { verifyKeyPackets: false, metadataOnly: true };

const isAndroid = () => typeof navigator !== 'undefined' && /Android/.test(navigator.userAgent);
/** Longest side of frames shown while dragging, and how far apart (seconds) frames on the way are kept. */
const looseSide = () => (perfProfile().mobile ? 720 : 1280);
const keepEvery = () => (perfProfile().mobile ? 1 / 12 : 1 / 30);

// ---- frames kept, over all files ---------------------------------------------------------------

const kept = new Set(); // entries, least recently used first
let keptBytes = 0;
const viewers = new Set();
/** fn() -> the canvases on screen now: those are never freed. */
export function onHeldFrames(fn) {
  viewers.add(fn);
  return () => viewers.delete(fn);
}

function budget() {
  const { mobile, tier } = perfProfile();
  return (mobile ? (tier === 'low' ? 32 : 72) : tier === 'low' ? 96 : 256) * MB;
}

function drop(entry, held) {
  if (!kept.delete(entry)) return;
  keptBytes -= entry.bytes;
  if (entry.file.frames.get(entry.us) === entry) entry.file.frames.delete(entry.us);
  // give the memory back now, not when the garbage collector gets to it
  if (!held.has(entry.canvas)) entry.canvas.width = entry.canvas.height = 0;
}

const heldNow = () => new Set([...viewers].flatMap((fn) => fn()));

function keep(entry) {
  const old = entry.file.frames.get(entry.us);
  entry.file.frames.set(entry.us, entry);
  kept.add(entry);
  keptBytes += entry.bytes;
  if (!old && keptBytes <= budget()) return;
  const held = heldNow().add(entry.canvas);
  if (old) drop(old, held);
  for (const e of kept) {
    if (keptBytes <= budget()) break;
    if (e !== entry) drop(e, held);
  }
}

// ---- one file ----------------------------------------------------------------------------------

const files = new Map(); // key -> FileFrames
const openFiles = new Set(); // those with a video decoder, least recently used first

class FileFrames {
  constructor(key, blob) {
    this.key = key;
    this.blob = blob;
    this.clients = new Set();
    this.frames = new Map(); // microseconds -> { canvas, us, side, bytes }
    this.msPerFrame = 0;
    this.ready = this.init(blob).catch(() => this.fail());
  }

  static open(key, blob) {
    let f = files.get(key);
    if (!f || f.blob !== blob || f.failed || f.closed) {
      f = new FileFrames(key, blob);
      files.set(key, f);
    }
    clearTimeout(f.closeTimer);
    return f;
  }

  async init(blob) {
    if (typeof VideoDecoder === 'undefined' || !blob) throw new Error('no decoder');
    this.input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await openVideoTrack(this.input);
    if (!track || !(await track.canDecode())) throw new Error('cannot decode');
    this.track = track;
    this.width = track.displayWidth;
    this.height = track.displayHeight;
    this.options = await decoderOptionsFor(track, { latency: true });
    const config = await track.getDecoderConfig().catch(() => null);
    // codecs the browser itself has no decoder for (ProRes) go through mediabunny's sink
    this.native = !!config && (await VideoDecoder.isConfigSupported({ ...config, ...this.options }).then((r) => r.supported).catch(() => false));
    if (!this.native) return;
    this.config = { ...config, ...this.options };
    this.rotation = await track.getRotation();
    this.flip = await track.getFlip();
    this.packets = new EncodedPacketSink(track);
    const stats = await track.computePacketStats(60).catch(() => null);
    this.fps = stats?.averagePacketRate || 30;
    // a first guess, measured from then on
    this.msPerFrame = ((this.width * this.height) / (3840 * 2160)) * (perfProfile().mobile ? 3 : 1.5);
  }

  fail() {
    this.failed = true;
    for (const c of [...this.clients]) c.onFail?.();
  }

  release(client) {
    this.clients.delete(client);
    // soon wanted again when the playhead is dragged over cuts of the same file
    if (!this.clients.size) this.closeTimer = setTimeout(() => this.close(), 4000);
  }

  close() {
    if (this.clients.size || this.closed) return;
    this.closed = true;
    if (files.get(this.key) === this) files.delete(this.key);
    this.closeDecoder();
    const held = heldNow();
    for (const e of [...this.frames.values()]) drop(e, held);
    this.input?.dispose?.();
  }

  closeDecoder() {
    clearTimeout(this.idleTimer);
    this.at = this.job = null;
    openFiles.delete(this);
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
  }

  async pump() {
    if (this.busy) return;
    this.busy = true;
    clearTimeout(this.idleTimer);
    await this.ready;
    while (!this.failed && !this.closed) {
      let client = null;
      for (const c of this.clients) if (c.want) { client = c; break; }
      if (!client) break;
      // clips sharing the file take turns
      this.clients.delete(client);
      this.clients.add(client);
      const want = client.want;
      client.want = null;
      client.serving = true;
      try {
        await (this.native ? this.serve(client, want) : this.serveSink(client, want));
      } catch (e) {
        if (this.closed) break;
        this.closeDecoder();
        if (this.native) {
          console.warn('[studio] frame decoder: using the fallback', e);
          this.native = false;
          client.want ||= want;
        } else this.fail();
      } finally {
        client.serving = false;
        if (!client.want && !client.closed) client.onIdle?.();
      }
    }
    this.busy = false;
    // phones have few hardware decoders: don't sit on one
    this.idleTimer = setTimeout(() => !this.busy && this.closeDecoder(), perfProfile().mobile ? 3000 : 15000);
  }

  nearest(us) {
    let best = null;
    for (const e of this.frames.values()) if (!best || Math.abs(e.us - us) < Math.abs(best.us - us)) best = e;
    return best;
  }

  /** Give a clip a frame that isn't the one asked for, if it is nearer to it than what it shows. */
  standIn(client, want, entry) {
    if (client.closed || (client.shown != null && Math.abs(entry.us - want.us) >= Math.abs(client.shown - want.us))) return;
    client.shown = entry.us;
    want.done(entry.canvas, want.time, null, { part: true, at: entry.us / 1e6 });
  }

  give(client, want, entry, pair = null) {
    if (client.closed) return;
    kept.delete(entry);
    kept.add(entry); // (used just now)
    client.shown = entry.us;
    want.done(entry.canvas, want.time, pair, { at: entry.us / 1e6, soft: entry.side < Math.min(client.side, Math.max(this.width, this.height)) / 1.25 || Math.abs(entry.us - want.us) > 600 });
  }

  async packetAt(time) {
    return (await this.packets.getPacket(time + EPS, INFO)) || (await this.packets.getFirstPacket(INFO));
  }

  async serve(client, want) {
    const { loose, pair } = want;
    const full = Math.min(client.side, Math.max(this.width, this.height));
    const target = await this.packetAt(want.time);
    if (!target) throw new Error('no frames');
    want.us = target.microsecondTimestamp;
    const side = loose ? Math.min(full, looseSide()) : full;
    const enough = (e) => e && e.side >= side / 1.25;
    const have = this.frames.get(want.us);
    if (enough(have) && !pair) return this.give(client, want, have);

    const key = (await this.packets.getKeyPacket(target.timestamp + EPS, INFO)) || target;
    const costFrom = (t) => Math.max(1, (target.timestamp - t) * this.fps) * this.msPerFrame;
    const slow = costFrom(key.timestamp) > 25;
    // (the decoder may already stand just before it)
    const cost = this.canContinue(key, target) ? costFrom(this.at.packet.timestamp) : costFrom(key.timestamp);
    // (a click far into a group of frames takes as long as a drag: show something on the way there too)
    // (but never on pausing: the picture is already right to the eye, and going back to the key frame
    // and forward again looks like the video playing by itself)
    const settled = !loose && client.shown != null && Math.abs(client.shown - want.us) < NEAR_ENOUGH;
    want.rough = loose || (cost > 150 && !settled);
    if (want.rough && slow) {
      const near = this.nearest(want.us);
      if (near && Math.abs(near.us - want.us) < 1.5e6) this.standIn(client, want, near);
      if (loose && near && Math.abs(near.us - want.us) <= keepEvery() * 0.75e6) return this.give(client, want, near);
      const keyUs = key.microsecondTimestamp;
      if (cost > 40 && !this.frames.has(keyUs) && (client.shown == null || Math.abs(keyUs - want.us) < Math.abs(client.shown - want.us))) {
        const e = await this.decode(client, { us: keyUs, side, want: null }, key, key);
        if (e) this.standIn(client, want, e);
        if (client.want) return; // the playhead moved on
      }
    }
    const entry = await this.decode(client, { us: want.us, side, want, keep: slow, slow, ahead: loose && slow && client.toward > 0 ? LOOK_AHEAD : 0 }, key, target);
    if (!entry) return; // a newer request took over
    if (!pair || loose) return;
    // the next frame, to draw the in-between one
    const after = await this.packetAt(target.timestamp + Math.max(target.duration, 1e-3));
    let b = null;
    if (after && after.microsecondTimestamp > want.us) {
      b = this.frames.get(after.microsecondTimestamp);
      if (!enough(b)) b = await this.decode(client, { us: after.microsecondTimestamp, side, want: null }, (await this.packets.getKeyPacket(after.timestamp + EPS, INFO)) || after, after);
    }
    const name = (e) => `${this.key}:${e.side}:${e.us}`;
    this.give(client, want, entry, {
      a: entry.canvas, b: b?.canvas || null,
      k: b ? Math.max(0, Math.min(1, (want.time * 1e6 - entry.us) / (b.us - entry.us))) : 0,
      ka: name(entry), kb: b ? name(b) : null,
    });
  }

  /** The decoder is open in this group of frames, before the one wanted: no need to start from the key frame. */
  canContinue(key, target) {
    return !!this.at && this.at.key === key.sequenceNumber && target.sequenceNumber > this.at.packet.sequenceNumber && this.decoder?.state === 'configured';
  }

  openDecoder() {
    openFiles.delete(this);
    openFiles.add(this);
    // a device has only a few hardware decoders, and playback needs some of them
    const max = perfProfile().mobile ? 2 : 4;
    for (const f of openFiles) {
      if (openFiles.size <= max) break;
      if (f !== this && !f.busy) f.closeDecoder();
    }
    if (this.decoder && this.decoder.state !== 'closed') {
      if (this.decoder.state === 'unconfigured') this.decoder.configure(this.config);
      return this.decoder;
    }
    this.decoder = new VideoDecoder({
      output: (frame) => (this.job ? this.output(frame, this.job) : frame.close()),
      error: (e) => {
        this.error = e;
        this.wake?.();
      },
    });
    this.error = null;
    this.decoder.configure(this.config);
    return this.decoder;
  }

  /** Copy a decoded frame into a canvas of its own, turned upright. Closes the frame. */
  paint(frame, side) {
    const k = Math.min(1, side / Math.max(this.width, this.height));
    const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
    const canvas = document.createElement('canvas');
    canvas.width = even(this.width);
    canvas.height = even(this.height);
    const ctx = canvas.getContext('2d', { alpha: false });
    const us = frame.timestamp;
    const sample = new VideoSample(frame, { rotation: this.rotation, flip: this.flip });
    sample.draw(ctx, 0, 0, canvas.width, canvas.height);
    // Android: the copy has to be finished before the decoder reuses the frame's memory
    if (isAndroid()) ctx.getImageData(0, 0, 1, 1);
    sample.close();
    const entry = { file: this, canvas, us, side: Math.round(Math.max(this.width, this.height) * k), bytes: canvas.width * canvas.height * 4 };
    keep(entry);
    return entry;
  }

  output(frame, job) {
    const us = frame.timestamp;
    const hit = Math.abs(us - job.us) <= 600;
    // (far from the frame wanted, a picture now and then is enough to see it coming)
    const every = us < job.us - 1.5e6 ? 0.4 : keepEvery() * 0.9;
    if (!hit && (!job.keep || us - job.lastKept < every * 1e6 || this.frames.has(us))) return frame.close();
    let entry;
    try {
      entry = this.paint(frame, hit ? job.side : Math.min(job.side, looseSide()));
    } catch (e) {
      this.error = e;
      return;
    }
    job.lastKept = us;
    if (hit) {
      job.entry = entry;
      if (job.want) this.give(job.client, job.want, entry);
    } else if (job.want && (job.want.loose || job.want.rough) && !job.entry && us < job.us) this.standIn(job.client, job.want, entry);
  }

  /**
   * Decode from `key` to `target` (`job.ahead` seconds further when the drag heads there, and the
   * decoder stays open at that point). Resolves to the kept frame, or null when a newer request made
   * this one pointless.
   */
  async decode(client, job, key, target) {
    const decoder = this.openDecoder();
    let packet;
    if (this.canContinue(key, target)) packet = await this.packets.getNextPacket(this.at.packet);
    else {
      packet = await this.packets.getPacket(key.timestamp + EPS / 10);
      if (packet?.sequenceNumber !== key.sequenceNumber) throw new Error('key frame not found');
    }
    this.at = null;
    Object.assign(job, { client, entry: null, lastKept: -Infinity });
    this.job = job;
    const t0 = performance.now();
    const gone = () => this.closed || client.closed;
    let n = 0, late = 0, last = null, reached = false;
    while (packet) {
      if (reached && (!job.ahead || packet.type === 'key' || packet.timestamp > target.timestamp + job.ahead)) break;
      decoder.decode(packet.toEncodedVideoChunk());
      last = packet;
      n++;
      if (packet.sequenceNumber >= target.sequenceNumber) reached = true;
      while (decoder.decodeQueueSize > 8 && !this.error && !gone()) await this.settle(decoder, 50);
      if (this.error) throw this.error;
      const newer = job.slow && client.want;
      if (gone()) {
        this.drop();
        return null;
      }
      if (newer) {
        const next = job.keep && (newer.loose || !newer.pair) && newer.time >= key.timestamp ? await this.packetAt(newer.time) : null;
        const from = next && (await this.packets.getKeyPacket(next.timestamp + EPS, INFO));
        if (!next || from?.sequenceNumber !== key.sequenceNumber) {
          // elsewhere in the file: quicker from its own key frame. Nearly there? Show this one first
          if (client.shown !== job.us && (reached || (target.timestamp - packet.timestamp) * this.fps * this.msPerFrame < 40)) {
            job.slow = false;
            job.ahead = 0;
            packet = await this.packets.getNextPacket(packet);
            continue;
          }
          this.drop();
          return null;
        }
        newer.us = next.microsecondTimestamp;
        if (next.sequenceNumber > packet.sequenceNumber) {
          // further along the way this is going: go there instead
          if (client.want === newer) client.want = null;
          target = next;
          reached = false;
          Object.assign(job, { us: newer.us, want: newer, entry: null });
          if (!newer.loose) {
            job.ahead = 0;
            job.side = Math.min(client.side, Math.max(this.width, this.height));
          }
        } else if (newer.loose && client.toward > 0) {
          // just passed: it is among the frames kept, or about to come out
          const near = this.nearest(newer.us);
          if (near && Math.abs(near.us - newer.us) <= keepEvery() * 0.75e6) {
            if (client.want === newer) client.want = null;
            target = next;
            reached = true;
            late = 0;
            job.ahead ||= LOOK_AHEAD;
            Object.assign(job, { us: newer.us, want: newer, entry: near });
            this.give(client, newer, near);
          } else if (++late > 12) break;
        } else break;
      }
      packet = await this.packets.getNextPacket(packet);
    }
    if (n > 3) this.msPerFrame += ((performance.now() - t0) / n - this.msPerFrame) * 0.3;
    if (job.ahead && last) {
      // fed well past it: it comes out by itself, and the next one can go on from here
      for (let i = 0; i < 20 && !job.entry && !client.want && !this.error && !gone(); i++) await this.settle(decoder, 5);
      if (job.entry || client.want) {
        this.at = { key: key.sequenceNumber, packet: last };
        const { entry } = job;
        job.want = null; // what still comes out is kept, not shown
        return entry;
      }
    }
    await decoder.flush();
    this.job = null;
    if (this.error) throw this.error;
    if (!job.entry && !client.want && !gone()) throw new Error('the frame did not come out');
    return job.entry;
  }

  /** Wait until the decoder took a frame from its queue, at most `ms`. */
  settle(decoder, ms) {
    return new Promise((r) => {
      const t = setTimeout(r, ms);
      this.wake = () => (clearTimeout(t), r());
      decoder.addEventListener('dequeue', this.wake, { once: true });
    });
  }

  /** Forget everything the decoder is still working on. */
  drop() {
    this.at = this.job = null;
    if (this.decoder?.state === 'configured') this.decoder.reset();
  }

  async serveSink(client, { time, done, pair }) {
    const full = Math.min(client.side, Math.max(this.width, this.height));
    if (!this.sink || this.sinkSide < full / 1.25) {
      const k = full / Math.max(this.width, this.height);
      const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
      this.sinkSide = full;
      // (no canvas pool: several clips can hold frames of this file)
      this.sink = new CanvasSink(this.track, { width: even(this.width), height: even(this.height), fit: 'fill', decoderOptions: this.options });
    }
    const name = (r) => `${this.key}:${this.sinkSide}:${r.timestamp.toFixed(5)}`;
    const r = await this.sink.getCanvas(time + EPS);
    let p = null;
    if (r && pair) {
      const rb = await this.sink.getCanvas(r.timestamp + Math.max(r.duration, 1e-3) + EPS);
      const ok = rb && rb.timestamp > r.timestamp + 1e-6;
      p = { a: r.canvas, b: ok ? rb.canvas : null, k: ok ? Math.max(0, Math.min(1, (time - r.timestamp) / (rb.timestamp - r.timestamp))) : 0, ka: name(r), kb: ok ? name(rb) : null };
    }
    if (r && !client.closed) done(r.canvas, time, p, { at: r.timestamp });
  }
}

// ---- one clip ----------------------------------------------------------------------------------

/** A clip's view of a file. Only its newest request counts, so dragging never queues up stale decodes. */
export class FrameDecoder {
  /** offset: where the file starts in the clip's media (pieces of a light copy). */
  constructor(blob, side, onFail, key, offset = 0) {
    this.decodeSide = this.side = side;
    this.offset = offset;
    this.onFail = onFail;
    this.want = null;
    this.serving = false;
    this.shown = null; // microseconds in the file of the picture on screen
    this.toward = 0; // which way the requests move
    this.file = FileFrames.open(key, blob);
    this.file.clients.add(this);
    if (this.file.failed) queueMicrotask(() => this.onFail?.());
  }

  get failed() {
    return !!this.file.failed;
  }

  get idle() {
    return !this.want && !this.serving;
  }

  /**
   * done(canvas, time, pair, { part, soft, at }). at: the source time of the frame given. pair = { a, b, k, ka, kb } when asked for (interpolation).
   * part: a stand-in, the frame is still coming. soft: near enough while dragging, not the exact one.
   * shown: source time of the picture on screen now, whoever drew it (the <video>, the light copy),
   * or null. Stand-ins have to be nearer than that.
   */
  request(time, done, pair = false, loose = false, shown = null) {
    this.shown = shown == null ? null : Math.round((shown - this.offset) * 1e6);
    const at = Math.max(0, time - this.offset);
    if (this.last != null && at !== this.last) this.toward = at > this.last ? 1 : -1;
    this.last = at;
    this.want = { time: at, done: (canvas, _, p, how) => done(canvas, time, p, { ...how, at: how.at + this.offset }), pair, loose };
    this.file.pump();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.want = null;
    this.file.release(this);
  }
}
