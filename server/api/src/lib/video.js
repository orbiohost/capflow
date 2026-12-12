// Everything FFmpeg (the worker) opens. Keep in step with client/src/features/studio/formats.js.
export const VIDEO_EXTENSIONS = [
  '.mp4', '.m4v', '.mov', '.qt', '.webm', '.mkv', '.avi', '.3gp', '.3g2',
  '.ts', '.mts', '.m2ts', '.mpg', '.mpeg', '.ogv', '.wmv', '.flv', '.f4v', '.mxf', '.vob',
];

/** How many leading bytes looksLikeVideo wants (MPEG-TS needs two 188 / 192-byte packets). */
export const SNIFF_BYTES = 200;

// Top-level QuickTime / ISO-BMFF atoms a file may start with. iPhone and camera MOVs open with
// "ftyp", but QuickTime Player, Final Cut and older cameras often write "wide", "skip", "pnot",
// "junk" or "uuid" first, and fragmented MP4 screen recordings can start with "moof" / "styp".
const BMFF_FIRST_ATOMS = new Set(['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot', 'junk', 'uuid', 'PICT', 'pict', 'styp', 'sidx', 'moof', 'prfl', 'meta']);

// Check the first bytes, so a renamed .exe/.html can't pass as a video.
export function looksLikeVideo(head) {
  if (head.length < 12) return false;
  const ascii = (a, b) => head.toString('ascii', a, b);
  const bytes = (offset, ...want) => want.every((b, i) => head[offset + i] === b);

  // WebM / MKV (EBML header)
  if (bytes(0, 0x1a, 0x45, 0xdf, 0xa3)) return true;

  // MP4 / MOV / 3GP: box type at offset 4
  if (BMFF_FIRST_ATOMS.has(ascii(4, 8))) return true;

  // AVI: "RIFF....AVI "
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'AVI ') return true;

  // MPEG transport stream (.ts): a 0x47 sync byte every 188 bytes; Blu-ray / AVCHD (.mts, .m2ts)
  // put a 4-byte timecode before each 188-byte packet
  if (head[0] === 0x47 && (head.length <= 188 || head[188] === 0x47)) return true;
  if (head[4] === 0x47 && (head.length <= 196 || head[196] === 0x47)) return true;

  // MPEG program stream (.mpg, .vob) / elementary stream
  if (bytes(0, 0x00, 0x00, 0x01) && (head[3] === 0xba || head[3] === 0xb3)) return true;

  // ASF (.wmv)
  if (bytes(0, 0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11)) return true;

  // FLV, Ogg (.ogv), MXF
  if (ascii(0, 3) === 'FLV' || ascii(0, 4) === 'OggS' || bytes(0, 0x06, 0x0e, 0x2b, 0x34)) return true;

  return false;
}

// Extra media the editor can put on the timeline, besides the main video
export const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.m4b', '.aac', '.wav', '.ogg', '.oga', '.opus', '.flac', '.weba', '.aif', '.aiff', '.caf', '.amr', '.wma', '.mka'];
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.jpe', '.jfif', '.pjpeg', '.pjp', '.png', '.apng', '.webp', '.gif', '.bmp', '.avif', '.svg', '.heic', '.heif', '.tif', '.tiff', '.ico'];

export function mediaKindFor(ext) {
  if (VIDEO_EXTENSIONS.includes(ext)) return 'video';
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio';
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
  return null;
}

/** Same idea as looksLikeVideo, for audio and image files. */
export function looksLikeMedia(kind, head) {
  if (kind === 'video') return looksLikeVideo(head);
  if (head.length < 12) return false;
  const ascii = (a, b) => head.toString('ascii', a, b);
  if (kind === 'image') {
    return (
      (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) || // JPEG
      (head[0] === 0x89 && ascii(1, 4) === 'PNG') ||
      ascii(0, 3) === 'GIF' ||
      (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP')
    );
  }
  return looksLikeAudio(head);
}

/** First bytes of an audio file: MP3, AAC, WAV, Ogg / Opus, FLAC, M4A, AIFF, CAF, AMR, WMA, WebM / MKA. */
export function looksLikeAudio(head) {
  if (head.length < 12) return false;
  const ascii = (a, b) => head.toString('ascii', a, b);
  return (
    ascii(0, 3) === 'ID3' || // MP3 with tags
    (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) || // MP3 / AAC (ADTS) frame sync
    (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') ||
    (ascii(0, 4) === 'RF64' && ascii(8, 12) === 'WAVE') || // WAV over 4 GB
    ascii(0, 4) === 'OggS' || // Ogg Vorbis / Opus (.ogg, .oga, .opus)
    ascii(0, 4) === 'fLaC' ||
    ascii(4, 8) === 'ftyp' || // M4A / M4B
    (ascii(0, 4) === 'FORM' && ['AIFF', 'AIFC'].includes(ascii(8, 12))) ||
    ascii(0, 4) === 'caff' || // Apple Core Audio
    ascii(0, 5) === '#!AMR' ||
    (head[0] === 0x30 && head[1] === 0x26 && head[2] === 0xb2 && head[3] === 0x75) || // ASF (.wma)
    (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) // WebM / Matroska audio
  );
}

/** 'video' | 'audio' | null: what a caption upload with this extension is. */
export function transcribableKind(ext) {
  if (VIDEO_EXTENSIONS.includes(ext)) return 'video';
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio';
  return null;
}
