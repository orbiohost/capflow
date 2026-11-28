import { useMemo } from 'react';
import { AlertTriangle, Gauge, RotateCcw, Rows3, Scissors, Timer } from 'lucide-react';
import { GROUPING_DEFAULTS, groupingOptions, regroupSegments } from '@capflow/shared';
import { useEditorStore } from '../../store';
import { RangeField, ToggleField } from '../fields';

/** Ready-made groupings, from one word at a time to broadcast-style subtitles. */
const PRESETS = [
  { id: 'one', name: 'One word', hint: '1 × 1', values: { maxWordsPerLine: 1, maxLines: 1, maxCharsPerLine: 20, pauseSplit: 0.4, splitOnComma: false, minDuration: 0, linger: 0, avoidOrphans: false } },
  { id: 'punchy', name: 'Punchy', hint: '2 × 1', values: { maxWordsPerLine: 2, maxLines: 1, maxCharsPerLine: 20, pauseSplit: 0.5, splitOnComma: false, minDuration: 0, linger: 0, avoidOrphans: false } },
  { id: 'short', name: 'Short-form', hint: '3 × 1', values: { maxWordsPerLine: 3, maxLines: 1, maxCharsPerLine: 24, pauseSplit: 0.6, splitOnComma: false, minDuration: 0, linger: 0, avoidOrphans: true } },
  { id: 'balanced', name: 'Balanced', hint: '4 × 2', values: { ...GROUPING_DEFAULTS } },
  { id: 'subtitles', name: 'Subtitles', hint: '7 × 2', values: { maxWordsPerLine: 7, maxLines: 2, maxCharsPerLine: 42, pauseSplit: 0.8, splitOnComma: true, minDuration: 1, linger: 0.3, avoidOrphans: true } },
];

const KEYS = Object.keys(GROUPING_DEFAULTS);
const matches = (style, values) => KEYS.every((k) => (style[k] ?? GROUPING_DEFAULTS[k]) === values[k]);

/** Comfortable reading speed (characters per second), as subtitle guidelines use. */
const CPS_OK = 17;
const CPS_FAST = 22;
const cpsOf = (c) => c.text.replace(/\s+/g, '').length / Math.max(0.1, c.end - c.start);

