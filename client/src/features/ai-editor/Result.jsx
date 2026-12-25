'use client';
/* Step 4: the video, and everything one may want to do with it next. */
import { useState } from 'react';
import { Check, Clapperboard, Copy, Download, Loader2, Plus, Send, Sparkles, Star } from 'lucide-react';
import { AI_LANGUAGES, AI_LENGTHS, AI_SHAPES } from '@framity/shared/studio/aiEditor';
import { toast } from '@/components/ui/dialogs';
import { aiApi } from './api';
import { clock } from './parts';

export function Result({ edit, home, onVersion, onStyle, onNew, onFinish }) {
  const { result, plan, options } = edit;
  const [busy, setBusy] = useState(false), [text, setText] = useState(''), [copied, setCopied] = useState(false), [saved, setSaved] = useState(false);
  const post = [result.caption, (result.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')].filter(Boolean).join('\n\n');
  const studio = `/studio/${edit.projectId}`;
  const [w, h] = (options.shape || '9:16').split(':').map(Number);
  const again = async (body) => { setBusy(true); try { await onVersion(body); } catch (e) { toast.error(e.message); setBusy(false); } };
  const over = edit.until && edit.until < new Date().toISOString().slice(0, 10);
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-8 items-start">
      <div className="aie-video mx-auto" style={{ aspectRatio: `${w} / ${h}`, width: `min(100%, calc(min(68vh, 640px) * ${w / h}))` }}>
        {result.preview ? <video src={result.preview} poster={result.cover || undefined} controls playsInline loop preload="metadata" aria-label={edit.title} />
          : result.cover ? <img src={result.cover} alt="" />
          : <div className="w-full h-full grid place-items-center p-6 text-center text-[13px] text-white/60">{result.needsEditor ? <span><Loader2 className="w-5 h-5 mx-auto mb-3 animate-spin" />Adding music and the preview…</span> : 'Open it in Studio to watch it.'}</div>}
      </div>

      <div className="space-y-6 min-w-0">
        <div>
          <h2 className="text-[22px] leading-tight font-semibold">{edit.title}</h2>
          <p className="mt-1 text-[13px] text-white/55">{clock(result.duration)} · {result.scenes.length} scenes{result.fixed > 0 && ` · checked, ${result.fixed} thing${result.fixed === 1 ? '' : 's'} improved`}</p>
          {over && <p className="mt-2 text-[13px] text-brand-amber">The offer in this video has ended. Change the date before you post it.</p>}
          {result.todo.length > 0 && <p className="mt-2 text-[13px] text-white/60">{result.todo.map((t) => ({ sound: 'The music and sounds are not in yet.', preview: 'The preview is not made yet.' })[t]).join(' ')} <button type="button" className="underline underline-offset-2 hover:text-white" onClick={onFinish}>Finish it now</button></p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={studio} className="aie-btn aie-main !h-11 !px-5"><Clapperboard className="w-4 h-4" />Open in Studio</a>
            <a href={`${studio}?export=1`} className="aie-btn !h-11"><Download className="w-4 h-4" />Export</a>
            <button type="button" className="aie-btn !h-11" onClick={onNew}><Plus className="w-4 h-4" />New video</button>
          </div>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) again({ wish: text }); }}>
          <label className="aie-label" htmlFor="aie-change">Change something <span className="text-white/35">· {home.credits[edit.model].version} credits, this one stays</span></label>
          <div className="flex gap-2">
            <input id="aie-change" className="aie-field !h-11" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Shorter opening, bigger prices, calmer music…" />
            <button className="aie-btn !h-11" disabled={busy || !text.trim()} aria-label="Make it">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}</button>
          </div>
        </form>

        <div>
          <h3 className="aie-label">More versions <span className="text-white/35">· {home.credits[edit.model].version} credits each, this one stays</span></h3>
          <div className="flex flex-wrap gap-2">
            {plan?.hooksShown.map((t, i) => i !== plan.hook && <button key={i} type="button" className="aie-chip max-w-full" disabled={busy} onClick={() => again({ hook: i })}><Sparkles className="w-3.5 h-3.5 shrink-0" /><span className="truncate">Opens with “{t}”</span></button>)}
            {AI_SHAPES.map(([id, name]) => id !== options.shape && <button key={id} type="button" className="aie-chip" disabled={busy} onClick={() => again({ shape: id })}>{name}</button>)}
            {AI_LENGTHS.map(([n, name]) => n > 0 && Math.abs(n - result.duration) > 6 && <button key={n} type="button" className="aie-chip" disabled={busy} onClick={() => again({ seconds: n })}>{name}</button>)}
            <select className="aie-chip bg-transparent" disabled={busy} value="" onChange={(e) => again({ language: e.target.value })} aria-label="In another language">
              <option value="" className="bg-[#1a1717]">Another language</option>
              {AI_LANGUAGES.slice(1).map(([id, name]) => <option key={id} value={id} className="bg-[#1a1717]">{name}</option>)}
            </select>
          </div>
        </div>

        {post && (
          <div className="aie-panel p-4">
            <div className="flex items-center justify-between mb-2"><h3 className="text-[13.5px] font-semibold">Text for your post</h3>
              <button type="button" className="aie-chip !h-8" onClick={async () => { try { await navigator.clipboard.writeText(post); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { toast.error('Copying is blocked in this browser'); } }}>{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{copied ? 'Copied' : 'Copy'}</button>
            </div>
            <p className="whitespace-pre-line text-[13.5px] leading-relaxed text-white/75 select-text">{post}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {result.cover && <a className="aie-chip" href={result.cover} download="cover.jpg"><Download className="w-3.5 h-3.5" />Cover picture</a>}
          {plan && <button type="button" className="aie-chip" disabled={saved} onClick={async () => { try { onStyle(await aiApi.saveStyle(edit.id, edit.title)); setSaved(true); toast.success('Saved. You will find it among the styles.'); } catch (e) { toast.error(e.message); } }}><Star className="w-3.5 h-3.5" />{saved ? 'Saved as my style' : 'Save as my style'}</button>}
        </div>
      </div>
    </div>
  );
}
