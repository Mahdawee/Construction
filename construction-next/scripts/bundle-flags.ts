import { createPublicKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const PUBLIC_BLOCK = /^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+=/\r\n]+-----END PUBLIC KEY-----$/;

/**
 * Rejects anything that is not a bare editable Ed25519 PUBLIC KEY file. A publisher may list
 * several keys in one file: each PEM block is checked and all of them are shipped in the bundle.
 */
export async function publicPem(path: string) {
  const pem = (await readFile(path, 'utf8')).replace(/\r\n/g, '\n').trim();
  const blocks = pem
    .split(/(?=-----BEGIN PUBLIC KEY-----)/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (
    !blocks.length ||
    pem.length > 8192 ||
    blocks.some(
      (b) => b.length > 2048 || !PUBLIC_BLOCK.test(b) || createPublicKey(b).asymmetricKeyType !== 'ed25519',
    )
  )
    throw new Error('Only the Ed25519 PUBLIC KEY is accepted. Never use the private key in a build.');
  return blocks.join('\n') + '\n';
}

// Distinct identifiers keep a preview install from ever upgrading (and rewriting) a real
// customer installation on the same machine.
export const PREVIEW_IDENTIFIER = 'com.bonyaad.construction.preview';
export const bundleIdentifier = (preview = false) =>
  preview ? PREVIEW_IDENTIFIER : 'com.bonyaad.construction.local';
