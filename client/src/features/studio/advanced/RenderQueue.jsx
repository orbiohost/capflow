'use client';

import { Download, Play, Plus, Square, Trash2 } from 'lucide-react';
import { useStudio } from '../store';
import { formatTime } from '../model';
import { Btn, Modal, Select } from '../components/ui';
import { RQ_FORMATS, RQ_SIZES, queueItemFor, runQueue, stopQueue, useRenderQueue } from './renderQueue';

const S = useStudio.getState;

/** The Render Queue as a dialog (Ctrl+M from the layer timeline). */
export function RenderQueue({ onClose }) {
  return (
    <Modal title="Render Queue" onClose={onClose} width={760} footer={<RenderQueueActions />}>
      <RenderQueueList />
    </Modal>
  );
}

/** The Render Queue docked as a panel (Advanced workspace, a tab beside the Timeline). */
export function RenderQueuePanel() {
  return (
    <div className="rq-panel">
      <div className="rq-panel-bar"><RenderQueueActions /></div>
      <div className="rq-panel-body"><RenderQueueList /></div>
    </div>
  );
}

function RenderQueueActions() {
  const { items, running, add, clearDone } = useRenderQueue();
  const queued = items.filter((x) => x.status === 'queued').length;
  const addCurrent = () => add(queueItemFor(S().doc, S().compPath));
  return (
    <>
      <Btn onClick={addCurrent}><Plus className="w-3.5 h-3.5" />Add current composition</Btn>
      {items.some((x) => x.status === 'done') && <Btn variant="ghost" onClick={clearDone}>Clear finished</Btn>}
      <span className="flex-1" />
      {running
        ? <Btn onClick={stopQueue}><Square className="w-3.5 h-3.5" />Stop</Btn>
        : <Btn variant="primary" disabled={!queued} onClick={runQueue}><Play className="w-3.5 h-3.5" />Render {queued || ''}</Btn>}
    </>
  );
}

function RenderQueueList() {
  const { items, update, remove } = useRenderQueue();
  const fps = useStudio((s) => s.doc.settings.fps || 30);
  return (
    <>
      {!items.length && (
        <p className="st-label" style={{ padding: '18px 4px' }}>
          Nothing queued. Add the composition you're in (Ctrl+M): its work area, or all of it. Add as many as you like, with different formats, then render them all.
        </p>
      )}
      <div className="rq-list">
        {items.map((it) => {
          const busy = it.status === 'rendering';
          return (
            <div key={it.id} className="rq-item" data-status={it.status}>
              <div className="rq-top">
                <span className="rq-name" title={it.name}>{it.name}</span>
                <span className="rq-range">{formatTime(it.from, fps)} → {formatTime(it.to, fps)}</span>
                <Select value={it.format} onChange={(v) => update(it.id, { format: v })} options={RQ_FORMATS.map(([v, l]) => [v, l])} label="" className="rq-sel" />
                <Select value={String(it.size)} onChange={(v) => update(it.id, { size: Number(v) })} options={RQ_SIZES.map((s) => [String(s), `${s}p`])} label="" className="rq-sel" />
                {!busy && <Btn icon size="sm" variant="ghost" title="Remove" onClick={() => remove(it.id)}><Trash2 className="w-3.5 h-3.5" /></Btn>}
              </div>
              <div className="rq-status">
                {it.status === 'queued' && <span>Queued</span>}
                {busy && <><div className="rq-bar"><span style={{ width: `${Math.round(it.progress * 100)}%` }} /></div><span>{it.note || `${Math.round(it.progress * 100)}%`}</span></>}
                {it.status === 'done' && <span className="rq-ok"><Download className="w-3 h-3 inline" /> Done{it.note ? ` · ${it.note}` : ''}</span>}
                {it.status === 'failed' && <span className="rq-err">{it.error}</span>}
                {it.status === 'failed' && <Btn size="sm" variant="ghost" onClick={() => update(it.id, { status: 'queued', error: null })}>Retry</Btn>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
