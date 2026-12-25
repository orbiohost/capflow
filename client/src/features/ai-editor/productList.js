// A list of products from a spreadsheet (saved as CSV, or copied and pasted): one video each.
const COLUMNS = {
  name: /^(name|product|item|title|naam|नाम)/i,
  was: /(was|mrp|old|before|regular|original)/i,
  price: /(price|offer|sale|rate|now|cost|दाम|कीमत)/i,
  photo: /(photo|image|picture|file|pic)/i,
  text: /(text|desc|detail|about|note)/i,
};

function cells(text) {
  const first = text.split('\n')[0], sep = ['\t', ';', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { rows.at(-1).push(cell.trim()); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell.trim()); cell = ''; rows.push([]); } else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}

/** -> [{ name, price, was, text, photo }]. Without a header row: name, price, was. */
export function readProducts(source) {
  const rows = cells(String(source).replace(/^\uFEFF/, ''));
  if (!rows.length) return [];
  const at = {};
  rows[0].forEach((h, i) => { const k = Object.keys(COLUMNS).find((key) => at[key] === undefined && COLUMNS[key].test(h)); if (k) at[k] = i; });
  const headed = at.name !== undefined && !rows[0].some((c) => /^[₹$€£]?\s*\d[\d,.]*$/.test(c));
  const map = headed ? at : { name: 0, price: 1, was: 2 };
  return rows.slice(headed ? 1 : 0).map((r) => Object.fromEntries(Object.keys(COLUMNS).map((k) => [k, map[k] === undefined ? '' : r[map[k]] || '']))).filter((p) => p.name);
}

const plain = (s) => s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
/** The photo of a product: the file named in the list, else one called like the product. */
export const photoFor = (product, files) => files.find((f) => product.photo && plain(f.name) === plain(product.photo)) || files.find((f) => plain(f.name) === plain(product.name)) || files.find((f) => plain(f.name).length > 3 && plain(product.name).includes(plain(f.name))) || null;
