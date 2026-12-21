'use client';
/*
 * Studio UI kit: the small, dense, flat building blocks of the pro editor (Premiere / After Effects
 * style). Styles are in ui-kit.css (classes start with "uk-") and read the tokens in tokens.css.
 *
 *  Panel, PanelTabs, PanelMenu   a dockable panel: tab strip, hamburger menu, body
 *  Splitter                      a 2px gutter you drag to resize
 *  IconButton, ToolButton        16px icons; ToolButton opens a flyout of grouped tools on long press
 *  Twirl                         disclosure triangle
 *  Checkbox, SegmentedControl    small form controls
 *  Tooltip                       hover / focus tooltip with an optional shortcut
 *  Fab                           floating action button (touch layouts)
 */
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from '../components/portalHost';
import { ChevronRight, Menu as MenuIcon } from 'lucide-react';
import { Resizer, openMenu } from '../components/ui';

const cx = (...c) => c.filter(Boolean).join(' ');

// ---- Tooltip ---------------------------------------------------------------------------------

/** Wraps one child; shows `label` (and `shortcut`) after a short hover or on keyboard focus. */
export function Tooltip({ label, shortcut, side = 'bottom', children, delay = 450 }) {
  const ref = useRef(null);
  const timer = useRef(0);
  const [pos, setPos] = useState(null);
  const id = useId();
  const show = (now) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const x = r.left + r.width / 2;
      setPos(side === 'top' ? { x, y: r.top - 6, side } : side === 'right' ? { x: r.right + 6, y: r.top + r.height / 2, side } : { x, y: r.bottom + 6, side });
    }, now ? 0 : delay);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setPos(null);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!label) return children;
  return (
    <span ref={ref} className="uk-tip-anchor" onPointerEnter={(e) => e.pointerType === 'mouse' && show()} onPointerLeave={hide} onPointerDown={hide} onFocus={() => show(true)} onBlur={hide} aria-describedby={pos ? id : undefined}>
      {children}
      {pos && typeof document !== 'undefined' && createPortal(
        <div id={id} role="tooltip" className={`uk-tip uk-tip-${pos.side}`} style={{ left: pos.x, top: pos.y }}>
          {label}
          {shortcut && <kbd className="uk-kbd">{shortcut}</kbd>}
        </div>,
        portalHost(ref.current),
      )}
    </span>
  );
}

// ---- buttons ---------------------------------------------------------------------------------

/** A square 24px button with a 16px icon. `active` = pressed / on. */
export function IconButton({ icon: Icon, label, shortcut, active, size = 'md', className, tooltip = true, children, ...props }) {
  const btn = (
    <button type="button" className={cx('uk-icon-btn', `uk-${size}`, className)} aria-label={label} aria-pressed={active ?? undefined} {...props}>
      {Icon ? <Icon className="uk-icon" strokeWidth={1.5} /> : children}
    </button>
  );
  return tooltip ? <Tooltip label={label} shortcut={shortcut}>{btn}</Tooltip> : btn;
}

/**
 * A tool in a tools panel (Selection, Razor, Pen...). `group` lists the other tools that share the
 * slot: a small corner triangle marks it, and a long press (or right click) opens the flyout.
 * tools: { id, label, icon, shortcut }
 */
export function ToolButton({ tool, group, active, onSelect, orientation = 'vertical' }) {
  const press = useRef(0);
  const ref = useRef(null);
  const openFlyout = (e) => {
    const r = ref.current.getBoundingClientRect();
    const at = orientation === 'vertical' ? { clientX: r.right + 2, clientY: r.top } : { clientX: r.left, clientY: r.bottom + 2 };
    openMenu({ ...at, preventDefault() {}, stopPropagation() {} }, group.map((t) => ({ label: t.label, shortcut: t.shortcut, icon: t.icon, onClick: () => onSelect(t.id) })));
    e?.preventDefault?.();
  };
  const down = (e) => {
    if (!group?.length) return;
    clearTimeout(press.current);
    press.current = setTimeout(() => openFlyout(e), 450);
  };
  const up = () => clearTimeout(press.current);
  const Icon = tool.icon;
  return (
    <Tooltip label={tool.label} shortcut={tool.shortcut} side={orientation === 'vertical' ? 'right' : 'bottom'}>
      <button ref={ref} type="button" className={cx('uk-tool', group?.length > 1 && 'uk-tool-group')} aria-pressed={!!active} aria-label={tool.label}
        onPointerDown={down} onPointerUp={up} onPointerLeave={up}
        onContextMenu={group?.length ? (e) => { e.preventDefault(); openFlyout(e); } : undefined}
        onClick={() => onSelect(tool.id)}>
        <Icon className="uk-icon" strokeWidth={1.5} />
      </button>
    </Tooltip>
  );
}

