// The sections of the home page between the hero and the footer. Short on purpose: the details live on
// /features and its pages, all plans on /pricing, all questions on /faq.
import Link from 'next/link';
import { ArrowRight, BarChart3, Captions, MessageSquare, Mic, Play, Scissors, Sparkles, Upload, Wand2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { ExampleChat, Frame } from './FeatureSections';
import { HOME_FAQS } from './faqs';
import { HomePrices } from './HomePrices';
import { LookRow } from './LookRow';
import { Loop, Screen } from './Screen';
import { Faq } from './sections';
import { Stage } from './Stage';
import { VoiceSamples } from './VoiceSamples';

const WRAP = 'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 w-full';
const PAD = 'py-10 sm:py-14';
const MORE = 'inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-brand-soft hover:text-white transition-colors';

const Title = ({ children, className }) => <h2 className={cn('text-[30px] sm:text-[42px] leading-[1.06] font-bold tracking-[-0.035em] text-white text-balance', className)}>{children}</h2>;

/** The whole editor on a computer, a close picture on a phone, where a small editor could not be read. */
const Show = ({ wide, phone }) => (
  <Frame>
    <div className="aspect-video sm:aspect-[16/10] overflow-hidden">
      <div className="sm:hidden">{phone}</div>
      <div className="max-sm:hidden">{wide}</div>
    </div>
  </Frame>
);

export function SeeItWork({ n, voices, aiEditor }) {
  const icon = (Icon) => <Icon className="w-4 h-4" aria-hidden />;
  const tabs = [
    aiEditor && {
      id: 'ai-editor', label: 'AI Editor', icon: icon(Wand2), title: 'Photos in, finished video out', text: 'Say what you want and check the plan. The AI makes the video.', link: ['/features/ai-editor', 'About the AI Editor'],
      media: <Show wide={<Screen name="ai-editor" alt="The AI Editor: a plan with scenes, products and prices, and a button to make the video" />} phone={<Screen name="ai-editor-phone" half alt="The AI Editor with the plan of a video" />} />,
    },
    {
      id: 'captions', label: 'Captions', icon: icon(Captions), title: 'Captions that write themselves', text: 'Hindi, Hinglish and English, timed to every word.', link: ['/caption-generator', 'About AI captions'],
      media: <Show wide={<Screen name="captions" alt="The caption editor: the spoken words in a list, and a vertical video with moving captions" />} phone={<div className="-translate-y-[57%]"><Screen name="panel-captions" half alt="The spoken words in a list, each with its time" /></div>} />,
    },
    {
      id: 'edit', label: 'Edit', icon: icon(Scissors), title: 'A real timeline in your browser', text: 'Layers, colour, keyframes. Nothing to install.', link: ['/features/video-editor', 'About the editor'],
      media: <Show wide={<Loop name="editing" alt="The timeline playing a travel video with titles, transitions, voice and music" />} phone={<div className="aspect-video [&>video]:h-full [&>video]:object-cover [&>video]:object-left-top"><Loop name="tile-timeline" alt="The timeline with titles, clips and transitions, and the playhead moving over it" /></div>} />,
    },
    {
      id: 'voice', label: 'Voice', icon: icon(Mic), title: `${n.voices} AI voices`, text: 'Type it, hear it, put it in your video.', link: ['/features/ai-voice', 'Hear all voices'],
      media: (
        <div className="sm:aspect-[16/10] rounded-[24px] glass-tile p-4 sm:p-8 grid lg:grid-cols-[0.75fr_1.25fr] gap-8 items-center overflow-hidden">
          <div className="hidden lg:block h-full overflow-hidden rounded-[18px]"><Screen name="panel-sound" half alt="The Sound panel: text to turn into speech, a choice of voices, speed and pitch" /></div>
          <div>
            <p className="mb-4 text-[17px] font-semibold text-white">Press play and listen</p>
            <VoiceSamples voices={voices} />
          </div>
        </div>
      ),
    },
    {
      id: 'motion', label: 'Motion', icon: icon(BarChart3), title: `${n.motion} motion graphics`, text: 'Maps, charts and counters. Fill in your words.', link: ['/features/motion-graphics', 'About motion graphics'],
      media: <Show wide={<Screen name="motion" alt="A globe with a flight route, a number counter and a bar chart in the editor" />} phone={<Loop name="tile-map" alt="A plane that flies from New Delhi to Paris on a globe" />} />,
    },
    {
      id: 'effects', label: 'Effects', icon: icon(Sparkles), title: `${n.transitions} transitions, ${n.effects} effects`, text: 'Drop one on a cut and see it straight away.', link: ['/features/transitions-effects', 'About effects'],
      media: <Show wide={<div className="aspect-[16/10] [&>video]:h-full [&>video]:object-cover"><Loop name="cuts" alt="Transitions between drawn landscapes, one after the other" /></div>} phone={<Loop name="cuts" alt="Transitions between drawn landscapes, one after the other" />} />,
    },
    {
      id: 'assistant', label: 'Assistant', icon: icon(MessageSquare), title: 'Edit by asking', text: 'In the app, or with Claude and ChatGPT.', link: ['/features/ai-assistants', 'About assistants'],
      media: (
        <div className="sm:aspect-[16/10] grid lg:grid-cols-[0.8fr_1.2fr] gap-6 items-center">
          <ExampleChat short />
          <div className="max-lg:hidden"><Frame><Screen name="reel" half alt="The finished reel in the editor, with captions, music and transitions" /></Frame></div>
        </div>
      ),
    },
  ].filter(Boolean);
  return (
    <section id="features" className={cn(WRAP, PAD, 'max-w-[900px] scroll-mt-12')}>
      <Title className="mb-5 sm:mb-6 text-center">See it work</Title>
      <Stage tabs={tabs} />
      <div className="mt-4 text-center"><Link href="/features" className={MORE}>All features <ArrowRight className="w-4 h-4" aria-hidden /></Link></div>
    </section>
  );
}

export function Looks({ n }) {
  return (
    <section className={PAD}>
      <div className={cn(WRAP, 'mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-1')}>
        <Title>{n.templates} caption looks</Title>
        <Link href="/templates" className={MORE}>See all {n.templates} <ArrowRight className="w-4 h-4" aria-hidden /></Link>
      </div>
      <LookRow />
    </section>
  );
}

const Picture = ({ children }) => <div className="relative h-[112px] sm:h-[190px] rounded-[18px] sm:rounded-[22px] overflow-hidden border border-white/[0.08] bg-white/[0.03]" aria-hidden>{children}</div>;
const STEPS = [
  ['Upload', (
    <Picture>
      <div className="absolute inset-2 sm:inset-4 rounded-[12px] sm:rounded-[16px] border border-dashed border-white/25 flex items-center justify-center gap-1.5 sm:gap-3">
        <Upload className="w-5 h-5 sm:w-6 sm:h-6 text-brand-soft" />
        {['tile-graded', 'tile-before'].map((x, i) => <img key={x} src={`/landing/${x}-s.avif`} alt="" width="480" height="270" loading="lazy" className={cn('w-[32%] h-auto rounded-lg shadow-lg', i ? 'rotate-3' : '-rotate-3')} />)}
      </div>
    </Picture>
  )],
  ['Edit', <Picture key="edit"><img src="/landing/tile-timeline.webp" alt="" width="960" height="224" loading="lazy" className="h-full w-full object-cover object-[62%_100%]" /></Picture>],
  ['Post', (
    <Picture>
      <div className="absolute left-1/2 top-3 sm:top-5 w-[68px] sm:w-[112px] -translate-x-1/2 rounded-[14px] sm:rounded-[22px] border-[3px] sm:border-[5px] border-white/15 overflow-hidden"><img src="/landing/hero-reel-s.avif" alt="" loading="lazy" className="w-full h-auto" /></div>
      <span className="absolute left-1/2 top-[52%] -translate-x-1/2 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-white/90 flex items-center justify-center"><Play className="w-4 h-4 ml-0.5 fill-black text-black" /></span>
    </Picture>
  )],
];

export function Steps() {
  return (
    <section className={cn(WRAP, PAD)}>
      <h2 className="sr-only">Three steps</h2>
      <ol className="grid grid-cols-3 gap-2.5 sm:gap-5">
        {STEPS.map(([name, picture], i) => (
          <li key={name}>
            {picture}
            <h3 className="mt-2.5 text-[15.5px] sm:text-[18px] font-semibold tracking-[-0.02em] text-white"><span className="mr-1.5 text-white/50">{i + 1}</span>{name}</h3>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Prices() {
  return (
    <section id="pricing" className={cn(WRAP, PAD, 'scroll-mt-16')}>
      <Title className="mb-7 text-center">Start free, grow when you like</Title>
      <HomePrices />
    </section>
  );
}

export function Questions() {
  return (
    <section className={PAD}>
      <Title className="mb-7 px-4 text-center">Questions</Title>
      <Faq items={HOME_FAQS} heading={false} first={null} className="pb-0 w-full" />
      <div className="mt-4 text-center"><Link href="/faq" className={MORE}>All questions <ArrowRight className="w-4 h-4" aria-hidden /></Link></div>
    </section>
  );
}
