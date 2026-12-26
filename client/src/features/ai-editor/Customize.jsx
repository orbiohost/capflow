'use client';
/*
 * Everything about a new video that has a good default, behind one button beside the wish: shape,
 * length, language, sound, the shop and a product list. What differs from the defaults also stands as
 * small tags under the wish (Changed), so a choice kept from the last video is never a surprise.
 */
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Captions, Check, ChevronDown, ChevronRight, Clock, FileSpreadsheet, Languages, Mic, Music, Scissors, SlidersHorizontal, Store, X } from 'lucide-react';
import { AI_DEFAULTS, AI_LANGUAGES, AI_LENGTHS, AI_SHAPES } from '@framity/shared/studio/aiEditor';
import { VOICES } from '@framity/shared/studio/voices';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

// key, name, what it does, icon, [value, name, about], needs (what this server must have)
const SETTINGS = [
  { key: 'seconds', name: 'Length', about: 'How long the video is', icon: Clock, options: AI_LENGTHS },
  { key: 'language', name: 'Language', about: 'For titles, captions and voice', icon: Languages, options: AI_LANGUAGES },
  { key: 'captions', name: 'Captions', about: 'The spoken words on screen', icon: Captions, options: [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']] },
  { key: 'voice', name: 'AI voice', about: 'Someone who reads your text', icon: Mic, needs: 'hasVoice', options: [['auto', 'Auto'], ['off', 'Off'], ['on', 'On']], more: ['Choose a voice', VOICES.map(([id, name, about]) => [id, name, about])] },
  { key: 'music', name: 'Music', about: 'Behind the whole video', icon: Music, options: [['auto', 'Auto'], ['off', 'Off']] },
  { key: 'cutout', name: 'Product photos', about: 'With or without background', icon: Scissors, needs: 'hasCutout', options: [['auto', 'Auto'], ['on', 'Remove background'], ['off', 'Keep as they are']] },
];
const shown = (home) => SETTINGS.filter((s) => !s.needs || home[s.needs]);
const valueOf = (options, key) => options[key] ?? AI_DEFAULTS[key];
const nameOf = (s, value) => [...s.options, ...(s.more?.[1] || [])].find(([id]) => id === value)?.[1] || 'Auto';
const changedOf = (home, options) => shown(home).filter((s) => valueOf(options, s.key) !== AI_DEFAULTS[s.key]);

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

function Setting({ setting: s, value, onChange, open, onOpenChange, panel }) {
  const I = s.icon, pick = (v) => onChange(typeof AI_DEFAULTS[s.key] === 'number' ? Number(v) : v);
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger className="aie-row" aria-label={`${s.name}: ${nameOf(s, value)}`}>
        <I className="aie-row-icon" aria-hidden />
        <span className="min-w-0 flex-1"><span className="aie-row-name">{s.name}</span><span className="aie-row-about">{s.about}</span></span>
        <span className="aie-value" data-on={value !== AI_DEFAULTS[s.key] || undefined}><span className="truncate">{nameOf(s, value)}</span><ChevronDown className="w-3.5 h-3.5 shrink-0" /></span>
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

export function Customize({ home, options, onOptions, products, onList, onShop }) {
  const [open, setOpen] = useState(false), [menu, setMenu] = useState(null), [panel, setPanel] = useState(null);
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
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="aie-btn" title="Shape, length, language, sound and more">
        <SlidersHorizontal className="w-4 h-4" /><span className="max-sm:sr-only">Customize</span><span className="aie-now"><Shape id={options.shape} size={13} />{options.shape}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="aie-shade" />
        <Dialog.Content ref={setPanel} className="aie aie-custom font-apple" aria-describedby={undefined} onEscapeKeyDown={(e) => { if (menu) { e.preventDefault(); setMenu(null); } }} onInteractOutside={keep}>
          <header className="flex items-center gap-3 px-5 pt-4 pb-3">
            <Dialog.Title className="flex-1 text-[17px] font-semibold">Customize</Dialog.Title>
            {(changed.length > 0 || options.shape !== AI_DEFAULTS.shape) && <button type="button" className="h-9 px-2 text-[13px] text-white/60 hover:text-white" onClick={() => onOptions({ ...AI_DEFAULTS })}>Reset</button>}
            <Dialog.Close className="aie-icon" aria-label="Close"><X className="w-[18px] h-[18px]" /></Dialog.Close>
          </header>

          <div className="aie-custom-body custom-scrollbar">
            <div className="grid grid-cols-4 gap-2" role="group" aria-label="Shape">
              {AI_SHAPES.map(([id, name]) => (
                <button key={id} type="button" className="aie-shape" aria-pressed={options.shape === id} onClick={() => set('shape')(id)}>
                  <span className="grid place-items-center h-[42px]"><Shape id={id} size={38} /></span>
                  <span className="mt-2 block text-[12px] font-semibold leading-tight">{name}</span><span className="text-[11.5px] text-white/45 tabular-nums">{id}</span>
                </button>
              ))}
            </div>

            <div className="aie-rows">
              {shown(home).map((s) => <Setting key={s.key} setting={s} value={valueOf(options, s.key)} onChange={set(s.key)} open={menu === s.key} panel={panel} onOpenChange={(on) => setMenu(on ? s.key : null)} />)}
            </div>

            <div className="aie-rows">
              <button type="button" className="aie-row" onClick={() => { setOpen(false); onShop(); }}>
                <Store className="aie-row-icon" aria-hidden />
                <span className="min-w-0 flex-1"><span className="aie-row-name">My shop details</span><span className="aie-row-about">{home.shop?.name || 'Name, phone and logo for the last scene'}</span></span>
                <ChevronRight className="w-4 h-4 shrink-0 text-white/40" />
              </button>
              <div className="aie-row">
                <FileSpreadsheet className="aie-row-icon" aria-hidden />
                <span className="min-w-0 flex-1"><span className="aie-row-name">Many products</span><span className="aie-row-about">{count ? `${count} ${count === 1 ? 'product' : 'products'}, one video each` : 'One video for each product in a list'}</span></span>
                <input ref={sheet} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(e) => { if (e.target.files[0]) onList(e.target.files[0]); e.target.value = ''; }} />
                {count > 0 && <button type="button" className="h-9 px-2 text-[13px] text-white/60 hover:text-white" onClick={() => onList(null)}>Remove</button>}
                <button type="button" className="aie-btn !h-9 !px-3 !text-[13px]" onClick={() => sheet.current.click()}>{count ? 'Change' : 'Choose list'}</button>
              </div>
              <p className="px-3.5 pb-3 pl-[46px] text-[12px] leading-relaxed text-white/45">
                {count ? `${products.slice(0, 5).map((p) => p.name).join(', ')}${count > 5 ? ` and ${count - 5} more` : ''}` : 'A spreadsheet saved as CSV with the columns name, price, was and photo. Add the photos to your files: each is matched by its file name.'}
              </p>
            </div>
          </div>

          <footer className="px-5 py-3.5 border-t border-white/[0.08]"><Dialog.Close className="aie-btn aie-main w-full !h-11">Done</Dialog.Close></footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** What is not as usual, each with a cross that puts it back. */
export function Changed({ home, options, onOptions, products, onList }) {
  const tags = changedOf(home, options).map((s) => [s.key, `${s.name}: ${nameOf(s, options[s.key])}`, () => onOptions({ ...options, [s.key]: AI_DEFAULTS[s.key] })]);
  if (products?.length) tags.push(['list', `${products.length} ${products.length === 1 ? 'product' : 'products'} from your list`, () => onList(null)]);
  if (!tags.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2" aria-label="Your changes">
      {tags.map(([key, text, undo]) => <li key={key} className="aie-tag">{text}<button type="button" onClick={undo} aria-label={`Remove ${text}`}><X className="w-3 h-3" /></button></li>)}
    </ul>
  );
}
