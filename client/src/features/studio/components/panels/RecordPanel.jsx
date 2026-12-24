'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Circle, Mic, Monitor, MonitorPlay, Pause, Play, Square, Video, VideoOff } from 'lucide-react';
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from 'mediabunny';
import { useOpenStudio as useStudio } from '../../store';
import { addMedia, importFiles } from '../../actions';
import * as ops from '../../ops';
import { useT } from '../../i18n';
import { Dropdown, InfoTip, Toggle } from '../ui';
import { MicLevel } from '../sound/Recorder';

const S = () => useStudio.getState();

/** MediaRecorder WebM files have no duration or index; rewrap as MP4 so the editor can seek them. */
async function toSeekable(blob, name) {
  try {
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const conv = await Conversion.init({ input, output, video: { codec: 'avc', bitrate: 6_000_000, keyFrameInterval: 1 }, audio: { codec: 'aac', bitrate: 160_000 } });
    if (!conv.isValid) throw new Error('not convertible');
    await conv.execute();
    return new File([output.target.buffer], `${name}.mp4`, { type: 'video/mp4' });
  } catch {
    return new File([blob], `${name}.webm`, { type: blob.type || 'video/webm' });
  }
}

function record(stream) {
  const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((resolve) => (rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType }))));
  rec.start(500);
  return { rec, done };
}

const stopStream = (s) => s?.getTracks().forEach((x) => x.stop());
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// settings that should survive closing the panel
const PREFS_KEY = 'capflow.studio.recordPrefs';
function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
  } catch {
    return {};
  }
}
function savePrefs(p) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {}
}

const SOURCES = [
  ['screen', 'Screen', Monitor],
  ['webcam', 'Camera', Video],
  ['both', 'Screen + cam', MonitorPlay],
];
const QUALITY = { '720': { width: 1280, height: 720 }, '1080': { width: 1920, height: 1080 } };
// where the camera bubble sits over a screen recording
const CORNERS = {
  br: { x: 0.68, y: 0.64 },
  bl: { x: 0.02, y: 0.64 },
  tr: { x: 0.68, y: 0.04 },
  tl: { x: 0.02, y: 0.04 },
};

/** Cameras and microphones, refreshed when devices are plugged in or permission is granted. */
function useDevices() {
  const [devices, setDevices] = useState({ cams: [], mics: [], labelled: false });
  const refresh = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const all = await navigator.mediaDevices.enumerateDevices();
    const name = (d, i, kind) => d.label || `${kind} ${i + 1}`;
    const cams = all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, label: name(d, i, 'Camera') }));
    const mics = all.filter((d) => d.kind === 'audioinput').map((d, i) => ({ id: d.deviceId, label: name(d, i, 'Microphone') }));
    setDevices({ cams, mics, labelled: all.some((d) => d.label) });
  }, []);
  useEffect(() => {
    refresh();
    navigator.mediaDevices?.addEventListener('devicechange', refresh);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', refresh);
  }, [refresh]);
  return [devices, refresh];
}

