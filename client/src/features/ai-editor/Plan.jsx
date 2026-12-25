'use client';
/* Step 2: what I found, and the plan, before anything is paid for. */
import { useEffect, useRef, useState } from 'react';
import { Reorder, useDragControls } from 'motion/react';
import { ChevronDown, ChevronUp, GripVertical, Loader2, Lock, LockOpen, RefreshCw, Sparkles, Trash2, Volume2 } from 'lucide-react';
import { percentOff, priceText, sceneName, styleOf } from '@framity/shared/studio/aiEditor';
import { toast } from '@/components/ui/dialogs';
import { aiApi } from './api';
import { clock, Field, KindIcon, modelName } from './parts';

/** A line of text that is sent when you leave it. */
function Line({ value, onSave, multi, label, className = '', ...props }) {
  const [v, setV] = useState(value || '');
  const typing = useRef(false);
  useEffect(() => { if (!typing.current) setV(value || ''); }, [value]);
  const Tag = multi ? 'textarea' : 'input';
  return (
    <Tag className={`aie-line ${className}`} aria-label={label} value={v} rows={multi ? 2 : undefined} style={multi ? { resize: 'none', fieldSizing: 'content' } : undefined} {...props}
      onFocus={() => { typing.current = true; }} onChange={(e) => setV(e.target.value)} onBlur={() => { typing.current = false; if (v !== (value || '')) onSave(v); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && !multi) e.currentTarget.blur(); if (e.key === 'Escape') { setV(value || ''); e.stopPropagation(); } }} />
  );
}

function Scene({ s, i, n, thumbs, files, edit, facts, busy, price, onMove, onDrop }) {
  const drag = useDragControls();
  const [redo, setRedo] = useState(false), [wish, setWish] = useState('');
  const file = files.find((f) => f.id === s.files?.[0]), kind = file?.kind, pic = thumbs[s.files?.[0]] || file?.pic;
  const change = (fields) => edit.change({ scenes: edit.scenes.map((x) => (x.id === s.id ? { id: x.id, ...fields } : { id: x.id })) });
  const product = facts.products.find((p) => p.id === s.product);
  return (
    <Reorder.Item value={s.id} dragListener={false} dragControls={drag} className="aie-scene" data-locked={s.locked || undefined} onDragEnd={onDrop} as="li">
      <span className="aie-grip pt-6 cursor-grab touch-none text-white/25 hover:text-white/60" onPointerDown={(e) => drag.start(e)} aria-hidden><GripVertical className="w-4 h-4" /></span>
      <div className="aie-thumb" style={pic ? { backgroundImage: `url(${pic})` } : undefined}>{!pic && (kind ? <KindIcon kind={kind} className="w-5 h-5" /> : <Sparkles className="w-5 h-5" />)}</div>
      <div className="min-w-0">
        <div className="aie-kind flex items-center gap-2 pr-[150px] min-h-[24px] text-[11.5px] font-medium text-white/45"><span className="truncate">{sceneName(s.type)}</span><span className="tabular-nums whitespace-nowrap">{Math.round(s.seconds * 10) / 10} s</span></div>
        {s.type !== 'talk' && <Line label={`Title of scene ${i + 1}`} value={s.shown.title} placeholder="No title" maxLength={140} className="text-[14.5px] font-semibold" onSave={(title) => change({ title })} />}
        {(s.text || !['talk', 'clip'].includes(s.type)) && <Line label={`Small text of scene ${i + 1}`} value={s.shown.text} placeholder="No second line" maxLength={140} className="text-[13px] !text-white/70" onSave={(text) => change({ text })} />}
        {product && <span className="mt-1 inline-block text-[12.5px] text-white/60">{product.name}{product.price > 0 && <b className="ml-1.5 text-brand-amber">{priceText(product.price, product.currency)}</b>}</span>}
        {s.say && <div className="mt-1 flex gap-1.5 text-white/55"><Volume2 className="w-3.5 h-3.5 mt-1 shrink-0" aria-hidden /><Line multi label={`What the voice says in scene ${i + 1}`} value={s.shown.say} maxLength={600} className="text-[13px] !text-white/70" onSave={(say) => change({ say })} /></div>}
        {redo && (
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); setRedo(false); edit.scene(s.id, wish); setWish(''); }}>
            <input className="aie-field" autoFocus value={wish} maxLength={500} onChange={(e) => setWish(e.target.value)} placeholder="What should be different? (optional)" />
            <button className="aie-btn">Redo{price && <span className="text-white/45 font-normal">{price}</span>}</button>
          </form>
        )}
      </div>
      <div className="aie-tools">
        <button type="button" className="aie-icon" disabled={!i} onClick={() => onMove(i, i - 1)} aria-label={`Move scene ${i + 1} up`}><ChevronUp className="w-4 h-4" /></button>
        <button type="button" className="aie-icon" disabled={i === n - 1} onClick={() => onMove(i, i + 1)} aria-label={`Move scene ${i + 1} down`}><ChevronDown className="w-4 h-4" /></button>
        <button type="button" className="aie-icon" data-on={!!s.locked} onClick={() => change({ locked: !s.locked })} aria-pressed={!!s.locked} aria-label={`Keep scene ${i + 1} as it is`} title="Keep it as it is in another plan">{s.locked ? <Lock className="w-4 h-4" /> : <LockOpen className="w-4 h-4" />}</button>
        <button type="button" className="aie-icon" disabled={busy || s.locked} onClick={() => setRedo(!redo)} aria-label={`Make scene ${i + 1} again`} title="Make this scene again"><RefreshCw className="w-4 h-4" /></button>
        <button type="button" className="aie-icon" disabled={n < 2} onClick={() => edit.change({ scenes: edit.scenes.filter((x) => x.id !== s.id).map((x) => ({ id: x.id })) })} aria-label={`Remove scene ${i + 1}`}><Trash2 className="w-4 h-4" /></button>
      </div>
    </Reorder.Item>
  );
}

