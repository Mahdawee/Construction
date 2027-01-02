import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { publicKeysFromPem } from './server/license/crypto';

// publisher.pem is public material: it can live in the repository so neither a build nor a
// server start needs a secret. Only the holder of a private key can issue a valid lease. The file
// holds one PUBLIC KEY block per trusted signing desk: a licence signed by any of them is accepted,
// so a desk can be rotated without cutting off installations that still hold an older licence.
// A standalone licence exe has no repository around it: its publisher file lives in the portable
// data folder beside the exe, named by `BONYAAD_PUBLISHER_FILE`. A checkout keeps the checked-in file.
export const REPO_PUBLISHER_FILE = process.env.BONYAAD_PUBLISHER_FILE
  ? resolve(process.env.BONYAAD_PUBLISHER_FILE)
  : resolve('publisher.pem');

export async function readPublisherFile(path: string) {
  let pem: string;
  try {
    pem = await readFile(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT')
      throw new Error(
        `کلید عمومی ناشر پیدا نشد: ${path}\nOpen the licence tool, choose «دریافت کلید عمومی» and save the file as publisher.pem — see docs/license.md.`,
      );
    throw e;
  }
  // Rejects private PEMs, other key types and truncated files. A publisher may trust several
  // keys at once, so every PUBLIC KEY block in the file must be a valid Ed25519 key.
  publicKeysFromPem(pem);
  return pem.trim() + '\n';
}

export const resolvePublisherFile = (configured?: string) =>
  readPublisherFile(configured ? resolve(configured) : REPO_PUBLISHER_FILE);

// Used by the licence tool so a rebuilt installer trusts the same key as the signing desk.
export async function writePublisherFile(pem: string) {
  publicKeysFromPem(pem);
  await writeFile(REPO_PUBLISHER_FILE, pem.trim() + '\n', { mode: 0o644 });
  return REPO_PUBLISHER_FILE;
}
