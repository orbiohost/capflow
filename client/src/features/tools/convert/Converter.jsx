'use client';

import { useEffect, useState } from 'react';
import { FileVideo, ImageIcon, Loader2, Music, Plus, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/dialogs';
import { pickFiles } from '@/features/platform';
import { STORAGE_ACCEPT_ALL } from '@/features/studio/formats';
import { cn } from '@/lib/cn';
import { FileRow, bytes } from './FileRow';
import { formatOf } from './formats';
import { guessBytes } from './plan';
import { SaveToButton, SaveToDialog, placeName } from './SaveTo';
import { Section, Settings, Tick } from './Settings';
import { addFiles, cancelAll, change, loadSettings, removeDone, save, setSaveTo, setTidy, start, unsaved, useConverter } from './store';

const KINDS = [['video', 'Video', FileVideo], ['audio', 'Audio', Music], ['image', 'Image', ImageIcon]];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function Converter() {
  const { items, settings, saveTo, tidy } = useConverter();
  const [tab, setTab] = useState('video');
  const [over, setOver] = useState(false);
  const [asking, setAsking] = useState(null); // the dialog: { ids } to save now, {} for the setting
  const [zipping, setZipping] = useState(false);
  useEffect(() => { loadSettings(); }, []);

  const kinds = KINDS.filter(([k]) => !items.some((i) => i.info) || items.some((i) => i.info?.kind === k));
  const shown = kinds.some(([k]) => k === tab) ? tab : kinds[0][0];
  const ready = items.filter((i) => i.status === 'ready' || i.status === 'failed');
  const finished = items.filter((i) => i.status === 'done');
  const here = unsaved(items);
  const running = items.some((i) => i.status === 'working' || i.status === 'waiting');
  const temporary = items.reduce((n, i) => n + (i.result?.size || 0), 0);
  const guess = ready.reduce((n, i) => n + (guessBytes(i.info, settings[i.info.kind], i.trim) || 0), 0);

  const choose = async () => {
    const files = await pickFiles({ accept: STORAGE_ACCEPT_ALL });
    if (files.length) addFiles(files);
  };
  const put = async (ids, place) => {
    setZipping(place.place === 'device' && ids.length > 1);
    try {
      await save(ids, place);
    } catch (e) {
      toast.error(e.message || 'The file could not be saved.');
    } finally {
      setZipping(false);
    }
  };

  const go = running
    ? <Button size="lg" className="w-full" onClick={cancelAll}>Stop converting</Button>
    : <Button size="lg" variant="primary" className="w-full" disabled={!ready.length} onClick={() => start(ready.map((i) => i.id))}>{ready.length ? `Convert ${plural(ready.length, 'file')}` : 'Convert'}</Button>;

  return (
    <div
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const files = [...e.dataTransfer.files]; if (files.length) addFiles(files); }}
    >
      <header className="mb-5">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.015em] text-white">Media converter</h1>
        <p className="mt-1 text-[13.5px] text-white/50">Files are converted on this device. They are only uploaded if you save them to Storage or a project.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_304px] xl:grid-cols-[minmax(0,1fr)_336px] gap-4 items-start">
        <section aria-label="Files" className={cn('min-w-0 rounded-xl border bg-[#131111] overflow-hidden transition-colors', over ? 'border-brand' : 'border-white/[0.08]')}>
          {items.length ? (
            <>
              <div className="min-h-12 px-3 sm:px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/[0.07]">
                <p className="max-sm:basis-full sm:flex-1 text-[13px] text-white/60"><span className="font-medium text-white">{plural(items.length, 'file')}</span>{temporary > 0 && <span title="Converted copies kept on this device until they are saved"> · {bytes(temporary)} in temporary copies</span>}</p>
                {finished.length > 0 && !running && <Button size="sm" variant="ghost" onClick={removeDone}>Clear finished</Button>}
                {here.length > 1 && <Button size="sm" disabled={zipping} onClick={() => setAsking({ ids: here.map((i) => i.id) })}>{zipping && <Loader2 className="animate-spin" />} Save all ({here.length})</Button>}
                <Button size="sm" onClick={choose}><Plus /> Add files</Button>
              </div>
              <ul className="divide-y divide-white/[0.06]">
                {items.map((item) => <FileRow key={item.id} item={item} settings={settings} saveTo={saveTo} buttons={finished.length > 0} onSave={(place) => put([item.id], place)} onAsk={() => setAsking({ ids: [item.id] })} />)}
              </ul>
            </>
          ) : (
            <button type="button" onClick={choose} className="w-full min-h-[280px] lg:min-h-[440px] px-6 flex flex-col items-center justify-center text-center hover:bg-white/[0.02] transition-colors focus-visible:outline-none focus-visible:bg-white/[0.03]">
              <Upload className="w-6 h-6 text-white/40" strokeWidth={1.75} />
              <span className="mt-3.5 text-[15px] font-medium text-white">Drop files here or <span className="underline underline-offset-4 decoration-white/30">browse</span></span>
              <span className="mt-1.5 max-w-[380px] text-[12.5px] leading-relaxed text-white/45">Video: MP4, MOV, MKV, WebM, MTS. Audio: MP3, WAV, M4A, AAC, OGG, FLAC. Images: HEIC, JPG, PNG, WebP.</span>
            </button>
          )}
        </section>

        <aside aria-label="Settings" className="min-w-0 rounded-xl border border-white/[0.08] bg-[#131111] lg:sticky lg:top-4 lg:max-h-[calc(100dvh-7.5rem)] flex flex-col lg:overflow-hidden">
          {kinds.length > 1 && (
            <div role="tablist" aria-label="Settings for" className="shrink-0 h-11 px-2 flex border-b border-white/[0.07]">
              {kinds.map(([k, name, Icon]) => (
                <button key={k} type="button" role="tab" aria-selected={shown === k} onClick={() => setTab(k)} className={cn('relative px-2.5 inline-flex items-center gap-1.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:text-white', shown === k ? 'text-white after:absolute after:inset-x-2.5 after:-bottom-px after:h-0.5 after:bg-white' : 'text-white/50 hover:text-white/80')}>
                  <Icon className="w-3.5 h-3.5" /> {name}
                </button>
              ))}
            </div>
          )}
          <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
            <Settings kind={shown} s={settings[shown]} set={(fields) => change(shown, fields)} />
            <Section title="Save to">
              <SaveToButton value={saveTo} onClick={() => setAsking({})} />
              {saveTo.place !== 'device' && <p className="text-[12px] leading-snug text-white/45">Each file is saved there as soon as it is ready.</p>}
              <div className="pt-1.5"><Tick label="Clear temporary copies after saving" hint={tidy ? 'Frees the space on this device.' : 'Copies stay until you clear the list, so you can save a file in several places.'} value={tidy} onChange={setTidy} /></div>
            </Section>
          </div>
          <div className="hidden lg:block shrink-0 p-3 border-t border-white/[0.07]">
            {go}
            {ready.length > 0 && !running && guess > 0 && <p className="mt-2 text-center text-[12px] text-white/45">About {bytes(guess)} in total{shown && formatOf(settings[shown].format).kind === 'gif' ? ', GIFs not counted' : ''}</p>}
          </div>
        </aside>
      </div>

      <div className="lg:hidden sticky bottom-3 z-10 mt-4 p-2 rounded-xl border border-white/[0.1] bg-[#131111] shadow-2xl">{go}</div>

      <SaveToDialog
        open={!!asking}
        onClose={() => setAsking(null)}
        value={asking?.ids ? (saveTo.place === 'device' ? null : saveTo) : saveTo}
        title={asking?.ids ? `Save ${plural(asking.ids.length, 'file')} to` : 'Save finished files to'}
        action={asking?.ids ? 'Save' : 'Use this place'}
        suggest={items.find((i) => asking?.ids?.[0] === i.id || !asking?.ids)?.name.replace(/\.[a-z0-9]{1,5}$/i, '')}
        onPick={(place) => {
          if (asking.ids) return put(asking.ids, place);
          setSaveTo(place);
          // files that are ready already go there too
          if (place.place !== 'device' && here.length) toast.info(`New files will go to ${placeName(place)}. Use Save for the ones that are ready.`);
        }}
      />
    </div>
  );
}
