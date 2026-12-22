import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  FileVideo,
  Languages,
  Music,
  RefreshCw,
  RotateCw,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  DEFAULT_ENGINE,
  ENGINES,
  engineSupportsLanguage,
  formatUploadLimit,
  SPOKEN_LANGUAGES,
  writingOptionsFor,
} from '@framity/shared';
import { Modal } from '@/components/ui/Modal';
import { useUpgrade } from '@/features/billing/UpgradeDialog';
import { isStorageFull } from '@/lib/api';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { clearPendingTemplate, pendingTemplate } from '@/features/captions/pendingTemplate';
import { TemplatePreview } from '@/features/captions/TemplatePreview';
import { TRANSCRIBE_ACCEPT, isTranscribable, mediaKindOf } from '@/features/studio/formats';
import { dashboardApi } from '../api';

const ACCEPTED_TYPES = TRANSCRIBE_ACCEPT;
const PREFS_KEY = 'capflow:upload-prefs';

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
  } catch {
    return {};
  }
}
function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

/** "Hello friends" in each language, so the Native script option shows what captions will look like. */
const NATIVE_EXAMPLES = {
  auto: 'नमस्ते दोस्तों', hi: 'नमस्ते दोस्तों', en: 'hello friends', bn: 'নমস্কার বন্ধুরা', mr: 'नमस्कार मित्रांनो',
  ta: 'வணக்கம் நண்பர்களே', te: 'నమస్కారం స్నేహితులారా', gu: 'નમસ્તે મિત્રો', kn: 'ನಮಸ್ಕಾರ ಸ್ನೇಹಿತರೇ',
  ml: 'നമസ്കാരം കൂട്ടുകാരേ', pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ ਦੋਸਤੋ', ur: 'السلام علیکم دوستو', ne: 'नमस्ते साथीहरू',
  es: 'hola amigos', fr: 'salut les amis', de: 'hallo Freunde', it: 'ciao amici', pt: 'olá amigos',
  ru: 'привет, друзья', ar: 'مرحبا يا أصدقاء', tr: 'merhaba arkadaşlar', id: 'halo teman-teman',
  ja: 'こんにちは、みんな', ko: '안녕하세요 여러분', zh: '朋友们好',
};

const MB = 1024 * 1024;
const formatMb = (bytes) => formatUploadLimit(bytes / MB);
const formatDuration = (seconds) => {
  if (!Number.isFinite(seconds)) return '';
  const s = Math.round(seconds);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};
const formatMinutes = (minutes) => (minutes < 10 ? minutes.toFixed(1) : Math.round(minutes)).toString();

