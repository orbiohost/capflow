'use client';

// The AI assistant in the editor: a cursor with its name that goes to what it is changing, and a
// chip with what it is doing, Pause, its activity and "Undo AI changes".
import { useBack } from '../mobile/back';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from '../components/portalHost';
import { Bot, Check, ChevronUp, Eye, Loader2, Pause, Play, Undo2, X } from 'lucide-react';
import { clipEnd } from '../model';
import { CAPTIONS_ID } from '../captions';
import { getPlayer } from '../engine/player';
import { useStudio } from '../store';
import { boundsOf } from './bounds';
import { idleFor, pauseAgent } from './link';
import { useAgent } from './agentStore';
import './agent.css';

const A = useAgent.getState;
const S = useStudio.getState;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const FADE_AFTER = 12_000; // the cursor goes away this long after the last sign of the assistant
// changes you see in the picture: the cursor goes to the canvas when the clip is on it
const ON_CANVAS = new Set(['add_text', 'update_clip', 'set_keyframes', 'add_effect', 'remove_effect', 'set_filter', 'move_into_safe_area', 'update_captions',
  'add_shape', 'update_shape', 'import_svg', 'edit_shape_contents', 'animate_along_path', 'set_motion_path', 'morph_shape', 'style_words', 'add_motion', 'update_motion', 'add_map', 'update_map', 'add_layer', 'set_layer', 'set_mask', 'add_layer_effect', 'update_layer_effect', 'set_expression',
  'add_device_mockup', 'add_cursor', 'set_layout', 'auto_zoom', 'add_scene', 'set_text_animator', 'add_data_chart', 'align_clips', 'grade_color', 'track_video', 'remove_object', 'ai_video', 'set_cloner', 'import_figma']);
const WHOLE_CANVAS = new Set(['get_frame', 'get_frames', 'check_safe_area', 'update_project', 'set_social_guide']);

const visible = (r) => !!r && r.width > 2 && r.height > 2;
const frameEl = () => [...document.querySelectorAll('.studio .st-frame')].find((el) => visible(el.getBoundingClientRect()));

/** Where a clip is drawn in the viewer, in screen pixels. */
export function canvasRect(id) {
  const player = getPlayer();
  const size = player?.layoutSize;
  const l = player?.layout?.find((x) => x.id === id && !x.null && !x.adjustment);
  const el = frameEl();
  if (!l || !size?.w || !el) return null;
  const f = el.getBoundingClientRect();
  const b = boundsOf(l);
  const kx = f.width / size.w, ky = f.height / size.h;
  const left = Math.max(f.left, f.left + b.x0 * kx), top = Math.max(f.top, f.top + b.y0 * ky);
  const right = Math.min(f.right, f.left + b.x1 * kx), bottom = Math.min(f.bottom, f.top + b.y1 * ky);
  return right - left > 4 && bottom - top > 4 ? { left, top, width: right - left, height: bottom - top } : null;
}

/** A clip on the timeline, cut to the part that is scrolled into view. */
export function timelineRect(id) {
  const q = CSS.escape(id);
  const el = document.querySelector(`.studio .st-clip[data-clip-id="${q}"]`)
    || document.querySelector(`.studio [data-layer-row="${q}"] .ae-bar`)
    || document.querySelector(`.studio [data-layer-row="${q}"]`);
  const r = el?.getBoundingClientRect();
  if (!visible(r)) return null;
  const box = (el.closest('.st-scroll') || document.documentElement).getBoundingClientRect();
  const left = Math.max(box.left, Math.min(box.right - 12, r.left)), right = Math.min(box.right, Math.max(box.left + 12, r.right));
  const top = Math.max(box.top, Math.min(box.bottom - 8, r.top)), bottom = Math.min(box.bottom, Math.max(box.top + 8, r.bottom));
  return { left, top, width: Math.max(8, right - left), height: Math.max(6, bottom - top) };
}

