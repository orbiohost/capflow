'use client';

/*
 * Font picker for text clips: one searchable list with the brand kit fonts, the user's
 * favourites (star any font; they follow the account), fonts already in this project and the
 * built-in ones, each shown in its own face. Any Google font can be used by name, and font
 * files can be uploaded.
 *
 * onPick(family, addToDoc) — addToDoc(draft) registers the font in the project when it is new.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from '../portalHost';
import { Check, ChevronDown, Search, Star, Upload } from 'lucide-react';
import { FONT_FAMILIES } from '../../engine/catalog';
import { db } from '../../db';
import { uid } from '../../model';
import { useOpenStudio as useStudio } from '../../store';
import { pickFiles } from '../ui';
import { usePhoneSheet } from '@/components/phoneSheet';
import { brandFonts, useBrand } from '@/features/brand/store';
import { fetchBrandFontFile, familyFromFile, googleFontCatalog, loadBrandFont, loadGoogleFont } from '@/features/brand/fonts';

const ROLE = { heading: 'Heading', body: 'Body', accent: 'Accent' };
const CATEGORY = { s: 'Sans', r: 'Serif', d: 'Display', h: 'Script', m: 'Mono' };
const PAGE = 120; // rows of the full catalogue rendered at a time; more as the list scrolls

/**
 * Get a font ready for a project: a brand font file is copied onto this device (like an uploaded
 * font), a Google font starts loading. Resolves to addToDoc(draft), which lists it in the project.
 */
export async function fontAdder(font, assets) {
  let entry = { family: font.family, kind: 'google' };
  if (font.kind === 'custom') {
    const asset = assets.find((a) => a.id === font.assetId);
    if (!asset) throw new Error('This brand font file is missing');
    const mediaId = `bf_${asset.id}`;
    if (!(await db.getBlob(mediaId))) await db.putBlob(mediaId, await fetchBrandFontFile(asset));
    entry = { family: font.family, kind: 'custom', mediaId };
  } else if (!FONT_FAMILIES.includes(font.family)) loadGoogleFont(font.family);
  return (d) => {
    if (!FONT_FAMILIES.includes(font.family) && !d.fonts.some((f) => f.family === font.family)) d.fonts.push(entry);
  };
}

export function FontPicker({ value, onPick }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button ref={ref} type="button" className="st-fontbtn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Font">
        <span className="truncate" style={{ fontFamily: value }}>{value}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-60" />
      </button>
      {open && <FontMenu anchor={ref.current} value={value} onPick={onPick} onClose={close} />}
    </>
  );
}

