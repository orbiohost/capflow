// Runs a worker Python script with the venv's Python if there is one.
//   npm run worker        -> worker.py
//   npm run gpu:deploy    -> modal_cli.py deploy modal_app.py
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const isWin = process.platform === 'win32';
const venvPython = path.join(here, 'venv', isWin ? 'Scripts' : 'bin', isWin ? 'python.exe' : 'python');
const python = fs.existsSync(venvPython) ? venvPython : 'python';

const [script = 'worker.py', ...args] = process.argv.slice(2);
const child = spawn(python, [path.join(here, script), ...args], { stdio: 'inherit', cwd: here });

child.on('exit', (code) => process.exit(code ?? 0));
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
