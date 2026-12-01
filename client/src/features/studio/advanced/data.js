/*
 * Data-driven animation: CSV / JSON files imported into the project (doc.dataSources) that
 * expressions read with data("name") (see engine/expressions.js), plus a bar chart builder whose
 * bars and labels are tied to a data file by expressions, so editing the data updates the chart.
 */
import { makeClip, uid } from '../model';
import { placeOnTop } from './comp';

/** RFC 4180-ish CSV: quoted fields, "" escapes, commas / semicolons / tabs. Numbers become numbers. */
export function parseCsv(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const sep = [',', ';', '\t'].map((c) => [c, firstLine.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) (row.push(field), (field = ''));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((x) => x !== '')) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h, i) => h.trim() || `col${i + 1}`);
  const num = (v) => {
    const s = v.trim();
    return s !== '' && /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s.replace(/,/g, '')) ? Number(s.replace(/,/g, '')) : s;
  };
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, num(r[i] ?? '')])));
}

/** A data source from a picked file. */
export async function readDataFile(file) {
  const text = await file.text();
  const isJson = /\.json$/i.test(file.name) || /^\s*[[{]/.test(text);
  const rows = isJson ? JSON.parse(text) : parseCsv(text);
  if (rows == null || typeof rows !== 'object') throw new Error(`${file.name} has no rows or fields`);
  return { id: uid('data_'), name: file.name, kind: isJson ? 'json' : 'csv', rows };
}

/** Columns of a row list and which of them hold numbers. */
export function columnsOf(rows) {
  if (!Array.isArray(rows) || !rows.length || typeof rows[0] !== 'object') return [];
  return Object.keys(rows[0]).map((k) => ({ key: k, numeric: rows.every((r) => typeof r[k] === 'number') }));
}

/**
 * A bar chart: one rectangle per row (height from `valueKey`) and a label under each (from
 * `labelKey`), all reading the data file through expressions, growing in over `grow` seconds.
 */
export function buildBarChart(cd, comp, source, labelKey, valueKey, W, H, workArea) {
  const rows = source.rows;
  const n = rows.length;
  const max = Math.max(1e-9, ...rows.map((r) => Number(r[valueKey]) || 0));
  const PH = 1080; // shape sizes are in 1080-high design units
  const span = { start: workArea?.end > workArea?.start ? workArea.start : 0 };
  const dur = Math.max(1, (workArea?.end > workArea?.start ? workArea.end - workArea.start : comp.duration));
  const left = 0.12, right = 0.88, base = 0.82, top = 0.18;
  const slot = (right - left) / n;
  const barW = Math.min(220, (slot * W * 0.7 * PH) / H);
  const ref = (i, key) => `data(${JSON.stringify(source.name)})[${i}][${JSON.stringify(key)}]`;
  const colors = ['#ff6b35', '#ff3377', '#7c5cff', '#2f9bff', '#30d158', '#ffd60a'];
  const ids = [];
  rows.forEach((r, i) => {
    const cx = left + slot * (i + 0.5);
    const stagger = 0.12 * i;
    // height in design units, grown in with an ease; the bar stands on the baseline
    const grow = `ease(time, inPoint + ${stagger.toFixed(2)}, inPoint + ${(stagger + 1).toFixed(2)}, 0, 1)`;
    const heightExpr = `${ref(i, valueKey)} / ${max} * ${((base - top) * PH).toFixed(1)} * ${grow}`;
    const bar = makeClip('shape', {
      name: `Bar ${i + 1}`,
      start: span.start,
      duration: dur,
      shape: { type: 'rect', fill: colors[i % colors.length], w: barW, h: 1 },
      transform: { x: cx - 0.5, y: base - 0.5, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, ax: 0, ay: 0 },
      expr: {
        'shape.size': { code: `[value[0], ${heightExpr}]`, on: true },
        // keep the bar's foot on the baseline while it grows
        position: { code: `h = ${heightExpr} * thisComp.height / 1080\n[value[0], ${(base * H).toFixed(1)} / ${H} * thisComp.height - h / 2]`, on: true },
      },
    });
    ids.push(placeOnTop(cd, bar));
    const label = makeClip('text', {
      name: `Label ${i + 1}`,
      start: span.start,
      duration: dur,
      text: { content: String(r[labelKey] ?? ''), size: 34, weight: 700, color: '#ffffff', shadow: false },
      transform: { x: cx - 0.5, y: base + 0.05 - 0.5, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, ax: 0, ay: 0 },
      expr: { text: { code: `${ref(i, labelKey)} + ""`, on: true } },
    });
    ids.push(placeOnTop(cd, label));
    const value = makeClip('text', {
      name: `Value ${i + 1}`,
      start: span.start,
      duration: dur,
      text: { content: String(r[valueKey] ?? ''), size: 30, weight: 800, color: '#ffffff', shadow: false },
      transform: { x: cx - 0.5, y: base - 0.5, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, ax: 0, ay: 0 },
      expr: {
        // counts up with the bar, and rides on top of it
        text: { code: `Math.round(${ref(i, valueKey)} * ${grow}) + ""`, on: true },
        position: { code: `h = ${heightExpr} * thisComp.height / 1080\n[value[0], ${(base * H).toFixed(1)} / ${H} * thisComp.height - h - 28]`, on: true },
      },
    });
    ids.push(placeOnTop(cd, value));
  });
  return ids;
}
