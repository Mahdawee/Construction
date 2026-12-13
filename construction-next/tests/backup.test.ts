import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openDb, migrate } from '../server/db';
import { initialize } from '../server/seed';
import { backupEmbedded, restoreEmbedded } from '../scripts/embedded-backup';
import { optionalStat, verifyEmbeddedPath } from '../server/embedded-site';
import { releaseStaleLocks } from '../tools/maintenance/core';

test(
  'embedded lock, checked migrations, backup/restore of ledger and attachments',
  { timeout: 40_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bonyaad-test-backup-'));
    const original = join(dir, 'original'),
      restored = join(dir, 'restored'),
      archive = join(dir, 'backup.tar.gz');
    try {
      const db = await openDb({ path: original });
      let total: string;
      try {
        await migrate(db);
        await initialize(db, true);
        await db.exec(
          "INSERT INTO files(id,name,mime,bytes) VALUES('68913a66-3cdd-4b9a-80ee-8923adbb02db','فایل.pdf','application/pdf',decode('255044462d','hex'))",
        );
        await db.exec("UPDATE company SET file_id='68913a66-3cdd-4b9a-80ee-8923adbb02db' WHERE id=1");
        await db.exec(
          "INSERT INTO sessions(token_hash,user_id,expires_at) SELECT 'synthetic-only',id,CURRENT_TIMESTAMP + interval '1 day' FROM users LIMIT 1",
        );
        total = (await db.query("SELECT SUM(amount) AS total FROM receipts WHERE currency='AFN'"))[0].total;
        await assert.rejects(backupEmbedded(original, archive), /Stop the database/);
      } finally {
        await db.close();
      }
      await backupEmbedded(original, archive);
      assert.equal((await readFile(archive)).toString('hex', 0, 2), '1f8b');
      await restoreEmbedded(archive, restored);
      await assert.rejects(restoreEmbedded(archive, restored), { code: 'EEXIST' });
      const db2 = await openDb({ path: restored });
      try {
        assert.equal(
          (await db2.query("SELECT SUM(amount) AS total FROM receipts WHERE currency='AFN'"))[0].total,
          total,
        );
        // The restored archive holds every file, not only the one this test wrote: the sample office
        // brings its attendance photograph too. So the file is looked up by the id the test gave it.
        assert.deepEqual(
          (
            await db2.query(
              "SELECT name,encode(bytes,'hex') AS hex FROM files WHERE id='68913a66-3cdd-4b9a-80ee-8923adbb02db'",
            )
          )[0],
          { name: 'فایل.pdf', hex: '255044462d' },
        );
        assert.equal((await db2.query('SELECT 1 FROM sessions')).length, 0);
        await db2.exec("UPDATE schema_migrations SET checksum='damaged' WHERE name='001_core.sql'");
        await assert.rejects(migrate(db2), /Applied migration changed/);
      } finally {
        await db2.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test(
  'a lock left by a crashed process is recovered, a live lock is respected',
  { timeout: 40_000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'bonyaad-test-lock-'));
    const path = join(dir, 'office');
    try {
      // 0 is never a live PID; a killed process leaves exactly this kind of file behind.
      const dead = await mkdtemp(join(tmpdir(), 'bonyaad-no-such-process-'));
      await rm(dead, { recursive: true, force: true });
      const { spawn } = await import('node:child_process');
      const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], { stdio: 'ignore' });
      await new Promise((r) => child.once('spawn', r));
      const deadPid = child.pid!;
      child.kill('SIGKILL');
      await new Promise((r) => child.once('exit', r));
      const { mkdir, writeFile } = await import('node:fs/promises');
      await mkdir(path, { recursive: true });
      await writeFile(path + '.lock', `${deadPid}\n`);
      const db = await openDb({ path });
      await db.close();
      assert.equal(await optionalStat(path + '.lock'), null);

      // A live holder (this process) must still be refused.
      await writeFile(path + '.lock', `${process.pid}\n`);
      await assert.rejects(openDb({ path }), /PID \d+/);
      await assert.rejects(verifyEmbeddedPath(path, 'office'), /Stop the database first/);
      await rm(path + '.lock');
      assert.equal((await releaseStaleLocks(path)).cleared.length, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test('stopping the local service refuses a live owner and releases a dead lock', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-test-stop-'));
  const dbPath = join(dir, 'data', 'db');
  const licenseDir = join(dir, 'license');
  try {
    const { mkdir, writeFile } = await import('node:fs/promises');
    await mkdir(dbPath, { recursive: true });
    await mkdir(licenseDir, { recursive: true });
    const { runningService, stopService, releaseStaleLocks } = await import('../tools/maintenance/core');
    assert.deepEqual(await runningService(dbPath, licenseDir), { office: null, license: null });
    const idle = await stopService(dbPath, { licenseDir });
    assert.equal(idle.stopped, true);

    await writeFile(dbPath + '.lock', `${process.pid}\n`);
    await writeFile(join(licenseDir, 'runtime.lock'), `${process.pid}\n`);
    const live = await runningService(dbPath, licenseDir);
    assert.equal(live.office?.owner.pid, process.pid);
    assert.equal(live.license?.owner.alive, true);
    await assert.rejects(stopService(dbPath, { licenseDir }), /باز است/);
    const kept = await releaseStaleLocks(dbPath, licenseDir);
    assert.deepEqual(kept.cleared, []);
    assert.equal(kept.kept.length, 2);
    assert.ok((await readFile(dbPath + '.lock', 'utf8')).trim());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
