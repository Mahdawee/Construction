import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { checkMigrations, migrate, openDb, type Database, type Sql } from '../../server/db';
import {
  DEMO_PATH,
  embeddedIdentity,
  existingFolder,
  inside,
  optionalStat,
  readMarker,
  registerEmbedded,
  resolvedFolder,
  verifyEmbeddedPath,
} from '../../server/embedded-site';
import { markInstallation, seedDemo } from '../../server/seed';
import { writeEmbeddedArchive } from '../../scripts/embedded-backup';
import { clearStaleLock, lockOwner, privateLock, type LockOwner } from '../../server/private-files';
import { LicenseGate } from '../../server/license/gate';
import { ToolError } from '../local';

const tables = [
  'activity',
  'advances',
  'categories',
  'company',
  'contract_machines',
  'contracts',
  'counters',
  'credits',
  'create_requests',
  'customers',
  'deleted_records',
  'employees',
  'exchange',
  'exchange_rates',
  'expense_scans',
  'expenses',
  'files',
  'kahta',
  'ledger',
  'machine_logs',
  'machinery',
  'payroll',
  'projects',
  'receipts',
  'revenue',
  'sarafi',
  'sessions',
  'settlement_rows',
  'settlement_scans',
  'settlement_sheets',
  'settlements',
  'timesheets',
  'ui_prefs',
  'user_projects',
  'users',
];
const expectedTables = [...tables, 'app_installation', 'schema_migrations'].sort().join(',');
export type Operation = 'reset-office' | 'install-demo' | 'remove-demo';
export interface Summary {
  id: string;
  counts: Record<string, string>;
  samples: boolean;
  name: string;
}
export interface Target {
  operation: Operation;
  path: string;
  backupDir: string;
  /** The licence state next to this database; a handover never touches it. */
  licenseDir: string;
  current: Summary | null;
}
const conflict = (s: string): never => {
  throw new ToolError(409, s);
};
const unrecognized = () =>
  conflict(
    'هدف، دیتابیس محلی ثبت‌شدهٔ بنیاد نیست یا ساختار آن به‌روز نیست. برنامه را روی همان مسیر اجرا و بسته کنید.',
  );
