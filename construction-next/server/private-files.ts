import { randomBytes } from 'node:crypto';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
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
export async function privateLock(path: string) {
  await ensurePrivateDir(dirname(path));
  const handle = await open(path, 'wx', 0o600).catch((e) => {
    if (e.code === 'EEXIST')
      throw new Error('این مسیر در حال استفاده است. ابتدا برنامه یا ابزار دیگر را ببندید.');
    throw e;
  });
  try {
    await handle.writeFile(`${process.pid}\n`);
  } catch (e) {
    await unlink(path).catch(() => {});
    throw e;
  } finally {
    await handle.close();
  }
  return () => unlink(path);
}
