'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Moveable from 'react-moveable';
import { drawDesignCaption, loadDesignFonts } from '@/features/motion/engine/renderDesign';
import { sampleCaptions } from '@/features/motion/sample';
import { cn } from '@/lib/cn';
import { previewStyle, useDesigner } from './store';

export const FRAMES = [
  { id: '9:16', label: '9:16', w: 9, h: 16 },
  { id: '4:5', label: '4:5', w: 4, h: 5 },
  { id: '1:1', label: '1:1', w: 1, h: 1 },
  { id: '16:9', label: '16:9', w: 16, h: 9 },
];

export const BACKDROPS = [
  { id: 'night', label: 'Night', css: 'radial-gradient(120% 80% at 30% 20%, #3b3a46 0%, #17161c 55%, #0b0b0e 100%)' },
  { id: 'day', label: 'Daylight', css: 'linear-gradient(170deg, #b9c7d6 0%, #8aa0b4 45%, #5b6b62 100%)' },
  { id: 'warm', label: 'Warm', css: 'linear-gradient(160deg, #6b3b2a 0%, #c0714a 50%, #e8b27c 100%)' },
  { id: 'checker', label: 'Transparent', css: 'repeating-conic-gradient(#2a2a2a 0% 25%, #1d1d1d 0% 50%) 50% / 24px 24px' },
];

/** Captions of the sample phrase, with their full extent (for the timeline). */
export function useSample() {
  const design = useDesigner((s) => s.design);
  const tags = useDesigner((s) => s.sampleTags);
  return useMemo(() => {
    if (!design) return { captions: [], duration: 1, style: null };
    const style = previewStyle(design);
    const captions = sampleCaptions(design.sample, style, 0.34, tags);
    const end = captions.length ? captions[captions.length - 1].end : 1;
    return { captions, duration: end + 0.5, style };
  }, [design, tags]);
}

export const captionAt = (captions, t) => captions.findIndex((c) => t >= c.start && t < c.end);

/** The caption to draw at t: the one on screen, or the nearest one when scrubbing a gap. */
function captionFor(captions, t) {
  const i = captionAt(captions, t);
  return i >= 0 ? captions[i] : null;
}

