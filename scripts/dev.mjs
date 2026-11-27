import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const npxBin = isWindows ? 'npx.cmd' : 'npx';

const api = spawn(npxBin, ['tsx', 'server/index.ts'], {
  stdio: 'inherit',
  shell: isWindows,
  env: { ...process.env, API_PORT: process.env.API_PORT || '3001' },
});

const web = spawn(npxBin, ['vite', '--port=3000', '--host=0.0.0.0'], {
  stdio: 'inherit',
  shell: isWindows,
  env: { ...process.env },
});

const shutdown = (code = 0) => {
  try {
    api.kill();
  } catch {}
  try {
    web.kill();
  } catch {}
  process.exit(code);
};

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

api.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});
web.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});
