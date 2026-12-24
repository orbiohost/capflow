'use client';

/*
 * Advanced text animation, laid out like After Effects' text animators:
 *   Animator   properties (position, scale, rotation, opacity, fill, tracking, blur, skew)
 *   Selectors  which characters / words / lines get those properties, and how much:
 *              Range (start / end / offset + shape), Wiggly (random over time), Expression
 * A range selector can sweep its offset, start or end over time, or be keyframed (ta.<id>.<field>).
 */
import { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Play, Plus, Trash2, X } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { Dropdown, InfoTip, openMenu } from '../ui';
import { Card, CardAction, Row, Segmented, Swatches, SwitchRow } from './controls';
import { keyframeNav, otherSelectedTexts, useLocal } from './common';
import { valueAt } from '../../model';
import { edit } from '../../actions';
import { ANIMATOR_PRESETS, LOOK_ORDERS, LOOK_UNITS, LOOP_PRESETS, TEXT_LOOKS, makeLook, BASED_ON, EASINGS, MODES, PROPS, SHAPES, compileExpression, makeAnimator, makeSelector } from '../../engine/textAnimator';
import { findClip } from '../../scope';

const S = () => useStudio.getState();
const fresh = (list) => structuredClone(list);
const relabel = (a) => ({ ...a, id: makeAnimator().id, selectors: a.selectors.map((s) => ({ ...s, id: makeSelector(s.type).id })) });

const EASE_NAMES = { linear: 'Linear', easeIn: 'Ease in', easeOut: 'Ease out', easeInOut: 'Ease in-out', back: 'Overshoot', bounce: 'Bounce', elastic: 'Elastic' };

function Select({ label, value, options, onChange }) {
  return (
    <label className="st-row">
      <span className="st-name">{label}</span>
      <Dropdown className="flex-1 !h-7" value={value} onChange={onChange} options={options} ariaLabel={label} />
    </label>
  );
}

const Heading = ({ children, action, info }) => (
  <div className="flex items-center mt-1">
    <span className="flex-1 st-sub">{children}{info && <InfoTip>{info}</InfoTip>}</span>
    {action}
  </div>
);

const SmallBtn = ({ onClick, children, title }) => (
  <button type="button" className="st-linkbtn" title={title} onClick={onClick}>{children}</button>
);

/** Play the clip from its start so the animators can be seen right away. */
function playFromStart(clip) {
  const st = S();
  st.setTime(clip.start);
  st.setPlaying(true);
}

/** A value with keyframes: k is its key (ta.<id>.<field>). Without any, onChange sets it as before. */
function KeyRow({ clip, k, onChange, ...row }) {
  const local = useLocal(clip);
  const keyed = clip.keyframes?.[k]?.length > 0;
  return (
    <Row {...row} value={keyed ? valueAt(clip, k, local) : row.value} onChange={(v) => (keyed ? edit.setProp(clip, k, v) : onChange(v))} keyframe={keyframeNav(clip, k, local)} />
  );
}

