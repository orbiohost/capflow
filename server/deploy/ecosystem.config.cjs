// PM2 setup for running without Docker. From server/:
//   (cd ../client && npm run build)
//   pm2 start deploy/ecosystem.config.cjs
const path = require('path');

const serverDir = path.resolve(__dirname, '..');
const clientDir = path.resolve(serverDir, '../client');

module.exports = {
  apps: [
    {
      name: 'capflow-api',
      cwd: serverDir,
      script: 'api/src/index.js',
      instances: 1, // rate limits live in memory, so keep a single instance
      env: { NODE_ENV: 'production', PORT: 4000 },
    },
    {
      name: 'capflow-client',
      cwd: clientDir,
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      instances: 1,
      env: { NODE_ENV: 'production', PORT: 3000 },
    },
    {
      name: 'capflow-worker',
      cwd: serverDir,
      script: 'worker/venv/bin/python', // 'worker/venv/Scripts/python.exe' on Windows
      args: 'worker/worker.py',
      instances: 1,
      autorestart: true,
      max_memory_restart: '2G',
      env: { PYTHONUNBUFFERED: '1' },
    },
  ],
};
