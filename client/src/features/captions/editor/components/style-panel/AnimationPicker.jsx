import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ANIMATION_GROUPS, captionFontStack, captionFontWeight } from '@capflow/shared';
import '../../../captions.css';

const REPLAY_MS = 1100;

/**
 * Visual animation chooser: every tile plays its animation (the same `.caption-anim-*`
 * CSS the preview uses) on hover, and the selected tile keeps looping.
 */
export function AnimationPicker({ value, onChange, style }) {
  const [openGroup, setOpenGroup] = useState(
    () => ANIMATION_GROUPS.find((g) => g.options.some((o) => o.value === value))?.id ?? ANIMATION_GROUPS[0].id,
  );

  return (
    <div className="space-y-1.5">
      {ANIMATION_GROUPS.map((group) => {
        const isOpen = openGroup === group.id;
        const selectedHere = group.options.find((o) => o.value === value);
        return (
          <div key={group.id} className="rounded-lg border border-white/[0.06] bg-white/[0.03] overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenGroup(isOpen ? null : group.id)}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-[11px] font-semibold"
            >
              <span className={group.className}>
                {group.label} <span className="text-white/35 font-normal">{group.options.length}</span>
              </span>
              <span className="flex items-center gap-1.5 min-w-0 text-white/45 font-normal">
                {selectedHere && !isOpen && <span className="truncate">{selectedHere.label}</span>}
                <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
              </span>
            </button>
            {isOpen && (
              <div className="grid grid-cols-3 gap-1.5 p-1.5 pt-0">
                {group.options.map((option) => (
                  <AnimationTile
                    key={option.value}
                    option={option}
                    style={style}
                    selected={option.value === value}
                    onSelect={() => onChange(option.value)}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function AnimationTile({ option, style, selected, onSelect }) {
  const [hovered, setHovered] = useState(false);
  const [tick, setTick] = useState(0);
  const playing = hovered || selected;

  useEffect(() => {
    if (!playing) return undefined;
    setTick((t) => t + 1); // restart immediately on hover
    const timer = setInterval(() => setTick((t) => t + 1), REPLAY_MS);
    return () => clearInterval(timer);
  }, [playing]);

  const isBox = style.highlightMode === 'box';
  const animationClass = playing && option.value !== 'none' ? `caption-anim-${option.value}` : '';

  return (
    <button
      type="button"
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      title={option.label}
      className={`relative flex flex-col items-center justify-between rounded-lg border px-1 pt-2 pb-1 transition-all ${
        selected
          ? 'border-brand/70 bg-brand/10'
          : 'border-white/[0.06] bg-black/20 hover:border-white/20'
      }`}
    >
      <span className="h-8 flex items-center justify-center overflow-hidden w-full">
        <span
          key={tick}
          className={['caption-word', isBox && 'caption-box', animationClass].filter(Boolean).join(' ')}
          style={{
            fontFamily: captionFontStack(style.fontFamily),
            fontWeight: captionFontWeight(style.fontFamily, style.fontWeight),
            fontSize: '18px',
            lineHeight: 1.2,
            textTransform: style.uppercase ? 'uppercase' : 'none',
            color: isBox ? '#0b0908' : style.highlightColor,
            backgroundColor: isBox ? style.highlightColor : undefined,
            padding: isBox ? '0 4px' : undefined,
            textShadow: isBox ? undefined : '0 2px 3px rgba(0,0,0,0.6)',
          }}
        >
          Wow
        </span>
      </span>
      <span className="text-[9.5px] leading-tight text-white/60 text-center truncate w-full mt-1">
        {option.emoji} {option.label}
      </span>
    </button>
  );
}
