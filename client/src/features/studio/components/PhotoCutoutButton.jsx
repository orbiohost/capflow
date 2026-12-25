'use client';

import { CUTOUT_MINUTES, cutoutOf, photoOf } from '@framity/shared/studio/photoCutout';
import { useOpenStudio as useStudio } from '../store';
import { findClip } from '../scope';
import { useT } from '../i18n';
import { cutOutClip, putBackgroundBack } from '../photoCutout';

/** "Cut out" for the photo of a clip, or "Put background back" once it is cut out. */
export function PhotoCutoutButton({ clipId, className = '' }) {
  const t = useT();
  const state = useStudio((s) => {
    const clip = s.doc && findClip(s.doc, clipId);
    if (clip?.kind !== 'image') return 'none';
    if (photoOf(s.doc, clip.mediaId)) return 'cut';
    return cutoutOf(s.doc, clip.mediaId) ? 'free' : 'photo';
  });
  if (state === 'cut') return <button type="button" className={`st-btn sm ${className}`} onClick={() => putBackgroundBack(clipId)}>{t('Put background back')}</button>;
  return (
    <button type="button" className={`st-btn sm ${className}`} title={state === 'photo' ? `${CUTOUT_MINUTES} ${t('AI minutes')}` : undefined} onClick={() => cutOutClip(clipId)}>
      {t('Cut out')}
    </button>
  );
}
