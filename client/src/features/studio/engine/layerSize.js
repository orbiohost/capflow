/* A layer's own size in project px, before its scale: what sourceRectAtTime() gives expressions. */
import { compFrame } from '@framity/shared/studio/comps';
import { frameSize, valueAt } from '../model';
import { drawnTextSize } from './draw';
import { textAt, textMoves } from './expressions';
import { drawnSize } from './layerMath';

let last = null; // the text measured last: an expression asks for the same one every frame

export function layerSize(c, lt, doc) {
  const { width: W, height: H } = doc?.settings ? frameSize(doc.settings) : { width: 1920, height: 1080 };
  const unit = H / 1080;
  if (c.kind === 'text') {
    const words = textMoves(c) ? textAt(c, lt) : null;
    const s = { ...c.text, ...(words == null ? {} : { content: words }), ...(c.keyframes?.['text.size']?.length ? { size: valueAt(c, 'text.size', lt) } : {}) };
    if (s.box && s.boxFit !== 'height') return { w: s.boxW * unit, h: s.boxH * unit };
    const key = JSON.stringify([s.content, s.font, s.weight, s.italic, s.size, s.letterSpacing, s.wordSpacing, s.lineHeight, s.uppercase, s.box, s.boxW, s.list, s.runs, s.axes, s.features, s.caps, s.kerning, s.path]);
    if (last?.key !== key) last = { key, ...drawnTextSize({ ...s, background: false }) };
    return { w: last.w * unit, h: last.h * unit };
  }
  if (c.kind === 'shape') return { w: valueAt(c, 'shape.w', lt) * unit, h: valueAt(c, 'shape.h', lt) * unit };
  if (c.kind === 'sticker') return { w: (c.sticker?.size || 220) * unit, h: (c.sticker?.size || 220) * unit };
  const inner = c.kind === 'compound' && compFrame(c.nested);
  if (inner) return { w: inner.w * W, h: inner.h * H };
  const { dw, dh } = drawnSize(c, (doc?.media || []).find((m) => m.id === c.mediaId), W, H);
  return { w: dw, h: dh };
}
