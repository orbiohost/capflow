'use client';

/*
 * Brand tool: the user's brand kits in the editor. Logos go on the timeline, colours and fonts
 * apply to the selected clip, and saved text (name, website, handle...) becomes a text clip.
 * The kits themselves are edited on the Brand kit page.
 */
import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, Palette, Plus, Replace } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { makeClip } from '../../model';
import * as ops from '../../ops';
import { addClip, addMedia, importFiles } from '../../actions';
import { useBrand } from '@/features/brand/store';
import { loadBrandFont } from '@/features/brand/fonts';
import { fontAdder } from '../inspector/FontPicker';
import { Dropdown, Section } from '../ui';

const S = () => useStudio.getState();
const ROLE = { heading: 'Heading', body: 'Body', accent: 'Accent' };

export function BrandPanel() {
  const status = useBrand((s) => s.status);
  const kits = useBrand((s) => s.kits);
  const assets = useBrand((s) => s.assets);
  const [kitId, setKitId] = useState(null);
  const [busy, setBusy] = useState(null);
  const selIds = useStudio((s) => s.selection);
  const clips = useStudio((s) => s.doc.clips);
  const selection = useMemo(() => selIds.map((id) => clips.find((c) => c.id === id)).filter(Boolean), [selIds, clips]);
  const textClip = selection.length === 1 && selection[0].kind === 'text' ? selection[0] : null;

  useEffect(() => {
    useBrand.getState().load(true);
  }, []);
  const kit = kits.find((k) => k.id === kitId) || kits[0];
  useEffect(() => {
    for (const f of kit?.data.fonts || []) loadBrandFont(f, assets);
  }, [kit, assets]);

  if (status === 'signedOut') return <Empty title="Sign in to use brand kits" body="Brand kits keep your logos, colours, fonts and details in your account, ready in every project." />;
  if (!kits.length) {
    if (status === 'loading' || status === 'idle') return <div className="h-full flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin opacity-50" /></div>;
    return <Empty title="No brand kit yet" body="Add your logos, colours, fonts and the details you type into every video (name, website, handles). They show up here and in every colour and font picker." action="Create a brand kit" />;
  }

  const data = kit.data;
  const logos = (data.logos || []).map((id) => assets.find((a) => a.id === id)).filter(Boolean);
  const heading = (data.fonts || []).find((f) => f.role === 'heading') || data.fonts?.[0];

  const addLogo = async (asset) => {
    setBusy(asset.id);
    try {
      let media = S().doc.media.find((m) => m.brandAssetId === asset.id);
      if (!media) {
        const res = await fetch(`${asset.url}?via=app`, { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`Could not load ${asset.name}`);
        const blob = await res.blob();
        [media] = await importFiles([new File([blob], asset.name, { type: asset.mime || blob.type })], 'Brand');
        if (!media) return;
        S().commit((d) => (d.media.find((m) => m.id === media.id).brandAssetId = asset.id));
      }
      // logos sit on an overlay track, small, like a sticker
      const track = S().commit((d) => ops.trackWithRoom(d, 'video', S().time, S().time + 5).id);
      addMedia(media, { trackId: track, fields: { duration: 5, transform: { x: 0, y: 0, scale: 0.3, rotation: 0, opacity: 1, flipH: false, flipV: false } } });
    } catch (e) {
      S().notify(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const applyColor = async (hex) => {
    const clip = selection[0];
    if (clip?.kind === 'text') return S().commit((d) => (d.clips.find((c) => c.id === clip.id).text.color = hex));
    if (clip?.kind === 'shape') return S().commit((d) => (d.clips.find((c) => c.id === clip.id).shape.fill = hex));
    try {
      await navigator.clipboard.writeText(hex);
      S().notify(`Copied ${hex}. Select a text or shape to colour it.`);
    } catch {
      S().notify('Select a text or shape to colour it');
    }
  };

  const applyFont = async (font) => {
    if (!textClip) return S().notify('Select a text clip to use this font');
    try {
      const addToDoc = await fontAdder(font, assets);
      S().commit((d) => {
        addToDoc(d);
        d.clips.find((c) => c.id === textClip.id).text.font = font.family;
      });
    } catch (e) {
      S().notify(e.message, 'error');
    }
  };

  const addText = async (value) => {
    let addToDoc = null;
    if (heading) addToDoc = await fontAdder(heading, assets).catch(() => null);
    const base = makeClip('text').text;
    const id = addClip('text', { text: { ...base, content: value, ...(heading ? { font: heading.family } : {}), anim: { ...base.anim, in: 'fade', out: 'fade' } } });
    if (addToDoc) S().mutate((d) => addToDoc(d));
    return id;
  };
  const replaceText = (value) => S().commit((d) => (d.clips.find((c) => c.id === textClip.id).text.content = value));

  return (
    <div className="st-scroll h-full">
      <div className="flex items-center gap-1.5 px-3 pt-3">
        {kits.length > 1 ? (
          <Dropdown className="flex-1" value={kit.id} onChange={setKitId} options={kits.map((k) => [k.id, k.name])} ariaLabel="Brand kit" />
        ) : (
          <span className="flex-1 text-[13px] font-semibold truncate">{kit.name}</span>
        )}
        <a className="st-btn sm ghost" href={`/brand?kit=${kit.id}`} target="_blank" rel="noreferrer" title="Edit this brand kit"><ExternalLink className="w-3.5 h-3.5" />Edit</a>
      </div>

      <Section title="Logos">
        {logos.length ? (
          <div className="st-brand-logos">
            {logos.map((a) => (
              <button key={a.id} type="button" className="st-brand-logo" title={`Add ${a.name} at the playhead`} onClick={() => addLogo(a)} disabled={busy === a.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.url} alt={a.name} loading="lazy" />
                {busy === a.id && <span className="st-brand-busy"><Loader2 className="w-4 h-4 animate-spin" /></span>}
              </button>
            ))}
          </div>
        ) : (
          <Hint>No logos in this kit.</Hint>
        )}
      </Section>

      <Section title="Colours">
        {data.colors?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {data.colors.map((c) => (
              <button key={c.hex} type="button" className="st-brand-color" style={{ '--c': c.hex }} title={`${c.name || c.hex}: click to colour the selected text or shape`} onClick={() => applyColor(c.hex)}>
                <span />
                <span>{c.name || c.hex.toUpperCase()}</span>
              </button>
            ))}
          </div>
        ) : (
          <Hint>No colours in this kit.</Hint>
        )}
      </Section>

      <Section title="Fonts">
        {data.fonts?.length ? (
          <div className="flex flex-col gap-1">
            {data.fonts.map((f) => (
              <button key={`${f.role}-${f.family}`} type="button" className="st-brand-font" disabled={!textClip} title={textClip ? `Use ${f.family} for the selected text` : 'Select a text clip to use this font'} onClick={() => applyFont(f)}>
                <span style={{ fontFamily: f.family }}>{f.family}</span>
                <span>{ROLE[f.role] || 'Font'}</span>
              </button>
            ))}
          </div>
        ) : (
          <Hint>No fonts in this kit.</Hint>
        )}
      </Section>

      <Section title="Saved text">
        {data.texts?.length ? (
          <div className="flex flex-col gap-1">
            {data.texts.map((t, i) => (
              <div key={i} className="st-brand-text">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => addText(t.value)} title="Add as a text clip at the playhead">
                  <span className="block text-[11px] uppercase tracking-wide" style={{ color: 'var(--s-faint)' }}>{t.label || 'Text'}</span>
                  <span className="block truncate text-[13px]">{t.value}</span>
                </button>
                {textClip ? (
                  <button type="button" className="st-btn ghost icon sm" title="Put this in the selected text" onClick={() => replaceText(t.value)}><Replace className="w-3.5 h-3.5" /></button>
                ) : (
                  <button type="button" className="st-btn ghost icon sm" title="Add as a text clip" onClick={() => addText(t.value)}><Plus className="w-3.5 h-3.5" /></button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <Hint>No saved text in this kit. Add your name, website or handles on the Brand kit page.</Hint>
        )}
      </Section>
    </div>
  );
}

function Hint({ children }) {
  return <p className="st-label">{children}</p>;
}

function Empty({ title, body, action }) {
  return (
    <div className="h-full flex flex-col items-center justify-center text-center gap-2 px-6">
      <span className="w-10 h-10 rounded-xl flex items-center justify-center mb-1" style={{ background: 'var(--s-raised)', color: 'var(--s-dim)' }}><Palette className="w-5 h-5" /></span>
      <p className="text-[13px] font-semibold">{title}</p>
      <p className="st-label leading-relaxed">{body}</p>
      {action && <a className="st-btn primary sm mt-2" href="/brand" target="_blank" rel="noreferrer">{action}</a>}
    </div>
  );
}
