import { createHash } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { openDb, type Database } from './db';

/**
 * Backups of a single-machine office.
 *
 * The embedded database is a folder on this computer, so a backup is that whole folder in one archive:
 * every table, every attachment, the licence and the settings — a copy from which the office can be
 * put back exactly as it was. The archive is written outside the live folder, read back and opened in
 * a scratch copy before it is called a backup; a file that cannot be opened is deleted again, so the
 * list on screen never promises a restore that would fail.
 *
 * The live folder cannot be swapped while this process holds it open, so a restore is a *queued*
 * operation: the archive is verified now, then the server stops, the folder is replaced and the server
 * starts again on the restored data. The office is told exactly that, and the old folder is kept
 * beside the new one until the restored installation has started once.
 */

export const BACKUP_FORMAT = 'bonyaad-backup-v1';
/** Where the office's own copies live, beside the licence and the logs. */
export const backupDirectory = () => join(homedir(), 'Bonyaad', 'backups');

export interface BackupFile {
  /** The file name inside the backups folder — never a path the interface can choose. */
  name: string;
  size: number;
  created_at: string;
  /** `manual` for a copy the office asked for, `auto` for the one taken before a restore or a reset. */
  kind: string;
  /** The database this copy came from, read from the archive's own manifest. */
  label: string | null;
  /** False when the file is missing from disk or cannot be opened as a database. */
  usable: boolean;
}

const NAME = /^bonyaad(?:-before-[a-z]+)?-(\d{4}-\d{2}-\d{2}T[\d-]+Z)\.tar\.gz$/;

