// The effects / transitions / filters catalog lives in @framity/shared, so the API (the MCP
// connector) offers and checks exactly what the editor can draw.
import { BLEND_MODES as MODES } from '@framity/shared/studio/catalog';
import { shownName } from '../spelling';

export * from '@framity/shared/studio/catalog';
/** [id, name], with the names as the editor shows them (this one wins over the line above). */
export const BLEND_MODES = MODES.map(([id, name]) => [id, shownName(name)]);
