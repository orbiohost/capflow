'use client';
/*
 * The docking workspace (Premiere / After Effects): panels in tab groups, split by 2px gutters.
 *  - drag a tab onto another group: the middle makes it a tab there, the edges dock it beside
 *  - drag a gutter to resize; ` (backquote) or double-clicking a tab strip maximizes a panel
 *  - every change is saved per editor mode (prefs.dock); Window > Workspaces resets / switches
 */
import { PanelBoundary } from './PanelBoundary';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronsRight, X } from 'lucide-react';
import { useStudio } from '../store';
import { PanelMenu, Splitter } from '../ui-kit';
import { openMenu } from '../components/ui';
import { activate, dockPanel, findNode, removePanel, resizeSplit, showPanel } from './dock';
import { CAPTIONS_ID } from '../captions';
import { MOVED_PANELS, PANELS, panelTitle } from './panels';
import { currentLayout, resetLayout, saveLayout } from './workspaces';
import { VerticalTip } from './WorkspacePicker';
import { AlignViewerButton } from '../components/AlignTools';

const MIME = 'application/x-studio-panel';
// panels a workspace can't do without: they can be moved, not closed
const PINNED = new Set(['program', 'timeline']);

export function DockWorkspace() {
  const mode = useStudio((s) => (s.prefs.editorMode === 'advanced' ? 'advanced' : 'basic'));
  const saved = useStudio((s) => s.prefs.dock?.[mode]);
  const assistantOn = useStudio((s) => s.assistantOn);
  const layout = useMemo(() => currentLayout(mode), [mode, saved, assistantOn]); // eslint-disable-line react-hooks/exhaustive-deps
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
    // a panel whose settings moved: open their new home, on the right tab
    const moved = req && MOVED_PANELS[req.id];
    const id = moved?.panel || req?.id;
    if (!PANELS[id] || (id === 'assistant' && !useStudio.getState().assistantOn)) return;
    if (moved?.tab === 'captions') useStudio.getState().select([CAPTIONS_ID]);
    else if (moved?.tab) useStudio.getState().setInspectorTab(moved.tab);
    setMaxed((m) => (m && findNode(treeRef.current, m)?.panels?.includes(id) ? m : null));
    update(showPanel(treeRef.current, id, PANELS[id].near || []));
  }, [req]); // eslint-disable-line react-hooks/exhaustive-deps

  // ` : maximize / restore the panel group under the pointer
  useEffect(() => {
    const toggle = () => setMaxed((m) => (m ? null : hovered.current || null));
    window.addEventListener('studio:maximize-panel', toggle);
    return () => window.removeEventListener('studio:maximize-panel', toggle);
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

/** The tabs that don't fit the strip with their whole name (they go in its "more" list). The open one always shows. */
function useHiddenTabs(panels, active, mode) {
  const strip = useRef(null);
  const [hidden, setHidden] = useState([]);
  const names = panels.join();
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return undefined;
    const ids = names.split(',');
    const fit = () => {
      const width = ids.map((_, i) => el.children[i]?.offsetWidth || 0);
      const room = el.clientWidth - 28; // the panel menu
      let out = [];
      if (width.reduce((a, b) => a + b, 0) > room) {
        let left = room - 26 - width[ids.indexOf(active)]; // the "more" button
        let full = false; // once one doesn't fit, the rest go too, so the order stays
        out = ids.filter((id, i) => {
          if (id === active) return false;
          full ||= width[i] > left;
          if (!full) left -= width[i];
          return full;
        });
      }
      setHidden((h) => (h.join() === out.join() ? h : out));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    ids.forEach((_, i) => el.children[i] && watch.observe(el.children[i])); // names get wider when the font arrives
    return () => watch.disconnect();
  }, [names, active, mode]);
  return [strip, hidden];
}

function GroupView({ node, ctx }) {
  const [zone, setZone] = useState(null);
  const ref = useRef(null);
  const { mode } = ctx;
  const active = node.panels.includes(node.active) ? node.active : node.panels[0];
  const isMax = ctx.maxed === node.id;
  const [strip, hidden] = useHiddenTabs(node.panels, active, mode);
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

  const tabs = !node.bare && (
    <div ref={strip} className="uk-tabs dk-tabs" role="tablist" onDoubleClick={(e) => e.target === e.currentTarget && ctx.setMaxed(isMax ? null : node.id)}>
      {node.panels.map((pid) => (
        <div key={pid} role="tab" tabIndex={0} aria-selected={pid === active} className="uk-tab dk-tab" data-hidden={hidden.includes(pid) || undefined} draggable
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
      {hidden.length > 0 && (
        <button type="button" className="uk-icon-btn uk-sm dk-more" aria-haspopup="menu" aria-label={`More panels: ${hidden.map((id) => panelTitle(id, mode)).join(', ')}`} title={`More: ${hidden.map((id) => panelTitle(id, mode)).join(', ')}`}
          onClick={(e) => openMenu(e, hidden.map((pid) => ({ label: panelTitle(pid, mode), onClick: () => ctx.activate(node.id, pid) })))}>
          <ChevronsRight className="uk-icon" strokeWidth={1.5} />
        </button>
      )}
      <span className="uk-tabs-fill" />
      {/* the viewer's Align button sits in the middle of its tab strip */}
      {active === 'program' && <span className="dk-tabs-mid"><AlignViewerButton header /></span>}
      <PanelMenu items={menu(active)} label={`${panelTitle(active, mode)} panel menu`} />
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
