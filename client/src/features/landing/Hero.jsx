'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Volume2, VolumeX } from 'lucide-react';
import { TEMPLATES } from '@framity/shared';
import LightRays from '@/components/reactbits/LightRays';
import { TemplatePreview } from '@/features/captions/TemplatePreview';
import { BRAND } from '@/lib/theme';
import { useSite } from '@/lib/site';
import { Loop, Screen } from './Screen';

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

const Phone = ({ children }) => (
  <div className="rounded-[2rem] p-[6px] bg-gradient-to-b from-white/25 to-white/5 shadow-[0_40px_80px_-20px_rgba(0,0,0,0.8)]">
    <div className="rounded-[1.65rem] overflow-hidden [clip-path:inset(0_round_1.65rem)] bg-black">{children}</div>
  </div>
);

/** The reel in the phone: our own, or the clip chosen in Admin -> Customization */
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

  if (!clip) return <Phone><Loop name="hero-reel" alt="A finished travel reel with moving captions" /></Phone>;
  if (!template) return null;

  return (
    <div className="relative">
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
      <div className={`mt-4 flex items-center justify-center gap-1.5 ${captionsOn ? '' : 'invisible'}`}>
        {HERO_TEMPLATES.map((t, i) => (
          <button
            key={t.id}
            onClick={() => setIndex(i)}
            aria-label={`Show ${t.name}`}
            className={`h-1.5 rounded-full transition-all duration-500 ease-apple ${i === index ? 'w-6 bg-brand-gradient' : 'w-1.5 bg-white/25 hover:bg-white/50'}`}
          />
        ))}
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

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-12 pb-10 sm:pb-12">
        <div className="text-center max-w-4xl mx-auto">
          {/* 36px: as many lines before and after the font arrives, so the page doesn't jump on phones */}
          <h1 className="text-[36px] leading-[1.04] sm:text-[54px] lg:text-[62px] font-bold tracking-[-0.045em] text-white text-balance">
            The AI video editor for Reels, Shorts <span className="text-brand-gradient">and everything after</span>
          </h1>
          <p className="mt-4 text-[17px] sm:text-[18px] leading-relaxed text-white/65 max-w-2xl mx-auto text-balance">
            Cut, caption, voice and animate in your browser, in Hindi, Hinglish and English.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/register"
              className="group w-full sm:w-auto h-12 px-7 rounded-full bg-brand-gradient shadow-brand text-white font-semibold text-[15px] flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.98] transition-all"
            >
              Start for free
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
            <a
              href="#features"
              className="w-full sm:w-auto h-12 px-6 rounded-full glass text-white font-medium text-[15px] flex items-center justify-center hover:bg-white/[0.1] transition-colors"
            >
              See what it does
            </a>
          </div>
        </div>

        {/* the editor, with the finished reel on a phone in front of it */}
        <div className="relative mt-8 sm:mt-9 max-w-[860px] mx-auto sm:pr-[6%] sm:pb-6">
          <div className="absolute inset-x-[10%] top-[10%] bottom-0 rounded-full bg-brand-gradient opacity-20 blur-3xl" />
          <div className="relative rounded-[14px] sm:rounded-[22px] p-1 sm:p-2 bg-gradient-to-b from-white/[0.18] to-white/[0.05] shadow-[0_50px_110px_-30px_rgba(0,0,0,0.95)]">
            <div className="rounded-[11px] sm:rounded-[15px] overflow-hidden bg-[#141414]">
              <Screen name="studio" eager alt="Framity Studio: a travel video with a title, transitions, voice and music on the timeline" />
            </div>
          </div>
          <div className="relative mx-auto -mt-10 w-[54vw] max-w-[230px] sm:absolute sm:mt-0 sm:right-0 sm:bottom-0 sm:w-[20%] sm:max-w-none">
            <PhoneDemo />
          </div>
        </div>
      </div>
    </section>
  );
}
