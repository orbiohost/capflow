import { config } from './config.js';
import { createApp } from './app.js';
import { prisma } from './db.js';
import { startRunner } from './lib/ai/runner.js';
import { scheduleCleanup } from './lib/cleanup.js';
import { scheduleImports } from './lib/imports.js';
import { migrate } from './lib/migrate.js';
import { warnIfClientIsStale } from './lib/prisma-check.js';

warnIfClientIsStale();

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`Framity API listening on http://localhost:${config.port}`);
});

// big uploads on slow connections need time, but don't let idle sockets hang forever
server.requestTimeout = 15 * 60 * 1000;
server.headersTimeout = 60 * 1000;

scheduleCleanup();
scheduleImports();
startRunner(); // AI videos that were being made go on
migrate().catch((err) => console.error('migrate failed:', err.message));

function shutdown() {
  console.log('shutting down...');
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
