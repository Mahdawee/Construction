import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Tauri's bundler keeps the tools it downloads in a cache: NSIS (to build the setup.exe), the
// nsis_tauri_utils plugin, and — only for `--offline-webview` — the ~250–280 MB Microsoft WebView2
// offline installer. They are fetched once on a machine that has never built and reused afterwards,
// so a build with a warm cache needs no network at all. The default `downloadBootstrapper` mode
// needs nothing beyond NSIS: the ~2 MB bootstrapper is fetched by the customer's installer only if
// the PC has no WebView2. Knowing where the cache is lets an operator copy it to an air-gapped
// build machine instead of discovering the gap after the compile.

/** `bundle.useLocalToolsDir: true` moves the cache here; otherwise it is under the user cache. */
export function toolsDirectory(
  cwd: string,
  { localTools = false, cacheRoot }: { localTools?: boolean; cacheRoot?: string } = {},
) {
  if (localTools) return join(cwd, 'src-tauri', 'target', '.tauri');
  if (cacheRoot) return join(cacheRoot, 'tauri');
  // `TAURI_CACHE_DIR` is Tauri's own switch and names its folder directly; the platform default
  // (`%LOCALAPPDATA%`, `~/.cache`, `~/Library/Caches`) is the parent of that folder.
  const root = process.env.TAURI_CACHE_DIR;
  if (!root) return null;
  return root;
}

export interface ToolsetStatus {
  /** Where the bundler expects to find its tools, or null when it cannot be determined. */
  directory: string | null;
  nsis: boolean;
  webview2: string | null;
  complete: boolean;
}

/**
 * Where a build machine keeps Tauri's bundler cache when nobody says otherwise.
 *
 * Windows: `%LOCALAPPDATA%\tauri` — Tauri's own default. Linux/macOS: `<home>/.cache/tauri`, its
 * `dirs::cache_dir()`. The build script passed `undefined` here before, so the check that is
 * supposed to warn *before* a compile never saw a directory and always reported the cache as
 * missing. `TAURI_CACHE_DIR` still wins when it is set.
 */
export function defaultCacheRoot(platform: string = process.platform, env = process.env) {
  // The *parent* of Tauri's own folder: `toolsDirectory` appends `tauri`, so this answers with the
  // cache root the way Tauri reads it (`%LOCALAPPDATA%` on Windows, `~/.cache` on Linux).
  if (env.TAURI_CACHE_DIR) return env.TAURI_CACHE_DIR;
  if (platform === 'win32') return env.LOCALAPPDATA ?? env.USERPROFILE ?? '';
  if (platform === 'darwin') return join(env.HOME ?? '', 'Library', 'Caches');
  return env.XDG_CACHE_HOME ?? join(env.HOME ?? '', '.cache');
}

/** `fixedRuntime`: the folder the operator extracted Microsoft's fixed WebView2 runtime into. */
export function fixedRuntimeDirectory(cwd: string) {
  return join(cwd, 'src-tauri', 'webview2-fixed');
}

export interface FixedRuntime {
  /** Read from the folder's own name when it says one; null when the operator renamed it. */
  arch: 'x64' | 'arm64' | null;
  version: string;
}

/**
 * Reads the architecture out of the folder name of an extracted fixed runtime.
 *
 * A fixed runtime is a folder from Microsoft's `.cab` — `Microsoft.WebView2.FixedVersionRuntime.<a
 * version>.<arch>` — holding `msedgewebview2.exe` and its whole tree. If the folder name does not say
 * which architecture it is, the installer would be built for the wrong machine, so the name is read
 * rather than guessed.
 */
export async function fixedRuntimeStatus(cwd: string): Promise<FixedRuntime | null> {
  const root = fixedRuntimeDirectory(cwd);
  if (!existsSync(join(root, 'msedgewebview2.exe'))) return null;
  const name =
    root
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? '';
  const arch = /arm64/i.test(name) ? 'arm64' : /x64|amd64/i.test(name) ? 'x64' : null;
  const version = name.match(/(\d+\.\d+\.\d+\.\d+)/)?.[1] ?? 'unknown';
  // The folder name is a hint, not a requirement: someone who extracts the .cab's *contents* into
  // `src-tauri/webview2-fixed` has a folder called `webview2-fixed`. The build knows which
  // architecture it is making, so a name that says nothing is fine and a name that says the wrong
  // thing is caught (see `desktop.mjs`).
  return { arch, version };
}

