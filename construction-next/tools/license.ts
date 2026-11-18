import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Authority, authorityExists } from '../server/license/authority';
import { fingerprint, publicKeyFromPem } from '../server/license/crypto';
import { REPO_PUBLISHER_FILE, readPublisherFile } from '../publisher-pem';
import { ToolError, isEntrypoint, launchToken, launchTool, portNumber, toolApp } from './local';

export const authorityDir = () =>
  resolve(process.env.BONYAAD_AUTHORITY_DIR || join(homedir(), '.bonyaad-authority'));
// What a customer build will trust: the checked-in public key, if one exists.
const publishedFingerprint = async () => {
  try {
    return fingerprint(publicKeyFromPem(await readPublisherFile(REPO_PUBLISHER_FILE)));
  } catch {
    return undefined;
  }
};
export function buildLicenseTool(dir: string, token: string, port = 4191) {
  const app = toolApp(token, port, 'license');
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
    // While unlocked show the signing key; otherwise show the key the installer will trust.
    fingerprint: authority?.keyId ?? (await publishedFingerprint()),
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
  app.get('/tool/publisher', (_req, reply) =>
    reply
      .header('Content-Disposition', 'attachment; filename="publisher.pem"')
      .type('application/x-pem-file')
      .send(unlocked().publicPem),
  );
  app.post('/tool/licenses', (req) => unlocked().save(req.body));
  app.patch<{ Params: { id: string } }>('/tool/licenses/:id', (req) =>
    unlocked().save(req.body, req.params.id),
  );
  app.post<{ Params: { id: string } }>('/tool/licenses/:id/export', async (req, reply) => {
    const file = await unlocked().issue(req.params.id);
    return reply
      .header('Content-Disposition', `attachment; filename="bonyaad-${req.params.id}.bonyaad-license"`)
      .send(file);
  });
  return app;
}
if (isEntrypoint(import.meta.url)) {
  const port = portNumber(process.env.BONYAAD_LICENSE_TOOL_PORT, 4191),
    token = launchToken();
  await launchTool(buildLicenseTool(authorityDir(), token, port), port, token);
}