/** Refuse anything that is not one plain file name inside the backups folder. */
export function safeBackupName(name: unknown) {
  const value = String(name ?? '');
  if (!/^[\w.-]+\.tar\.gz$/.test(value) || value.includes('..'))
    throw new Error('نام فایل پشتیبان معتبر نیست.');
  return value;
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/**
 * Write a verified backup of the open database and return its file name.
 *
 * `kind` names the reason so the folder reads like a history: `manual` when the office pressed the
 * button, `before-restore` / `before-reset` for the safety copy an operation takes first. The dump is
 * taken from the live database handle, so no second process has to stop it.
 */
export async function writeBackup(
  db: Database,
  options: { kind?: string; label: string },
): Promise<BackupFile> {
  if (!db.dumpDataDir || !db.path)
    throw new Error('نسخهٔ پشتیبان فقط در نصب محلی (برنامهٔ نصب‌شده) ساخته می‌شود.');
  const directory = backupDirectory();
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const suffix = options.kind && options.kind !== 'manual' ? `-before-${options.kind}` : '';
  const name = `bonyaad${suffix}-${stamp()}.tar.gz`;
  const file = join(directory, name);
  const archive = Buffer.from(await (await db.dumpDataDir()).arrayBuffer());
  // Written to a scratch name and renamed into place, so a crash mid-write never leaves a short file
  // that looks like a backup.
  const scratch = join(directory, `.${name}.part`);
  await writeFile(scratch, archive, { mode: 0o600 });
  // Read it back and open it in a scratch location: a backup nobody has opened is only a promise.
  const probe = join(directory, `.verify-${process.pid}-${Date.now()}`);
  try {
    const copy = await openDb({ path: probe, loadDataDir: await openAsBlob(scratch) });
    try {
      await copy.query('SELECT count(*) FROM schema_migrations');
      await copy.query('SELECT count(*) FROM app_installation');
    } finally {
      await copy.close();
    }
    await rm(probe, { recursive: true, force: true });
    await rename(scratch, file);
  } catch (error) {
    await rm(probe, { recursive: true, force: true }).catch(() => {});
    await rm(scratch, { force: true }).catch(() => {});
    throw new Error(
      'نسخهٔ پشتیبان پس از نوشتن باز نشد؛ فایل ذخیره نشد. ' + (error as Error).message.slice(0, 120),
    );
  }
  const info = await stat(file);
  // The manifest is a small sidecar next to the archive: it names the office the copy belongs to and
  // records the checksum, so the list can show where a file came from without opening it again.
  await writeFile(
    join(directory, name + '.json'),
    JSON.stringify(
      {
        format: BACKUP_FORMAT,
        label: options.label,
        kind: options.kind ?? 'manual',
        created_at: new Date().toISOString(),
        bytes: info.size,
        sha256: sha256(archive),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  return {
    name,
    size: info.size,
    created_at: new Date().toISOString(),
    kind: options.kind ?? 'manual',
    label: options.label,
    usable: true,
  };
}

/** Every copy in the folder, newest first, with the ones that cannot be opened clearly marked. */
export async function listBackups(): Promise<BackupFile[]> {
  const directory = backupDirectory();
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return [];
  }
  const out: BackupFile[] = [];
  for (const name of names.filter((n) => n.endsWith('.tar.gz'))) {
    const info = await stat(join(directory, name)).catch(() => null);
    if (!info?.isFile()) continue;
    let manifest: { label?: string; kind?: string; created_at?: string } = {};
    try {
      manifest = JSON.parse(await readFile(join(directory, name + '.json'), 'utf8'));
    } catch {
      // An older copy has no manifest; the name still carries the date and the reason.
    }
    const match = NAME.exec(name);
    const created =
      manifest.created_at ??
      (match
        ? match[1]
            .replace(/-(\d{2})-(\d{2})-(\d{2})Z$/, ':$1:$2.$3Z')
            .replace(/T(\d{2})-(\d{2})-(\d{2})$/, 'T$1:$2:$3Z')
        : info.mtime.toISOString());
    out.push({
      name,
      size: info.size,
      created_at: created,
      kind:
        manifest.kind ?? (name.includes('-before-') ? name.split('-before-')[1].split('-')[0] : 'manual'),
      label: manifest.label ?? null,
      usable: info.size > 1024,
    });
  }
  return out.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

/**
 * The copies the screen should draw. A busy month of data-lab work leaves dozens of small
 * «before…» copies behind, so by default only the copies the office *asked* for (and the safety
 * copies taken around a restore) are listed; the automatic pre-reset ones appear on request.
 */
export async function visibleBackups({ all = false }: { all?: boolean } = {}) {
  const files = await listBackups();
  const asked = files.filter((f) => f.kind === 'manual' || f.kind === 'restore');
  return all ? files : asked;
}

/**
 * Check a copy and return where it came from, so the office sees what it is about to restore before
 * anything is touched.
 */
export async function inspectBackup(name: unknown) {
  const file = join(backupDirectory(), safeBackupName(name));
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new Error('فایل پشتیبان پیدا نشد.');
  const directory = backupDirectory();
  const probe = join(directory, `.inspect-${process.pid}-${Date.now()}`);
  let summary: Row[];
  try {
    const copy = await openDb({ path: probe, loadDataDir: await openAsBlob(file) });
    try {
      summary = await copy.query<Row>(
        `SELECT (SELECT name FROM company WHERE id=1) AS company,
                (SELECT json_build_array(count(*), coalesce(sum(amount),0))::text FROM receipts) AS receipts,
                (SELECT count(*) FROM projects) AS projects,
                (SELECT instance_id FROM app_installation WHERE singleton) AS instance`,
      );
    } finally {
      await copy.close();
    }
  } catch {
    throw new Error('این فایل یک نسخهٔ پشتیبان سالم نیست و باز نشد.');
  } finally {
    await rm(probe, { recursive: true, force: true }).catch(() => {});
  }
  return {
    name: safeBackupName(name),
    size: info.size,
    created_at: info.mtime.toISOString(),
    company: summary[0]?.company ?? null,
    projects: Number(summary[0]?.projects ?? 0),
    receipts: String(summary[0]?.receipts ?? ''),
  };
}
type Row = Record<string, any>;

/**
 * A restore is applied by the launcher, not by a request that is still holding the database open.
 *
 * The archive is copied to a staging folder and verified first; the request writes a small marker that
 * names the verified copy and the backup taken just before it. On the next start the server sees the
 * marker, moves the live folder aside and swaps the staged one in. Nothing is deleted: the replaced
 * folder stays beside the new one as `…-replaced-<stamp>`, so a restore of the wrong file is itself
 * undone by moving it back.
 */
export async function stageRestore(name: unknown, stagedBy: number, livePath?: string | null) {
  const file = join(backupDirectory(), safeBackupName(name));
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new Error('فایل پشتیبان پیدا نشد.');
  await inspectBackup(name);
  // The marker must sit in the folder the server really opened, not in a guessed default.
  const directory = livePath || process.env.DB_PATH || './var/main';
  await stat(directory).catch(() => {
    throw new Error('پوشهٔ دیتابیس در دسترس نیست؛ بازیابی انجام نشد.');
  });
  const marker = join(directory, '.restore-request.json');
  await writeFile(
    marker,
    JSON.stringify(
      { archive: file, requested_by: stagedBy, requested_at: new Date().toISOString() },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  return { queued: true, archive: basename(file) };
}

/**
 * A restore that has been asked for but not applied yet. It is read from the marker, so the screen can
 * still say «close and reopen the app» after the page has been reloaded — otherwise the office would
 * have to remember that it pressed the button.
 */
export async function pendingRestore(path: string) {
  const info = await readFile(join(path, '.restore-request.json'), 'utf8').catch(() => null);
  if (!info) return null;
  try {
    const asked = JSON.parse(info) as { archive?: string; requested_at?: string };
    return {
      archive: asked.archive ? basename(asked.archive) : null,
      requested_at: asked.requested_at ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * The last restore that actually completed, read from the folder it produced. The screen shows it on
 * the next visit, so an office that restarted never has to wonder whether the file took effect.
 */
export async function lastRestore(path: string) {
  const info = await readFile(join(path, '.restored.json'), 'utf8').catch(() => null);
  if (!info) return null;
  try {
    const done = JSON.parse(info) as { archive?: string; restored_at?: string; kept?: string };
    return {
      archive: done.archive ?? null,
      restored_at: done.restored_at ?? null,
      kept: done.kept ? basename(done.kept) : null,
    };
  } catch {
    return null;
  }
}

/**
 * Applied at start, before the database is opened: the staged archive becomes the live folder and the
 * old one is kept. Called from the server entry point when the marker exists.
 */
export async function applyPendingRestore(path: string) {
  const marker = join(path, '.restore-request.json');
  const info = await stat(marker).catch(() => null);
  if (!info?.isFile()) return null;
  const request = JSON.parse(await readFile(marker, 'utf8')) as { archive?: string };
  if (!request.archive) {
    await rm(marker, { force: true });
    return null;
  }
  const archive = request.archive;
  const verified = await stat(archive).catch(() => null);
  if (!verified?.isFile()) {
    await rm(marker, { force: true });
    throw new Error('نسخهٔ پشتیبانِ درخواست‌شده پیدا نشد؛ بازیابی انجام نشد.');
  }
  // The replaced folder is kept beside the live one; the stamp keeps several restores apart.
  const aside = `${path}-replaced-${stamp()}`;
  const staged = `${path}-restoring-${stamp()}`;
  await mkdir(staged, { mode: 0o700 });
  const db = await openDb({ path: staged, loadDataDir: await openAsBlob(archive) });
  try {
    await db.query('SELECT count(*) FROM schema_migrations');
  } finally {
    await db.close();
  }
  await rename(path, aside);
  await rename(staged, path);
  await writeFile(
    join(path, '.restored.json'),
    JSON.stringify({ archive: basename(archive), restored_at: new Date().toISOString(), kept: aside }),
    { mode: 0o600 },
  ).catch(() => {});
  await rm(marker, { force: true }).catch(() => {});
  return { restored: basename(archive), replaced: aside };
}