/**
 * Copies an already-downloaded WebView2 standalone installer into the cache Tauri looks in.
 *
 * This is the offline answer to `failed to bundle project: io: No such host is known (os error
 * 11001)`: Tauri wants `MicrosoftEdgeWebView2RuntimeInstallerX64.exe` from Microsoft and cannot
 * reach it. An operator who has the file elsewhere — a shared folder, a USB stick, another build
 * machine — puts it here once instead of the build machine ever touching the network.
 *
 * It is keyed by the file's SHA-256: Tauri's `x64/<guid>/` folder is named after the expected
 * checksum, so the same bytes land exactly where the bundler will look for them.
 */
export async function seedWebview2(
  cwd: string,
  installer: string,
  { arch = 'x64', cacheRoot }: { arch?: string; cacheRoot?: string } = {},
) {
  const directory = toolsDirectory(cwd, { cacheRoot: cacheRoot ?? defaultCacheRoot() });
  if (!directory)
    throw new Error('The Tauri cache directory could not be determined; set TAURI_CACHE_DIR.');
  const digest = createHash('sha256')
    .update(await readFile(installer))
    .digest('hex');
  const target = join(directory, arch, digest);
  await mkdir(target, { recursive: true });
  const name = installer
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop()!;
  await copyFile(installer, join(target, name));
  return join(target, name);
}

/**
 * Puts an NSIS toolset the operator already has into the cache Tauri reads.
 *
 * Tauri downloads NSIS from GitHub releases on the first build; on a machine with no route to it the
 * same `11001` arrives from that download instead of Microsoft's. The folder it expects is
 * `NSIS/` with `makensis.exe` inside (either at the root or in `Bin/`, which is how the stock NSIS
 * distribution ships), so a copied installation is accepted by the same check the warm cache uses.
 */
export async function seedNsis(cwd: string, source: string, { cacheRoot }: { cacheRoot?: string } = {}) {
  const directory = toolsDirectory(cwd, { cacheRoot: cacheRoot ?? defaultCacheRoot() });
  if (!directory)
    throw new Error('The Tauri cache directory could not be determined; set TAURI_CACHE_DIR.');
  const has = (dir: string) =>
    existsSync(join(dir, 'makensis.exe')) || existsSync(join(dir, 'Bin', 'makensis.exe'));
  if (!has(source))
    throw new Error(
      `${source} does not look like an NSIS folder (no makensis.exe at its root or in Bin/). Point --nsis at the folder that holds makensis.exe.`,
    );
  const target = join(directory, 'NSIS');
  await rm(target, { recursive: true, force: true });
  await cp(source, target, { recursive: true });
  return target;
}

/**
 * Checks the bundler cache for an NSIS toolset and the WebView2 offline installer of `arch`.
 * The WebView2 file lives under `<cache>/<arch>/<guid>/MicrosoftEdgeWebView2RuntimeInstaller*.exe`.
 */
export async function toolsetStatus(
  cwd: string,
  {
    arch = 'x64',
    cacheRoot,
    localTools = false,
  }: { arch?: string; cacheRoot?: string; localTools?: boolean } = {},
): Promise<ToolsetStatus> {
  const directory = toolsDirectory(cwd, { localTools, cacheRoot });
  if (!directory) return { directory, nsis: false, webview2: null, complete: false };
  const nsis =
    existsSync(join(directory, 'NSIS', 'makensis.exe')) ||
    existsSync(join(directory, 'NSIS', 'Bin', 'makensis.exe'));
  const folder = join(directory, arch);
  let webview2: string | null = null;
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    for (const file of await readdir(join(folder, entry.name)).catch(() => [])) {
      if (/^MicrosoftEdgeWebView2RuntimeInstaller.*\.exe$/i.test(file)) {
        webview2 = join(folder, entry.name, file);
        break;
      }
    }
    if (webview2) break;
  }
  return { directory, nsis, webview2, complete: nsis && Boolean(webview2) };
}

