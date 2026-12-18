/**
 * The project `now` put back as it was `then` (a checkpoint's document). Media added since stays in
 * the media list, so no file is lost.
 */
export function backTo(now, then) {
  const had = new Set((then.media || []).map((m) => m.id));
  const { thumb, updatedAt, ...old } = then;
  return { ...old, id: now.id, name: now.name, thumb: now.thumb, updatedAt: now.updatedAt, media: [...(then.media || []), ...now.media.filter((m) => !had.has(m.id))] };
}
