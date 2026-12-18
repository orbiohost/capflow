/*
 * A small video of the project for the player in an AI chat (MCP preview_video): rendered with the
 * export's own code, always marked as a preview, and sent to the server.
 */
import { api } from '@/lib/api';
import { exportProject, suggestedBitrate } from '../engine/export';
import { unplayableVideos } from '../engine/frames';
import { frameSize } from '../model';
import { isHidden } from './hidden';

const MARK = 'Framity preview';
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

export async function makePreview(id, doc, { preview, from, to }) {
  const url = `/api/studio/projects/${encodeURIComponent(id)}/agent/previews/${encodeURIComponent(preview)}`;
  const cannot = await unplayableVideos(doc);
  if (cannot.length) throw new Error(`${cannot.slice(0, 3).join(', ')} ${cannot.length === 1 ? 'is' : 'are'} in a video format that can't be played ${isHidden() ? "on Framity's server (often HEVC from an iPhone). With the project open in the user's editor it can work" : 'in this browser'}`);
  const full = frameSize(doc.settings);
  // the server draws without a graphics card: smaller and fewer frames, so nobody waits for minutes
  const k = Math.min(1, (isHidden() ? 640 : 960) / Math.max(full.width, full.height));
  const width = even(full.width * k), height = even(full.height * k);
  const fps = Math.min(doc.settings.fps || 30, isHidden() ? 24 : 30);
  const opts = { width, height, fps, from, to, bitrateMbps: Math.max(0.8, suggestedBitrate(width, height, fps) * 1.5), audioKbps: 96, watermark: MARK };
  let told = 0;
  const onProgress = (progress) => {
    if (performance.now() - told < 1500) return;
    told = performance.now();
    api(url, { method: 'POST', body: { progress } }).catch(() => {});
  };
  let blob;
  try {
    blob = await exportProject(doc, { ...opts, format: 'mp4', videoCodec: 'avc' }, onProgress);
  } catch (e) {
    if (!/cannot encode/i.test(e.message)) throw e;
    blob = await exportProject(doc, { ...opts, format: 'webm', videoCodec: 'vp8' }, onProgress);
  }
  const res = await fetch(url, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `could not send the preview (${res.status})`);
  return { ok: true };
}
