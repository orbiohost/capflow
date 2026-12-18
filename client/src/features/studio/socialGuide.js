/*
 * Social media guides in the editor: choosing one, seeing what it would cover, and moving that
 * inside. The margins and the maths are shared with the MCP connector (@framity/shared/studio/guides).
 * Here the boxes are the ones the compositor drew, so they are exact for the frame on screen.
 */
import { useStudio } from './store';
import { getPlayer } from './engine/player';
import { CAPTIONS_ID, captionStyle } from './captions';
import { boundsOf } from './align';
import { OVERLAY_KINDS, SOCIAL_GUIDES, activeGuide, guideById, guideFits, isBackdrop, nudgeCaptionStyle, nudgeClip, outsideSides, planInside, safeRect } from '@framity/shared/studio/guides';

export { SOCIAL_GUIDES, activeGuide, guideById, guideFits, safeRect };

const S = useStudio.getState;

/** Show a guide (id), or none (null). */
export function setSocialGuide(id) {
  if (id && !guideFits(S().doc.settings)) return S().notify('Social media guides are for 9:16 videos. Change the aspect ratio in the project settings first.', 'error');
  S().commit((d) => (d.socialGuide = id || null));
}

/** What is laid over the footage at the playhead, as items for planInside(); `fixed` ones can't be moved. */
function onScreen() {
  const p = getPlayer();
  const { doc } = S();
  if (!doc || !p?.layout || !p.layoutSize?.w) return [];
  const { w: W, h: H } = p.layoutSize;
  const out = [];
  for (const e of p.layout) {
    const clip = e.id === CAPTIONS_ID ? null : doc.clips.find((c) => c.id === e.id);
    if (e.id !== CAPTIONS_ID) {
      // 3D and parented layers live in another space
      if (!clip || e.quad || e.three || clip.parentId || !OVERLAY_KINDS.includes(clip.kind)) continue;
    }
    const b = boundsOf(e);
    const box = { l: b.l / W, t: b.t / H, r: b.r / W, b: b.b / H };
    if (clip && clip.kind !== 'text' && isBackdrop(box)) continue;
    out.push({
      id: e.id, box, pivot: clip ? { x: e.cx / W, y: e.cy / H } : undefined,
      text: !clip || clip.kind === 'text', captions: !clip,
      fixed: !!clip && (clip.locked || !!doc.tracks.find((t) => t.id === clip.trackId)?.locked),
    });
  }
  return out;
}

/** What is on screen now and sticks out of the project's guide (and can be moved). */
export function outsideNow() {
  const guide = activeGuide(S().doc);
  const rect = guide && safeRect(guide);
  return guide ? onScreen().filter((i) => !i.fixed && outsideSides(i.box, rect).length) : [];
}

/** Move what outsideNow() lists inside the guide, as one undo step. */
export function moveInsideGuide() {
  const guide = activeGuide(S().doc);
  if (!guide) return S().notify('Choose a social media guide first (Guides menu, on 9:16 projects).', 'error');
  const plan = planInside(onScreen(), safeRect(guide));
  if (!plan.length) return S().notify('Everything on screen is inside the safe area');
  S().commit((d) => {
    for (const { item: it, change } of plan) {
      if (it.id === CAPTIONS_ID) d.captions = { ...d.captions, style: nudgeCaptionStyle(captionStyle(d.captions.style), change) };
      else nudgeClip(d.clips.find((c) => c.id === it.id), change);
    }
  });
}

const check = (on, label) => `${on ? '✓  ' : '    '}${label}`;

/** The guides as menu items, for every menu that offers them. */
export function socialGuideItems() {
  const { doc } = S();
  const fits = guideFits(doc?.settings);
  const cur = activeGuide(doc)?.id || null;
  return [
    !fits && { label: 'For 9:16 projects only', disabled: true },
    { label: check(!cur, 'None'), disabled: !fits, onClick: () => setSocialGuide(null) },
    ...SOCIAL_GUIDES.flatMap((g, i) => [
      (i === 0 || g.basis === 'crop' && SOCIAL_GUIDES[i - 1].basis !== 'crop') && '-',
      { label: check(cur === g.id, g.name), disabled: !fits, onClick: () => setSocialGuide(g.id) },
    ]),
    cur && '-',
    cur && { label: 'Move what is outside to the safe area', onClick: moveInsideGuide },
  ].filter(Boolean);
}
