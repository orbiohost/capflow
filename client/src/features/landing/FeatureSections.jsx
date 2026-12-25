// The features of the home page: a heading people search for, a few facts and the real app on screen.
// Drawn on the server, so all of the text is in the page before any script runs.
import Link from 'next/link';
import {
  AppWindow, ArrowRight, AudioLines, BarChart3, Captions, Check, Download, FileVideo, Globe, GraduationCap, LayoutTemplate, MessageSquare, Mic,
  Palette, Scissors, Smartphone, Sparkles, SquarePlay, Upload, UserRound, Users, Wand2,
} from 'lucide-react';
import { GlassSpotlight } from '@/features/account/ui';
import { BRAND } from '@/lib/theme';
import { cn } from '@/lib/cn';
import { SectionHeading } from './sections';
import { Loop, Screen } from './Screen';
import { VoiceSamples } from './VoiceSamples';

const WRAP = 'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8';

/** A frame around a screen of the app */
export function Frame({ children, className }) {
  return (
    <div className={cn('relative rounded-[18px] sm:rounded-[24px] p-1.5 sm:p-2 bg-gradient-to-b from-white/[0.16] to-white/[0.04] shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)]', className)}>
      <div className="rounded-[13px] sm:rounded-[17px] overflow-hidden bg-[#141414]">{children}</div>
    </div>
  );
}

const TABS = [
  ['#captions', 'Captions', Captions],
  ['#editor', 'Edit', Scissors],
  ['#voice', 'Voice', Mic],
  ['#motion', 'Motion', BarChart3],
  ['#effects', 'Effects', Sparkles],
  ['#assistants', 'AI assistants', MessageSquare],
];

