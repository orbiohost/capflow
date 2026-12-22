/** Parse an Adobe / Resolve .cube file. */
export function parseCube(text) {
  let size = 0;
  const data = [];
  let domainMin = [0, 0, 0];
  let domainMax = [1, 1, 1];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('LUT_3D_SIZE')) size = parseInt(line.split(/\s+/)[1], 10);
    else if (line.startsWith('DOMAIN_MIN')) domainMin = line.split(/\s+/).slice(1).map(Number);
    else if (line.startsWith('DOMAIN_MAX')) domainMax = line.split(/\s+/).slice(1).map(Number);
    else if (/^[-\d.]/.test(line)) {
      const v = line.split(/\s+/).map(Number);
      if (v.length >= 3) data.push(...v.slice(0, 3).map((x, i) => (x - domainMin[i]) / (domainMax[i] - domainMin[i] || 1)));
    }
  }
  if (!size || data.length < size * size * size * 3) throw new Error('Not a valid 3D .cube LUT');
  return { size, data: data.slice(0, size * size * size * 3).map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255)) };
}
