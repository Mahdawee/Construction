import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Tauri's bundler keeps the tools it downloads in a cache: NSIS (to build the setup.exe), the
// nsis_tauri_utils plugin, and — for `offlineInstaller` — the ~127 MB Microsoft WebView2 offline
// installer. They are fetched once on a machine that has never built and reused afterwards, so a
// build with a warm cache needs no network at all. Knowing where they are is what lets an operator
// copy that cache to an air-gapped build machine instead of discovering the gap after the compile.

/** `bundle.useLocalToolsDir: true` moves the cache here; otherwise it is under the user cache. */
export function toolsDirectory(
  cwd: string,
  { localTools = false, cacheRoot }: { localTools?: boolean; cacheRoot?: string } = {},
) {
  if (localTools) return join(cwd, 'src-tauri', 'target', '.tauri');
  const root = cacheRoot ?? process.env.TAURI_CACHE_DIR;
  if (!root) return null;
  return join(root, 'tauri');
}

export interface ToolsetStatus {
  /** Where the bundler expects to find its tools, or null when it cannot be determined. */
  directory: string | null;
  nsis: boolean;
  webview2: string | null;
  complete: boolean;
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
  const archIndex = args.indexOf('--arch');
  const arch = archIndex >= 0 ? args[archIndex + 1] : process.arch === 'arm64' ? 'arm64' : 'x64';
  const cacheRoot =
    process.env.TAURI_CACHE_DIR ??
    (process.platform === 'win32' ? process.env.LOCALAPPDATA : join(process.env.HOME ?? '', '.cache'));
  const status = await toolsetStatus(cwd, { arch, cacheRoot });
  if (!status.directory) {
    console.error('The bundler cache directory could not be determined.');
    process.exitCode = 1;
  } else {
    const file = (value: string | null) => (value ? `present: ${value}` : 'missing');
    console.log(`Cache:    ${status.directory}`);
    console.log(`NSIS:     ${status.nsis ? 'present' : 'missing'}`);
    console.log(`WebView2: ${file(status.webview2)}`);
    console.log(
      status.complete
        ? 'The bundle can be built without a network.'
        : 'The first build on this machine downloads the missing tools (needs a network once); see docs/windows.md.',
    );
    if (args.includes('--check') && !status.complete) process.exitCode = 1;
  }
}