export function Plan({ edit, setEdit, thumbs, home, onCancel }) {
  const { plan, files } = edit, { facts } = plan;
  const [busy, setBusy] = useState(''), [wish, setWish] = useState('');
  const [order, setOrder] = useState(plan.scenes.map((s) => s.id));
  useEffect(() => setOrder(plan.scenes.map((s) => s.id)), [plan.scenes]);

  // changes go one after the other, so a slow one never overwrites a later one
  const line = useRef(Promise.resolve());
  const run = (name, work) => {
    const next = line.current.then(async () => {
      if (name) setBusy(name);
      try { setEdit(await work()); } catch (e) { toast.error(e.message); } finally { if (name) setBusy(''); }
    });
    line.current = next;
    return next;
  };
  const change = (body) => run('', () => aiApi.change(edit.id, body));
  const actions = { change, scenes: plan.scenes, scene: (id, w) => run('scene', () => aiApi.scene(edit.id, id, w)) };
  const product = (id, fields) => change({ facts: { products: facts.products.map((p) => (p.id === id ? { id, ...fields } : { id: p.id })) } });
  const move = (from, to) => { const ids = order.slice(); ids.splice(to, 0, ...ids.splice(from, 1)); setOrder(ids); change({ scenes: ids.map((id) => ({ id })) }); };
  const drop = () => { if (order.join() !== plan.scenes.map((s) => s.id).join()) change({ scenes: order.map((id) => ({ id })) }); };
  const check = facts.products.filter((p) => p.check);
  // the first ones are free
  const priceOf = (kind) => { const m = { ...home.credits, ...home.credits[edit.model] }, [free, cost] = kind === 'plans' ? [m.freeReplans, m.replan] : [m.freeScenes, m.scene]; return (edit.again?.[kind] || 0) < free || !cost ? '' : `${cost} credits`; };
  const credits = home.credits[edit.model][edit.parentId ? 'version' : 'video'];

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_330px] gap-6 items-start">
      <section aria-labelledby="aie-plan">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h2 id="aie-plan" className="text-[19px] font-semibold truncate">{plan.title}</h2>
            <p className="mt-0.5 text-[13px] text-white/55">{styleOf(plan.style).name} · {clock(plan.seconds)} · {plan.scenes.length} scenes. {plan.why}</p>
          </div>
        </div>

        {plan.hooksShown.length > 1 && (
          <fieldset className="mb-4">
            <legend className="aie-label">How it opens</legend>
            <div className="grid sm:grid-cols-3 gap-2">
              {plan.hooksShown.map((h, i) => (
                <button key={i} type="button" className="aie-style p-3 text-[13px] leading-snug font-medium" aria-pressed={plan.hook === i} onClick={() => change({ hook: i })}>{h}</button>
              ))}
            </div>
          </fieldset>
        )}

        <Reorder.Group axis="y" values={order} onReorder={setOrder} as="ol" className="space-y-2">
          {order.map((id, i) => { const s = plan.scenes.find((x) => x.id === id); return s && <Scene key={id} s={s} i={i} n={order.length} thumbs={thumbs} files={files} edit={actions} facts={facts} busy={!!busy} price={priceOf('scenes')} onMove={move} onDrop={drop} />; })}
        </Reorder.Group>

        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const w = wish; setWish(''); run('plan', () => aiApi.replan(edit.id, w)); }}>
          <input className="aie-field" value={wish} maxLength={500} onChange={(e) => setWish(e.target.value)} placeholder="What should be different? Or leave it empty for a new idea" aria-label="What should be different" />
          <button className="aie-btn" disabled={!!busy}>{busy === 'plan' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}Another plan{priceOf('plans') && <span className="text-white/45 font-normal">{priceOf('plans')}</span>}</button>
        </form>
      </section>

      <aside className="space-y-4 xl:sticky xl:top-6">
        {plan.questions.map((q) => (
          <div key={q.id} className="aie-panel p-4 !border-brand/40">
            <p className="text-[13.5px] font-medium">{q.ask}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">{(q.options || []).map((o) => <button key={o} type="button" className="aie-chip" onClick={() => run('', () => aiApi.answer(edit.id, q.id, o))}>{o}</button>)}</div>
            <form className="mt-2.5" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('a').trim(); if (v) run('', () => aiApi.answer(edit.id, q.id, v)); }}><input name="a" className="aie-field" placeholder="Something else" aria-label={q.ask} /></form>
          </div>
        ))}

        <div className="aie-panel p-4 space-y-3">
          <h3 className="text-[14px] font-semibold">What I found</h3>
          {facts.products.map((p) => (
            <div key={p.id} className="space-y-1.5">
              <Line label="Product name" value={p.name} maxLength={60} className="text-[13.5px] font-medium" onSave={(name) => product(p.id, { name })} />
              <div className="grid grid-cols-2 gap-2">
                <Field key={`p${p.price}`} label="Price" defaultValue={p.price || ''} warn={p.check} inputMode="decimal" onBlur={(e) => { const v = e.target.value; if (Number(v || 0) !== p.price) product(p.id, { price: v || 0 }); }} />
                <Field key={`w${p.was}`} label="Before" defaultValue={p.was || ''} inputMode="decimal" onBlur={(e) => { const v = e.target.value; if (Number(v || 0) !== p.was) product(p.id, { was: v || 0 }); }} />
              </div>
              {p.check && <p className="flex items-center gap-2 text-[12px] text-brand-amber">I am not sure I read this price right.<button type="button" className="aie-chip !h-7 shrink-0" onClick={() => product(p.id, { checked: true })}>It&apos;s right</button></p>}
              {!p.check && percentOff(p.was, p.price) > 0 && <p className="text-[12px] text-white/50">{percentOff(p.was, p.price)}% off</p>}
            </div>
          ))}
          <Lazy label="Offer" value={facts.offer?.text} onSave={(text) => change({ facts: { offer: { text } } })} />
          <Lazy label="Offer ends" type="date" value={facts.offer?.date} onSave={(date) => change({ facts: { offer: { date, until: date ? new Date(`${date}T12:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' }) : '' } } })} />
          <Lazy label="Shop" value={facts.shop} onSave={(shop) => change({ facts: { shop } })} />
          <Lazy label="Phone" value={facts.phone} onSave={(phone) => change({ facts: { phone } })} />
        </div>

        {plan.cutouts > 0 && (
          <label className="aie-panel p-4 flex items-start gap-2.5 text-[13px] leading-relaxed cursor-pointer">
            <input type="checkbox" className="mt-[3px] accent-[rgb(255,107,53)] w-4 h-4 shrink-0" checked={!!plan.cutout} disabled={!!busy} onChange={(e) => change({ cutout: e.target.checked })} />
            <span><span className="font-medium">Remove the background of {plan.cutouts === 1 ? 'the product photo' : `${plan.cutouts} product photos`}</span><span className="block text-[12px] text-white/50">On the product cards. Included in the price.</span></span>
          </label>
        )}

        <button type="button" className="aie-btn aie-main w-full !h-12 !text-[15px]" disabled={!!busy || check.length > 0} onClick={() => run('make', () => aiApi.make(edit.id))}>
          {busy === 'make' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}Make this video
        </button>
        <p className="text-center text-[12px] text-white/45">{check.length ? 'Check the marked price first' : edit.free ? 'Free: your first AI video' : `${modelName(edit.model)} · ${credits} credits, only when it is ready`}</p>
        <button type="button" className="block mx-auto text-[12.5px] text-white/45 hover:text-white underline underline-offset-4 decoration-white/20" onClick={onCancel}>Start over</button>
      </aside>
    </div>
  );
}

function Lazy({ label, value, onSave, type = 'text' }) {
  return (
    <label className="block"><span className="aie-label">{label}</span>
      <input key={value || ''} type={type} className="aie-field" defaultValue={value || ''} maxLength={120} placeholder={type === 'text' ? 'Not used' : undefined} onBlur={(e) => { if (e.target.value !== (value || '')) onSave(e.target.value); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  );
}
