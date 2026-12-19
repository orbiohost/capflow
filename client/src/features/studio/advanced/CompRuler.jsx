'use client';

import { useRef } from 'react';
import { useShownTime, useStudio, useTimeEffect } from '../store';
import { formatTime } from '../model';
import { toCompTime } from './comp';
import { S, OUTLINE_MIN } from './compShared';
/** Drag to resize the layer outline. `extra`: the width of columns hidden right now (Switches / Modes off), saved with it. */
export function OutlineResizer({ width, extra = 0 }) {
  return (
    <span
      className="ae-col-resize"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const x0 = e.clientX;
        const move = (ev) => useStudio.setState((s) => ({ prefs: { ...s.prefs, compOutlineW: Math.max(OUTLINE_MIN, Math.min(900, width + extra + ev.clientX - x0)) } }));
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          S().setPref('compOutlineW', S().prefs.compOutlineW);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}

export function CompTimecode({ comp, fps }) {
  const t = useShownTime((v) => toCompTime(comp, v));
  return <span className="ae-timecode" title="Current time in this composition">{formatTime(Math.max(0, t), fps)}</span>;
}

export function CtiHead({ comp, xOf }) {
  const ref = useRef(null);
  useTimeEffect((v) => { ref.current.style.left = `${xOf(toCompTime(comp, v))}px`; });
  return <span ref={ref} className="ae-cti-head" />;
}

export function Cti({ comp, xOf, left }) {
  const ref = useRef(null);
  useTimeEffect((v) => {
    const x = xOf(toCompTime(comp, v));
    ref.current.style.left = `${left + x}px`;
    ref.current.style.visibility = x < 0 ? 'hidden' : '';
  });
  return <div ref={ref} className="ae-cti" />;
}
