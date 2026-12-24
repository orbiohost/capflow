'use client';

/* The project's frame rate: the usual ones, or any other from 1 to 120. */
import { FRAME_RATES, exactFps, fpsLabel } from '../model';
import { Dropdown } from './ui';

const USE = { 23.976: 'film on TV', 24: 'film', 25: 'PAL', 29.97: 'NTSC', 30: 'web', 50: 'PAL, smooth', 59.94: 'NTSC, smooth', 60: 'smooth' };

export function FrameRatePicker({ value, onChange }) {
  const rates = FRAME_RATES.includes(value) ? FRAME_RATES : [...FRAME_RATES, value].sort((a, b) => a - b);
  const pick = (v) => {
    if (v !== 'custom') return onChange(Number(v));
    const typed = window.prompt('Frames per second, from 1 to 120', fpsLabel(value));
    return typed && onChange(exactFps(typed.replace(',', '.'), value));
  };
  return <Dropdown value={value} onChange={pick} searchable={false} ariaLabel="Frame rate"
    options={[...rates.map((f) => [f, `${fpsLabel(f)} fps${USE[fpsLabel(f)] ? ` · ${USE[fpsLabel(f)]}` : ''}`]), ['custom', 'Another rate…']]} />;
}
