/*
 * Opening a file's picture. Browsers have no ProRes decoder (most camera / After Effects .mov
 * files), so a WebAssembly one is fetched the first time such a file is opened.
 */
import { withLabel } from './colourLabel';

let prores = null;
function loadProres() {
  prores ||= import('@mediabunny/prores')
    .then((m) => m.registerProresDecoder())
    .catch((e) => {
      prores = null; // offline: try again with the next file
      throw e;
    });
  return prores;
}

/** The input's main video track (or null), with its decoder ready to use and its colours named (colourLabel.js). */
export async function openVideoTrack(input) {
  const track = await input.getPrimaryVideoTrack();
  if (track && (await track.getCodec()) === 'prores') await loadProres().catch((e) => console.warn('[studio] no ProRes decoder', e));
  return withLabel(track);
}

/** More than 8 bits per colour (HDR phones, cameras): much heavier to decode than its size suggests. */
export async function isDeepColor(track) {
  const codec = (await track.getCodecParameterString?.().catch(() => null)) || '';
  return /^(hvc1|hev1)\.[A-C]?[2-9]/.test(codec) || /^avc[13]\.(6e|7a|f4)/i.test(codec) || /^av01\.\d\.\d+[MH]\.1[02]/.test(codec) || /^vp09\.0[23]/.test(codec) || /^ap(4|c)/.test(codec);
}
