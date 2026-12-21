'use client';
/*
 * The docking workspace (Premiere / After Effects): panels in tab groups, split by 2px gutters.
 *  - drag a tab onto another group: the middle makes it a tab there, the edges dock it beside
 *  - drag a gutter to resize; ` (backquote) or double-clicking a tab strip maximizes a panel
 *  - every change is saved per editor mode (prefs.dock); Window > Workspaces resets / switches
 */
import { PanelBoundary } from './PanelBoundary';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useStudio } from '../store';
import { PanelMenu, Splitter } from '../ui-kit';
import { openMenu } from '../components/ui';
import { activate, dockPanel, findNode, removePanel, resizeSplit, showPanel } from './dock';
import { PANELS, panelTitle } from './panels';
import { currentLayout, resetLayout, saveLayout } from './workspaces';
import { VerticalTip } from './WorkspacePicker';
import { AlignViewerButton } from '../components/AlignTools';

const MIME = 'application/x-studio-panel';
// keeps the tab names in the ☰ menu lined up with the ticked one
const NoIcon = ({ className }) => <span className={className} aria-hidden />;
// panels a workspace can't do without: they can be moved, not closed
const PINNED = new Set(['program', 'timeline']);
const S = () => useStudio.getState();

export function DockWorkspace() {
  const mode = useStudio((s) => (s.prefs.editorMode === 'advanced' ? 'advanced' : 'basic'));
  const saved = useStudio((s) => s.prefs.dock?.[mode]);
  const layout = useMemo(() => currentLayout(mode), [mode, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  // the tree while a gutter is dragged (saved when the drag ends)
  const [live, setLive] = useState(null);
  const liveRef = useRef(null);
  const tree = live || layout.tree;
  const treeRef = useRef(tree);
  treeRef.current = tree;
  const update = useCallback((next) => next && saveLayout(mode, { name: layout.name, tree: next }), [mode, layout.name]);
  const [maxed, setMaxed] = useState(null);
  const hovered = useRef(null);
  const [dragging, setDragging] = useState(null);

  useEffect(() => {
    useStudio.setState({ dockActive: true });
    return () => useStudio.setState({ dockActive: false });
  }, []);

  // another part of the editor asked for a panel (Source monitor, AI tools' links, Window menu)
  const req = useStudio((s) => s.panelReq);
  useEffect(() => {
    if (!req || !PANELS[req.id]) return;
    setMaxed((m) => (m && findNode(treeRef.current, m)?.panels?.includes(req.id) ? m : null));
    update(showPanel(treeRef.current, req.id, PANELS[req.id].near || []));
  }, [req]); // eslint-disable-line react-hooks/exhaustive-deps

  // ` : maximize / restore the panel group under the pointer
  useEffect(() => {
    const toggle = () => setMaxed((m) => (m ? null : hovered.current || null));
    // the header's Import / Edit tabs: maximize a given group, or restore (null)
    const set = (e) => setMaxed(e.detail || null);
    window.addEventListener('studio:maximize-panel', toggle);
    window.addEventListener('studio:set-maximized', set);
    return () => {
      window.removeEventListener('studio:maximize-panel', toggle);
      window.removeEventListener('studio:set-maximized', set);
    };
  }, []);
  useEffect(() => setMaxed(null), [mode]);

  const ctx = {
    mode,
    dragging,
    setDragging,
    hovered,
    maxed,
    setMaxed,
    activate: (gid, pid) => update(activate(treeRef.current, gid, pid)),
    close: (pid) => update(removePanel(treeRef.current, pid)),
    dock: (pid, gid, zone, index) => update(dockPanel(treeRef.current, pid, gid, zone, index)),
    resize: {
      start: () => (liveRef.current = treeRef.current),
      move: (splitId, i, patch) => {
        liveRef.current = resizeSplit(liveRef.current, splitId, i, patch);
        setLive(liveRef.current);
      },
      end: () => {
        if (liveRef.current) update(liveRef.current);
        liveRef.current = null;
        setLive(null);
      },
    },
  };

  const maxNode = maxed && findNode(tree, maxed);
  return (
    <div className="dk-root" data-dragging={dragging ? '' : undefined}>
      {maxNode?.type === 'group' ? <GroupView node={maxNode} ctx={ctx} /> : <NodeView node={tree} ctx={ctx} />}
      <VerticalTip />
    </div>
  );
}

function NodeView({ node, ctx }) {
  if (!node) return null;
  return node.type === 'group' ? <GroupView node={node} ctx={ctx} /> : <SplitView node={node} ctx={ctx} />;
}

function SplitView({ node, ctx }) {
  const cells = useRef([]);
  const base = useRef(null);
  const row = node.dir === 'row';
  const size = (el) => (el ? (row ? el.getBoundingClientRect().width : el.getBoundingClientRect().height) : 0);
  const splitter = (i) => ({
    onStart: () => {
      base.current = { a: size(cells.current[i - 1]), b: size(cells.current[i]), sizes: [...node.sizes] };
      ctx.resize.start();
    },
    onDrag: (d) => {
      const { a, b, sizes } = base.current;
      const A = node.children[i - 1], B = node.children[i];
      const MIN = 60;
      if (A.fixed || B.fixed) {
        const fixed = A.fixed ? { [i - 1]: Math.round(Math.max(24, Math.min(640, a + d))) } : { [i]: Math.round(Math.max(24, Math.min(640, b - d))) };
        ctx.resize.move(node.id, i, { fixed });
        return;
      }
      const pa = Math.max(MIN, Math.min(a + b - MIN, a + d));
      const k = (sizes[i - 1] + sizes[i]) / Math.max(1, a + b);
      const next = [...sizes];
      next[i - 1] = pa * k;
      next[i] = (a + b - pa) * k;
      ctx.resize.move(node.id, i, { sizes: next });
    },
    onEnd: ctx.resize.end,
  });
  return (
    <div className={`dk-split ${row ? 'dk-row' : 'dk-col'}`}>
      {node.children.map((c, i) => (
        <Fragment key={c.id}>
          {i > 0 && <Splitter dir={row ? 'v' : 'h'} {...splitter(i)} />}
          <div ref={(el) => (cells.current[i] = el)} className="dk-cell" style={{ flex: c.fixed ? `0 0 ${c.fixed}px` : `${node.sizes[i] || 0.0001} 1 0px` }}>
            <NodeView node={c} ctx={ctx} />
          </div>
        </Fragment>
      ))}
    </div>
  );
}

const zoneAt = (e, el, bare) => {
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  const edge = Math.min(x, 1 - x, y, 1 - y);
  if (edge > 0.25 && !bare) return 'center';
  if (edge === x) return 'left';
  if (edge === 1 - x) return 'right';
  return edge === y ? 'top' : 'bottom';
};

function GroupView({ node, ctx }) {
  const [zone, setZone] = useState(null);
  const ref = useRef(null);
  const { mode } = ctx;
  const active = node.panels.includes(node.active) ? node.active : node.panels[0];
  const isMax = ctx.maxed === node.id;
  const accepts = (e) => [...e.dataTransfer.types].includes(MIME);

  const onDragOver = (e) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const z = zoneAt(e, ref.current, node.bare);
    if (z !== zone) setZone(z);
  };
  const onDrop = (e) => {
    if (!accepts(e)) return;
    e.preventDefault();
    const pid = e.dataTransfer.getData(MIME);
    const z = zoneAt(e, ref.current, node.bare);
    setZone(null);
    ctx.setDragging(null);
    if (pid) ctx.dock(pid, node.id, z);
  };

  const menu = (pid) => [
    ...(PINNED.has(pid) ? [] : [{ label: `Close ${panelTitle(pid, mode)}`, onClick: () => ctx.close(pid) }]),
    ...(node.panels.length > 1 ? [{ label: 'Close other panels in this group', onClick: () => node.panels.filter((p) => p !== pid && !PINNED.has(p)).forEach((p) => ctx.close(p)) }] : []),
    { label: isMax ? 'Restore panel size' : 'Maximize panel', shortcut: '`', onClick: () => ctx.setMaxed(isMax ? null : node.id) },
    '-',
    { label: 'Reset workspace to saved layout', onClick: () => resetLayout(mode) },
  ];

  // the ☰ menu starts with the group's tabs (names are cut short when many share a group): pick one
  const tabList = node.panels.length > 1 ? [
    { heading: 'Panels in this group' },
    ...node.panels.map((pid) => ({ label: panelTitle(pid, mode), icon: pid === active ? Check : NoIcon, onClick: () => ctx.activate(node.id, pid) })),
    '-',
  ] : [];

  const tabs = !node.bare && (
    <div className="uk-tabs dk-tabs" role="tablist" onDoubleClick={(e) => e.target === e.currentTarget && ctx.setMaxed(isMax ? null : node.id)}>
      {node.panels.map((pid) => (
        <div key={pid} role="tab" tabIndex={0} aria-selected={pid === active} className="uk-tab dk-tab" draggable
          onClick={() => ctx.activate(node.id, pid)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && ctx.activate(node.id, pid)}
          onAuxClick={(e) => e.button === 1 && !PINNED.has(pid) && ctx.close(pid)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openMenu(e, menu(pid));
          }}
          onDoubleClick={() => ctx.setMaxed(isMax ? null : node.id)}
          onDragStart={(e) => {
            e.dataTransfer.setData(MIME, pid);
            e.dataTransfer.effectAllowed = 'move';
            ctx.setDragging(pid);
          }}
          onDragEnd={() => ctx.setDragging(null)}>
          <span className="dk-tab-label">{panelTitle(pid, mode)}</span>
          {!PINNED.has(pid) && (
            <button type="button" className="dk-tab-x" aria-label={`Close ${panelTitle(pid, mode)}`} title="Close panel" onClick={(e) => (e.stopPropagation(), ctx.close(pid))}>
              <X className="w-3 h-3" strokeWidth={2} />
            </button>
          )}
        </div>
      ))}
      <span className="uk-tabs-fill" />
      {/* the viewer's Align button sits in the middle of its tab strip */}
      {active === 'program' && <span className="dk-tabs-mid"><AlignViewerButton header /></span>}
      <PanelMenu items={[...tabList, ...menu(active)]} label={`${panelTitle(active, mode)} panel menu`} />
    </div>
  );

  return (
    <section ref={ref} className={`uk-panel dk-group ${node.bare ? 'dk-bare' : ''}`} data-panel={active} data-group-id={node.id} data-maximized={isMax || undefined} tabIndex={-1}
      onPointerEnter={() => (ctx.hovered.current = node.id)}
      onDragOver={onDragOver} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setZone(null)} onDrop={onDrop}>
      {tabs}
      <div className="dk-body"><PanelBoundary key={active} name={panelTitle(active, mode)}>{PANELS[active]?.render(mode)}</PanelBoundary></div>
      {ctx.dragging && zone && <div className={`dk-zone dk-zone-${zone}`} />}
    </section>
  );
}
