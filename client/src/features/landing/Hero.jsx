'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Download, Languages, Play, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { TEMPLATES } from '@framity/shared';
import LightRays from '@/components/reactbits/LightRays';
import { TemplatePreview } from '@/features/captions/TemplatePreview';
import { BRAND } from '@/lib/theme';
import { useSite } from '@/lib/site';

// Templates the hero phone cycles through: one of each mood
const HERO_TEMPLATES = ['cr-mega-hook', 'lyric-neon-nights', 'hi-desi-tadka', 'cr-comic-burst']
  .map((id) => TEMPLATES.find((t) => t.id === id))
  .filter(Boolean);
const CYCLE_MS = 4200;

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches), []);
  return reduced;
}

// The headline does what the product does: words light up one by one, karaoke style
function KaraokeLine({ words }) {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(words.length - 1);

  useEffect(() => {
    if (reduced) return undefined;
    let i = 0;
    setActive(0);
    const timer = setInterval(() => {
      i = (i + 1) % (words.length + 2); // two beats of rest on the last word
      setActive(Math.min(i, words.length - 1));
    }, 520);
    return () => clearInterval(timer);
  }, [words.length, reduced]);

  return (
    <span className="inline-flex flex-wrap justify-center lg:justify-start gap-x-[0.22em]">
      {words.map((w, i) => (
        <span
          key={w}
          className={`relative inline-block px-[0.12em] rounded-[0.18em] transition-all duration-300 ease-apple ${
            i === active
              ? 'bg-brand-amber text-[#1a1206] -rotate-2 scale-[1.04] shadow-[0_10px_40px_-10px_rgba(255,209,72,0.7)]'
              : i < active
                ? 'text-white'
                : 'text-white/35'
          }`}
        >
          {w}
        </span>
      ))}
    </span>
  );
}

// The admin's clip (Admin -> Customization), filling the phone screen, with sound.
// Browsers refuse autoplay with sound until the visitor has interacted with the page, so we try
// with sound, fall back to muted, and switch the sound on at the first click / tap / key press.
// A speaker button lets the visitor toggle it, and the clip pauses while the hero is off-screen.
function HeroClip({ src, poster, onFail }) {
  const ref = useRef(null);
  const [muted, setMuted] = useState(false);
  const userMuted = useRef(false); // the visitor pressed mute: don't auto-unmute again

  useEffect(() => {
    const v = ref.current;
    if (!v) return undefined;
    userMuted.current = false;

    const unmuteOnGesture = () => {
      removeGestureListeners();
      if (userMuted.current) return;
      v.muted = false;
      setMuted(false);
      v.play().catch(() => {});
    };
    const events = ['pointerdown', 'keydown', 'touchend'];
    const removeGestureListeners = () => events.forEach((e) => document.removeEventListener(e, unmuteOnGesture, true));

    v.muted = false;
    setMuted(false);
    v.play().catch(() => {
      // blocked with sound: play muted for now and unmute on the first interaction
      v.muted = true;
      setMuted(true);
      v.play().catch(() => {});
      events.forEach((e) => document.addEventListener(e, unmuteOnGesture, true));
    });

    // pause (and silence) while scrolled out of view, resume when back
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) v.play().catch(() => {});
      else v.pause();
    }, { threshold: 0.25 });
    io.observe(v);

    return () => {
      removeGestureListeners();
      io.disconnect();
    };
  }, [src]);

  const toggle = (e) => {
    e.stopPropagation();
    const v = ref.current;
    if (!v) return;
    const next = !v.muted;
    v.muted = next;
    userMuted.current = next;
    setMuted(next);
    if (!next) v.play().catch(() => {});
  };

  return (
    <>
      <video
        ref={ref}
        key={src}
        src={src}
        poster={poster || undefined}
        loop
        playsInline
        preload="auto"
        onError={onFail}
        className="absolute inset-0 w-full h-full object-cover rounded-[inherit]"
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={muted ? 'Unmute video' : 'Mute video'}
        className="absolute bottom-3 right-3 z-40 w-9 h-9 rounded-full bg-black/55 backdrop-blur flex items-center justify-center text-white hover:bg-black/70 transition-colors"
      >
        {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
      </button>
    </>
  );
}

const Handle = () => (
  <div className="absolute top-10 left-3 right-3 z-30 flex items-center gap-1.5">
    <div className="w-6 h-6 rounded-full bg-brand-gradient" />
    <span className="text-[11px] font-semibold text-white/90 drop-shadow">@yourchannel</span>
  </div>
);