/** The esbuild platform package tsx needs when the bundle's own node transpiles the server. */
export function esbuildPlatformPkg(platform: string = process.platform, arch: string = process.arch) {
  const os = platform === 'win32' ? 'win32' : platform === 'darwin' ? 'darwin' : 'linux';
  return `@esbuild/${os}-${arch === 'arm64' ? 'arm64' : 'x64'}`;
}

/**
 * The bundle starts with its own node and transpiles with tsx, whose esbuild loads a
 * platform-specific binary. A bundle built on another OS/CPU therefore cannot start on the target
 * machine — this names the exact missing package instead of failing with a bare module error.
 */
export function runtimePlatformProblem(dir: string, platform = process.platform, arch = process.arch) {
  const expected = esbuildPlatformPkg(platform, arch);
  if (existsSync(join(dir, 'node_modules', expected, 'package.json'))) return null;
  const others = existsSync(join(dir, 'node_modules', '@esbuild'))
    ? ` (the bundle has ${join('node_modules', '@esbuild')} for another platform)`
    : '';
  return `node_modules/${expected} is missing: the bundled server cannot transpile on ${platform}-${arch}${others}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cwd = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  const value = (flag: string) => {
    const at = args.indexOf(flag);
    if (at < 0) return undefined;
    const given = args[at + 1];
    if (!given || given.startsWith('--')) throw new Error(`${flag} needs a path after it.`);
    return resolve(given);
  };
  const archIndex = args.indexOf('--arch');
  const arch = archIndex >= 0 ? args[archIndex + 1] : process.arch === 'arm64' ? 'arm64' : 'x64';
  const cacheRoot = defaultCacheRoot();
  // `--webview2 <file>` and `--nsis <folder>` are the offline answers: they copy what Tauri would
  // have downloaded into the cache it reads, so a build on a machine with no route to Microsoft or
  // GitHub needs no network at all. The WebView2 file is only needed by `--offline-webview`; the
  // default installer mode downloads no WebView2 at build time.
  const webview2 = value('--webview2'),
    nsis = value('--nsis');
  if (webview2) console.log(`WebView2: ${await seedWebview2(cwd, webview2, { arch, cacheRoot })}`);
  if (nsis) console.log(`NSIS:     ${await seedNsis(cwd, nsis, { cacheRoot })}`);
  const status = await toolsetStatus(cwd, { arch, cacheRoot });
  const fixed = await fixedRuntimeStatus(cwd);
  if (!status.directory) {
    console.error('The bundler cache directory could not be determined.');
    process.exitCode = 1;
  } else {
    const file = (value: string | null) => (value ? `present: ${value}` : 'missing');
    console.log(`Cache:    ${status.directory}`);
    console.log(`NSIS:     ${status.nsis ? 'present' : 'missing'}`);
    console.log(`WebView2: ${file(status.webview2)} (only --offline-webview needs it)`);
    console.log(
      `Fixed runtime: ${fixed ? `present: ${fixed.arch}, ${fixed.version}` : 'missing (only needed for the --fixed-runtime build)'}`,
    );
    // The default build needs NSIS and nothing else from the cache; `--offline-webview` additionally
    // needs the WebView2 standalone installer.
    console.log(
      status.nsis
        ? `The default bundle can be built without a network.${status.complete ? ' The --offline-webview bundle can too.' : ' For --offline-webview, seed the WebView2 installer first.'}`
        : 'The first build on this machine downloads the missing tools (needs a network once); see docs/windows.md. To skip that download: npm run desktop:tools -- --nsis <folder> (and --webview2 <file> if you build --offline-webview).',
    );
    if (args.includes('--check') && !status.nsis) process.exitCode = 1;
  }
}
