'use client';

import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, ChevronRight, Clapperboard, Folder, HardDrive, Loader2, Monitor, Plus, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { DEFAULT_FOLDER, DEVICE, listFolders, listProjects } from './places';

export const placeIcon = (place) => ({ device: Monitor, storage: Folder, project: Clapperboard })[place?.place] || Monitor;
export const placeName = (place) => (place.place === 'device' ? 'This device' : place.name);
export const placeKind = (place) => ({ device: 'Asks where when you save', storage: 'Storage folder', project: place.id ? 'Project' : 'New project' })[place.place];

const TABS = [['device', 'This device', Monitor], ['storage', 'Storage', HardDrive], ['project', 'Project', Clapperboard]];

/** Choose a place. onPick(place) is called from the click itself, so a browser may open its save window. */
export function SaveToDialog({ open, onClose, onPick, title = 'Save to', value = null, action = 'Save here', suggest = '' }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/60" />
        <Dialog.Content aria-describedby={undefined} className="fixed z-[81] inset-x-3 bottom-3 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-[560px] max-h-[calc(100dvh-1.5rem)] flex flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#171414] shadow-2xl font-apple text-white outline-none">
          <div className="h-12 shrink-0 pl-4 pr-2.5 flex items-center justify-between border-b border-white/[0.07]">
            <Dialog.Title className="text-[14px] font-semibold">{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="p-1.5 rounded-md text-white/50 hover:text-white hover:bg-white/[0.08]"><X className="w-4 h-4" /></Dialog.Close>
          </div>
          <Places value={value} action={action} suggest={suggest} onPick={(place) => { onPick(place); onClose(); }} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Places({ value, action, suggest, onPick }) {
  const [tab, setTab] = useState(value?.place || 'device');
  const [chosen, setChosen] = useState(value);
  const place = chosen?.place === tab ? chosen : tab === 'device' ? DEVICE : null;
  return (
    <>
      <div className="flex-1 min-h-0 flex flex-col sm:flex-row sm:flex-none sm:h-[320px]">
        <div role="tablist" aria-label="Kind of place" className="shrink-0 flex sm:flex-col gap-0.5 p-2 sm:w-[160px] border-b sm:border-b-0 sm:border-r border-white/[0.07]">
          {TABS.map(([id, name, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn('flex-1 sm:flex-none h-9 px-2.5 rounded-md inline-flex items-center justify-center sm:justify-start gap-2 text-[13px] font-medium transition-colors', tab === id ? 'bg-white/[0.1] text-white' : 'text-white/60 hover:text-white hover:bg-white/[0.04]')}>
              <Icon className="w-4 h-4 shrink-0" /> {name}
            </button>
          ))}
        </div>
        <div className="flex-1 min-w-0 min-h-0 flex flex-col max-sm:h-[46dvh]">
          {tab === 'device' && (
            <div className="p-4 text-[13px] leading-relaxed text-white/60">
              <p className="text-white/90 font-medium">Save to this phone or computer</p>
              <p className="mt-1">Uses none of your storage. Press Save when the file is ready, and choose a folder if your browser asks for one.</p>
            </div>
          )}
          {tab === 'storage' && <Choices key="storage" kind="storage" load={() => listFolders().then((d) => d.folders)} chosen={place} onChoose={setChosen} fallback={DEFAULT_FOLDER.name} newLabel="New folder" empty="You have no folders yet." />}
          {tab === 'project' && <Choices key="project" kind="project" load={listProjects} chosen={place} onChoose={setChosen} fallback={suggest || 'Converted files'} newLabel="New project" empty="You have no projects yet." />}
        </div>
      </div>
      <div className="shrink-0 p-3 flex items-center gap-2 border-t border-white/[0.07]">
        <p className="flex-1 min-w-0 truncate text-[12px] text-white/45">{tab === 'device' ? '' : 'Uploaded to your account. Counts towards your storage.'}</p>
        <Button variant="primary" disabled={!place || (tab !== 'device' && !place.name.trim())} onClick={() => onPick(place.name ? { ...place, name: place.name.trim() } : place)}>{action}</Button>
      </div>
    </>
  );
}

function Choices({ kind, load, chosen, onChoose, fallback, newLabel, empty }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    let on = true;
    load().then((l) => on && setList(l), (e) => on && setError(e.message || 'The list could not be loaded.'));
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the list opens
  }, []);
  const naming = !!chosen && !chosen.id;
  const shown = (list || []).filter((x) => x.name.toLowerCase().includes(query.trim().toLowerCase()));
  const Icon = kind === 'project' ? Clapperboard : Folder;
  const row = 'w-full min-h-9 px-2.5 rounded-md flex items-center gap-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60';
  return (
    <>
      {list?.length > 7 && (
        <label className="shrink-0 h-10 px-3.5 flex items-center gap-2 border-b border-white/[0.07]">
          <Search className="w-3.5 h-3.5 text-white/40" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search" className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-white/35 focus:outline-none" />
        </label>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-px">
        {naming ? (
          <div className={cn(row, 'bg-white/[0.1]')}>
            <Plus className="w-4 h-4 shrink-0 text-white/60" />
            <input autoFocus maxLength={80} value={chosen.name} onFocus={(e) => e.target.select()} onChange={(e) => onChoose({ ...chosen, name: e.target.value })} aria-label={`Name of the ${newLabel.toLowerCase()}`} className="flex-1 min-w-0 h-9 bg-transparent text-white focus:outline-none" />
          </div>
        ) : (
          <button type="button" onClick={() => onChoose({ place: kind, id: null, name: fallback })} className={cn(row, 'text-white/70 hover:text-white hover:bg-white/[0.05]')}><Plus className="w-4 h-4 shrink-0" /> {newLabel}</button>
        )}
        {error ? <p className="p-2.5 text-[12.5px] text-rose-300">{error}</p>
          : !list ? <p className="p-2.5"><Loader2 className="w-4 h-4 animate-spin text-white/40" /></p>
            : !shown.length ? <p className="p-2.5 text-[12.5px] text-white/40">{list.length ? 'Nothing found.' : empty}</p>
              : shown.map((x) => {
                const on = chosen?.id === x.id;
                return (
                  <button key={x.id} type="button" aria-pressed={on} onClick={() => onChoose({ place: kind, id: x.id, name: x.name })} className={cn(row, on ? 'bg-white/[0.1] text-white' : 'text-white/80 hover:bg-white/[0.05]')}>
                    <Icon className="w-4 h-4 shrink-0 text-white/45" /><span className="flex-1 min-w-0 truncate">{x.name}</span>{on && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
      </div>
    </>
  );
}

/** The "Save to" setting: shows the place, opens the dialog. */
export function SaveToButton({ value, onClick }) {
  const Icon = placeIcon(value);
  return (
    <button type="button" onClick={onClick} className="w-full px-2.5 py-2 rounded-md flex items-center gap-2.5 text-left bg-white/[0.05] border border-white/[0.09] hover:border-white/20 focus-visible:outline-none focus-visible:border-brand/70">
      <Icon className="w-4 h-4 shrink-0 text-white/55" />
      <span className="flex-1 min-w-0"><span className="block text-[13px] text-white truncate">{placeName(value)}</span><span className="block text-[11.5px] text-white/45">{placeKind(value)}</span></span>
      <ChevronRight className="w-4 h-4 text-white/40" />
    </button>
  );
}
