'use client';
/* Convert and import: the picked files, the Media converter's own settings, and one button. The work is ../convertImport.js. */
import { useEffect, useState } from 'react';
import { ArrowRight, FileVideo, ImageIcon, Loader2, Music, Plus, X } from 'lucide-react';
import { codecName, formatOf } from '@/features/tools/convert/formats';
import { copiesPicture, guessBytes } from '@/features/tools/convert/plan';
import { Settings } from '@/features/tools/convert/Settings';
import { keepSettings, savedSettings } from '@/features/tools/convert/store';
import { convertAndImport, staysAsIs, useConvertImport } from '../convertImport';
import { MEDIA_ACCEPT_3D } from '../formats';
import { formatBytes } from '../media';
import { formatTime, uid } from '../model';
import { Btn, Modal, pickFiles } from './ui';

// settings of their own: somebody who makes MP3s on the converter page doesn't want that for clips.
// (WebP keeps the see-through parts of a PNG; M4A sounds better than MP3 at the same size)
const PREFS = 'framity:converter:editor';
const USUAL = { image: { format: 'webp' }, audio: { format: 'm4a' } };
const KINDS = [['video', 'Video', FileVideo], ['audio', 'Audio', Music], ['image', 'Images', ImageIcon]];
const ICON = { video: FileVideo, audio: Music, image: ImageIcon };

const listed = (files) => files.map((file) => ({ id: uid('f_'), file, state: staysAsIs(file) ? 'asis' : 'reading' }));

function describe({ file, info, state }) {
  if (state === 'reading') return 'Reading the file…';
  if (state === 'asis') return `${formatBytes(file.size)} · imported as it is`;
  return [codecName(info.video || info.audio) !== 'unknown' && codecName(info.video || info.audio), info.width && `${info.width}×${info.height}`, info.duration && formatTime(info.duration, 30, false), formatBytes(file.size)].filter(Boolean).join(' · ');
}

function Outcome({ item, s }) {
  const f = formatOf(s.format), size = guessBytes(item.info, s, null);
  const mute = f.kind === 'audio' && !item.info.audio;
  if (mute) return <span style={{ color: 'var(--s-danger)' }}>This video has no sound</span>;
  return (
    <>
      <ArrowRight className="w-3 h-3" aria-label="becomes" />{f.name}{size ? `, about ${formatBytes(size)}` : ''}
      {f.kind === 'video' && copiesPicture(item.info, s, null) && ' · fast, no quality loss'}
    </>
  );
}

function ConvertImportDialog({ asked, onClose }) {
  const [items, setItems] = useState(() => listed(asked.files));
  const [settings, setSettings] = useState(() => savedSettings(PREFS, USUAL));
  const [tab, setTab] = useState(null);
  const next = items.find((i) => i.state === 'reading');

  // one after the other: many large files opened at once would stall a phone
  useEffect(() => {
    if (!next) return undefined;
    let gone = false;
    const put = (fields) => !gone && setItems((list) => list.map((i) => (i.id === next.id ? { ...i, ...fields } : i)));
    import('@/features/tools/convert/convert').then((m) => m.inspect(next.file)).then((info) => put({ info, state: 'ready' }), (e) => put({ state: 'bad', error: e.message || 'This file could not be read.' }));
    return () => { gone = true; };
  }, [next]);

  const ready = items.filter((i) => i.state === 'ready'), asIs = items.filter((i) => i.state === 'asis');
  const kinds = KINDS.filter(([k]) => ready.some((i) => i.info.kind === k));
  const kind = kinds.some(([k]) => k === tab) ? tab : kinds[0]?.[0];
  const jobs = ready.filter((i) => formatOf(settings[i.info.kind].format).kind !== 'audio' || i.info.audio);
  const count = jobs.length + asIs.length;
  const change = (fields) => {
    const now = { ...settings, [kind]: { ...settings[kind], ...fields } };
    setSettings(now);
    keepSettings(now, PREFS);
  };
  const more = async () => {
    const files = await pickFiles({ accept: MEDIA_ACCEPT_3D });
    if (files.length) setItems((list) => [...list, ...listed(files)]);
  };
  const go = () => {
    onClose();
    convertAndImport({ jobs: jobs.map((i) => ({ file: i.file, info: i.info, settings: { ...settings[i.info.kind] } })), asIs: asIs.map((i) => i.file), folder: asked.folder });
  };

  return (
    <Modal
      title="Convert and import"
      onClose={onClose}
      width={760}
      footer={(
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn variant="primary" disabled={!!next || !count} onClick={go}>{next ? 'Reading the files…' : jobs.length ? `Convert and import ${count > 1 ? `${count} files` : ''}`.trim() : 'Import'}</Btn>
        </>
      )}
    >
      <p className="st-label mb-3">Files are converted on this device while you keep editing. Only the converted file goes into the project, and temporary copies are deleted. Your original stays on your device, unchanged.</p>
      <div className="st-cv">
        <section aria-label="Files" className="min-w-0">
          <ul className="st-cv-files">
            {items.map((item) => {
              const Icon = ICON[item.info?.kind] || FileVideo;
              return (
                <li key={item.id}>
                  <span className="st-cv-pic">{item.info?.thumb ? <img src={item.info.thumb} alt="" draggable={false} /> : item.state === 'reading' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-[12.5px] font-medium">{item.file.name}</span>
                    {item.state === 'bad' ? <span className="block text-[11px]" style={{ color: 'var(--s-danger)' }}>{item.error} It is left out.</span> : <span className="st-label block truncate">{describe(item)}</span>}
                    {item.state === 'ready' && <span className="st-label flex items-center gap-1"><Outcome item={item} s={settings[item.info.kind]} /></span>}
                  </span>
                  <Btn variant="ghost" icon size="sm" title={`Remove ${item.file.name}`} onClick={() => setItems((list) => list.filter((i) => i.id !== item.id))}><X className="w-3.5 h-3.5" /></Btn>
                </li>
              );
            })}
          </ul>
          <Btn size="sm" className="mt-2" onClick={more}><Plus className="w-3.5 h-3.5" /> Add files</Btn>
        </section>
        {kind && (
          <section aria-label="Settings" className="st-cv-set">
            {kinds.length > 1 && (
              <div className="flex gap-1 p-2" role="group" aria-label="Settings for">
                {kinds.map(([k, name]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setTab(k)} className="st-cv-tab">{name}</button>)}
              </div>
            )}
            <Settings key={kind} kind={kind} s={settings[kind]} set={change} />
          </section>
        )}
      </div>
    </Modal>
  );
}

export default function ConvertImportOpen() {
  const asked = useConvertImport((s) => s.asked);
  return asked ? <ConvertImportDialog asked={asked} onClose={() => useConvertImport.setState({ asked: null })} /> : null;
}
