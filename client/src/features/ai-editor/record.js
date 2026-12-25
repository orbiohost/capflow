// The microphone: records up to a minute, tells how loud it is (the orb moves with it), and gives
// back a small WAV, which every speech service can read.
const RATE = 16_000;
const MAX_MS = 60_000;

function wavOf(samples) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([v], { type: 'audio/wav' });
}

/** Start listening. Resolves to { stop(): Promise<Blob>, cancel() }. onLevel(0..1), onEnd() when the minute is over. */
export async function startRecording({ onLevel, onEnd }) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can\'t use the microphone');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch((e) => {
    throw new Error(e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in the address bar, then try again.' : 'No microphone was found');
  });
  const ctx = new AudioContext(), meter = ctx.createAnalyser(), data = new Uint8Array(512), chunks = [];
  meter.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(meter);
  const rec = new MediaRecorder(stream);
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start();
  let raf = 0;
  const listen = () => {
    meter.getByteTimeDomainData(data);
    let sum = 0;
    for (const x of data) sum += ((x - 128) / 128) ** 2;
    onLevel?.(Math.min(1, Math.sqrt(sum / data.length) * 5));
    raf = requestAnimationFrame(listen);
  };
  listen();
  const timer = setTimeout(() => onEnd?.(), MAX_MS);
  const close = () => { clearTimeout(timer); cancelAnimationFrame(raf); stream.getTracks().forEach((t) => t.stop()); onLevel?.(0); };
  return {
    cancel() { rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); close(); ctx.close(); },
    stop: () => new Promise((resolve, reject) => {
      rec.onstop = async () => {
        close();
        try {
          const whole = await ctx.decodeAudioData(await new Blob(chunks, { type: rec.mimeType }).arrayBuffer());
          const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(whole.duration * RATE)), RATE), src = off.createBufferSource();
          src.buffer = whole;
          src.connect(off.destination);
          src.start();
          resolve(wavOf((await off.startRendering()).getChannelData(0)));
        } catch { reject(new Error('Nothing was recorded')); } finally { ctx.close(); }
      };
      rec.stop();
    }),
  };
}
