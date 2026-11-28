// Runs the Prisma CLI with server/.env loaded, e.g. `npm run db:push`.
// (Prisma only looks for .env next to the schema or package.json, so make sure it sees ours.)
import './load-env.js';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const cli = require.resolve('prisma/build/index.js');

const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(result.status ?? 1);