function FontMenu({ anchor, value, onPick, onClose }) {
  const projectFonts = useStudio((s) => s.doc.fonts || []);
  const kits = useBrand((s) => s.kits);
  const assets = useBrand((s) => s.assets);
  const favorites = useBrand((s) => s.library.favoriteFonts);
  const signedOut = useBrand((s) => s.status === 'signedOut');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(null);
  const [pos, setPos] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [limit, setLimit] = useState(PAGE);
  const box = useRef(null);
  const search = useRef(null);
  const list = useRef(null);
  // phones: a sheet above the keyboard; the search box waits for a tap (no keyboard popping up)
  const phone = usePhoneSheet(onClose);

  useEffect(() => {
    let live = true;
    googleFontCatalog()
      .then((c) => live && setCatalog(c.list))
      .catch((e) => console.warn('[studio] font list failed', e));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => setLimit(PAGE), [q]);

  useEffect(() => {
    useBrand.getState().load();
    if (!phone) search.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const brand = brandFonts(kits);
  // make every font in the list show in its own face
  useEffect(() => {
    for (const f of brand) loadBrandFont(f, assets);
    for (const f of favorites) if (!FONT_FAMILIES.includes(f)) loadGoogleFont(f);
  }, [brand.length, assets.length, favorites.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const r = anchor?.getBoundingClientRect();
    if (!r) return;
    const w = Math.max(260, r.width);
    const h = Math.min(420, window.innerHeight - 24);
    const below = r.bottom + 6 + h <= window.innerHeight - 8;
    setPos({ left: Math.min(r.left, window.innerWidth - w - 8), top: below ? r.bottom + 6 : Math.max(8, r.top - 6 - h), width: w, maxHeight: h });
  }, [anchor]);

  useEffect(() => {
    const onDown = (e) => !box.current?.contains(e.target) && !anchor?.contains(e.target) && onClose();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);

  const custom = projectFonts.filter((f) => !FONT_FAMILIES.includes(f.family));
  const match = (name) => !q.trim() || name.toLowerCase().includes(q.trim().toLowerCase());
  const sections = useMemo(() => {
    const seen = new Set();
    // each font once, in the first section it belongs to
    const take = (items) =>
      items.filter((it) => {
        if (!match(it.family) || seen.has(it.family)) return false;
        seen.add(it.family);
        return true;
      });
    return [
      ['Brand', take(brand.map((f) => ({ family: f.family, tag: `${ROLE[f.role] || 'Font'} · ${f.kit}`, brand: f })))],
      ['Favourites', take(favorites.map((family) => ({ family })))],
      ['In this project', take(custom.map((f) => ({ family: f.family, tag: f.kind === 'custom' ? 'Uploaded' : 'Google' })))],
      ['All fonts', take([...FONT_FAMILIES.map((family) => ({ family })), ...catalog.map((f) => ({ family: f.family, tag: CATEGORY[f.category] }))])],
    ].filter(([, items]) => items.length);
  }, [q, brand, favorites, custom, catalog]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = sections.reduce((n, [, items]) => n + items.length, 0);

  // each row's face loads when the row scrolls into view, so the full catalogue stays cheap
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          seen.unobserve(e.target);
          const family = e.target.dataset.family;
          if (family && !FONT_FAMILIES.includes(family)) loadGoogleFont(family);
        }
      },
      { root, rootMargin: '200px 0px' },
    );
    root.querySelectorAll('[data-family]').forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, [sections, limit]);
  const onScroll = (e) => {
    const el = e.currentTarget;
    if (limit < total && el.scrollTop + el.clientHeight > el.scrollHeight - 400) setLimit((n) => n + PAGE);
  };
  const known = sections.some(([, items]) => items.some((it) => it.family.toLowerCase() === q.trim().toLowerCase()));

  const choose = async (item) => {
    const family = item.family;
    const inProject = FONT_FAMILIES.includes(family) || projectFonts.some((f) => f.family === family);
    if (inProject) {
      onPick(family);
      onClose();
      return;
    }
    try {
      setBusy(family);
      onPick(family, await fontAdder(item.brand || { family, kind: 'google' }, assets));
      onClose();
    } catch (e) {
      useStudio.getState().notify(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const upload = async () => {
    const [file] = await pickFiles({ accept: '.ttf,.otf,.woff,.woff2', multiple: false });
    if (!file) return;
    const family = familyFromFile(file.name);
    const key = uid('font_');
    await db.putBlob(key, file);
    onPick(family, (d) => {
      if (!d.fonts.some((f) => f.family === family)) d.fonts.push({ family, kind: 'custom', mediaId: key });
    });
    onClose();
  };

  const host = portalHost(anchor);
  return createPortal(
    <div ref={box} className={`st-fontmenu${phone ? ' ph-sheet' : ''}`} role="listbox" aria-label="Fonts" style={phone ? undefined : pos ? { left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight } : { left: -9999, top: -9999 }}>
      <div className="st-fontmenu-search">
        <Search className="w-3.5 h-3.5 shrink-0" />
        <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search fonts" spellCheck={false} onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const first = sections[0]?.[1][0];
            if (first) choose(first);
            else if (q.trim()) choose({ family: q.trim() });
          }
        }} />
      </div>
      <div ref={list} className="st-fontmenu-list st-scroll" onScroll={onScroll}>
        {sections.map(([title, items], si) => {
          const before = sections.slice(0, si).reduce((n, [, x]) => n + x.length, 0);
          const shown = items.slice(0, Math.max(0, limit - before));
          if (!shown.length) return null;
          return (
          <div key={title}>
            <div className="st-fontmenu-sech">{title}{title === 'All fonts' && catalog.length > 0 && <span className="st-fontrow-tag"> {items.length}</span>}</div>
            {shown.map((it) => {
              const fav = favorites.includes(it.family);
              return (
                <div key={it.family} data-family={it.family} className="st-fontrow" role="option" aria-selected={it.family === value} data-on={it.family === value || undefined} onClick={() => choose(it)}>
                  <span className="st-fontrow-check">{it.family === value && <Check className="w-3.5 h-3.5" />}</span>
                  <span className="st-fontrow-name" style={{ fontFamily: it.family }}>{busy === it.family ? 'Loading…' : it.family}</span>
                  {it.tag && <span className="st-fontrow-tag">{it.tag}</span>}
                  {!signedOut && (
                    <button
                      type="button"
                      className="st-fontrow-star"
                      data-on={fav || undefined}
                      title={fav ? 'Remove from favourites' : 'Add to favourites'}
                      aria-label={fav ? `Remove ${it.family} from favourites` : `Add ${it.family} to favourites`}
                      onClick={(e) => {
                        e.stopPropagation();
                        useBrand.getState().toggleFavoriteFont(it.family);
                      }}
                    >
                      <Star className="w-3.5 h-3.5" fill={fav ? 'currentColor' : 'none'} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          );
        })}
        {q.trim() && !known && (
          <div className="st-fontrow" role="option" aria-selected={false} onClick={() => choose({ family: q.trim() })}>
            <span className="st-fontrow-check" />
            <span className="st-fontrow-name">Use Google font “{q.trim()}”</span>
          </div>
        )}
        {!sections.length && !q.trim() && <p className="st-fontmenu-empty">No fonts</p>}
      </div>
      <div className="st-fontmenu-foot">
        <button type="button" onClick={upload}><Upload className="w-3.5 h-3.5" />Upload a font file</button>
        {!signedOut && <a href="/brand" target="_blank" rel="noreferrer">Brand fonts</a>}
      </div>
    </div>,
    host,
  );
}
