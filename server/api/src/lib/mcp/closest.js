// "Did you mean…" for names an assistant spelled wrong.

/** Edits (letters changed, added, missing or swapped) between two short words. */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** The names closest to a wrong one, best first. */
export function closest(name, list, limit = 1) {
  const plain = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const want = plain(name).slice(0, 60);
  if (!want) return [];
  return list.map((n) => {
    const w = plain(n);
    const d = w === want ? 0 : want.length > 3 && w.length > 3 && (w.includes(want) || want.includes(w)) ? 1.5 : distance(want, w);
    return { n, d };
  }).filter(({ n, d }) => d <= Math.max(1, Math.min(3, Math.floor(Math.min(want.length, plain(n).length) / 3)))).sort((a, b) => a.d - b.d).slice(0, limit).map((x) => x.n);
}
export const didYouMean = (name, list) => {
  const [best] = closest(name, list);
  return best ? ` Did you mean "${best}"?` : '';
};
