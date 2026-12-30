import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The Windows installer build once died at its very last step with
// `io: No such host is known. (os error 11001)`: Tauri wanted to download NSIS and the WebView2
// runtime, and the build machine had no route out. Everything the compile had produced was already
// correct — only the download failed — and the build script's own preflight had promised to warn
// about exactly this, but it passed `undefined` for the cache root and so never looked. These are
// the answers that have to keep working: the default locations, the seeding of files an operator
// already has, and the reading of a fixed runtime's folder name.

// The dynamic import keeps this file loadable before the module's own CLI guard runs, and the
// `.ts` suffix is what tsx resolves at run time (tsc sees the plain specifier below).
const script = () => import('../scripts/bundler-cache');

test('the cache root follows each platform, and TAURI_CACHE_DIR still wins', async () => {
  const { defaultCacheRoot } = await script();
  assert.equal(
    defaultCacheRoot('win32', { LOCALAPPDATA: 'C:\\Users\\o\\AppData\\Local' } as never),
    'C:\\Users\\o\\AppData\\Local',
  );
  assert.equal(defaultCacheRoot('linux', { HOME: '/home/o' } as never), '/home/o/.cache');
  assert.equal(defaultCacheRoot('linux', { HOME: '/home/o', XDG_CACHE_HOME: '/x' } as never), '/x');
  assert.equal(defaultCacheRoot('darwin', { HOME: '/Users/o' } as never), '/Users/o/Library/Caches');
  assert.equal(
    defaultCacheRoot('linux', { HOME: '/home/o', TAURI_CACHE_DIR: '/chosen' } as never),
    '/chosen',
  );
});

test('a WebView2 installer is seeded where the bundler looks, keyed by its own hash', async () => {
  const { seedWebview2, toolsetStatus } = await script();
  const root = await mkdtemp(join(tmpdir(), 'bonyaad-tools-'));
  const installer = join(root, 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe');
  await writeFile(installer, 'not really an installer, but the bytes are what get hashed');
  const placed = await seedWebview2(root, installer, { arch: 'x64', cacheRoot: root });
  const digest = createHash('sha256')
    .update(await readFile(installer))
    .digest('hex');
  assert.equal(placed, join(root, 'tauri', 'x64', digest, 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe'));
  // The same check the preflight uses now sees the file it seeded.
  const status = await toolsetStatus(root, { arch: 'x64', cacheRoot: root });
  assert.equal(status.webview2, placed);
  assert.equal(status.nsis, false, 'no NSIS yet, so a --offline build is still refused');
});

test('an NSIS folder is copied, and a folder that is not NSIS is refused with a sentence', async () => {
  const { seedNsis, toolsetStatus } = await script();
  const root = await mkdtemp(join(tmpdir(), 'bonyaad-nsis-'));
  const stock = join(root, 'stock-nsis');
  await mkdir(join(stock, 'Bin'), { recursive: true });
  await writeFile(join(stock, 'Bin', 'makensis.exe'), 'MZ');
  const target = await seedNsis(root, stock, { cacheRoot: root });
  assert.equal(target, join(root, 'tauri', 'NSIS'));
  assert.equal((await toolsetStatus(root, { cacheRoot: root })).nsis, true);
  const empty = join(root, 'looks-like-nsis');
  await mkdir(empty, { recursive: true });
  await assert.rejects(() => seedNsis(root, empty, { cacheRoot: root }), /makensis\.exe/);
});

test('a fixed WebView2 runtime is read from its folder name, never guessed', async () => {
  const { fixedRuntimeDirectory, fixedRuntimeStatus } = await script();
  const root = await mkdtemp(join(tmpdir(), 'bonyaad-fixed-'));
  const folder = fixedRuntimeDirectory(root);
  assert.equal(await fixedRuntimeStatus(root), null, 'an absent folder is absent');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'msedgewebview2.exe'), 'MZ');
  // The folder the cab extracts is named after the version and the architecture; without that name
  // the build cannot know which machine it is packaging for.
  assert.deepEqual(await fixedRuntimeStatus(root), { arch: null, version: 'unknown' });
});

test('the local installer brings the small WebView2 mode by default, and the offline one on request', async () => {
  // The 338 MB installer came from `offlineInstaller` being the --local default: it embedded a
  // second copy of Windows' own browser engine. The checked-in default is `downloadBootstrapper`
  // (Tauri's installer checks the registry and downloads nothing when WebView2 is already there),
  // and the offline mode stays reachable behind `--offline-webview` for a PC with neither
  // internet nor WebView2.
  const root = fileURLToPath(new URL('../', import.meta.url));
  const config = JSON.parse(await readFile(join(root, 'src-tauri/tauri.conf.json'), 'utf8')) as {
    bundle: { windows: { webviewInstallMode: { type: string; silent?: boolean } } };
  };
  assert.equal(
    config.bundle.windows.webviewInstallMode.type,
    'downloadBootstrapper',
    'the checked-in installer config must not embed the full WebView2 installer',
  );
  const script = await readFile(join(root, 'scripts/desktop.mjs'), 'utf8');
  // The three explicit choices all exist and select distinct modes.
  for (const [flag, mode] of [
    ['--offline-webview', 'offlineInstaller'],
    ['--embed-webview', 'embedBootstrapper'],
    ['--fixed-runtime', 'fixedRuntime'],
  ] as const) {
    assert.ok(script.includes(`'${flag}'`), `${flag} must be accepted`);
    assert.ok(
      script.includes(`type: '${mode}'`) || script.includes(`type: '${mode}', path:`),
      `${flag} must select ${mode}`,
    );
  }
  // `--online-webview` was the old escape hatch out of the heavy default; with the default flipped it
  // has no meaning and must not linger as a silently ignored flag.
  assert.ok(!script.includes('--online-webview'));
});
