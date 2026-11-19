import { randomBytes } from 'node:crypto';
import { readFile, mkdir } from 'node:fs/promises';
import { join, isAbsolute, resolve } from 'node:path';
import { openDb, migrate } from './db';
import { initialize } from './seed';
import { registerEmbedded, verifyEmbeddedPath } from './embedded-site';
import { openInstallationLicense } from './install-license';
import { buildApp } from './app';

// Invoked by the bundled native launcher; never reads .env or binds an external interface.
const data = process.argv[2];
if (!data || !isAbsolute(data) || process.argv.length !== 3)
  throw new Error('The Windows launcher must pass an absolute app data folder.');
const config = await readFile('local-installation.json', 'utf8')
  .then((text) => JSON.parse(text) as { renewalUrl?: string })
  .catch(() => ({}) as { renewalUrl?: string });
const home = resolve(data);
process.env.SECURE_COOKIES = '0';
delete process.env.DEBUG_SQL;
await mkdir(home, { recursive: true, mode: 0o700 });
const token = randomBytes(32).toString('base64url');
/** Stable loopback port: the window's origin keys the stored preferences. */
const PREFERRED_PORT = 41917;
const gate = await openInstallationLicense({
  publicKeyFile: resolve('publisher.pem'),
  state: join(home, 'license'),
  renewal: config.renewalUrl ?? '',
});
let db: Awaited<ReturnType<typeof openDb>> | undefined;
try {
  const path = await verifyEmbeddedPath(join(home, 'data', 'db'), 'office');
  db = await openDb({ path });
  await migrate(db);
  await initialize(db, false, { localSetup: true });
  await registerEmbedded(path, db);
  const app = await buildApp(db, { license: gate, local: { token } });
  app.addHook('onClose', async () => {
    try {
      await db?.close();
    } finally {
      await gate.close();
    }
  });
  let exiting = false;
  function close() {
    if (exiting) return;
    exiting = true;
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  }
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
  process.stdin.once('end', close);
  process.stdin.once('error', close);
  process.stdin.resume();
  // The window's origin has to stay the same on every launch: the interface stores the office's
  // language, calendar, theme and density in the browser's localStorage, which is scoped to an
  // origin (scheme + host + port). With a random port every start looked like a brand-new machine
  // and the settings silently fell back to their defaults, so the app tries one fixed loopback port
  // first and only falls back to a free one when that port is taken by something else.
  const preferred = Number(process.env.PORT ?? PREFERRED_PORT);
  let address: string;
  try {
    address = await app.listen({ host: '127.0.0.1', port: preferred });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
    address = await app.listen({ host: '127.0.0.1', port: 0 });
  }
  process.stdout.write(`BONYAAD_READY ${address} ${token}\n`);
} catch (e) {
  try {
    await db?.close();
  } finally {
    await gate.close();
  }
  throw e;
}
