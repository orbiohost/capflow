'use client';

/*
 * The chosen social media guide over the preview: what the app covers is shaded, the free area is
 * outlined. When something on screen is covered, its count and a button to move it inside show too.
 * An overlay of the page, not the canvas, so it is never in an export or a saved frame.
 */
import { useStudio } from '../store';
import { useDrawn } from '../advanced/AnchorAligner';
import { activeGuide, moveInsideGuide, outsideNow, safeRect } from '../socialGuide';

export function SocialGuide() {
  const guide = useStudio((s) => activeGuide(s.doc));
  const playing = useStudio((s) => s.playing);
  if (!guide) return null;
  const r = safeRect(guide);
  const pct = (v) => `${v * 100}%`;
  return (
    <div className="st-sguide" data-crop={guide.basis === 'crop' || undefined}>
      <div className="st-sguide-area" style={{ left: pct(r.l), top: pct(r.t), right: pct(1 - r.r), bottom: pct(1 - r.b) }} />
      <div className="st-sguide-tag" style={{ top: pct(r.t) }}>
        <span>{guide.name}</span>
        {!playing && <Outside />}
      </div>
    </div>
  );
}

function Outside() {
  useStudio((s) => s.doc);
  useDrawn();
  const n = outsideNow().length;
  if (!n) return null;
  return (
    <button type="button" title="Move the text, stickers and captions on screen that the app would cover into the safe area" onPointerDown={(e) => e.stopPropagation()} onClick={moveInsideGuide}>
      {n} outside · Move inside
    </button>
  );
}
