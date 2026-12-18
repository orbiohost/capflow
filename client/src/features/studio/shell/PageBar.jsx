'use client';

/*
 * The page bar (Resolve style), centred in the status bar: each page is one of the existing
 * workspaces (Edit: the editing layout used last, so a vertical one stays vertical), Motion is Advanced mode and Export opens the export dialog. Phones keep their own
 * bottom bar (the status bar isn't shown there).
 */
import { AudioLines, Film, Layers3, Palette, Sparkles, Type, Upload } from 'lucide-react';
import { useStudio } from '../store';
import { useT } from '../i18n';
import { applyPreset, switchEditorMode } from './workspaces';
import { PRESET_INFO, defaultPreset } from './layouts';

const PAGES = [
  { id: 'edit', label: 'Edit', icon: Film, preset: 'Editing', hint: 'Cut and arrange clips' },
  { id: 'effects', label: 'Effects', icon: Sparkles, preset: 'Effects', hint: 'Effects, transitions and Effect Controls' },
  { id: 'text', label: 'Text', icon: Type, preset: 'Captions & Graphics', hint: 'Titles, captions and graphics' },
  { id: 'color', label: 'Color', icon: Palette, preset: 'Color', hint: 'Colour correction with scopes' },
  { id: 'audio', label: 'Audio', icon: AudioLines, preset: 'Audio', hint: 'Mixer and audio clean-up' },
  { id: 'motion', label: 'Motion', icon: Layers3, mode: 'advanced', hint: 'Layers and keyframes (Advanced mode)' },
];

export function PageBar() {
  const t = useT();
  const mode = useStudio((s) => s.prefs.editorMode || 'basic');
  const workspace = useStudio((s) => s.prefs.dock?.basic?.name) || defaultPreset('basic');
  const editing = useStudio((s) => s.prefs.editWorkspace);
  const current = mode === 'advanced' ? 'motion' : PRESET_INFO.basic[workspace]?.page || PAGES.find((p) => p.preset === workspace)?.id;
  const presetOf = (page) => {
    if (page.id === 'edit' && PRESET_INFO.basic[editing]) return editing;
    if (page.id === 'text' && PRESET_INFO.basic[editing]?.group === 'Vertical video') return 'Vertical Captions';
    return page.preset;
  };
  const go = (page) => {
    if (page.id === current) return;
    if (page.mode) return switchEditorMode(page.mode);
    switchEditorMode('basic');
    applyPreset('basic', presetOf(page));
  };
  return (
    <nav className="st-pagebar" aria-label={t('Pages')}>
      {PAGES.map((page) => {
        const Icon = page.icon;
        return (
          <button key={page.id} type="button" className="st-page" aria-current={page.id === current ? 'page' : undefined}
            aria-label={t(page.label)} title={`${t(page.label)}: ${page.hint}`} onClick={() => go(page)}>
            <Icon className="w-3.5 h-3.5 shrink-0" /><span className="st-page-label">{t(page.label)}</span>
          </button>
        );
      })}
      <span className="st-page-sep" aria-hidden />
      <button type="button" className="st-page st-page-export" aria-label={t('Export')} title={`${t('Export')}: render the video`}
        onClick={() => window.dispatchEvent(new Event('studio:open-export'))}>
        <Upload className="w-3.5 h-3.5 shrink-0" /><span className="st-page-label">{t('Export')}</span>
      </button>
    </nav>
  );
}
