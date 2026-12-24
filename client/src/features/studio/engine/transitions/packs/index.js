/* Every GPU transition by its id: how it is drawn, with the colour from the catalogue. */
import { GPU_TRANSITIONS } from '../../catalog';
import { cinema } from './cinema';
import { craft } from './craft';
import { digital } from './digital';
import { energy } from './energy';
import { liquid } from './liquid';
import { nature } from './nature';
import { particles } from './particles';
import { saas } from './saas';
import { space } from './space';
import { trend27 } from './trend27';

const COLORS = new Map(GPU_TRANSITIONS.map((t) => [t.id, t.color]));
export const DEFS = new Map([trend27, saas, liquid, particles, space, energy, cinema, digital, craft, nature].flat().map((d) => [d.id, { ...d, color: COLORS.get(d.id) }]));
