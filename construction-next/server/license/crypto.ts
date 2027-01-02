import {
  createHash,
  createPublicKey,
  sign as signBytes,
  verify as verifyBytes,
  type KeyObject,
} from 'node:crypto';
import {
  BOARDING_FORMAT,
  MACHINE_RE,
  MAX_LEASE_SECONDS,
  type ActivationFile,
} from '../../shared/licensing';

export const LICENSE_PURPOSE = 'bonyaad-license-v1';
export const CLOCK_TOLERANCE = 60;
const TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
interface Base {
  purpose: typeof LICENSE_PURPOSE;
  id: string;
  machineKey: string;
  issuedAt: number;
  revision: number;
}
export interface Lease extends Base {
  kind: 'lease';
  label: string;
  expiresAt: number;
  validThrough: number;
}
export interface Denial extends Base {
  kind: 'denial';
}
export interface Enrollment extends Base {
  kind: 'enrollment';
  credential: string;
}
export type LicenseClaim = Lease | Denial | Enrollment;
export type LicenseDecision = Lease | Denial;

export class LicenseError extends Error {
  constructor(
    public kind: 'invalid' | 'machine' | 'expired' | 'older' | 'clock' | 'integrity',
    message: string,
  ) {
    super(message);
  }
}
export const invalid = () => new LicenseError('invalid', 'فایل یا امضای مجوز معتبر نیست.');
export const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw invalid();
  return v as Record<string, unknown>;
};
export const utcSeconds = () => Math.floor(Date.now() / 1000);
export const timestamp = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 1577836800 && v <= 7258118400;

const PUBLIC_BLOCK = /^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+=/\r\n]+-----END PUBLIC KEY-----$/;

/**
 * Every Ed25519 public key in a publisher key file.
 *
 * A publisher may trust more than one signing key at once (an older desk whose licences are still
 * valid, a fresh desk, a key restored from a backup). `publisher.pem` therefore holds either one
 * PEM block or several, one after another, and every block is trusted. Private material is still
 * refused outright: a customer install must never be shipped a private key.
 */
export function publicKeysFromPem(pem: string): KeyObject[] {
  if (pem.length > 8192) throw new Error('The publisher key file is larger than 8 KB.');
  const blocks = pem
    .replace(/\r\n/g, '\n')
    .split(/(?=-----BEGIN PUBLIC KEY-----)/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!blocks.length)
    throw new Error('Configure the publisher’s Ed25519 PUBLIC KEY (PEM). Do not distribute a private key.');
  const keys: KeyObject[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (block.length > 2048 || !PUBLIC_BLOCK.test(block))
      throw new Error(
        'Configure the publisher’s Ed25519 PUBLIC KEY (PEM). Do not distribute a private key.',
      );
    const key = createPublicKey(block);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('The publisher key must be Ed25519.');
    const id = fingerprint(key);
    if (!seen.has(id)) {
      seen.add(id);
      keys.push(key);
    }
  }
  return keys;
}
export function publicKeyFromPem(pem: string) {
  // Accept only public material, not a private PEM accidentally pasted into a customer install.
  if (
    pem.length > 2048 ||
    !/^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+=/\r\n]+-----END PUBLIC KEY-----\s*$/.test(pem.trim())
  ) {
    throw new Error('Configure the publisher’s Ed25519 PUBLIC KEY (PEM). Do not distribute a private key.');
  }
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('The publisher key must be Ed25519.');
  return key;
}
export const fingerprint = (key: KeyObject) =>
  createHash('sha256')
    .update(key.export({ format: 'der', type: 'spki' }))
    .digest('hex')
    .slice(0, 24)
    .toUpperCase();
export function signed(claim: LicenseClaim, key: KeyObject) {
  if (key.type !== 'private' || key.asymmetricKeyType !== 'ed25519') throw invalid();
  const payload = Buffer.from(JSON.stringify(claim));
  return `${payload.toString('base64url')}.${signBytes(null, payload, key).toString('base64url')}`;
}
/**
 * A signed licence file or token must be signed by ONE of the publisher's keys.
 *
 * The publisher may hold several public keys at once: the desk that signs today, an older desk
 * whose licences are still valid, and a key of a fresh installation. `key` is either one key or
 * an ordered list of them; the first key whose signature verifies wins. Every caller gets the
 * same claim shape, so a multi-key publisher is no different from a single-key one downstream.
 */
export function verified(token: unknown, key: KeyObject | KeyObject[]): LicenseClaim {
  if (typeof token !== 'string' || token.length > 4096 || !TOKEN.test(token)) throw invalid();
  const [payloadPart, sigPart] = token.split('.');
  const payload = Buffer.from(payloadPart, 'base64url'),
    signature = Buffer.from(sigPart, 'base64url');
  if (payload.toString('base64url') !== payloadPart || signature.toString('base64url') !== sigPart)
    throw invalid();
  const keys = Array.isArray(key) ? key : [key];
  const accepted = keys.some(
    (k) =>
      k?.type === 'public' && k.asymmetricKeyType === 'ed25519' && verifyBytes(null, payload, k, signature),
  );
  if (!accepted) throw invalid();
  let json: unknown;
  try {
    json = JSON.parse(payload.toString('utf8'));
  } catch {
    throw invalid();
  }
  const c = record(json);
  if (
    c.purpose !== LICENSE_PURPOSE ||
    typeof c.id !== 'string' ||
    !UUID.test(c.id) ||
    typeof c.machineKey !== 'string' ||
    !MACHINE_RE.test(c.machineKey) ||
    !timestamp(c.issuedAt) ||
    typeof c.revision !== 'number' ||
    !Number.isSafeInteger(c.revision) ||
    c.revision < 1
  )
    throw invalid();
  const base: Base = {
    purpose: LICENSE_PURPOSE,
    id: c.id,
    machineKey: c.machineKey,
    issuedAt: c.issuedAt,
    revision: c.revision,
  };
  if (c.kind === 'enrollment' && typeof c.credential === 'string' && SECRET.test(c.credential))
    return { ...base, kind: 'enrollment', credential: c.credential };
  if (c.kind === 'denial') return { ...base, kind: 'denial' };
  if (
    c.kind !== 'lease' ||
    typeof c.label !== 'string' ||
    !c.label.trim() ||
    c.label.length > 150 ||
    !timestamp(c.expiresAt) ||
    !timestamp(c.validThrough) ||
    c.expiresAt <= c.issuedAt ||
    c.expiresAt - c.issuedAt > MAX_LEASE_SECONDS ||
    c.expiresAt > c.validThrough
  )
    throw invalid();
  return { ...base, kind: 'lease', label: c.label, expiresAt: c.expiresAt, validThrough: c.validThrough };
}
export function parseFile(input: unknown): ActivationFile {
  let v = input;
  if (typeof v === 'string') {
    if (v.length > 12000) throw invalid();
    try {
      v = JSON.parse(v);
    } catch {
      throw invalid();
    }
  }
  const f = record(v);
  if (
    f.format !== BOARDING_FORMAT ||
    typeof f.lease !== 'string' ||
    f.lease.length > 4096 ||
    (f.enrollment !== undefined && (typeof f.enrollment !== 'string' || f.enrollment.length > 4096))
  )
    throw invalid();
  return { format: BOARDING_FORMAT, lease: f.lease, enrollment: f.enrollment as string | undefined };
}
