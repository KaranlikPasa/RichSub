import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: rootDir,
      stdio: 'inherit',
      ...opts,
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

function waitForPort(port, retries = 60) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const tryConnect = () => {
      attempts++;
      const sock = createServer();
      sock.once('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          resolve();
        } else if (attempts < retries) {
          setTimeout(tryConnect, 250);
        } else {
          reject(err);
        }
      });
      sock.once('listening', () => {
        sock.close(() => {
          if (attempts < retries) setTimeout(tryConnect, 250);
          else reject(new Error('Vite server did not start in time'));
        });
      });
      sock.listen(port, '127.0.0.1');
    };
    tryConnect();
  });
}

async function main() {
  // 1. Ensure native libass daemon is built on Linux
  const nativeBin = path.join(rootDir, 'native', 'bin', process.platform === 'win32' ? 'richsub-assd.exe' : 'richsub-assd');
  if (!existsSync(nativeBin) && process.platform === 'linux') {
    console.log('[RichSub] Building native libass daemon...');
    await run('npm', ['run', 'build:native']);
  }

  // 2. Compile Electron TypeScript
  console.log('[RichSub] Compiling Electron main & preload...');
  await run('npm', ['run', 'build:electron']);

  // 3. Start Vite dev server
  const vite = spawn('npx', ['vite', '--port', '5179', '--strictPort'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  await waitForPort(5179);

  // 4. Launch Electron (prefer system /usr/bin/electron on Linux if npm electron binary was skipped)
  let electronBin = 'electron';
  if (process.platform === 'linux' && existsSync('/usr/bin/electron')) {
    electronBin = '/usr/bin/electron';
  }

  console.log(`[RichSub] Launching Electron (${electronBin})...`);
  const electronArgs = [rootDir];
  if (process.platform === 'linux' && process.env.WAYLAND_DISPLAY) {
    electronArgs.unshift('--ozone-platform-hint=auto');
  }

  const app = spawn(electronBin, electronArgs, {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      RICHSUB_DEV_URL: 'http://127.0.0.1:5179',
    },
  });

  const cleanup = () => {
    vite.kill();
    app.kill();
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  app.on('exit', () => {
    vite.kill();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[RichSub] Dev launch failed:', err);
  process.exit(1);
});
