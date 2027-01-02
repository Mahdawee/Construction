import { createHmac, randomBytes, timingSafeEqual, type KeyObject } from 'node:crypto';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { MACHINE_RE, TRIAL_SECONDS, type LicenseStatus, type TrialInfo } from '../../shared/licensing';
import { privateLock, writePrivate } from '../private-files';
import {
  CLOCK_TOLERANCE,
  LicenseError,
  fingerprint,
  invalid,
  parseFile,
  record,
  timestamp,
  utcSeconds,
  verified,
  type Enrollment,
  type LicenseDecision,
} from './crypto';

const STATE_LIMIT = 256 * 1024;
const REFRESH_MS = 5 * 60 * 1000;
interface Floor {
  revision: number;
  issuedAt: number;
  denied: boolean;
}
interface Saved {
  version: 1;
  machineKey: string;
  highWater: number;
  decision?: string;
  enrollment?: string;
  floors: Record<string, Floor>;
  /** Epoch second the 7-day device trial began. Written once; a signed licence does not erase it. */
  trialStartedAt?: number;
}
type Clock = { wall: () => number; monotonic: () => number };
const systemClock = { wall: utcSeconds, monotonic: () => performance.now() };
type RenewalTransport = (
  url: string,
  payload: { id: string; machineKey: string; credential: string },
  signal?: AbortSignal,
) => Promise<unknown>;
const integrity = () =>
  new LicenseError('integrity', 'وضعیت ذخیره‌شدهٔ مجوز معتبر نیست؛ مسئول نصب باید آن را بررسی کند.');
const mac = (k: Buffer, data: string) => createHmac('sha256', k).update(data).digest('hex');
const optional = (path: string) =>
  readFile(path).catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });

async function requestLease(
  url: string,
  payload: { id: string; machineKey: string; credential: string },
  signal?: AbortSignal,
) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000),
  });
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > 8192) {
        await reader.cancel();
        return null;
      }
      parts.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  return record(JSON.parse(Buffer.concat(parts).toString('utf8'))).token;
}
function renewalEndpoint(value?: string) {
  if (!value) return undefined;
  const u = new URL(value);
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== '/v1/lease'
  )
    throw new Error('LICENSE_RENEWAL_URL must be https://<issuer>/v1/lease.');
  return u.href;
}

export class LicenseGate {
  private timer?: ReturnType<typeof setInterval>;
  private current?: LicenseDecision;
  private enrolled?: Enrollment;
  private saved: Saved;
  private compromised = false;
  private delivered = 0;
  private tail: Promise<unknown> = Promise.resolve();
  private pendingRenewal: Promise<void> | null = null;
  private lastAttempt = -Infinity;
  private readonly bootWall: number;
  private readonly bootMono: number;
  private readonly authorityId: string;
  private readonly publisherKeys: KeyObject[];
  private closed = false;
  /** The one in-flight `close()`, so a second caller waits for it instead of racing it. */
  private closing: Promise<void> = Promise.resolve();