export function FeatureBar({ aiEditor }) {
  const tabs = aiEditor ? [['#ai-editor', 'AI Editor', Wand2], ...TABS] : TABS;
  return (
    <nav aria-label="Features" id="features" className="scroll-mt-20 px-4 pb-4">
      <ul className={cn('mx-auto max-w-3xl grid gap-1', aiEditor ? 'grid-cols-4 sm:grid-cols-7' : 'grid-cols-3 sm:grid-cols-6', ' p-1.5 rounded-[24px] glass')}>
        {tabs.map(([href, label, Icon]) => (
          <li key={href}>
            <a href={href} className="h-[68px] rounded-[18px] flex flex-col items-center justify-center gap-1.5 text-[13px] font-medium text-white/70 hover:text-white hover:bg-white/[0.07] transition-colors">
              <Icon className="w-5 h-5 text-brand-soft" />
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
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

function Feature({ id, eyebrow, title, text, facts, children, link }) {
  return (
    <section id={id} className={cn(WRAP, 'w-full py-16 sm:py-24 scroll-mt-16')}>
      <SectionHeading eyebrow={eyebrow} title={title} text={text} />
      {children}
      <Facts items={facts} />
      {link && (
        <Link href={link[0]} className="group mt-8 inline-flex items-center gap-1.5 text-[15px] font-semibold text-brand-soft hover:text-white transition-colors">
          {link[1]}
          <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}
    </section>
  );
}

export function AiEditorFeature() {
  return (
    <Feature
      id="ai-editor"
      eyebrow="New: AI Editor"
      title="Upload your photos or clips. Get a finished video."
      text="Say what you want in one line, or let it choose. The AI looks at your files, finds the products and prices, and shows you a plan before it makes anything."
      facts={[
        ['Made for selling', 'Price tags, old prices, offers and your phone number, taken from your own photos and words.'],
        ['Styles for every idea', 'Promotion, festival offer, catalogue, talking video, explainer, reel and more. Or describe your own.'],
        ['Yours to change', 'It opens as a normal project. Edit any clip yourself, or type what should be different.'],
      ]}
      link={['/features/ai-editor', 'See how the AI Editor works']}
    >
      <Frame>
        <Screen name="ai-editor" phone="ai-editor-phone" alt="The AI Editor in Framity: a plan with scenes, the products and prices it found, and a button to make the video" />
      </Frame>
    </Feature>
  );
}

export function CaptionsFeature({ n }) {
  return (
    <Feature
      id="captions"
      eyebrow="Captions"
      title="AI captions in Hindi, Hinglish and English"
      text="Upload a video and every word is written down and timed for you. Click a word to fix it, pick a look, and it is ready to post."
      facts={[
        ['Your language, your script', 'Hindi in Devanagari or in Roman letters, English, and Indian languages like Tamil, Telugu, Marathi and Bengali.'],
        [`${n.templates} moving styles`, 'Words that pop, sweep, bounce and light up as they are said.'],
        ['Take them anywhere', 'In the video, as SRT and other subtitle files, or see-through for Premiere Pro and DaVinci Resolve.'],
      ]}
      link={['/caption-generator', 'More about the AI caption generator']}
    >
      <Frame>
        <Screen name="captions" phone="panel-captions" alt="Framity's caption editor: the spoken words in a list, and a vertical video with animated captions beside it" />
      </Frame>
    </Feature>
  );
}

export function EditorFeature() {
  return (
    <Feature
      id="editor"
      eyebrow="Editor"
      title="A full video editor in your browser"
      text="Cut, layer, colour and mix on a real timeline. Nothing to install, and your projects open on any of your devices."
      facts={[
        ['As many layers as you need', 'Video, pictures, titles, shapes and sound, each on its own row.'],
        ['Move anything', 'Keyframes with smooth curves, masks, motion tracking and 3D layers.'],
        ['Simple first', 'Basic shows what you need every day. Advanced has the rest when you want it.'],
      ]}
      link={['/features/video-editor', 'More about the video editor']}
    >
      <Frame>
        <Loop name="editing" alt="The Framity timeline playing a travel video with titles, transitions, voice and music" />
      </Frame>
    </Feature>
  );
}

export function VoiceFeature({ n, voices }) {
  return (
    <Feature
      id="voice"
      eyebrow="Voice and sound"
      title={`Text to speech, music and ${n.sounds} sound effects`}
      text="Type what you want to say and hear it in a natural voice. Then add music that gets quieter by itself while someone speaks."
      facts={[
        [`${n.voices} AI voices`, 'Indian, British and American. Every voice speaks Hindi, Hinglish, English and many more languages.'],
        ['Speed and pitch', 'Make a voice slower, faster, higher or deeper, and choose the mood it speaks in.'],
        ['Sounds that fit', 'Whooshes, pops, clicks and hits in groups, with search and favourites.'],
      ]}
      link={['/features/ai-voice', 'Listen to every AI voice']}
    >
      <div className="grid lg:grid-cols-[0.8fr_1.2fr] gap-6 lg:gap-10 items-center">
        <Frame className="w-full max-w-[380px] mx-auto">
          <Screen name="panel-sound" alt="The Sound panel in Framity: text to turn into speech, a choice of voices, speed and pitch" />
        </Frame>
        <div>
          <h3 className="mb-4 text-[19px] font-semibold tracking-[-0.02em] text-white">Press play and listen</h3>
          <VoiceSamples voices={voices} />
        </div>
      </div>
    </Feature>
  );
}

export function MotionFeature({ n }) {
  return (
    <Feature
      id="motion"
      eyebrow="Motion graphics"
      title="Motion graphics without After Effects"
      text="Charts that grow, maps that fly from city to city, numbers that count up. Pick one, type your own words and numbers, done."
      facts={[
        [`${n.motion} ready graphics`, 'Counters, charts, name tags, location pins, chat bubbles and more.'],
        ['Maps and routes', 'Type two places and watch the plane fly, on a flat map or a globe.'],
        ['Or build your own', 'Shapes, text animation, cloners and expressions, for people who know them from After Effects.'],
      ]}
      link={['/features/motion-graphics', 'More about motion graphics']}
    >
      <Frame>
        <Screen name="motion" phone="motion-video" alt="A globe with a flight route, a number counter and a bar chart made in Framity's motion graphics panel" />
      </Frame>
    </Feature>
  );
}

export function EffectsFeature({ n }) {
  return (
    <Feature
      id="effects"
      eyebrow="Transitions and effects"
      title={`${n.transitions} transitions and ${n.effects} effects`}
      text="Glass, liquid, light, film and glitch. Drop one on a cut and see it straight away, or put one on every cut in a click."
      facts={[
        ['Fast on your device', 'Your graphics chip draws them, so you see the result while you edit.'],
        ['Easy to find', 'Ordered in packs, with search, favourites and the ones you used last.'],
        ['With a matching sound', 'Each transition can bring the sound that suits it.'],
      ]}
      link={['/features/transitions-effects', 'More about transitions and effects']}
    >
      <Frame>
        <Loop name="cuts" alt="Four of Framity's video transitions, one after the other, between drawn landscapes" />
      </Frame>
    </Feature>
  );
}

const CHAT = [
  ['you', 'Make a 12 second reel from my trip clips. Add captions and an upbeat song.'],
  ['ai', 'Done. Four clips cut to the length, captions in Mega Hook, and music that goes down while you speak.'],
  ['you', 'Smoother cuts please, and end on the camp fire.'],
  ['ai', 'I changed the three transitions and moved the camp to the end. It is in your editor now.'],
];

export function ExampleChat() {
  return (
    <div className="glass-tile rounded-[24px] p-4 sm:p-5">
      <div className="text-[12.5px] font-medium text-white/45">Example chat</div>
      <ul className="mt-3 space-y-2.5">
        {CHAT.map(([who, text]) => (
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

export function AssistantsFeature() {
  return (
    <Feature
      id="assistants"
      eyebrow="AI assistants"
      title="Let Claude or ChatGPT edit with you"
      text="Connect the assistant you already use and say what you want in plain words. It works in your real project, and you see each change as it happens."
      facts={[
        ['The whole editor', 'Cuts, titles, captions, voice, music, effects and motion graphics.'],
        ['You stay in charge', 'Pause it at any time, and undo what it did with Ctrl+Z.'],
        ['Connect in a minute', 'Copy one address from your account into the assistant, sign in and allow it.'],
      ]}
      link={['/features/ai-assistants', 'More about AI assistants']}
    >
      <div className="grid lg:grid-cols-[0.8fr_1.2fr] gap-6 lg:gap-8 items-center">
        <ExampleChat />
        <Frame>
          <Screen name="reel" phone="phone" alt="The finished reel open in the Framity editor, with captions, music and transitions on the timeline" />
        </Frame>
      </div>
    </Feature>
  );
}

const TOOLS = [
  [FileVideo, 'Media converter', 'MOV to MP4, video to MP3, smaller files for WhatsApp. It runs on your device, and saves to your project if you like.', '/features/media-converter'],
  [UserRound, 'Background removal', 'Cut a person out of a video without a green screen.'],
  [Palette, 'Brand kit', 'Your logo, colours and fonts, one click away in every project.'],
  [LayoutTemplate, 'Reel templates', 'Start from a finished reel and put your own clips in.'],
  [Users, 'Share and comment', 'Send a link, collect comments on the exact moment, or edit together.'],
  [Download, 'Every export you need', 'MP4 for posting, see-through WebM, green screen, and subtitle files.'],
];

export function MoreTools() {
  return (
    <section className={cn(WRAP, 'w-full py-16 sm:py-24')}>
      <SectionHeading eyebrow="More tools" title="Everything around the edit" />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {TOOLS.map(([Icon, title, text, href]) => (
          <GlassSpotlight key={title} intensity={0.08} className="rounded-[24px] p-6 sm:p-7">
            <Icon className="w-6 h-6 text-brand-soft" />
            <h3 className="mt-5 text-[18px] font-semibold tracking-[-0.02em] text-white">
              {href ? <Link href={href} className="inline-flex items-center gap-1.5 hover:text-brand-soft transition-colors">{title} <ArrowRight className="w-4 h-4" aria-hidden /></Link> : title}
            </h3>
            <p className="mt-1.5 text-[14.5px] leading-relaxed text-white/55">{text}</p>
          </GlassSpotlight>
        ))}
      </div>
    </section>
  );
}

const PEOPLE = [
  [SquarePlay, 'Reels and Shorts creators', 'Captions, sounds and 9:16 from the start.'],
  [AudioLines, 'Podcasters', 'Cut the pauses and turn a talk into clips with captions.'],
  [Users, 'Agencies', 'Brand kits, shared projects and templates for each client.'],
  [AppWindow, 'Software and product teams', 'Phone and laptop frames, cursor moves and ready product scenes.'],
  [GraduationCap, 'Teachers', 'Charts, maps and a clear voice for every lesson.'],
];

export function MadeFor() {
  return (
    <section className={cn(WRAP, 'w-full py-16 sm:py-24')}>
      <SectionHeading eyebrow="Who it is for" title="Made for the way you post" />
      <ul className="grid sm:grid-cols-2 lg:grid-cols-5 gap-x-6 gap-y-8">
        {PEOPLE.map(([Icon, title, text]) => (
          <li key={title} className="flex sm:block gap-4">
            <span className="w-11 h-11 shrink-0 rounded-2xl bg-white/[0.07] border border-white/[0.08] flex items-center justify-center">
              <Icon className="w-5 h-5 text-brand-soft" />
            </span>
            <div className="sm:mt-4">
              <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-white">{title}</h3>
              <p className="mt-1 text-[14px] leading-relaxed text-white/55">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const STEPS = [
  [Upload, 'Upload your clips', 'From your phone or computer. Vertical, square and wide videos all work.'],
  [Wand2, 'Edit, with AI where it helps', 'Cut and arrange, then let AI write the captions, speak the text or remove the background.'],
  [Download, 'Export and post', 'Save an MP4 in the right shape for Reels, Shorts, TikTok or YouTube.'],
];

export function HowItWorks() {
  return (
    <section className={cn(WRAP, 'w-full py-16 sm:py-24')}>
      <SectionHeading eyebrow="How it works" title="From raw clip to finished video in three steps" />
      <ol className="grid md:grid-cols-3 gap-4 sm:gap-5">
        {STEPS.map(([Icon, title, text], i) => (
          <li key={title}>
            <GlassSpotlight color={BRAND.coral} intensity={0.14} className="h-full rounded-[24px] p-7">
              <div className="flex items-center justify-between">
                <Icon className="w-6 h-6 text-brand-soft" />
                <span className="text-[44px] leading-none font-bold tracking-[-0.05em] text-white/[0.1]" aria-hidden>{i + 1}</span>
              </div>
              <h3 className="mt-5 text-[19px] font-semibold tracking-[-0.02em] text-white">{title}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-white/55">{text}</p>
            </GlassSpotlight>
          </li>
        ))}
      </ol>
    </section>
  );
}

const DEVICES = [
  [Globe, 'In the browser', 'Open framity.com, sign in and edit. Chrome and Edge work best.'],
  [AppWindow, 'As an app on your computer', 'Install it from the browser on Windows, Mac or Linux. It gets its own window and icon.'],
  [Smartphone, 'On your phone', 'The editor has its own layout for touch. Add it to your home screen on Android or iPhone.'],
];

export function Devices() {
  return (
    <section className={cn(WRAP, 'w-full py-16 sm:py-24 grid lg:grid-cols-[1.2fr_0.8fr] gap-12 items-center')}>
      <div>
        <div className="text-[13px] font-semibold text-brand-soft">Where it runs</div>
        <h2 className="mt-2 text-[34px] sm:text-[48px] leading-[1.05] font-bold tracking-[-0.035em] text-white">On your computer and your phone</h2>
        <ul className="mt-10 space-y-7">
          {DEVICES.map(([Icon, title, text]) => (
            <li key={title} className="flex gap-4">
              <Icon className="w-6 h-6 mt-0.5 shrink-0 text-brand-soft" />
              <div>
                <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-white">{title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-white/55 max-w-md">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className="mx-auto w-[min(74vw,290px)] rounded-[2.4rem] p-[7px] bg-gradient-to-b from-white/25 to-white/5 shadow-[0_40px_80px_-20px_rgba(0,0,0,0.8)]">
        <div className="rounded-[2rem] overflow-hidden bg-[#141414]">
          <Screen name="phone" alt="The Framity editor on a phone: the video on top, the timeline and tools under it" />
        </div>
      </div>
    </section>
  );
}
