/*
 * Frame rates. The TV and film rates are fractions (30000 / 1001 is "29.97"), and settings.fps holds
 * the exact quotient, never the rounded name: 29.97 itself is a frame off after an hour.
 *
 * Timecode counts whole frames. At 29.97 and 59.94 it is drop-frame (written with ";"): two (four)
 * numbers are left out each minute, except every tenth, so it keeps up with the clock. At 23.976 it
 * counts 24 to the second and runs slowly behind, as everywhere else.
 */
export const NTSC = [24000 / 1001, 30000 / 1001, 60000 / 1001];
export const FRAME_RATES = [NTSC[0], 24, 25, NTSC[1], 30, 50, NTSC[2], 60];
export const MIN_FPS = 1, MAX_FPS = 120;

/** A rate someone typed or a file has ("29.97", 23.98) as the exact rate it stands for. */
export function exactFps(v, fallback = 30) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  const tv = NTSC.find((r) => Math.abs(r - n) < 0.0115);
  return tv || Math.round(Math.max(MIN_FPS, Math.min(MAX_FPS, n)) * 1000) / 1000;
}
/** A measured rate (average of a file's frames, a little off): the nearest usual one, else a whole number. */
export function measuredFps(v) {
  const n = Number(v);
  if (!(n > 0)) return 30;
  return NTSC.find((r) => Math.abs(r - n) < 0.0115) || Math.round(n) || 1;
}
/** "23.976", "29.97", "30", "12.5" */
export const fpsLabel = (fps) => (NTSC.includes(fps) ? (fps < 24 ? '23.976' : fps.toFixed(2)) : String(Math.round((fps || 0) * 1000) / 1000));

const isDrop = (fps) => fps === NTSC[1] || fps === NTSC[2];

/** Frame number -> { h, m, s, f, sep }. */
export function frameToParts(frame, fps) {
  const base = Math.max(1, Math.round(fps));
  let n = Math.max(0, Math.round(frame));
  if (isDrop(fps)) {
    const drop = base / 15, perMin = base * 60 - drop, per10 = perMin * 10 + drop;
    const tens = Math.floor(n / per10), rest = n % per10;
    n += drop * 9 * tens + (rest >= base * 60 ? drop * Math.floor((rest - drop) / perMin) : 0);
  }
  const s = Math.floor(n / base);
  return { h: Math.floor(s / 3600), m: Math.floor(s / 60) % 60, s: s % 60, f: n % base, sep: isDrop(fps) ? ';' : ':' };
}
/** Timecode read back: hours, minutes, seconds, frames -> seconds. */
export function partsToTime({ h = 0, m = 0, s = 0, f = 0 }, fps) {
  if (Number.isInteger(fps)) return (h * 60 + m) * 60 + s + f / fps;
  const base = Math.max(1, Math.round(fps)), mins = h * 60 + m;
  const n = (mins * 60 + s) * base + f - (isDrop(fps) ? (base / 15) * (mins - Math.floor(mins / 10)) : 0);
  return Math.max(0, n) / fps;
}
