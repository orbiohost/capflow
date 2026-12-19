'use client';

/*
 * The chosen social media guide over the preview: a dummy of the app's screen, as the post will look.
 * When something on screen is covered, the free area's outline, the count and a button to move it
 * inside show too.
 * An overlay of the page, not the canvas, so it is never in an export or a saved frame.
 */
import { useStudio } from '../store';
import { useDrawn } from '../advanced/AnchorAligner';
import { activeGuide, moveInsideGuide, outsideNow, safeRect } from '../socialGuide';
import { AppScreen } from './AppScreen';

export function SocialGuide() {
  const guide = useStudio((s) => activeGuide(s.doc));
  const playing = useStudio((s) => s.playing);
  if (!guide) return null;
  return (
    <div className="st-sguide">
      <AppScreen id={guide.id} />
      {!playing && <Outside guide={guide} />}
    </div>
  );
}

function Outside({ guide }) {
  useStudio((s) => s.doc);
  useDrawn();
  const n = outsideNow().length;
  if (!n) return null;
  const r = safeRect(guide);
  const pct = (v) => `${v * 100}%`;
  return (
    <>
      <div className="st-sguide-area" style={{ left: pct(r.l), top: pct(r.t), right: pct(1 - r.r), bottom: pct(1 - r.b) }} />
      <div className="st-sguide-tag" style={{ top: pct(r.t) }}>
        <button type="button" title="Move the text, stickers and captions on screen that the app would cover into the safe area" onPointerDown={(e) => e.stopPropagation()} onClick={moveInsideGuide}>
          {n} {guide.basis === 'crop' ? 'cut off' : 'covered'} by the app · Move inside
        </button>
      </div>
    </>
  );
}
