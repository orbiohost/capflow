import { useCallback, useEffect, useState } from 'react';
import { withoutFraming } from '@capflow/shared';
import { editorApi } from '../api';
import { toast } from '@/components/ui/dialogs';

/** Presets the signed-in user saved (built-in presets come from @capflow/shared). */
export function useCustomPresets() {
  const [presets, setPresets] = useState([]);

  const refresh = useCallback(async () => {
    try {
      const all = await editorApi.listPresets();
      setPresets(all.filter((preset) => !!preset.userId));
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const save = async (name, style) => {
    try {
      await editorApi.savePreset(name, withoutFraming(style)); // the crop belongs to this video, not the preset
      await refresh();
      toast.success(`Preset "${name}" saved`);
      return true;
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : 'Could not save the preset');
      return false;
    }
  };

  return { presets, save };
}