function RangeSelector({ clip, sel, set }) {
  const keyed = clip.keyframes?.[`ta.${sel.id}.${sel.animate?.prop}`]?.length > 0;
  const a = sel.animate || {};
  const setA = (k, v) => set((s) => (s.animate = { ...s.animate, [k]: v }), `animate.${k}`);
  return (
    <>
      <Select label="Shape" value={sel.shape} options={SHAPES} onChange={(v) => set((s) => (s.shape = v))} />
      <KeyRow clip={clip} k={`ta.${sel.id}.start`} label="Start" value={sel.start} min={0} max={100} suffix="%" onChange={(v) => set((s) => (s.start = v), 'start')} />
      <KeyRow clip={clip} k={`ta.${sel.id}.end`} label="End" value={sel.end} min={0} max={100} suffix="%" onChange={(v) => set((s) => (s.end = v), 'end')} />
      <KeyRow clip={clip} k={`ta.${sel.id}.offset`} label="Offset" value={sel.offset} min={-100} max={100} suffix="%" onChange={(v) => set((s) => (s.offset = v), 'offset')} />
      {sel.shape === 'square' && <Row label="Smoothness" value={sel.smoothness ?? 100} min={0} max={100} suffix="%" onChange={(v) => set((s) => (s.smoothness = v), 'smoothness')} />}
      <Row label="Ease high" value={sel.easeHigh || 0} min={-100} max={100} suffix="%" onChange={(v) => set((s) => (s.easeHigh = v), 'easeHigh')} />
      <Row label="Ease low" value={sel.easeLow || 0} min={-100} max={100} suffix="%" onChange={(v) => set((s) => (s.easeLow = v), 'easeLow')} />
      <SwitchRow label="Randomize order" checked={sel.randomize} onChange={(v) => set((s) => (s.randomize = v))} />
      {sel.randomize && <SmallBtn title="Shuffle again" onClick={() => set((s) => (s.seed = Math.floor(Math.random() * 9999)))}>Shuffle</SmallBtn>}

      <Heading>Animate over time</Heading>
      <Select label="Sweep" value={a.prop || 'none'} options={[['none', 'Nothing (static)'], ['offset', 'Offset'], ['start', 'Start'], ['end', 'End']]} onChange={(v) => setA('prop', v)} />
      {keyed && <p className="st-label">Its keyframes are used instead of this sweep.</p>}
      {a.prop && a.prop !== 'none' && !keyed && (
        <>
          <Row label="From" value={a.from ?? 0} min={-200} max={200} suffix="%" onChange={(v) => setA('from', v)} />
          <Row label="To" value={a.to ?? 100} min={-200} max={200} suffix="%" onChange={(v) => setA('to', v)} />
          <Select label="Timing" value={a.anchor || 'in'} options={[['in', 'From clip start'], ['out', 'Ending at clip end']]} onChange={(v) => setA('anchor', v)} />
          <Row label="Delay" value={a.delay || 0} min={0} max={10} step={0.05} suffix="s" onChange={(v) => setA('delay', v)} />
          <Row label="Duration" value={a.duration ?? 1} min={0.05} max={10} step={0.05} suffix="s" onChange={(v) => setA('duration', v)} />
          <Select label="Easing" value={a.ease || 'linear'} options={Object.keys(EASINGS).map((k) => [k, EASE_NAMES[k] || k])} onChange={(v) => setA('ease', v)} />
          <Select label="Repeat" value={a.loop || 'none'} options={[['none', 'Once'], ['loop', 'Loop'], ['pingpong', 'Ping-pong']]} onChange={(v) => setA('loop', v)} />
        </>
      )}
    </>
  );
}

function WigglySelector({ sel, set }) {
  return (
    <>
      <Row label="Min amount" value={sel.minAmount ?? -100} min={-100} max={100} suffix="%" onChange={(v) => set((s) => (s.minAmount = v), 'minAmount')} />
      <Row label="Max amount" value={sel.maxAmount ?? 100} min={-100} max={100} suffix="%" onChange={(v) => set((s) => (s.maxAmount = v), 'maxAmount')} />
      <Row label="Wiggles/s" value={sel.wigglesPerSecond ?? 2} min={0} max={20} step={0.1} onChange={(v) => set((s) => (s.wigglesPerSecond = v), 'wps')} />
      <Row label="Correlation" value={sel.correlation ?? 50} min={0} max={100} suffix="%" onChange={(v) => set((s) => (s.correlation = v), 'correlation')} />
      <SmallBtn title="A different random pattern" onClick={() => set((s) => (s.seed = Math.floor(Math.random() * 9999)))}>New random seed</SmallBtn>
    </>
  );
}

