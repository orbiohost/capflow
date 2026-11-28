// Scripts only need DATABASE_URL, so they read server/.env without the full server config checks.
import path from 'path';
import { fileURLToPath } from 'url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
try {
  process.loadEnvFile(path.join(serverDir, '.env'));
} catch {
  // env comes from the environment (Docker)
}
