import { STABILIZE_METHODS, faceTrack, repairRollingShutter, rotoBrushLayer, trackCornerPin, trackMaskItems, trackMotion, warpStabilize } from './tracking';
import { contentAwareFill } from './fillLayer';
import { cameraTrack } from './camtrack';
import { pickRoto } from './roto';
import { DEPTH_USES, depthMap, upscaleLayer } from './aiVideo';
import { audioToKeyframes, levelsOf } from './assistants';
import { renderMix } from '../engine/audio';
import { addEssential, clipFromTemplate, essentialsOf, templateFrom } from './essentials';
import { askChoice, askConfirm, askText, pickFiles } from '../components/ui';
import { buildBarChart, columnsOf, readDataFile } from './data';
import { commitComp, placeOnTop } from './comp';
import { S } from './compShared';

/** The Advanced timeline's tool menus: Tracker & AI, Essential Graphics, data files, audio to keyframes. */
export function makeCompTools({ doc, comp, path, fps, W, H, setOpen, compTime }) {
  /** Tracker & AI tools for the selected footage layer (a second selected layer gets the corner pin). */
  const trackMenu = (ids) => {
    const clips = ids.map((id) => comp.clips.find((c) => c.id === id)).filter(Boolean);
    const footage = clips.find((c) => c.kind === 'video');
    const other = clips.find((c) => c !== footage && c.kind !== 'audio');
    const off = !footage;
    return [
      off && { label: 'Select a video layer first', disabled: true },
      { label: 'Track Motion (one point → null)', disabled: off, onClick: () => trackMotion(footage.id) },
      { label: 'Two-Point Track (move, turn, scale → null)', disabled: off, onClick: () => trackMotion(footage.id, true) },
      { label: other ? `Corner Pin onto “${other.name || other.kind}”` : 'Corner Pin (planar, onto a new solid)', disabled: off, onClick: () => trackCornerPin(footage.id, other?.id) },
      '-',
      { label: '3D Camera Tracker (solve the camera → Camera layer)', disabled: off, onClick: () => cameraTrack(footage.id) },
      { label: 'Warp Stabilizer', disabled: off, items: STABILIZE_METHODS.map(([method, name]) => ({ label: name, items: [['Low smoothness', 25], ['Medium', 50], ['High', 90]].map(([l, v]) => ({ label: l, onClick: () => warpStabilize(footage.id, v, null, { method }) })) })) },
      { label: 'Rolling Shutter Repair (straighten what leans in pans)', disabled: off, onClick: () => repairRollingShutter(footage.id) },
      '-',
      { label: 'Face Tracking (outline mask)', disabled: off, onClick: () => faceTrack(footage.id, 'outline') },
      { label: 'Face Tracking (eye, nose, mouth nulls)', disabled: off, onClick: () => faceTrack(footage.id, 'features') },
      { label: 'Roto Brush (paint on the subject to cut it out)', disabled: off, onClick: () => pickRoto(footage.id) },
      { label: 'Outline Mask from Subject (one click → mask)', disabled: off, onClick: () => rotoBrushLayer(footage.id) },
      '-',
      { label: 'Depth (AI: how far everything is)', disabled: off, items: DEPTH_USES.map(([fx, label]) => ({ label, onClick: () => depthMap(footage.id, fx) })) },
      { label: 'Upscale (AI: more pixels, sharp)', disabled: off, items: [2, 4].map((n) => ({ label: `${n}×`, onClick: () => upscaleLayer(footage.id, n) })) },
      '-',
      { label: 'Content-Aware Fill (remove what a mask covers)', disabled: off || !footage?.masks?.length, items: (footage?.masks || []).map((m) => ({
        label: m.name,
        items: [
          { label: 'Object (fill from other frames)', onClick: () => contentAwareFill(footage.id, m.id, { method: 'object' }) },
          { label: 'Edge Blend (spread the edges, for still shots)', onClick: () => contentAwareFill(footage.id, m.id, { method: 'edge' }) },
        ],
      })) },
      footage && !footage.masks?.length && { label: '…draw a mask around the object first (it can be tracked)', disabled: true },
      footage?.masks?.length && '-',
      ...(footage?.masks || []).map((m) => ({ label: `Track ${m.name}`, items: trackMaskItems(footage, m, other) })),
    ];
  };

  // ---- Essential Graphics: this comp's exposed properties live on the compound clip that holds it
  const last = comp.chain[comp.chain.length - 1];
  const owner = comp.root ? null : last.clip || { kind: 'compound', name: last.name, duration: comp.duration, in: 0, nested: comp.holder };
  const expose = (layer, type, key, label) => {
    commitComp(path, (cd, c) => void addEssential(c.holder, layer, type, key, label));
    S().notify(`Added “${label}” to Customize. Select this comp's layer in its parent to set it (Properties > Customize).`);
  };
  const editEssentials = (fn) =>
    commitComp(path, (cd, c) => {
      const use = c.chain[c.chain.length - 1].clip;
      if (c.holder.essentials) fn(c.holder.essentials, use || {});
    });
  const essentialsMenu = () => {
    const list = essentialsOf(owner);
    return [
      !list.length && { label: 'Nothing exposed yet: right-click a property or a layer → Add to Customize', disabled: true },
      ...list.map((e, i) => ({
        label: e.label,
        items: [
          { label: 'Rename…', onClick: async () => {
            const name = await askText({ title: 'Rename control', label: 'Name shown in the template', value: e.label });
            if (name) editEssentials((l) => (l.find((x) => x.id === e.id).label = name));
          } },
          { label: 'Move up', disabled: i === 0, onClick: () => editEssentials((l) => l.splice(i - 1, 0, ...l.splice(i, 1))) },
          { label: 'Move down', disabled: i === list.length - 1, onClick: () => editEssentials((l) => l.splice(i + 1, 0, ...l.splice(i, 1))) },
          '-',
          { label: 'Remove', danger: true, onClick: () => editEssentials((l, o) => {
            l.splice(i, 1);
            if (o.essentialValues) delete o.essentialValues[e.id];
          }) },
        ],
      })),
      '-',
      { label: 'Save this composition as a Motion Graphics template…', onClick: () => saveTemplate(owner) },
    ];
  };
  const saveTemplate = async (clip) => {
    const name = await askText({ title: 'Save Motion Graphics template', label: 'Template name', value: clip.name || 'Template' });
    if (!name) return;
    const tpl = templateFrom(clip, name);
    S().setPref('mogrts', [...(S().prefs.mogrts || []).filter((t) => t.name !== name), tpl]);
    S().notify(tpl.media.length ? `Saved “${name}”. It uses media files from this project, which other projects won't have.` : `Saved “${name}”. Add it from + Layer → From template, or the Templates panel in Basic mode.`);
  };
  const insertTemplate = (tpl) => {
    const id = commitComp(path, (cd) => {
      const clip = clipFromTemplate(tpl);
      clip.start = Math.max(0, compTime());
      return placeOnTop(cd, clip);
    });
    if (id) S().select([id]);
  };

  // ---- data files (CSV / JSON) that expressions read with data("name") ----
  const sources = doc.dataSources || [];
  const importData = async (replace) => {
    const [file] = await pickFiles({ accept: '.csv,.json,.tsv,.txt', multiple: false });
    if (!file) return;
    try {
      const src = await readDataFile(file);
      S().commit((d) => {
        d.dataSources ||= [];
        if (replace) {
          // same name as before, so the expressions that read it keep working
          const i = d.dataSources.findIndex((x) => x.id === replace.id);
          if (i >= 0) d.dataSources[i] = { ...src, id: replace.id, name: replace.name };
        } else {
          let name = src.name, n = 2;
          while (d.dataSources.some((x) => x.name === name)) name = src.name.replace(/(\.[^.]+)?$/, ` ${n++}$1`);
          d.dataSources.push({ ...src, name });
        }
      });
      S().notify(replace ? `Updated ${replace.name}: everything linked to it follows` : `Imported ${file.name}. Use data("${file.name}") in an expression.`);
    } catch (err) {
      S().notify(`${file.name}: ${err.message}`, 'error');
    }
  };
  const chart = async (src) => {
    const cols = columnsOf(src.rows);
    const nums = cols.filter((c) => c.numeric);
    if (!nums.length) return S().notify(`${src.name} has no column of numbers to chart`, 'error');
    const value = nums.length === 1 ? nums[0].key : await askChoice({ title: 'Bar chart', message: 'Which column sets the bar heights?', options: nums.map((c) => ({ value: c.key, label: c.key })) });
    if (!value) return;
    const others = cols.filter((c) => c.key !== value);
    const label = others.length <= 1 ? others[0]?.key ?? value : await askChoice({ title: 'Bar chart', message: 'Which column names the bars?', options: others.map((c) => ({ value: c.key, label: c.key })) });
    if (!label) return;
    if (src.rows.length > 40 && !(await askConfirm({ title: 'Bar chart', message: `${src.rows.length} rows make ${src.rows.length * 3} layers. Continue?`, confirmLabel: 'Make chart' }))) return;
    const ids = commitComp(path, (cd, c, d) => buildBarChart(cd, c, src, label, value, W, H, c.holder.workArea));
    if (ids?.length) S().select(ids);
    S().notify(`Bar chart from ${src.name}: edit the file (Data → Replace) and the chart follows`);
  };
  const dataMenu = () => [
    { label: 'Import CSV or JSON…', onClick: () => importData(null) },
    sources.length > 0 && '-',
    ...sources.map((src) => ({
      label: `${src.name} (${Array.isArray(src.rows) ? `${src.rows.length} rows` : 'object'})`,
      items: [
        Array.isArray(src.rows) && { label: 'Make a bar chart…', onClick: () => chart(src) },
        { label: 'Copy expression', onClick: () => {
          const col = columnsOf(src.rows)[0]?.key;
          const code = Array.isArray(src.rows) && col ? `data(${JSON.stringify(src.name)})[0][${JSON.stringify(col)}]` : `data(${JSON.stringify(src.name)})`;
          navigator.clipboard?.writeText(code);
          S().notify(`Copied: ${code}`);
        } },
        { label: 'Replace with a new version…', onClick: () => importData(src) },
        '-',
        { label: 'Remove', danger: true, onClick: () => S().commit((d) => (d.dataSources = (d.dataSources || []).filter((x) => x.id !== src.id))) },
      ],
    })),
  ];

  /** Convert Audio to Keyframes: the comp's loudness (both, left, right) and bands per frame on a null's sliders. */
  const audioKeys = async () => {
    const d = S().doc;
    const view = comp.root ? d : { ...d, tracks: comp.tracks, clips: comp.clips };
    try {
      const mix = await renderMix(view, 0, comp.duration);
      if (!mix) return S().notify('This composition has no sound', 'error');
      const id = commitComp(path, (cd) => audioToKeyframes(cd, levelsOf(mix, fps), comp.duration));
      if (id) {
        S().select([id]);
        setOpen((o) => ({ ...o, [id]: 'all' }));
      }
      S().notify('Added “Audio Amplitude” (Both / Left / Right Channel, Bass, Mids, Highs): link properties to a slider, e.g. 100 + effect("Bass")()');
    } catch (err) {
      S().notify(`Couldn't read the audio: ${err.message}`, 'error');
    }
  };
  return { trackMenu, owner, expose, essentialsMenu, saveTemplate, insertTemplate, sources, dataMenu, audioKeys };
}