function rectFor(move) {
  const ids = move.targets.map((id) => (id === 'captions' ? CAPTIONS_ID : id));
  if (!WHOLE_CANVAS.has(move.tool)) {
    for (const find of ON_CANVAS.has(move.tool) ? [canvasRect, timelineRect] : [timelineRect, canvasRect]) {
      for (const id of ids) {
        const r = find(id);
        if (r) return r;
      }
    }
  }
  // nothing to point at: the picture for looking, the timeline for the rest
  const el = WHOLE_CANVAS.has(move.tool) || !move.write ? frameEl() : document.querySelector('.studio [data-tl-tool], .studio .ae-body') || frameEl();
  const r = el?.getBoundingClientRect();
  return visible(r) ? { left: r.left, top: r.top, width: r.width, height: r.height, area: true } : null;
}

/** Show the moment the assistant changed, unless the user is doing something themselves. */
function followTo(move) {
  const s = S();
  if (!A().follow || s.playing || idleFor() < 4000 || !s.doc) return false;
  const clip = s.doc.clips.find((c) => move.targets.includes(c.id));
  if (!clip || clip.kind === 'audio' || (s.time >= clip.start && s.time < clipEnd(clip))) return false;
  // a little into the clip, so a title has finished coming in
  s.setTime(clip.start + Math.min(clip.duration * 0.5, 1));
  return true;
}

const here = (id) => id === 'captions' || !!S().doc?.clips.some((c) => c.id === id);

export function AgentCursor() {
  const name = useAgent((s) => s.name);
  const color = useAgent((s) => s.color);
  const waiting = useAgent((s) => s.waiting);
  const paused = useAgent((s) => s.paused);
  const [at, setAt] = useState(null); // { x, y, label, fast }
  const [ring, setRing] = useState(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let alive = true;
    let running = false;
    const go = async () => {
      if (running) return;
      running = true;
      try {
        for (let m = A().nextMove(); m && alive; m = A().nextMove()) {
          if (document.visibilityState !== 'visible') continue; // nobody is looking: don't replay it later
          const fast = A().moves.length > 4;
          if (m.phase === 'done' && m.write && m.targets.length) {
            // the edit itself travels separately: wait until a new clip is here
            for (let i = 0; i < 20 && alive && !m.targets.some(here); i++) await wait(80);
            if (followTo(m)) await wait(140);
          }
          const r = rectFor(m);
          if (!r || !alive) continue;
          setShown(true);
          setAt({ x: r.left + r.width * (r.area ? 0.5 : Math.min(0.5, 60 / r.width)), y: r.top + r.height * (r.area ? 0.5 : 0.6), label: m.label, fast });
          await wait(fast ? 180 : 480);
          if (!alive) return;
          if (!r.area || WHOLE_CANVAS.has(m.tool)) setRing({ ...r, id: m.id, soft: m.phase === 'start' || !m.write });
          await wait(fast ? 90 : 320);
        }
      } finally {
        running = false;
      }
    };
    const off = useAgent.subscribe((s, p) => {
      if (s.moves !== p.moves && s.moves.length) go();
    });
    go();
    // presence ends by itself when the assistant goes quiet
    const timer = setInterval(() => {
      const s = A();
      if (!running && Date.now() - s.lastAt > (s.calls.length ? 60_000 : FADE_AFTER)) setShown(false);
    }, 1000);
    return () => {
      alive = false;
      off();
      clearInterval(timer);
    };
  }, []);

  if (!name || !at) return null;
  return createPortal(
    <div className="ag-layer" style={{ '--ag': color }} data-shown={(shown && !paused) || undefined} aria-hidden="true">
      {ring && <div key={ring.id} className="ag-ring" data-soft={ring.soft || undefined} style={{ left: ring.left, top: ring.top, width: ring.width, height: ring.height }} />}
      <div className="ag-cursor" data-fast={at.fast || undefined} data-flip={at.x > window.innerWidth - 260 || undefined} style={{ transform: `translate(${at.x}px, ${at.y}px)` }}>
        <svg width="20" height="22" viewBox="0 0 20 22"><path d="M2 1.5 L17.5 11 L10.2 12.6 L6.6 19.6 Z" fill="var(--ag)" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        <span className="ag-tag"><b>{name}</b>{waiting ? 'Waiting for you' : at.label}</span>
      </div>
    </div>,
    portalHost(),
  );
}

