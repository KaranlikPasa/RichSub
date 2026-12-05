import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

let electronBin = 'electron';
if (process.platform === 'linux' && existsSync('/usr/bin/electron')) {
  electronBin = '/usr/bin/electron';
}

const args = [rootDir];
if (process.platform === 'linux' && process.env.WAYLAND_DISPLAY) {
  args.unshift('--ozone-platform-hint=auto');
}

const child = spawn(electronBin, args, {
  cwd: rootDir,
  stdio: 'inherit',
});

child.on('exit', (code) => process.exit(code ?? 0));
