import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openDb, migrate } from '../server/db';
import { initialize } from '../server/seed';
import { backupEmbedded, restoreEmbedded } from '../scripts/embedded-backup';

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
        assert.deepEqual((await db2.query("SELECT name,encode(bytes,'hex') AS hex FROM files"))[0], {
          name: 'فایل.pdf',
          hex: '255044462d',
        });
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
