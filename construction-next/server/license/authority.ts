import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
  type KeyObject,
} from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BOARDING_FORMAT,
  MACHINE_RE,
  MAX_LEASE_SECONDS,
  type ActivationFile,
} from '../../shared/licensing';
import { privateLock, writePrivate } from '../private-files';
import {
  LICENSE_PURPOSE,
  UUID,
  fingerprint,
  publicKeyFromPem,
  signed,
  timestamp,
  utcSeconds,
  type LicenseClaim,
} from './crypto';

const KEY_FORMAT = 'bonyaad-authority-v1';
const AAD = Buffer.from(KEY_FORMAT);
const credentialPattern = /^[A-Za-z0-9_-]{43}$/;
export interface LicenseRecord {
  id: string;
  label: string;
  machineKey: string;
  validThrough: number;
  online: boolean;
  revoked: boolean;
  revision: number;
  binding: number;
  createdAt: number;
  updatedAt: number;
}
export class AuthorityError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
const problem = (code: number, message: string): never => {
  throw new AuthorityError(code, message);
};
const object = (v: unknown): Record<string, unknown> =>
  !v || typeof v !== 'object' || Array.isArray(v)
    ? problem(400, 'قالب اطلاعات معتبر نیست.')
    : (v as Record<string, unknown>);
function phrase(v: unknown) {
  if (typeof v !== 'string' || v.length < 16 || v.length > 256)
    return problem(400, 'عبارت محافظ کلید باید حداقل ۱۶ کاراکتر و حداکثر ۲۵۶ کاراکتر باشد.');
  return v;
}
function derive(phraseValue: string, salt: Buffer) {
  return scryptSync(phraseValue, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });
}
function binary(v: unknown, length: number) {
  if (typeof v !== 'string' || v.length > 2048) throw new Error('Invalid encrypted key format');
  const b = Buffer.from(v, 'base64url');
  if (b.length !== length || b.toString('base64url') !== v) throw new Error('Invalid encrypted key format');
  return b;
}
const maybeFile = (path: string) =>
  readFile(path, 'utf8').catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
const keyFile = (dir: string) => join(dir, 'signer.encrypted.json');
export async function authorityExists(dir: string) {
  return (await maybeFile(keyFile(dir))) !== null;
}

