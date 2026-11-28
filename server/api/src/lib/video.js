export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'];

// Check the first bytes, so a renamed .exe/.html can't pass as a video.
export function looksLikeVideo(head) {
  if (head.length < 12) return false;

  // WebM / MKV (EBML header)
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true;

  // MP4 / MOV: box type at offset 4
  if (['ftyp', 'moov', 'wide', 'mdat', 'free'].includes(head.toString('ascii', 4, 8))) return true;

  // AVI: "RIFF....AVI "
  return head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'AVI ';
}

// Extra media the editor can put on the timeline, besides the main video
export const AUDIO_EXTENSIONS = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus', '.flac'];
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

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
  return (
    ascii(0, 3) === 'ID3' || // MP3 with tags
    (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) || // MP3 / AAC frame sync
    (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') ||
    ascii(0, 4) === 'OggS' ||
    ascii(0, 4) === 'fLaC' ||
    ascii(4, 8) === 'ftyp' // M4A
  );
}
