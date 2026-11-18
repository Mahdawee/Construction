import { readFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Authority, AuthorityError } from '../../server/license/authority';
import { fingerprint, publicKeyFromPem } from '../../server/license/crypto';
import { ToolError } from '../local';

// A key archive is a *public* backup format: the signer file inside stays encrypted with its
// own passphrase, so the archive never contains a usable private key on its own.
export const keyArchiveFormat = 'bonyaad-key-archive-v1';

export interface KeyArchive {
  format: typeof keyArchiveFormat;
  exportedAt: string;
  fingerprint: string;
  publicKey: string;
  signer: Record<string, unknown>;
  registry: Record<string, unknown> | null;
  counts: { licenses: number; active: number; revoked: number };
}

export const signerFile = (dir: string) => join(dir, 'signer.encrypted.json');
export const registryFile = (dir: string) => join(dir, 'registry.json');

export const readMaybe = (path: string) =>
  readFile(path, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });

export async function exportKeyArchive(authority: Authority, dir: string) {
  const signer = JSON.parse(await readFile(signerFile(dir), 'utf8')) as Record<string, unknown>;
  const registryText = await readMaybe(registryFile(dir));
  const registry = registryText ? (JSON.parse(registryText) as Record<string, unknown>) : null;
  const records = (registry?.records ?? []) as { revoked: boolean; validThrough: number }[];
  const now = Math.floor(Date.now() / 1000);
  const archive: KeyArchive = {
    format: keyArchiveFormat,
    exportedAt: new Date().toISOString(),
    fingerprint: authority.keyId,
    publicKey: authority.publicPem.trim(),
    signer,
    registry,
    counts: {
      licenses: records.length,
      active: records.filter((r) => !r.revoked && r.validThrough > now).length,
      revoked: records.filter((r) => r.revoked).length,
    },
  };
  return { text: JSON.stringify(archive, null, 2) + '\n', archive };
}

export function inspectArchive(text: string): KeyArchive {
  if (text.length > 32 * 1024 * 1024) throw new ToolError(400, 'فایل کلید بیش از حد بزرگ است.');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ToolError(400, 'فایل کلید JSON معتبر نیست.');
  }
  const a = raw as Partial<KeyArchive>;
  if (a?.format !== keyArchiveFormat) throw new ToolError(400, 'این فایل، آرشیو کلید بنیاد نیست.');
  if (!a.signer || typeof a.signer !== 'object' || typeof a.publicKey !== 'string' || !a.fingerprint)
    throw new ToolError(400, 'محتوای فایل کلید کامل نیست.');
  if (fingerprint(publicKeyFromPem(a.publicKey)) !== a.fingerprint)
    throw new ToolError(400, 'کلید عمومی و اثر انگشت داخل فایل با هم نمی‌خوانند.');
  return a as KeyArchive;
}

// Restores into an empty folder (or one holding the same key); anything else needs an explicit
// replacement so an operator cannot silently destroy the only signing key.
export async function importKeyArchive(
  dir: string,
  text: string,
  confirmFingerprint: unknown,
  passphrase: unknown,
  replace = false,
) {
  const archive = inspectArchive(text);
  if (confirmFingerprint !== archive.fingerprint)
    throw new ToolError(400, 'اثر انگشت تأیید با فایل نمی‌خواند. اثر انگشت را عیناً وارد کنید.');
  const existingSigner = await readMaybe(signerFile(dir));
  let existingId = '';
  if (existingSigner) {
    try {
      existingId = fingerprint(publicKeyFromPem(JSON.parse(existingSigner).publicKey));
    } catch {
      existingId = 'unknown';
    }
    if (!replace)
      throw new ToolError(
        409,
        existingId === archive.fingerprint
          ? 'این کلید از قبل در دفتر موجود است؛ باز کردن دفتر کافی است.'
          : 'در این پوشه کلید دیگری وجود دارد. برای جایگزینی، گزینهٔ «جایگزینی کلید موجود» را تأیید کنید.',
      );
    if (existingId === 'unknown')
      throw new ToolError(409, 'فایل کلید فعلی خوانده نشد؛ پیش از جایگزینی از پوشه پشتیبان بگیرید.');
  }
  const previous = existingSigner
    ? { signer: existingSigner, registry: await readMaybe(registryFile(dir)) }
    : null;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(signerFile(dir), JSON.stringify(archive.signer), { mode: 0o600 });
  if (archive.registry)
    await writeFile(registryFile(dir), JSON.stringify(archive.registry), { mode: 0o600 });
  try {
    // Prove the passphrase opens the restored key before reporting success.
    return await Authority.unlock(dir, passphrase);
  } catch (e) {
    if (previous) {
      await writeFile(signerFile(dir), previous.signer, { mode: 0o600 });
      if (previous.registry !== null)
        await writeFile(registryFile(dir), previous.registry, { mode: 0o600 });
      else await rm(registryFile(dir), { force: true });
    } else {
      await rm(signerFile(dir), { force: true });
      await rm(registryFile(dir), { force: true });
    }
    if (e instanceof AuthorityError) throw e;
    throw e;
  }
}

export const archiveName = (fingerprintValue: string) =>
  `bonyaad-key-${fingerprintValue.slice(0, 8).toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