async function summarize(db: Sql, mode: 'office' | 'demo'): Promise<Summary> {
  if (!(await checkMigrations(db))) return unrecognized();
  const actual = await db.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE' ORDER BY table_name",
  );
  if (
    actual
      .map((x) => x.table_name)
      .sort()
      .join(',') !== expectedTables
  )
    return unrecognized();
  const identity = await embeddedIdentity(db);
  if (identity.mode !== mode) return unrecognized();
  // Identifiers below are constants, never parameters from the browser.
  const [counts] = await db.query(
    'SELECT ' + tables.map((t) => `(SELECT count(*) FROM ${t}) AS ${t}`).join(','),
  );
  const [company] = await db.query('SELECT name FROM company WHERE id=1');
  const [install] = await db.query('SELECT demo_samples FROM app_installation WHERE singleton');
  if (!company || !install) return unrecognized();
  return { id: identity.id, counts, samples: install.demo_samples, name: company.name };
}
export async function identified(path: string, mode: 'office' | 'demo') {
  if (!(await optionalStat(join(path, 'PG_VERSION')))?.isFile()) return unrecognized();
  const marker = await readMarker(path);
  if (!marker || marker.mode !== mode) return unrecognized();
  const db = await openDb({ path });
  try {
    const state = await summarize(db, mode);
    if (state.id !== marker.id) return unrecognized();
    return { db, state };
  } catch (e) {
    await db.close();
    throw e;
  }
}
export async function inspectTarget(
  operation: unknown,
  userPath: unknown,
  backupRoot: string,
): Promise<Target> {
  if (operation !== 'reset-office' && operation !== 'install-demo' && operation !== 'remove-demo')
    throw new ToolError(400, 'نوع عملیات را مشخص کنید.');
  const office = operation === 'reset-office';
  const typed = typeof userPath === 'string' ? userPath.trim() : '';
  if (typed.length > 1200 || (typed && !isAbsolute(typed)))
    throw new ToolError(400, 'مسیر کامل و مطلق پوشهٔ دیتابیس محلی را وارد کنید.');
  // No path means "the installed app", the folder this tool discovered for the operator.
  const target = office ? (await officeLocation(typed)).path : resolve(DEMO_PATH);
  const path = await verifyEmbeddedPath(target, office ? 'office' : 'demo').catch((e) =>
    conflict(e.message),
  );
  const backupDir = await resolvedFolder(backupRoot);
  if (inside(path, backupDir) || inside(backupDir, path))
    return conflict('پوشهٔ پشتیبان و دیتابیس باید جدا باشند.');
  // A local office carries its licence folder next to the database, never next to the demo.
  const licenseDir = office ? (await officeLocation(path)).licenseDir : licenseDirFor(path);
  if (!(await optionalStat(path))) {
    if (office || operation === 'remove-demo')
      return conflict(
        office && (await officeLocation(path)).installed
          ? 'دیتابیس برنامهٔ نصب‌شده پیدا نشد. یک بار برنامه را باز کنید تا ساخته شود، یا مسیر را دستی بدهید.'
          : 'دیتابیس هدف پیدا نشد.',
      );
    return { operation, path, backupDir, licenseDir, current: null };
  }
  const { db, state } = await identified(path, office ? 'office' : 'demo');
  try {
    return { operation, path, backupDir, licenseDir, current: state };
  } finally {
    await db.close();
  }
}
async function verifiedArchive(db: Database, target: Target, before: Summary) {
  // Give the in-progress restore a private scratch folder, never the real destination.
  await mkdir(target.backupDir, { recursive: true, mode: 0o700 });
  await existingFolder(target.backupDir);
  const mode = target.operation === 'reset-office' ? 'office' : 'demo';
  const filename = `bonyaad-${mode}-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(5).toString('hex')}.tar.gz`;
  const path = join(target.backupDir, filename);
  await writeEmbeddedArchive(db, path);
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path)) hash.update(bytes);
  const scratch = await mkdtemp(join(tmpdir(), 'bonyaad-restore-check-'));
  try {
    const clone = await openDb({ path: join(scratch, 'verify'), loadDataDir: await openAsBlob(path) });
    try {
      if (JSON.stringify(await summarize(clone, mode)) !== JSON.stringify(before))
        throw new Error('Backup contents differ from source.');
    } finally {
      await clone.close();
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  return { path, sha256: hash.digest('hex') };
}
async function reset(sql: Sql, samples: boolean, demo: boolean) {
  await sql.exec(`TRUNCATE TABLE ${tables.join(',')} RESTART IDENTITY`); // no CASCADE into any other object
  await sql.exec(
    "INSERT INTO company(id,name) VALUES(1,'شرکت خدماتی و لوژستیکی سرک‌سازی و ساختمانی هارون خپلواک')",
  );
  // A category belongs to one project, and the reset emptied the project list: no workspace-wide
  // list is written here. Each project opens — in the sample office or by the office's own hand —
  // with its own default list.
  await sql.query('UPDATE app_installation SET demo_samples=$1 WHERE singleton', [samples]);
  if (demo) await seedDemo(sql, samples);
}
export async function performTarget(target: Target) {
  const office = target.operation === 'reset-office',
    samples = target.operation === 'install-demo';
  const mode = office ? 'office' : 'demo';
  await verifyEmbeddedPath(target.path, mode).catch((e) => conflict(e.message));
  const unlock = await privateLock(target.path + '.maintenance.lock').catch((e) => conflict(e.message));
  try {
    if (!target.current) {
      if (!samples || (await optionalStat(target.path)))
        return conflict('وضعیت هدف تغییر کرده است؛ دوباره آن را بررسی کنید.');
      // mkdir without recursive fails if someone created a target after inspection.
      await mkdir(target.path, { mode: 0o700 });
      const db = await openDb({ path: target.path });
      try {
        await migrate(db);
        await db.transaction(async (tx) => {
          await markInstallation(tx, 'demo', true);
          await seedDemo(tx, true);
        });
        await registerEmbedded(target.path, db);
        return { current: await summarize(db, 'demo'), backup: null };
      } finally {
        await db.close();
      }
    }
    const { db, state } = await identified(target.path, mode);
    try {
      if (JSON.stringify(state) !== JSON.stringify(target.current))
        return conflict('دیتابیس پس از بررسی تغییر کرده است؛ دوباره آن را بررسی کنید.');
      let backup;
      try {
        backup = await verifiedArchive(db, target, state);
      } catch {
        return conflict(
          'پشتیبان در مسیر انتخابی نوشته یا با بازیابی آزمایشی تأیید نشد. دیتابیس پاک نشد. فضای آزاد و دسترسی را بررسی کنید.',
        );
      }
      const current = await db.transaction(async (tx) => {
        await reset(tx, samples, !office);
        return summarize(tx, mode);
      });
      return { current, backup };
    } finally {
      await db.close();
    }
  } finally {
    await unlock();
  }
}

export interface Located {
  demo: { path: string; exists: boolean; summary: Summary | null; note?: string };
  office: { path: string; exists: boolean; summary: Summary | null; note?: string };
}
const located = async (path: string, mode: 'office' | 'demo') => {
  if (!(await optionalStat(path)))
    return { path, exists: false, summary: null, note: 'دیتابیس هنوز ساخته نشده است.' };
  if (!(await optionalStat(join(path, 'PG_VERSION'))))
    return { path, exists: true, summary: null, note: 'این پوشه دیتابیس PGlite نیست.' };
  try {
    const { db, state } = await identified(path, mode);
    await db.close();
    return { path, exists: true, summary: state };
  } catch (e) {
    return {
      path,
      exists: true,
      summary: null,
      note: e instanceof Error ? e.message : 'دیتابیس شناسایی نشد.',
    };
  }
};

// ── The installed Windows app ───────────────────────────────────────────────────────────────
// The local installer keeps everything under %LOCALAPPDATA%\com.bonyaad.construction.local:
// data/db is the office database and license is the licence state next to it. The tool has to
// recognise that folder itself instead of asking the operator to copy it out of memory, and it
// must treat a running installed app as "in use" exactly like the dev servers.

export const INSTALL_IDENTIFIER = 'com.bonyaad.construction.local';

/** The installed app's root (its data folder). `BONYAAD_INSTALLED_DATA` wins for testing. */
export function installedRoot(): string | undefined {
  const configured = process.env.BONYAAD_INSTALLED_DATA?.trim();
  if (configured) return resolve(configured);
  const base = process.env.LOCALAPPDATA?.trim() || process.env.APPDATA?.trim();
  return base ? join(base, INSTALL_IDENTIFIER) : undefined;
}
/** The office database of the installed app, or undefined when it is not installed here. */
export function installedDbPath(): string | undefined {
  const root = installedRoot();
  return root ? join(root, 'data', 'db') : undefined;
}
/** The licence state that belongs to that database. */
export const installedLicenseDir = (root = installedRoot()) => (root ? join(root, 'license') : undefined);

/** How a database folder was chosen, so the screen can say where it came from. */
export type Source = 'installed' | 'custom' | 'development';
export interface TargetLocation {
  path: string;
  licenseDir: string;
  source: Source;
  installed: boolean;
  exists: boolean;
}

/**
 * Which office database the operator means. An explicit path always wins (the tool still refuses
 * to guess about a folder it was not asked to touch); otherwise the installed app is preferred
 * over the development folder, because that is the copy a customer actually uses.
 */
export async function officeLocation(officePath?: unknown): Promise<TargetLocation> {
  const explicit = typeof officePath === 'string' ? officePath.trim() : '';
  const installed = installedDbPath();
  const path = resolve(explicit || installed || './var/main');
  const isInstalled = Boolean(installed) && resolve(path) === resolve(installed!);
  return {
    path,
    licenseDir: (isInstalled ? installedLicenseDir() : licenseDirFor(path)) ?? licenseDirFor(path),
    source: isInstalled ? 'installed' : explicit ? 'custom' : 'development',
    installed: isInstalled,
    exists: Boolean(await optionalStat(path)),
  };
}

// Both databases the desktop build actually uses, so an operator can see them before shipping.
export async function locateDatabases(officePath?: unknown): Promise<Located> {
  const demo = resolve(DEMO_PATH);
  const office = (await officeLocation(officePath)).path;
  return { demo: await located(demo, 'demo'), office: await located(office, 'office') };
}

export async function createDemo(path: unknown) {
  if (path !== undefined && path !== '')
    throw new ToolError(400, 'دمو فقط در مسیر ثابت ساخته می‌شود؛ مسیر دستی نپذیرفت.');
  const target = resolve(DEMO_PATH);
  await verifyEmbeddedPath(target, 'demo').catch((e) => conflict(e.message));
  if (await optionalStat(target))
    return conflict('پوشهٔ دمو از قبل وجود دارد؛ برای ساخت دوباره «نصب دوبارهٔ دادهٔ نمونه» را بزنید.');
  const unlock = await privateLock(target + '.maintenance.lock').catch((e) => conflict(e.message));
  try {
    await mkdir(target, { mode: 0o700 });
    const db = await openDb({ path: target });
    try {
      await migrate(db);
      await db.transaction(async (tx) => {
        await markInstallation(tx, 'demo', true);
        await seedDemo(tx, true);
      });
      await registerEmbedded(target, db);
      return { current: await summarize(db, 'demo'), backup: null };
    } finally {
      await db.close();
    }
  } finally {
    await unlock();
  }
}

// ── Stopping and restarting the local service ────────────────────────────────────────────────
// The installed app runs one Node process per window; it owns `<db>.lock` (database) and
// `<state>/runtime.lock` (licence). "Stopping the database" therefore means stopping that process.

export interface Running {
  label: string;
  path: string;
  owner: LockOwner;
}

const running = async (path: string, label: string): Promise<Running | null> => {
  const owner = await lockOwner(path);
  return owner ? { label, path, owner } : null;
};

// The installed app keeps <data>/data/db and <data>/license next to each other; a development
// `--embedded` database at ./var/main keeps its state at ./var/license.
export const licenseDirFor = (dbPath: string) =>
  basename(dirname(resolve(dbPath))) === 'data'
    ? join(dirname(dirname(resolve(dbPath))), 'license')
    : resolve('./var/license');

/** Both locks that keep the local app (or this tool) from opening the same office. */
export async function runningService(dbPath: string, licenseDir?: string) {
  const office = await running(dbPath + '.lock', 'دیتابیس دفتر');
  const license = licenseDir ? await running(join(licenseDir, 'runtime.lock'), 'وضعیت مجوز') : null;
  return { office, license };
}

const waitGone = async (path: string, pid: number | null, ms: number) => {
  const deadline = Date.now() + ms;
  for (;;) {
    const owner = await lockOwner(path);
    if (!owner) return true;
    if (pid !== null && !owner.alive) return true; // crashed between the checks
    if (Date.now() > deadline) return false;
    await new Promise((r) => setTimeout(r, 250));
  }
};

export interface StopReport {
  supported: boolean;
  stopped: boolean;
  path: string;
  pid: number | null;
  message: string;
}

/**
 * Stops the local service that owns the database. The embedded app is one process, so the only
 * safe lever is a signal to that exact PID; a lock whose owner is gone is released instead.
 */
export async function stopService(
  dbPath: string,
  options: { licenseDir?: string; force?: boolean; waitMs?: number } = {},
): Promise<StopReport> {
  const target = resolve(dbPath);
  const found = await runningService(target, options.licenseDir);
  const locks = [found.office, found.license].filter((x): x is Running => Boolean(x));
  if (!locks.length)
    return {
      supported: true,
      stopped: true,
      path: target,
      pid: null,
      message: 'سرویس محلی روی این دیتابیس در حال اجرا نیست؛ نیازی به توقف نبود.',
    };
  const { pid } = locks[0].owner;
  // Windows has no SIGTERM for a console-less process; ask the operator to close the window and
  // use «آزادکردن قفل» only when the owner is really gone.
  if (process.platform === 'win32')
    return {
      supported: false,
      stopped: false,
      path: target,
      pid,
      message: pid
        ? `برنامه با PID ${pid} باز است. پنجرهٔ بنیاد را ببندید (یا در Task Manager همین PID را End task کنید)؛ سپس «بررسی وضعیت سرویس» و اگر لازم شد «آزادکردن قفل باقی‌مانده» را بزنید.`
        : 'برنامه باز است ولی PID در فایل قفل نیست. آن را از Task Manager ببندید و سپس قفل را آزاد کنید.',
    };
  if (pid === null)
    return {
      supported: false,
      stopped: false,
      path: target,
      pid,
      message:
        'PID در فایل قفل ثبت نشده است. برنامه را دستی ببندید و سپس «آزادکردن قفل باقی‌مانده» را بزنید.',
    };
  if (!options.force)
    throw new ToolError(
      409,
      `برنامه اکنون با PID ${pid} روی این دیتابیس باز است. اول پنجرهٔ بنیاد را ببندید؛ اگر بسته شد و این پیام ماند، «توقف» را با تأیید دوباره انجام دهید.`,
    );
  try {
    process.kill(pid, 'SIGTERM');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'ESRCH') throw new ToolError(409, `ارسال فرمان توقف انجام نشد (${code ?? 'unknown'}).`);
  }
  const waitMs = options.waitMs ?? 12_000;
  for (const lock of locks) await waitGone(lock.path, lock.owner.pid, waitMs);
  const left = await runningService(target, options.licenseDir);
  if ([left.office, left.license].filter(Boolean).length)
    return {
      supported: true,
      stopped: false,
      path: target,
      pid,
      message: `پروسه با PID ${pid} در ${Math.round(waitMs / 1000)} ثانیه بسته نشد. یک بار دیگر تأیید کنید یا از Task Manager استفاده کنید.`,
    };
  return {
    supported: true,
    stopped: true,
    path: target,
    pid,
    message: `سرویس محلی (PID ${pid}) متوقف شد و قفل دیتابیس آزاد است. برای اجرای دوباره بنیاد را باز کنید.`,
  };
}