export function Stage({ frame, backdrop, image, safeZones, guides }) {
  const design = useDesigner((s) => s.design);
  const edit = useDesigner((s) => s.edit);
  const select = useDesigner((s) => s.select);
  const pickWord = useDesigner((s) => s.pickWord);
  const assignWord = useDesigner((s) => s.assignWord);
  const pickedWord = useDesigner((s) => s.pickedWord);
  const { captions, style } = useSample();

  const area = useRef(null);
  const canvas = useRef(null);
  const [targetEl, setTargetEl] = useState(null);
  const moveable = useRef(null);
  const [box, setBox] = useState({ w: 360, h: 640 });
  const [layout, setLayout] = useState(null);
  const [dropOn, setDropOn] = useState(null);
  const [fontsReady, setFontsReady] = useState(0);
  const lastLayout = useRef('');
  const startRef = useRef(null);

  // fit the frame into the stage area
  useLayoutEffect(() => {
    const el = area.current;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const pad = 40;
      const aw = Math.max(100, r.width - pad * 2), ah = Math.max(100, r.height - pad * 2);
      const k = Math.min(aw / frame.w, ah / frame.h);
      setBox({ w: Math.round(frame.w * k), h: Math.round(frame.h * k) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [frame]);

  useEffect(() => {
    if (!design || !style) return;
    let ok = true;
    loadDesignFonts(design, style).then(() => ok && setFontsReady((n) => n + 1));
    return () => { ok = false; };
  }, [design, style]);

  // draw: imperatively on every time / design change, without re-rendering React per frame
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !design || !style) return undefined;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(box.w * dpr);
    cv.height = Math.round(box.h * dpr);
    const ctx = cv.getContext('2d');
    const draw = (t) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cap = captionFor(captions, t);
      if (!cap) return;
      const out = drawDesignCaption(ctx, design, style, cap, t, box.w, box.h);
      // the handles follow the static layout; only re-render React when it actually changed
      const key = out ? JSON.stringify([Math.round(out.x0), Math.round(out.y0), Math.round(out.x1), Math.round(out.y1), out.words.map((w) => [w.index, Math.round(w.x0), Math.round(w.y0), w.styles.join(',')])]) : '';
      if (key !== lastLayout.current) {
        lastLayout.current = key;
        setLayout(out ? { ...out, caption: cap } : null);
      }
    };
    draw(useDesigner.getState().time);
    return useDesigner.subscribe((s, prev) => {
      if (s.time !== prev.time) draw(s.time);
    });
  }, [design, style, captions, box, fontsReady]);

  useEffect(() => {
    moveable.current?.updateRect();
  }, [layout, design?.block?.rotation]);

  const rotation = design?.block?.rotation || 0;
  const pad = 10;
  const rect = layout && { left: layout.x0 - pad, top: layout.y0 - pad, width: layout.x1 - layout.x0 + pad * 2, height: layout.y1 - layout.y0 + pad * 2 };

  const onDrop = (e, word) => {
    e.preventDefault();
    setDropOn(null);
    const styleId = e.dataTransfer.getData('application/x-capflow-word-style');
    if (styleId && word) assignWord(styleId, word.text);
  };

  return (
    <div ref={area} className="relative flex-1 min-w-0 min-h-0 flex items-center justify-center overflow-hidden bg-[#0d0c0c]"
      style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.045) 1px, transparent 1px)', backgroundSize: '16px 16px' }}
      onPointerDown={(e) => { if (e.target === area.current) { select('design'); pickWord(null); } }}
    >
      <div
        className="relative shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/[0.08] rounded-[3px] overflow-hidden"
        style={{ width: box.w, height: box.h, background: image ? `center / cover no-repeat url(${image})` : backdrop.css }}
      >
        <canvas ref={canvas} className="absolute inset-0 w-full h-full pointer-events-none" />

        {guides && (
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-cyan-300/20" />
            <div className="absolute top-1/2 left-0 right-0 h-px bg-cyan-300/20" />
            <div className="absolute inset-[5%] border border-dashed border-white/10" />
          </div>
        )}
        {safeZones && <SafeZones />}

        {rect && (
          <div
            ref={setTargetEl}
            className="absolute cursor-move"
            style={{ ...rect, transform: `rotate(${rotation}deg)` }}
            onDoubleClick={() => select('design')}
          >
            {layout.words.map((w) => {
              const isPicked = pickedWord?.index === w.index;
              return (
                <div
                  key={w.index}
                  data-word={w.index}
                  className={cn(
                    'absolute rounded-[3px] transition-colors',
                    dropOn === w.index ? 'bg-brand/25 ring-2 ring-brand' : isPicked ? 'ring-1 ring-white/70' : 'hover:ring-1 hover:ring-white/35',
                  )}
                  style={{ left: w.x0 - rect.left - 3, top: w.y0 - rect.top - 2, width: w.x1 - w.x0 + 6, height: w.y1 - w.y0 + 4 }}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-capflow-word-style')) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      setDropOn(w.index);
                    }
                  }}
                  onDragLeave={() => setDropOn((d) => (d === w.index ? null : d))}
                  onDrop={(e) => onDrop(e, w)}
                />
              );
            })}
          </div>
        )}
        {rect && targetEl && (
          <Moveable
            ref={moveable}
            target={targetEl}
            draggable
            scalable
            keepRatio
            rotatable
            origin={false}
            throttleRotate={1}
            snappable
            snapThreshold={6}
            snapRotationDegrees={[0, 90, 180, 270]}
            snapRotationThreshold={3}
            isDisplaySnapDigit={false}
            verticalGuidelines={[0, box.w / 2, box.w]}
            horizontalGuidelines={[box.h * 0.1, box.h / 2, box.h * 0.75]}
            elementGuidelines={[]}
            renderDirections={['nw', 'ne', 'sw', 'se']}
            className="ds-moveable"
            onClick={(e) => {
              const idx = e.inputTarget?.dataset?.word;
              if (idx !== undefined) {
                const w = layout.words.find((x) => String(x.index) === idx);
                pickWord(w ? { index: w.index, text: w.text, styles: w.styles } : null);
              } else pickWord(null);
            }}
            onDragStart={() => {
              const b = design.base;
              startRef.current = { x: b.positionX ?? 50, y: b.positionY ?? 70 };
            }}
            onDrag={(e) => {
              const s = startRef.current;
              const [dx, dy] = e.beforeTranslate;
              const x = Math.round(Math.max(0, Math.min(100, s.x + (dx / box.w) * 100)) * 10) / 10;
              const y = Math.round(Math.max(0, Math.min(100, s.y + (dy / box.h) * 100)) * 10) / 10;
              edit((d) => { d.base.positionX = x; d.base.positionY = y; d.base.position = 'custom'; }, { merge: 'stage-drag' });
            }}
            onScaleStart={() => { startRef.current = { size: design.base.fontSize ?? 72 }; }}
            onScale={(e) => {
              const size = Math.round(Math.max(12, Math.min(400, startRef.current.size * e.scale[0])));
              edit((d) => { d.base.fontSize = size; }, { merge: 'stage-scale' });
            }}
            onRotateStart={() => { startRef.current = { rot: rotation }; }}
            onRotate={(e) => {
              const r = Math.round(Math.max(-45, Math.min(45, startRef.current.rot + e.dist)));
              edit((d) => { d.block = { ...(d.block || {}), rotation: r }; }, { merge: 'stage-rotate' });
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Where Reels / TikTok / Shorts draw their own buttons and text, so captions avoid them. */
function SafeZones() {
  const zone = 'absolute bg-[repeating-linear-gradient(135deg,rgba(255,80,80,0.16)_0_6px,transparent_6px_12px)] border border-rose-300/25';
  const label = 'absolute text-[9px] font-medium text-rose-200/70 tracking-wide uppercase';
  return (
    <div className="absolute inset-0 pointer-events-none">
      <div className={zone} style={{ left: 0, right: 0, top: 0, height: '8%' }}><span className={label} style={{ left: 6, top: 4 }}>App header</span></div>
      <div className={zone} style={{ right: 0, top: '42%', width: '15%', height: '40%' }}><span className={label} style={{ left: 4, top: 4 }}>Actions</span></div>
      <div className={zone} style={{ left: 0, right: '15%', bottom: 0, height: '17%' }}><span className={label} style={{ left: 6, top: 4 }}>Name · description · audio</span></div>
    </div>
  );
}
