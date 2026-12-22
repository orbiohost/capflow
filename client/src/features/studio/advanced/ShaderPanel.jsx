'use client';

/*
 * The Custom Shader editor: WGSL with colouring, compile errors on their lines (compiled on the
 * WebGPU device as you type), starter templates, and your saved shaders. With "Live" on, every
 * version that compiles goes straight onto the layer, so the Composition viewer is the preview.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Save, Trash2 } from 'lucide-react';
import { applyShaderSource, SHADER_MAX_BYTES } from '@framity/shared/studio/customShader';
import { useStudio } from '../store';
import { Btn, Modal, askText } from '../components/ui';
import { SHADER_TEMPLATES, compileShader, customPasses } from '../engine/gpu/customShader';
import { gpuStatus } from '../engine/gpu/device';
import { shaderProblem } from '../engine/gpu/fxEngine';

const S = useStudio.getState;

const HELP = `fn fx(uv: vec2f) -> vec4f      return the premultiplied colour at uv (0..1, top left)
// @param name number min max default   (also angle, percent, checkbox, color #hex, point x y)
u.<name>            each control: numbers as set, colours vec3f, points vec2f in canvas pixels
u.res u.time u.unit frame size (px), layer seconds, canvas px per comp px
t_tex               the layer      smp(t, uv)  at(t, px)  pxOf(uv)  unp(c)  pre(c)
luma  hash  vnoise  fbm(p, octaves, evolution)  rgb2hsv  hsv2rgb  mod1  mod2  PI`;

const KEYWORDS = /\b(fn|let|var|const|if|else|for|loop|while|return|struct|break|continue|discard|switch|case|default|true|false)\b/;
const TYPES = /\b(f32|i32|u32|bool|vec[234][fiu]?|mat[234]x[234]f|array|texture_2d|sampler)\b/;
const HELPERS = /\b(smp|at|pxOf|unp|pre|luma|hash|vnoise|fbm|rgb2hsv|hsv2rgb|mod1|mod2|mix|clamp|smoothstep|step|sin|cos|tan|atan2|abs|floor|fract|length|normalize|dot|max|min|pow|exp|sqrt|select|radians|degrees)\b/;
const TOKEN = /(\/\/[^\n]*)|("(?:[^"\\]|\\.)*")|(\b\d+\.?\d*(?:e[+-]?\d+)?[fiu]?\b|\.\d+\b)|([A-Za-z_][A-Za-z0-9_]*)|([^A-Za-z0-9_/"]+|\/)/g;

/** Source -> coloured spans (the textarea above it is transparent). */
function colour(code) {
  const out = [];
  let m;
  let i = 0;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(code))) {
    const [t, comment, , number, word] = m;
    let cls = null;
    if (comment) cls = /@param/.test(comment) ? 'shd-param' : 'shd-comment';
    else if (number) cls = 'shd-num';
    else if (word) cls = KEYWORDS.test(word) ? 'shd-kw' : TYPES.test(word) ? 'shd-type' : HELPERS.test(word) ? 'shd-fn' : null;
    out.push(cls ? <span key={i++} className={cls}>{t}</span> : t);
  }
  return out;
}