function ExpressionSelector({ sel, set }) {
  let error = null;
  try {
    compileExpression(sel.expression || '0');
  } catch (e) {
    error = e.message;
  }
  return (
    <>
      <div className="flex items-center">
        <span className="flex-1 text-[12px]" style={{ color: 'var(--s-dim)' }}>Expression</span>
        <InfoTip>
          Returns the amount in % (100 = fully selected). Names: <b>textIndex</b> (from 1), <b>textTotal</b>, <b>time</b>, <b>duration</b>, <b>progress</b> (0–1), <b>selectorValue</b>, <b>wordIndex</b>, <b>lineIndex</b>.
          Functions: sin cos abs min max pow sqrt floor round clamp linear(v,a,b,c,d) ease(v,a,b,c,d) random(seed) noise(x) mod. Also ?: and comparisons.
        </InfoTip>
      </div>
      <textarea
        className="w-full rounded-lg px-2 py-1.5 text-[12px] font-mono resize-y outline-none"
        style={{ background: 'var(--s-bg)', border: `1px solid ${error ? '#ff453a' : 'var(--s-line)'}`, color: 'var(--s-text)', minHeight: 52 }}
        value={sel.expression}
        spellCheck={false}
        onChange={(e) => set((s) => (s.expression = e.target.value), 'expression')}
      />
      {error && <div className="text-[11px]" style={{ color: '#ff453a' }}>{error}</div>}
    </>
  );
}

function SelectorBlock({ clip, sel, index, count, set, remove, move }) {
  const title = { range: 'Range selector', wiggly: 'Wiggly selector', expression: 'Expression selector' }[sel.type];
  return (
    <div className="st-card-body rounded-lg p-2 !gap-1.5" style={{ background: 'var(--s-bg)', border: '1px solid var(--s-line)' }}>
      <div className="flex items-center gap-1">
        <span className="flex-1 text-[12px] font-semibold">{title}</span>
        {index > 0 && <CardAction title="Move up" onClick={() => move(-1)}><ArrowUp className="w-3.5 h-3.5" /></CardAction>}
        {index < count - 1 && <CardAction title="Move down" onClick={() => move(1)}><ArrowDown className="w-3.5 h-3.5" /></CardAction>}
        <CardAction title="Remove selector" onClick={remove}><X className="w-3.5 h-3.5" /></CardAction>
      </div>
      <Select label="Mode" value={sel.mode || 'add'} options={MODES} onChange={(v) => set((s) => (s.mode = v))} />
      <Select label="Based on" value={sel.basedOn || 'chars'} options={BASED_ON} onChange={(v) => set((s) => (s.basedOn = v))} />
      <KeyRow clip={clip} k={`ta.${sel.id}.amount`} label="Amount" value={sel.amount ?? 100} min={-100} max={100} suffix="%" onChange={(v) => set((s) => (s.amount = v), 'amount')} />
      {sel.type === 'range' && <RangeSelector clip={clip} sel={sel} set={set} />}
      {sel.type === 'wiggly' && <WigglySelector sel={sel} set={set} />}
      {sel.type === 'expression' && <ExpressionSelector sel={sel} set={set} />}
    </div>
  );
}