function PhoneDemo() {
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();
  const template = HERO_TEMPLATES[index];
  const hero = useSite()?.hero;
  const [clipFailed, setClipFailed] = useState(false);
  const clip = hero?.videoUrl && !clipFailed ? hero.videoUrl : null;
  const captionsOn = !clip || hero.showCaptions !== false;

  useEffect(() => {
    if (reduced || HERO_TEMPLATES.length < 2) return undefined;
    const timer = setInterval(() => setIndex((i) => (i + 1) % HERO_TEMPLATES.length), CYCLE_MS);
    return () => clearInterval(timer);
  }, [reduced]);

  if (!template) return null;

  return (
    <div className="relative mx-auto w-[min(76vw,300px)]">
      {/* glow under the phone */}
      <div className="absolute -inset-10 rounded-full bg-brand-gradient opacity-30 blur-3xl" />

      <div className="relative rounded-[2.6rem] p-[7px] bg-gradient-to-b from-white/25 to-white/5 shadow-[0_40px_80px_-20px_rgba(0,0,0,0.8)]">
        {/* clip-path as well as overflow-hidden: browsers put the video on its own GPU layer,
            which border-radius alone doesn't clip, so its square corners leaked past the screen */}
        <div className="relative isolate rounded-[2.2rem] overflow-hidden [clip-path:inset(0_round_2.2rem)] bg-black">
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-40 w-20 h-5 rounded-full bg-black" />
          {clip && <HeroClip src={clip} poster={hero.posterUrl} onFail={() => setClipFailed(true)} />}
          {captionsOn ? (
            <TemplatePreview key={template.id} template={template} play="always" transparent={!!clip} className="relative w-full">
              <Handle />
            </TemplatePreview>
          ) : (
            <div className="relative w-full aspect-[9/16]">
              <Handle />
            </div>
          )}
        </div>
      </div>

      {/* template switcher dots */}
      <div className={`mt-5 flex items-center justify-center gap-1.5 ${captionsOn ? '' : 'invisible'}`}>
        {HERO_TEMPLATES.map((t, i) => (
          <button
            key={t.id}
            onClick={() => setIndex(i)}
            aria-label={`Show ${t.name}`}
            className={`h-1.5 rounded-full transition-all duration-500 ease-apple ${i === index ? 'w-6 bg-brand-gradient' : 'w-1.5 bg-white/25 hover:bg-white/50'}`}
          />
        ))}
      </div>

      {/* floating glass chips */}
      <div className="hidden sm:flex absolute -left-28 top-[16%] glass rounded-2xl px-3.5 py-2.5 items-center gap-2.5 animate-floaty">
        <span className="w-8 h-8 rounded-xl bg-brand-gradient flex items-center justify-center">
          <Sparkles className="w-4 h-4 text-white" />
        </span>
        <div>
          <div className="text-[11px] text-white/50">Template</div>
          <div className="text-[13px] font-semibold text-white">{template.name}</div>
        </div>
      </div>
      <div className="hidden sm:flex absolute -right-24 top-[68%] glass rounded-2xl px-3.5 py-2.5 items-center gap-2.5 animate-floaty [animation-delay:-2s]">
        <span className="w-8 h-8 rounded-xl bg-ios-purple/90 flex items-center justify-center">
          <Languages className="w-4 h-4 text-white" />
        </span>
        <div>
          <div className="text-[11px] text-white/50">Languages</div>
          <div className="text-[13px] font-semibold text-white">हिंदी · Hinglish · EN</div>
        </div>
      </div>
      <div className="hidden md:flex absolute -left-24 bottom-[2%] glass rounded-2xl px-3.5 py-2.5 items-center gap-2.5 animate-floaty [animation-delay:-4s]">
        <span className="w-8 h-8 rounded-xl bg-ios-green/90 flex items-center justify-center">
          <Download className="w-4 h-4 text-white" />
        </span>
        <div>
          <div className="text-[11px] text-white/50">Export</div>
          <div className="text-[13px] font-semibold text-white">MP4 · WebM · SRT</div>
        </div>
      </div>
    </div>
  );
}

export function Hero() {
  return (
    <section className="relative -mt-16 pt-16 overflow-hidden isolate">
      {/* background: warm light rays from above (React Bits, WebGL; pauses off-screen) */}
      <div className="absolute inset-0 -z-10">
        <LightRays
          raysOrigin="top-center"
          raysColor={BRAND.soft}
          raysSpeed={0.8}
          lightSpread={0.9}
          rayLength={2.2}
          glow={0.5}
          haze={0.2}
          intensity={0.9}
          saturation={1.2}
          followMouse
          mouseInfluence={0.08}
          cursorShadow={false}
          clickPulse={false}
        />
      </div>
      {/* faint grid + fades so the section melts into the page */}
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,#000_30%,transparent_75%)]" />
      <div className="absolute inset-x-0 bottom-0 h-40 -z-10 bg-gradient-to-b from-transparent to-ink" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 sm:pt-24 pb-20 lg:pb-28 grid lg:grid-cols-12 gap-14 lg:gap-8 items-center">
        <div className="lg:col-span-7 text-center lg:text-left">
          <Link
            href="/templates"
            className="inline-flex items-center gap-2 h-8 pl-1 pr-3 rounded-full glass text-[12.5px] font-medium text-white/80 hover:text-white transition-colors"
          >
            <span className="h-6 px-2 rounded-full bg-brand-gradient text-white text-[11px] font-semibold flex items-center">New</span>
            {TEMPLATES.length} animated caption templates
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>

          <h1 className="mt-7 text-[44px] leading-[1.02] sm:text-[64px] lg:text-[76px] font-bold tracking-[-0.045em] text-white">
            Captions that make people{' '}
            <span className="block mt-1">
              <KaraokeLine words={['stop', 'scrolling.']} />
            </span>
          </h1>

          <p className="mt-7 text-[17px] sm:text-[19px] leading-relaxed text-white/60 max-w-xl mx-auto lg:mx-0">
            The AI caption generator for Reels, Shorts and TikTok. Upload a video and get word-by-word animated
            captions in minutes: Hindi, Hinglish and English, styled, timed and ready to post.
          </p>

          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3">
            <Link
              href="/register"
              className="group w-full sm:w-auto h-12 px-7 rounded-full bg-brand-gradient shadow-brand text-white font-semibold text-[15px] flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.98] transition-all"
            >
              Start for free
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <a
              href="#demo"
              className="w-full sm:w-auto h-12 px-6 rounded-full glass text-white font-medium text-[15px] flex items-center justify-center gap-2 hover:bg-white/[0.1] transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              Try the styles
            </a>
          </div>
          <p className="mt-4 text-[13px] text-white/40">No credit card required · GST invoice with every plan</p>
        </div>

        <div className="lg:col-span-5">
          <PhoneDemo />
        </div>
      </div>
    </section>
  );
}
