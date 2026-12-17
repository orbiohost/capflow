'use client';

/*
 * Brand kit page: the logos, colours, gradients, fonts and reusable text a user puts on their videos.
 * Everything saves as it is edited and shows up in the Studio (Brand tool, colour and font
 * pickers, saved text).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, Plus, Trash2, Type, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { ColorButton, solidHex } from '@/components/color/ColorPicker';
import { FONT_FAMILIES } from '@/features/studio/engine/catalog';
import { inputClass } from '@/features/account/ui';
import { cn } from '@/lib/cn';
import { emptyKitData, useBrand } from './store';
import { familyFromFile, googleFontCatalog, loadBrandFont } from './fonts';
import { PaintButton } from '@/features/studio/ui-kit/paint';
import { paintToCss } from '@/features/studio/ui-kit/swatches';
import { gradientFrom, isGradient } from '@/features/studio/engine/paint';
import '@/features/studio/ui-kit/ui-kit.css';

const FONT_ROLES = [
  ['heading', 'Heading', 'Titles, hooks and big text'],
  ['body', 'Body', 'Captions and smaller text'],
  ['accent', 'Accent', 'Optional: a third face for highlights'],
];
const TEXT_SUGGESTIONS = ['Brand name', 'Tagline', 'Website', 'Instagram', 'YouTube', 'X / Twitter', 'Phone', 'Email', 'Call to action'];
const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml,image/gif';
const FONT_ACCEPT = '.ttf,.otf,.woff,.woff2';

export function BrandKitPage() {
  const status = useBrand((s) => s.status);
  const kits = useBrand((s) => s.kits);
  const saving = useBrand((s) => s.saving);
  const [kitId, setKitId] = useState(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    useBrand.getState().load(true);
    const wanted = new URLSearchParams(window.location.search).get('kit');
    if (wanted) setKitId(wanted);
  }, []);

  const kit = kits.find((k) => k.id === kitId) || kits[0] || null;

  const create = async () => {
    setCreating(true);
    try {
      const k = await useBrand.getState().createKit(kits.length ? `Brand ${kits.length + 1}` : 'My brand', emptyKitData());
      setKitId(k.id);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="max-w-[1080px]">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] text-white">Brand kit</h1>
          <p className="mt-1 text-[13.5px] text-white/45 max-w-xl">
            Your logos, colours, fonts and the details you add to every video. They show up in the Studio&apos;s Brand tool and in every colour and font picker.
          </p>
        </div>
        {kit && (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-white/40 tabular-nums" aria-live="polite">
            {saving > 0 ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Saving…</> : <><Check className="w-3.5 h-3.5" />Saved</>}
          </span>
        )}
      </div>

      {status === 'signedOut' ? (
        <EmptyCard title="Sign in to create a brand kit" body="Brand kits are kept in your account, so they're the same on every device." />
      ) : !kits.length ? (
        status === 'ready' || status === 'error' ? (
          <EmptyCard
            title="Create your brand kit"
            body="Add your logo, brand colours and fonts once, plus the text you type into every video: your name, website and handles."
            action={<Button variant="primary" onClick={create} disabled={creating}>{creating ? <Loader2 className="animate-spin" /> : <Plus />}Create brand kit</Button>}
          />
        ) : (
          <div className="py-24 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-white/30" /></div>
        )
      ) : (
        <>
          <div className="flex items-center gap-2 mb-2 overflow-x-auto pb-1" role="tablist" aria-label="Brand kits">
            {kits.map((k) => (
              <button
                key={k.id}
                type="button"
                role="tab"
                aria-selected={k.id === kit.id}
                onClick={() => setKitId(k.id)}
                className={cn(
                  'h-9 px-4 rounded-full text-[13px] font-medium whitespace-nowrap border transition-colors',
                  k.id === kit.id ? 'bg-white/[0.1] border-white/[0.14] text-white' : 'border-transparent text-white/55 hover:text-white hover:bg-white/[0.05]',
                )}
              >
                {k.name}
              </button>
            ))}
            <Button variant="ghost" size="sm" onClick={create} disabled={creating} className="rounded-full">
              {creating ? <Loader2 className="animate-spin" /> : <Plus />}New kit
            </Button>
          </div>
          <KitEditor key={kit.id} kit={kit} onDeleted={() => setKitId(null)} />
        </>
      )}
    </div>
  );
}

function EmptyCard({ title, body, action }) {
  return (
    <div className="rounded-[18px] border border-dashed border-white/[0.12] px-6 py-16 text-center">
      <div className="mx-auto mb-4 w-12 h-12 rounded-2xl bg-white/[0.06] flex items-center justify-center">
        <ImagePlus className="w-5 h-5 text-white/50" />
      </div>
      <h2 className="text-[16px] font-semibold text-white">{title}</h2>
      <p className="mt-1.5 mx-auto max-w-md text-[13.5px] leading-relaxed text-white/45">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

function Section({ title, description, children }) {
  return (
    <section className="grid gap-5 md:grid-cols-[220px_1fr] md:gap-10 py-8 border-t border-white/[0.07] first:border-t-0">
      <div>
        <h2 className="text-[15px] font-semibold text-white">{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-white/45">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function KitEditor({ kit, onDeleted }) {
  const assets = useBrand((s) => s.assets);
  const update = (fn) => useBrand.getState().updateKit(kit.id, fn);
  const data = kit.data;

  const remove = async () => {
    const sure = await confirmDialog('Projects that already use its logos, colours or fonts keep them. This can’t be undone.', {
      title: `Delete "${kit.name}"?`,
      confirmLabel: 'Delete kit',
      danger: true,
    });
    if (!sure) return;
    try {
      await useBrand.getState().deleteKit(kit.id);
      onDeleted();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div>
      <Section title="Name" description="Shown in the Studio when you have more than one kit.">
        <input className={cn(inputClass, 'max-w-sm')} value={kit.name} maxLength={60} onChange={(e) => useBrand.getState().updateKit(kit.id, { name: e.target.value })} aria-label="Kit name" />
      </Section>
      <Section title="Logos & images" description="PNG with a transparent background works best for logos. Click one in the Studio to put it on your video.">
        <Logos data={data} assets={assets} update={update} />
      </Section>
      <Section title="Colours" description="Your brand palette. It appears first in every colour picker in the editor.">
        <Colors data={data} update={update} />
      </Section>
      <Section title="Gradients" description="Brand gradients show first in the Studio's gradient editor, for shapes, text, solids and backgrounds.">
        <Gradients data={data} update={update} />
      </Section>
      <Section title="Fonts" description="Any Google font by name, or upload your own font files.">
        <Fonts data={data} assets={assets} update={update} />
      </Section>
      <Section title="Saved text" description="Things you type into every video. Insert them from the text inspector or the Brand tool.">
        <Texts data={data} update={update} />
      </Section>
      <Section title="Delete kit">
        <Button variant="danger-outline" size="sm" onClick={remove}><Trash2 />Delete this brand kit</Button>
      </Section>
    </div>
  );
}

// ---- logos -------------------------------------------------------------------------------------

function Logos({ data, assets, update }) {
  const input = useRef(null);
  const [uploads, setUploads] = useState([]); // { id, name, progress }
  const [over, setOver] = useState(false);
  const logos = (data.logos || []).map((id) => assets.find((a) => a.id === id)).filter(Boolean);

  const add = async (files) => {
    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        toast.error(`${file.name} is not an image`);
        continue;
      }
      const id = `${file.name}-${file.size}-${Date.now()}`;
      setUploads((u) => [...u, { id, name: file.name, progress: 0 }]);
      try {
        const asset = await useBrand.getState().uploadAsset(file, 'logo', (progress) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, progress } : x))));
        update((d) => ({ ...d, logos: [...(d.logos || []), asset.id] }));
      } catch (e) {
        toast.error(e.message);
      } finally {
        setUploads((u) => u.filter((x) => x.id !== id));
      }
    }
  };
  const removeLogo = async (asset) => {
    const sure = await confirmDialog('It is removed from your account. Videos that already use it keep their copy.', { title: `Remove ${asset.name}?`, confirmLabel: 'Remove', danger: true });
    if (sure) useBrand.getState().deleteAsset(asset.id).catch((e) => toast.error(e.message));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        add([...e.dataTransfer.files]);
      }}
      className={cn('grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-3 rounded-[14px] transition-colors', over && 'ring-2 ring-brand/50 ring-offset-4 ring-offset-transparent')}
    >
      {logos.map((a) => (
        <div key={a.id} className="group relative aspect-square rounded-[12px] border border-white/[0.08] bg-[repeating-conic-gradient(rgba(255,255,255,0.04)_0_25%,transparent_0_50%)] bg-[length:14px_14px] p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={a.url} alt={a.name} className="w-full h-full object-contain" loading="lazy" />
          <button type="button" onClick={() => removeLogo(a)} title={`Remove ${a.name}`} aria-label={`Remove ${a.name}`} className="absolute top-1.5 right-1.5 w-7 h-7 rounded-lg flex items-center justify-center bg-black/70 text-white/80 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity">
            <X className="w-3.5 h-3.5" />
          </button>
          <span className="absolute left-2 right-2 bottom-1.5 text-[10.5px] text-white/50 truncate opacity-0 group-hover:opacity-100 transition-opacity">{a.name}</span>
        </div>
      ))}
      {uploads.map((u) => (
        <div key={u.id} className="aspect-square rounded-[12px] border border-white/[0.08] bg-white/[0.03] flex flex-col items-center justify-center gap-2 px-3">
          <Loader2 className="w-4 h-4 animate-spin text-white/50" />
          <div className="w-full h-1 rounded-full bg-white/[0.08] overflow-hidden"><div className="h-full bg-brand transition-all" style={{ width: `${Math.round(u.progress * 100)}%` }} /></div>
          <span className="text-[10.5px] text-white/40 truncate max-w-full">{u.name}</span>
        </div>
      ))}
      <button type="button" onClick={() => input.current?.click()} className="aspect-square rounded-[12px] border border-dashed border-white/[0.14] text-white/45 hover:text-white hover:border-white/30 hover:bg-white/[0.03] flex flex-col items-center justify-center gap-1.5 transition-colors">
        <Upload className="w-4 h-4" />
        <span className="text-[12px] font-medium">Upload</span>
        <span className="text-[10.5px] text-white/30">or drop files</span>
      </button>
      <input ref={input} type="file" accept={IMAGE_ACCEPT} multiple className="hidden" onChange={(e) => (add([...e.target.files]), (e.target.value = ''))} />
    </div>
  );
}

// ---- colours -----------------------------------------------------------------------------------

function Colors({ data, update }) {
  const colors = data.colors || [];
  const set = (i, patch) => update((d) => ({ ...d, colors: d.colors.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const add = (hex) => update((d) => ({ ...d, colors: [...(d.colors || []), { name: '', hex: solidHex(hex) }] }));
  const removeAt = (i) => update((d) => ({ ...d, colors: d.colors.filter((_, j) => j !== i) }));
  // "Add colour" opens the picker; what was picked joins the palette when it closes
  const [draft, setDraft] = useState(null);

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
      {colors.map((c, i) => (
        <div key={i} className="group rounded-[12px] border border-white/[0.08] bg-white/[0.03] overflow-hidden">
          <ColorButton value={c.hex} onChange={(hex) => set(i, { hex: solidHex(hex) })} title="Change colour" className="block w-full h-16" style={{ background: c.hex }}>
            <span className="sr-only">Change colour</span>
          </ColorButton>
          <div className="flex items-center gap-1 p-2">
            <div className="min-w-0 flex-1">
              <input value={c.name} placeholder="Name" maxLength={40} onChange={(e) => set(i, { name: e.target.value })} className="w-full bg-transparent text-[12.5px] font-medium text-white placeholder-white/30 focus:outline-none" aria-label="Colour name" />
              <span className="block text-[11px] font-mono uppercase text-white/40">{c.hex}</span>
            </div>
            <button type="button" onClick={() => removeAt(i)} title="Remove colour" aria-label="Remove colour" className="w-7 h-7 rounded-lg flex items-center justify-center text-white/35 hover:text-white hover:bg-white/[0.07] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ))}
      <ColorButton
        value={draft || '#ffffff'}
        onChange={setDraft}
        onClose={() => {
          if (draft) add(draft);
          setDraft(null);
        }}
        title="Add a colour"
        className="min-h-[106px] rounded-[12px] border border-dashed border-white/[0.14] text-white/45 hover:text-white hover:border-white/30 hover:bg-white/[0.03] flex flex-col items-center justify-center gap-1.5 transition-colors"
        style={draft ? { background: draft, borderStyle: 'solid' } : undefined}
      >
        {!draft && <Plus className="w-4 h-4" />}
        <span className="text-[12px] font-medium" style={draft ? { color: '#fff', textShadow: '0 1px 2px rgba(0,0,0,.6)' } : undefined}>{draft ? 'Close the picker to add' : 'Add colour'}</span>
      </ColorButton>
    </div>
  );
}

// ---- gradients ---------------------------------------------------------------------------------

function Gradients({ data, update }) {
  const list = data.gradients || [];
  const set = (i, g) => update((d) => ({ ...d, gradients: (d.gradients || []).map((x, j) => (j === i ? g : x)) }));
  const add = () => {
    const [a, b] = data.colors || [];
    const g = gradientFrom(a?.hex || '#ff6b35');
    if (b?.hex) g.stops[1].color = b.hex;
    update((d) => ({ ...d, gradients: [...(d.gradients || []), g] }));
  };
  const removeAt = (i) => update((d) => ({ ...d, gradients: (d.gradients || []).filter((_, j) => j !== i) }));
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
      {list.map((g, i) => (
        <div key={i} className="group rounded-[12px] border border-white/[0.08] bg-white/[0.03] overflow-hidden">
          <div className="h-16" style={{ background: paintToCss(g) }} />
          <div className="flex items-center gap-1.5 p-2">
            <input value={g.name || ''} placeholder="Name" maxLength={40} onChange={(e) => set(i, { ...g, name: e.target.value })} className="min-w-0 flex-1 bg-transparent text-[12.5px] font-medium text-white placeholder-white/30 focus:outline-none" aria-label="Gradient name" />
            <PaintButton value={g} label="Edit gradient" allowNone={false} width={28} height={18}
              onChange={(v) => set(i, isGradient(v) ? { ...v, name: g.name } : { ...gradientFrom(v), name: g.name })} />
            <button type="button" onClick={() => removeAt(i)} title="Remove gradient" aria-label="Remove gradient" className="w-7 h-7 rounded-lg flex items-center justify-center text-white/35 hover:text-white hover:bg-white/[0.07] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ))}
      {list.length < 24 && (
        <button type="button" onClick={add} className="min-h-[106px] rounded-[12px] border border-dashed border-white/[0.14] text-white/45 hover:text-white hover:border-white/30 hover:bg-white/[0.03] flex flex-col items-center justify-center gap-1.5 transition-colors">
          <Plus className="w-4 h-4" />
          <span className="text-[12px] font-medium">Add gradient</span>
        </button>
      )}
    </div>
  );
}

// ---- fonts -------------------------------------------------------------------------------------

function Fonts({ data, assets, update }) {
  const fonts = data.fonts || [];
  const [catalog, setCatalog] = useState([]);
  useEffect(() => {
    for (const f of fonts) loadBrandFont(f, assets);
  }, [fonts, assets]);
  useEffect(() => {
    googleFontCatalog().then((c) => setCatalog(c.list.map((f) => f.family)), () => {});
  }, []);
  const suggestions = useMemo(() => [...new Set([...FONT_FAMILIES, ...catalog])], [catalog]);

  const setRole = (role, font) =>
    update((d) => ({ ...d, fonts: [...(d.fonts || []).filter((f) => f.role !== role), ...(font ? [{ ...font, role }] : [])] }));

  return (
    <div className="flex flex-col gap-3">
      {FONT_ROLES.map(([role, label, hint]) => (
        <FontRow key={role} label={label} hint={hint} font={fonts.find((f) => f.role === role)} onChange={(font) => setRole(role, font)} />
      ))}
      <datalist id="brand-google-fonts">
        {suggestions.map((f) => <option key={f} value={f} />)}
      </datalist>
    </div>
  );
}

function FontRow({ label, hint, font, onChange }) {
  const [draft, setDraft] = useState(font?.kind === 'google' ? font.family : '');
  const [uploading, setUploading] = useState(false);
  const file = useRef(null);
  const commitGoogle = () => {
    const family = draft.trim();
    if (!family) return font?.kind === 'google' && onChange(null);
    if (family !== font?.family) onChange({ family, kind: 'google' });
  };
  const upload = async (f) => {
    if (!f) return;
    setUploading(true);
    try {
      const asset = await useBrand.getState().uploadAsset(f, 'font');
      onChange({ family: familyFromFile(f.name), kind: 'custom', assetId: asset.id });
      setDraft('');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-[12px] border border-white/[0.08] bg-white/[0.03] p-3 sm:p-4 grid gap-3 sm:grid-cols-[1fr_260px] sm:items-center">
      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-white/45">{label}</span>
          <span className="text-[11.5px] text-white/30 truncate">{hint}</span>
        </div>
        <p className="mt-1.5 text-[22px] leading-tight text-white truncate" style={{ fontFamily: font?.family || 'inherit' }}>
          {font ? 'The quick brown fox' : <span className="text-[14px] text-white/30">Not set</span>}
        </p>
        {font && <p className="mt-0.5 text-[11.5px] text-white/40">{font.family}{font.kind === 'custom' ? ' · uploaded' : ' · Google font'}</p>}
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          <input
            className={cn(inputClass, 'h-9 text-[13px]')}
            list="brand-google-fonts"
            placeholder="Google font, e.g. Poppins"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitGoogle}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            aria-label={`${label} font`}
          />
          {font && (
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" title="Clear" aria-label={`Clear ${label.toLowerCase()} font`} onClick={() => (onChange(null), setDraft(''))}>
              <X />
            </Button>
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={() => file.current?.click()} disabled={uploading}>
          {uploading ? <Loader2 className="animate-spin" /> : <Type />}Upload font file
        </Button>
        <input ref={file} type="file" accept={FONT_ACCEPT} className="hidden" onChange={(e) => (upload(e.target.files[0]), (e.target.value = ''))} />
      </div>
    </div>
  );
}

// ---- saved text --------------------------------------------------------------------------------

function Texts({ data, update }) {
  const texts = data.texts || [];
  const used = useMemo(() => new Set(texts.map((t) => t.label)), [texts]);
  const set = (i, patch) => update((d) => ({ ...d, texts: d.texts.map((t, j) => (j === i ? { ...t, ...patch } : t)) }));
  const add = (label = '') => update((d) => ({ ...d, texts: [...(d.texts || []), { label, value: '' }] }));
  const removeAt = (i) => update((d) => ({ ...d, texts: d.texts.filter((_, j) => j !== i) }));

  return (
    <div className="flex flex-col gap-2.5">
      {texts.map((t, i) => (
        <div key={i} className="group grid gap-2 sm:grid-cols-[170px_1fr_auto] items-start">
          <input className={cn(inputClass, 'h-9 text-[13px]')} value={t.label} placeholder="Label" maxLength={40} onChange={(e) => set(i, { label: e.target.value })} aria-label="Label" />
          <textarea
            className={cn(inputClass, 'h-auto min-h-[36px] py-2 text-[13px] leading-snug resize-y')}
            rows={Math.min(4, Math.max(1, t.value.split('\n').length))}
            value={t.value}
            placeholder={placeholderFor(t.label)}
            maxLength={2000}
            onChange={(e) => set(i, { value: e.target.value })}
            aria-label={t.label || 'Text'}
          />
          <Button variant="ghost" size="icon" className="h-9 w-9" title="Remove" aria-label="Remove" onClick={() => removeAt(i)}><X /></Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <Button variant="secondary" size="sm" onClick={() => add()}><Plus />Add text</Button>
        {TEXT_SUGGESTIONS.filter((s) => !used.has(s)).map((s) => (
          <button key={s} type="button" onClick={() => add(s)} className="h-8 px-3 rounded-lg text-[12.5px] text-white/50 hover:text-white hover:bg-white/[0.06] transition-colors">
            + {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function placeholderFor(label) {
  return {
    'Brand name': 'Acme Studio',
    Tagline: 'Stories worth sharing',
    Website: 'acme.com',
    Instagram: '@acme',
    YouTube: 'youtube.com/@acme',
    'X / Twitter': '@acme',
    Phone: '+91 98765 43210',
    Email: 'hello@acme.com',
    'Call to action': 'Follow for more',
  }[label] || 'Text';
}
