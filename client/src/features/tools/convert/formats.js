/* What the converter can make, and its ready-made settings. Everything here is plain data (convert.js does the work). */

/** kind: what comes out. video / audio: codecs the wrapper takes, the usual one first. */
export const FORMATS = [
  { id: 'mp4', name: 'MP4', kind: 'video', ext: 'mp4', mime: 'video/mp4', video: ['avc', 'hevc', 'av1', 'vp9'], audio: ['aac'], about: 'Plays on every phone, computer and app' },
  { id: 'mov', name: 'MOV', kind: 'video', ext: 'mov', mime: 'video/quicktime', video: ['avc', 'hevc'], audio: ['aac'], about: 'For Final Cut, iMovie and Apple devices' },
  { id: 'webm', name: 'WebM', kind: 'video', ext: 'webm', mime: 'video/webm', video: ['vp9', 'av1', 'vp8'], audio: ['opus'], about: 'Small files for websites' },
  { id: 'mkv', name: 'MKV', kind: 'video', ext: 'mkv', mime: 'video/x-matroska', video: ['avc', 'hevc', 'av1', 'vp9'], audio: ['aac'], about: 'Takes nearly every codec' },
  { id: 'gif', name: 'GIF', kind: 'gif', ext: 'gif', mime: 'image/gif', about: 'A short loop without sound' },
  { id: 'mp3', name: 'MP3', kind: 'audio', ext: 'mp3', mime: 'audio/mpeg', audio: ['mp3'], about: 'Sound that plays everywhere' },
  { id: 'm4a', name: 'M4A', kind: 'audio', ext: 'm4a', mime: 'audio/mp4', audio: ['aac'], about: 'Better sound than MP3 at the same size' },
  { id: 'wav', name: 'WAV', kind: 'audio', ext: 'wav', mime: 'audio/wav', audio: ['pcm-s16'], lossless: true, about: 'No loss, large files, for editing' },
  { id: 'flac', name: 'FLAC', kind: 'audio', ext: 'flac', mime: 'audio/flac', audio: ['flac'], lossless: true, about: 'No loss, about half of WAV' },
  { id: 'ogg', name: 'OGG', kind: 'audio', ext: 'ogg', mime: 'audio/ogg', audio: ['opus'], about: 'Very small, for voice and games' },
  { id: 'jpg', name: 'JPG', kind: 'image', ext: 'jpg', mime: 'image/jpeg', about: 'Photos, opens everywhere' },
  { id: 'png', name: 'PNG', kind: 'image', ext: 'png', mime: 'image/png', about: 'Sharp, keeps see-through parts' },
  { id: 'webp', name: 'WebP', kind: 'image', ext: 'webp', mime: 'image/webp', about: 'Small pictures for websites' },
];
export const formatOf = (id) => FORMATS.find((f) => f.id === id);

/** What a kind of file can become. */
export const TARGETS = {
  video: FORMATS.filter((f) => f.kind !== 'image').map((f) => f.id),
  audio: FORMATS.filter((f) => f.kind === 'audio').map((f) => f.id),
  image: FORMATS.filter((f) => f.kind === 'image').map((f) => f.id),
};

export const CODEC_NAMES = {
  avc: 'H.264', hevc: 'H.265 (HEVC)', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', prores: 'ProRes', mpeg4: 'MPEG-4', mpeg2: 'MPEG-2',
  aac: 'AAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus',
};
export const codecName = (c) => CODEC_NAMES[c] || (String(c || '').startsWith('pcm') ? 'PCM' : c ? String(c).toUpperCase() : 'unknown');

export const DEFAULTS = {
  video: {
    format: 'mp4', codec: 'auto', side: 0, shape: 'keep', fit: 'cover', fps: 0, quality: 'same', targetMb: 16, rotate: 0, flip: false,
    sound: true, soundRate: 0, channels: 0, sampleRate: 0, strip: false, gifSide: 360, gifFps: 12,
  },
  audio: { format: 'mp3', soundRate: 0, channels: 0, sampleRate: 0, strip: false },
  image: { format: 'jpg', longSide: 0, imageQuality: 0.9 },
};

/** Ready-made settings for videos: [id, name, what it is for, what it sets]. */
export const PRESETS = [
  ['everywhere', 'Plays everywhere', 'MP4 with H.264. Copied without loss when it can be', { format: 'mp4' }],
  ['whatsapp', 'WhatsApp', 'MP4 of at most 16 MB', { format: 'mp4', codec: 'avc', quality: 'size', targetMb: 16 }],
  ['reels', 'Reels & Shorts', '9:16, up to 1080 × 1920, 30 fps', { format: 'mp4', codec: 'avc', shape: '9:16', side: 1080, fps: 30, quality: 'high' }],
  ['small', 'Smaller file', '720p, much less to send', { format: 'mp4', codec: 'avc', side: 720, quality: 'small' }],
  ['gif', 'GIF', 'A loop without sound', { format: 'gif' }],
  ['sound', 'Only the sound', 'MP3 from a video', { format: 'mp3' }],
];

export const SHAPES = [['keep', 'Same as original'], ['9:16', '9:16 Reels, Shorts'], ['4:5', '4:5 Instagram post'], ['1:1', '1:1 Square'], ['16:9', '16:9 YouTube'], ['4:3', '4:3'], ['21:9', '21:9 Cinema']];
export const QUALITIES = [['same', 'Same as original'], ['high', 'High'], ['medium', 'Medium'], ['small', 'Small file'], ['size', 'Fit a size in MB']];
