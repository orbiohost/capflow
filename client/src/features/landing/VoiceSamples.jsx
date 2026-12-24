'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { cn } from '@/lib/cn';

const SPEEDS = [0.8, 1, 1.25];

/** voices: [[id, name, how it sounds]]. One plays at a time; the files load on the first press. */
export function VoiceSamples({ voices }) {
  const audio = useRef(null);
  const [playing, setPlaying] = useState(null);
  const [speed, setSpeed] = useState(1);
  useEffect(() => () => audio.current?.pause(), []);

  const press = (id) => {
    const a = (audio.current ||= new Audio());
    if (playing === id) {
      a.pause();
      return setPlaying(null);
    }
    a.onended = () => setPlaying(null);
    a.src = `/voices/${id}.mp3`;
    a.defaultPlaybackRate = speed;
    a.playbackRate = speed;
    setPlaying(id);
    return a.play().catch(() => setPlaying((p) => (p === id ? null : p)));
  };
  const change = (s) => {
    setSpeed(s);
    if (audio.current) audio.current.playbackRate = s;
  };

  return (
    <div>
      <ul className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
        {voices.map(([id, name, about]) => (
          <li key={id}>
            <button
              type="button"
              onClick={() => press(id)}
              aria-label={`${playing === id ? 'Stop' : 'Listen to'} ${name}, ${about}`}
              className={cn('w-full h-full glass-tile rounded-2xl p-3 flex items-center gap-3 text-left transition-colors hover:bg-white/[0.07]', playing === id && 'bg-white/[0.09]')}
            >
              <span className={cn('w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-white', playing === id ? 'bg-brand-gradient' : 'bg-white/[0.1]')}>
                {playing === id ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
              </span>
              <span className="min-w-0">
                <span className="block text-[14.5px] font-semibold text-white">{name}</span>
                <span className="block text-[12.5px] leading-snug text-white/55">{about}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center gap-1.5 text-[13px] text-white/55" role="group" aria-label="Speed">
        <span className="mr-1.5">Speed</span>
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => change(s)}
            aria-pressed={speed === s}
            className={cn('h-9 px-3.5 rounded-full font-medium transition-colors', speed === s ? 'bg-white text-black' : 'bg-white/[0.06] text-white/70 hover:text-white')}
          >
            {s}×
          </button>
        ))}
      </div>
    </div>
  );
}
