/*
 * Which layers a composition shows. Basic mode hides and solos tracks, Advanced mode hides and solos
 * layers, and both edit one document: the renderer and both timelines ask here, so what a timeline
 * says about a layer is what the canvas does with it.
 */

/**
 * Solo: null when nothing is soloed, else a test for the picture layers that show. A soloed track
 * shows its layers and a soloed layer shows itself, together. An empty soloed track doesn't count,
 * or it would blank the whole picture.
 */
export function soloTest(tracks, clips) {
  const soloed = new Set();
  for (const t of tracks) if (t.solo && t.type !== 'audio') soloed.add(t.id);
  let any = false;
  for (const c of clips) if (c.kind !== 'audio' && (c.solo || soloed.has(c.trackId))) { any = true; break; }
  return any ? (c) => !!c.solo || soloed.has(c.trackId) : null;
}

/** What solo keeps off the canvas: how many picture layers would show without it (0 = nothing). */
export function soloHides(tracks, clips) {
  const shows = soloTest(tracks, clips);
  if (!shows) return 0;
  const off = new Set(tracks.filter((t) => t.hidden).map((t) => t.id));
  return clips.filter((c) => c.kind !== 'audio' && !c.hidden && !off.has(c.trackId) && !shows(c)).length;
}

/** Turn every picture solo off, on tracks and on layers. */
export function clearSolo(cd) {
  for (const t of cd.tracks) if (t.solo && t.type !== 'audio') t.solo = false;
  for (const c of cd.clips) if (c.solo && c.kind !== 'audio') c.solo = false;
}

/** A layer's own switch (hidden, solo), or its track's: either one takes effect. */
export const switchOn = (clip, track, key) => !!clip[key] || (['hidden', 'solo'].includes(key) && clip.kind !== 'audio' && !!track?.[key]);

/**
 * Set a layer switch. Turning off one that comes from the track turns the track's off and hands it
 * to the other layers on that track, so only the layers asked for change.
 */
export function setSwitch(cd, ids, key, value) {
  for (const id of ids) {
    const c = cd.clips.find((x) => x.id === id);
    if (!c) continue;
    const track = cd.tracks.find((t) => t.id === c.trackId);
    if (!value && switchOn({ kind: c.kind }, track, key)) {
      track[key] = false;
      for (const x of cd.clips) if (x.trackId === track.id && !ids.includes(x.id)) x[key] = true;
    }
    c[key] = value;
  }
}

/**
 * Solo for sound: null when nothing is soloed, else a test for the tracks that play. `audioSolo` is
 * the mixer's S on a track with a picture: only its sound is soloed, the canvas stays as it is.
 */
export function audioSoloTest(tracks, clips) {
  const used = new Set(clips.map((c) => c.trackId));
  const on = (t) => !!(t.solo || t.audioSolo);
  return tracks.some((t) => on(t) && used.has(t.id)) ? on : null;
}
