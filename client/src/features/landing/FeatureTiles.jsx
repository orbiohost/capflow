// The features page: every feature as a tile that shows it at work. One tile = a picture, a name, at most 8 words.
import Link from 'next/link';
import { ArrowRight, Check, Download, MessageCircle } from 'lucide-react';
import { TemplatePreview } from '@/features/captions/TemplatePreview';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { TEMPLATES } from '@framity/shared';
import { cn } from '@/lib/cn';
import { Compare, MovesTile, PartsBar, SoundButtons } from './LiveTiles';
import { Loop } from './Screen';
import { VoiceSamples } from './VoiceSamples';

const PARTS = [['captions', 'Captions'], ['edit', 'Edit'], ['sound', 'Voice and sound'], ['motion', 'Motion'], ['effects', 'Effects'], ['ai', 'AI'], ['tools', 'Tools']];

/** wide: two columns. live: there is something to press in it, so only its name is the link. */
function Tile({ title, text, href, wide, live, children }) {
  const name = (
    <>
      {title}
      {href && <ArrowRight className="hidden sm:inline-block ml-1.5 w-4 h-4 text-white/50 transition-transform group-hover:translate-x-0.5" aria-hidden />}
    </>
  );
  return (
    <li className={cn('group relative flex flex-col rounded-[22px] border border-white/[0.08] bg-white/[0.03] overflow-hidden transition-colors', href && 'hover:border-white/[0.2]', wide && 'col-span-2')}>
      <div className={cn('relative flex-1 overflow-hidden bg-[#121010]', wide ? 'min-h-[156px] sm:min-h-[230px]' : 'min-h-[132px] sm:min-h-[230px]')}>{children}</div>
      <div className="px-3.5 sm:px-5 pt-3 pb-4">
        <h3 className="text-[15.5px] sm:text-[17px] font-semibold tracking-[-0.02em] text-white">
          {href ? <Link href={href} className={cn('outline-none focus-visible:underline', !live && 'after:absolute after:inset-0')}>{name}</Link> : name}
        </h3>
        <p className="mt-0.5 text-[13.5px] sm:text-[14.5px] leading-snug text-white/60">{text}</p>
      </div>
    </li>
  );
}

function Part({ id, title, children }) {
  return (
    <section id={id} className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 w-full pt-12 sm:pt-16 scroll-mt-24">
      <h2 className="mb-5 sm:mb-6 text-[28px] sm:text-[38px] leading-[1.08] font-bold tracking-[-0.035em] text-white">{title}</h2>
      <ul className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">{children}</ul>
    </section>
  );
}

const Fill = ({ name, alt }) => <div className="absolute inset-0 [&>video]:h-full [&>video]:object-cover"><Loop name={name} alt={alt} /></div>;
const Still = ({ name, alt, className }) => <img src={`/landing/${name}.webp`} alt={alt} loading="lazy" decoding="async" className={cn('absolute inset-0 h-full w-full object-cover', className)} />;
const Middle = ({ children, className }) => <div className={cn('absolute inset-0 flex items-center justify-center p-4', className)}>{children}</div>;
const look = (id) => TEMPLATES.find((t) => t.id === id);
const Look = ({ id, sample, zoom = 2.4, className }) => {
  const t = look(id);
  return <TemplatePreview template={t} sample={sample} play="view" aspect={1} zoom={zoom} centered fit className={className} />;
};
const Bubble = ({ mine, children }) => <p className={cn('max-w-[90%] w-fit rounded-2xl px-3.5 py-2 text-[13.5px] leading-snug', mine ? 'ml-auto bg-white text-black' : 'bg-white/[0.1] text-white/90')}>{children}</p>;
const WORDS = [['We', '0:01'], ['left', '0:01'], ['before', '0:02'], ['sunrise', '0:02'], ['to', '0:03'], ['find', '0:03'], ['a', '0:03'], ['road', '0:04']];

