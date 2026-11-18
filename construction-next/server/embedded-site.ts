import { lstat, readFile, realpath } from 'node:fs/promises';
import { join, relative, resolve, sep, isAbsolute } from 'node:path';
import type { Sql } from './db';
import { UUID } from './license/crypto';
import { clearStaleLock, writePrivate } from './private-files';

export const DEMO_PATH = './var/demo-workspace';
const MARKER = '.bonyaad-embedded.json';
const FORMAT = 'bonyaad-embedded-v1';
export type Mode = 'office' | 'demo';
export interface Installation {
  id: string;
  mode: Mode;
}
export const optionalStat = (path: string) =>
  lstat(path).catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
const key = (s: string) => (process.platform === 'win32' ? s.toLowerCase() : s);
export function inside(dir: string, path: string) {
  const sub = relative(key(dir), key(path));
  return !sub || (!isAbsolute(sub) && sub !== '..' && !sub.startsWith('..' + sep));
}
export async function existingFolder(path: string) {
  const abs = resolve(path),
    info = await optionalStat(abs);
  if (!info?.isDirectory() || key(await realpath(abs)) !== key(abs))
    throw new Error('Folder not found, or a symbolic link/junction was selected.');
  return abs;
}
export async function resolvedFolder(path: string): Promise<string> {
  const abs = resolve(path);
  if (await optionalStat(abs)) return existingFolder(abs);
  return join(await resolvedFolder(resolve(abs, '..')), relative(resolve(abs, '..'), abs));
}
export async function verifyEmbeddedPath(path: string, mode: Mode) {
  const target = await resolvedFolder(path);
  for (const reserved of [resolve(DEMO_PATH), resolve('./var/demo')]) {
    if (mode === 'office' && (inside(reserved, target) || inside(target, reserved)))
      throw new Error('Choose a database folder separate from the demo directories.');
  }
  if (await optionalStat(join(target, 'postmaster.pid')))
    throw new Error('Database in use by PostgreSQL (postmaster.pid exists). Stop the database first.');
  // A crash leaves the PID file behind; only a lock whose process is provably gone is removed.
  if (await optionalStat(target + '.lock')) {
    const cleared = await clearStaleLock(target + '.lock');
    if (!cleared.removed)
      throw new Error(
        'Database in use' +
          (cleared.owner?.pid ? ` by PID ${cleared.owner.pid}` : '') +
          '. Stop the database first.',
      );
  }
  const marker = await readMarker(target);
  if (marker && marker.mode !== mode)
    throw new Error('This embedded database is registered for the other mode (office/demo).');
  if (mode === 'demo' && !marker && (await optionalStat(join(target, 'PG_VERSION'))))
    throw new Error('Refusing to open an unregistered database as demo.');
  return target;
}
export async function embeddedIdentity(db: Sql): Promise<Installation> {
  const [record] = await db.query('SELECT instance_id,mode FROM app_installation WHERE singleton');
  if (
    typeof record?.instance_id !== 'string' ||
    !UUID.test(record.instance_id) ||
    !['office', 'demo'].includes(record.mode)
  )
    throw new Error('Not an initialized Bonyaad database.');
  return { id: record.instance_id, mode: record.mode };
}
export async function readMarker(path: string): Promise<Installation | null> {
  const file = join(path, MARKER),
    info = await optionalStat(file);
  if (!info) return null;
  if (!info.isFile() || info.size > 512) throw new Error('Invalid embedded database marker.');
  const m = JSON.parse(await readFile(file, 'utf8'));
  if (
    m?.format !== FORMAT ||
    typeof m.id !== 'string' ||
    !UUID.test(m.id) ||
    !['office', 'demo'].includes(m.mode)
  )
    throw new Error('Invalid embedded database marker.');
  return { id: m.id, mode: m.mode };
}
export async function registerEmbedded(path: string, db: Sql) {
  const record = await embeddedIdentity(db),
    before = await readMarker(path);
  if (before && (before.mode !== record.mode || before.id !== record.id))
    throw new Error('The embedded database marker does not match this installation.');
  if (!before) await writePrivate(join(path, MARKER), JSON.stringify({ format: FORMAT, ...record }));
  return record;
}
