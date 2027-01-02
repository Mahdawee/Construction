/**
 * @deprecated Use the C# WPF project in `tools/license-wpf` and `dotnet publish` instead.
 * This Node SEA exporter is retained only for compatibility with older local checkouts.
 *
 * Builds the standalone licence manager: ONE `.exe`, no Node install, no terminal window and no
 * files beside it.
 *
 * The operator's licence desk (`tools/license/`) is a local Fastify server that opens the browser.
 * Until now it needed the repository, `npm ci` and `tsx`; the office could not hand it to the person
 * who signs licences without also handing over a checkout. This script builds the same tool into a
 * single Windows executable with Node's own Single Executable Application support:
 *
 *   1. `esbuild` bundles the tool — server, key ring, UI and fonts — into one CommonJS file, so the
 *      exe needs no `node_modules` and no folders beside it.
 *   2. The page, its script, the shared kit, the translate table and the Vazirmatn font are packed
 *      into the SEA blob as assets: the tool's own routes serve them from memory, because a SEA has
 *      no folder next to it to read them from.
 *   3. Node's SEA preparation turns the bundle into a blob, `postject` injects it into the same Node
 *      binary that runs the build, the GUI subsystem is patched in so no console window opens, and
 *      the result is `Bonyaad-License-Manager.exe`.
 *
 * Data is **portable**: the exe keeps `Bonyaad-License-Data` beside itself (created on first run),
 * so the whole tool — signing key, licence register, archive — moves with the file. Running the tool
 * from a checkout still uses `~/.bonyaad-authority`, unchanged.
 *
 * Only a Windows host can build the `.exe` (SEA injects into a Windows node.exe and patches the PE
 * header). The CI job in `.github/workflows/desktop.yml` runs this on `windows-latest`; the script
 * refuses politely anywhere else instead of writing a file that cannot run.
 */
import { build } from 'esbuild';
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const root = resolve(here, '..');
export const OUT = join(root, 'dist-exe', 'Bonyaad-License-Manager.exe');

/** The files the tool's routes serve, keyed the way the in-memory asset reader expects them. */
const ASSETS: Record<string, string> = {
  html: 'tools/license/ui.html',
  view: 'tools/license/ui.js',
  css: 'tools/license/ui.css',
  kit: 'tools/ui/kit.css',
  kitjs: 'tools/ui/kit.js',
  client: 'tools/ui/client.js',
  i18n: 'tools/ui/i18n.js',
};
const FONT = 'node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2';

export async function buildLicenseExe(): Promise<{ file: string; bytes: number }> {
  if (process.platform !== 'win32')
    throw new Error(
      'The standalone licence .exe can only be built on Windows: run `npm run license:exe` in the desktop workflow (windows-latest).',
    );
  const stage = await mkdtemp(join(tmpdir(), 'bonyaad-license-exe-'));
  try {
    // ── 1. Bundle the tool (its SEA entry: unpack the assets, then start the desk) ──
    const main = join(stage, 'licence-manager.cjs');
    await build({
      entryPoints: [join(root, 'tools/license/exe-entry.ts')],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      outfile: main,
      logLevel: 'warning',
      // The bundled code was written as ES modules: point `import.meta.url` at the running file so
      // the tool's own path readers keep working inside the CommonJS bundle.
      define: { 'import.meta.url': '__licenceUrl' },
      banner: {
        js: "const __licenceUrl = require('node:url').pathToFileURL(__filename).href;",
      },
    });
    // ── 2. Pack every served file as a SEA asset ──
    const assets: Record<string, string> = {};
    for (const [key, relative] of Object.entries(ASSETS)) assets[key] = join(root, relative);
    if (existsSync(join(root, FONT))) assets.font = join(root, FONT);
    const blob = join(stage, 'sea-prep.blob');
    const seaConfig = join(stage, 'sea-config.json');
    await writeFile(
      seaConfig,
      JSON.stringify(
        {
          main,
          output: blob,
          disableExperimentalSEAWarning: true,
          useSnapshot: false,
          useCodeCache: false,
          assets,
        },
        null,
        2,
      ),
    );
    const prepare = spawnSync(process.execPath, ['--experimental-sea-config', seaConfig], {
      encoding: 'utf8',
    });
    if (prepare.status !== 0) throw new Error('Node could not prepare the SEA blob.\n' + prepare.stderr);
    // ── 3. Inject the blob into the same Node binary the build runs on ──
    const exe = OUT;
    await cp(process.execPath, exe);
    const postject = join(root, 'node_modules', 'postject', 'dist', 'cli.js');
    if (!existsSync(postject))
      throw new Error('postject is missing: run `npm i -D postject` before building the licence exe.');
    const injected = spawnSync(
      process.execPath,
      [
        postject,
        exe,
        'NODE_SEA_BLOB',
        blob,
        '--sentinel-fuse',
        'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
      ],
      { encoding: 'utf8' },
    );
    if (injected.status !== 0)
      throw new Error('postject could not inject the SEA blob.\n' + injected.stderr);
    // ── 4. GUI subsystem: double-clicking the exe must not open a console window ──
    await patchSubsystem(exe);
    const info = await stat(exe);
    console.log(`Built ${exe} (${(info.size / 1e6).toFixed(1)} MB)`);
    return { file: exe, bytes: info.size };
  } finally {
    await rm(stage, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Flip the PE header's Subsystem field from CONSOLE (3) to WINDOWS_GUI (2).
 *
 * Node's own `node.exe` is a console program: started by double-click it opens a black window that
 * stays open for the whole session. The licence desk opens the browser and never reads the console,
 * so the subsystem is patched to the GUI one — the same byte edit `editbin /SUBSYSTEM:WINDOWS` makes,
 * without needing Visual Studio on the runner.
 */
async function patchSubsystem(exe: string): Promise<void> {
  const bytes = await readFile(exe);
  if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('Not a PE file: ' + exe);
  const peOffset = bytes.readUInt32LE(0x3c);
  if (bytes.readUInt32LE(peOffset) !== 0x00004550) throw new Error('PE signature missing: ' + exe);
  // COFF header (24 bytes) then the optional header's Subsystem field at offset 68.
  const subsystemAt = peOffset + 24 + 68;
  const current = bytes.readUInt16LE(subsystemAt);
  if (current === 2) return;
  if (current !== 3) throw new Error(`Unexpected PE subsystem ${current} in ${exe}.`);
  bytes.writeUInt16LE(2, subsystemAt);
  await writeFile(exe, bytes);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildLicenseExe().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
