import { Check, Cpu } from 'lucide-react';
import { ENGINES } from '@capflow/shared';

const ACCENTS = {
  studio: 'border-indigo-500 bg-gradient-to-br from-indigo-500/20 to-violet-500/10 ring-indigo-500',
  nova: 'border-fuchsia-500 bg-gradient-to-br from-fuchsia-500/20 to-cyan-500/10 ring-fuchsia-500',
};

/** Choose the speech engine. Only branded engine names are shown. */
export function EnginePicker({ value, onChange }) {
  return (
    <div>
      <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5 mb-2">
        <Cpu className="w-3.5 h-3.5 text-indigo-400" />
        <span>AI Engine</span>
      </label>
      <div className="grid grid-cols-2 gap-2">
        {ENGINES.map((engine) => {
          const selected = value === engine.id;
          return (
            <button
              key={engine.id}
              type="button"
              onClick={() => onChange(engine.id)}
              className={`p-3 rounded-xl border text-left transition-all relative ${
                selected ? `${ACCENTS[engine.id]} shadow-md ring-1` : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between mb-1 gap-1">
                <span className="text-xs font-bold text-white truncate">{engine.name}</span>
                {selected ? (
                  <span className="w-4 h-4 rounded-full flex items-center justify-center bg-white/90 text-slate-900 shrink-0">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                ) : (
                  <span className="text-[8.5px] font-bold text-slate-400 px-1 py-0.5 rounded bg-slate-800 shrink-0">
                    {engine.badge}
                  </span>
                )}
              </div>
              <div className="text-[11px] font-semibold text-slate-300">{engine.tagline}</div>
              <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">{engine.description}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
