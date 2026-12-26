'use client';
/* Step 1: files, a wish, a style. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Link2, Loader2, Mic, Paperclip, Square, Trash2, X } from 'lucide-react';
import { AI_LIMITS, AI_STYLES, rolesFor } from '@framity/shared/studio/aiEditor';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { useUpgrade } from '@/features/billing/UpgradeDialog';
import { AI_ACCEPT, aiApi } from './api';
import { Changed, Customize } from './Customize';
import { clock, KindIcon, MODELS, ModelSwitch, StyleIcon } from './parts';
import { readProducts } from './productList';
import { startRecording } from './record';
import { ShopDialog } from './ShopDialog';

const EXAMPLES = [
  'Make a reel for my new kurta collection, starting at ₹799…',
  'Cut the pauses, add captions and small zooms…',
  'Diwali offer, 20% off everything until Sunday…',
  'Show each photo with its price, fast, on the beat…',
  'दिवाली ऑफर की रील बनाओ, दाम बड़े दिखाओ…',
];

/** What a new video is made with: the choice, as far as the plan has it. */
export const modelFor = (draft, home) => (home.high === false || draft.model === 'lite' ? 'lite' : 'high');

/** The examples type themselves into the empty box, slowly; still for people who want less motion. */
function useTyping(active) {
  const [text, setText] = useState(EXAMPLES[0]);
  useEffect(() => {
    if (!active || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let which = 0, at = EXAMPLES[0].length, timer;
    const step = () => {
      const full = EXAMPLES[which];
      if (at < full.length) { at++; setText(full.slice(0, at)); timer = setTimeout(step, at === full.length ? 2600 : 42); } else { which = (which + 1) % EXAMPLES.length; at = 0; timer = setTimeout(step, 260); }
    };
    timer = setTimeout(step, 2600);
    return () => clearTimeout(timer);
  }, [active]);
  return text;
}

export function Start({ home, draft, setDraft, files, addFiles, setRole, removeFile, onStart, onBatch, busy, level, setMood, onShop, onStyles }) {
  const { wish, link, style, options, products } = draft;
  const [linkOpen, setLinkOpen] = useState(!!link), [shopOpen, setShopOpen] = useState(false);
  const [rec, setRec] = useState(null), [hearing, setHearing] = useState(false);
  const pick = useRef(null), box = useRef(null);
  const example = useTyping(!wish);
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));

  useEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(260, el.scrollHeight)}px`; } }, [wish]);
  useEffect(() => () => rec?.cancel(), [rec]);

  const stopRec = async (r) => {
    setRec(null);
    setMood(null);
    setHearing(true);
    try {
      const text = await aiApi.listen(await r.stop());
      if (text) setDraft((d) => ({ ...d, wish: `${d.wish ? `${d.wish.trim()} ` : ''}${text}`.slice(0, AI_LIMITS.wish) }));
      else toast.info('I heard nothing. Try again a little closer to the microphone.');
    } catch (e) { toast.error(e.message); } finally { setHearing(false); }
  };
  const talk = async () => {
    if (rec) return stopRec(rec);
    try {
      let r = null;
      r = await startRecording({ onLevel: (v) => { level.current = v; }, onEnd: () => r && stopRec(r) });
      setRec(r);
      setMood('listen');
    } catch (e) { toast.error(e.message); }
    return undefined;
  };

  const styles = useMemo(() => [AI_STYLES[0], ...(home.styles || []), ...AI_STYLES.slice(1)], [home.styles]);
  const sending = files.some((f) => !f.error && f.progress < 1), bad = files.some((f) => f.error);
  const list = products?.length > 0;
  const nothing = !files.length && !wish.trim() && !link.trim() && !list;
  const why = nothing ? 'Add a file, or write what you want' : bad ? 'Take out the files that could not be added' : sending ? 'Your files are still being sent' : style === 'own' && !wish.trim() ? 'Write what the video should be' : '';
  const readList = async (file) => {
    if (!file) return set('products', []);
    const found = readProducts(await file.text());
    if (!found.length) return toast.error('No products were found in that file. It needs a name and a price for each.');
    if (found.length > AI_LIMITS.products) toast.info(`Only the first ${AI_LIMITS.products} products are used`);
    return set('products', found.slice(0, AI_LIMITS.products));
  };
  const custom = { home, options, onOptions: (v) => set('options', v), products, onList: readList };
  const { openUpgrade } = useUpgrade();
  const model = modelFor(draft, home), takes = home.credits[model].video * (list ? products.length : 1);
  // nothing left on the Free plan, whose credits don't come back
  const locked = home.high === false && !(home.free > 0) && home.credits.left < takes;
  const cost = home.free > 0 && !list ? 'Your first one is free' : `${takes} credits · you have ${home.credits.left}`;

  return (
    <>
      <div className="aie-wish">
        <label className="sr-only" htmlFor="aie-wish">What should the video be?</label>
        <textarea id="aie-wish" ref={box} value={wish} maxLength={AI_LIMITS.wish} placeholder={example} onChange={(e) => set('wish', e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !why && !busy && !locked) onStart(false); }} />

        {files.length > 0 && (
          <ul className="aie-fan" aria-label="Your files">
            {files.map((f, i) => (
              <li key={f.id} className="aie-file" data-bad={f.error || undefined} style={{ '--tilt': `${((i * 37) % 7) - 3}deg` }}>
                <div className="aie-pic" style={f.thumb ? { backgroundImage: `url(${f.thumb})` } : undefined} title={f.error || f.name}>
                  {!f.thumb && <KindIcon kind={f.kind} className="w-6 h-6" />}
                  {f.duration > 0 && <span className="absolute right-1 bottom-1.5 px-1 rounded bg-black/65 text-[10px] tabular-nums text-white">{clock(f.duration)}</span>}
                  {f.error ? <span className="absolute inset-0 grid place-items-center bg-rose-950/80 text-[10.5px] text-rose-100 p-1 text-center">{f.error}</span> : f.progress < 1 && <span className="aie-up" role="progressbar" aria-label={`Sending ${f.name}`} aria-valuenow={Math.round(f.progress * 100)}><i style={{ width: `${f.progress * 100}%` }} /></span>}
                </div>
                <select value={f.role} onChange={(e) => setRole(f.id, e.target.value)} aria-label={`What is ${f.name}?`}>
                  {rolesFor(f.kind).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
                <button type="button" className="aie-x" onClick={() => removeFile(f.id)} aria-label={`Remove ${f.name}`}><X className="w-3 h-3" /></button>
              </li>
            ))}
          </ul>
        )}

        {linkOpen && (
          <div className="px-4 pb-2"><input className="aie-field" value={link} onChange={(e) => set('link', e.target.value)} placeholder="Link to a product page: https://…" aria-label="Link to a product page" inputMode="url" autoFocus={!link} /></div>
        )}

        <div className="flex flex-wrap items-center gap-2 px-3 pb-3 pt-1">
          <input ref={pick} type="file" multiple accept={AI_ACCEPT} className="hidden" onChange={(e) => { addFiles([...e.target.files]); e.target.value = ''; }} />
          <button type="button" className="aie-btn" onClick={() => pick.current.click()}><Paperclip className="w-4 h-4" />Add files</button>
          <button type="button" className="aie-btn !px-2.5" onClick={() => setLinkOpen(!linkOpen)} aria-pressed={linkOpen} aria-label="Product link" title="Product link"><Link2 className="w-4 h-4" /></button>
          <button type="button" className="aie-btn !px-2.5" onClick={talk} disabled={hearing} aria-label={rec ? 'Stop recording' : 'Speak instead of typing'} title={rec ? 'Stop recording' : 'Speak instead of typing'}>
            {hearing ? <Loader2 className="w-4 h-4 animate-spin" /> : rec ? <Square className="w-4 h-4 fill-current text-brand" /> : <Mic className="w-4 h-4" />}
          </button>
          <Customize {...custom} onShop={() => setShopOpen(true)} />
          <ModelSwitch value={model} onChange={(v) => set('model', v)} prices={home.credits} high={home.high !== false} onLocked={openUpgrade} />
          <button type="button" className="aie-btn aie-main ml-auto !h-11 !px-5" disabled={!locked && (!!why || busy)} title={(!locked && why) || undefined} onClick={() => (locked ? openUpgrade() : list ? onBatch() : onStart(false))}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4" />}{locked ? 'See the plans' : list ? `Make ${products.length} videos` : 'Plan my video'}
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[12.5px] text-white/50">
        <span>{why && !nothing && !locked ? why : `${cost}. ${MODELS.find((m) => m.id === model).about}`}</span>
        {!list && !locked && <button type="button" className="underline underline-offset-4 decoration-white/25 hover:text-white disabled:opacity-40" disabled={!!why || busy} onClick={() => onStart(true)}>Make it without showing me the plan</button>}
      </div>

      <Changed {...custom} />

      <section className="mt-9" aria-labelledby="aie-styles">
        <h2 id="aie-styles" className="mb-3 text-[15px] font-semibold">Style</h2>
        <div className="aie-styles">
          {styles.map((s) => (
            <div key={s.id} className="relative">
              <button type="button" className="aie-style w-full h-full flex flex-col" aria-pressed={style === s.id} onClick={() => set('style', s.id)} style={{ '--a': s.colors[0], '--b': s.colors[1] }}>
                <span className="aie-demo block w-full shrink-0" aria-hidden><b /><i /><u /></span>
                <span className="block p-3">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-semibold"><StyleIcon name={s.icon} className="w-3.5 h-3.5 shrink-0 text-brand-soft" /><span className="truncate">{s.name}</span></span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-white/50">{s.about || 'Your own style'}</span>
                </span>
              </button>
              {s.base && (
                <button type="button" className="aie-icon absolute top-1 right-1 !bg-black/50 !text-white" aria-label={`Delete the style ${s.name}`}
                  onClick={async () => { if (await confirmDialog(`Your style "${s.name}" will be gone.`, { title: 'Delete this style?', confirmLabel: 'Delete', danger: true })) { await aiApi.deleteStyle(s.id).catch(() => {}); onStyles(home.styles.filter((x) => x.id !== s.id)); if (style === s.id) set('style', 'auto'); } }}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
      {shopOpen && <ShopDialog shop={home.shop} onSaved={onShop} onClose={() => setShopOpen(false)} />}
    </>
  );
}
