'use client';
/* Ready-made moves (zoom, pan, pop, shake) as a small menu in Properties > Transform. Each writes ordinary keyframes. */
import { Sparkles } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { useT } from '../../i18n';
import { askConfirm, openMenu } from '../ui';
import { upd } from './common';
import { MOTION_PRESETS, applyPreset, presetConflicts } from './EffectControls/presets';

const KEY_LABEL = { scale: 'Scale', x: 'Position', y: 'Position' };

export function MotionPresetsButton({ clip }) {
  const t = useT();
  const apply = async (id, label) => {
    const clash = presetConflicts(clip, id);
    const names = [...new Set(clash.map((k) => t(KEY_LABEL[k] || k)))].join(', ');
    if (clash.length && !(await askConfirm({ title: t('Replace keyframes?'), message: `${t(label)} ${t('replaces the keyframes on')} ${names}.`, confirmLabel: t('Replace') }))) return;
    upd(clip, (c) => applyPreset(c, id));
    useStudio.getState().notify(`${t(label)}: ${t('keyframes added')}`);
  };
  return (
    <button type="button" className="st-btn ghost sm" aria-haspopup="menu" title={t('Ready-made moves: zoom, pan, pop, shake')}
      onClick={(e) => openMenu(e, [{ heading: t('Motion presets') }, ...MOTION_PRESETS.map(([id, label]) => ({ label: t(label), onClick: () => apply(id, label) }))])}>
      <Sparkles className="w-3.5 h-3.5" />{t('Presets')}
    </button>
  );
}
