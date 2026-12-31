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

  // The port and the settings: the interface keeps the office's language, calendar, theme and
  // density in localStorage, which is scoped to an origin (scheme + host + port). A different port
  // is therefore a different desk as far as the browser is concerned, and the clerk's settings
  // silently fall back to their defaults. So the launch always takes the same port, and when it is
  // taken the launch stops with a sentence instead of moving to another port behind the clerk's
  // back. Preferences are also stored in the office's own database (`/api/prefs`), so they survive
  // the message: nothing is lost by asking for the old window to be closed first.
  const preferred = Number(process.env.PORT ?? PREFERRED_PORT);
  let address: string;
  try {
    address = await app.listen({ host: '127.0.0.1', port: preferred });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
    throw new Error(
      `پورت ${preferred} در دسترس نیست؛ بنیاد احتمالاً از قبل باز است یا برنامهٔ دیگری این پورت را گرفته است. ` +
        'پنجرهٔ بنیاد را ببندید (اگر دیده نمی‌شود، در Task Manager پروسهٔ Bonyaad Construction Local را ببندید) ' +
        'و دوباره باز کنید. اگر باز هم این پیام را دیدید، برنامهٔ دیگری را که پورت ' +
        `${preferred} را گرفته است ببندید.`,
    );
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
