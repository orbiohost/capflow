'use client';
/*
 * The one effects library: the Effects panel, the "+ Add effect" popover in Effect Controls and
 * the Advanced timeline's Effects & Presets button all use it.
 *
 *   search · thumbnails or a small list (icon and name) · the categories as groups that open and
 *   close: Favourites, Recent, Trending, Blur, Distort... (Ctrl + click: all of them)
 *
 * Click a tile: add it to the selected clip (or the top clip under the playhead). Hover a tile for a
 * moment: try it on the preview without changing the project. Drag a tile onto a clip in the
 * timeline. ☆ keeps it under Favourites.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines, Blend, Check, ChevronDown, ChevronRight, Clapperboard, Droplet, Flame, KeyRound, Layers, LayoutGrid, List, Palette, Shapes, Sparkles, SlidersHorizontal, Star, Sun, Trash2, Tv, Waves, Wind, X,
} from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { openEffectControls } from '../../actions';
import { useT } from '../../i18n';
import { getPlayer } from '../../engine/player';
import { perfProfile } from '../../engine/perf';
import { askText } from '../ui';
import { animationFrom, hasAnimation, presetFrom } from '../../advanced/presets';
import { compAt } from '../../advanced/comp';
import { THUMB_H, THUMB_W, captureBase, onBaseChange, renderThumb, requestThumb } from '../FxPreview';
import { EFFECT_MIME } from '../Timeline';
import './effectsLibrary.css';
import { LibrarySearch } from '../panels/LibraryHeader';
import { applyItem, applyToAdjustment, libraryGroups, libraryItems, targetsFor, toggleFavourite, withItem } from './library';

const S = () => useStudio.getState();
const HOVER_TRY_MS = 250;
const NONE = [];

// the small list's icon: what kind of effect it is
const CAT_ICON = {
  Blur: Droplet, Distort: Waves, Stylize: Shapes, Color: Palette, Retro: Tv, Light: Sun, Motion: Wind, Matte: KeyRound, Audio: AudioLines,
  Presets: Sparkles, Behaviours: Clapperboard, Filters: SlidersHorizontal, Overlays: Blend,
};

/**
 * popover: shown for one clip (`ids`), closed after a pick (`onClose`); no overlays.
 * path: Advanced, the composition the clips are in. onGfx(type): the Advanced timeline adds its
 * own way (it opens the new effect's rows). onApplied(what applyItem returned, with `preset`): after any other item.
 */
