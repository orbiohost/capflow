'use client';
/*
 * The one effects library: the Effects panel, the "+ Add effect" popover in Effect Controls and
 * the Advanced timeline's Effects & Presets button all use it.
 *
 *   search · one row of chips (Favourites, Recent, Trending, categories, Filters, Overlays,
 *   Transitions) · a grid of thumbnails
 *
 * Click a tile: add it to the selected clip (or the top clip under the playhead). Hover a tile for a
 * moment: try it on the preview without changing the project. Drag a tile onto a clip in the
 * timeline. ☆ keeps it under Favourites.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Flame, Layers, Search, Sparkles, Star, Trash2, X } from 'lucide-react';
import { useStudio } from '../../store';
import { openEffectControls } from '../../actions';
import { useT } from '../../i18n';
import { getPlayer } from '../../engine/player';
import { perfProfile } from '../../engine/perf';
import { askText } from '../ui';
import { presetFrom } from '../../advanced/presets';
import { compAt } from '../../advanced/comp';
import { THUMB_H, THUMB_W, captureBase, onBaseChange, renderThumb, requestThumb } from '../FxPreview';
import { EFFECT_MIME } from '../Timeline';
import { TransitionsPanel } from '../panels/LibraryPanels';
import './effectsLibrary.css';
import { applyItem, applyToAdjustment, itemsFor, libraryChips, libraryItems, targetsFor, toggleFavourite, withItem } from './library';

const S = () => useStudio.getState();
const HOVER_TRY_MS = 250;
const NONE = [];

/**
 * popover: shown for one clip (`ids`), closed after a pick (`onClose`); no overlays or transitions.
 * path: Advanced, the composition the clips are in. onGfx(type): the Advanced timeline adds its
 * own way (it opens the new effect's rows).
 */
