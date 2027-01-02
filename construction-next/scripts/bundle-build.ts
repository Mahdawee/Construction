import { cp, mkdir, mkdtemp, readFile, writeFile, copyFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { stageClosure } from './stage-closure';
import { copyRuntimeModules } from './offline-runtime';
import { checkBundle } from './bundle-check';

export const STAGE_PREFIX = '.standalone-bundle-';

export async function nodeNotice(nodePath = process.execPath) {
  const candidates: string[] = [
    process.env.NODE_REDISTRIBUTION_LICENSE ?? '',
    join(dirname(nodePath), 'LICENSE'),
    join(dirname(nodePath), 'LICENSE.md'),
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    const notice = await readFile(candidate, 'utf8').catch(() => null);
    if (notice && /Node\.js (is licensed|contributors)/i.test(notice)) return { notice, path: candidate };
  }
  return null;
}

export function run(executable: string, args: string[], cwd: string) {
  const result = spawnSync(executable, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Build step failed (${result.status ?? result.signal}).`);
}

/**
 * Builds the `standalone/` folder the installer ships: frontend, the exact server files, the
 * offline runtime modules, the bundled Node binary, the publisher key and the install config.
 */
export async function buildInto(
  cwd: string,
  dir: string,
  pem: string,
  renewalUrl?: string,
  { renew = true } = {},
) {
  const bundled = await nodeNotice();
  if (!bundled)
    console.warn(
      'Warning: no Node.js LICENSE file found. The bundle still builds, but before distributing it add the LICENSE of the same official Node.js release as runtime/node.exe (optional NODE_REDISTRIBUTION_LICENSE=<path>), see docs/windows.md.',
    );
  if (renew) {
    const npm = process.env.npm_execpath;
    if (!npm || !isAbsolute(npm)) throw new Error('Run this build from npm run desktop:build.');
    run(process.execPath, [npm, 'run', 'build'], cwd);
  }
  await mkdir(join(dir, 'runtime'));
  // Fail the build if the bundled server would miss a module the installed app needs.
  const sources = await stageClosure(cwd);
  for (const relative of ['package.json', 'package-lock.json', ...sources]) {
    await mkdir(dirname(join(dir, relative)), { recursive: true });
    await cp(join(cwd, relative), join(dir, relative), { recursive: true });
  }
  // No npm and no network: the runtime modules are copied from the build machine's node_modules,
  // so the offline bundle is built identically on any machine that already ran `npm ci`.
  const runtime = await copyRuntimeModules(join(cwd, 'node_modules'), join(dir, 'node_modules'));
  if (runtime.missing.length)
    throw new Error(`Runtime modules missing from node_modules: ${runtime.missing.join(', ')}`);
  console.log(
    `Bundled ${runtime.packages.length} runtime packages (${(runtime.bytes / 1e6).toFixed(1)} MB offline` +
      (runtime.prunedBytes ? `, ${(runtime.prunedBytes / 1e6).toFixed(1)} MB pruned` : '') +
      ').',
  );
  // The Windows launcher expects node.exe; a Linux/macOS preflight uses the same name.
  await cp(process.execPath, join(dir, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node'));
  if (bundled) await copyFile(bundled.path, join(dir, 'runtime', 'LICENSE.txt'));
  await writeFile(join(dir, 'publisher.pem'), pem);
  // The launcher and the preflight both expect this file; renewalUrl is optional (a licence
  // installed by file needs no renewal endpoint).
  await writeFile(
    join(dir, 'local-installation.json'),
    JSON.stringify(renewalUrl === undefined ? {} : { renewalUrl }, null, 2),
  );
  return runtime;
}

/** Creates the staging folder (and builds it unless `renew:false` is enough for the caller). */
export async function prepareBundle(
  cwd: string,
  pem: string,
  options: { renewalUrl?: string; renew?: boolean; label?: string } = {},
) {
  const dir = await mkdtemp(join(cwd, 'src-tauri', `${STAGE_PREFIX}${options.label ?? ''}`));
  await buildInto(cwd, dir, pem, options.renewalUrl, { renew: options.renew !== false });
  return dir;
}

/** A data folder no other process uses, so a preview can never be blocked by a leftover lock. */
export async function previewDataFolder(label = 'preview') {
  const folder =
    process.env.BONYAAD_PREVIEW_DATA ?? join(tmpdir(), `bonyaad-${label}-${process.pid}-${Date.now()}`);
  await mkdir(folder, { recursive: true });
  const { clearStaleLock } = await import('../server/private-files');
  await clearStaleLock(join(folder, 'data', 'db.lock')).catch(() => {});
  await clearStaleLock(join(folder, 'license', 'runtime.lock')).catch(() => {});
  return resolve(folder);
}

/**
 * Starts the staged bundle exactly as the installed app does (its own node, its own
 * node_modules, a private data folder) and prints a browser URL.
 */
export interface PreviewHandle {
  url: string;
  token: string;
  data: string;
  exited: Promise<number | null>;
  close(): Promise<number | null>;
  kill(): void;
}

export async function previewBundle(
  staging: string,
  { data, quiet = false }: { data?: string; quiet?: boolean } = {},
): Promise<PreviewHandle> {
  const folder = data ?? (await previewDataFolder());
  const executable = join(staging, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node');
  const child = spawn(executable, ['--import', 'tsx', 'server/standalone.ts', folder], {
    cwd: staging,
    stdio: ['pipe', 'pipe', 'pipe'],
    // The same cleared environment the Windows launcher builds: nothing from the repo shell.
    env: {
      SystemRoot: process.env.SystemRoot ?? '',
      WINDIR: process.env.WINDIR ?? '',
      TEMP: process.env.TEMP ?? process.env.TMPDIR ?? tmpdir(),
      TMP: process.env.TMP ?? tmpdir(),
      USERPROFILE: process.env.USERPROFILE ?? '',
      LOCALAPPDATA: process.env.LOCALAPPDATA ?? '',
      APPDATA: process.env.APPDATA ?? '',
      HOME: process.env.HOME ?? folder,
      PATH: process.env.PATH ?? '',
    },
  });
  let out = '',
    err = '';
  // stderr is kept for the error message and mirrored unless the caller shows it itself.
  child.stderr.on('data', (b: Buffer) => {
    err += b;
    if (!quiet) process.stderr.write(b);
  });
  const ready = new Promise<{ url: string; token: string }>((resolveReady, reject) => {
    child.stdout.on('data', (b: Buffer) => {
      out += b;
      const match = /^BONYAAD_READY (http:\/\/127\.0\.0\.1:\d+) ([A-Za-z0-9_-]{43})\r?\n/m.exec(out);
      if (match) resolveReady({ url: match[1], token: match[2] });
    });
    child.once('exit', (code) =>
      reject(new Error(`The preview backend exited (${code}).\n${err.slice(-2000)}`)),
    );
  });
  const ready_ = await ready;
  const handle = { ...ready_, data: folder };
  const exited = once(child, 'exit');
  if (!quiet)
    console.log(
      [
        '',
        '── Bonyaad preview — the installed local app, without installing ──',
        `  Open:  ${handle.url}/#desktop=${handle.token}`,
        `  Data:  ${folder}`,
        '  No PostgreSQL, no server, no extra runtime is used; this is the installer’s own stack.',
        '  Ctrl+C stops it and closes the database cleanly.',
        '──────────────────────────────────────────────────────────────────',
        '',
      ].join('\n'),
    );
  return {
    ...handle,
    exited: exited.then(([code]) => code as number | null),
    async close() {
      // stdin EOF is what the native launcher does: the server closes PGlite and its locks.
      child.stdin.end();
      const [code] = await exited.catch(() => [1]);
      return code as number | null;
    },
    kill() {
      child.kill();
    },
  };
}

/** The real preflight the build runs: files + a live start with the bundled node. */
export async function verifyBundle(staging: string, { live = true }: { live?: boolean } = {}) {
  const report = await checkBundle(staging, { run: live });
  if (!report.ok) throw new Error('Standalone bundle check failed:\n- ' + report.problems.join('\n- '));
  return report;
}
