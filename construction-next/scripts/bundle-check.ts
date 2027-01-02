import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { stageClosure } from './stage-closure';
import { runtimePlatformProblem } from './bundler-cache';

// Preflight for the installed app: the launcher, the bundled runtime and every module the
// standalone server imports must be inside the installed `standalone/` folder before Windows
// tries to start it. Run it on a copy of the staged folder, never on the live installation.

export interface BundleReport {
  root: string;
  ok: boolean;
  problems: string[];
  modules?: number;
}

/** The files `npm run desktop:build -- --local` must have put in the installed folder. */
export async function requiredFiles() {
  const fixed = [
    'package.json',
    'local-installation.json',
    'publisher.pem',
    // On Windows the launcher runs this exact binary; other hosts stage their own node instead.
    process.platform === 'win32' ? 'runtime/node.exe' : 'runtime/node',
    'node_modules/tsx/package.json',
    'node_modules/fastify/package.json',
    'node_modules/@electric-sql/pglite/package.json',
    'server/standalone.ts',
    'dist/index.html',
    'server/migrations',
  ];
  return fixed;
}

export async function checkBundle(dir: string, { run = false }: { run?: boolean } = {}) {
  const directory = resolve(dir);
  const problems: string[] = [];
  if (!existsSync(directory))
    return { root: directory, ok: false, problems: [`missing: ${directory}`] } satisfies BundleReport;
  if (!existsSync(join(directory, 'server', 'standalone.ts')))
    problems.push('missing: server/standalone.ts');
  const expected = await requiredFiles();
  // Resolving the import graph names the exact module that is missing.
  try {
    expected.push(...(await stageClosure(directory)));
  } catch (e) {
    problems.push(e instanceof Error ? e.message : String(e));
  }
  for (const relative of expected)
    if (!existsSync(join(directory, relative))) problems.push(`missing: ${relative}`);
  // tsx transpiles with esbuild, whose binary is per-OS/CPU: a bundle copied from another
  // platform stage would otherwise fail only on the customer's machine.
  const platform = runtimePlatformProblem(directory);
  if (platform) problems.push(platform);
  const report: BundleReport = {
    root: directory,
    ok: problems.length === 0,
    problems,
    modules: expected.length,
  };
  if (!report.ok || !run) return report;
  // The real check: start the server exactly as the launcher does, then stop it.
  const data = await mkdtemp(join(tmpdir(), 'bonyaad-preflight-'));
  try {
    const executable = existsSync(join(directory, 'runtime', 'node.exe'))
      ? join(directory, 'runtime', 'node.exe')
      : join(directory, 'runtime', 'node');
    const child = spawn(executable, ['--import', 'tsx', 'server/standalone.ts', data], {
      cwd: directory,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const result = await new Promise<{ ok: boolean; out: string; err: string; code?: number }>((done) => {
      let out = '',
        err = '';
      const timer = setTimeout(() => done({ ok: false, out, err: `${err}\n(timeout)` }), 120_000);
      child.stdout.on('data', (b) => {
        out += b;
        if (/^BONYAAD_READY /m.test(out)) {
          clearTimeout(timer);
          done({ ok: true, out, err });
        }
      });
      child.stderr.on('data', (b) => (err += b));
      child.once('exit', (code) => {
        clearTimeout(timer);
        done({ ok: false, out, err, code: code ?? -1 });
      });
    });
    child.stdin.end();
    child.kill('SIGTERM');
    await new Promise((done) => child.once('exit', done));
    if (!result.ok)
      problems.push(
        `the bundled server did not start (exit ${result.code ?? 'timeout'}): ${result.err
          .trim()
          .split('\n')
          .slice(-8)
          .join(' | ')}`,
      );
    return { root: directory, ok: problems.length === 0, problems, modules: expected.length };
  } finally {
    await rm(data, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) {
    console.error('Usage: npx tsx scripts/bundle-check.ts PATH_TO_STANDALONE [--run]');
    process.exitCode = 2;
  } else {
    const report = await checkBundle(dir, { run: args.includes('--run') });
    if (report.ok) console.log(`Bundle OK: ${report.root} (${report.modules} files)`);
    else {
      console.error(`Bundle broken: ${report.root}`);
      for (const problem of report.problems) console.error(`- ${problem}`);
      process.exitCode = 1;
    }
  }
}
