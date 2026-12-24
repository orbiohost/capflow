/** Loading a .cube colour table into the project (Colour tab, Apply Color LUT). */
import { useOpenStudio as useStudio } from '../../store';
import { uid } from '../../model';
import { parseCube } from '../../engine/gl';
import { pickFiles } from '../ui';

/** Asks for a file, keeps it with the project and runs then(lut). */
export async function loadLut(then) {
  const [file] = await pickFiles({ accept: '.cube', multiple: false });
  if (!file) return;
  try {
    const lut = { id: uid('lut_'), name: file.name.replace(/\.cube$/i, ''), ...parseCube(await file.text()) };
    useStudio.getState().commit((d) => { d.luts = [...(d.luts || []), lut]; });
    then(lut);
  } catch (e) {
    useStudio.getState().notify(e.message, 'error');
  }
}
