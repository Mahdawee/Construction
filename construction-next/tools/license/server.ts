import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Authority, authorityExists, type LicenseRecord } from '../../server/license/authority';
import {
  verified,
  fingerprint,
  publicKeyFromPem,
  publicKeysFromPem,
  type Lease,
} from '../../server/license/crypto';
import { REPO_PUBLISHER_FILE, readPublisherFile, writePublisherFile } from '../../publisher-pem';
import { ToolError, isEntrypoint, launchToken, launchTool, portNumber, toolApp } from '../local';
import { archiveName, exportKeyArchive, importKeyArchive, inspectArchive } from './keyring';

export const authorityDir = () =>
  resolve(process.env.BONYAAD_AUTHORITY_DIR || join(homedir(), '.bonyaad-authority'));

/** Fingerprints of every key in publisher.pem (a publisher may trust several keys at once). */
export async function publishedFingerprints(): Promise<string[]> {
  try {
    return publicKeysFromPem(await readPublisherFile(REPO_PUBLISHER_FILE)).map(fingerprint);
  } catch {
    return [];
  }
}
export async function publishedFingerprint() {
  const list = await publishedFingerprints();
  return list.length ? list.join(' · ') : undefined;
}

export function buildLicenseTool(dir: string, token: string, port = 4191) {
  const app = toolApp(token, port, {
    html: fileURLToPath(new URL('./ui.html', import.meta.url)),
    js: fileURLToPath(new URL('./ui.js', import.meta.url)),
    css: fileURLToPath(new URL('./ui.css', import.meta.url)),
  });
  let authority: Authority | undefined,
    lastAttempt = 0,
    timer: ReturnType<typeof setTimeout> | undefined;
  const idle = 15 * 60 * 1000;
  const lock = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    authority = undefined;
  };
  const idleTimer = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(lock, idle);
    timer.unref();
  };
  function unlocked() {
    if (!authority) throw new ToolError(423, 'دفتر قفل است. با عبارت محافظ باز کنید.');
    idleTimer();
    return authority;
  }
  app.addHook('onClose', async () => lock());
  app.get('/tool/status', async () => ({
    configured: await authorityExists(dir),
    unlocked: !!authority,
    fingerprint: authority?.keyId ?? (await publishedFingerprint()),
    dir,
    publishedFingerprint: await publishedFingerprint(),
    publishedFingerprints: await publishedFingerprints(),
    publisherFile: REPO_PUBLISHER_FILE,
  }));
  app.post('/tool/unlock', async (req) => {
    if (Date.now() - lastAttempt < 1000) throw new ToolError(429, 'کمی صبر کنید و دوباره امتحان کنید.');
    lastAttempt = Date.now();
    const body = req.body as { passphrase?: unknown; create?: boolean } | null;
    authority = await (body?.create
      ? Authority.create(dir, body.passphrase)
      : Authority.unlock(dir, body?.passphrase));
    idleTimer();
    return { ok: true };
  });
  app.post('/tool/lock', async () => {
    lock();
    return { ok: true };
  });
  app.get('/tool/public-key', (_req, reply) =>
    reply
      .header('Content-Disposition', 'attachment; filename="public.pem"')
      .type('application/x-pem-file')
      .send(unlocked().publicPem),
  );
  app.get('/tool/licenses', async () => ({ records: await unlocked().list() }));
  app.post('/tool/licenses', (req) => unlocked().save(req.body));
  app.patch<{ Params: { id: string } }>('/tool/licenses/:id', (req) =>
    unlocked().save(req.body, req.params.id),
  );
  app.post<{ Params: { id: string } }>('/tool/licenses/:id/export', async (req, reply) => {
    const file = await unlocked().issue(req.params.id);
    return reply
      .header('Content-Disposition', `attachment; filename="bonyaad-${req.params.id}.bonyaad-license"`)
      .type('application/json')
      .send(JSON.stringify(file, null, 2));
  });

  // The same signed file, as text, so the operator can paste it into the activation screen
  // instead of (or as well as) sending a file over chat.
  app.post<{ Params: { id: string } }>('/tool/licenses/:id/text', async (req) => {
    const file = await unlocked().issue(req.params.id);
    const record = (await unlocked().list()).find((x) => x.id === req.params.id);
    return {
      text: JSON.stringify(file, null, 2),
      label: record?.label ?? req.params.id,
      validThrough: record?.validThrough ?? null,
    };
  });

  // Key management: the archive is the customer-independent backup of the signing identity.
  app.get('/tool/key/archive', async (_req, reply) => {
    const a = unlocked();
    const { text, archive } = await exportKeyArchive(a, dir);
    return reply
      .header('Content-Disposition', `attachment; filename="${archiveName(archive.fingerprint)}"`)
      .type('application/json')
      .send(text);
  });
  app.post('/tool/key/inspect', async (req) => {
    unlocked();
    const body = req.body as { text?: unknown } | null;
    if (typeof body?.text !== 'string') throw new ToolError(400, 'فایل کلید ارسال نشد.');
    const archive = inspectArchive(body.text);
    return {
      fingerprint: archive.fingerprint,
      exportedAt: archive.exportedAt,
      counts: archive.counts,
      sameKey: archive.fingerprint === authority?.keyId,
      replacesExisting: await authorityExists(dir),
    };
  });
  app.post('/tool/key/import', async (req) => {
    const body = req.body as {
      text?: unknown;
      fingerprint?: unknown;
      passphrase?: unknown;
      replace?: unknown;
    } | null;
    if (typeof body?.text !== 'string') throw new ToolError(400, 'فایل کلید ارسال نشد.');
    authority = await importKeyArchive(
      dir,
      body.text,
      body.fingerprint,
      body.passphrase,
      body.replace === true,
    );
    idleTimer();
    return { fingerprint: authority.keyId, records: (await authority.list()).length };
  });
  app.post('/tool/publisher', async (req) => {
    const body = req.body as { pem?: unknown; replace?: unknown } | null;
    const pem = typeof body?.pem === 'string' ? body.pem : unlocked().publicPem;
    const next = publicKeysFromPem(pem).map(fingerprint).join(' · ');
    // The checked-in publisher.pem is what every installed copy trusts. Overwriting it with a
    // different desk key would orphan already-issued licences, so it needs an explicit replace.
    const list = await publishedFingerprints();
    const current = list.length ? list.join(' · ') : undefined;
    const added = publicKeysFromPem(pem).map(fingerprint);
    if (list.length && !added.some((f) => list.includes(f)) && body?.replace !== true)
      throw new ToolError(
        409,
        `publisher.pem این مخزن کلید دیگری است (${current}). اگر آن را عوض کنید، مجوزهای صادرشدهٔ قبلی و نصب‌های موجود دیگر پذیرفته نمی‌شوند. برای تأیید دوباره بزنید.`,
      );
    await writePublisherFile(pem);
    return {
      publisherFile: REPO_PUBLISHER_FILE,
      fingerprint: next,
      replaced: Boolean(current && current !== next),
    };
  });
  app.post<{ Params: { id: string } }>('/tool/licenses/:id/test', async (req) => {
    const a = unlocked();
    const record = (await a.list()).find((r: LicenseRecord) => r.id === req.params.id);
    if (!record) throw new ToolError(404, 'مجوز یافت نشد.');
    // Self-test: sign a lease, then verify it with the public key a customer build ships.
    const lease = await a.issue(record.id);
    // First, the file itself must be intact for this desk.
    const own = verified(lease.lease, publicKeyFromPem(a.publicPem)) as Lease;
    if (own.kind !== 'lease' || own.machineKey !== record.machineKey)
      throw new ToolError(409, 'امضای فایل مجوز با این دفتر نمی‌خواند.');
    // Then, the public key the customer build ships must accept it. If the repo file is another
    // desk's key, the answer says so instead of claiming success.
    const list = await publishedFingerprints();
    const published = list.length ? list.join(' · ') : undefined;
    if (!list.includes(a.keyId))
      return {
        ok: false,
        verifiedAgainst: 'دفتر این ابزار',
        publishedFingerprint: published,
        expiresAt: own.expiresAt,
        enrollment: Boolean(lease.enrollment),
        note: published
          ? 'publisher.pem داخل مخزن کلید دفتر دیگری است؛ برای این کلید، ساخت نصب با LICENSE_PUBLIC_KEY_FILE یا دکمهٔ «نوشتن publisher.pem در مخزن» لازم است.'
          : 'publisher.pem در مخزن وجود ندارد؛ پیش از ساخت نصب آن را بنویسید.',
      };
    return {
      ok: true,
      verifiedAgainst: 'publisher.pem',
      expiresAt: own.expiresAt,
      enrollment: Boolean(lease.enrollment),
    };
  });
  return app;
}

// The standalone exe (`tools/license/exe-entry.ts`) starts the desk itself and never reaches this
// block. The checkout's entry starts here — without top-level await, so the bundle for the exe can be
// one CommonJS file.
export function startLicenseDesk() {
  const port = portNumber(process.env.BONYAAD_LICENSE_TOOL_PORT, 4191),
    token = launchToken();
  return launchTool(buildLicenseTool(authorityDir(), token, port), port, token);
}
// A standalone exe (`exe-entry.ts`) sets the packed-assets map and starts the desk itself, even if
// the bundled path makes it look like the entrypoint; the guard keeps one desk, not two.
if (
  isEntrypoint(import.meta.url) &&
  !(globalThis as { __BONYAAD_SEA_ASSETS__?: unknown }).__BONYAAD_SEA_ASSETS__
)
  void startLicenseDesk().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