/** Two steps: choose a video, then say how it should be captioned. initialFile skips step one. */
export function UploadModal({ onClose, initialFile = null }) {
  const router = useRouter();
  const prefs = useMemo(loadPrefs, []);

  // a file dropped anywhere on the home page may not be a video at all
  const droppedVideo = initialFile && isTranscribable(initialFile) ? initialFile : null;
  const [file, setFile] = useState(droppedVideo);
  const [media, setMedia] = useState(null); // { duration, width, height, previewable }
  const [title, setTitle] = useState(() => (droppedVideo ? droppedVideo.name.replace(/\.[^/.]+$/, '') : ''));
  const [spoken, setSpoken] = useState(prefs.spoken ?? 'auto');
  const [writing, setWriting] = useState(prefs.writing ?? 'native');
  const [engine, setEngine] = useState(prefs.engine ?? DEFAULT_ENGINE);
  const [template, setTemplate] = useState(() => pendingTemplate());

  const [plan, setPlan] = useState(undefined); // undefined = loading, null = couldn't load
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(() =>
    initialFile && !droppedVideo ? { message: `${initialFile.name} is not a video or audio file. Captions need a video (MP4, MOV, WebM, MKV…) or audio (MP3, M4A, WAV, OGG…). Open the Video Studio to edit images.` } : null,
  ); // { message, upgrade? }
  const startedAt = useRef(0);

  useEffect(() => {
    dashboardApi.uploadContext().then(setPlan);
  }, []);

  const { openUpgrade } = useUpgrade();

  // No limit on the size of one file: only the storage left on the plan can stop it
  const needsRoom = (f, p = plan) => p?.storageFreeBytes != null && f.size > p.storageFreeBytes;
  const storageReason = (f, p = plan) => ({ neededBytes: f.size, usedBytes: p?.storageUsedBytes, limitBytes: p?.storageLimitBytes });

  const acceptFile = (chosen) => {
    setFile(chosen);
    setMedia(null);
    setTitle(chosen.name.replace(/\.[^/.]+$/, ''));
    setError(null);
  };

  // The file does not fit: say so, and open the upgrade window with a plan that fits picked.
  // Once paid, the file is taken as if it had fitted.
  const askRoom = (chosen, p = plan) => {
    const takeIt = async () => {
      const fresh = await dashboardApi.uploadContext();
      if (fresh) setPlan(fresh);
      if (!fresh || !needsRoom(chosen, fresh)) acceptFile(chosen);
    };
    setFile(null);
    setError({
      message: p.storageFreeBytes > 0
        ? `${chosen.name} is ${formatMb(chosen.size)}, but only ${formatMb(p.storageFreeBytes)} of storage is free on your ${p.planName} plan. Delete old files, or upgrade for more space.`
        : `Your storage on the ${p.planName} plan is full. Delete old files, or upgrade for more space.`,
      upgrade: 'Upgrade for more storage',
      storage: storageReason(chosen, p),
      onPaid: takeIt,
    });
    openUpgrade({ reason: 'storage', ...storageReason(chosen, p) }).then((paid) => paid && takeIt());
  };

  // a file dropped on the home page was taken before the plan loaded; check it fits now
  useEffect(() => {
    if (!plan || !initialFile || file !== initialFile) return;
    if (needsRoom(initialFile)) askRoom(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the plan loads, or it would ask again
  }, [plan]);

  const chooseFile = (chosen) => {
    if (!chosen) return;
    if (!isTranscribable(chosen)) {
      setError({ message: `${chosen.name} is not a video or audio file. Captions need a video (MP4, MOV, WebM, MKV…) or audio (MP3, M4A, WAV, OGG…). Open the Video Studio to edit images.` });
      return;
    }
    // catch a file that will not fit now, not after a long upload (the server checks again anyway)
    if (needsRoom(chosen)) {
      askRoom(chosen);
      return;
    }
    acceptFile(chosen);
  };

  // A writing system the spoken language can't use falls back to the native script
  const writingOptions = writingOptionsFor(spoken);
  const effectiveWriting = writingOptions.find((o) => o.id === writing)?.available ? writing : 'native';
  // Hinglish and translation read the speech as Hindi, so the engine must understand Hindi
  const engineLanguage = effectiveWriting === 'native' ? spoken : 'hi';
  const engineOk = engineSupportsLanguage(engine, engineLanguage);
  const effectiveEngine = engineOk ? engine : 'studio';

  // Minutes this clip will use vs. what's left on the plan
  const clipMinutes = media?.duration ? media.duration / 60 : null;
  const notEnoughMinutes = plan && clipMinutes !== null && clipMinutes > plan.minutesLeft + 0.05;
  const blocked = plan?.trialExpired || notEnoughMinutes;

  const submit = async () => {
    if (!file || uploading || blocked) return;
    savePrefs({ spoken, writing: effectiveWriting, engine: effectiveEngine });
    setUploading(true);
    setProgress({ phase: 'preparing', fraction: 0, total: file.size });
    setError(null);
    startedAt.current = 0;

    for (;;) {
      try {
        const project = await dashboardApi.uploadVideo(
          file,
          title,
          { spoken, writing: effectiveWriting },
          effectiveEngine,
          (update) => {
            if (update.phase === 'uploading' && !startedAt.current) startedAt.current = performance.now();
            setProgress(update);
          },
          template?.id,
        );
        clearPendingTemplate();
        setProgress({ phase: 'done', fraction: 1, total: file.size });
        router.push(`/studio/open/${project.id}`);
        return;
      } catch (err) {
        // storage ran out (checked at the start, and again once the file arrived): offer a plan
        // that fits; after payment the same file goes up again without choosing it again
        if (isStorageFull(err) && (await openUpgrade({ reason: 'storage', ...err.details }))) {
          dashboardApi.uploadContext().then((fresh) => fresh && setPlan(fresh));
          startedAt.current = 0;
          setProgress({ phase: 'preparing', fraction: 0, total: file.size });
          continue;
        }
        setError({
          message: err instanceof Error ? err.message : 'Failed to upload the file',
          ...(isStorageFull(err) ? { upgrade: 'Upgrade for more storage', storage: err.details, onPaid: submit } : {}),
        });
        setUploading(false);
        return;
      }
    }
  };

  const footer = file && (
    <div className="space-y-3">
      {error && <ErrorBanner error={error} />}
      {plan?.trialExpired && (
        <ErrorBanner error={{ message: 'Your free trial has ended.', upgrade: 'Choose a plan to keep creating captions' }} />
      )}
      {notEnoughMinutes && !plan.trialExpired && (
        <ErrorBanner
          error={{
            message: `This file is ${formatMinutes(clipMinutes)} min long, but your ${plan.planName} plan has ${formatMinutes(plan.minutesLeft)} min left.`,
            upgrade: 'Get more minutes',
          }}
        />
      )}
      {uploading && progress ? (
        <UploadProgress progress={progress} startedAt={startedAt.current} />
      ) : (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3">
          <PlanLine plan={plan} clipMinutes={clipMinutes} className="flex-1 sm:text-left" />
          <button
            type="button"
            onClick={submit}
            disabled={blocked}
            className="h-11 px-6 rounded-[13px] font-semibold text-[14px] bg-brand-gradient shadow-brand hover:brightness-110 text-white transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 shrink-0"
          >
            Upload & generate captions <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );

  const header = file && (
    <>
      <h2 className="text-[22px] sm:text-[24px] font-bold tracking-[-0.02em] text-white">Prepare your media</h2>
      <p className="text-[13px] text-white/45 mt-0.5 truncate">{file.name}</p>
    </>
  );

  const activeWriting = writingOptions.find((o) => o.id === effectiveWriting);

  return (
    <Modal size={file ? 'xl' : 'md'} header={header} footer={footer} onClose={() => !uploading && onClose()}>
      <CaptionFontFaces />
      {!file ? (
        <PickStep
          onFile={chooseFile}
          plan={plan}
          error={error}
          template={template}
          onRemoveTemplate={() => {
            clearPendingTemplate();
            setTemplate(null);
          }}
        />
      ) : (
        <div className="flex flex-col md:flex-row gap-5 md:gap-7">
          <MediaPreview file={file} media={media} onMedia={setMedia} onChange={() => !uploading && setFile(null)} disabled={uploading} />

          <div className="flex-1 min-w-0 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Section label="Project title">
                <input
                  type="text"
                  value={title}
                  disabled={uploading}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. 5 Productivity Habits"
                  className="w-full h-11 px-3.5 rounded-[12px] bg-white/[0.06] border border-white/[0.08] text-white text-sm focus:outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/15 disabled:opacity-60"
                />
              </Section>
              <Section label="Spoken language" icon={Languages}>
                <LanguageSelect value={spoken} onChange={setSpoken} disabled={uploading} />
              </Section>
            </div>
            <p className="-mt-3 text-[12px] text-white/40 leading-snug">
              {spoken === 'auto'
                ? 'Auto-detect works out the language itself. Pick one only if it gets it wrong.'
                : `Speech is recognised as ${SPOKEN_LANGUAGES.find((l) => l.code === spoken)?.name}.`}
            </p>

            <Section label="Write the captions as">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="radiogroup">
                {writingOptions.map((option) => (
                  <WritingOption
                    key={option.id}
                    option={option.id === 'native' ? { ...option, example: NATIVE_EXAMPLES[spoken] ?? option.example } : option}
                    selected={effectiveWriting === option.id}
                    disabled={uploading || !option.available}
                    onSelect={() => setWriting(option.id)}
                  />
                ))}
              </div>
              {activeWriting && (
                <p className="mt-2 text-[12px] text-white/45 leading-snug">
                  {activeWriting.description}
                  {activeWriting.note && <span className="text-amber-300/90"> · {activeWriting.note}</span>}
                </p>
              )}
            </Section>

            {template && (
              <ChosenTemplate
                template={template}
                disabled={uploading}
                onRemove={() => {
                  clearPendingTemplate();
                  setTemplate(null);
                }}
              />
            )}

            <Section label="AI engine">
              <EngineSelect engine={effectiveEngine} engineOk={engineOk} onEngine={setEngine} disabled={uploading} />
            </Section>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Section({ label, icon: Icon, children }) {
  return (
    <div>
      <div className="text-[13px] font-medium text-white/75 mb-2 flex items-center gap-1.5">
        {Icon && <Icon className="w-3.5 h-3.5 text-brand-soft" />}
        {label}
      </div>
      {children}
    </div>
  );
}

// ── Step 1 ─────────────────────────────────────────────────────────────────────────────
function PickStep({ onFile, plan, error, template, onRemoveTemplate }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  // no limit on the size of one file: the storage left is what counts
  const limitText = plan?.storageFreeBytes != null ? `${formatMb(plan.storageFreeBytes)} of storage free` : '';

  return (
    <div>
      <div className="pr-8 mb-5">
        <h2 className="text-[26px] font-bold tracking-[-0.02em] text-white">New project</h2>
        <p className="text-white/55 text-[14px] mt-1">Upload a video or an audio file and we&apos;ll write word-by-word captions for it.</p>
      </div>

      {error && <div className="mb-4"><ErrorBanner error={error} /></div>}

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFile(e.dataTransfer.files?.[0]);
        }}
        className={`rounded-[20px] border-[1.5px] border-dashed px-6 py-12 sm:py-14 text-center cursor-pointer transition-all duration-200 ease-apple focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 ${
          dragging ? 'border-brand/70 bg-brand/[0.08] scale-[1.01]' : 'border-white/15 hover:border-brand/50 hover:bg-white/[0.04] bg-white/[0.025]'
        }`}
      >
        <input ref={inputRef} type="file" accept={ACCEPTED_TYPES} onChange={(e) => onFile(e.target.files?.[0])} className="hidden" />
        <div className="w-14 h-14 rounded-[16px] bg-brand-gradient shadow-brand flex items-center justify-center mx-auto mb-4 text-white">
          <UploadCloud className="w-7 h-7" strokeWidth={2.2} />
        </div>
        <div className="text-[15px] font-semibold text-white">{dragging ? 'Drop it here' : 'Drop a video or audio file, or click to browse'}</div>
        <div className="text-[12.5px] text-white/40 mt-1.5">
          Video (MP4, MOV, WebM, MKV…) or audio (MP3, M4A, WAV, OGG…){limitText ? ` · ${limitText}` : ''}
        </div>
      </div>

      {template && (
        <div className="mt-4">
          <ChosenTemplate template={template} onRemove={onRemoveTemplate} />
        </div>
      )}
      <div className="mt-4">
        <PlanLine plan={plan} />
      </div>
    </div>
  );
}

// ── Step 2: preview ────────────────────────────────────────────────────────────────────
function MediaPreview({ file, media, onMedia, onChange, disabled }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  const audio = mediaKindOf(file.name, file.type) === 'audio';
  // the box takes the video's own shape, so there are no black bars around it
  const ratio = media?.width && media?.height ? media.width / media.height : 9 / 16;
  const tall = ratio < 1;
  const info = [
    media?.duration ? formatDuration(media.duration) : null,
    media?.width ? `${media.width}×${media.height}` : null,
    formatMb(file.size),
  ].filter(Boolean);

  return (
    <div className={`shrink-0 min-w-0 ${tall ? 'self-center md:self-start' : 'w-full md:w-[380px]'}`}>
      <div
        className={`relative rounded-[18px] overflow-hidden bg-black ring-1 ring-white/[0.08] mx-auto ${
          tall ? 'h-[40vh] md:h-[min(52vh,420px)] max-w-full' : 'w-full'
        }`}
        style={{ aspectRatio: ratio }}
      >
        {url && audio && (
          // an audio upload: a player over a plain card (captions go on a vertical canvas)
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-5 bg-gradient-to-b from-white/[0.04] to-transparent">
            <Music className="w-10 h-10 text-white/40" />
            <p className="text-xs text-white/45 text-center max-w-[220px] truncate" title={file.name}>{file.name}</p>
            <audio
              src={url}
              controls
              preload="metadata"
              className="w-full max-w-[300px]"
              onLoadedMetadata={(e) => onMedia({ duration: Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : null, width: 0, height: 0, previewable: true })}
              onError={() => onMedia({ duration: null, width: 0, height: 0, previewable: true })}
            />
          </div>
        )}
        {url && !audio && (
          <video
            src={url}
            controls
            playsInline
            preload="metadata"
            className={`w-full h-full object-contain ${media?.previewable === false ? 'hidden' : ''}`}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              onMedia({ duration: v.duration, width: v.videoWidth, height: v.videoHeight, previewable: v.videoWidth > 0 });
            }}
            onError={() => onMedia({ duration: null, width: 0, height: 0, previewable: false })}
          />
        )}
        {!audio && media?.previewable === false && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-5 gap-2">
            <FileVideo className="w-9 h-9 text-white/35" />
            <p className="text-sm text-white/75 font-semibold">No preview in this browser</p>
            <p className="text-xs text-white/40">Common for iPhone (HEVC) videos. It still uploads and captions normally.</p>
          </div>
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px]">
        <span className="text-white/45 tabular-nums">{info.join(' · ')}</span>
        <button
          type="button"
          onClick={onChange}
          disabled={disabled}
          className="inline-flex items-center gap-1 px-2 py-1 -mr-2 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.07] disabled:opacity-40"
        >
          <RefreshCw className="w-3 h-3" /> Change
        </button>
      </div>
    </div>
  );
}

// ── Step 2: options ────────────────────────────────────────────────────────────────────
function LanguageSelect({ value, onChange, disabled }) {
  return (
    <div className="relative">
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full h-11 appearance-none pl-3.5 pr-9 rounded-[12px] bg-white/[0.06] border border-white/[0.08] text-white text-sm focus:outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/15 disabled:opacity-60 [&>option]:bg-[#221e1c]"
      >
        {SPOKEN_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.flag} {l.name}
            {l.native ? ` · ${l.native}` : ''}
          </option>
        ))}
      </select>
      <ChevronDown className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
    </div>
  );
}

function WritingOption({ option, selected, disabled, onSelect }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      title={option.available ? option.description : option.note}
      className={`text-left px-3 py-2.5 rounded-[13px] border transition-all ${
        selected
          ? 'border-brand/60 bg-brand/[0.09]'
          : option.available
            ? 'border-white/[0.07] bg-white/[0.035] hover:bg-white/[0.06]'
            : 'border-white/[0.05] bg-white/[0.02] opacity-45 cursor-not-allowed'
      }`}
    >
      <span className="flex items-center gap-2">
        <span
          className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 flex items-center justify-center ${
            selected ? 'border-transparent bg-brand-gradient' : 'border-white/25'
          }`}
        >
          {selected && <Check className="w-2 h-2 text-white stroke-[4]" />}
        </span>
        <span className="text-[13px] font-semibold text-white leading-tight">{option.name}</span>
      </span>
      <span className="block mt-1 pl-[22px] text-[12px] text-white/45 truncate">“{option.example}”</span>
    </button>
  );
}

// Compact engine choice: the full cards took a lot of room for a setting most people never change
function EngineSelect({ engine, engineOk, onEngine, disabled }) {
  return (
    <>
      <div className="relative">
        <select
          value={engine}
          disabled={disabled}
          onChange={(e) => onEngine(e.target.value)}
          className="w-full h-11 appearance-none pl-3.5 pr-9 rounded-[12px] bg-white/[0.06] border border-white/[0.08] text-white text-sm focus:outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/15 disabled:opacity-60 [&>option]:bg-[#221e1c]"
        >
          {ENGINES.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name} · {e.tagline}
            </option>
          ))}
        </select>
        <ChevronDown className="w-4 h-4 text-white/40 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      </div>
      {!engineOk && (
        <p className="mt-1.5 text-[12px] text-amber-300/90 leading-snug">
          Framity Nova doesn&apos;t support this language yet, so Framity Studio will be used.
        </p>
      )}
    </>
  );
}

function ChosenTemplate({ template, onRemove, disabled }) {
  return (
    <div className="flex items-center gap-3 p-2 rounded-[14px] border border-brand/30 bg-brand/[0.07]">
      <TemplatePreview
        template={template}
        sample={template.sample.split(' ').slice(0, 2).join(' ')}
        play="always"
        aspect={4 / 5}
        zoom={3}
        centered
        fit
        className="w-14 rounded-lg shrink-0"
      />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-brand-soft font-medium">Caption template</div>
        <div className="text-sm font-semibold text-white truncate">{template.name}</div>
        <div className="text-[11.5px] text-white/50 truncate">{template.description}</div>
      </div>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        title="Use the default style instead"
        className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.08] disabled:opacity-40"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

// ── Footer ─────────────────────────────────────────────────────────────────────────────
function PlanLine({ plan, clipMinutes = null, className = '' }) {
  if (plan === undefined) return <p className={`text-[12px] text-white/30 text-center ${className}`}>Checking your plan…</p>;
  if (!plan) return null;
  const parts = [
    plan.planName,
    `${formatMinutes(plan.minutesLeft)} min left`,
    clipMinutes !== null ? `this video uses ≈${formatMinutes(Math.max(0.1, clipMinutes))} min` : null,
  ].filter(Boolean);
  return <p className={`text-[12px] text-white/40 text-center ${className}`}>{parts.join(' · ')}</p>;
}

function ErrorBanner({ error }) {
  const { openUpgrade } = useUpgrade();
  const upgrade = async () => {
    // a storage error opens the window with the file's size, and carries on once paid
    const paid = await openUpgrade(error.storage ? { reason: 'storage', ...error.storage } : undefined);
    if (paid) error.onPaid?.();
  };
  return (
    <div className="p-3 rounded-[12px] bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
      <AlertCircle className="w-4 h-4 shrink-0 mt-px" />
      <span>
        {error.message}
        {error.upgrade && (
          <>
            {' '}
            <button type="button" onClick={upgrade} className="underline font-semibold text-rose-200 hover:text-white">
              {error.upgrade}
            </button>
          </>
        )}
      </span>
    </div>
  );
}

const formatEta = (seconds) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return `${Math.ceil(seconds)}s left`;
  return `${Math.floor(seconds / 60)}m ${String(Math.ceil(seconds % 60)).padStart(2, '0')}s left`;
};

/** "12.4 MB of 29.7 MB · 2.1 MB/s · 10s left", then the server-side check. */
function UploadProgress({ progress, startedAt }) {
  const { phase, fraction, total } = progress;
  const sent = Math.min(total, fraction * total);
  const seconds = startedAt ? (performance.now() - startedAt) / 1000 : 0;
  const speed = seconds > 0.5 ? sent / seconds : 0;
  const eta = speed ? (total - sent) / speed : NaN;
  // the last 4% of the bar is the server checking the file and creating the project
  const barPct = phase === 'done' ? 100 : phase === 'finishing' ? 97 : Math.round(fraction * 96);

  let label = 'Preparing upload…';
  let detail = formatMb(total);
  if (phase === 'uploading') {
    label = 'Uploading video…';
    detail = [`${formatMb(sent)} of ${formatMb(total)}`, speed ? `${formatMb(speed)}/s` : '', formatEta(eta)]
      .filter(Boolean)
      .join(' · ');
  } else if (phase === 'finishing' || phase === 'done') {
    label = 'Upload complete. Starting captions…';
    detail = `${formatMb(total)} uploaded`;
  }

  return (
    <div className="space-y-1.5">
      <div className="flex justify-between items-baseline gap-3 text-xs">
        <span className="text-white/85 font-semibold flex items-center gap-1.5">
          <RotateCw className="w-3.5 h-3.5 animate-spin text-brand-soft" />
          {label}
        </span>
        <span className="tabular-nums text-brand-soft">{barPct}%</span>
      </div>
      <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
        <div
          className="h-full bg-brand-gradient rounded-full transition-all duration-200"
          style={{ width: `${barPct}%` }}
        />
      </div>
      <p className="text-[12px] tabular-nums text-white/45">{detail}</p>
      {phase === 'uploading' && <p className="text-[11px] text-white/35">Keep this tab open until the upload finishes.</p>}
    </div>
  );
}