  private constructor(
    private readonly options: {
      dir: string;
      machineKey: string;
      pub: KeyObject | KeyObject[];
      clock: Clock;
      url?: string;
      send: RenewalTransport;
    },
    private readonly key: Buffer,
    private readonly unlock: () => Promise<void>,
  ) {
    const { clock, machineKey } = options;
    this.bootWall = clock.wall();
    this.bootMono = clock.monotonic();
    // Every trusted publisher key, primary first. A licence signed by any of them opens the office.
    this.publisherKeys = Array.isArray(options.pub) ? options.pub : [options.pub];
    this.authorityId = this.publisherKeys.map(fingerprint).join(' · ');
    this.saved = { version: 1, machineKey, highWater: this.bootWall, floors: {} };
  }
  static async open(options: {
    dir: string;
    machineKey: string;
    pub: KeyObject | KeyObject[];
    renewalUrl?: string;
    clock?: Clock;
    transport?: RenewalTransport;
    timers?: boolean;
  }) {
    const trusted = Array.isArray(options.pub) ? options.pub : [options.pub];
    if (
      !MACHINE_RE.test(options.machineKey) ||
      !trusted.length ||
      trusted.some((k) => !k || k.type !== 'public' || k.asymmetricKeyType !== 'ed25519')
    )
      throw invalid();
    const url = renewalEndpoint(options.renewalUrl);
    const unlock = await privateLock(join(options.dir, 'runtime.lock'), { recoverStale: true });
    try {
      const keyPath = join(options.dir, 'checkpoint.key');
      const previousKey = await optional(keyPath);
      const key = previousKey ?? randomBytes(32);
      const gate = new LicenseGate(
        { ...options, url, clock: options.clock ?? systemClock, send: options.transport ?? requestLease },
        key,
        unlock,
      );
      const state = await optional(join(options.dir, 'state.json'));
      if (!state && !previousKey) {
        await writePrivate(keyPath, key);
        await gate.persist(gate.saved);
      } else if (!state || !previousKey || key.length !== 32) gate.compromised = true;
      else {
        try {
          gate.load(state);
        } catch {
          gate.compromised = true;
        }
      }
      if (options.timers !== false) {
        gate.timer = setInterval(() => {
          void gate.flush().catch(() => {
            gate.compromised = true;
          });
          void gate.renew();
        }, 30_000);
        gate.timer.unref();
        void gate.renew();
      }
      return gate;
    } catch (e) {
      await unlock();
      throw e;
    }
  }
  private load(state: Buffer) {
    if (state.length > STATE_LIMIT) throw integrity();
    const outer = record(JSON.parse(state.toString('utf8')));
    if (
      typeof outer.contents !== 'string' ||
      typeof outer.mac !== 'string' ||
      !/^[0-9a-f]{64}$/.test(outer.mac) ||
      !timingSafeEqual(Buffer.from(mac(this.key, outer.contents), 'hex'), Buffer.from(outer.mac, 'hex'))
    )
      throw integrity();
    const inner = record(JSON.parse(outer.contents));
    if (inner.version !== 1 || inner.machineKey !== this.options.machineKey || !timestamp(inner.highWater))
      throw integrity();
    const floors: Record<string, Floor> = Object.create(null);
    for (const [id, v] of Object.entries(record(inner.floors))) {
      const f = record(v);
      if (
        !/^[0-9a-f-]{36}$/.test(id) ||
        typeof f.revision !== 'number' ||
        !Number.isSafeInteger(f.revision) ||
        f.revision < 1 ||
        !timestamp(f.issuedAt) ||
        typeof f.denied !== 'boolean'
      )
        throw integrity();
      floors[id] = { revision: f.revision, issuedAt: f.issuedAt, denied: f.denied };
    }
    if (inner.decision !== undefined) {
      const p = verified(inner.decision, this.publisherKeys);
      if (p.kind === 'enrollment' || p.machineKey !== inner.machineKey) throw integrity();
      this.current = p;
    }
    if (inner.enrollment !== undefined) {
      const p = verified(inner.enrollment, this.publisherKeys);
      if (p.kind !== 'enrollment' || p.machineKey !== inner.machineKey || p.id !== this.current?.id)
        throw integrity();
      this.enrolled = p;
    }
    // The trial start lives inside the MAC, so deleting the field (to restart the trial) is
    // rejected as tampering on the next start, exactly like editing a lease.
    if (inner.trialStartedAt !== undefined && !timestamp(inner.trialStartedAt)) throw integrity();
    this.saved = {
      version: 1,
      machineKey: inner.machineKey,
      highWater: inner.highWater,
      floors,
      decision: inner.decision as string | undefined,
      enrollment: inner.enrollment as string | undefined,
      trialStartedAt: inner.trialStartedAt as number | undefined,
    };
    this.delivered = inner.highWater;
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn);
    this.tail = next.catch(() => {});
    return next;
  }
  private async persist(value: Saved) {
    const contents = JSON.stringify(value),
      bytes = Buffer.from(JSON.stringify({ contents, mac: mac(this.key, contents) }));
    if (bytes.length > STATE_LIMIT) throw integrity();
    try {
      await writePrivate(join(this.options.dir, 'state.json'), bytes, true);
    } catch {
      this.compromised = true;
      throw integrity();
    }
    this.delivered = value.highWater;
  }
  private time() {
    const wall = this.options.clock.wall();
    const expected = Math.floor(
      this.bootWall + Math.max(0, this.options.clock.monotonic() - this.bootMono) / 1000,
    );
    const reference = Math.max(this.saved.highWater, expected);
    if (!timestamp(wall) || wall + CLOCK_TOLERANCE < reference)
      throw new LicenseError('clock', 'ساعت دستگاه عقب رفته یا درست نیست. ساعت سیستم را بررسی کنید.');
    const now = Math.max(wall, reference);
    this.saved.highWater = now;
    return now;
  }
  status(canImport = false): LicenseStatus {
    const { machineKey } = this.options;
    let reason: LicenseStatus['reason'] = 'missing',
      remainingSeconds: number | undefined;
    try {
      if (this.closed || this.compromised) throw integrity();
      const now = this.time();
      if (this.current?.kind === 'denial') reason = 'revoked';
      else if (this.current?.kind === 'lease') {
        remainingSeconds = Math.max(0, this.current.expiresAt - now);
        reason = remainingSeconds ? 'active' : 'expired';
      }
    } catch (e) {
      reason = e instanceof LicenseError && e.kind === 'clock' ? 'clock' : 'integrity';
    }
    const trial = this.trialStatus();
    // The trial unlocks the same office data as a lease, but it is a separate, clearly-labelled
    // period: the activation screen and the banner both rely on `reason === 'trial'`.
    if (reason === 'missing' && trial.active) reason = 'trial';
    return {
      mode: 'licensed',
      active: reason === 'active' || reason === 'trial',
      trial,
      reason,
      machineKey,
      fingerprint: this.authorityId,
      licenseId: this.current?.id,
      label: this.current?.kind === 'lease' ? this.current.label : undefined,
      expiresAt: this.current?.kind === 'lease' ? this.current.expiresAt : undefined,
      validThrough: this.current?.kind === 'lease' ? this.current.validThrough : undefined,
      remainingSeconds,
      renewal: this.options.url && this.enrolled ? 'automatic' : 'manual',
      canImport: canImport && !this.compromised && !this.closed,
    };
  }
  /** The 7-day trial, evaluated against the same monotonic high-water clock as a lease. */
  trialStatus(): TrialInfo {
    if (this.closed || this.compromised) return { used: false, active: false };
    const startedAt = this.saved.trialStartedAt;
    if (startedAt === undefined) return { used: false, active: false };
    let now: number;
    try {
      now = this.time();
    } catch {
      // A rolled-back clock must not extend the trial either; report it as ended.
      return { used: true, active: false, startedAt, endsAt: startedAt + TRIAL_SECONDS };
    }
    const endsAt = startedAt + TRIAL_SECONDS,
      remainingSeconds = Math.max(0, endsAt - now);
    return { used: true, active: remainingSeconds > 0, startedAt, endsAt, remainingSeconds };
  }

  /** Starts the trial once per device. The start second is sealed into the checkpoint. */
  async startTrial() {
    if (this.closed || this.compromised) throw integrity();
    return this.serial(async () => {
      if (this.saved.trialStartedAt !== undefined) return this.status(true);
      const now = this.time();
      const next: Saved = {
        ...this.saved,
        trialStartedAt: now,
        highWater: Math.max(now, this.saved.highWater),
      };
      await this.persist(next);
      this.saved = next;
      return this.status(true);
    });
  }

  private async adopt(
    token: string,
    decision: LicenseDecision,
    enrollmentToken?: string,
    keepEnrollment = false,
  ) {
    if (this.closed || this.compromised) throw integrity();
    if (decision.machineKey !== this.options.machineKey)
      throw new LicenseError('machine', 'مجوز برای این دستگاه صادر نشده است.');
    const now = this.time();
    if (decision.issuedAt > this.options.clock.wall() + CLOCK_TOLERANCE)
      throw new LicenseError('clock', 'زمان صدور مجوز در آینده است؛ ساعت دستگاه را بررسی کنید.');
    if (decision.kind === 'lease' && decision.expiresAt <= now)
      throw new LicenseError('expired', 'مهلت این فایل مجوز تمام شده است. از کارفرما فایل تازه بگیرید.');
    const last = this.saved.floors[decision.id];
    if (
      last &&
      (decision.revision < last.revision ||
        decision.issuedAt < last.issuedAt ||
        (last.denied && decision.kind === 'lease' && decision.revision === last.revision))
    )
      throw new LicenseError('older', 'نسخهٔ قدیمی یا لغوشدهٔ مجوز پذیرفته نمی‌شود.');
    const nextToken =
      enrollmentToken ??
      (keepEnrollment && decision.id === this.enrolled?.id ? this.saved.enrollment : undefined);
    const enrollment = nextToken ? verified(nextToken, this.publisherKeys) : undefined;
    if (
      enrollment &&
      (enrollment.kind !== 'enrollment' ||
        enrollment.machineKey !== decision.machineKey ||
        enrollment.id !== decision.id ||
        enrollment.revision > decision.revision ||
        enrollment.issuedAt > decision.issuedAt)
    )
      throw invalid();
    const next: Saved = {
      ...this.saved,
      decision: token,
      enrollment: nextToken,
      highWater: Math.max(now, decision.issuedAt),
      floors: {
        ...this.saved.floors,
        [decision.id]: {
          revision: decision.revision,
          issuedAt: decision.issuedAt,
          denied: decision.kind === 'denial',
        },
      },
    };
    await this.persist(next);
    // status() can advance the high-water time while the file is being flushed.
    next.highWater = Math.max(next.highWater, this.saved.highWater);
    this.saved = next;
    this.current = decision;
    this.enrolled = enrollment;
  }
  async activate(file: unknown) {
    const envelope = parseFile(file),
      claim = verified(envelope.lease, this.publisherKeys);
    if (claim.kind !== 'lease') throw invalid();
    await this.serial(() => this.adopt(envelope.lease, claim, envelope.enrollment));
    return this.status();
  }
  async flush() {
    return this.serial(async () => {
      if (this.closed || this.compromised) return;
      try {
        this.time();
      } catch {
        return;
      }
      if (this.saved.highWater > this.delivered) await this.persist({ ...this.saved });
    });
  }
  renew(manual = false): Promise<void> {
    if (this.pendingRenewal) return this.pendingRenewal;
    const enrolled = this.enrolled,
      url = this.options.url;
    const check = this.options.clock.monotonic();
    if (
      this.closed ||
      this.compromised ||
      !url ||
      !enrolled ||
      check - this.lastAttempt < (manual ? 15_000 : REFRESH_MS)
    )
      return Promise.resolve();
    this.lastAttempt = check;
    this.pendingRenewal = (async () => {
      // A failed or slow issuer must never hold the traffic / API behind an offline network.
      const abort = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        timer = setTimeout(() => abort.abort(), 8000);
        const token = await this.options.send(
          url,
          {
            id: enrolled.id,
            machineKey: enrolled.machineKey,
            credential: enrolled.credential,
          },
          abort.signal,
        );
        if (typeof token !== 'string') return;
        const p = verified(token, this.publisherKeys);
        if (p.kind === 'enrollment' || p.id !== enrolled.id) return;
        await this.serial(async () => {
          if (this.enrolled !== enrolled || this.closed) return;
          await this.adopt(token, p, undefined, true);
        });
      } catch {
        // An outage, untrusted reply, or refusal cannot extend a signed lease.
      } finally {
        if (timer) clearTimeout(timer);
      }
    })().finally(() => {
      this.pendingRenewal = null;
    });
    return this.pendingRenewal;
  }
  /**
   * Drops a damaged checkpoint after a verified copy. Only the local date/anti-rollback state is
   * lost: the installation must import a fresh licence again, and nothing else changes.
   * The MAC key is removed too, because a key without state is itself treated as tampering.
   */
  static async resetCheckpoint(dir: string, backup: string) {
    const files = ['state.json', 'checkpoint.key'];
    const present = [];
    for (const name of files) {
      const body = await optional(join(dir, name));
      if (body) present.push(name);
    }
    if (!present.length) return { reset: false, backup: null };
    for (const name of present) {
      const target = `${backup}.${name}`;
      const body = await readFile(join(dir, name));
      await writeFile(target, body, { mode: 0o600, flag: 'wx' }).catch((e) => {
        throw new Error(
          (e as NodeJS.ErrnoException).code === 'EEXIST'
            ? 'A backup with this name already exists; choose another path.'
            : `Backup failed: ${(e as Error).message}`,
        );
      });
      await unlink(join(dir, name));
    }
    return { reset: true, backup };
  }
  async close() {
    // A second caller (the app's `onClose` hook and the launcher's error path, for instance) waits
    // for the first close to finish instead of running a second `flush`/`unlock` beside it.
    if (this.closed) return this.closing;
    if (this.timer) clearInterval(this.timer);
    this.closing = (async () => {
      try {
        await this.flush();
      } finally {
        this.closed = true;
        await this.unlock();
      }
    })();
    return this.closing;
  }
}
