// The tool arguments as every AI app can read them. Some providers refuse a whole request over one
// field they don't understand (a list of types, a number enum, a field or list without a type), so
// what tools/list sends keeps to the common part of JSON Schema. The tools themselves still accept
// everything they did: they check their own arguments.

/** Some values are more than one thing: a colour or a gradient, a name or a curve. */
export const anyOf = (description, ...options) => ({ ...(description ? { description } : {}), anyOf: options });

const FOR_TYPE = { object: ['properties', 'required', 'additionalProperties'], array: ['items', 'minItems', 'maxItems'], string: ['enum'], number: ['minimum', 'maximum'], integer: ['minimum', 'maximum'] };
const SPECIFIC = new Set(Object.values(FOR_TYPE).flat());

/** ["object", "null"] -> anyOf, with each setting kept on the type it belongs to. */
function splitTypes(s) {
  const rest = Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'type' && !SPECIFIC.has(k)));
  return {
    ...rest,
    anyOf: s.type.map((type) => {
      const own = Object.fromEntries((FOR_TYPE[type] || []).filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
      if (own.enum) own.enum = own.enum.filter((v) => typeof v === 'string');
      return { type, ...own };
    }),
  };
}

export function portable(schema) {
  let s = { ...schema };
  if (Array.isArray(s.type)) s = splitTypes(s);
  if (s.enum && s.enum.some((v) => typeof v !== 'string')) {
    const note = `One of ${s.enum.join(', ')}`;
    s.description = s.description ? `${s.description}. ${note}` : note;
    delete s.enum;
  }
  if (s.properties) s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, portable(v)]));
  if (s.items) s.items = portable(s.items);
  if (s.anyOf) s.anyOf = s.anyOf.map(portable);
  return s;
}

/** What is still wrong with a portable schema, as "path: problem" (scripts/check-mcp.js). */
export function schemaProblems(s, path) {
  if (!s || typeof s !== 'object') return [`${path}: not a schema`];
  const out = [];
  if (s.anyOf) return s.anyOf.flatMap((o, i) => schemaProblems(o, `${path}|${i + 1}`));
  if (typeof s.type !== 'string') out.push(`${path}: ${Array.isArray(s.type) ? 'several types' : 'no type'}`);
  if (s.enum?.some((v) => typeof v !== 'string')) out.push(`${path}: an enum of something else than text`);
  if (s.type === 'array' && !s.items) out.push(`${path}: a list that does not say of what`);
  for (const k of s.required || []) if (!s.properties?.[k]) out.push(`${path}: requires "${k}", which it does not have`);
  for (const [k, v] of Object.entries(s.properties || {})) out.push(...schemaProblems(v, `${path}.${k}`));
  if (s.items) out.push(...schemaProblems(s.items, `${path}[]`));
  return out;
}
