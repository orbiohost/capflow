// npm run importer: runs the Video downloader's importer (importer.py) with importer/venv's Python
// if there is one, and the worker's code on the path (it shares S3 and database access).
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const isWin = process.platform === 'win32';
const venvPython = path.join(here, 'venv', isWin ? 'Scripts' : 'bin', isWin ? 'python.exe' : 'python');
const python = fs.existsSync(venvPython) ? venvPython : 'python';
const PYTHONPATH = [path.join(here, '..', 'worker'), here, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter);

// the venv's own programs first: Deno (from requirements.txt) is how yt-dlp solves YouTube's challenges
const venvBin = path.join(here, 'venv', isWin ? 'Scripts' : 'bin');
const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
const PATH = [venvBin, process.env[pathKey]].filter(Boolean).join(path.delimiter);

const child = spawn(python, [path.join(here, 'importer.py')], {
  stdio: 'inherit',
  cwd: here,
  env: { ...process.env, [pathKey]: PATH, PYTHONPATH, PYTHONUNBUFFERED: '1' },
});

child.on('exit', (code) => process.exit(code ?? 0));
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
