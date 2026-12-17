'use client';
/*
 * Keyboard shortcut editor: every re-bindable command with the keys it answers to now. Click a key
 * chip (or +) and press the new combination; a clash with another command asks before taking the key
 * over. Esc cancels, Backspace / Delete while recording removes the key. Saved in prefs.shortcuts.
 */
import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, Plus } from 'lucide-react';
import { useStudio } from '../store';
import { COMMANDS, comboOf, conflicts, keysOf } from '../shell/keymap';

const S = useStudio.getState;

export function ShortcutEditor() {
  const custom = useStudio((s) => s.prefs.shortcuts || {});
  const basic = useStudio((s) => s.prefs.editorMode !== 'advanced');
  const [q, setQ] = useState('');
  const [rec, setRec] = useState(null); // command id being recorded
  const [clash, setClash] = useState(null); // { id, combo, others }

  const save = (next) => S().setPref('shortcuts', next);
  const assign = (id, combo, takeFrom = []) => {
    const next = { ...custom, [id]: combo };
    for (const o of takeFrom) next[o.id] = keysOf(o, custom).filter((k) => k !== combo)[0] || '';
    // back to the default: drop the entry so it follows future default changes
    const cmd = COMMANDS.find((c) => c.id === id);
    if (cmd.keys.length === 1 && cmd.keys[0] === combo) delete next[id];
    save(next);
  };

  // recording: the next key combination becomes the binding
  useEffect(() => {
    if (!rec) return;
    const onKey = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') return setRec(null);
      if (e.code === 'Backspace' || e.code === 'Delete') {
        if (!e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
          save({ ...custom, [rec]: '' });
          return setRec(null);
        }
      }
      const combo = comboOf(e);
      if (!combo) return; // a bare modifier: keep listening
      const others = conflicts(combo, custom, basic, rec);
      setRec(null);
      if (others.length) setClash({ id: rec, combo, others });
      else assign(rec, combo);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [rec, custom, basic]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = COMMANDS.filter((c) => !term || c.label.toLowerCase().includes(term) || keysOf(c, custom).some((k) => k.toLowerCase() === term));
    const out = new Map();
    for (const c of list) out.set(c.group, [...(out.get(c.group) || []), c]);
    return [...out];
  }, [q, custom]);

  const changedCount = Object.keys(custom).length;
  return (
    <div className="st-kb">
      <div className="st-kb-bar">
        <label className="st-kb-search">
          <Search className="w-3.5 h-3.5" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search commands or keys" aria-label="Search commands" />
        </label>
        <button type="button" className="st-btn sm" disabled={!changedCount} onClick={() => save({})} title="Put every shortcut back to its default">
          <RotateCcw className="w-3.5 h-3.5" />Reset all{changedCount ? ` (${changedCount})` : ''}
        </button>
      </div>
      {clash && (
        <div className="st-kb-clash" role="alert">
          <span><b>{clash.combo}</b> is used by {clash.others.map((o) => o.label).join(', ')}.</span>
          <button type="button" className="st-btn sm primary" onClick={() => (assign(clash.id, clash.combo, clash.others), setClash(null))}>Use it here</button>
          <button type="button" className="st-btn sm" onClick={() => setClash(null)}>Cancel</button>
        </div>
      )}
      <div className="st-kb-list">
        {groups.map(([group, cmds]) => (
          <div key={group}>
            <div className="st-kb-group">{group}</div>
            {cmds.map((c) => {
              const keys = keysOf(c, custom);
              const changed = custom[c.id] !== undefined;
              const off = c.only && (c.only === 'basic') !== basic;
              return (
                <div key={c.id} className="st-kb-row" data-off={off || undefined}>
                  <span className="st-kb-label">
                    {c.label}
                    {c.only && <span className="st-kb-mode">{c.only === 'basic' ? 'Basic' : 'Advanced'}</span>}
                  </span>
                  <span className="st-kb-keys">
                    {rec === c.id ? (
                      <kbd className="st-kb-key" data-rec>Press keys… (Esc cancels, Backspace clears)</kbd>
                    ) : (
                      <>
                        {keys.map((k) => (
                          <button key={k} type="button" className="st-kb-key" onClick={() => setRec(c.id)} title="Click, then press the new keys">{k}</button>
                        ))}
                        {!keys.length && (
                          <button type="button" className="st-kb-key" data-empty onClick={() => setRec(c.id)} title="Assign a key"><Plus className="w-3 h-3" /></button>
                        )}
                      </>
                    )}
                    {changed && (
                      <button type="button" className="st-htool" title="Back to the default" aria-label={`Reset ${c.label}`} onClick={() => { const n = { ...custom }; delete n[c.id]; save(n); }}>
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
