'use client';

/*
 * The portrait phone editor's one control row, between the preview and the timeline:
 * time / total · previous cut, play, next cut · keyframe, undo, redo.
 * And the buttons that lie over the corners of the preview: Render, View and full screen on the right, the
 * keyframe steps and ease on the left while the selected clip has keyframes.
 */
import { Eye, Maximize, Pause, Play, Redo2, SkipBack, SkipForward, Undo2 } from 'lucide-react';
import { useOpenStudio as useStudio, useShownTime } from '../store';
import { edit, playback } from '../actions';
import { formatUnit, projectDuration } from '../model';
import { PhoneKeys } from '../components/ClipKeys';
import { RenderButton } from '../components/CacheSettings';
import { useT } from '../i18n';

const S = useStudio.getState;
const ICON = 'w-[18px] h-[18px]';

export function PhoneControls() {
  const t = useT();
  const playing = useStudio((s) => s.playing);
  const canUndo = useStudio((s) => s.past.length > 0);
  const canRedo = useStudio((s) => s.future.length > 0);
  return (
    <div className="m-ctl">
      <Time />
      <div className="m-ctl-mid">
        <button type="button" className="m-ctl-btn" aria-label={t('Previous cut')} onClick={playback.prevEdit}><SkipBack className={ICON} fill="currentColor" /></button>
        <button type="button" className="m-ctl-btn m-ctl-play" aria-label={playing ? t('Pause') : t('Play')} onClick={playback.toggle}>
          {playing ? <Pause className="w-6 h-6" fill="currentColor" /> : <Play className="w-6 h-6" fill="currentColor" />}
        </button>
        <button type="button" className="m-ctl-btn" aria-label={t('Next cut')} onClick={playback.nextEdit}><SkipForward className={ICON} fill="currentColor" /></button>
      </div>
      <div className="m-ctl-end">
        <PhoneKeys only="toggle" />
        <button type="button" className="m-ctl-btn" aria-label={t('Undo')} disabled={!canUndo} onClick={edit.undo}><Undo2 className={ICON} /></button>
        <button type="button" className="m-ctl-btn" aria-label={t('Redo')} disabled={!canRedo} onClick={edit.redo}><Redo2 className={ICON} /></button>
      </div>
    </div>
  );
}

/** Where the playhead is, and how long the edit is. Tap: timecode or frame numbers. */
function Time() {
  const fps = useStudio((s) => s.doc.settings.fps);
  const unit = useStudio((s) => s.prefs.timeUnit);
  const now = useShownTime((v) => (unit === 'frames' ? formatUnit(v, fps, unit) : clock(v)));
  const total = useStudio((s) => (unit === 'frames' ? formatUnit(projectDuration(s.doc), fps, unit) : clock(projectDuration(s.doc))));
  return (
    <button type="button" className="m-ctl-time" aria-label={`${now} of ${total}`} onClick={() => S().setPref('timeUnit', unit === 'frames' ? 'time' : 'frames')}>
      <b>{now}</b><span>/{total}</span>
    </button>
  );
}

/** 0:02.4 */
function clock(v) {
  const d = Math.floor(Math.max(0, v || 0) * 10 + 1e-4);
  return `${Math.floor(d / 600)}:${String(Math.floor(d / 10) % 60).padStart(2, '0')}.${d % 10}`;
}

export function PreviewCorners({ onView }) {
  const t = useT();
  return (
    <>
      <div className="m-corner l"><PhoneKeys only="steps" /></div>
      <div className="m-corner r">
        <RenderButton className="m-corner-btn flex-col" icon={ICON} />
        <button type="button" className="m-corner-btn" aria-label={t('View: guides, quality, zoom')} onClick={onView}><Eye className={ICON} /></button>
        <button type="button" className="m-corner-btn" aria-label={t('Fullscreen')} onClick={() => window.dispatchEvent(new Event('studio:fullscreen'))}><Maximize className={ICON} /></button>
      </div>
    </>
  );
}