export class Authority {
  private readonly secret: Buffer;
  readonly publicPem: string;
  readonly keyId: string;
  private constructor(
    private readonly dir: string,
    private readonly key: KeyObject,
    private readonly now = utcSeconds,
  ) {
    this.secret = key.export({ type: 'pkcs8', format: 'der' });
    const pub = createPublicKey(key);
    this.publicPem = pub.export({ type: 'spki', format: 'pem' }).toString();
    this.keyId = fingerprint(pub);
  }
  static async create(dir: string, pass: unknown, now = utcSeconds) {
    const passphrase = phrase(pass);
    const unlock = await privateLock(join(dir, 'update.lock'));
    try {
      if (await authorityExists(dir))
        return problem(409, 'کلید این دفتر از قبل وجود دارد؛ آن را باز کنید.');
      const { privateKey } = generateKeyPairSync('ed25519');
      const a = new Authority(dir, privateKey, now),
        salt = randomBytes(16),
        iv = randomBytes(12);
      const key = derive(passphrase, salt);
      try {
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(AAD);
        const ciphertext = Buffer.concat([cipher.update(a.secret), cipher.final()]);
        const b64 = (b: Buffer) => b.toString('base64url');
        await writePrivate(
          keyFile(dir),
          JSON.stringify({
            format: KEY_FORMAT,
            publicKey: a.publicPem,
            salt: b64(salt),
            iv: b64(iv),
            tag: b64(cipher.getAuthTag()),
            ciphertext: b64(ciphertext),
          }),
        );
      } finally {
        key.fill(0);
      }
      return a;
    } finally {
      await unlock();
    }
  }
  static async unlock(dir: string, pass: unknown, now = utcSeconds) {
    const passphrase = phrase(pass);
    const stored = await maybeFile(keyFile(dir));
    if (!stored) return problem(404, 'دفتر امضا پیدا نشد. نخست دفتر را بسازید.');
    try {
      const d = object(JSON.parse(stored));
      if (
        stored.length > 8192 ||
        d.format !== KEY_FORMAT ||
        typeof d.publicKey !== 'string' ||
        typeof d.ciphertext !== 'string' ||
        d.ciphertext.length > 512
      )
        throw new Error('Invalid signer');
      const pub = publicKeyFromPem(d.publicKey),
        iv = binary(d.iv, 12),
        wrapping = derive(passphrase, binary(d.salt, 16));
      let raw: Buffer | undefined;
      try {
        const decipher = createDecipheriv('aes-256-gcm', wrapping, iv);
        decipher.setAAD(AAD);
        decipher.setAuthTag(binary(d.tag, 16));
        raw = Buffer.concat([decipher.update(Buffer.from(d.ciphertext, 'base64url')), decipher.final()]);
        const key = createPrivateKey({ format: 'der', type: 'pkcs8', key: raw });
        if (key.asymmetricKeyType !== 'ed25519') throw new Error('Wrong signer');
        const a = new Authority(dir, key, now);
        if (a.keyId !== fingerprint(pub)) throw new Error('Signer does not match public key');
        return a;
      } finally {
        wrapping.fill(0);
        raw?.fill(0);
      }
    } catch {
      return problem(403, 'عبارت محافظ اشتباه است یا فایل دفتر امضا آسیب دیده است.');
    }
  }
  async list(): Promise<LicenseRecord[]> {
    const existing = await maybeFile(join(this.dir, 'registry.json'));
    if (existing === null) return [];
    if (existing.length > 12 * 1024 * 1024) throw new Error('Registry too large');
    const reg = object(JSON.parse(existing));
    if (reg.authority !== this.keyId || !Array.isArray(reg.records))
      throw new Error('Registry does not match signing key');
    const records = reg.records as LicenseRecord[];
    const seen = new Set<string>();
    for (const r of records) {
      if (
        !r ||
        !UUID.test(r.id) ||
        seen.has(r.id) ||
        typeof r.label !== 'string' ||
        !r.label.trim() ||
        r.label.length > 150 ||
        !MACHINE_RE.test(r.machineKey) ||
        typeof r.online !== 'boolean' ||
        typeof r.revoked !== 'boolean' ||
        !timestamp(r.validThrough) ||
        !timestamp(r.createdAt) ||
        !timestamp(r.updatedAt) ||
        !Number.isSafeInteger(r.revision) ||
        r.revision < 1 ||
        !Number.isSafeInteger(r.binding) ||
        r.binding < 1
      )
        throw new Error('Corrupt license registry');
      seen.add(r.id);
    }
    return records;
  }
  async save(raw: unknown, id?: string) {
    const d = object(raw);
    const label = typeof d.label === 'string' ? d.label.trim() : '';
    const machineKey = typeof d.machineKey === 'string' ? d.machineKey.trim().toUpperCase() : '';
    if (
      !label ||
      label.length > 150 ||
      /[\u0000-\u001f]/.test(label) ||
      !MACHINE_RE.test(machineKey) ||
      !timestamp(d.validThrough) ||
      typeof d.online !== 'boolean' ||
      typeof d.revoked !== 'boolean'
    )
      return problem(400, 'نام، Machine Key، تاریخ ختم و وضعیت مجوز را درست وارد کنید.');
    const unlock = await privateLock(join(this.dir, 'update.lock'));
    try {
      const list = await this.list(),
        now = this.now();
      if (!timestamp(now)) return problem(400, 'ساعت سیستم صدور را بررسی کنید.');
      const at = id ? list.findIndex((r) => r.id === id) : -1,
        before = list[at];
      if (id && !before) return problem(404, 'مجوز یافت نشد.');
      if (before && d.revision !== before.revision)
        return problem(409, 'مجوز تغییر کرده است. فهرست را تازه کنید.');
      if (!id && (d.revoked || d.validThrough <= now))
        return problem(400, 'تاریخ ختم مجوز تازه باید در آینده باشد.');
      if (list.length >= 20_000 && !before) return problem(409, 'ظرفیت دفتر به پایان رسیده است.');
      if (
        !d.revoked &&
        d.validThrough > now &&
        list.some((r) => r.id !== id && r.machineKey === machineKey && !r.revoked && r.validThrough > now)
      )
        return problem(409, 'برای این دستگاه یک مجوز فعال موجود است؛ همان را ویرایش کنید.');
      const after: LicenseRecord = {
        id: before?.id ?? randomUUID(),
        label,
        machineKey,
        validThrough: d.validThrough,
        online: d.online,
        revoked: d.revoked,
        revision: (before?.revision ?? 0) + 1,
        binding: before ? (before.machineKey === machineKey ? before.binding : before.binding + 1) : 1,
        createdAt: before?.createdAt ?? now,
        updatedAt: now,
      };
      if (before) list[at] = after;
      else list.push(after);
      await writePrivate(
        join(this.dir, 'registry.json'),
        JSON.stringify({ authority: this.keyId, records: list }),
        true,
      );
      return after;
    } finally {
      await unlock();
    }
  }
  private credential(r: LicenseRecord) {
    const h = createHmac('sha256', this.secret)
      .update(`bonyaad-renew/v1\0${r.id}\0${r.machineKey}\0${r.binding}`)
      .digest('base64url');
    return h;
  }
  private base(r: LicenseRecord, now: number) {
    return {
      purpose: LICENSE_PURPOSE as typeof LICENSE_PURPOSE,
      id: r.id,
      machineKey: r.machineKey,
      issuedAt: now,
      revision: r.revision,
    };
  }
  private signLease(r: LicenseRecord, now: number) {
    if (r.revoked || r.validThrough <= now)
      return problem(409, 'مجوز لغو یا منقضی است؛ فایل معتبر صادر نمی‌شود.');
    if (!timestamp(now) || now < r.updatedAt - 60) return problem(400, 'ساعت سیستم صدور را بررسی کنید.');
    return signed(
      {
        ...this.base(r, now),
        kind: 'lease',
        label: r.label,
        validThrough: r.validThrough,
        expiresAt: Math.min(r.validThrough, now + MAX_LEASE_SECONDS),
      },
      this.key,
    );
  }
  async issue(id: string): Promise<ActivationFile> {
    const r = (await this.list()).find((x) => x.id === id);
    if (!r) return problem(404, 'مجوز یافت نشد.');
    const now = this.now(),
      lease = this.signLease(r, now);
    const enrollment = r.online
      ? signed({ ...this.base(r, now), kind: 'enrollment', credential: this.credential(r) }, this.key)
      : undefined;
    return { format: BOARDING_FORMAT, lease, enrollment };
  }
  async renew(raw: unknown) {
    const { id, machineKey, credential } = object(raw);
    if (
      typeof id !== 'string' ||
      !UUID.test(id) ||
      typeof machineKey !== 'string' ||
      !MACHINE_RE.test(machineKey) ||
      typeof credential !== 'string' ||
      !credentialPattern.test(credential)
    )
      return null;
    const r = (await this.list()).find((x) => x.id === id);
    if (
      !r ||
      r.machineKey !== machineKey ||
      !timingSafeEqual(Buffer.from(credential), Buffer.from(this.credential(r)))
    )
      return null;
    const now = this.now();
    if (!timestamp(now) || now < r.updatedAt - 60) return null;
    if (r.revoked || r.validThrough <= now) {
      const denial: LicenseClaim = { ...this.base(r, now), kind: 'denial' };
      return signed(denial, this.key);
    }
    if (!r.online) return null;
    return this.signLease(r, now);
  }
}
