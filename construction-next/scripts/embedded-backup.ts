import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdir, realpath, stat, unlink } from 'node:fs/promises';
import { basename, dirname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { openDb, migrate, type Database } from '../server/db';
import { optionalStat, registerEmbedded } from '../server/embedded-site';

export async function backupEmbedded(source: string, output: string) {
  const directory = await realpath(source);
  const file = resolve(output);
  // A backup belongs outside the live directory; never include it in the next dump.
  const parent = await realpath(dirname(file));
  const target = resolve(parent, basename(file));
  if (target === directory || target.startsWith(directory + sep))
    throw new Error('Write the backup outside the database directory.');
  if (await optionalStat(resolve(directory, 'postmaster.pid')))
    throw new Error('Stop the database before backing up.');
  await stat(resolve(directory, 'PG_VERSION')); // Reject mistyped paths instead of initializing an empty database.
  const db = await openDb({ path: directory });
  try {
    await db.query('SELECT 1 FROM schema_migrations LIMIT 1');
    await writeEmbeddedArchive(db, target);
  } finally {
    await db.close();
  }
}

// The caller holds the embedded database lock from verification through the mutation.
export async function writeEmbeddedArchive(db: Database, target: string) {
  const archive = await db.dumpDataDir!();
  let created = false;
  try {
    const out = createWriteStream(target, { flags: 'wx', mode: 0o600, flush: true });
    out.once('open', () => {
      created = true;
    });
    await pipeline(async function* () {
      const reader = archive.stream().getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    }, out);
  } catch (e) {
    if (created) await unlink(target).catch(() => {});
    throw e;
  }
}

export async function restoreEmbedded(archive: string, destination: string) {
  const target = resolve(destination);
  const blob = await openAsBlob(archive);
  // mkdir without recursive refuses an existing target, even if it is empty.
  await mkdir(target, { mode: 0o700 });
  const db = await openDb({ path: target, loadDataDir: blob });
  try {
    await db.query('SELECT 1 FROM schema_migrations LIMIT 1');
    await migrate(db);
    await db.exec('DELETE FROM sessions'); // Logging in again after restore is intentional.
    await db.query('SELECT id FROM company WHERE id=1');
    if ((await db.query('SELECT 1 FROM app_installation WHERE singleton')).length)
      await registerEmbedded(target, db);
  } finally {
    await db.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [mode, input, output, ...rest] = process.argv.slice(2);
  if (!['backup', 'restore'].includes(mode) || !input || !output || rest.length) {
    console.error('Usage: npm run embedded:backup -- backup|restore INPUT OUTPUT');
    process.exitCode = 2;
  } else {
    try {
      await (mode === 'backup' ? backupEmbedded(input, output) : restoreEmbedded(input, output));
      console.log(
        mode === 'backup'
          ? 'Backup written.'
          : 'Restore verified and sessions cleared. Point DB_PATH to the restored directory only after reconciling totals.',
      );
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      console.error(text);
      if (mode === 'restore')
        console.error(
          'Do not use a directory left by a failed restore; keep the original database and backup.',
        );
      process.exitCode = 1;
    }
  }
}
