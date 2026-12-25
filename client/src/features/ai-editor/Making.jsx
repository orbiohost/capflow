'use client';
/* Step 3: what is happening, really: the steps come from the server, the bars are the plan's scenes. */
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Check } from 'lucide-react';
import { AI_STEPS, sceneName } from '@framity/shared/studio/aiEditor';
import { KindIcon } from './parts';

export function Making({ edit, thumbs, onCancel, canNotify, onNotify }) {
  const at = AI_STEPS.findIndex(([id]) => id === edit.step), scenes = edit.plan?.scenes || [];
  const looking = at <= 1;
  // the first two steps look at the files; the rest build the scenes
  const steps = edit.plan ? AI_STEPS.slice(edit.parentId ? 2 : 3) : AI_STEPS.slice(0, 3);
  const built = at < 4 ? 0 : at > 4 ? scenes.length : Math.max(1, Math.round((edit.progress || 0) * scenes.length));
  return (
    <div className="max-w-[720px] mx-auto">
      {scenes.length > 0 ? (
        <div className="aie-tl" role="img" aria-label={`${scenes.length} scenes`}>
          {scenes.map((s, i) => <span key={s.id} title={sceneName(s.type)} style={{ flex: s.seconds }} data-on={i < built} data-now={at >= 3 && at <= 4 && i === built} />)}
        </div>
      ) : edit.files.length > 0 && (
        <ul className="flex flex-wrap justify-center gap-3">
          {edit.files.map((f, i) => (
            <motion.li key={f.id} initial={{ opacity: 0, y: 24, rotate: (i % 5) - 2 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }} className="w-[118px]">
              <div className={`aie-pic !h-[92px] ${looking && !f.about ? 'aie-scan' : ''}`} style={(thumbs[f.id] || f.pic) ? { backgroundImage: `url(${thumbs[f.id] || f.pic})` } : undefined}>{!thumbs[f.id] && !f.pic && <KindIcon kind={f.kind} className="w-6 h-6" />}</div>
              <div className="mt-1.5 flex flex-wrap gap-1 justify-center">{(f.found || []).map((w, k) => <span key={w + k} className="aie-found" style={{ animationDelay: `${k * 0.14}s` }}>{w}</span>)}</div>
              {f.error && <p className="mt-1 text-[11px] text-amber-300/90 text-center">{f.error}</p>}
            </motion.li>
          ))}
        </ul>
      )}

      <ol className="mt-8 mx-auto w-fit space-y-3" aria-live="polite">
        {steps.map(([id, name]) => {
          const n = AI_STEPS.findIndex(([x]) => x === id), state = n < at ? 'done' : n === at ? 'now' : 'next';
          return <li key={id} className="aie-step" data-state={state}><span className="aie-dot">{state === 'done' && <Check className="w-3 h-3" strokeWidth={3} />}</span>{name}{state === 'now' && edit.progress > 0 && edit.progress < 1 && <span className="tabular-nums text-white/40 text-[12.5px]">{Math.round(edit.progress * 100)}%</span>}</li>;
        })}
      </ol>
      <AnimatePresence mode="wait">{edit.note && <motion.p key={edit.note} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-5 text-center text-[13px] text-white/55">{edit.note}</motion.p>}</AnimatePresence>

      <p className="mt-8 text-center text-[13px] text-white/50">You can close this page. Your video keeps being made and will be here and among your projects.</p>
      <div className="mt-4 flex justify-center gap-2">
        {canNotify && <button type="button" className="aie-btn" onClick={onNotify}><Bell className="w-4 h-4" />Tell me when it is ready</button>}
        <button type="button" className="aie-btn" onClick={onCancel}>Stop</button>
      </div>
    </div>
  );
}
