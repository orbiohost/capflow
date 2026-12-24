/*
 * A video played at another frame rate, or several times over: the same compressed frames with other
 * times, in a file of its own. Nothing is encoded again, so nothing is lost and it is quick. As in
 * After Effects the sound keeps its own speed.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, MkvOutputFormat, Mp4OutputFormat, Output, WebMOutputFormat } from 'mediabunny';
import { openVideoTrack } from './videoTrack';

const MAX_BYTES = 1.5 * 1024 ** 3;

/** stretch: how much longer each frame lasts; loop: how many times it plays. */
export async function conformVideo(blob, { stretch = 1, loop = 1, onProgress } = {}) {
  if (blob.size * loop > MAX_BYTES) throw new Error('That would make a file above 1.5 GB. Use a shorter part or fewer loops');
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  let output = null;
  try {
    const track = await openVideoTrack(input);
    if (!track) throw new Error('No video in this file');
    const sound = await input.getPrimaryAudioTrack().catch(() => null);
    const codec = await track.getCodec(), audioCodec = sound && (await sound.getCodec());
    const formats = [new Mp4OutputFormat({ fastStart: 'in-memory' }), new WebMOutputFormat(), new MkvOutputFormat()];
    // (see-through VP9 is only kept by WebM)
    const alpha = await Promise.resolve(track.canBeTransparent?.()).catch(() => false);
    const takes = (f) => f.getSupportedVideoCodecs().includes(codec) && (!audioCodec || f.getSupportedAudioCodecs().includes(audioCodec));
    const format = (alpha ? [formats[1], formats[2]] : formats).find(takes);
    if (!format) throw new Error('This file’s kind of video can’t be changed this way');
    const target = new BufferTarget();
    output = new Output({ format, target });
    const video = new EncodedVideoPacketSource(codec), audio = audioCodec ? new EncodedAudioPacketSource(audioCodec) : null;
    output.addVideoTrack(video, { rotation: await Promise.resolve(track.rotation ?? 0) });
    if (audio) output.addAudioTrack(audio);
    await output.start();
    const first = Math.min(0, await track.getFirstTimestamp()) || 0;
    const length = await track.computeDuration();
    const each = length * stretch; // one play
    const copy = async (t, source, scale, until) => {
      let meta = { decoderConfig: await t.getDecoderConfig() };
      for (let n = 0; n < loop; n++) {
        for await (const p of new EncodedPacketSink(t).packets()) {
          const at = (p.timestamp - first) * scale;
          if (until && at + p.duration > until + 0.03) continue;
          if (at < 0) continue;
          await source.add(p.clone({ timestamp: n * each + at, duration: p.duration * scale }), meta);
          meta = undefined;
          if (!until) onProgress?.(Math.min(1, (n + p.timestamp / length) / loop));
        }
      }
      source.close();
    };
    // both at once: the file holds them side by side
    await Promise.all([copy(track, video, stretch, 0), audio && copy(sound, audio, 1, each)]);
    await output.finalize();
    return new Blob([target.buffer], { type: format.mimeType });
  } catch (e) {
    if (output?.state === 'started') await output.cancel().catch(() => {});
    throw e;
  } finally {
    input.dispose?.();
  }
}