/** n: numbers.js. voices: a few of them, with a play button. */
export function FeatureTiles({ n, voices, aiEditor }) {
  return (
    <>
      <CaptionFontFaces />
      <PartsBar parts={PARTS} />

      <Part id="captions" title="Captions">
        <Tile wide title="Word by word" text="Every word lights up as you say it." href="/caption-generator">
          <div className="absolute inset-0 flex items-center justify-center [&>*]:w-full [&>*]:shrink-0"><Look id="cr-mega-hook" zoom={1.6} sample="Every word lights up on time" /></div>
        </Tile>
        <Tile title={`${n.templates} looks`} text="Pick one, change it later." href="/templates">
          <div className="absolute inset-0 grid grid-cols-2 grid-rows-2 [&>*]:h-full [&>*]:!aspect-auto [&>*]:overflow-hidden">
            <Look id="lyric-neon-nights" sample="city lights" /><Look id="cr-marker" sample="come up" /><Look id="cr-gold-shimmer" sample="pure gold" /><Look id="cr-comic-burst" sample="so good" />
          </div>
        </Tile>
        <Tile title="Hindi and Hinglish" text="Devanagari or Roman letters." href="/caption-generator/hindi">
          <div className="absolute inset-0 grid grid-rows-2 [&>*]:h-full [&>*]:!aspect-auto [&>*]:overflow-hidden">
            <Look id="hi-desi-tadka" zoom={3.6} sample="आज की शुरुआत" /><Look id="hormozi" zoom={3.6} sample="aaj ki shuruaat" />
          </div>
        </Tile>
        <Tile wide title="Click a word to fix it" text="Its time stays right." href="/caption-generator">
          <Middle className="flex-wrap content-center gap-2 max-w-[440px] mx-auto">
            {WORDS.map(([w, t], i) => (
              <span key={w} className={cn('rounded-xl px-3 py-1.5 text-[16px] font-medium', i === 3 ? 'bg-white text-black ring-4 ring-brand/50' : 'bg-white/[0.08] text-white/85')}>
                {w}<span className={cn('ml-1.5 text-[11px] tabular-nums', i === 3 ? 'text-black/55' : 'text-white/50')}>{t}</span>
              </span>
            ))}
          </Middle>
        </Tile>
        <Tile wide title="Subtitle files" text="SRT, VTT and more, or see-through video." href="/caption-generator/auto-subtitles">
          <Middle className="flex-wrap content-center gap-2">{['SRT', 'VTT', 'ASS', 'LRC', 'TTML', 'TXT', 'WebM'].map((x) => <span key={x} className="rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2 font-mono text-[14px] text-white/85">.{x.toLowerCase()}</span>)}</Middle>
        </Tile>
      </Part>

      <Part id="edit" title="Edit">
        <Tile wide title="A real timeline" text="As many layers as you need." href="/features/video-editor">
          <div className="absolute inset-0 [&>video]:h-full [&>video]:object-cover [&>video]:object-left-top"><Loop name="tile-timeline" alt="The timeline with titles, clips and transitions, and the playhead moving over it" /></div>
        </Tile>
        <Tile wide live title="Colour" text="Drag the line to compare." href="/features/video-editor"><Compare before="tile-plain" after="tile-graded" label="Before and after the colour change" /></Tile>
        <Tile wide title="Keyframes" text="Move, turn and size anything." href="/features/video-editor"><Fill name="tile-keyframes" alt="A paper plane that flies, turns and grows over a mountain sunrise" /></Tile>
        <Tile title="Remove background" text="No green screen needed.">
          <div className="absolute inset-0 bg-[repeating-conic-gradient(#2a2726_0_25%,#1b1918_0_50%)] bg-[length:22px_22px]" />
          <Still name="tile-before" alt="" className="animate-reveal motion-reduce:hidden" />
          <svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMax meet" className="absolute inset-x-0 bottom-0 h-[88%] w-full" role="img" aria-label="A drawn person who stays while the background goes">
            <path d="M30 200c2-46 26-66 70-66s68 20 70 66z" fill="#ff7a59" /><path d="M86 112h28v28c0 8-28 8-28 0z" fill="#c98a63" />
            <circle cx="100" cy="86" r="34" fill="#dc9c72" /><path d="M64 88c-6-40 18-56 40-54 26 2 38 22 32 54-4-14-10-22-18-26-16 8-36 8-46 4-4 6-6 12-8 22z" fill="#2b1d1a" />
            <circle cx="88" cy="90" r="3.2" fill="#2b1d1a" /><circle cx="112" cy="90" r="3.2" fill="#2b1d1a" /><path d="M89 102q11 9 22 0" stroke="#2b1d1a" strokeWidth="3" fill="none" strokeLinecap="round" />
          </svg>
        </Tile>
        <Tile title="Any shape" text="Reels, square or wide.">
          <Middle><div className="h-[100px] sm:h-[150px] aspect-video flex justify-center"><div className="relative h-full w-[31.6%] overflow-hidden rounded-xl ring-2 ring-white/80 motion-safe:animate-reframe"><Still name="tile-graded" alt="The same picture as a tall, square and wide video" /></div></div></Middle>
        </Tile>
      </Part>

      <Part id="sound" title="Voice and sound">
        <Tile wide live title={`${n.voices} AI voices`} text="Press play. Change the speed." href="/features/ai-voice"><div className="p-3.5 sm:p-5"><VoiceSamples voices={voices} /></div></Tile>
        <Tile wide live title={`${n.sounds} sound effects`} text="Press one and hear it." href="/features/ai-voice">
          <SoundButtons className="h-full" sounds={[['Whoosh', 'whoosh'], ['Pop', 'pop'], ['Ding', 'ding'], ['Boom', 'boom'], ['Camera', 'camera'], ['Glitch', 'glitch'], ['Sparkle', 'sparkle'], ['Coin', 'coin'], ['Applause', 'applause']].map(([name, sound]) => [name, { tool: 'sfx', sound }])} />
        </Tile>
        <Tile wide live title="Music" text="Gets quieter while someone speaks." href="/features/ai-voice">
          <SoundButtons className="h-full" sounds={[['Lo-fi', 'lofi', 80], ['Upbeat', 'upbeat', 120], ['Cinematic', 'cinematic', 70], ['Trap', 'trap', 140]].map(([name, style, bpm]) => [name, { tool: 'music', style, bpm, seconds: 12 }])} />
        </Tile>
        <Tile wide title="Say it with feeling" text={`${n.voiceEmotions} moods, plus speed and pitch.`} href="/features/ai-voice">
          <Middle className="flex-col gap-3">
            <Bubble>“We did it. We really did it!”</Bubble>
            <div className="flex flex-wrap justify-center gap-2">{[['Happy', '😄'], ['Calm', '😌'], ['Excited', '🤩'], ['Whisper', '🤫']].map(([m, e], i) => <span key={m} className={cn('rounded-full px-3.5 py-1.5 text-[14px]', i === 2 ? 'bg-white text-black font-medium' : 'bg-white/[0.08] text-white/80')}>{e} {m}</span>)}</div>
          </Middle>
        </Tile>
      </Part>

      <Part id="motion" title="Motion">
        <Tile wide live title={`${n.moves} animations`} text="Press one and watch." href="/features/motion-graphics"><MovesTile /></Tile>
        <Tile wide title="Maps that fly" text="Type two places. The plane goes." href="/features/motion-graphics"><Fill name="tile-map" alt="A plane that flies from New Delhi over Dubai to Paris on a globe" /></Tile>
        <Tile wide title="Charts that grow" text="Type your numbers." href="/features/motion-graphics"><div className="absolute inset-0 bg-[#14131c] [&>video]:h-full [&>video]:object-contain"><Loop name="tile-charts" alt="A bar chart whose bars grow" /></div></Tile>
        <Tile title={`${n.motion} graphics`} text="Counters, ratings, name tags." href="/features/motion-graphics"><Fill name="tile-graphics" alt="A number that counts up to 6,560 km and a star rating" /></Tile>
        <Tile title="Social buttons" text="Subscribe, like, follow." href="/features/motion-graphics"><Fill name="tile-social" alt="A subscribe button that is clicked and a like counter that goes up" /></Tile>
      </Part>

      <Part id="effects" title="Effects">
        <Tile wide title={`${n.transitions} transitions`} text="One click puts them on every cut." href="/features/transitions-effects"><Fill name="cuts" alt="Transitions between drawn landscapes, one after the other" /></Tile>
        <Tile title={`${n.effects} effects`} text="Glitch, halftone, oil paint." href="/features/transitions-effects"><Fill name="tile-effects" alt="The same road with one effect after the other" /></Tile>
        <Tile title="Looks" text="The mood in one click." href="/features/transitions-effects"><Fill name="tile-looks" alt="The same sunrise in one colour look after the other" /></Tile>
      </Part>

      <Part id="ai" title="AI">
        {aiEditor && (
          <Tile wide title="AI Editor" text="Photos in, finished video out." href="/features/ai-editor"><Still name="ai-result" alt="A finished video by the AI Editor" className="origin-[42%_52%] scale-[1.7]" /></Tile>
        )}
        <Tile wide title="Assistant" text="Ask for a change. Watch it happen." href="/features/ai-assistants">
          <Still name="tile-before" alt="A drawn camp at night" />
          <Still name="tile-after" alt="The same camp, warmer and with a title" className="motion-safe:animate-reveal" />
          <div className="absolute inset-x-4 bottom-4"><Bubble mine>Make it warmer and add a title</Bubble></div>
        </Tile>
        <Tile wide title="Claude and ChatGPT" text="They edit in your open project." href="/features/ai-assistants">
          <Middle className="flex-col !items-stretch gap-2.5 max-w-[420px] mx-auto"><Bubble mine>Cut the pauses and add captions</Bubble><Bubble>Done. The video is 9 seconds shorter and has captions.</Bubble></Middle>
        </Tile>
        <Tile wide title="Design notes" text="It remembers your fonts, colours and wishes.">
          <Middle>
            <div className="w-full max-w-[300px] rounded-2xl bg-[#fff8ec] p-4 text-[14px] text-black/80 shadow-xl -rotate-1">
              {['Titles in Montserrat', 'Warm colours, no neon', 'Logo at the end'].map((x) => <p key={x} className="flex items-center gap-2 py-1"><Check className="w-4 h-4 text-[#d9480f]" aria-hidden />{x}</p>)}
            </div>
          </Middle>
        </Tile>
      </Part>

      <Part id="tools" title="Tools">
        <Tile title="Converter" text="MOV, MP4, MP3, GIF, JPG." href="/features/media-converter">
          <Middle className="gap-2 sm:gap-3 font-mono text-[13px] sm:text-[16px] font-semibold text-white"><span className="rounded-xl bg-white/[0.09] px-2.5 sm:px-3.5 py-2.5">MOV</span><ArrowRight className="w-4 h-4 text-white/60" aria-hidden /><span className="rounded-xl bg-brand-gradient px-2.5 sm:px-3.5 py-2.5">MP4</span></Middle>
        </Tile>
        <Tile title="Brand kit" text="Your logo, colours and fonts.">
          <Middle className="flex-col gap-3"><span className="text-[34px] sm:text-[44px] leading-none font-bold tracking-[-0.04em] text-white">Aa</span><div className="flex -space-x-1.5">{['#ff7a59', '#ff4f7b', '#ffd08a', '#2f6fed', '#ffffff'].map((c) => <span key={c} className="h-8 w-8 rounded-full border-2 border-[#121010]" style={{ background: c }} />)}</div></Middle>
        </Tile>
        <Tile title="Reel templates" text="Put your clips in.">
          <Middle className="gap-2">{['tile-graded', 'tile-before', 'tile-looks'].map((x, i) => <div key={x} className={cn('relative h-[86%] aspect-[9/16] overflow-hidden rounded-xl border border-white/20', i !== 1 && 'opacity-60 max-sm:hidden')}><Still name={x} alt="" /></div>)}</Middle>
        </Tile>
        <Tile title="Share and comment" text="Notes on the exact second.">
          <Still name="tile-graded" alt="" />
          <span className="absolute left-3 top-3 flex items-center gap-2 rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-[13px] font-medium text-black shadow-lg"><MessageCircle className="w-4 h-4 text-[#d9480f]" aria-hidden />0:04 Love this</span>
        </Tile>
        <Tile wide title="Phone and computer" text="Same project, nothing to install.">
          <Middle className="items-end gap-6 !pb-0">
            <div className="relative w-[58%] aspect-[16/10] self-end overflow-hidden rounded-t-xl border border-b-0 border-white/20"><Still name="studio" alt="The editor on a computer" className="object-top" /></div>
            <div className="relative w-[18%] aspect-[9/16] self-end overflow-hidden rounded-t-2xl border-2 border-b-0 border-white/25"><Still name="phone" alt="The editor on a phone" className="object-top" /></div>
          </Middle>
        </Tile>
        <Tile wide title="Export" text="For posting, for editing, for your files.">
          <Middle className="flex-wrap content-center gap-2">{['MP4', 'See-through WebM', 'Green screen', 'GIF', 'MP3', 'Up to 4K'].map((x) => <span key={x} className="flex items-center gap-1.5 rounded-xl bg-white/[0.08] px-3.5 py-2 text-[14px] font-medium text-white/85"><Download className="w-3.5 h-3.5 text-brand-soft" aria-hidden />{x}</span>)}</Middle>
        </Tile>
      </Part>
    </>
  );
}
