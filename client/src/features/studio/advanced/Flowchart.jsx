'use client';

/*
 * Composition flowchart (After Effects' Composition Flowchart): which compositions are inside which,
 * with the media they use. The final composition is on the right; click a composition to open it.
 */
import { useMemo, useState } from 'react';
import { AudioLines, Film, Image as ImageIcon, Layers2 } from 'lucide-react';
import { useStudio } from '../store';
import { Modal } from '../components/ui';
import { Switch } from '../components/inspector/controls';

const S = useStudio.getState;
const NW = 172, NH = 40, GX = 64, GY = 12;

/** { nodes: [{ id, kind, name, sub, depth, row }], links: [[from, to, times]] }. depth 0: the project. */
export function flowOf(doc, withMedia = true) {
  const nodes = new Map(), links = new Map();
  const media = new Map((doc.media || []).map((m) => [m.id, m]));
  const names = new Map((doc.comps || []).map((e) => [e.id, e.name]));
  const link = (a, b) => links.set(`${a}>${b}`, { from: a, to: b, n: (links.get(`${a}>${b}`)?.n || 0) + 1 });
  const visit = (id, holder, name, depth, trail) => {
    const known = nodes.get(id);
    if (known) {
      // used deeper than before: it and all it holds move along
      if (depth <= known.depth) return;
      known.depth = depth;
    } else nodes.set(id, { id, kind: 'comp', name, depth, sub: `${holder.clips.length} layer${holder.clips.length === 1 ? '' : 's'}` });
    const first = !known;
    for (const c of holder.clips) {
      if (c.kind === 'compound' && c.nested) {
        const to = c.compId || c.id;
        if (trail.includes(to)) continue;
        if (first) link(to, id);
        visit(to, c.nested, names.get(to) || c.name || 'Pre-comp', depth + 1, [...trail, to]);
      } else if (withMedia && c.mediaId && media.has(c.mediaId)) {
        const m = media.get(c.mediaId);
        if (first) link(m.id, id);
        const n = nodes.get(m.id);
        if (n) n.depth = Math.max(n.depth, depth + 1);
        else nodes.set(m.id, { id: m.id, kind: m.type, name: m.name, depth: depth + 1, sub: m.type });
      }
    }
  };
  visit('', doc, doc.name, 0, ['']);
  // compositions nobody uses yet
  for (const e of doc.comps || []) if (!nodes.has(e.id)) visit(e.id, e.nested, e.name, 1, [e.id]);
  const rows = [];
  const placed = new Set();
  const inputs = (id) => [...links.values()].filter((l) => l.to === id).map((l) => nodes.get(l.from));
  // each node next to the one that uses it
  const put = (n) => {
    if (placed.has(n.id)) return;
    placed.add(n.id);
    const min = rows[n.depth] ?? 0;
    n.row = min;
    rows[n.depth] = min + 1;
    for (const k of inputs(n.id)) put(k);
  };
  put(nodes.get(''));
  for (const n of nodes.values()) put(n);
  return { nodes: [...nodes.values()], links: [...links.values()] };
}

const ICONS = { comp: Layers2, video: Film, audio: AudioLines };

export function FlowchartDialog({ onClose }) {
  const doc = useStudio((s) => s.doc);
  const path = useStudio((s) => s.compPath);
  const [media, setMedia] = useState(true);
  const { nodes, links } = useMemo(() => flowOf(doc, media), [doc, media]);
  const deep = Math.max(...nodes.map((n) => n.depth)), tall = Math.max(...nodes.map((n) => n.row)) + 1;
  const at = (n) => [(deep - n.depth) * (NW + GX) + 8, n.row * (NH + GY) + 8];
  const by = new Map(nodes.map((n) => [n.id, n]));
  const w = (deep + 1) * (NW + GX) - GX + 16, h = tall * (NH + GY) - GY + 16;
  // the open composition: a path may go through clips, its last step names the composition
  const last = path[path.length - 1];
  const open = !path.length ? '' : by.has(last) ? last : findUse(doc.clips, last);
  return (
    <Modal title="Composition flowchart" onClose={onClose} width={Math.min(980, Math.max(460, w + 40))}
      footer={<><label className="ae-check"><Switch checked={media} onChange={setMedia} label="Show media files" /> Show media files</label><span className="flex-1" /><span className="cs-unit">Click a composition to open it</span></>}>
      <div className="ae-flow">
        <div style={{ position: 'relative', width: w, height: h }}>
          <svg width={w} height={h} className="ae-flow-lines" aria-hidden="true">
            {links.map((l) => {
              const [ax, ay] = at(by.get(l.from)), [bx, by2] = at(by.get(l.to));
              const x0 = ax + NW, y0 = ay + NH / 2, y1 = by2 + NH / 2, m = (x0 + bx) / 2;
              return (
                <g key={`${l.from}>${l.to}`}>
                  <path d={`M${x0},${y0} C${m},${y0} ${m},${y1} ${bx},${y1}`} />
                  {l.n > 1 && <text x={x0 + 8} y={y0 - 4}>×{l.n}</text>}
                </g>
              );
            })}
          </svg>
          {nodes.map((n) => {
            const [x, y] = at(n), Icon = ICONS[n.kind] || ImageIcon;
            return (
              <button key={n.id || 'root'} type="button" className="ae-flow-node" data-kind={n.kind === 'comp' ? 'comp' : 'media'} aria-current={n.kind === 'comp' && n.id === open ? 'true' : undefined}
                style={{ left: x, top: y, width: NW, height: NH }} disabled={n.kind !== 'comp'} title={n.name}
                onClick={() => {
                  S().setCompPath(n.id ? [n.id] : []);
                  onClose();
                }}>
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="ae-flow-text"><b>{n.name}</b><i>{n.id ? n.sub : `${n.sub} · final`}</i></span>
              </button>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

function findUse(clips, id) {
  for (const c of clips) {
    if (!c.nested) continue;
    if (c.id === id) return c.compId || c.id;
    const deeper = findUse(c.nested.clips, id);
    if (deeper) return deeper;
  }
  return null;
}
