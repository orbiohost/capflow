import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle, Crosshair, Languages, Merge, Pencil, Play, Scissors, Search, SplitSquareVertical, Trash2 } from 'lucide-react';
import { useSpokenWord } from '../hooks/useCaptionPreview';
import { useEditorStore } from '../store';

/** 75.35 -> "1:15.35" (or "15.35s" under a minute) */
const formatStamp = (seconds) => {
  if (seconds < 60) return `${seconds.toFixed(2)}s`;
  const m = Math.floor(seconds / 60);
  return `${m}:${(seconds % 60).toFixed(2).padStart(5, '0')}`;
};

/** Left panel: every caption line as editable word chips. */
export function TranscriptPanel({ className = '', ...props }) {
  const segments = useEditorStore((s) => s.segments);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const spoken = useSpokenWord();
  const [follow, setFollow] = useState(true);
  const listRef = useRef(null);

  // Keep the line being spoken in view while the video plays
  useEffect(() => {
    if (!follow || !isPlaying || spoken.segmentId == null) return;
    const card = listRef.current?.querySelector(`[data-segment-id="${CSS.escape(String(spoken.segmentId))}"]`);
    card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [follow, isPlaying, spoken.segmentId]);

  return (
    <div className={`glass-panel flex flex-col h-full min-h-0 overflow-hidden ${className}`}>
      <PanelHeader count={segments.length} follow={follow} onToggleFollow={() => setFollow((f) => !f)} {...props} />

      {props.showHinglishSuccess && (
        <div className="mx-2.5 mt-2 p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center gap-1.5 animate-fadeIn">
          <CheckCircle className="w-3.5 h-3.5" />
          <span>Transliterated captions to Hinglish!</span>
        </div>
      )}

      <SearchReplaceBar segments={segments} />

      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-2.5 space-y-1.5 custom-scrollbar overscroll-contain">
        {segments.length === 0 && (
          <p className="text-xs text-zinc-500 text-center py-10">No captions yet. Speech will appear here.</p>
        )}
        {segments.map((segment, index) => (
          <SegmentCard
            key={segment.id}
            segment={segment}
            isLast={index === segments.length - 1}
            spokenWordIndex={spoken.segmentId === segment.id ? spoken.wordIndex : null}
            onSeek={props.onSeek}
          />
        ))}
      </div>
    </div>
  );
}

function PanelHeader({ count, follow, onToggleFollow, onConvertToHinglish, onApplyHindiStyle, onOpenLanguage }) {
  return (
    <div className="nle-panel-header justify-between">
      <span className="whitespace-nowrap">
        Captions <span className="ml-1 text-zinc-500 font-mono normal-case tracking-normal">{count}</span>
      </span>

      <div className="flex items-center gap-1.5">
        <button
          onClick={onToggleFollow}
          title={follow ? 'Auto-scroll to the spoken line: on' : 'Auto-scroll to the spoken line: off'}
          className={`p-1 rounded-lg transition-colors ${follow ? 'text-cyan-300 bg-cyan-500/10' : 'text-zinc-500 hover:text-white hover:bg-zinc-800'}`}
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onConvertToHinglish}
          title="Convert Devanagari Hindi text to Roman Hinglish letters"
          className="h-6 px-2 rounded-md text-[10px] font-semibold normal-case tracking-normal text-zinc-300 bg-white/[0.04] border border-zinc-700/80 hover:text-white hover:border-zinc-500 transition-colors whitespace-nowrap"
        >
          Hinglish
        </button>
        <button
          onClick={onApplyHindiStyle}
          title="Apply Hindi Bold style preset (Noto Sans + Saffron)"
          className="h-6 px-2 rounded-md text-[10px] font-semibold normal-case tracking-normal text-zinc-300 bg-white/[0.04] border border-zinc-700/80 hover:text-white hover:border-zinc-500 transition-colors whitespace-nowrap"
        >
          Hindi
        </button>
        <button
          onClick={onOpenLanguage}
          title="Open AI Language Studio"
          className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
        >
          <Languages className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

function countMatches(segments, search) {
  if (!search) return 0;
  const needle = search.toLowerCase();
  let count = 0;
  for (const segment of segments) {
    for (const word of segment.words) {
      let at = word.word.toLowerCase().indexOf(needle);
      while (at !== -1) {
        count += 1;
        at = word.word.toLowerCase().indexOf(needle, at + needle.length);
      }
    }
  }
  return count;
}

function SearchReplaceBar({ segments }) {
  const searchAndReplace = useEditorStore((s) => s.searchAndReplace);
  const [search, setSearch] = useState('');
  const [replacement, setReplacement] = useState('');
  const matches = useMemo(() => countMatches(segments, search), [segments, search]);
  const inputClass =
    'w-full min-w-0 h-7 px-2.5 text-xs rounded-md bg-[#0e0e10] border border-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:border-indigo-500/70';

  return (
    <div className="p-2 border-b border-zinc-800 flex items-center gap-1.5 shrink-0">
      <div className="relative flex-1 min-w-0">
        <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1/2 -tranzinc-y-1/2 pointer-events-none" />
        <input
          type="text"
          placeholder="Find…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputClass} pl-6 ${search ? 'pr-8' : ''}`}
        />
        {search && (
          <span
            className={`absolute right-2 top-1/2 -tranzinc-y-1/2 text-[10px] font-mono ${matches ? 'text-cyan-400' : 'text-rose-400'}`}
          >
            {matches}
          </span>
        )}
      </div>
      <input
        type="text"
        placeholder="Replace…"
        value={replacement}
        onChange={(e) => setReplacement(e.target.value)}
        className={`${inputClass} flex-1`}
      />
      <button
        onClick={() => searchAndReplace(search, replacement)}
        disabled={!search || !matches}
        title="Replace all matches"
        className="h-7 px-2.5 rounded-md text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-white disabled:opacity-40 transition-colors shrink-0"
      >
        All
      </button>
    </div>
  );
}

/**
 * Memoised so playback only re-renders the card whose highlighted word changes.
 * `content-visibility: auto` lets the browser skip laying out cards that are off screen,
 * which keeps transcripts of long videos (hundreds of lines) smooth.
 */
const SegmentCard = memo(function SegmentCard({ segment, isLast, spokenWordIndex, onSeek }) {
  const mergeWithNextSegment = useEditorStore((s) => s.mergeWithNextSegment);
  const deleteSegment = useEditorStore((s) => s.deleteSegment);
  const [editingIndex, setEditingIndex] = useState(null);
  const isCurrent = spokenWordIndex !== null;

  return (
    <div
      data-segment-id={segment.id}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 92px' }}
      className={`p-2.5 sm:p-3 rounded-lg border transition-colors ${
        isCurrent
          ? 'bg-indigo-500/[0.07] border-indigo-500/50'
          : 'bg-[#1d1d21] border-zinc-800/80 hover:border-zinc-700'
      }`}
    >
      <div className="flex items-center justify-between mb-2">
        <button
          onClick={() => onSeek(segment.start)}
          className="text-[11px] font-mono text-cyan-400 hover:underline flex items-center gap-1"
        >
          <Play className="w-2.5 h-2.5 fill-current" />
          <span>
            {formatStamp(segment.start)} – {formatStamp(segment.end)}
          </span>
        </button>

        <div className="flex items-center gap-0.5">
          <button
            onClick={() => mergeWithNextSegment(segment.id)}
            title="Merge with next line"
            disabled={isLast}
            className="p-1.5 sm:p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-30"
          >
            <Merge className="w-3 h-3" />
          </button>
          <button
            onClick={() => deleteSegment(segment.id)}
            title="Delete line"
            className="p-1.5 sm:p-1 rounded text-zinc-400 hover:text-rose-400 hover:bg-zinc-800"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {segment.words.map((word, index) =>
          editingIndex === index ? (
            <WordEditor
              key={index}
              segmentId={segment.id}
              index={index}
              word={word}
              onDone={() => setEditingIndex(null)}
            />
          ) : (
            <WordChip
              key={index}
              segmentId={segment.id}
              index={index}
              word={word}
              isSpoken={spokenWordIndex === index}
              isLast={index === segment.words.length - 1}
              onSeek={onSeek}
              onEdit={() => setEditingIndex(index)}
            />
          ),
        )}
      </div>
    </div>
  );
});

/**
 * Click to seek, double-click to edit. Hover (mouse) or tap/focus (touch, keyboard) shows
 * the edit / split / merge / delete toolbar.
 */
function WordChip({ segmentId, index, word, isSpoken, isLast, onSeek, onEdit }) {
  const splitWord = useEditorStore((s) => s.splitWord);
  const mergeWords = useEditorStore((s) => s.mergeWords);
  const deleteWord = useEditorStore((s) => s.deleteWord);
  const splitSegmentAt = useEditorStore((s) => s.splitSegmentAt);
  const actionClass = 'p-1.5 sm:p-1 rounded text-zinc-300 hover:text-white hover:bg-zinc-800 disabled:opacity-30';

  return (
    <div className="group/word relative inline-flex items-center">
      <button
        onClick={() => onSeek(word.start)}
        onDoubleClick={onEdit}
        className={`px-2 py-1 rounded-md text-xs font-semibold transition-colors ${
          isSpoken
            ? 'bg-amber-400 text-zinc-950 font-bold'
            : 'bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] hover:text-white focus:bg-white/[0.1]'
        }`}
      >
        {word.word}
      </button>

      <div className="hidden group-hover/word:flex group-focus-within/word:flex absolute -top-8 sm:-top-7 left-0 z-30 bg-zinc-900 border border-zinc-700 rounded-lg p-0.5 shadow-xl items-center gap-0.5">
        <button onClick={onEdit} title="Edit word" className={actionClass}>
          <Pencil className="w-2.5 h-2.5" />
        </button>
        {index > 0 && (
          <button
            onClick={() => splitSegmentAt(segmentId, index)}
            title="Start a new caption line from this word"
            className={actionClass}
          >
            <SplitSquareVertical className="w-2.5 h-2.5" />
          </button>
        )}
        <button onClick={() => splitWord(segmentId, index)} title="Split word in two" className={actionClass}>
          <Scissors className="w-2.5 h-2.5" />
        </button>
        <button
          onClick={() => mergeWords(segmentId, index)}
          title="Merge with next word"
          disabled={isLast}
          className={actionClass}
        >
          <Merge className="w-2.5 h-2.5" />
        </button>
        <button
          onClick={() => deleteWord(segmentId, index)}
          title="Delete word"
          className={`${actionClass} hover:text-rose-400`}
        >
          <Trash2 className="w-2.5 h-2.5" />
        </button>
      </div>
    </div>
  );
}

/** Inline text box: Enter or blur saves, Escape cancels. */
function WordEditor({ segmentId, index, word, onDone }) {
  const updateWordText = useEditorStore((s) => s.updateWordText);
  const [text, setText] = useState(word.word);

  const save = () => {
    updateWordText(segmentId, index, text);
    onDone();
  };

  return (
    <input
      type="text"
      autoFocus
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save();
        else if (e.key === 'Escape') onDone();
      }}
      style={{ width: `${Math.max(4, text.length + 2)}ch` }}
      className="px-2 py-0.5 text-xs rounded bg-indigo-900 border border-indigo-400 text-white font-bold outline-none"
    />
  );
}
