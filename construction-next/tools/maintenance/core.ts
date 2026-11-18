import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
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
import { DEFAULT_CATEGORIES, markInstallation, seedDemo } from '../../server/seed';
import { writeEmbeddedArchive } from '../../scripts/embedded-backup';
import { privateLock } from '../../server/private-files';
import { ToolError } from '../local';

const tables = [
  'activity',
  'advances',
  'attendance',
  'categories',
  'company',
  'contract_machines',
  'contracts',
  'counters',
  'create_requests',
  'customers',
  'employees',
  'expenses',
  'files',
  'kahta',
  'leaves',
  'machine_logs',
  'machinery',
  'payroll',
  'projects',
  'receipts',
  'revenue',
  'sarafi',
  'sessions',
  'settlements',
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
  if (office && (typeof userPath !== 'string' || userPath.length > 1200 || !isAbsolute(userPath.trim())))
    throw new ToolError(400, 'مسیر کامل و مطلق پوشهٔ دیتابیس محلی را وارد کنید.');
  const target = resolve(office ? (userPath as string).trim() : DEMO_PATH);
  const path = await verifyEmbeddedPath(target, office ? 'office' : 'demo').catch((e) =>
    conflict(e.message),
  );
  const backupDir = await resolvedFolder(backupRoot);
  if (inside(path, backupDir) || inside(backupDir, path))
    return conflict('پوشهٔ پشتیبان و دیتابیس باید جدا باشند.');
  if (!(await optionalStat(path))) {
    if (office || operation === 'remove-demo') return conflict('دیتابیس هدف پیدا نشد.');
    return { operation, path, backupDir, current: null };
  }
  const { db, state } = await identified(path, office ? 'office' : 'demo');
  try {
    return { operation, path, backupDir, current: state };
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
  await sql.exec("INSERT INTO company(id,name) VALUES(1,'شرکت ساختمانی')");
  await sql.query('INSERT INTO categories(name) SELECT unnest($1::text[])', [DEFAULT_CATEGORIES]);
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

// Both databases the desktop build actually uses, so an operator can see them before shipping.
export async function locateDatabases(officePath?: unknown): Promise<Located> {
  const demo = resolve(DEMO_PATH);
  const configured = typeof officePath === 'string' && officePath.trim() ? officePath.trim() : '';
  const fallback = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'com.bonyaad.construction.local', 'data', 'db')
    : '';
  const office = resolve(configured || fallback || './var/main');
  if (office === demo)
    return { demo: await located(demo, 'demo'), office: await located(office, 'office') };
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
