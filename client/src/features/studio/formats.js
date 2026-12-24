/*
 * The file formats the app takes, in one place: the editor import, Storage and the dashboard
 * upload all read these lists (the server keeps the same lists in api/src/lib/video.js and
 * api/src/lib/storage.js).
 *
 * File pickers need the extensions spelled out: on Windows and some Linux desktops "video/*"
 * doesn't cover .mov / .mkv / .mts unless a player registered them, and file.type is often
 * empty for those, so kinds are decided from the extension as well as the MIME type.
 */

export const VIDEO_EXTS = ['mp4', 'm4v', 'mov', 'qt', 'webm', 'mkv', 'avi', '3gp', '3g2', 'ts', 'mts', 'm2ts', 'mpg', 'mpeg', 'ogv', 'wmv', 'flv', 'f4v', 'mxf', 'vob'];
export const AUDIO_EXTS = ['mp3', 'wav', 'm4a', 'm4b', 'aac', 'ogg', 'oga', 'opus', 'flac', 'weba', 'aif', 'aiff', 'caf', 'amr', 'wma', 'mka'];
export const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'jpe', 'jfif', 'pjpeg', 'pjp', 'webp', 'bmp', 'avif', 'svg', 'heic', 'heif', 'tif', 'tiff', 'ico', 'apng'];
export const LOTTIE_EXTS = ['json', 'lottie'];
/** Layered Photoshop files: they become a composition, not a media item. */
export const PSD_EXTS = ['psd', 'psb'];
/** Illustrator and PDF drawings: their layers become a composition too (pdfRead.js). */
export const PDF_EXTS = ['ai', 'pdf'];
export const MODEL_EXTS = ['glb', 'gltf', 'obj', 'fbx', 'stl', 'ply', 'usdz', 'usd', 'usda', 'usdc'];
/** High dynamic range pictures: read by the editor, kept as a picture with the light behind it (engine/hdr.js). */
export const HDR_EXTS = ['hdr', 'exr'];

const dotted = (exts) => exts.map((e) => `.${e}`).join(',');

/** accept= for anything the editor imports (video, audio, image, GIF, Lottie). */
export const MEDIA_ACCEPT = `video/*,audio/*,image/*,.gif,${dotted(VIDEO_EXTS)},${dotted(AUDIO_EXTS)},${dotted(IMAGE_EXTS)},${dotted(LOTTIE_EXTS)},${dotted(PSD_EXTS)},${dotted(PDF_EXTS)}`;
/** The same plus 3D models (Advanced mode layers). */
export const STORAGE_ACCEPT_ALL = `${MEDIA_ACCEPT},${dotted(MODEL_EXTS)}`;
/** What the editor's own pickers take: HDR pictures too (Storage doesn't read those). */
export const MEDIA_ACCEPT_3D = `${STORAGE_ACCEPT_ALL},${dotted(HDR_EXTS)}`;
/** accept= for video only. */
export const VIDEO_ACCEPT = `video/*,${dotted(VIDEO_EXTS)}`;
/** accept= for the caption upload: video, or audio on its own (podcasts, songs, voice notes). */
export const TRANSCRIBE_ACCEPT = `video/*,audio/*,${dotted(VIDEO_EXTS)},${dotted(AUDIO_EXTS)}`;
/** Can this file be uploaded for captions? */
export const isTranscribable = (file) => ['video', 'audio'].includes(mediaKindOf(file?.name, file?.type));

const extOf = (name = '') => {
  const m = /\.([a-z0-9]+)$/.exec(String(name).toLowerCase());
  return m ? m[1] : '';
};

/** 'video' | 'audio' | 'image' | 'gif' | 'lottie' | 'model' | null, from a file name and MIME type. */
export function mediaKindOf(name = '', mime = '') {
  const ext = extOf(name);
  mime = String(mime || '').toLowerCase();
  if (mime === 'image/gif' || ext === 'gif') return 'gif';
  if (LOTTIE_EXTS.includes(ext)) return 'lottie';
  if (MODEL_EXTS.includes(ext)) return 'model';
  if (HDR_EXTS.includes(ext)) return 'image';
  // the extension first: a .ts / .mts video can come in as "text/vnd.trolltech.linguist" or
  // "video/mp2t", a .ogg song as "video/ogg", a .webm voice note as "video/webm"
  if (IMAGE_EXTS.includes(ext)) return 'image';
  if (AUDIO_EXTS.includes(ext)) return 'audio';
  if (VIDEO_EXTS.includes(ext)) return 'video';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return null;
}

export const isPsdFile = (file) => PSD_EXTS.includes(extOf(file?.name));
export const isPdfFile = (file) => PDF_EXTS.includes(extOf(file?.name));
export const isExrFile = (file) => extOf(file?.name) === 'exr';
export const isHdrFile = (file) => HDR_EXTS.includes(extOf(file?.name));
export const isSvgFile = (file) => /svg/.test(file?.type || '') || extOf(file?.name) === 'svg';
export const isQuickTimeFile = (file) => /quicktime/.test(file?.type || '') || ['mov', 'qt'].includes(extOf(file?.name));
