/** Colour helpers used by the editor preview. */

// Parse #RGB, #RRGGBB, #RRGGBBAA, rgb() and rgba() into hex + alpha
export function parseColor(input) {
  const value = (input || '').trim();
  const rgba = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (rgba) {
    const toHex = (n) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, '0');
    return {
      hex: `${toHex(rgba[1])}${toHex(rgba[2])}${toHex(rgba[3])}`.toUpperCase(),
      alpha: rgba[4] !== undefined ? Math.max(0, Math.min(1, parseFloat(rgba[4]))) : 1,
    };
  }

  let clean = value.replace('#', '');
  if (clean.length === 3) {
    clean = clean.split('').map(c => c + c).join('');
  }
  let alpha = 1;
  if (clean.length === 8) {
    alpha = parseInt(clean.substring(6, 8), 16) / 255;
    clean = clean.substring(0, 6);
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    clean = 'FFFFFF';
  }
  return { hex: clean.toUpperCase(), alpha };
}

// Readable text color (black or white) on top of the given background
export function getContrastTextColor(background) {
  const { hex } = parseColor(background);
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#000000' : '#FFFFFF';
}
