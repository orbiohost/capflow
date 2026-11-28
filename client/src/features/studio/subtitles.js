/*
 * Subtitles: SRT / VTT import and export, and auto captions / translation through the CapFlow
 * speech engine (the clip is uploaded like a normal CapFlow project; needs a signed-in account).
 */
import { api } from '@/lib/api';
import { dashboardApi } from '@/features/dashboard/api';
import { uid } from './model';

const toSeconds = (ts) => {
  const m = ts.trim().replace(',', '.').match(/(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  return (Number(m[1]) || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
};

const stamp = (s, sep) => {
  const ms = Math.round(Math.max(0, s) * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}${sep}${String(ms % 1000).padStart(3, '0')}`;
};

/** Parse SRT or WebVTT text into subtitle entries. */
export function parseSubtitles(text) {
  const body = text.replace(/^﻿/, '').replace(/\r/g, '');
  const blocks = body.split(/\n{2,}/);
  const out = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const [a, b] = lines[timeIdx].split('-->');
    const textLines = lines.slice(timeIdx + 1).map((l) => l.replace(/<[^>]+>/g, '').trim());
    const t = textLines.join('\n').trim();
    if (!t) continue;
    out.push({ id: uid('s_'), start: toSeconds(a), end: toSeconds(b.split(/\s+/).filter(Boolean)[0] || b), text: t, words: [] });
  }
  return out.sort((x, y) => x.start - y.start);
}

export function toSrt(subs) {
  return subs.map((s, i) => `${i + 1}\n${stamp(s.start, ',')} --> ${stamp(s.end, ',')}\n${s.text}\n`).join('\n');
}

export function toVtt(subs) {
  return `WEBVTT\n\n${subs.map((s) => `${stamp(s.start, '.')} --> ${stamp(s.end, '.')}\n${s.text}\n`).join('\n')}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BUSY = ['queued', 'extracting', 'transcribing', 'translating', 'uploading'];

async function waitForTranscript(projectId, onProgress, signal) {
  for (let i = 0; i < 1800; i++) {
    if (signal?.aborted) throw new Error('Cancelled');
    const { project } = await api(`/api/projects/${projectId}`);
    if (project.status === 'error') throw new Error(project.error || 'Transcription failed');
    if (!BUSY.includes(project.status) && project.transcript) {
      return JSON.parse(project.transcript).segments || [];
    }
    onProgress?.(project.status, project.progress);
    await sleep(2000);
  }
  throw new Error('Transcription timed out');
}

/**
 * Transcribe a media blob with the CapFlow engine. Returns { projectId, segments } in source time.
 * language: 'auto' | 'hi' | 'en' | ...; writing: 'native' | 'roman' | 'english'.
 */
export async function transcribeBlob(blob, name, { language = 'auto', writing = 'native', engine = 'studio' }, onProgress, signal) {
  const file = blob instanceof File ? blob : new File([blob], name.replace(/\.[^.]+$/, '') + '.mp4', { type: blob.type || 'video/mp4' });
  const project = await dashboardApi.uploadVideo(
    file,
    `Studio captions: ${name}`.slice(0, 120),
    { spoken: language, writing },
    engine,
    (p) => onProgress?.(p.phase, p.fraction),
  );
  const segments = await waitForTranscript(project.id, onProgress, signal);
  return { projectId: project.id, segments };
}

/** Default filler words (editable in the panel; real words like "like" are left out on purpose). */
export const FILLER_WORDS = ['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'hmm', 'mm', 'ah', 'ahh', 'uh-huh'];
