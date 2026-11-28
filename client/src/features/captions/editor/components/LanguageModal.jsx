import { useState } from 'react';
import { ArrowRightLeft, Check, Languages, RefreshCw, Wand2 } from 'lucide-react';
import { TRANSLATION_TARGETS, normalizeEngine } from '@capflow/shared';
import { EnginePicker } from '@/components/EnginePicker';
import { getLanguageLabel } from '@/lib/languages';
import { TRANSCRIPTION_LANGUAGES } from '../constants';
import { useEditorStore } from '../store';
import { Modal } from '@/components/ui/Modal';

/**
 * Convert the captions' script instantly, translate them (Hindi / English / Hinglish),
 * or re-transcribe the video with a chosen engine and language.
 */
export function LanguageModal({
  onClose,
  onConvertToHinglish,
  onApplyHindiStyle,
  onRetranscribe,
  onTranslate,
  isRetranscribing,
  engine,
}) {
  const language = useEditorStore((s) => s.language);
  const [targetLanguage, setTargetLanguage] = useState(language || 'auto');
  const [selectedEngine, setSelectedEngine] = useState(normalizeEngine(engine));
  const translateTargets = TRANSLATION_TARGETS.filter((t) => t.value !== language);
  const [translateTarget, setTranslateTarget] = useState(translateTargets[0]?.value);

  const runAndClose = (action) => () => {
    action();
    onClose();
  };

  return (
    <Modal onClose={onClose} className="max-h-[90vh] overflow-y-auto">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <div className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
            <Languages className="w-4 h-4" />
          </div>
          <h2 className="text-xl font-extrabold text-white">AI Language & Script</h2>
        </div>
        <p className="text-zinc-400 text-xs sm:text-sm">
          Generate or convert captions between Hindi, Hinglish, and English.
        </p>
      </div>

      <div className="mb-6 p-3 rounded-2xl bg-zinc-900/80 border border-zinc-800 flex items-center justify-between">
        <span className="text-xs text-zinc-400">Current Project Language</span>
        <span className="text-xs font-bold text-white px-2.5 py-1 rounded-lg bg-indigo-600/20 border border-indigo-500/30">
          {getLanguageLabel(language)}
        </span>
      </div>

      <section className="mb-6 pb-6 border-b border-zinc-800">
        <SectionTitle
          icon={<Wand2 className="w-3.5 h-3.5 text-amber-400" />}
          title="Instant Script Transformation (0s)"
          note="No re-render needed"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <ActionCard
            emoji="🔤"
            badge="1-CLICK"
            color="amber"
            title="Convert to Hinglish"
            description="Transform Devanagari into clean Roman English letters (Namaste dosto)."
            onClick={runAndClose(onConvertToHinglish)}
          />
          <ActionCard
            emoji="🇮🇳"
            badge="PRESET"
            color="indigo"
            title="Hindi Style Preset"
            description="Apply Noto Sans Devanagari font with saffron viral reel highlights."
            onClick={runAndClose(onApplyHindiStyle)}
          />
        </div>
      </section>

      <section className="mb-6 pb-6 border-b border-zinc-800">
        <SectionTitle
          icon={<ArrowRightLeft className="w-3.5 h-3.5 text-fuchsia-400" />}
          title="Translate Captions"
          note="Keeps your timing & style"
        />
        <div className="grid grid-cols-3 gap-2 mb-3">
          {translateTargets.map((option) => {
            const selected = translateTarget === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setTranslateTarget(option.value)}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  selected
                    ? 'border-fuchsia-500 bg-gradient-to-br from-fuchsia-500/20 to-indigo-500/10 ring-1 ring-fuchsia-500 shadow-md'
                    : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'
                }`}
              >
                <div className="text-base">{option.flag}</div>
                <div className="text-xs font-bold text-white">{option.title}</div>
                <div className="text-[10px] text-zinc-400 mt-0.5 leading-tight">{option.subtitle}</div>
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-zinc-500 mb-3">
          {language === 'hinglish'
            ? 'Hinglish captions are re-read from the audio in Hindi first, so manual text edits are not carried over.'
            : 'Translates your current captions (including your edits). Re-transcribe below to get the original back.'}
        </p>
        <button
          type="button"
          onClick={runAndClose(() => onTranslate(translateTarget))}
          disabled={!translateTarget}
          className="w-full py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-fuchsia-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white shadow-lg shadow-fuchsia-600/20 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <ArrowRightLeft className="w-4 h-4" />
          <span>Translate to {getLanguageLabel(translateTarget)}</span>
        </button>
      </section>

      <section>
        <SectionTitle
          icon={<RefreshCw className="w-3.5 h-3.5 text-cyan-400" />}
          title="Re-Transcribe Video with AI"
          note="Replaces the current captions"
        />

        <div className="grid grid-cols-2 gap-2 mb-4">
          {TRANSCRIPTION_LANGUAGES.map((option) => {
            const selected = targetLanguage === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setTargetLanguage(option.value)}
                className={`p-3 rounded-xl border text-left transition-all relative ${selected ? `${option.accent} shadow-md ring-1` : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700'}`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-base">{option.flag}</span>
                  {selected && (
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${option.check}`}
                    >
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                </div>
                <div className="text-xs font-bold text-white flex items-center gap-1">
                  {option.title}
                  {option.badge && <span className="text-[9px] font-bold text-amber-300">{option.badge}</span>}
                </div>
                <div className="text-[10px] text-zinc-400 mt-0.5">{option.subtitle}</div>
              </button>
            );
          })}
        </div>

        <div className="mb-4">
          <EnginePicker value={selectedEngine} onChange={setSelectedEngine} />
        </div>

        <button
          type="button"
          onClick={runAndClose(() => onRetranscribe(targetLanguage, selectedEngine))}
          disabled={isRetranscribing}
          className="w-full py-3 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-indigo-600 via-purple-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${isRetranscribing ? 'animate-spin' : ''}`} />
          <span>Re-Transcribe in {getLanguageLabel(targetLanguage)}</span>
        </button>
      </section>
    </Modal>
  );
}

function SectionTitle({ icon, title, note }) {
  return (
    <div className="flex items-center justify-between mb-3">
      <span className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
        {icon}
        <span>{title}</span>
      </span>
      <span className="text-[10px] text-zinc-400">{note}</span>
    </div>
  );
}

const ACTION_CARD_COLORS = {
  amber: {
    border: 'hover:border-amber-500/50',
    badge: 'text-amber-300 bg-amber-500/20',
    title: 'group-hover:text-amber-300',
  },
  indigo: {
    border: 'hover:border-indigo-500/50',
    badge: 'text-indigo-300 bg-indigo-500/20',
    title: 'group-hover:text-indigo-300',
  },
};

function ActionCard({ emoji, badge, color, title, description, onClick }) {
  const colors = ACTION_CARD_COLORS[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`p-3.5 rounded-2xl border border-zinc-800 ${colors.border} bg-zinc-900/60 hover:bg-zinc-900 text-left transition-all group`}
    >
      <div className="flex items-center justify-between mb-1">
        <span className="text-base">{emoji}</span>
        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${colors.badge}`}>{badge}</span>
      </div>
      <div className={`text-xs font-bold text-white transition-colors ${colors.title}`}>{title}</div>
      <div className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">{description}</div>
    </button>
  );
}
