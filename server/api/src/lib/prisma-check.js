// The generated Prisma client must match api/prisma/schema.prisma. On Windows `prisma generate`
// cannot replace the query engine while the API runs (the file is locked), so a schema change can
// leave an old client behind: every query that names a new field then fails with a 500
// ("Unknown argument ..."). This says so loudly at startup instead.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Prisma } from '@prisma/client';

const schemaPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../prisma/schema.prisma');

/** { Model: Set(field names) } from the schema file */
function schemaFields(text) {
  const models = {};
  for (const [, name, body] of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    models[name] = new Set(
      body
        .split(/\r?\n/)
        .map((line) => line.replace(/\/\/.*$/, '').trim())
        .filter((line) => line && !line.startsWith('@@'))
        .map((line) => line.split(/\s+/)[0]),
    );
  }
  return models;
}

/** Names like "ImportJob.clipStart" that the schema has and the generated client lacks. */
export function missingFromClient() {
  let text;
  try {
    text = fs.readFileSync(schemaPath, 'utf8');
  } catch {
    return [];
  }
  const generated = new Map((Prisma.dmmf?.datamodel?.models || []).map((m) => [m.name, new Set(m.fields.map((f) => f.name))]));
  const missing = [];
  for (const [model, fields] of Object.entries(schemaFields(text))) {
    const have = generated.get(model);
    if (!have) {
      missing.push(model);
      continue;
    }
    for (const f of fields) if (!have.has(f)) missing.push(`${model}.${f}`);
  }
  return missing;
}

export function warnIfClientIsStale() {
  const missing = missingFromClient();
  if (!missing.length) return;
  const line = '!'.repeat(78);
  console.error(
    `\n${line}\nThe Prisma client is older than api/prisma/schema.prisma. Missing: ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ', …' : ''}\n` +
      `Requests that use these fields will fail. Stop the API, run "npx prisma generate" in server/, then start it again.\n${line}\n`,
  );
}
