/*
 * Reduce project (After Effects' File > Dependencies > Reduce Project): drop media that nothing in
 * the project uses, so the project file, sync and storage only carry what the edit needs.
 */

/** Media ids the edit uses: clips at any depth, background fills, captions, fonts, and saved templates. */
export function usedMediaIds(doc, templates = []) {
  const ids = new Set();
  const walk = (clips) => {
    for (const c of clips || []) {
      if (c.mediaId) ids.add(c.mediaId);
      if (c.bgFill?.mediaId) ids.add(c.bgFill.mediaId);
      if (c.roto?.mediaId) ids.add(c.roto.mediaId);
      if (c.nested) walk(c.nested.clips);
    }
  };
  walk(doc.clips);
  for (const e of doc.comps || []) walk(e.nested?.clips);
  if (doc.captions?.mediaId) ids.add(doc.captions.mediaId);
  for (const f of doc.fonts || []) if (f?.mediaId) ids.add(f.mediaId);
  // Motion Graphics templates made from this project may point at its media
  for (const t of templates) for (const id of t.media || []) ids.add(id);
  return ids;
}

/** The media entries nothing uses. */
export function unusedMedia(doc, templates) {
  const used = usedMediaIds(doc, templates);
  return (doc.media || []).filter((m) => !used.has(m.id));
}