/** How the transcript is split into on-screen captions. */
export function GroupingTab() {
  const style = useEditorStore((s) => s.style);
  const setStyle = useEditorStore((s) => s.setStyle);
  const segments = useEditorStore((s) => s.segments);
  const v = (k) => style[k] ?? GROUPING_DEFAULTS[k];

  // the captions exactly as they will appear, for the numbers and the preview
  const optionsKey = JSON.stringify(groupingOptions(style, { autoEmoji: false }));
  const captions = useMemo(() => regroupSegments(segments, JSON.parse(optionsKey)), [segments, optionsKey]);
  const stats = useMemo(() => {
    if (!captions.length) return null;
    const words = captions.reduce((n, c) => n + c.words.length, 0);
    const time = captions.reduce((n, c) => n + (c.end - c.start), 0);
    const cps = captions.map(cpsOf);
    return {
      count: captions.length,
      avgWords: words / captions.length,
      avgTime: time / captions.length,
      avgCps: cps.reduce((a, b) => a + b, 0) / cps.length,
      fast: cps.filter((x) => x > CPS_FAST).length,
      flashes: captions.filter((c) => c.end - c.start < 0.4).length,
      singles: captions.filter((c) => c.words.length === 1).length,
    };
  }, [captions]);

  const active = PRESETS.find((p) => matches(style, p.values));
  const isDefault = matches(style, GROUPING_DEFAULTS);

  return (
    <div className="space-y-4">
      <p className="text-[11px] text-white/40 leading-relaxed">How the transcript is split into on-screen captions. Changes apply to the preview, the timeline and the export.</p>

      {/* presets */}
      <section>
        <Heading icon={Rows3} right={!active && <span className="text-[10px] font-semibold text-amber-300/90 normal-case tracking-normal">Custom</span>}>Quick presets</Heading>
        <div className="grid grid-cols-3 gap-1.5">
          {PRESETS.map((p) => {
            const on = active?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setStyle(p.values)}
                aria-pressed={on}
                className={`flex flex-col items-start gap-0.5 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                  on ? 'border-[color:var(--brand,#ff6b35)]/60 bg-white/[0.08]' : 'border-white/[0.07] bg-white/[0.03] hover:border-white/[0.16] hover:bg-white/[0.06]'
                }`}
              >
                <span className={`text-[11.5px] font-semibold ${on ? 'text-white' : 'text-white/80'}`}>{p.name}</span>
                <span className="text-[10px] tabular-nums text-white/40">{p.hint} words</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* numbers */}
      {stats && (
        <section className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5">
          <div className="grid grid-cols-4 gap-1">
            <Stat label="Captions" value={stats.count} />
            <Stat label="Avg words" value={stats.avgWords.toFixed(1)} />
            <Stat label="Avg on screen" value={`${stats.avgTime.toFixed(1)}s`} />
            <Stat
              label="Reading"
              value={`${Math.round(stats.avgCps)}`}
              unit="cps"
              tone={stats.avgCps > CPS_FAST ? 'bad' : stats.avgCps > CPS_OK ? 'warn' : 'ok'}
              title={`Average characters per second. Under ${CPS_OK} is comfortable to read.`}
            />
          </div>
          {(stats.fast > 0 || stats.flashes > 0 || stats.singles > stats.count * 0.4) && (
            <div className="mt-2 pt-2 border-t border-white/[0.06] space-y-1">
              {stats.fast > 0 && (
                <Warning>
                  {stats.fast} caption{stats.fast > 1 ? 's are' : ' is'} too fast to read (over {CPS_FAST} cps). Raise <b>Min on screen</b> or <b>Hold after speech</b>.
                </Warning>
              )}
              {stats.flashes > 0 && (
                <Warning>
                  {stats.flashes} caption{stats.flashes > 1 ? 's flash' : ' flashes'} by in under 0.4 s. Try <b>Min on screen</b> 0.5 s or more.
                </Warning>
              )}
              {stats.singles > stats.count * 0.4 && stats.count > 3 && v('maxWordsPerLine') * v('maxLines') > 1 && (
                <Warning>
                  Many captions are a single word. Turn on <b>Avoid one-word captions</b>.
                </Warning>
              )}
            </div>
          )}
        </section>
      )}

      {/* preview */}
      {captions.length > 0 && (
        <section>
          <Heading icon={Gauge}>First captions</Heading>
          <ol className="space-y-1">
            {captions.slice(0, 5).map((c, i) => {
              const cps = cpsOf(c);
              const tone = cps > CPS_FAST ? 'text-rose-300' : cps > CPS_OK ? 'text-amber-300' : 'text-white/40';
              return (
                <li key={c.id || i} className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-white/[0.03] border border-white/[0.05]">
                  <span className="w-4 shrink-0 text-[10px] tabular-nums text-white/30">{i + 1}</span>
                  <span className="flex-1 min-w-0 truncate text-[11.5px] text-white/85">{c.text}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-white/40">{(c.end - c.start).toFixed(1)}s</span>
                  <span className={`shrink-0 w-11 text-right text-[10px] tabular-nums ${tone}`}>{Math.round(cps)} cps</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {/* size */}
      <section>
        <Heading icon={Rows3}>Caption size</Heading>
        <RangeField label="Words / line" value={v('maxWordsPerLine')} min={1} max={10} onChange={(maxWordsPerLine) => setStyle({ maxWordsPerLine })} />
        <RangeField label="Lines" value={v('maxLines')} min={1} max={3} onChange={(maxLines) => setStyle({ maxLines })} />
        <RangeField label="Chars / line" value={v('maxCharsPerLine')} min={10} max={60} onChange={(maxCharsPerLine) => setStyle({ maxCharsPerLine })} />
        <p className="pt-0.5 text-[10.5px] text-white/35">Up to {v('maxWordsPerLine') * v('maxLines')} words and {v('maxCharsPerLine') * v('maxLines')} characters per caption.</p>
      </section>

      {/* breaks */}
      <section>
        <Heading icon={Scissors}>Start a new caption</Heading>
        <ToggleField label="After . ! ? (end of a sentence)" checked={v('splitOnPunctuation')} onChange={(splitOnPunctuation) => setStyle({ splitOnPunctuation })} />
        <ToggleField label="After , ; : (a clause)" checked={v('splitOnComma')} onChange={(splitOnComma) => setStyle({ splitOnComma })} />
        <RangeField
          label="On a pause"
          value={v('pauseSplit')}
          display={v('pauseSplit') === 0 ? 'Off' : `${v('pauseSplit').toFixed(2)}s`}
          min={0}
          max={2}
          step={0.05}
          onChange={(pauseSplit) => setStyle({ pauseSplit })}
        />
        <p className="pt-0.5 text-[10.5px] text-white/35">A silence longer than this starts a new caption. Slide to 0 to ignore pauses.</p>
      </section>

      {/* timing */}
      <section>
        <Heading icon={Timer}>Timing</Heading>
        <RangeField
          label="Min on screen"
          value={v('minDuration')}
          display={v('minDuration') === 0 ? 'Off' : `${v('minDuration').toFixed(1)}s`}
          min={0}
          max={2}
          step={0.1}
          onChange={(minDuration) => setStyle({ minDuration })}
        />
        <RangeField
          label="Hold after"
          value={v('linger')}
          display={v('linger') === 0 ? 'Off' : `${v('linger').toFixed(2)}s`}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(linger) => setStyle({ linger })}
        />
        <p className="pt-0.5 pb-1 text-[10.5px] text-white/35">Captions stay up longer so they are easier to read, but never overlap the next one.</p>
        <ToggleField
          label="Avoid one-word captions"
          description="A lone word at the end of a phrase joins the caption before it"
          checked={v('avoidOrphans')}
          onChange={(avoidOrphans) => setStyle({ avoidOrphans })}
        />
      </section>

      <button
        type="button"
        disabled={isDefault}
        onClick={() => setStyle({ ...GROUPING_DEFAULTS })}
        className="w-full h-8 flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] text-[11.5px] text-white/60 hover:text-white hover:border-white/[0.18] disabled:opacity-30 disabled:hover:text-white/60 transition-colors"
      >
        <RotateCcw className="w-3.5 h-3.5" />Reset grouping to defaults
      </button>
    </div>
  );
}

function Heading({ icon: Icon, children, right }) {
  return (
    <div className="flex items-center gap-1.5 mb-1.5">
      <Icon className="w-3.5 h-3.5 text-white/35" />
      <span className="flex-1 text-[10.5px] font-semibold uppercase tracking-wider text-white/45">{children}</span>
      {right}
    </div>
  );
}

function Stat({ label, value, unit, tone, title }) {
  const color = tone === 'bad' ? 'text-rose-300' : tone === 'warn' ? 'text-amber-300' : tone === 'ok' ? 'text-emerald-300' : 'text-white';
  return (
    <div className="flex flex-col items-center gap-0.5 py-1" title={title}>
      <span className={`text-[15px] font-bold tabular-nums leading-none ${color}`}>
        {value}
        {unit && <span className="ml-0.5 text-[9.5px] font-medium text-white/40">{unit}</span>}
      </span>
      <span className="text-[9.5px] text-white/40 text-center leading-tight">{label}</span>
    </div>
  );
}

function Warning({ children }) {
  return (
    <p className="flex items-start gap-1.5 text-[10.5px] leading-snug text-amber-200/85">
      <AlertTriangle className="w-3 h-3 mt-px shrink-0 text-amber-300" />
      <span>{children}</span>
    </p>
  );
}
