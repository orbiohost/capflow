// Tables kept in memory in place of the database, for checks: the part of Prisma's query language the
// routes under test use.
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v === undefined) return true;
  if (k === 'OR') return v.some((w) => matches(row, w));
  if (k.includes('_') && v && typeof v === 'object') return matches(row, v); // a compound key
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('in' in v) return v.in.includes(row[k]);
    if ('gt' in v) return row[k] > v.gt;
    if ('gte' in v) return row[k] >= v.gte;
    if ('lt' in v) return row[k] < v.lt;
    if ('lte' in v) return !!row[k] && row[k] <= v.lte;
    if ('isSet' in v) return (row[k] !== undefined) === v.isSet;
    if ('not' in v) return row[k] !== v.not;
    if ('has' in v) return (row[k] || []).includes(v.has);
    if ('contains' in v) return String(row[k] || '').includes(v.contains);
    throw new Error(`memory-db: ${k} ${JSON.stringify(v)}`);
  }
  return row[k] === v;
});

const changed = (row, data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v?.increment !== undefined ? (row[k] || 0) + v.increment : v?.decrement !== undefined ? row[k] - v.decrement : v]));

/** relations: { field: [table, key] }. Every answer comes a moment later, so calls can overlap. */
export function memoryDb(relations = {}) {
  const tables = {};
  let n = 0;
  const later = (v) => new Promise((r) => setTimeout(r, 1, v));
  const table = (name) => {
    const rows = (tables[name] ||= []);
    const out = (row, { include } = {}) => {
      if (!row) return null;
      const copy = { ...row };
      for (const field of Object.keys(include || {})) {
        const [other, key] = relations[name][field];
        copy[field] = tables[other].find((r) => r.id === row[key]) || null;
      }
      return copy;
    };
    const find = (where) => rows.filter((r) => matches(r, where));
    return {
      findUnique: (q) => later(out(find(q.where)[0], q)),
      findFirst: (q = {}) => later(out(find(q.where)[0], q)),
      findMany: (q = {}) => {
        const list = find(q.where), [by, way] = Object.entries(q.orderBy && !Array.isArray(q.orderBy) ? q.orderBy : {})[0] || [];
        if (by) list.sort((a, b) => (a[by] - b[by] || rows.indexOf(a) - rows.indexOf(b)) * (way === 'desc' ? -1 : 1));
        return later(list.slice(q.skip || 0, (q.skip || 0) + (q.take || list.length)).map((r) => out(r, q)));
      },
      count: (q = {}) => later(find(q.where).length),
      create: (q) => {
        const row = { id: `${name}${++n}`, createdAt: new Date(), ...q.data };
        rows.push(row);
        return later(out(row, q));
      },
      update: (q) => {
        const row = find(q.where)[0];
        if (!row) throw Object.assign(new Error('not found'), { code: 'P2025' });
        return later(out(Object.assign(row, changed(row, q.data)), q));
      },
      updateMany: (q) => later({ count: find(q.where).map((r) => Object.assign(r, changed(r, q.data))).length }),
      upsert(q) {
        return find(q.where).length ? this.update({ ...q, data: q.update }) : this.create({ ...q, data: q.create });
      },
      async delete(q) {
        const row = find(q.where)[0];
        if (!row) throw Object.assign(new Error('not found'), { code: 'P2025' });
        rows.splice(rows.indexOf(row), 1);
        return later({ ...row });
      },
      deleteMany: (q = {}) => {
        const gone = find(q.where);
        for (const r of gone) rows.splice(rows.indexOf(r), 1);
        return later({ count: gone.length });
      },
      aggregate: () => later({ _sum: { size: 0 } }),
    };
  };
  return { tables, table };
}
