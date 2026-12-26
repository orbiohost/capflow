// What was seen in a file (sight.js), as a clip of it shows it.
const round = (n) => Math.round(n * 100) / 100;

/** Shots of a file as a clip of it shows them: 'from to what' in seconds of the video. */
export function shotsOf(clip, seen) {
  const s = seen?.[clip.mediaId];
  if (!s?.shots?.length) return s?.about ? [{ from: clip.start, to: clip.start + clip.duration, what: s.about }] : [];
  const speed = clip.speed || 1, a = clip.in || 0, b = a + clip.duration * speed;
  return s.shots.filter((x) => x.to > a + 0.05 && x.from < b - 0.05).map((x) => {
    const from = Math.max(a, x.from), to = Math.min(b, x.to), at = (t) => clip.start + (clip.reverse ? b - t : t - a) / speed;
    return { from: round(Math.min(at(from), at(to))), to: round(Math.max(at(from), at(to))), what: x.what };
  }).sort((x, y) => x.from - y.from);
}
