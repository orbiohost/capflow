'use client';

/*
 * Interpret Footage: how a file is read, wherever it is used. Image sequences: frame rate and loops;
 * pictures, GIFs and sequences: how see-through edges were saved; videos: frame rate and loops, which
 * make a copy of the file with other times (conform.js) that takes its place.
 */
import { useState } from 'react';
import { create } from 'zustand';
import { PROFILES, canSetAlpha, canSetProfile, setFootage } from '@framity/shared/studio/footage';
import { eachClipList } from '@framity/shared/studio/comps';
import { importFile, getBlob } from '../media';
import { exactFps, formatTime, fpsLabel } from '../model';
import { useStudio } from '../store';
import { Btn, Dropdown, Modal } from './ui';

const useOpen = create(() => ({ id: null }));
export const openFootage = (mediaId) => useOpen.setState({ id: mediaId });
export const canInterpret = (m) => m.type === 'video' || canSetAlpha(m);

export function FootageHost() {
  const id = useOpen((s) => s.id);
  const media = useStudio((s) => (id ? s.doc?.media.find((m) => m.id === id) : null));
  return media ? <FootageDialog key={id} media={media} onClose={() => useOpen.setState({ id: null })} /> : null;
}

/** Put a video at another rate, or loop it. The clips that use it play the new file; the original stays. */
export async function interpretVideo(media, { fps, loop }) {
  const S = () => useStudio.getState();
  const { of, fps: own } = media.interpret || { of: media.id, fps: media.fps || 30 };
  const source = S().doc.media.find((m) => m.id === of) || media;
  const swap = (d, to) => eachClipList(d, (clips) => clips.forEach((c) => c.mediaId === media.id && (c.mediaId = to)));
  if (fps === own && loop === 1) return S().commit((d) => swap(d, source.id));
  const id = `footage_${Date.now()}`;
  S().addTask({ id, label: `Changing “${source.name}”`, progress: 0 });
  try {
    const { conformVideo } = await import('../conform');
    const blob = await conformVideo(await getBlob(source.id), { stretch: own / fps, loop, onProgress: (p) => S().updateTask(id, { progress: p }) });
    const ext = /webm/.test(blob.type) ? 'webm' : /matroska/.test(blob.type) ? 'mkv' : 'mp4';
    const label = [fps !== own && `${fpsLabel(fps)} fps`, loop > 1 && `×${loop}`].filter(Boolean).join(', ');
    const entry = await importFile(new File([blob], `${source.name.replace(/\.\w+$/, '')} (${label}).${ext}`, { type: blob.type }), source.folder || '');
    // (the rate is what was asked for, not a measurement of it)
    Object.assign(entry, { fps, interpret: { of: source.id, fps: own, loop } });
    S().commit((d) => { d.media.push(entry); swap(d, entry.id); });
    return entry;
  } finally {
    S().removeTask(id);
  }
}

function FootageDialog({ media, onClose }) {
  const S = useStudio.getState;
  const timed = media.type === 'video' || !!media.seq;
  const [fps, setFps] = useState(fpsLabel(media.seq?.fps || media.fps || 30));
  const [loop, setLoop] = useState(String(media.seq?.loop || media.interpret?.loop || 1));
  const [alpha, setAlpha] = useState(!media.alphaMode ? 'straight' : media.alphaMode === 'ignore' ? 'ignore' : 'matte');
  const [matte, setMatte] = useState(media.alphaMode?.matte || '#000000');
  const rate = Number(String(fps).replace(',', '.')), times = Math.round(Number(loop));
  const bad = timed && (!(rate >= 1 && rate <= 120) ? 'A rate from 1 to 120' : !(times >= 1 && times <= 1000) ? 'Loops from 1 to 1000' : null);
  const [profile, setProfile] = useState(media.profile || '');
  const exact = exactFps(rate);
  const own = media.interpret?.fps || media.fps || 30;
  const base = media.interpret ? (S().doc.media.find((m) => m.id === media.interpret.of)?.duration ?? media.duration) : media.duration;
  const length = media.seq ? (media.seq.count / exact) * times : (base * own * times) / exact;
  const save = () => {
    onClose();
    if (canSetProfile(media) && profile !== (media.profile || '')) S().commit((d) => setFootage(d.media.find((m) => m.id === media.id), { profile }));
    if (media.type === 'video') {
      if (exact === (media.fps || 30) && times === (media.interpret?.loop || 1)) return;
      return void interpretVideo(media, { fps: exact, loop: times }).catch((e) => S().notify(e.message, 'error'));
    }
    S().commit((d) => setFootage(d.media.find((m) => m.id === media.id), { ...(timed ? { fps: exact, loop: times } : {}), ...(canSetAlpha(media) ? { alpha: alpha === 'matte' ? { matte } : alpha } : {}) }));
  };
  return (
    <Modal title="Interpret footage" onClose={onClose} width={440}
      footer={<><span className="flex-1" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={!!bad} onClick={save}>Apply</Btn></>}>
      <div className="pc">
        <p className="pc-note truncate">{media.name}</p>
        {timed && (
          <>
            <div className="pc-row"><span className="pc-row-label">Frame rate</span>
              <label className="pc-px"><input inputMode="decimal" aria-label="Frames per second" value={fps} onChange={(e) => setFps(e.target.value)} /><em>fps</em></label>
              {media.type === 'video' && <span className="pc-hint">recorded at {fpsLabel(own)}</span>}</div>
            <div className="pc-row"><span className="pc-row-label">Loop</span>
              <label className="pc-px"><input inputMode="numeric" aria-label="Times to play" value={loop} onChange={(e) => setLoop(e.target.value)} /><em>times</em></label></div>
            <p className={bad ? 'pc-err' : 'pc-note'}>{bad || `Lasts ${formatTime(length, exact)}.${media.type === 'video' ? ' The frames are kept as they are; sound keeps its own speed.' : media.seq?.missing ? ` ${media.seq.missing} missing pictures hold the one before.` : ''}`}</p>
          </>
        )}
        {canSetProfile(media) && (
          <div className="pc-row"><span className="pc-row-label">Camera profile</span>
            <Dropdown value={profile} onChange={setProfile} searchable={false} ariaLabel="Camera profile" options={[['', 'Ordinary colour'], ...PROFILES]} />
          </div>
        )}
        {canSetAlpha(media) && (
          <div className="pc-row"><span className="pc-row-label">Alpha</span>
            <Dropdown value={alpha} onChange={setAlpha} searchable={false} ariaLabel="Alpha"
              options={[['straight', 'Straight (usual)'], ['matte', 'Mixed with a colour'], ['ignore', 'Ignore (solid)']]} />
            {alpha === 'matte' && <input type="color" aria-label="Colour the edges are mixed with" value={matte} onChange={(e) => setMatte(e.target.value)} />}
          </div>
        )}
      </div>
    </Modal>
  );
}
