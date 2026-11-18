import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const check = process.argv.includes('--check');
if (!check && process.platform !== 'win32') {
  console.error(
    'Build the NSIS installer on Windows with Rust MSVC and C++ Build Tools. Use --check on other hosts.',
  );
  process.exit(1);
}
let origin;
try {
  const url = new URL(process.env.CONSTRUCTION_URL ?? '');
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error();
  origin = url.origin;
} catch {
  console.error(
    'Set CONSTRUCTION_URL to the HTTPS origin of the server, e.g. https://construction.example.com, without credentials, paths, or query strings.',
  );
  process.exit(1);
}
const config = JSON.parse(await readFile(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const merged = {
  ...config,
  app: { ...config.app, windows: [{ ...config.app.windows[0], url: `${origin}/` }] },
  bundle: {
    ...config.bundle,
    windows: {
      ...config.bundle.windows,
      webviewInstallMode: process.argv.includes('--offline-webview')
        ? { type: 'offlineInstaller', silent: true }
        : config.bundle.windows.webviewInstallMode,
    },
  },
};
if (check) {
  console.log(JSON.stringify(merged, null, 2));
} else {
  const require = createRequire(import.meta.url);
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  const cli = require.resolve('@tauri-apps/cli/tauri.js');
  const target = process.argv.includes('--arm64') ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  const result = spawnSync(
    process.execPath,
    [cli, 'build', '--target', target, '--ci', '--config', JSON.stringify(merged)],
    { cwd, stdio: 'inherit' },
  );
  if (result.error) console.error(result.error.message);
  process.exitCode = result.status ?? 1;
}
