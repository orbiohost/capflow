/*
 * Video frames other than the one on screen, for effects that compare moments (Pixel Motion Blur,
 * Remove Grain, Deflicker). Read in order with a decoder of their own and kept for a while, so
 * going through a clip decodes each frame once.
 *
 *   get(mediaId, t)  -> { frame, wait }: the frame at t (source seconds), or a promise for when it is read
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { getBlob } from '../media';
import { openVideoTrack } from '../videoTrack';

const KEEP = 32; // enough for Deflicker's 12 frames each side
const EPS = 1e-3;

class Reader {
  constructor(mediaId, maxSide) {
    this.frames = []; // { ts, dur, canvas } in time order
    this.at = -1; // where the decoder stands
    this.wanted = [];
    this.opening = this.open(mediaId, maxSide);
  }

  async open(mediaId, maxSide) {
    const blob = await getBlob(mediaId);
    if (!blob) throw new Error('the file is not on this device');
    this.input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await openVideoTrack(this.input);
    if (!track) throw new Error('no picture that can be read');
    const k = Math.min(1, maxSide / Math.max(track.displayWidth, track.displayHeight));
    const even = (x) => Math.max(2, Math.round((x * k) / 2) * 2);
    this.sink = new CanvasSink(track, { width: even(track.displayWidth), height: even(track.displayHeight), fit: 'fill' });
    this.first = await track.getFirstTimestamp();
  }

  find(t) {
    const x = Math.max(t, (this.first ?? 0) + EPS);
    const f = this.frames.find((g) => g.ts <= x + EPS && x < g.ts + g.dur - EPS);
    if (f) return f;
    // past the last frame: the last one
    return this.endAt != null && x >= this.endAt - EPS ? this.last || null : undefined;
  }

  want(t) {
    let job = this.wanted.find((w) => Math.abs(w.t - t) < 1e-4);
    if (!job) {
      job = { t };
      job.done = new Promise((r) => (job.resolve = r));
      this.wanted.push(job);
      this.wanted.sort((a, b) => a.t - b.t);
      this.work();
    }
    return job.done;
  }

  async work() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.opening;
      while (this.wanted.length && !this.closed) {
        const job = this.wanted[0];
        if (this.find(job.t) === undefined) await this.read(Math.max(job.t, this.first));
        this.wanted.splice(this.wanted.indexOf(job), 1);
        job.resolve();
      }
    } catch (e) {
      if (!this.closed) console.warn('[studio] neighbouring frames:', e.message || e);
      this.failed = true;
    }
    this.busy = false;
    if (this.failed || this.closed) for (const j of this.wanted.splice(0)) j.resolve();
  }

  async read(t) {
    if (!this.iter || t < this.at - EPS || t > this.at + 1.5) {
      await this.iter?.return?.();
      this.iter = this.sink.canvases(t)[Symbol.asyncIterator]();
    }
    for (;;) {
      const { value, done } = await this.iter.next();
      if (done || this.closed) {
        this.iter = null;
        if (done) this.endAt = Math.max(this.at, 0);
        return;
      }
      const f = { ts: value.timestamp, dur: Math.max(1e-3, value.duration || 1 / 30), canvas: value.canvas };
      this.at = f.ts + f.dur;
      this.last = f;
      if (!this.frames.some((g) => Math.abs(g.ts - f.ts) < 1e-6)) this.frames.push(f);
      this.frames.sort((a, b) => a.ts - b.ts);
      // the ones furthest from here go first
      while (this.frames.length > KEEP) this.frames.splice(Math.abs(this.frames[0].ts - t) > Math.abs(this.frames.at(-1).ts - t) ? 0 : this.frames.length - 1, 1);
      if (this.at > t + EPS) return;
    }
  }

  close() {
    this.closed = true;
    this.iter?.return?.();
    this.input?.dispose?.();
    this.frames = [];
    for (const j of this.wanted.splice(0)) j.resolve();
  }
}

export class NearFrames {
  constructor(maxSide = 1920) {
    this.maxSide = maxSide;
    this.readers = new Map();
  }

  get(mediaId, t) {
    let r = this.readers.get(mediaId);
    if (!r) {
      // two clips' readers at most: each holds a decoder and its frames
      while (this.readers.size >= 2) {
        const [id, old] = this.readers.entries().next().value;
        old.close();
        this.readers.delete(id);
      }
      this.readers.set(mediaId, (r = new Reader(mediaId, this.maxSide)));
    } else {
      this.readers.delete(mediaId);
      this.readers.set(mediaId, r);
    }
    const f = r.find(t);
    if (f) {
      // read a little ahead, so the next moments are there when they are asked for
      if (r.find(t + 3 * f.dur) === undefined && !r.wanted.length) r.want(t + 3 * f.dur);
      return { frame: f.canvas };
    }
    if (f === null || r.failed) return { frame: null };
    return { frame: null, wait: r.want(t) };
  }

  close() {
    for (const r of this.readers.values()) r.close();
    this.readers.clear();
  }
}