/** Removes a lock only when the process that wrote it is gone; never touches a live lock. */
export async function releaseStaleLocks(dbPath: string, licenseDir?: string) {
  const target = resolve(dbPath);
  const paths = [target + '.lock'];
  if (licenseDir) paths.push(join(licenseDir, 'runtime.lock'));
  const cleared: string[] = [];
  const kept: string[] = [];
  for (const path of paths) {
    const result = await clearStaleLock(path);
    if (result.removed) cleared.push(path);
    else if (result.owner?.alive) kept.push(`${path} (PID ${result.owner.pid ?? '؟'} در حال اجرا)`);
  }
  return { cleared, kept };
}

/**
 * The licence checkpoint is MAC-protected; if it is ever damaged (disk error, manual edit, copying
 * the folder between machines) the installation fails closed forever. This archives the damaged
 * file and lets the operator import a fresh licence. A live service must be stopped first.
 */
export async function resetLicense(licenseDir: string, options: { confirm?: unknown } = {}) {
  const dir = resolve(licenseDir);
  if (options.confirm !== true) throw new ToolError(400, 'این کار باید با تأیید صریح انجام شود.');
  const running = await runningService(join(dirname(dir), 'data', 'db'), dir);
  if (running.office?.owner.alive || running.license?.owner.alive)
    throw new ToolError(409, 'اول برنامه را کاملاً ببندید؛ وضعیت مجوز در حال استفاده است.');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const backup = join(dir, `licence-state-before-reset-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  const result = await LicenseGate.resetCheckpoint(dir, backup);
  if (!result.reset)
    return { reset: false, backup: null, message: 'وضعیت مجوز موجود نبود؛ چیزی تغییر نکرد.' };
  return {
    reset: true,
    backup,
    message:
      'وضعیت مجوز بایگانی و بازنشانی شد. حالا برنامه را باز کنید و فایل مجوز تازه را وارد کنید. داده‌های دفتر دست‌نخورده است.',
  };
}
