import { useState } from 'react';
import { PRESETS } from '@capflow/shared';
import { HINDI_PRESET_ID } from '../constants';
import { useEditorStore } from '../store';
import { mapWords } from '../transcript';
import { devanagariToHinglish } from '../transliteration';

const SUCCESS_BANNER_MS = 3000;

/** One-click helpers for Hindi content: transliterate to Hinglish, apply the Hindi preset. */
export function useLanguageTools() {
  const replaceSegments = useEditorStore((s) => s.replaceSegments);
  const setLanguage = useEditorStore((s) => s.setLanguage);
  const applyPreset = useEditorStore((s) => s.applyPreset);
  const [showHinglishSuccess, setShowHinglishSuccess] = useState(false);

  const convertToHinglish = () => {
    replaceSegments(mapWords(useEditorStore.getState().segments, devanagariToHinglish));
    setLanguage('hinglish');
    setShowHinglishSuccess(true);
    setTimeout(() => setShowHinglishSuccess(false), SUCCESS_BANNER_MS);
  };

  const applyHindiStyle = () => {
    const preset = PRESETS.find((p) => p.id === HINDI_PRESET_ID) ?? PRESETS[0];
    applyPreset(preset.id, preset.style);
  };

  return { convertToHinglish, applyHindiStyle, showHinglishSuccess };
}