export function ShaderPanel({ effect, onApply, onClose }) {
  const saved = useStudio((s) => s.prefs.shaders || []);
  const [code, setCode] = useState(effect.params.source || '');
  const [result, setResult] = useState(null);
  const [live, setLive] = useState(true);
  const [name, setName] = useState(null);
  const area = useRef(null);
  const under = useRef(null);
  const gutter = useRef(null);
  const latest = useRef(effect);
  latest.current = effect;
  const gpuOn = gpuStatus().on;

  // compile as you type (a moment after the last key), and with Live on, apply what compiles
  useEffect(() => {
    let gone = false;
    const t = setTimeout(async () => {
      const r = await compileShader(code);
      if (gone) return;
      setResult(r);
      const cur = latest.current.params;
      if (live && r.ok && code !== cur.source) onApply(applyShaderSource(cur, code));
    }, 350);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [code, live]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = code.split('\n').length;
  const errLines = useMemo(() => new Map((result?.errors || []).filter((e) => e.line).map((e) => [e.line, e.message])), [result]);
  // ran on the GPU and took it down, or failed there in a way compiling alone didn't show
  const problem = gpuOn ? shaderProblem(customPasses(effect.params.source).key) : null;

  const sync = () => {
    const a = area.current;
    if (!a) return;
    if (under.current) (under.current.scrollTop = a.scrollTop), (under.current.scrollLeft = a.scrollLeft);
    if (gutter.current) gutter.current.scrollTop = a.scrollTop;
  };
  const goTo = (line) => {
    const a = area.current;
    if (!a || !line) return;
    const start = code.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    a.focus();
    a.setSelectionRange(start, start + (code.split('\n')[line - 1]?.length || 0));
  };
  const apply = () => {
    onApply(applyShaderSource(latest.current.params, code));
    S().notify('Shader applied');
  };
  const save = async () => {
    const n = name || (await askText({ title: 'Save shader', label: 'Name', value: 'My shader' }));
    if (!n) return;
    setName(n);
    S().setPref('shaders', [{ name: n, code }, ...saved.filter((x) => x.name !== n)].slice(0, 100));
    S().notify(`Saved “${n}” to your shaders`);
  };

  const status = !result
    ? 'Checking…'
    : result.ok
      ? result.gpu ? 'Compiles' : result.note
      : `${result.errors.length} problem${result.errors.length === 1 ? '' : 's'}`;

  return createPortal(
    <Modal title="Custom Shader (WGSL)" onClose={onClose} width={1080} footer={
      <>
        <span className="st-label">
          {gpuOn
            ? 'Runs in the browser’s GPU sandbox: no network, page or file access. A shader that stops the GPU is switched off for the session.'
            : 'Needs WebGPU: here (WebGL) the layer is drawn without it. It still compiles and exports where WebGPU is on.'}
        </span>
        <span className="flex-1" />
        <label className="shd-live"><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> Live</label>
        <Btn variant="ghost" onClick={save}><Save className="w-3.5 h-3.5" />Save</Btn>
        <Btn variant="primary" onClick={apply} disabled={!result?.ok}><Check className="w-3.5 h-3.5" />Apply</Btn>
      </>
    }>
      <div className="sp-grid">
        <aside className="sp-list">
          <div className="sp-head">My shaders</div>
          {!saved.length && <div className="sp-empty">None saved yet</div>}
          {saved.map((sh) => (
            <div key={sh.name} className="sp-item" data-on={sh.name === name || undefined} onClick={() => (setCode(sh.code), setName(sh.name))}>
              <span className="flex-1 truncate">{sh.name}</span>
              <button type="button" title="Delete" onClick={(e) => {
                e.stopPropagation();
                S().setPref('shaders', saved.filter((x) => x.name !== sh.name));
                if (name === sh.name) setName(null);
              }}><Trash2 className="w-3 h-3" /></button>
            </div>
          ))}
          <div className="sp-head">Templates</div>
          {SHADER_TEMPLATES.map((t) => (
            <div key={t.name} className="sp-item" onClick={() => (setCode(t.source), setName(null))}>{t.name}</div>
          ))}
        </aside>
        <div className="sp-main">
          <div className="shd-editor">
            <div className="shd-gutter" ref={gutter} aria-hidden>
              {Array.from({ length: lines }, (_, i) => (
                <div key={i} className={errLines.has(i + 1) ? 'bad' : undefined} title={errLines.get(i + 1)}>{i + 1}</div>
              ))}
            </div>
            <div className="shd-code">
              <pre className="shd-under" ref={under} aria-hidden>{colour(code)}{'\n'}</pre>
              <textarea ref={area} className="shd-area" spellCheck={false} value={code} maxLength={SHADER_MAX_BYTES}
                onScroll={sync}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    if (result?.ok) apply();
                  } else if (e.key === 'Tab') {
                    e.preventDefault();
                    const el = e.currentTarget, a = el.selectionStart;
                    setCode(code.slice(0, a) + '  ' + code.slice(el.selectionEnd));
                    requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
                  }
                }} aria-label="Shader source" />
            </div>
          </div>
          <div className="sp-out">
            <div className={`sp-line ${result?.ok ? 'ok' : result ? 'error' : ''}`}>{status}</div>
            {problem && <div className="sp-line error">On the GPU: {problem}</div>}
            {(result?.errors || []).map((e, i) => (
              <div key={i} className="sp-line error shd-err" onClick={() => goTo(e.line)}>{e.line ? `Line ${e.line}${e.col ? `:${e.col}` : ''}: ` : ''}{e.message}</div>
            ))}
            {result?.ok && <pre className="sp-help">{HELP}</pre>}
          </div>
        </div>
      </div>
    </Modal>,
    // into the Studio's root (its theme and styles), above every panel
    document.querySelector('.studio') || document.body,
  );
}

/** The Custom Shader's "Shader" row: opens the editor; says when it can't run here. */
export function ShaderButton({ effect, onApply, className = 'ec-pick' }) {
  const [open, setOpen] = useState(false);
  const list = customPasses(effect.params.source);
  const gpuOn = gpuStatus().on;
  const problem = list.errors.length ? 'has errors' : !gpuOn ? 'needs WebGPU' : shaderProblem(list.key) ? 'switched off' : null;
  return (
    <span className="ec-shader">
      <button type="button" className={className} onClick={() => setOpen(true)}>Edit shader…</button>
      {problem && <small>{problem}</small>}
      {open && <ShaderPanel effect={effect} onApply={onApply} onClose={() => setOpen(false)} />}
    </span>
  );
}
