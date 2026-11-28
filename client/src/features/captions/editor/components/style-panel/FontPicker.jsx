import { Check, ChevronDown } from 'lucide-react';
import { captionFontStack, fontWeightsFor } from '@capflow/shared';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FONT_OPTIONS } from '../../constants';

/** "Montserrat (Modern Bold)" -> ["Montserrat", "Modern Bold"] */
function splitLabel(label) {
  const match = label.match(/^(.*?)\s*\((.*)\)$/);
  return match ? [match[1], match[2]] : [label, ''];
}

/** Font dropdown that shows every font in its own typeface (the editor page loads the faces). */
export function FontPicker({ value, onChange }) {
  const current = FONT_OPTIONS.find((font) => font.value === value);
  const [name] = splitLabel(current?.label ?? value);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="w-full h-10 px-3 flex items-center justify-between gap-2 rounded-lg bg-white/[0.05] border border-white/[0.08] hover:border-white/[0.16] data-[state=open]:border-brand/60 transition-colors text-left"
        >
          <span className="truncate text-[15px] text-white" style={{ fontFamily: captionFontStack(value) }}>
            {name}
          </span>
          <ChevronDown className="w-4 h-4 shrink-0 text-white/40" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto custom-scrollbar"
      >
        {FONT_OPTIONS.map((font) => {
          const [fontName, hint] = splitLabel(font.label);
          const weights = fontWeightsFor(font.value).length;
          return (
            <DropdownMenuItem key={font.value} onSelect={() => onChange(font.value)} className="py-2">
              <span className="w-4 shrink-0">{font.value === value && <Check />}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] leading-tight" style={{ fontFamily: captionFontStack(font.value) }}>
                  {fontName}
                </span>
                <span className="block truncate text-[10.5px] text-white/40">
                  {hint}
                  {weights > 1 && ` · ${weights} weights`}
                </span>
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
