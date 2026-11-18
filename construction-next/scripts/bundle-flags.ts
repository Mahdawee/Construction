import { createPublicKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';

/** Rejects anything that is not a bare editable Ed25519 PUBLIC KEY file. */
export async function publicPem(path: string) {
  const pem = (await readFile(path, 'utf8')).trim();
  if (
    pem.length > 2048 ||
    !/^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+=/\r\n]+-----END PUBLIC KEY-----$/.test(pem) ||
    createPublicKey(pem).asymmetricKeyType !== 'ed25519'
  )
    throw new Error('Only the Ed25519 PUBLIC KEY is accepted. Never use the private key in a build.');
  return pem + '\n';
}

// Distinct identifiers keep a preview install from ever upgrading (and rewriting) a real
// customer installation on the same machine.
export const PREVIEW_IDENTIFIER = 'com.bonyaad.construction.preview';
export const bundleIdentifier = (preview = false) =>
  preview ? PREVIEW_IDENTIFIER : 'com.bonyaad.construction.local';