function AnimatorCard({ clip, anim, index, count, edit, remove, duplicate, move }) {
  const props = anim.props || {};
  const setProp = (k, v) => edit((a) => (a.props = { ...a.props, [k]: v }), `prop.${k}`);
  const dropProp = (k) => edit((a) => {
    const next = { ...a.props };
    delete next[k];
    a.props = next;
  });
  const addPropMenu = (e) =>
    openMenu(e, Object.entries(PROPS).map(([k, p]) => ({ label: p.label, disabled: k in props, onClick: () => setProp(k, p.def) })));
  const editSel = (id) => (fn, key) => edit((a) => fn(a.selectors.find((s) => s.id === id)), key && `sel.${id}.${key}`);
  const addSelMenu = (e) =>
    openMenu(e, [
      { label: 'Range selector', onClick: () => edit((a) => a.selectors.push(makeSelector('range'))) },
      { label: 'Wiggly selector', onClick: () => edit((a) => a.selectors.push(makeSelector('wiggly'))) },
      { label: 'Expression selector', onClick: () => edit((a) => a.selectors.push(makeSelector('expression'))) },
    ]);

  return (
    <Card
      title={anim.name || `Animator ${index + 1}`}
      enabled={anim.enabled !== false}
      onToggle={(on) => edit((a) => (a.enabled = on))}
      actions={
        <>
          {index > 0 && <CardAction title="Move up (runs earlier)" onClick={() => move(-1)}><ArrowUp className="w-3.5 h-3.5" /></CardAction>}
          {index < count - 1 && <CardAction title="Move down" onClick={() => move(1)}><ArrowDown className="w-3.5 h-3.5" /></CardAction>}
          <CardAction title="Duplicate animator" onClick={duplicate}><Copy className="w-3.5 h-3.5" /></CardAction>
          <CardAction title="Delete animator" onClick={remove}><Trash2 className="w-3.5 h-3.5" /></CardAction>
        </>
      }
    >
      <input
        className="st-input !h-7 text-[12px]"
        value={anim.name}
        placeholder="Animator name"
        onChange={(e) => edit((a) => (a.name = e.target.value), 'name')}
      />

      <Heading info="Each property is applied in full to whatever the selectors pick, and less to what they pick partly." action={<SmallBtn title="Add a property to this animator" onClick={addPropMenu}><Plus className="w-3 h-3" />Property</SmallBtn>}>Properties</Heading>
      {!Object.keys(props).length && <p className="st-label">No properties yet.</p>}
      {Object.entries(props).map(([k, v]) => {
        const p = PROPS[k];
        if (!p) return null;
        return (
          <div key={k} className="flex items-center gap-1">
            <div className="flex-1 min-w-0">
              {p.color ? (
                <div className="st-row">
                  <span className="st-name">{p.label}</span>
                  <div className="flex-1 min-w-0"><Swatches compact value={v} onChange={(c) => setProp(k, c)} /></div>
                </div>
              ) : (
                <KeyRow clip={clip} k={`ta.${anim.id}.${k}`} label={p.label} value={v} min={p.min} max={p.max} step={p.step} suffix={p.suffix} onChange={(n) => setProp(k, n)} />
              )}
            </div>
            <CardAction title={`Remove ${p.label}`} onClick={() => dropProp(k)}><X className="w-3.5 h-3.5" /></CardAction>
          </div>
        );
      })}

      <Heading info="Selectors pick which characters, words or lines are affected and by how much. Range: start / end / offset with a shape. Wiggly: random over time. Expression: a formula. Several selectors combine by their Mode." action={<SmallBtn title="Add a selector" onClick={addSelMenu}><Plus className="w-3 h-3" />Selector</SmallBtn>}>Selectors</Heading>
      {!anim.selectors.length && <p className="st-label">No selector: nothing is affected.</p>}
      {anim.selectors.map((sel, i) => (
        <SelectorBlock
          key={sel.id}
          clip={clip}
          sel={sel}
          index={i}
          count={anim.selectors.length}
          set={editSel(sel.id)}
          remove={() => edit((a) => (a.selectors = a.selectors.filter((s) => s.id !== sel.id)))}
          move={(d) => edit((a) => {
            const list = [...a.selectors];
            const j = i + d;
            [list[i], list[j]] = [list[j], list[i]];
            a.selectors = list;
          })}
        />
      ))}
    </Card>
  );
}