export function EffectsLibrary({ popover = false, ids = null, path: fixedPath = null, onClose, onGfx, onApplied }) {
  const t = useT();
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const favs = useStudio((s) => s.prefs.fxFavs) || NONE;
  const recent = useStudio((s) => s.prefs.fxRecent) || NONE;
  const presets = useStudio((s) => s.prefs.fxPresets) || NONE;
  const items = useMemo(() => libraryItems(advanced, { withOverlays: !popover, presets }), [advanced, popover, presets]);
  const view = useStudio((s) => s.prefs.fxView);
  const opened = useStudio((s) => s.prefs.fxOpen);
  const [query, setQuery] = useState('');
  const [needClip, setNeedClip] = useState(null); // an item clicked with no clip to put it on
  const openPath = useStudio((s) => s.compPath);
  const path = fixedPath || openPath;
  const [hovered, setHovered] = useState(null);
  const groups = useMemo(() => libraryGroups(items, query, { favs, recent }), [items, query, favs, recent]);
  const searching = !!query.trim();
  const toggle = (id, e) => {
    const on = !opened[id];
    S().setPref('fxOpen', e.ctrlKey || e.metaKey ? Object.fromEntries(groups.map((g) => [g.id, on])) : { ...opened, [id]: on });
  };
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
      if (!target.length) return;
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
    onApplied?.({ ...r, preset: item.kind === 'preset' });
    // show what was added: Effect Controls, opened on the new (or the existing) card
    const focus = r.added.find(([, sec]) => sec) || r.existing;
    if (focus) openEffectControls(focus[0], focus[1]);
  };

  const savePreset = async (whole = false) => {
    const id = ids?.[0] || S().selection[S().selection.length - 1];
    const src = id && compAt(S().doc, path).clips.find((c) => c.id === id && (whole ? hasAnimation(c) || c.gfx?.length : c.gfx?.length));
    if (!src) return S().notify(whole ? 'Select a layer that is animated to save its animation as a preset' : 'Select a layer that has effects to save them as a preset');
    onClose?.();
    const name = await askText({ title: whole ? 'Save animation preset' : 'Save effect preset', label: 'Preset name', value: `${src.name || 'Layer'} ${whole ? 'animation' : 'look'}` });
    if (!name) return;
    S().setPref('fxPresets', [...presets.filter((p) => p.name !== name), (whole ? animationFrom : presetFrom)(src, name)]);
    S().notify(`Saved “${name}”`);
  };

  return (
    <div className={`fxl ${popover ? 'fxl-pop' : ''}`} onKeyDown={(e) => e.stopPropagation()} onMouseLeave={endTry}>
      <div className="fxl-bar">
        <LibrarySearch
          value={query}
          onChange={setQuery}
          placeholder={t('Search effects')}
          inputProps={{
            autoFocus: popover,
            onKeyDown: (e) => {
              if (e.key === 'Escape') (query ? setQuery('') : onClose?.());
              if (e.key === 'Enter' && searching && groups[0]) pick(groups[0].items[0]);
            },
          }}
          right={(
            <div className="st-media-types" role="group" aria-label={t('View')}>
              {[['grid', 'Thumbnails', LayoutGrid], ['list', 'Small list', List]].map(([id, label, Icon]) => (
                <button key={id} type="button" aria-pressed={view === id} title={t(label)} aria-label={t(label)} onClick={() => S().setPref('fxView', id)}><Icon className="w-3.5 h-3.5" /></button>
              ))}
            </div>
          )}
        />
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
        {!groups.length && <p className="fxl-empty">{`${t('Nothing matches')} “${query.trim()}”.`}</p>}
        {groups.map((g) => {
          // a search shows what it found, whatever was open before
          const on = searching || !!opened[g.id];
          return (
            <section key={g.id} className="fxl-group" data-cat={g.id}>
              <button type="button" className="fxl-head" aria-expanded={on} disabled={searching} onClick={(e) => toggle(g.id, e)} title={searching ? undefined : t('Ctrl + click: open or close every category')}>
                {on ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                <span className="truncate">{t(g.label)}</span>
                <span className="fxl-count">{g.items.length}</span>
              </button>
              {on && (
                <div className={view === 'list' ? 'fxl-list' : 'st-fx-grid'}>
                  {g.items.map((item) => {
                    // the same effect can be in Recent and in its category: only the one under the pointer plays
                    const at = `${g.id}/${item.key}`;
                    return (
                      <Tile key={item.key} item={item} small={view === 'list'} fav={favs.includes(item.key)} applied={applied.has(item.key)} hovered={hovered === at}
                        onHover={(enter, e) => {
                          setHovered(enter ? at : null);
                          if (enter) startTry(item, e);
                          else endTry();
                        }}
                        onPick={() => pick(item)} />
                    );
                  })}
                </div>
              )}
              {on && advanced && g.id === 'Presets' && !searching && (
                <>
                  <button type="button" className="st-fx-adjust" onClick={() => savePreset()}>
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span className="flex-1 text-left">{t('Save the selected layer’s effects as a preset')}</span>
                  </button>
                  <button type="button" className="st-fx-adjust" onClick={() => savePreset(true)}>
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span className="flex-1 text-left">{t('Save its whole animation as a preset')}</span>
                  </button>
                </>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** An effect: a thumbnail with its name, or a small row (icon and name). */
function Tile({ item, small, fav, applied, hovered, onHover, onPick }) {
  const t = useT();
  const kind = item.kind === 'preset' ? null : item.kind === 'effect' ? 'effect' : item.kind;
  const del = (e) => {
    e.stopPropagation();
    S().setPref('fxPresets', (S().prefs.fxPresets || []).filter((x) => x.name !== item.id));
  };
  const Icon = CAT_ICON[item.cat] || Sparkles;
  const star = (
    <span role="button" tabIndex={-1} className={`fxl-star ${fav ? 'on' : ''}`} title={fav ? t('Remove from favourites') : t('Add to favourites')} aria-label={fav ? t('Remove from favourites') : t('Add to favourites')}
      onClick={(e) => {
        e.stopPropagation();
        toggleFavourite(item.key);
      }}>
      <Star className="w-3 h-3" fill={fav ? 'currentColor' : 'none'} />
    </span>
  );
  const trash = item.mine && <span role="button" tabIndex={-1} className="fxl-del" title={t('Delete this preset')} onClick={del}><Trash2 className="w-3 h-3" /></span>;
  return (
    <button
      type="button"
      className={small ? 'fxl-row' : 'st-fx'}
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
      {small ? (
        <>
          <Icon className="fxl-rowicon" aria-hidden />
          <span className="truncate flex-1">{item.name}</span>
          {applied && <Check className="w-3 h-3 fxl-tick" strokeWidth={3} aria-label={t('Applied')} />}
          {trash}
          {star}
        </>
      ) : (
        <>
          <span className="st-fx-frame">
            {kind ? <Thumb kind={kind} id={item.id} playing={hovered} /> : <span className="fxl-icon"><Sparkles className="w-5 h-5" /></span>}
            {item.hot && !applied && <span className="st-tr-hot" title={t('Trending')}><Flame className="w-2.5 h-2.5" /></span>}
            {applied && <span className="st-fx-check" aria-label={t('Applied')}><Check className="w-3 h-3" strokeWidth={3} /></span>}
            {star}
          </span>
          <span className="st-fx-name">
            <span className="truncate">{item.name}</span>
            {item.pro && <span className="st-fx-tag">Pro</span>}
            {trash}
          </span>
        </>
      )}
    </button>
  );
}

/**
 * A tile's picture: drawn once it scrolls into view, one tile per idle moment (cached); animated
 * only while hovered or focused, and not on phones (a tap leaves the tile focused) or low-end devices.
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
    if (!playing || perfProfile().tier === 'low' || perfProfile().mobile) {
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
