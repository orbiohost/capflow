// Pieces the home page, the features page and the feature pages share. Drawn on the server.
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

/** A frame around a screen of the app */
export function Frame({ children, className }) {
  return (
    <div className={cn('relative rounded-[18px] sm:rounded-[24px] p-1.5 sm:p-2 bg-gradient-to-b from-white/[0.16] to-white/[0.04] shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)]', className)}>
      <div className="rounded-[13px] sm:rounded-[17px] overflow-hidden bg-[#141414]">{children}</div>
    </div>
  );
}

/** items: [[title, text]] */
export function Facts({ items }) {
  return (
    <ul className="mt-8 grid sm:grid-cols-3 gap-x-8 gap-y-5">
      {items.map(([title, text]) => (
        <li key={title} className="flex gap-3">
          <Check className="w-[18px] h-[18px] mt-[3px] shrink-0 text-brand-soft" strokeWidth={2.6} aria-hidden />
          <div>
            <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-white">{title}</h3>
            <p className="mt-1 text-[14.5px] leading-relaxed text-white/55">{text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const CHAT = [
  ['you', 'Make a 12 second reel from my trip clips. Add captions and an upbeat song.'],
  ['ai', 'Done. Four clips cut to the length, captions in Mega Hook, and music that goes down while you speak.'],
  ['you', 'Smoother cuts please, and end on the camp fire.'],
  ['ai', 'I changed the three transitions and moved the camp to the end. It is in your editor now.'],
];

/** short: only the first question and its answer */
export function ExampleChat({ short = false }) {
  return (
    <div className="glass-tile rounded-[24px] p-4 sm:p-5">
      <div className="text-[12.5px] font-medium text-white/45">Example chat</div>
      <ul className="mt-3 space-y-2.5">
        {(short ? CHAT.slice(0, 2) : CHAT).map(([who, text]) => (
          <li key={text} className={cn('flex', who === 'you' && 'justify-end')}>
            <p className={cn('max-w-[88%] rounded-2xl px-4 py-2.5 text-[14.5px] leading-relaxed', who === 'you' ? 'bg-white text-black' : 'bg-white/[0.08] text-white/85')}>
              <span className="sr-only">{who === 'you' ? 'You: ' : 'Assistant: '}</span>
              {text}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
