// Tables kept in memory in place of the database, for checks: the part of Prisma's query language the
// routes under test use.
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => {
  if (v === undefined) return true;
  if (k === 'OR') return v.some((w) => matches(row, w));
  if (k.includes('_') && v && typeof v === 'object') return matches(row, v); // a compound key
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('in' in v) return v.in.includes(row[k]);
    if ('has' in v) return (row[k] || []).includes(v.has);
    if ('contains' in v) return String(row[k] || '').includes(v.contains);
    throw new Error(`memory-db: ${k} ${JSON.stringify(v)}`);
  }
  return row[k] === v;
});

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
      findMany: (q = {}) => later(find(q.where).map((r) => out(r, q))),
      count: (q = {}) => later(find(q.where).length),
      create: (q) => {
        const row = { id: `${name}${++n}`, createdAt: new Date(), ...q.data };
        rows.push(row);
        return later(out(row, q));
      },
      update: (q) => {
        const row = find(q.where)[0];
        if (!row) throw Object.assign(new Error('not found'), { code: 'P2025' });
        return later(out(Object.assign(row, q.data), q));
      },
      updateMany: (q) => later({ count: find(q.where).map((r) => Object.assign(r, q.data)).length }),
      upsert(q) {
        return find(q.where).length ? this.update({ ...q, data: q.update }) : this.create({ ...q, data: q.create });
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