export function EffectsLibrary({ popover = false, ids = null, path = NONE, onClose, onGfx, onPresetApplied }) {
  const t = useT();
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const favs = useStudio((s) => s.prefs.fxFavs) || NONE;
  const recent = useStudio((s) => s.prefs.fxRecent) || NONE;
  const presets = useStudio((s) => s.prefs.fxPresets) || NONE;
  const items = useMemo(() => libraryItems(advanced, { withOverlays: !popover, presets }), [advanced, popover, presets]);
  const chips = useMemo(() => libraryChips(advanced, { withOverlays: !popover, withTransitions: !popover }), [advanced, popover]);
  const [chip, setChip] = useState(() => (favs.length ? 'fav' : recent.length ? 'recent' : 'Trending'));
  const [query, setQuery] = useState('');
  const [needClip, setNeedClip] = useState(null); // an item clicked with no clip to put it on
  const [hovered, setHovered] = useState(null);
  const shown = chip === 'Transitions' && !query.trim() ? null : itemsFor(items, chip, query, { favs, recent });
  // what the item already on the selected clip (a tick on its tile)
  const appliedKey = useStudio((s) => {
    const id = ids?.[0] || s.selection[s.selection.length - 1];
    const c = id && compAt(s.doc, path).clips.find((x) => x.id === id);
    if (!c) return '';
    return [...(c.effects || []).map((e) => `effect:${e.type}`), ...(c.gfx || []).map((e) => `gfx:${e.type}`), c.color?.filter ? `filter:${c.color.filter}` : ''].join('|');
  });
  const applied = useMemo(() => new Set(appliedKey.split('|')), [appliedKey]);

  // thumbnails show the frame under the playhead: grab it now and again after seeking
  useEffect(() => {
    captureBase();
    let timer;
    const off = useStudio.subscribe((s, p) => {
      if (s.time === p.time || s.playing) return;
      clearTimeout(timer);
      timer = setTimeout(captureBase, 600);
    });
    return () => {
      clearTimeout(timer);
      off();
      getPlayer()?.setTrial(null);
    };
  }, []);

  // hover to try: after a short pause the preview shows the item on its target, until the pointer leaves
  const tryTimer = useRef(0);
  const canTry = perfProfile().tier !== 'low';
  const startTry = (item, e) => {
    if (!canTry || e.pointerType !== 'mouse' || item.kind === 'overlay' || item.kind === 'preset') return;
    clearTimeout(tryTimer.current);
    tryTimer.current = setTimeout(() => {
      const { ids: target } = targetsFor(item, ids, path);
      if (!target.length || path.length) return;
      getPlayer()?.setTrial((doc) => target.reduce((d, id) => withItem(d, item, id), doc));
    }, HOVER_TRY_MS);
  };
  const endTry = () => {
    clearTimeout(tryTimer.current);
    getPlayer()?.setTrial(null);
  };

  const pick = (item) => {
    endTry();
    setNeedClip(null);
    if (item.kind === 'gfx' && onGfx) {
      onClose?.();
      return onGfx(item.id);
    }
    const r = applyItem(item, { ids, path });
    if (r.none) return setNeedClip(item);
    onClose?.();
    if (item.kind === 'preset') onPresetApplied?.();
    // show what was added: Effect Controls, opened on the new (or the existing) card
    const focus = r.added.find(([, sec]) => sec) || r.existing;
    if (focus && !path.length) openEffectControls(focus[0], focus[1]);
  };

  const savePreset = async () => {
    const id = ids?.[0] || S().selection[S().selection.length - 1];
    const src = id && compAt(S().doc, path).clips.find((c) => c.id === id && c.gfx?.length);
    if (!src) return S().notify('Select a layer that has effects to save them as a preset');
    onClose?.();
    const name = await askText({ title: 'Save effect preset', label: 'Preset name', value: `${src.name || 'Layer'} look` });
    if (!name) return;
    S().setPref('fxPresets', [...presets.filter((p) => p.name !== name), presetFrom(src, name)]);
    S().notify(`Saved “${name}”`);
  };

  return (
    <div className={`fxl ${popover ? 'fxl-pop' : ''}`} onKeyDown={(e) => e.stopPropagation()} onMouseLeave={endTry}>
      <div className="fxl-bar">
        <div className="st-sticker-search">
          <Search className="w-3.5 h-3.5 shrink-0" />
          <input autoFocus={popover} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search effects')} aria-label={t('Search effects')}
            onKeyDown={(e) => {
              if (e.key === 'Escape') (query ? setQuery('') : onClose?.());
              if (e.key === 'Enter' && shown?.[0]) pick(shown[0]);
            }} />
          {query && <button type="button" title={t('Clear')} aria-label={t('Clear')} onClick={() => setQuery('')}><X className="w-3.5 h-3.5" /></button>}
        </div>
        <div className="fxl-chips" role="tablist" aria-label={t('Categories')}>
          {chips.map(([id, label]) => (
            <button key={id} type="button" role="tab" className="st-chip" aria-pressed={!query.trim() && chip === id} onClick={() => (setChip(id), setQuery(''))}>
              {id === 'Trending' && <Flame className="w-3 h-3" style={{ color: 'var(--warn, #ff9f0a)' }} />}
              {id === 'fav' && <Star className="w-3 h-3" />}
              {t(label)}
            </button>
          ))}
        </div>
        {needClip && (
          <div className="fxl-need" role="alert">
            <span className="flex-1">{t('Select a clip first')}</span>
            <button type="button" className="st-btn sm" onClick={() => {
              const r = applyToAdjustment(needClip);
              setNeedClip(null);
              onClose?.();
              if (r.ids[0]) openEffectControls(r.ids[0]);
            }}><Layers className="w-3.5 h-3.5" />{t('Use an adjustment layer')}</button>
            <button type="button" className="ec-icon" onClick={() => setNeedClip(null)} aria-label={t('Close')}><X className="w-3.5 h-3.5" /></button>
          </div>
        )}
      </div>

      <div className="fxl-body">
        {shown === null ? (
          <TransitionsPanel embedded />
        ) : !shown.length ? (
          <p className="fxl-empty">
            {query.trim() ? `${t('Nothing matches')} “${query.trim()}”.` : chip === 'fav' ? t('Star an effect (☆) to keep it here.') : chip === 'recent' ? t('Effects you use show up here.') : t('Nothing here.')}
          </p>
        ) : (
          <div className="st-fx-grid">
            {shown.map((item) => (
              <Tile key={item.key} item={item} fav={favs.includes(item.key)} applied={applied.has(item.key)} hovered={hovered === item.key}
                onHover={(on, e) => {
                  setHovered(on ? item.key : null);
                  if (on) startTry(item, e);
                  else endTry();
                }}
                onPick={() => pick(item)} />
            ))}
          </div>
        )}
        {advanced && chip === 'Presets' && !query.trim() && (
          <button type="button" className="st-fx-adjust" onClick={savePreset}>
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="flex-1 text-left">{t('Save the selected layer’s effects as a preset')}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function Tile({ item, fav, applied, hovered, onHover, onPick }) {
  const t = useT();
  const kind = item.kind === 'preset' ? null : item.kind === 'effect' ? 'effect' : item.kind;
  const del = (e) => {
    e.stopPropagation();
    S().setPref('fxPresets', (S().prefs.fxPresets || []).filter((x) => x.name !== item.id));
  };
  return (
    <button
      type="button"
      className="st-fx"
      aria-pressed={applied}
      title={`${item.name}: ${t('click to add')}${item.kind === 'overlay' || item.kind === 'preset' ? '' : `, ${t('or drag onto a clip')}`}`}
      draggable={item.kind !== 'overlay' && item.kind !== 'preset'}
      onDragStart={(e) => e.dataTransfer.setData(EFFECT_MIME, item.key)}
      onClick={onPick}
      onPointerEnter={(e) => onHover(true, e)}
      onPointerLeave={(e) => onHover(false, e)}
      onFocus={(e) => onHover(true, e)}
      onBlur={(e) => onHover(false, e)}
    >
      <span className="st-fx-frame">
        {kind ? <Thumb kind={kind} id={item.id} playing={hovered} /> : <span className="fxl-icon"><Sparkles className="w-5 h-5" /></span>}
        {item.hot && !applied && <span className="st-tr-hot" title={t('Trending')}><Flame className="w-2.5 h-2.5" /></span>}
        {applied && <span className="st-fx-check" aria-label={t('Applied')}><Check className="w-3 h-3" strokeWidth={3} /></span>}
        <span role="button" tabIndex={-1} className={`fxl-star ${fav ? 'on' : ''}`} title={fav ? t('Remove from favourites') : t('Add to favourites')} aria-label={fav ? t('Remove from favourites') : t('Add to favourites')}
          onClick={(e) => {
            e.stopPropagation();
            toggleFavourite(item.key);
          }}>
          <Star className="w-3 h-3" fill={fav ? 'currentColor' : 'none'} />
        </span>
      </span>
      <span className="st-fx-name">
        <span className="truncate">{item.name}</span>
        {item.pro && <span className="st-fx-tag">Pro</span>}
        {item.mine && <span role="button" tabIndex={-1} className="fxl-del" title={t('Delete this preset')} onClick={del}><Trash2 className="w-3 h-3" /></span>}
      </span>
    </button>
  );
}

/**
 * A tile's picture: drawn once it scrolls into view, one tile per idle moment (cached); animated
 * only while hovered or focused, and not on low-end devices.
 */
function Thumb({ kind, id, playing }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return setVisible(true);
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '120px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx || !visible) return undefined;
    let cancel = () => {};
    const still = () => {
      cancel();
      cancel = requestThumb(kind, id, (img) => {
        ctx.clearRect(0, 0, THUMB_W, THUMB_H);
        ctx.drawImage(img, 0, 0);
      });
    };
    const off = onBaseChange(still);
    if (!playing || perfProfile().tier === 'low') {
      still();
      return () => (cancel(), off());
    }
    let raf;
    const t0 = performance.now();
    const tick = (now) => {
      renderThumb(ctx, kind, id, 0.6 + (now - t0) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // when hovering ends the effect runs again and draws the still
    return () => {
      cancelAnimationFrame(raf);
      cancel();
      off();
    };
  }, [kind, id, playing, visible]);
  return <canvas ref={ref} width={THUMB_W} height={THUMB_H} className="st-fx-canvas" />;
}
