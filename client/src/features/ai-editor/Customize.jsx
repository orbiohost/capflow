'use client';
/*
 * Everything about a new video that has a good default, behind one button beside the wish: style,
 * shape, length, language, sound, the shop and a product list. What differs from the defaults also stands as
 * small tags under the wish (Changed), so a choice kept from the last video is never a surprise.
 */
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { AI_DEFAULTS, AI_LANGUAGES, AI_LENGTHS, AI_SHAPES, AI_STYLES } from '@framity/shared/studio/aiEditor';
import { VOICES } from '@framity/shared/studio/voices';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { confirmDialog } from '@/components/ui/dialogs';
import { aiApi } from './api';
import { StyleIcon } from './parts';

// needs: what this server must have; more: a second group in the menu
const SETTINGS = [
  { key: 'seconds', name: 'Length', options: AI_LENGTHS },
  { key: 'language', name: 'Language', options: AI_LANGUAGES },
  { key: 'captions', name: 'Captions', options: [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']] },
  { key: 'voice', name: 'AI voice', needs: 'hasVoice', options: [['auto', 'Auto'], ['off', 'Off'], ['on', 'On']], more: ['Choose a voice', VOICES.map(([id, name, about]) => [id, name, about])] },
  { key: 'music', name: 'Music', options: [['auto', 'Auto'], ['off', 'Off']] },
  { key: 'cutout', name: 'Product photos', needs: 'hasCutout', options: [['auto', 'Auto'], ['on', 'Remove background'], ['off', 'Keep as they are']] },
];
const shown = (home) => SETTINGS.filter((s) => !s.needs || home[s.needs]);
const valueOf = (options, key) => options[key] ?? AI_DEFAULTS[key];
const nameOf = (s, value) => [...s.options, ...(s.more?.[1] || [])].find(([id]) => id === value)?.[1] || 'Auto';
const changedOf = (home, options) => shown(home).filter((s) => valueOf(options, s.key) !== AI_DEFAULTS[s.key]);

const stylesOf = (home) => [AI_STYLES[0], ...(home.styles || []), ...AI_STYLES.slice(1)];

function Styles({ home, value, onChange, onDelete }) {
  return (
    <div className="aie-list" role="group" aria-label="Style">
      {stylesOf(home).map((s) => (
        <div key={s.id} className="aie-pick" data-on={value === s.id || undefined}>
          <button type="button" className="aie-pick-main" aria-pressed={value === s.id} onClick={() => onChange(s.id)}>
            <StyleIcon name={s.icon} className="aie-pick-icon" aria-hidden />
            <span className="min-w-0 flex-1"><span className="aie-name truncate">{s.name}</span><span className="aie-about">{s.about || 'Your own style'}</span></span>
            {value === s.id && <Check className="w-4 h-4 shrink-0 text-brand" aria-hidden />}
          </button>
          {s.base && <button type="button" className="aie-icon shrink-0 mr-1.5" aria-label={`Delete the style ${s.name}`} onClick={() => onDelete(s)}><Trash2 className="w-4 h-4" /></button>}
        </div>
      ))}
    </div>
  );
}

/** The outline of a shape, drawn to scale. */
function Shape({ id, size }) {
  const [w, h] = id.split(':').map(Number), k = size / Math.max(w, h);
  return <span className="aie-outline" style={{ width: w * k, height: h * k }} aria-hidden />;
}

function Option({ id, name, about }) {
  return (
    <Menu.RadioItem value={String(id)} className="aie-option">
      <span className="min-w-0 flex-1"><span className="block">{name}</span>{about && <span className="block text-[11.5px] text-white/45">{about}</span>}</span>
      <Menu.ItemIndicator><Check className="w-4 h-4 text-brand-soft" /></Menu.ItemIndicator>
    </Menu.RadioItem>
  );
}

/** A line of the form: its name on the left, what sets it on the right. */
const Line = ({ name, about, children }) => <div className="aie-row"><div className="min-w-0 flex-1"><div className="aie-name">{name}</div>{about && <div className="aie-about">{about}</div>}</div>{children}</div>;

function Setting({ setting: s, value, onChange, open, onOpenChange, panel }) {
  const pick = (v) => onChange(typeof AI_DEFAULTS[s.key] === 'number' ? Number(v) : v);
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger className="aie-control aie-choose" aria-label={`${s.name}: ${nameOf(s, value)}`}>
        <span className="truncate">{nameOf(s, value)}</span><ChevronDown className="w-3.5 h-3.5 shrink-0 text-white/45" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent container={panel} align="end" sideOffset={4} collisionPadding={12} className="aie-options custom-scrollbar">
        <Menu.RadioGroup value={String(value)} onValueChange={pick}>
          {s.options.map(([id, name]) => <Option key={id} id={id} name={name} />)}
          {s.more && <DropdownMenuLabel className="mt-1 pt-2 border-t border-white/[0.08]">{s.more[0]}</DropdownMenuLabel>}
          {s.more?.[1].map(([id, name, about]) => <Option key={id} id={id} name={name} about={about} />)}
        </Menu.RadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Customize({ home, style, onStyle, onStyles, options, onOptions, products, onList, onShop }) {
  const [open, setOpen] = useState(false), [tab, setTab] = useState('options'), [menu, setMenu] = useState(null), [panel, setPanel] = useState(null);
  const sheet = useRef(null), pressed = useRef(false);
  const changed = changedOf(home, options), count = products?.length || 0;
  // the dialog and the menus come from two Radix versions that don't see each other: with a menu open, only the menu closes
  // (a press outside reaches the dialog only after the menu has closed, so what was open is noted as it begins)
  const keep = (e) => { if (menu || pressed.current) e.preventDefault(); };
  useEffect(() => {
    const press = () => { pressed.current = !!menu; };
    window.addEventListener('pointerdown', press, true);
    return () => window.removeEventListener('pointerdown', press, true);
  }, [menu]);
  const set = (key) => (value) => onOptions({ ...options, [key]: value });
  // the question can't be answered from behind this panel: it steps aside, and comes back
  const remove = async (s) => {
    setOpen(false);
    await new Promise((done) => setTimeout(done, 60));
    if (await confirmDialog(`Your style "${s.name}" will be gone.`, { title: 'Delete this style?', confirmLabel: 'Delete', danger: true })) {
      await aiApi.deleteStyle(s.id).catch(() => {});
      onStyles(home.styles.filter((x) => x.id !== s.id));
      if (style === s.id) onStyle('auto');
    }
    setOpen(true);
  };
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="aie-btn" title="Style, shape, length, language, sound and more">
        <SlidersHorizontal className="w-4 h-4" /><span className="max-sm:sr-only">Customize</span><span className="aie-now"><Shape id={options.shape} size={13} />{options.shape}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="aie-shade" />
        <Dialog.Content ref={setPanel} className="aie aie-custom font-apple" aria-describedby={undefined} onEscapeKeyDown={(e) => { if (menu) { e.preventDefault(); setMenu(null); } }} onInteractOutside={keep}>
          <header className="aie-head">
            <Dialog.Title className="flex-1 text-[16px] font-semibold">Customize</Dialog.Title>
            <Dialog.Close className="aie-icon -mr-2" aria-label="Close"><X className="w-[18px] h-[18px]" /></Dialog.Close>
          </header>
          <div className="aie-tabs" role="group" aria-label="What to change">
            {[['options', 'Options'], ['style', 'Styles']].map(([id, name]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}
          </div>

          <div key={tab} className="aie-custom-body">
            {tab === 'style' ? <Styles home={home} value={style} onChange={onStyle} onDelete={remove} /> : (
              <>
                <h3 className="aie-group">Format</h3>
                <div className="aie-shapes" role="group" aria-label="Shape">
                  {AI_SHAPES.map(([id, name]) => (
                    <button key={id} type="button" className="aie-shape" aria-pressed={options.shape === id} onClick={() => set('shape')(id)}>
                      <span className="grid place-items-center w-6 h-6"><Shape id={id} size={22} /></span>
                      <span className="min-w-0"><span className="block truncate">{name}</span><span className="block text-[12px] font-normal text-white/50 tabular-nums">{id}</span></span>
                    </button>
                  ))}
                </div>

                <h3 className="aie-group">Video</h3>
                {shown(home).map((s) => (
                  <Line key={s.key} name={s.name}>
                    <Setting setting={s} value={valueOf(options, s.key)} onChange={set(s.key)} open={menu === s.key} panel={panel} onOpenChange={(on) => setMenu(on ? s.key : null)} />
                  </Line>
                ))}

                <h3 className="aie-group">Business</h3>
                <Line name="Shop details" about={home.shop?.name || 'Name, phone and logo for the last scene'}>
                  <button type="button" className="aie-control" onClick={() => { setOpen(false); onShop(); }}>{home.shop?.name ? 'Edit' : 'Add'}</button>
                </Line>
                <Line name="Product list" about={count ? `${count} ${count === 1 ? 'product' : 'products'}: ${products.slice(0, 5).map((p) => p.name).join(', ')}${count > 5 ? ` and ${count - 5} more` : ''}` : 'Makes one video for each product. Use a CSV file with the columns name, price, was and photo, and add the photos to your files.'}>
                  <input ref={sheet} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(e) => { if (e.target.files[0]) onList(e.target.files[0]); e.target.value = ''; }} />
                  {count > 0 && <button type="button" className="aie-plain" onClick={() => onList(null)}>Remove</button>}
                  <button type="button" className="aie-control" onClick={() => sheet.current.click()}>{count ? 'Replace' : 'Upload'}</button>
                </Line>
              </>
            )}
          </div>

          <footer className="aie-foot">
            <button type="button" className="aie-plain -ml-2" disabled={!changed.length && options.shape === AI_DEFAULTS.shape && style === 'auto'} onClick={() => { onOptions({ ...AI_DEFAULTS }); onStyle('auto'); }}>Reset to default</button>
            <Dialog.Close className="aie-done ml-auto">Done</Dialog.Close>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** What is not as usual, each with a cross that puts it back. */
export function Changed({ home, style, onStyle, options, onOptions, products, onList }) {
  const tags = changedOf(home, options).map((s) => [s.key, `${s.name}: ${nameOf(s, options[s.key])}`, () => onOptions({ ...options, [s.key]: AI_DEFAULTS[s.key] })]);
  if (style !== 'auto') tags.unshift(['style', `Style: ${stylesOf(home).find((s) => s.id === style)?.name || 'Your own'}`, () => onStyle('auto')]);
  if (products?.length) tags.push(['list', `${products.length} ${products.length === 1 ? 'product' : 'products'} from your list`, () => onList(null)]);
  if (!tags.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2" aria-label="Your changes">
      {tags.map(([key, text, undo]) => <li key={key} className="aie-tag">{text}<button type="button" onClick={undo} aria-label={`Remove ${text}`}><X className="w-3 h-3" /></button></li>)}
    </ul>
  );
}
