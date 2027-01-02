import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function ensurePrivateDir(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 });
}
export async function writePrivate(path: string, value: string | Buffer, replace = false) {
  await ensurePrivateDir(dirname(path));
  const temporary = replace ? `${path}.${randomBytes(8).toString('hex')}.tmp` : path;
  // An existing write-once key cannot be replaced by accident. Updates use rename of a flushed file.
  const file = await open(temporary, 'wx', 0o600);
  try {
    try {
      await file.writeFile(value);
      await file.sync();
    } finally {
      await file.close();
    }
    if (replace) await rename(temporary, path);
  } catch (e) {
    await unlink(temporary).catch(() => {});
    throw e;
  }
}
export interface LockOwner {
  pid: number | null;
  alive: boolean;
}

export function processAlive(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true; // this process holds it
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// A crash, power cut or "End task" leaves the PID file behind; without this the installation
// could never open again. Only a lock whose owner is provably gone is removed.
export async function lockOwner(path: string): Promise<LockOwner | null> {
  const text = await readFile(path, 'utf8').catch(() => null);
  if (text === null) return null;
  const pid = Number(text.trim().split(/\s/)[0]);
  return { pid: Number.isSafeInteger(pid) && pid > 0 ? pid : null, alive: processAlive(pid) };
}

export async function clearStaleLock(path: string) {
  const owner = await lockOwner(path);
  if (!owner) return { removed: false, owner: null };
  if (owner.alive) return { removed: false, owner };
  const gone = await unlink(path).then(
    () => true,
    () => false,
  );
  return { removed: gone, owner };
}

export async function privateLock(path: string, options: { recoverStale?: boolean } = {}) {
  await ensurePrivateDir(dirname(path));
  const attempt = () => open(path, 'wx', 0o600);
  let handle;
  try {
    handle = await attempt();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    if (!options.recoverStale)
      throw new Error('این مسیر در حال استفاده است. ابتدا برنامه یا ابزار دیگر را ببندید.');
    const cleared = await clearStaleLock(path);
    if (!cleared.removed)
      throw new Error(
        cleared.owner?.pid
          ? `این مسیر توسط برنامهٔ در حال اجرا (PID ${cleared.owner.pid}) استفاده می‌شود. آن را ببندید و دوباره تلاش کنید.`
          : 'این مسیر در حال استفاده است. ابتدا برنامه یا ابزار دیگر را ببندید.',
      );
    handle = await attempt();
  }
  try {
    await handle.writeFile(`${process.pid}\n`);
  } catch (e) {
    await unlink(path).catch(() => {});
    throw e;
  } finally {
    await handle.close();
  }
  // Releasing a lock that is already gone is not an error: two shutdown paths (the service's own
  // `close` and the licence gate's) can race, and the second one must not turn a clear message about
  // a busy port or a locked database into `ENOENT: unlink '<data>/license/runtime.lock'`.
  return async () => {
    try {
      await unlink(path);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  };
}
