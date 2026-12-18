'use client';

import { useEffect, useRef, useState } from 'react';
import { Play, Save, Square, Trash2 } from 'lucide-react';
import { useStudio } from '../store';
import { Btn, Modal, askText } from '../components/ui';
import { EXAMPLE_SCRIPTS, runScript } from './scripting';

const S = useStudio.getState;

const API_HELP = `framity.comp()                         → { name, width, height, fps, duration, time, layers }
framity.layer(id)                      → the layer's settings
framity.addLayer(kind, props)          → id   (text, color, shape, null, adjustment, camera, light)
framity.update(id, props)              name, start, duration, text, shape, transform, fill, hidden…
framity.set(id, key, value, time?)     opacity, scale, rotation, x, y, z, gfx.<effect>.<param>…
framity.get(id, key, time?)            framity.keyframe(id, key, time, value, ease?)
framity.clearKeyframes(id, key)        framity.expression(id, prop, code | null)
framity.addEffect(id, type, params)    framity.effects()   framity.parent(id, parentId)
framity.duplicate(id)  framity.remove(id)  framity.select(ids)  framity.time(t?)
framity.media()  framity.addMedia(mediaId, { start, duration, source, transform })
framity.words()  framity.split(time, ids?)
framity.data(name)  framity.render({ format, size })  framity.notify(text)
Every call returns a promise: use await. Times are seconds in this composition.`;

export function ScriptPanel({ onClose }) {
  const saved = useStudio((s) => s.prefs.scripts || []);
  const [code, setCode] = useState(saved[0]?.code ?? EXAMPLE_SCRIPTS[0].code);
  const [name, setName] = useState(saved[0]?.name ?? null);
  const [log, setLog] = useState([]);
  const [running, setRunning] = useState(false);
  const stopRef = useRef(null);
  const outRef = useRef(null);
  useEffect(() => () => stopRef.current?.(), []);
  useEffect(() => {
    outRef.current?.scrollTo(0, outRef.current.scrollHeight);
  }, [log]);

  const add = (level, text) => setLog((l) => [...l.slice(-300), { level, text, at: Date.now() }]);
  const run = () => {
    setLog([]);
    setRunning(true);
    stopRef.current = runScript(code, {
      log: add,
      done: (text) => {
        if (text) add('result', text);
        add('ok', 'Done');
        setRunning(false);
      },
      fail: (text, line) => {
        add('error', line ? `Line ${line}: ${text}` : text);
        setRunning(false);
      },
    });
  };
  const save = async () => {
    const n = name || (await askText({ title: 'Save script', label: 'Name', value: 'My script' }));
    if (!n) return;
    setName(n);
    S().setPref('scripts', [{ name: n, code }, ...saved.filter((x) => x.name !== n)]);
    S().notify(`Saved “${n}”`);
  };

  return (
    <Modal title="Scripts" onClose={onClose} width={980} footer={
      <>
        <span className="st-label">Scripts run sandboxed: they can't see your account, files or other tabs, only what framity gives them. A run is one undo step.</span>
        <span className="flex-1" />
        <Btn variant="ghost" onClick={save}><Save className="w-3.5 h-3.5" />Save</Btn>
        {running
          ? <Btn onClick={() => stopRef.current?.()}><Square className="w-3.5 h-3.5" />Stop</Btn>
          : <Btn variant="primary" onClick={run}><Play className="w-3.5 h-3.5" />Run (Ctrl+Enter)</Btn>}
      </>
    }>
      <div className="sp-grid">
        <aside className="sp-list">
          <div className="sp-head">My scripts</div>
          {!saved.length && <div className="sp-empty">None saved yet</div>}
          {saved.map((sc) => (
            <div key={sc.name} className="sp-item" data-on={sc.name === name || undefined} onClick={() => (setCode(sc.code), setName(sc.name))}>
              <span className="flex-1 truncate">{sc.name}</span>
              <button type="button" title="Delete" onClick={(e) => {
                e.stopPropagation();
                S().setPref('scripts', saved.filter((x) => x.name !== sc.name));
                if (name === sc.name) setName(null);
              }}><Trash2 className="w-3 h-3" /></button>
            </div>
          ))}
          <div className="sp-head">Examples</div>
          {EXAMPLE_SCRIPTS.map((ex) => (
            <div key={ex.name} className="sp-item" onClick={() => (setCode(ex.code), setName(null))}>{ex.name}</div>
          ))}
        </aside>
        <div className="sp-main">
          <textarea className="sp-code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !running) {
                e.preventDefault();
                run();
              } else if (e.key === 'Tab') {
                e.preventDefault();
                const el = e.currentTarget, a = el.selectionStart;
                setCode(code.slice(0, a) + '  ' + code.slice(el.selectionEnd));
                requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
              }
            }} aria-label="Script" />
          <div className="sp-out" ref={outRef}>
            {!log.length && <pre className="sp-help">{API_HELP}</pre>}
            {log.map((l, i) => <div key={i} className={`sp-line ${l.level}`}>{l.text}</div>)}
          </div>
        </div>
      </div>
    </Modal>
  );
}
