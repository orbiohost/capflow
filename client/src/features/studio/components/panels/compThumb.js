/*
 * Pictures of compositions for the Media panel: one frame, drawn small by the same renderer as the
 * export. Made one at a time while the browser is idle, and kept until the composition changes.
 */
import { useEffect, useState } from 'react';
import { useStudio } from '../../store';
import { ASPECTS } from '../../model';
import { compDuration, compOf, compView } from '@framity/shared/studio/comps';
import { exportFrame } from '../../engine/export';

const done = new Map(); // comp id -> { nested, url }
const waiting = new Set();
const listeners = new Set();
let busy = false;

const idle = () => new Promise((r) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => r(), { timeout: 3000 }) : setTimeout(r, 300)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  if (busy) return;
  busy = true;
  while (waiting.size) {
    await wait(700); // edits come in bursts: draw what they end on
    await idle();
    if (useStudio.getState().playing) continue;
    const id = waiting.values().next().value;
    waiting.delete(id);
    const doc = useStudio.getState().doc;
    const e = doc && compOf(doc, id);
    if (!e || done.get(id)?.nested === e.nested) continue;
    let url = null;
    if (e.nested.clips.length) {
      try {
        const [aw, ah] = ASPECTS[doc.settings.aspect] || ASPECTS['16:9'];
        const k = 240 / Math.max(aw, ah);
        const view = compView(doc, [id]);
        // titles and shapes animate in, so a little way in tells more than the first frame
        const blob = await exportFrame({ ...view, captions: { ...view.captions, enabled: false } }, compDuration(e.nested) * 0.4, { width: Math.round(aw * k), height: Math.round(ah * k), type: 'image/jpeg', quality: 0.8 });
        url = blob && URL.createObjectURL(blob);
      } catch {} // the icon stays
    }
    if (done.get(id)?.url) URL.revokeObjectURL(done.get(id).url);
    done.set(id, { nested: e.nested, url });
    listeners.forEach((fn) => fn());
  }
  busy = false;
}

/** The picture of composition `id` (null until there is one; the old one while a new one is drawn). */
export function useCompThumb(id, nested) {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, []);
  useEffect(() => {
    if (done.get(id)?.nested === nested) return;
    waiting.add(id);
    run();
  }, [id, nested]);
  return done.get(id)?.url || null;
}
