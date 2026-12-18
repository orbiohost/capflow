/*
 * Qualities for a download run on this PC, from yt-dlp's format list: the same choice the
 * server's importer makes (server/importer/framity_importer/fetch.py, keep them in step).
 * Each option carries a yt-dlp format selector, with fallbacks if a format went away meanwhile.
 */
const STEPS = [2160, 1440, 1080, 720, 480, 360, 240];

const shortSide = (f) => (f.width && f.height ? Math.min(f.width, f.height) : f.height || f.width || 0);
const stepOf = (short) => STEPS.find((s) => short >= s * 0.95) || 0;
const hasAudio = (f) => f.acodec && f.acodec !== 'none';
const isVideo = (f) => f.vcodec && f.vcodec !== 'none' && shortSide(f) > 0 && f.ext !== 'mhtml';
const isAudioOnly = (f) => f.vcodec === 'none' && hasAudio(f);

function codec(f) {
  const v = String(f.vcodec || '').toLowerCase();
  if (/^(avc|h264)/.test(v)) return 'H.264';
  if (/^(vp9|vp09)/.test(v)) return 'VP9';
  if (/^(av01|av1)/.test(v)) return 'AV1';
  if (/^(hev|hvc|h265)/.test(v)) return 'HEVC';
  return v.split('.')[0].toUpperCase() || 'video';
}

const sizeOf = (f, duration) => f.filesize || f.filesizeApprox || (f.tbr && duration ? Math.round(((f.tbr * 1000) / 8) * duration) : null);

// tuples compare left to right, like Python's
const cmp = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
};
const best = (list, score) => list.reduce((top, f) => (cmp(score(f), score(top)) > 0 ? f : top));

function pickVideo(candidates, step) {
  return best(candidates, (f) => {
    const h264 = codec(f) === 'H.264';
    return [Number(step <= 1080 ? h264 : ['VP9', 'AV1'].includes(codec(f))), Number(f.ext === 'mp4'), Number(hasAudio(f) && !h264), f.fps || 0, f.tbr || 0];
  });
}

/**
 * [{ id, label, kind, height, sizeBytes, codec, portrait, format, ext }] best first, up to
 * maxQuality (the plan's best). format is the yt-dlp selector, ext the saved file's extension.
 */
export function planOptions(info, maxQuality) {
  const formats = (info.formats || []).filter((f) => f.protocol !== 'mhtml');
  const duration = info.duration;
  const byStep = new Map();
  for (const f of formats) {
    if (!isVideo(f)) continue;
    const step = stepOf(shortSide(f));
    if (step) byStep.set(step, [...(byStep.get(step) || []), f]);
  }
  const audios = formats.filter(isAudioOnly);
  // the original sound rather than YouTube's "DRC" copy (as the importer)
  const audio = audios.length ? best(audios, (f) => [Number(f.ext === 'm4a'), Number(!/drc/i.test(String(f.id || ''))), f.abr || f.tbr || 0]) : null;
  const audioSize = audio ? sizeOf(audio, duration) : null;

  const options = [];
  for (const step of [...byStep.keys()].sort((a, b) => b - a)) {
    if (step > maxQuality) continue;
    const f = pickVideo(byStep.get(step), step);
    let size = sizeOf(f, duration);
    if (size && !hasAudio(f) && audioSize) size += audioSize;
    const format = hasAudio(f) ? `${f.id}` : `${f.id}+${audio ? audio.id : 'ba'}/${f.id}+ba/${f.id}`;
    options.push({
      id: `v${step}`,
      label: step >= 2160 ? '4K' : `${step}p`,
      kind: 'video',
      height: step,
      sizeBytes: size,
      codec: codec(f),
      portrait: Boolean(f.height && f.width && f.height > f.width),
      format,
      ext: 'mp4',
    });
  }
  if (audio || formats.some(hasAudio)) {
    options.push({
      id: 'audio',
      label: 'Sound only',
      kind: 'audio',
      height: 0,
      sizeBytes: audioSize,
      codec: 'M4A',
      format: 'ba[ext=m4a]/ba',
      ext: 'm4a',
    });
  }
  return options;
}

// yt-dlp's error -> a reason the user can act on; first match wins (as the importer's errors.py)
const REASONS = [
  [/drm|protected/, 'This video is copy-protected, so it can’t be downloaded.'],
  [
    /members[- ]only|join this channel|premium|requires payment|purchase|rental/,
    'This video is only for paying members or subscribers. Only free public videos can be downloaded.',
  ],
  [/not a bot|http error 429|too many requests|rate[- ]limit|blocked|forbidden|http error 403/, '{site} refused the download. Wait a while, then try again.'],
  [
    /private|sign in|log ?in|login required|cookies|age[- ]restricted|confirm your age|not available to you|followers/,
    'This video is private or needs a login. Only public videos can be downloaded.',
  ],
  [
    /removed|deleted|no longer available|does not exist|unavailable|not found|http error 404|this content isn.t available/,
    'This video was deleted or isn’t available.',
  ],
  [/live event|is live|premieres in|upcoming/, 'Live streams and premieres can’t be downloaded until they have ended.'],
  [
    /unsupported url|no suitable extractor|no video|playlist/,
    'This link isn’t a single video that can be downloaded. Open the video itself and copy its link.',
  ],
  [/requested format is not available|no video formats/, 'This video has no downloadable versions.'],
  [/no space|disk full|not enough space/, 'There isn’t enough free space where you chose to save it.'],
  [/getaddrinfo|timed out|connection|network|could not reach/, 'The internet connection dropped. Try again.'],
  [/checksum/, 'The download tools didn’t pass their safety check. Try again later.'],
];

export function plainReason(message, siteName = 'The site') {
  const text = String(message || '').toLowerCase();
  const hit = REASONS.find(([pattern]) => pattern.test(text));
  return hit ? hit[1].replace('{site}', siteName) : 'The download failed. Try again, or use “On our servers” instead.';
}