/** Floating action button (touch layouts). */
export function Fab({ icon: Icon, label, onClick, className }) {
  return (
    <button type="button" className={cx('uk-fab', className)} aria-label={label} title={label} onClick={onClick}>
      <Icon className="w-6 h-6" strokeWidth={1.75} />
    </button>
  );
}

// ---- disclosure / form controls ------------------------------------------------------------

/** Disclosure triangle (After Effects "twirl"). Alt-click is passed through for "open all". */
export function Twirl({ open, onToggle, label = 'Show / hide' }) {
  return (
    <button type="button" className="uk-twirl" aria-expanded={!!open} aria-label={label} onClick={(e) => onToggle(!open, e)}>
      <ChevronRight className="uk-twirl-icon" strokeWidth={2} />
    </button>
  );
}

export function Checkbox({ checked, onChange, label, disabled, mixed }) {
  return (
    <label className={cx('uk-check', disabled && 'uk-disabled')}>
      <input type="checkbox" checked={!!checked} disabled={disabled} ref={(el) => el && (el.indeterminate = !!mixed)} onChange={(e) => onChange(e.target.checked)} />
      <span className="uk-check-box" aria-hidden />
      {label && <span>{label}</span>}
    </label>
  );
}

/** options: [{ value, label, icon }] */
export function SegmentedControl({ value, onChange, options, size = 'md', ariaLabel }) {
  return (
    <div className={cx('uk-seg', `uk-${size}`)} role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => {
        const Icon = o.icon;
        return (
          <button key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} title={o.title || o.label} onClick={() => onChange(o.value)}>
            {Icon && <Icon className="uk-icon" strokeWidth={1.5} />}
            {o.label && <span>{o.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

// ---- panels ----------------------------------------------------------------------------------

const PanelCtx = createContext(null);
export const usePanel = () => useContext(PanelCtx);

/**
 * A panel: a tab strip on top (one or more tabs, Adobe-style), a hamburger menu at the right,
 * and the active tab's body. Uncontrolled unless `active` / `onActivate` are given.
 * tabs: [{ id, title, render: () => node, menu?: items }]
 */
export function Panel({ tabs, active: activeProp, onActivate, menu, actions, className, style, maximized, onMaximize }) {
  const [own, setOwn] = useState(tabs[0]?.id);
  const active = activeProp ?? own;
  const setActive = onActivate ?? setOwn;
  const tab = tabs.find((t) => t.id === active) || tabs[0];
  const items = [...(tab?.menu || []), ...(tab?.menu?.length && menu?.length ? ['-'] : []), ...(menu || [])];
  if (onMaximize) items.push(...(items.length ? ['-'] : []), { label: maximized ? 'Restore panel size' : 'Maximize panel', shortcut: '`', onClick: onMaximize });
  return (
    <PanelCtx.Provider value={{ active, setActive }}>
      <section className={cx('uk-panel', className)} style={style} tabIndex={-1} data-maximized={maximized || undefined}>
        <PanelTabs tabs={tabs} active={tab?.id} onActivate={setActive} menu={items} actions={actions} />
        <div className="uk-panel-body">{tab?.render?.()}</div>
      </section>
    </PanelCtx.Provider>
  );
}

export function PanelTabs({ tabs, active, onActivate, menu, actions }) {
  return (
    <div className="uk-tabs" role="tablist" onDoubleClick={(e) => e.target === e.currentTarget && menu?.find?.((m) => m?.shortcut === '`')?.onClick()}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" className="uk-tab" aria-selected={t.id === active} onClick={() => onActivate(t.id)}>
          {t.title}
        </button>
      ))}
      <span className="uk-tabs-fill" />
      {actions}
      {menu?.length > 0 && <PanelMenu items={menu} />}
    </div>
  );
}

/** The ≡ menu at the right end of a panel's tab strip. */
export function PanelMenu({ items, label = 'Panel menu' }) {
  return (
    <button type="button" className="uk-icon-btn uk-sm uk-panel-menu" aria-label={label} title={label} onClick={(e) => {
      const r = e.currentTarget.getBoundingClientRect();
      openMenu({ clientX: r.left, clientY: r.bottom + 2, preventDefault() {}, stopPropagation() {} }, items);
    }}>
      <MenuIcon className="uk-icon" strokeWidth={1.5} />
    </button>
  );
}

/** A 2px gutter that resizes its neighbours (wraps the editor's Resizer). */
export function Splitter({ dir = 'v', onStart, onDrag, onEnd }) {
  return <Resizer dir={dir} onStart={onStart} onDrag={onDrag} onEnd={onEnd} />;
}