function Field({ label, children }) {
  return (
    <label className="st-rec-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function DeviceSelect({ value, onChange, devices, none }) {
  return (
    <Dropdown
      className="w-full"
      value={value || ''}
      onChange={onChange}
      placeholder={devices.length ? 'Choose a device' : 'No device found'}
      options={[...(none ? [['off', none]] : []), ...devices.map((d) => [d.id, d.label])]}
    />
  );
}

export function RecordPanel() {
  const t = useT();
  const saved = useRef(loadPrefs()).current;
  const [mode, setMode] = useState(saved.mode || 'screen');
  const [camId, setCamId] = useState(saved.camId || '');
  const [micId, setMicId] = useState(saved.micId || '');
  const [quality, setQuality] = useState(saved.quality || '720');
  const [systemAudio, setSystemAudio] = useState(saved.systemAudio ?? true);
  const [corner, setCorner] = useState(saved.corner || 'br');
  const [countIn, setCountIn] = useState(saved.countIn ?? true);
  const [state, setState] = useState('idle'); // idle | countdown | recording | paused | saving
  const [count, setCount] = useState(0);
  const [secs, setSecs] = useState(0);
  const [preview, setPreview] = useState(null); // { cam, mic } streams while testing devices
  const [live, setLive] = useState(null); // { main, cam, mic } streams while recording
  const [devices, refreshDevices] = useDevices();
  const session = useRef(null);
  const mainRef = useRef(null);
  const camRef = useRef(null);

  const useCam = mode !== 'screen';
  const useScreen = mode !== 'webcam';
  const micOn = micId !== 'off';

  useEffect(() => {
    savePrefs({ mode, camId, micId, quality, systemAudio, corner, countIn });
  }, [mode, camId, micId, quality, systemAudio, corner, countIn]);

  // fall back to the first device when the saved one is gone
  useEffect(() => {
    if (devices.cams.length && !devices.cams.some((d) => d.id === camId)) setCamId(devices.cams[0].id);
    if (micId !== 'off' && devices.mics.length && !devices.mics.some((d) => d.id === micId)) setMicId(devices.mics[0].id);
  }, [devices, camId, micId]);

  const camConstraints = () => ({ ...(camId ? { deviceId: { exact: camId } } : {}), ...QUALITY[quality] });
  const micConstraints = () => ({ ...(micId && micId !== 'off' ? { deviceId: { exact: micId } } : {}), echoCancellation: true, noiseSuppression: true });

  const stopPreview = useCallback(() => {
    setPreview((p) => {
      stopStream(p?.cam);
      stopStream(p?.mic);
      return null;
    });
  }, []);

  const startPreview = async () => {
    try {
      const cam = useCam ? await navigator.mediaDevices.getUserMedia({ video: camConstraints(), audio: false }) : null;
      const mic = micOn ? await navigator.mediaDevices.getUserMedia({ audio: micConstraints() }) : null;
      setPreview({ cam, mic });
      refreshDevices(); // names appear once access is granted
    } catch (e) {
      S().notify(e.name === 'NotAllowedError' ? 'Camera / microphone access was blocked' : `Could not open the device: ${e.message}`, 'error');
    }
  };

  // changing a device while testing restarts the test with the new one
  const previewOn = !!preview;
  useEffect(() => {
    if (!previewOn) return;
    stopPreview();
    startPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camId, micId, quality, mode]);

  useEffect(() => () => {
    stopPreview();
    session.current?.streams.forEach(stopStream);
  }, [stopPreview]);

  // attach whatever is live to the preview <video>s
  useEffect(() => {
    const main = live ? live.main : preview?.cam || null;
    const pip = live ? live.cam : null;
    if (mainRef.current && mainRef.current.srcObject !== main) mainRef.current.srcObject = main;
    if (camRef.current && camRef.current.srcObject !== pip) camRef.current.srcObject = pip;
  }, [live, preview]);

  const begin = async () => {
    stopPreview();
    const streams = [];
    try {
      let screen = null, cam = null, mic = null;
      if (useScreen) {
        screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: systemAudio });
        streams.push(screen);
      }
      if (useCam) {
        cam = await navigator.mediaDevices.getUserMedia({ video: camConstraints(), audio: false });
        streams.push(cam);
      }
      if (micOn) {
        mic = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
        streams.push(mic);
      }
      // the microphone goes with the main recording (the screen, or the camera on its own)
      const main = new MediaStream([...(screen || cam).getVideoTracks(), ...(screen?.getAudioTracks() || []), ...(mic?.getAudioTracks() || [])]);
      session.current = { streams, main, cam: screen && cam ? cam : null, at: S().time, mode, corner };
      setLive({ main: screen || cam, cam: screen && cam ? cam : null, mic });
      // stopping the share from the browser's own bar ends the recording too
      (screen || cam).getVideoTracks()[0].addEventListener('ended', () => stop());
      if (countIn) {
        setState('countdown');
        for (let n = 3; n > 0; n--) {
          setCount(n);
          await new Promise((r) => setTimeout(r, 1000));
          if (!session.current) return; // cancelled
        }
      }
      startRecorders();
    } catch (e) {
      streams.forEach(stopStream);
      session.current = null;
      setLive(null);
      setState('idle');
      if (e.name === 'NotAllowedError') S().notify('Permission denied for screen / camera / microphone', 'error');
      else S().notify(`Recording failed: ${e.message}`, 'error');
    }
  };

  const startRecorders = () => {
    const sess = session.current;
    if (!sess) return;
    sess.recs = [record(sess.main)];
    if (sess.cam) sess.recs.push(record(new MediaStream(sess.cam.getVideoTracks())));
    sess.elapsed = 0;
    sess.t0 = Date.now();
    setSecs(0);
    setState('recording');
    sess.timer = setInterval(() => {
      if (!session.current?.t0) return;
      setSecs(session.current.elapsed + (Date.now() - session.current.t0) / 1000);
    }, 250);
  };

  const togglePause = () => {
    const sess = session.current;
    if (!sess?.recs) return;
    if (state === 'recording') {
      sess.recs.forEach((r) => r.rec.state === 'recording' && r.rec.pause());
      sess.elapsed += (Date.now() - sess.t0) / 1000;
      sess.t0 = null;
      setState('paused');
    } else {
      sess.recs.forEach((r) => r.rec.state === 'paused' && r.rec.resume());
      sess.t0 = Date.now();
      setState('recording');
    }
  };

  const stop = async () => {
    const sess = session.current;
    if (!sess) return;
    session.current = null;
    clearInterval(sess.timer);
    setLive(null);
    if (!sess.recs) {
      // cancelled during the count-in
      sess.streams.forEach(stopStream);
      return setState('idle');
    }
    sess.recs.forEach((r) => r.rec.state !== 'inactive' && r.rec.stop());
    setState('saving');
    try {
      const blobs = await Promise.all(sess.recs.map((r) => r.done));
      sess.streams.forEach(stopStream);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const names = sess.mode === 'webcam' ? ['Camera'] : sess.mode === 'screen' ? ['Screen'] : ['Screen', 'Camera'];
      const files = await Promise.all(blobs.map((b, i) => toSeekable(b, `${names[i]} ${stamp}`)));
      const added = await importFiles(files, 'Recordings');
      if (added[0]) addMedia(added[0], { start: sess.at });
      if (added[1]) {
        // camera as a round picture-in-picture over the screen recording
        const trackId = S().commit((d) => ops.trackWithRoom(d, 'video', sess.at, sess.at + (added[1].duration || 5)).id);
        addMedia(added[1], { start: sess.at, trackId, fields: { box: { ...CORNERS[sess.corner], w: 0.3, h: 0.32 }, fit: 'cover', mask: { type: 'ellipse', x: 0, y: 0, w: 0.56, h: 1, rotation: 0, feather: 0.01, invert: false, strokes: [] } } });
      }
      S().notify('Recording added to the timeline');
    } catch (e) {
      S().notify(`Could not save the recording: ${e.message}`, 'error');
    }
    setState('idle');
  };

  const busy = state !== 'idle';
  const showVideo = !!live?.main || !!preview?.cam;

  return (
    <div className="st-scroll h-full">
      <div className="st-section">
        <div className="st-seg w-full !flex" role="tablist" aria-label="What to record">
          {SOURCES.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-pressed={mode === id} disabled={busy} className="flex-1 !h-8 !text-[12px] inline-flex items-center justify-center gap-1.5" onClick={() => setMode(id)}>
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
        </div>

        <div className="st-rec-stage">
          <video ref={mainRef} autoPlay muted playsInline style={{ display: showVideo ? 'block' : 'none', transform: !live && preview?.cam ? 'scaleX(-1)' : undefined }} />
          {live?.cam && <video ref={camRef} autoPlay muted playsInline className={`st-rec-pip ${corner}`} />}
          {!showVideo && (
            <div className="st-rec-empty">
              {useCam ? <VideoOff className="w-5 h-5" /> : <Monitor className="w-5 h-5" />}
              <span>{useCam ? 'Camera preview is off' : 'You choose a screen, window or tab when you start'}</span>
              {useCam ? (
                <button type="button" className="st-btn sm" onClick={startPreview}><Camera className="w-3.5 h-3.5" />Test camera</button>
              ) : micOn && !preview ? (
                <button type="button" className="st-btn sm" onClick={startPreview}><Mic className="w-3.5 h-3.5" />Test microphone</button>
              ) : null}
            </div>
          )}
          {state === 'countdown' && <div className="st-rec-count">{count}</div>}
          {(state === 'recording' || state === 'paused') && (
            <div className={`st-rec-badge ${state}`}>
              <span className="st-rec-dot" />
              {state === 'paused' ? 'Paused' : 'REC'} {mmss(secs)}
            </div>
          )}
          {preview && !live && (
            <button type="button" className="st-rec-stop-test" onClick={stopPreview}>Stop test</button>
          )}
        </div>
        {(preview?.mic || live?.mic) && (
          <div className="mt-2">
            <MicLevel stream={live?.mic || preview.mic} />
          </div>
        )}
      </div>

      <div className="st-section flex flex-col gap-2.5">
        {useCam && (
          <>
            <Field label="Camera">
              <DeviceSelect value={camId} onChange={setCamId} devices={devices.cams} />
            </Field>
            <Field label="Quality">
              <div className="st-seg w-full !flex">
                {[['720', '720p'], ['1080', '1080p']].map(([id, l]) => (
                  <button key={id} type="button" aria-pressed={quality === id} disabled={busy} className="flex-1 !h-7 !text-[12px]" onClick={() => setQuality(id)}>{l}</button>
                ))}
              </div>
            </Field>
          </>
        )}
        <Field label="Microphone">
          <DeviceSelect value={micId} onChange={setMicId} devices={devices.mics} none="No microphone" />
        </Field>
        {!devices.labelled && (devices.cams.length > 0 || devices.mics.length > 0) && (
          <button type="button" className="st-rec-link" onClick={startPreview}>Show device names (asks for access)</button>
        )}
        {useScreen && <Toggle label="Record system / tab audio" checked={systemAudio} onChange={setSystemAudio} />}
        {mode === 'both' && (
          <Field label="Camera position">
            <div className="st-rec-corners" role="radiogroup" aria-label="Camera position">
              {Object.keys(CORNERS).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={corner === k} title={{ br: 'Bottom right', bl: 'Bottom left', tr: 'Top right', tl: 'Top left' }[k]} onClick={() => setCorner(k)}>
                  <span className={k} />
                </button>
              ))}
            </div>
          </Field>
        )}
        <Toggle label="3-second countdown" checked={countIn} onChange={setCountIn} />
      </div>

      <div className="st-section">
        {state === 'recording' || state === 'paused' ? (
          <div className="flex gap-1.5">
            <button type="button" className="st-btn flex-1 !h-9" onClick={togglePause}>
              {state === 'paused' ? <><Play className="w-3.5 h-3.5" fill="currentColor" />Resume</> : <><Pause className="w-3.5 h-3.5" fill="currentColor" />Pause</>}
            </button>
            <button type="button" className="st-btn record live flex-1 !h-9" onClick={stop}>
              <Square className="w-3.5 h-3.5" fill="currentColor" />Stop
            </button>
          </div>
        ) : state === 'countdown' ? (
          <button type="button" className="st-btn w-full !h-9" onClick={stop}>Cancel</button>
        ) : (
          <div className="flex items-center gap-1.5">
            <button type="button" className="st-btn record flex-1 !h-9" disabled={state === 'saving'} onClick={begin}>
              <Circle className="w-3.5 h-3.5" fill="currentColor" />{state === 'saving' ? 'Saving…' : t('Start recording')}
            </button>
            <InfoTip>Saved to Media › Recordings and placed at the playhead.</InfoTip>
          </div>
        )}
      </div>
    </div>
  );
}
