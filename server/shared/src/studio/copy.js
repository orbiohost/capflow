/* Copies of a project document: new media ids, and no link to the caption project. */

/** Point a project document at new media ids (idMap: old id -> new id). */
export function remapMedia(doc, idMap) {
  for (const m of doc.media) if (idMap[m.id]) m.id = idMap[m.id];
  const remap = (clips) => {
    for (const c of clips) {
      if (c.mediaId && idMap[c.mediaId]) c.mediaId = idMap[c.mediaId];
      if (c.bgFill?.mediaId && idMap[c.bgFill.mediaId]) c.bgFill.mediaId = idMap[c.bgFill.mediaId];
      if (c.roto?.mediaId && idMap[c.roto.mediaId]) c.roto.mediaId = idMap[c.roto.mediaId];
      if (c.nested) remap(c.nested.clips);
    }
  };
  remap(doc.clips);
  for (const e of doc.comps || []) remap(e.nested.clips);
  for (const f of doc.fonts || []) if (f.mediaId && idMap[f.mediaId]) f.mediaId = idMap[f.mediaId];
  const cap = doc.captions;
  if (cap?.mediaId && idMap[cap.mediaId]) cap.mediaId = idMap[cap.mediaId];
  for (const o of cap?.others || []) if (o?.mediaId && idMap[o.mediaId]) o.mediaId = idMap[o.mediaId];
  return doc;
}

/**
 * A copy keeps its captions but not the link to the caption project: otherwise both would save
 * into the same one, and opening that project could land on the copy.
 */
export function unlinkCaptions(doc) {
  if (doc.captions) {
    doc.captions.capflowProjectId = null;
    for (const o of doc.captions.others || []) if (o) o.capflowProjectId = null;
  }
  if (doc.subtitleSource) doc.subtitleSource.capflowProjectId = null;
  return doc;
}
