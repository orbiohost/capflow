/*
 * A long video's light copy, made in pieces of a few seconds, the one under the playhead first. Each
 * piece is used for scrubbing as soon as it is done (pieceAt); at the end they are joined into the
 * one file everything else plays, without encoding again.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, Mp4OutputFormat, Output, VideoSample, VideoSampleSink, VideoSampleSource } from 'mediabunny';

const PIECE_SECONDS = 8;

const ready = new Map(); // media id -> [{ from, to, blob }]
/** The finished piece of a light copy being made that covers source time t, or null. */
export const pieceAt = (mediaId, t) => ready.get(mediaId)?.find((p) => t >= p.from && t < p.to) || null;
export const dropPieces = (mediaId) => ready.delete(mediaId);

const open = (blob) => new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
const stopped = () => new DOMException('Stopped', 'AbortError');

/** Piece boundaries: key frames about PIECE_SECONDS apart. The first piece starts at 0, the last one is open. */
async function cut(track, duration) {
  const packets = new EncodedPacketSink(track);
  const at = [0];
  for (let t = PIECE_SECONDS; t < duration - PIECE_SECONDS / 2; t += PIECE_SECONDS) {
    const key = await packets.getKeyPacket(t, { verifyKeyPackets: false, metadataOnly: true });
    if (key && key.timestamp > at[at.length - 1] + 1) at.push(key.timestamp);
  }
  return at.map((from, i) => ({ from, to: at[i + 1] ?? Infinity }));
}

/** The piece to make next: the one at source time t, then those after it, then those before. */
function pick(pieces, t) {
  const left = pieces.filter((p) => !p.blob);
  if (t == null) return left[0];
  return left.find((p) => t < p.to) || left[left.length - 1];
}

/** focus(): the source time the user is at now, or null. The output's target gets the joined copy. */
export async function makeInPieces({ input, track, mediaId, duration, width, height, encoding, fps, target, fastStart, pause, signal, focus, onProgress }) {
  const pieces = await cut(track, duration);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false });
  let done = 0; // seconds
  for (let n = 0; n < pieces.length; n++) {
    const piece = pick(pieces, focus?.());
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const source = new VideoSampleSource(encoding);
    output.addVideoTrack(source);
    await output.start();
    let slot = -1;
    try {
      for await (const sample of new VideoSampleSink(track).samples(piece.from, piece.to)) {
        try {
          if (signal?.aborted) throw stopped();
          const t = sample.timestamp;
          if (t < piece.from - 1e-6 || t >= piece.to - 1e-6) continue;
          // fewer frames a second than the original: at most one per slot
          if (fps) {
            const s = Math.floor(t * fps + 1e-3);
            if (s === slot) continue;
            slot = s;
          }
          await pause?.();
          if (signal?.aborted) throw stopped();
          sample.draw(ctx, 0, 0, width, height);
          const small = new VideoSample(canvas, { timestamp: t - piece.from, duration: fps ? 1 / fps : sample.duration });
          try {
            await source.add(small);
          } finally {
            small.close();
          }
          onProgress?.(Math.min(0.97, ((done + t - piece.from) / duration) * 0.97));
        } finally {
          sample.close();
        }
      }
      await output.finalize();
    } catch (e) {
      await output.cancel().catch(() => {});
      throw e;
    }
    if (signal?.aborted) throw stopped();
    piece.blob = new Blob([output.target.buffer], { type: 'video/mp4' });
    done += Math.min(duration, piece.to) - piece.from;
    ready.set(mediaId, pieces.filter((p) => p.blob));
  }
  await join({ input, pieces, target, fastStart, signal, pause });
}

async function soundOf(input, signal, pause) {
  if (!(await input.getPrimaryAudioTrack().catch(() => null))) return null;
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const conversion = await Conversion.init({ input, output, trim: { start: 0 }, video: { discard: true }, audio: { codec: 'aac', bitrate: 96_000, forceTranscode: true, ...(pause ? { process: async (sample) => (await pause(), sample) } : {}) }, showWarnings: false });
  if (!conversion.isValid) return null; // sound this browser can't read: the copy goes without
  const stop = () => conversion.cancel().catch(() => {});
  signal?.addEventListener('abort', stop, { once: true });
  try {
    await conversion.execute();
  } finally {
    signal?.removeEventListener('abort', stop);
  }
  return new Blob([output.target.buffer], { type: 'audio/mp4' });
}

const bytesOf = (d) => (d ? new Uint8Array(d.buffer || d, d.byteOffset || 0, d.byteLength) : new Uint8Array());
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

async function join({ input, pieces, target, fastStart, signal, pause }) {
  const sound = await soundOf(input, signal, pause);
  if (signal?.aborted) throw stopped();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart }), target });
  const inputs = [];
  try {
    let audio = null; // { source, sink, packet, meta }
    if (sound) {
      const inp = open(sound);
      inputs.push(inp);
      const track = await inp.getPrimaryAudioTrack();
      const sink = new EncodedPacketSink(track);
      const packet = await sink.getFirstPacket();
      if (packet) audio = { source: new EncodedAudioPacketSource(await track.getCodec()), sink, packet, meta: { decoderConfig: await track.getDecoderConfig() } };
    }
    const addSound = async (until) => {
      while (audio?.packet && audio.packet.timestamp <= until) {
        if (audio.packet.timestamp >= 0) {
          await audio.source.add(audio.packet, audio.meta);
          audio.meta = undefined;
        }
        audio.packet = await audio.sink.getNextPacket(audio.packet);
      }
    };
    let video = null;
    let config = null;
    for (const piece of pieces) {
      const inp = open(piece.blob);
      inputs.push(inp);
      const track = await inp.getPrimaryVideoTrack();
      if (!track) continue; // (nothing in it: a gap in the original)
      const cfg = await track.getDecoderConfig();
      if (!video) {
        video = new EncodedVideoPacketSource(await track.getCodec());
        config = cfg;
        output.addVideoTrack(video);
        if (audio) output.addAudioTrack(audio.source);
        await output.start();
      } else if (!same(bytesOf(cfg.description), bytesOf(config.description))) throw new Error('the pieces do not fit together');
      let meta = piece === pieces[0] || !config.used ? { decoderConfig: config } : undefined;
      config.used = true;
      for await (const packet of new EncodedPacketSink(track).packets()) {
        if (signal?.aborted) throw stopped();
        const timestamp = packet.timestamp + piece.from;
        await addSound(timestamp);
        await video.add(packet.clone({ timestamp }), meta);
        meta = undefined;
      }
      inp.dispose?.();
    }
    if (!video) throw new Error('No video in this file');
    await addSound(Infinity);
    await output.finalize();
  } catch (e) {
    if (output.state === 'started') await output.cancel().catch(() => {});
    throw e;
  } finally {
    for (const inp of inputs) inp.dispose?.();
  }
}
