'use client';

/*
 * Compositions in the Media panel, as in After Effects' Project panel: they sit among the media,
 * with the same search, folders, sorting and views. Double-click opens one; + or a drag puts it on
 * the timeline (every copy stays linked); the menu renames, copies and deletes.
 */
import { memo } from 'react';
import { FolderOpen, Layers2, MoreVertical, Plus } from 'lucide-react';
import { openCompId, useOpenStudio as useStudio, useStudio as useProject } from '../../store';
import { edit } from '../../actions';
import { formatTime } from '../../model';
import { compDuration, compOf } from '@framity/shared/studio/comps';
import { openMenu } from '../ui';
import { COMP_MIME, LABEL_COLORS } from '../timeline/shared';
import { useCompThumb } from './compThumb';

const S = useStudio.getState;
const change = (id, changes) => useProject.getState().commit((d) => void Object.assign(compOf(d, id), changes));

/** Library entries in the shape the Media panel sorts and filters. */
export const compItems = (comps) => (comps || []).map((e) => ({
  comp: e, id: e.id, type: 'comp', name: e.name, folder: e.folder || '', label: e.label, createdAt: e.createdAt || 0, size: 0, duration: compDuration(e.nested),
}));

/** Select the first clip of the open timeline that plays this composition, and go there. */
function reveal(id) {
  const c = S().doc.clips.find((x) => x.compId === id);
  if (!c) return S().notify('The open timeline doesn’t use this composition');
  S().select([c.id]);
  S().setTime(c.start);
}

function compMenu(e, item, uses) {
  const folders = S().doc.folders || [];
  e.preventDefault();
  openMenu(e, [
    { label: 'Open', shortcut: 'Double-click', onClick: () => edit.openComp(item.id) },
    { label: 'Add to timeline', onClick: () => edit.addComp(item.id) },
    { label: 'Rename…', onClick: () => edit.renameComp(item.id) },
    { label: 'Duplicate (a separate copy)', onClick: () => edit.duplicateComp(item.id) },
    { label: 'Show on the timeline', disabled: !uses, onClick: () => reveal(item.id) },
    { label: 'Label colour', swatches: LABEL_COLORS, value: item.label ?? null, onPick: (c) => change(item.id, { label: c }) },
    folders.length > 0 && '-',
    folders.length > 0 && { label: 'Move to: (no folder)', onClick: () => change(item.id, { folder: '' }) },
    ...folders.map((f) => ({ label: `Move to: ${f}`, onClick: () => change(item.id, { folder: f }) })),
    '-',
    { label: 'Delete', danger: true, onClick: () => edit.deleteComp(item.id) },
  ].filter(Boolean));
}

const dragProps = (item, uses) => ({
  draggable: true,
  tabIndex: 0,
  onDragStart: (e) => {
    e.dataTransfer.setData(COMP_MIME, item.id);
    e.dataTransfer.effectAllowed = 'copy';
  },
  onDoubleClick: (e) => !e.target.closest('button') && edit.openComp(item.id),
  onKeyDown: (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter') edit.openComp(item.id);
    else if (e.key === 'F2') edit.renameComp(item.id);
    else return;
    e.preventDefault();
    e.stopPropagation();
  },
  onContextMenu: (e) => compMenu(e, item, uses),
  title: `${item.name}\nComposition · ${formatTime(item.duration, 30, false)}${uses ? ` · used ${uses}×` : ''}\nDouble-click to open · drag to the timeline`,
});

function Thumb({ item, small }) {
  const url = useCompThumb(item.id, item.comp.nested);
  return url ? <img src={url} alt="" draggable={false} className="st-comp-img" /> : <Layers2 className={small ? 'w-4 h-4 opacity-60' : 'w-7 h-7 opacity-50'} />;
}

const layers = (item) => `${item.comp.nested.clips.length} ${item.comp.nested.clips.length === 1 ? 'layer' : 'layers'}`;

export const CompTile = memo(function CompTile({ item, uses = 0 }) {
  const open = useStudio((s) => s.doc && isOpen(s, item.id));
  return (
    <div className="st-media-tile st-comp group" data-open={open || undefined} {...dragProps(item, uses)}>
      <div className="st-media-thumb aspect-video">
        <Thumb item={item} />
        <button type="button" className="st-media-play" title="Open composition" aria-label={`Open ${item.name}`} onClick={() => edit.openComp(item.id)}><FolderOpen className="w-4 h-4" /></button>
        <span className="st-media-badge left"><Layers2 className="w-3 h-3" /></span>
        {uses > 0 && <span className="st-media-used" title={`Used ${uses}×`} />}
        <span className="st-media-badge right">{formatTime(item.duration, 30, false)}</span>
        <div className="st-media-actions">
          <button type="button" title="Add to timeline" aria-label="Add to timeline" onClick={() => edit.addComp(item.id)}><Plus className="w-3.5 h-3.5" /></button>
          <button type="button" title="More" aria-label="More" onClick={(e) => compMenu(e, item, uses)}><MoreVertical className="w-3.5 h-3.5" /></button>
        </div>
      </div>
      <div className="px-2 pt-1.5 pb-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {item.label && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: item.label }} />}
          <span className="text-[12px] font-medium truncate">{item.name}</span>
        </div>
        <div className="st-media-meta truncate">Composition · {layers(item)}</div>
      </div>
    </div>
  );
});

export const CompRow = memo(function CompRow({ item, uses = 0, small = false }) {
  const open = useStudio((s) => s.doc && isOpen(s, item.id));
  // the small list: icon and name
  if (small) {
    return (
      <div className="st-media-row small group" data-open={open || undefined} {...dragProps(item, uses)}>
        <Layers2 className="st-media-ricon" data-type="comp" aria-hidden style={item.label ? { color: item.label } : undefined} />
        <span className="truncate flex-1">{item.name}</span>
        <div className="st-media-ractions">
          <button type="button" title="Add to timeline" aria-label="Add to timeline" onClick={() => edit.addComp(item.id)}><Plus className="w-3 h-3" /></button>
          <button type="button" title="More" aria-label="More" onClick={(e) => compMenu(e, item, uses)}><MoreVertical className="w-3 h-3" /></button>
        </div>
      </div>
    );
  }
  return (
    <div className="st-media-row st-comp group" data-open={open || undefined} {...dragProps(item, uses)}>
      <div className="st-media-rthumb">
        <Thumb item={item} small />
        {uses > 0 && <span className="st-media-used" title={`Used ${uses}×`} />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {item.label && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: item.label }} />}
          <span className="text-[12px] font-medium truncate">{item.name}</span>
        </div>
        <div className="st-media-props">
          <span className="inline-flex items-center gap-1"><Layers2 className="w-3 h-3" />Composition</span>
          <span>{layers(item)}</span>
          <span>{formatTime(item.duration, 30, false)}</span>
        </div>
      </div>
      <div className="st-media-ractions">
        <button type="button" title="Add to timeline" aria-label="Add to timeline" onClick={() => edit.addComp(item.id)}><Plus className="w-3.5 h-3.5" /></button>
        <button type="button" title="More" aria-label="More" onClick={(e) => compMenu(e, item, uses)}><MoreVertical className="w-3.5 h-3.5" /></button>
      </div>
    </div>
  );
});

const isOpen = (s, id) => openCompId(s) === id;