const ago = (at) => {
  const s = Math.round((Date.now() - at) / 1000);
  return s < 5 ? 'now' : s < 60 ? `${s} s` : `${Math.round(s / 60)} min`;
};

/** What the assistant is doing, with the controls over it. Shown once an assistant has been here. */
export function AgentChip({ floating = false }) {
  const { name, color, label, calls, paused, waiting, edits, follow, log } = useAgent();
  const [open, setOpen] = useState(null); // { left, bottom | top }
  const ref = useRef(null);
  const [, tick] = useState(0);
  useBack(!!open, () => setOpen(null));
  useEffect(() => {
    if (!open) return undefined;
    const t = setInterval(() => tick((n) => n + 1), 5000);
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest?.('.ag-panel, .ag-chip')) setOpen(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    return () => {
      clearInterval(t);
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
    };
  }, [open]);
  if (!name && !paused) return null;
  const busy = calls.length > 0;
  const who = name || 'AI assistant';
  const text = paused ? 'Paused' : waiting ? 'Waiting for you' : busy ? label : edits ? `${edits} change${edits === 1 ? '' : 's'}` : 'Connected';
  const toggle = () => {
    const r = ref.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(window.innerWidth - 308, r.left));
    setOpen((o) => (o ? null : { left, ...(floating ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }) }));
  };
  return (
    <div ref={ref} className="ag-chip" data-floating={floating || undefined} data-paused={paused || undefined} style={{ '--ag': color }}>
      <button type="button" className="ag-main" onClick={toggle} aria-expanded={!!open} title="What the assistant did">
        {busy && !paused ? <Loader2 className="w-3 h-3 animate-spin" /> : <Bot className="w-3 h-3" />}
        <b>{who}</b>
        <span className="ag-text" role="status">{text}</span>
        <ChevronUp className="w-3 h-3 opacity-60" />
      </button>
      <button type="button" className="ag-btn" onClick={() => pauseAgent(!paused)} title={paused ? 'Let the assistant edit again' : 'Stop the assistant from editing'}>
        {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}{paused ? 'Resume' : 'Pause'}
      </button>
      {open && createPortal(
        <div className="ag-panel" style={{ ...open, '--ag': color }} role="dialog" aria-label={`${who}: activity`}>
          <div className="ag-head">
            <b>{who}</b>
            <label><input type="checkbox" checked={follow} onChange={(e) => A().setFollow(e.target.checked)} />Follow its changes</label>
          </div>
          <ul className="ag-log">
            {!log.length && <li className="ag-none">Nothing yet.</li>}
            {log.map((l) => (
              <li key={l.id}>
                {l.state === 'failed' ? <X className="w-3 h-3 ag-bad" /> : l.write ? <Check className="w-3 h-3" /> : <Eye className="w-3 h-3 opacity-60" />}
                <span>{l.label}{l.state === 'failed' ? ' (did not work)' : ''}</span>
                <time>{ago(l.at)}</time>
              </li>
            ))}
          </ul>
          <div className="ag-foot">
            <button type="button" className="ag-undo" disabled={!edits || busy} title="Takes the assistant's changes out and keeps your own. Ctrl+Z brings them back."
              onClick={() => {
                if (A().undoAll()) S().notify(`Took out ${who}'s changes. Ctrl+Z brings them back.`);
                setOpen(null);
              }}>
              <Undo2 className="w-3.5 h-3.5" />Undo AI changes
            </button>
            <button type="button" disabled={!edits} title="Keep them: Undo AI changes then starts from here" onClick={() => A().keepAll()}>Keep</button>
          </div>
        </div>,
        portalHost(),
      )}
    </div>
  );
}
