/*
 * What only the editor can tell about a finished video (MCP review_video): pictures of it, how loud
 * it is, where it is silent, and files that are missing on this device.
 */
import { audibleClips, detectSilence, prepareMix, renderMix } from '../engine/audio';
import { measureLufs } from '../engine/loudness';
import { db } from '../db';
import { captureFrames } from './capture';

const RATE = 44100;
const CHUNK = 60; // seconds mixed at a time: a whole hour at once would not fit in memory
const SOUND_MS = 20_000; // the assistant is waiting
const round = (n, p = 10) => Math.round(n * p) / p;

async function sound(doc, from, to) {
  if (!audibleClips(doc).length) return { none: true };
  const until = performance.now() + SOUND_MS;
  await prepareMix(doc);
  const parts = [];
  const silent = [];
  let peak = 0, at = from, loudest = from;
  while (at < to - 0.05 && performance.now() < until) {
    const end = Math.min(to, at + CHUNK);
    const mix = await renderMix(doc, at, end, RATE);
    for (let c = 0; c < mix.numberOfChannels; c++) {
      const data = mix.getChannelData(c);
      for (let i = 0; i < data.length; i++) {
        const v = Math.abs(data[i]);
        if (v > peak) {
          peak = v;
          loudest = at + i / RATE;
        }
      }
    }
    parts.push({ lufs: await measureLufs(mix), length: end - at });
    for (const [a, b] of detectSilence(mix, -55, 0.5, 0)) {
      const last = silent[silent.length - 1];
      if (last && at + a - last[1] < 0.1) last[1] = at + b;
      else silent.push([at + a, at + b]);
    }
    at = end;
  }
  const heard = parts.filter((p) => p.lufs > -70);
  const length = heard.reduce((n, p) => n + p.length, 0);
  return {
    ...(heard.length ? { loudness_lufs: round(10 * Math.log10(heard.reduce((n, p) => n + p.length * 10 ** (p.lufs / 10), 0) / length)) } : { all_silent: true }),
    ...(peak > 0 ? { peak_db: round(20 * Math.log10(peak)), peak_at: round(loudest, 100) } : {}),
    silent: silent.filter(([a, b]) => b - a >= 1.5).slice(0, 40).map(([a, b]) => ({ start: round(a, 100), end: round(b, 100) })),
    ...(at < to - 0.05 ? { checked_until: round(at, 100) } : {}),
  };
}

async function missingFiles(doc) {
  const used = new Set(doc.clips.map((c) => c.mediaId).filter(Boolean));
  const out = [];
  for (const m of doc.media) if (used.has(m.id) && !(await db.hasBlob(m.id))) out.push({ media_id: m.id, name: m.name });
  return out;
}

export async function review(doc, { times, from, to, size }) {
  const pictures = await captureFrames(doc, { times, size });
  const heard = await sound(doc, from, to).catch((e) => ({ failed: e.message }));
  return { ...pictures, info: { ...pictures.info, sound: heard, missing_files: await missingFiles(doc) } };
}
