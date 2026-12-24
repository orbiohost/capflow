'use client';

/*
 * Phones: how the preview looks and plays. Guides, zoom, playback quality, saving a frame: what the
 * desktop viewer has in its bar under the picture. Nothing here changes the exported video.
 */
import { useEffect, useState } from 'react';
import { Camera, StepBack, StepForward } from 'lucide-react';
import { useStudio } from '../store';
import { setAspect } from '../model';
import { playback, saveFrame, setProxies } from '../actions';
import { SOCIAL_GUIDES, activeGuide, guideFits, moveInsideGuide, setSocialGuide } from '../socialGuide';
import { THIRD } from '../components/Preview';
import { Switch } from '../components/inspector/controls';
import { engineSetting, gpuStatus, onGpuChange, pickEngine } from '../engine/gpu/device';
import { useT } from '../i18n';
import { Sheet } from './Sheet';

const S = useStudio.getState;

function Chips({ label, value, options, onPick }) {
  return (
    <div className="m-chips" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={String(v)} type="button" className="m-chip" aria-pressed={value === v} onClick={() => onPick(v)}>{l}</button>)}
    </div>
  );
}

function Toggle({ label, hint, on, onChange }) {
  return (
    <div className="m-row">
      <span><b>{label}</b>{hint && <small>{hint}</small>}</span>
      <Switch label={label} checked={!!on} onChange={onChange} />
    </div>
  );
}

/** What draws effects and transitions on this phone, and why. */
function EngineChoice() {
  const t = useT();
  const [, again] = useState(0);
  useEffect(() => onGpuChange(() => again((n) => n + 1)), []);
  const { on, reason } = gpuStatus();
  return (
    <>
      <h4>{t('Graphics engine')}</h4>
      <Chips label={t('Graphics engine')} value={engineSetting()} options={[['auto', t('Auto')], ['webgpu', 'WebGPU'], ['webgl', 'WebGL']]} onPick={(v) => { pickEngine(v); again((n) => n + 1); }} />
      <p>{t('Now')}: {on ? 'WebGPU' : 'WebGL'}{!on && reason ? ` (${reason})` : ''}</p>
    </>
  );
}

export function ViewSheet({ onClose, initial }) {
  const t = useT();
  const prefs = useStudio((s) => s.prefs);
  const guide = useStudio((s) => activeGuide(s.doc));
  const fits = useStudio((s) => guideFits(s.doc.settings));
  const pref = (k) => (v) => S().setPref(k, v);
  return (
    <Sheet title={t('View')} onClose={onClose} initial={initial}>
      <div className="st-scroll m-view">
        <h4>{t('Social media guide')}</h4>
        {fits ? (
          <Chips label={t('Social media guide')} value={guide?.id || null} options={[[null, t('None')], ...SOCIAL_GUIDES.map((g) => [g.id, g.name])]} onPick={setSocialGuide} />
        ) : (
          <p>{t('Guides are for 9:16 videos.')} <button type="button" className="m-link" onClick={() => S().commit((d) => { setAspect(d.settings, '9:16'); })}>{t('Change this video to 9:16')}</button></p>
        )}
        {guide && <button type="button" className="m-chip" onClick={moveInsideGuide}>{t('Move covered text inside')}</button>}
        <Toggle label={t('Safe area')} on={prefs.safeArea} onChange={pref('safeArea')} />
        <Toggle label={t('Grid')} on={prefs.grid} onChange={pref('grid')} />
        <Toggle label={t('Transparency grid')} on={prefs.transparencyGrid} onChange={pref('transparencyGrid')} />

        <h4>{t('Zoom')}</h4>
        <Chips label={t('Zoom')} value={prefs.viewerZoom} options={[['fit', t('Fit')], [0.25, '25%'], [0.5, '50%'], [1, '100%'], [2, '200%']]} onPick={pref('viewerZoom')} />
        <h4>{t('Backdrop')}</h4>
        <Chips label={t('Backdrop')} value={prefs.viewerBg || 'dark'} options={[['dark', t('Dark')], ['black', t('Black')], ['grey', t('Grey')]]} onPick={pref('viewerBg')} />

        <h4>{t('Playback quality')}</h4>
        <Chips label={t('Playback quality')} value={prefs.quality || 'auto'} options={[['auto', t('Auto')], [1, t('Full')], [0.5, '1/2'], [THIRD, '1/3'], [0.25, '1/4']]} onPick={pref('quality')} />
        <h4>{t('Playback frame rate')}</h4>
        <Chips label={t('Playback frame rate')} value={prefs.previewFps ?? 'auto'} options={[['auto', t('Auto')], ['project', t('Project')], ['smooth', t('Smooth')]]} onPick={pref('previewFps')} />
        <Toggle label={t('Loop')} on={prefs.loop} onChange={pref('loop')} />

        <h4>{t('Proxy')}</h4>
        <Chips label={t('Proxy')} value={prefs.proxies} options={[['auto', t('Auto')], [true, t('On')], [false, t('Off')]]} onPick={setProxies} />
        <p>{t('Plays light copies of your videos. The export uses the originals.')}</p>

        <EngineChoice />

        <h4>{t('Frame')}</h4>
        <div className="m-chips">
          <button type="button" className="m-chip" onClick={() => playback.step(-1)}><StepBack className="w-4 h-4" />{t('Back')}</button>
          <button type="button" className="m-chip" onClick={() => playback.step(1)}>{t('Forward')}<StepForward className="w-4 h-4" /></button>
          <button type="button" className="m-chip" onClick={() => saveFrame('image/png')}><Camera className="w-4 h-4" />{t('Save PNG')}</button>
          <button type="button" className="m-chip" onClick={() => saveFrame('image/jpeg')}>{t('Save JPG')}</button>
        </div>
      </div>
    </Sheet>
  );
}
