'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { addSounds } from '../../actions';
import { stopPreview } from '../../audio/previewSound';
import { useT } from '../../i18n';
import { InfoTip, Toggle } from '../ui';

const S = () => useStudio.getState();
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** A live input level bar for a mic stream while recording. */
export function MicLevel({ stream }) {
  const bar = useRef(null);
  useEffect(() => {
    if (!stream) return;
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(an);
    const data = new Uint8Array(an.fftSize);
    let raf;
    const tick = () => {
      an.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      if (bar.current) bar.current.style.width = `${Math.min(100, (peak / 128) * 160)}%`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      ctx.close();
    };
  }, [stream]);
  return (
    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--s-bg)' }}>
      <div ref={bar} className="h-full rounded-full" style={{ width: 0, background: 'linear-gradient(90deg, #30d158, #ffd60a 70%, #ff453a)', transition: 'width 60ms linear' }} />
    </div>
  );
}

/** Record a voiceover with the microphone, at the playhead. */
export function VoiceoverRecorder() {
  const t = useT();
  const [state, setState] = useState('idle'); // idle | countdown | recording | saving
  const [secs, setSecs] = useState(0);
  const [count, setCount] = useState(0);
  const [stream, setStream] = useState(null);
  const [withPicture, setWithPicture] = useState(true);
  const [countIn, setCountIn] = useState(true);
  const rec = useRef(null);
  const timers = useRef([]);
  const clearTimers = () => {
    timers.current.forEach((x) => clearInterval(x));
    timers.current = [];
  };
  useEffect(() => () => {
    clearTimers();
    rec.current?.stream.getTracks().forEach((x) => x.stop());
  }, []);

  const begin = (stream) => {
    const mr = new MediaRecorder(stream);
    const chunks = [];
    const startTime = S().time;
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      clearTimers();
      stream.getTracks().forEach((x) => x.stop());
      setStream(null);
      rec.current = null;
      if (!chunks.length) return setState('idle');
      setState('saving');
      try {
        const blob = new Blob(chunks, { type: mr.mimeType });
        const ctx = new OfflineAudioContext(2, 1, 48000);
        const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
        await addSounds([{ buffer, name: `Voiceover ${new Date().toLocaleTimeString()}`, role: 'voice', start: startTime }]);
        S().notify('Voiceover added to the timeline');
      } catch (e) {
        S().notify(`Could not save the recording: ${e.message}`, 'error');
      }
      setState('idle');
    };
    // a mic that disappears (unplugged, permission revoked) ends the take
    stream.getAudioTracks()[0]?.addEventListener('ended', () => mr.state !== 'inactive' && mr.stop());
    rec.current = { mr, stream, t0: Date.now(), startTime };
    mr.start(250);
    setState('recording');
    setSecs(0);
    timers.current.push(setInterval(() => rec.current && setSecs((Date.now() - rec.current.t0) / 1000), 250));
    if (withPicture) S().setPlaying(true);
  };

  const start = async () => {
    stopPreview();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      return S().notify(e.name === 'NotAllowedError' ? 'Microphone permission denied' : `Microphone unavailable: ${e.message}`, 'error');
    }
    setStream(stream);
    rec.current = { stream };
    if (!countIn) return begin(stream);
    setState('countdown');
    setCount(3);
    let n = 3;
    const iv = setInterval(() => {
      n -= 1;
      if (n > 0) return setCount(n);
      clearInterval(iv);
      timers.current = timers.current.filter((x) => x !== iv);
      begin(stream);
    }, 1000);
    timers.current.push(iv);
  };

  const stop = () => {
    clearTimers();
    if (withPicture) S().setPlaying(false);
    const r = rec.current;
    if (r?.mr && r.mr.state !== 'inactive') return r.mr.stop();
    // cancelled during the count-in
    r?.stream.getTracks().forEach((x) => x.stop());
    rec.current = null;
    setStream(null);
    setState('idle');
  };

  const live = state === 'recording' || state === 'countdown';
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-xl p-3 flex items-center gap-3" style={{ background: live ? 'rgba(255, 69, 58, 0.08)' : 'var(--s-raised)', border: `1px solid ${live ? 'rgba(255, 69, 58, 0.35)' : 'var(--s-line)'}` }}>
        <button
          type="button"
          className={`st-rec-btn ${live ? 'live' : ''}`}
          disabled={state === 'saving'}
          onClick={live ? stop : start}
          title={live ? 'Stop recording' : 'Record a voiceover'}
          aria-label={live ? 'Stop recording' : 'Record a voiceover'}
        >
          {state === 'saving' ? <Loader2 className="w-5 h-5 animate-spin" /> : live ? <Square className="w-4 h-4" fill="currentColor" /> : <Mic className="w-5 h-5" />}
        </button>
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-[12px] font-medium">
            {state === 'recording' && <span className="st-rec-dot" />}
            <span className="flex-1 truncate">
              {state === 'countdown' ? `Starting in ${count}…` : state === 'recording' ? 'Recording' : state === 'saving' ? 'Saving…' : t('Start recording')}
            </span>
            {state === 'recording' && <span className="font-mono tabular-nums" style={{ color: 'var(--s-danger)' }}>{mmss(secs)}</span>}
            {!live && <InfoTip>Placed at the playhead on a free audio track.</InfoTip>}
          </div>
          {live && <MicLevel stream={stream} />}
        </div>
      </div>
      <Toggle label="Play the video while recording" checked={withPicture} onChange={setWithPicture} />
      <Toggle label="3-second count-in" checked={countIn} onChange={setCountIn} />
    </div>
  );
}