/** The Advanced checkbox in the Animation tab and the animator stack it unlocks. */
export function TextAnimators({ clip }) {
  const s = clip.text;
  const on = !!s.advanced;
  const animators = s.animators || [];
  const [showPresets, setShowPresets] = useState(true);
  // edit this layer's animators, then give every other selected text layer the same stack
  const change = (fn, key) => S().commit((d) => {
    const main = findClip(d, clip.id);
    if (!main?.text) return;
    fn(main.text);
    for (const c of otherSelectedTexts(d, main)) {
      c.text.advanced = main.text.advanced;
      c.text.animators = structuredClone(main.text.animators || []);
    }
  }, key ? `${clip.id}:${key}` : undefined);
  const setList = (fn, key) => change((text) => {
    text.animators = text.animators || [];
    fn(text.animators, text);
  }, key);
  const edit = (id) => (fn, key) => setList((list) => fn(list.find((a) => a.id === id)), key && `animator.${id}.${key}`);

  const [lib, setLib] = useState({ way: 'in', unit: 'chars', order: 'forward' });
  const toggle = (checked) => change((text) => {
    text.advanced = checked;
    if (checked && !text.animators?.length) text.animators = fresh(ANIMATOR_PRESETS[0].make());
  });

  const applyPreset = (e, preset) => {
    const replace = () => {
      setList((list, text) => (text.animators = fresh(preset.make()).map(relabel)));
      playFromStart(clip);
    };
    if (!animators.length) return replace();
    openMenu(e, [
      { label: `Replace with "${preset.name}"`, onClick: replace },
      { label: `Add "${preset.name}" on top`, onClick: () => { setList((list) => list.push(...fresh(preset.make()).map(relabel))); playFromStart(clip); } },
    ]);
  };

  return (
    <Card id="text.animators" title="Advanced (text animators)" defaultOpen enabled={on} onToggle={toggle}
      info="After Effects style animators. Per character, word or line: position, scale, rotation, turning in 3D, opacity, colour, tracking, blur and skew, picked by range, wiggly or expression selectors. They run on top of the In / Out / Loop animation. Example: Opacity 0% with a selector sweeping from -100% to 100% reveals the text one unit at a time."
      actions={on && (
        <button type="button" className="st-linkbtn" title="Play the clip from its start" onClick={() => playFromStart(clip)}>
          <Play className="w-3 h-3" />Preview
        </button>
      )}>
      <Heading action={<SmallBtn onClick={() => setShowPresets(!showPresets)}>{showPresets ? 'Hide' : 'Show'}</SmallBtn>}>Presets</Heading>
      {showPresets && (
        <div className="flex flex-col gap-1.5">
          <Segmented value={lib.way} onChange={(way) => setLib({ ...lib, way })} options={[['in', 'In'], ['out', 'Out'], ['loop', 'Loop'], ['classic', 'Mixes']]} />
          {(lib.way === 'in' || lib.way === 'out') && (
            <div className="flex gap-1.5">
              <Dropdown className="flex-1" value={lib.unit} onChange={(unit) => setLib({ ...lib, unit })} options={LOOK_UNITS} ariaLabel="Animate by" searchable={false} />
              <Dropdown className="flex-1" value={lib.order} onChange={(order) => setLib({ ...lib, order })} options={LOOK_ORDERS} ariaLabel="Order" searchable={false} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-1">
            {(lib.way === 'classic' ? ANIMATOR_PRESETS : lib.way === 'loop' ? LOOP_PRESETS : TEXT_LOOKS.map(([id, name]) => ({ id, name, make: () => makeLook(id, lib) }))).map((p) => (
              <button key={p.id} type="button" className="st-btn !h-7 !text-[11px] !justify-start !px-2" onClick={(e) => applyPreset(e, p)}>{p.name}</button>
            ))}
          </div>
        </div>
      )}

      <Heading action={<SmallBtn title="Add an empty animator" onClick={() => setList((list) => list.push(makeAnimator(`Animator ${list.length + 1}`)))}><Plus className="w-3 h-3" />Animator</SmallBtn>}>Animators</Heading>
      {!animators.length && <p className="st-label">Pick a preset or add an animator.</p>}
      <div className="flex flex-col gap-2">
        {animators.map((a, i) => (
          <AnimatorCard
            key={a.id}
            clip={clip}
            anim={a}
            index={i}
            count={animators.length}
            edit={edit(a.id)}
            remove={() => setList((list, text) => (text.animators = list.filter((x) => x.id !== a.id)))}
            duplicate={() => setList((list) => list.splice(i + 1, 0, { ...relabel(structuredClone(a)), name: `${a.name} copy` }))}
            move={(d) => setList((list) => {
              const j = i + d;
              [list[i], list[j]] = [list[j], list[i]];
            })}
          />
        ))}
      </div>
    </Card>
  );
}
