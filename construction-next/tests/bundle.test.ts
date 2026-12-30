import assert from 'node:assert/strict';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { stageClosure } from '../scripts/stage-closure';
import { copyRuntimeModules } from '../scripts/offline-runtime';
import { checkBundle } from '../scripts/bundle-check';

// The installed app cannot open if the staged `standalone/` folder misses a module that
// server/standalone.ts imports; this reproduces the installer without Rust or Windows.

const root = fileURLToPath(new URL('../', import.meta.url));

/** A staged copy of what scripts/desktop.mjs ships, plus the two runtime-only files. */
async function stage() {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-bundle-test-'));
  for (const relative of await stageClosure(root)) {
    await mkdir(join(dir, dirname(relative)), { recursive: true });
    await cp(join(root, relative), join(dir, relative), { recursive: true });
  }
  await copyFile(join(root, 'package.json'), join(dir, 'package.json'));
  // Same offline copy the build makes: no npm, no network, only runtime packages.
  await copyRuntimeModules(join(root, 'node_modules'), join(dir, 'node_modules'));
  await mkdir(join(dir, 'runtime'), { recursive: true });
  try {
    await copyFile(process.execPath, join(dir, 'runtime', 'node'));
  } catch {
    // A sandboxed launcher is not copyable; a symlink to the same binary is enough here.
    await symlink(process.execPath, join(dir, 'runtime', 'node'));
  }
  // The bundled key is public material; any Ed25519 public key exercises the same code path.
  const { publicKey } = generateKeyPairSync('ed25519');
  await writeFile(join(dir, 'publisher.pem'), publicKey.export({ type: 'spki', format: 'pem' }).toString());
  await writeFile(join(dir, 'local-installation.json'), '{}');
  return dir;
}

test(
  'the desktop bundle stages every module the standalone server imports',
  { timeout: 180_000 },
  async () => {
    const files = await stageClosure(root);
    // Regression: publisher.pem is read by server/install-license.ts via publisher-pem.ts, which
    // was missing from the hand-written list and made every installed copy fail to open.
    assert.ok(files.includes('publisher-pem.ts'), 'publisher-pem.ts must be staged');
    for (const required of [
      'server/standalone.ts',
      'server/private-files.ts',
      'server/install-license.ts',
      'shared/catalog.ts',
      'server/migrations',
      'dist',
    ])
      assert.ok(files.includes(required), `${required} must be staged`);
    assert.ok(!files.some((f) => f.startsWith('node_modules')));
    assert.ok(!files.some((f) => f.startsWith('tools/')));

    const dir = await stage();
    try {
      const report = await checkBundle(dir);
      assert.deepEqual(report.problems, [], report.problems.join('\n'));

      // What the launcher does: start the server in that folder and wait for the ready line.
      const child = spawn(
        process.execPath,
        ['--import', 'tsx', 'server/standalone.ts', join(dir, 'data')],
        {
          cwd: dir,
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      );
      const result = await new Promise<{ out: string; err: string }>((done) => {
        let out = '',
          err = '';
        const timer = setTimeout(() => done({ out, err }), 90_000);
        child.stdout.on('data', (b) => {
          out += b;
          if (out.includes('BONYAAD_READY')) {
            clearTimeout(timer);
            done({ out, err });
          }
        });
        child.stderr.on('data', (b) => (err += b));
        child.once('exit', () => {
          clearTimeout(timer);
          done({ out, err });
        });
      });
      assert.match(result.out, /^BONYAAD_READY http:\/\/127\.0\.0\.1:\d+ [A-Za-z0-9_-]{43}/, result.err);
      child.stdin.end();
      await new Promise((done) => child.once('exit', done));
      // stdin EOF closes PGlite and removes the lock, so the next launch can reopen the folder.
      assert.equal(existsSync(join(dir, 'data', 'data', 'db.lock')), false);

      // A missing module is reported with its name instead of an unexplained closed window.
      await rm(join(dir, 'publisher-pem.ts'));
      const broken = await checkBundle(dir);
      assert.equal(broken.ok, false);
      assert.ok(
        broken.problems.some((p) => p.includes('publisher-pem')),
        broken.problems.join('\n'),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test('the staged node_modules drops only what Node cannot load, and keeps pg_trgm and esbuild', async () => {
  // Regression: the installer was 338 MB partly because the runtime copy carried source maps,
  // typings, test suites and exceljs' browser bundle — files Node never reads. The rules below are
  // what got pruned; the exceptions are the things that must survive a trim.
  const { prunedReason } = await import('../scripts/offline-runtime');
  assert.equal(prunedReason('lib/doc/workbook.js', 'exceljs'), null, 'exceljs lib/doc is code');
  assert.equal(prunedReason('dist/exceljs.min.js', 'exceljs'), 'unused folder dist');
  assert.equal(prunedReason('test/server.js', 'fastify'), 'root folder test');
  assert.equal(prunedReason('lib/test/helper.js', 'fastify'), null, 'only a root test folder is dead');
  assert.equal(prunedReason('dist/pglite.wasm.map', '@electric-sql/pglite'), 'source map');
  assert.equal(prunedReason('index.d.ts', 'fastify'), 'type declarations');
  assert.equal(prunedReason('README.md', 'fastify'), 'documentation');
  assert.equal(prunedReason('dist/fs/nodefs.js', '@electric-sql/pglite'), null);
  assert.equal(prunedReason('dist/pg_trgm.tar.gz', '@electric-sql/pglite'), null);
  assert.equal(prunedReason('dist/pgcrypto.tar.gz', '@electric-sql/pglite'), 'unused Postgres extension');
  assert.equal(prunedReason('bin/esbuild', 'esbuild'), 'duplicate esbuild binary');
  assert.equal(prunedReason('lib/main.js', 'esbuild'), null);

  // The real copy: the staged tree keeps the entry points and the wasm the server boots from.
  const { esbuildPlatformPkg } = await import('../scripts/bundler-cache');
  const esbuildBinary = `${esbuildPlatformPkg()}/bin/esbuild${process.platform === 'win32' ? '.exe' : ''}`;
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-rt-prune-'));
  try {
    const report = await copyRuntimeModules(join(root, 'node_modules'), join(dir, 'node_modules'));
    assert.deepEqual(report.missing, []);
    assert.ok(report.prunedBytes > 0, 'the copy must have pruned something');
    for (const kept of [
      'exceljs/lib/exceljs.nodejs.js',
      'esbuild/lib/main.js',
      esbuildBinary,
      '@electric-sql/pglite/dist/fs/nodefs.js',
      '@electric-sql/pglite/dist/pglite.wasm',
      '@electric-sql/pglite/dist/pg_trgm.tar.gz',
    ]) {
      const path = join(dir, 'node_modules', ...kept.split('/'));
      assert.ok(existsSync(path), `${kept} must be kept`);
    }
    assert.ok(!existsSync(join(dir, 'node_modules', 'exceljs', 'dist')), 'exceljs dist is dead');
    assert.ok(!existsSync(join(dir, 'node_modules', 'esbuild', 'bin', 'esbuild')));
    assert.ok(!existsSync(join(dir, 'node_modules', 'fastify', 'test')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an empty folder fails the preflight before any process is started', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-bundle-empty-'));
  try {
    const report = await checkBundle(dir);
    assert.equal(report.ok, false);
    assert.ok(report.problems.includes('missing: package.json'));
    assert.equal(await readFile(join(dir, 'package.json'), 'utf8').catch(() => null), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
