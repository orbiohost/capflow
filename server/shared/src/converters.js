function formatSrtTime(seconds) {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const s = Math.floor(totalMs / 1000) % 60;
  const m = Math.floor(totalMs / (1000 * 60)) % 60;
  const h = Math.floor(totalMs / (1000 * 60 * 60));

  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')},${ms.toString().padStart(3, '0')}`;
}

function formatVttTime(seconds) {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const s = Math.floor(totalMs / 1000) % 60;
  const m = Math.floor(totalMs / (1000 * 60)) % 60;
  const h = Math.floor(totalMs / (1000 * 60 * 60));

  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`;
}

export function transcriptToSrt(segments) {
  let srt = '';
  let index = 1;

  for (const seg of segments) {
    if (!seg.text || !seg.text.trim()) continue;
    srt += `${index}\n`;
    srt += `${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n`;
    srt += `${seg.text.trim()}\n\n`;
    index++;
  }

  return srt;
}

export function transcriptToVtt(segments) {
  let vtt = 'WEBVTT\n\n';

  for (const seg of segments) {
    if (!seg.text || !seg.text.trim()) continue;
    vtt += `${formatVttTime(seg.start)} --> ${formatVttTime(seg.end)}\n`;
    vtt += `${seg.text.trim()}\n\n`;
  }

  return vtt;
}

export function transcriptToTxt(segments) {
  return segments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join('\n');
}

export function transcriptToJson(transcript) {
  return JSON.stringify(transcript, null, 2);
}
