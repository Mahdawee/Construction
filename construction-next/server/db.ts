import { mkdir, open, readdir, readFile, realpath, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { clearStaleLock } from './private-files';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import pg from 'pg';

export type Row = Record<string, any>;
export interface Sql {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
}
export interface Database extends Sql {
  transaction<T>(callback: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  engine: 'postgres' | 'embedded';
  dumpDataDir?(): Promise<Blob>;
  /** The embedded data folder, when this database is a file on this machine. */
  path?: string;
}
const asText = (s: string) => s;
const parsers = { 20: asText, 1082: asText, 1700: asText }; // bigint, date and numeric do not lose precision
for (const [oid, parser] of Object.entries(parsers)) pg.types.setTypeParser(Number(oid), parser);

export async function openDb({
  url,
  path = './var/db',
  loadDataDir,
}: { url?: string; path?: string; loadDataDir?: Blob } = {}): Promise<Database> {
  if (url) {
    const pool = new pg.Pool({
      connectionString: url,
      max: 12,
      connectionTimeoutMillis: 5000,
      statement_timeout: 35000,
    });
    pool.on('error', () => console.error('Database idle connection interrupted.'));
    const adapter = (client: pg.Pool | pg.PoolClient): Sql => ({
      query: async <T extends Row>(s: string, params?: unknown[]) =>
        (await client.query<T>(s, params)).rows,
      exec: async (s) => {
        await client.query(s);
      },
    });
    return {
      ...adapter(pool),
      engine: 'postgres',
      close: () => pool.end(),
      async transaction<T>(fn: (sql: Sql) => Promise<T>) {
        const conn = await pool.connect();
        try {
          await conn.query('BEGIN');
          const result = await fn(adapter(conn));
          await conn.query('COMMIT');
          return result;
        } catch (err) {
          await conn.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          conn.release();
        }
      },
    };
  }
  let location = path === 'memory://' ? path : resolve(path);
  let lock: string | undefined;
  if (location !== 'memory://') {
    await mkdir(location, { recursive: true, mode: 0o700 });
    location = await realpath(location);
    lock = `${location}.lock`;
    const claim = () => open(lock!, 'wx', 0o600);
    let file: Awaited<ReturnType<typeof claim>>;
    try {
      file = await claim();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      // A crashed or killed process leaves the PID file behind; recover only if that PID is gone.
      const cleared = await clearStaleLock(lock);
      // This message is what the Windows launcher shows when a second copy of the app, or another
      // tool, still holds the office's books: it names the folder and the owning process and says
      // what to close. The English tail stays for the log and for a reader of `backend-error.log`.
      if (!cleared.removed)
        throw new Error(
          `دفتر برنامه باز است و برنامهٔ دیگری آن را گرفته است: ${location}\n` +
            `پنجرهٔ بنیاد را ببندید (اگر دیده نمی‌شود، در Task Manager پروسهٔ Bonyaad Construction Local را ببندید)` +
            ` و دوباره باز کنید.` +
            (cleared.owner?.pid ? `\nپروسهٔ نگهدارنده: PID ${cleared.owner.pid}` : '') +
            `\nEmbedded database is locked: ${location}. Stop the other process before reopening.`,
        );
      file = await claim();
    }
    try {
      await file.writeFile(`${process.pid}\n`);
    } catch (e) {
      await unlink(lock).catch(() => {});
      throw e;
    } finally {
      await file.close();
    }
  }
  try {
    const db = await PGlite.create(location, { parsers, extensions: { pg_trgm }, loadDataDir });
    const adapter = (sql: Pick<PGlite, 'query' | 'exec'>): Sql => ({
      query: async <T extends Row>(s: string, p?: unknown[]) => (await sql.query<T>(s, p)).rows,
      exec: async (s) => {
        await sql.exec(s);
      },
    });
    let closed = false;
    return {
      ...adapter(db),
      engine: 'embedded',
      path: location,
      dumpDataDir: () => db.dumpDataDir('gzip'),
      transaction: (fn) => db.transaction((tx) => fn(adapter(tx))),
      async close() {
        if (closed) return;
        closed = true;
        await db.close();
        if (lock) await unlink(lock);
      },
    };
  } catch (error) {
    if (lock) await unlink(lock).catch(() => {});
    throw error;
  }
}
async function migrations() {
  const dir = new URL('./migrations/', import.meta.url);
  const names = (await readdir(dir)).filter((p) => /^\d+_.*\.sql$/.test(p)).sort();
  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(new URL(name, dir), 'utf8');
      return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    }),
  );
}
async function history(sql: Sql) {
  return new Map(
    (await sql.query('SELECT name,checksum FROM schema_migrations')).map((r) => [r.name, r.checksum]),
  );
}
export async function checkMigrations(db: Sql) {
  const expected = await migrations(),
    actual = await history(db);
  return actual.size === expected.length && expected.every((x) => actual.get(x.name) === x.checksum);
}
export async function migrate(db: Database) {
  const files = await migrations();
  await db.transaction(async (tx) => {
    if (db.engine === 'postgres') await tx.query('SELECT pg_advisory_xact_lock(728431903)');
    await tx.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    );
    const applied = await history(tx);
    for (const name of applied.keys()) {
      if (!files.some((f) => f.name === name))
        throw new Error(
          `Unknown applied migration: ${name}. Do not open a newer database with older code.`,
        );
    }
    for (const { name, sql, checksum } of files) {
      if (applied.has(name)) {
        if (applied.get(name) !== checksum) throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations(name, checksum) VALUES($1,$2)', [name, checksum]);
    }
  });
}
export function bind(params: unknown[], value: unknown) {
  params.push(value);
  return `$${params.length}`;
}
export interface AuditOptions {
  /** The log line this change reverses, when the office undid something. */
  undoOf?: number | null;
  /** Whether the log line offers an undo. Destructive and restorable changes set it. */
  reversible?: boolean;
}
export async function audit(
  sql: Sql,
  actor: number | null,
  action: string,
  entity: string,
  id?: number | null,
  project?: number | null,
  before?: Row | null,
  after?: Row | null,
  options: AuditOptions = {},
) {
  const safe = (r?: Row | null) =>
    r
      ? JSON.stringify(
          Object.fromEntries(
            Object.entries(r).filter(([k]) => !['password_hash', 'bytes', 'token_hash'].includes(k)),
          ),
        )
      : null;
  await sql.query(
    `INSERT INTO activity(actor_id,action,entity,record_id,project_id,before_data,after_data,undo_of,reversible)
     VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9)`,
    [
      actor,
      action,
      entity,
      id ?? null,
      project ?? null,
      safe(before),
      safe(after),
      options.undoOf ?? null,
      options.reversible ?? false,
    ],
  );
}
