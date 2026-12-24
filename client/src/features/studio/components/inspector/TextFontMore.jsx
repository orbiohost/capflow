'use client';

/*
 * What a font can do besides its weight, inside the Font card: the axes of a variable font (width,
 * slant…), small capitals, and those of kerning and the OpenType extras that the font has.
 * engine/fontVariants.js draws with them.
 */
import { useEffect, useState } from 'react';
import { fontAxes } from '../../engine/fontVariants';
import { useOpenStudio as useStudio, useShownTime } from '../../store';
import { valueAt } from '../../model';
import * as ops from '../../ops';
import { localTime } from '../../scope';
import { keyframeNav, updText } from './common';
import { Card, Row, SwitchRow } from './controls';

const EXTRAS = [
  ['liga', 'Ligatures', 'fi and fl joined into one letter', true], ['dlig', 'Fancy ligatures', 'Rarer joined letters: ct, st'], ['swsh', 'Swashes', 'Letters with flourishes'],
  ['salt', 'Alternates', 'Other shapes for some letters'], ['ss01', 'Style set 1', 'A set of other letter shapes'], ['ss02', 'Style set 2', 'A set of other letter shapes'], ['ss03', 'Style set 3', 'A set of other letter shapes'],
  ['tnum', 'Even numbers', 'Every digit takes the same width: counters stay still'], ['onum', 'Old-style numbers', 'Digits that hang below the line'],
  ['frac', 'Fractions', '1/2 drawn as one fraction'], ['zero', 'Slashed zero', 'A zero that can’t be read as an O'],
];
const step = (a) => (a.max - a.min > 20 ? 1 : a.max - a.min > 2 ? 0.1 : 0.01);

const NONE = [];

/** The axes of a variable font ([] for another font, null while looking). */
export function useFontAxes(family) {
  const [found, setFound] = useState({ font: null, axes: [] });
  useEffect(() => {
    let live = true;
    fontAxes(family).then((axes) => live && setFound({ font: family, axes }));
    return () => (live = false);
  }, [family]);
  return found.font === family ? found.axes : null;
}

/** Weight, at the playhead when it is animated, for every selected text layer. */
export const setWeight = (clip, v) => updText(clip, (c, d) => ops.setAnimated(d, c.id, 'text.weight', v, localTime(c)), 'text.weight');

/** The weight of a variable font: any number, with keyframes. */
export function WeightRow({ clip, axis }) {
  const local = localTime(clip, useShownTime());
  return (
    <Row label="Weight" value={Math.round(valueAt(clip, 'text.weight', local))} min={axis.min} max={axis.max} keyframe={keyframeNav(clip, 'text.weight', local)}
      onChange={(v) => setWeight(clip, Math.max(axis.min, Math.min(axis.max, v)))} />
  );
}

export function FontMoreCard({ s, set, axes }) {
  const count = Object.keys(s.axes || {}).length + Object.keys(s.features || {}).length + (s.caps ? 1 : 0) + (s.kerning === false ? 1 : 0);
  return (
    <Card sub id="text.fontmore" title="Font details" summary={count ? `${count} set` : null}
      info="Width, slant and other settings of a variable font, small capitals, and the extras this font has built in.">
      <FontMore s={s} set={set} axes={axes || NONE} />
    </Card>
  );
}

/** (its own component, so the font file is only read once the part is opened) */
function FontMore({ s, set, axes }) {
  const [found, setFound] = useState({ font: null, tags: null });
  useEffect(() => {
    let live = true;
    import('../../engine/textOutlines').then((m) => m.fontFeatures(s.font, useStudio.getState().doc)).catch(() => null)
      .then((tags) => live && setFound({ font: s.font, tags }));
    return () => (live = false);
  }, [s.font]);
  const ready = found.font === s.font;
  // what the font has, and what is set anyway; everything when its file can't be read
  const has = (tag) => (ready && (!found.tags || found.tags.has(tag))) || s.features?.[tag] !== undefined;
  // the ones people look for first
  const rank = (a) => [null, 'wdth', 'slnt', 'opsz'].indexOf(a.tag) + (['wdth', 'slnt', 'opsz'].includes(a.tag) ? 0 : 9);
  const own = axes.filter((a) => !['wght', 'ital'].includes(a.tag)).sort((a, b) => rank(a) - rank(b));
  const patch = (field, key, v) => {
    const next = { ...(s[field] || {}) };
    if (v === null) delete next[key];
    else next[key] = v;
    set(field, Object.keys(next).length ? next : null);
  };
  return (
    <>
      {own.map((a) => <Row key={a.tag} label={a.name} value={s.axes?.[a.tag] ?? a.def} min={a.min} max={a.max} step={step(a)} onChange={(v) => patch('axes', a.tag, v === a.def ? null : v)} />)}
      <SwitchRow label="Small capitals" hint="Small letters drawn as little capitals" checked={s.caps === 'small'} onChange={(on) => set('caps', on ? 'small' : null)} />
      {(has('kern') || s.kerning === false) && <SwitchRow label="Kerning" hint="Pairs such as AV move closer together, as the font says" checked={s.kerning !== false} onChange={(on) => set('kerning', on ? null : false)} />}
      {EXTRAS.filter(([tag]) => has(tag)).map(([tag, label, hint, def]) => (
        <SwitchRow key={tag} label={label} hint={hint} checked={s.features?.[tag] !== undefined ? !!s.features[tag] : !!def} onChange={(on) => patch('features', tag, on === !!def ? null : on ? 1 : 0)} />
      ))}
      {!ready && <p className="st-label">Looking at what this font has…</p>}
    </>
  );
}
