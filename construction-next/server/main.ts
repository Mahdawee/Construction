import { existsSync } from 'node:fs';
import { openDb, migrate } from './db';
import { initialize } from './seed';
import { DEMO_PATH, registerEmbedded, verifyEmbeddedPath } from './embedded-site';
import { buildApp } from './app';
import { openInstallationLicense } from './install-license';
import type { LicenseGate } from './license/gate';

if (existsSync('.env')) process.loadEnvFile('.env');
const args = process.argv.slice(2);
if (
  args.some((v) => !['--demo', '--embedded', '--license'].includes(v)) ||
  (args.includes('--demo') && args.includes('--embedded'))
) {
  throw new Error(
    'Use start for PostgreSQL, --embedded for a single-process office, or --demo [--license].',
  );
}
const demo = args.includes('--demo'),
  embedded = args.includes('--embedded'),
  // Opt-in so the public preview stays a demo, while the activation flow can be tested locally.
  licensedDemo = demo && args.includes('--license');
if (licensedDemo && embedded)
  throw new Error('--license applies to the demo or a real installation, not --embedded.');
const url = demo || embedded ? undefined : process.env.DATABASE_URL;
if (!demo && !embedded && !url)
  throw new Error('Set DATABASE_URL to a dedicated PostgreSQL database, or use npm run preview:demo.');
const path = url
  ? undefined
  : await verifyEmbeddedPath(
      demo ? DEMO_PATH : process.env.DB_PATH || './var/main',
      demo ? 'demo' : 'office',
    );
const port = Number(process.env.PORT || '4173');
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT must be between 1 and 65535.');
const db = await openDb({ url, path });
let license: LicenseGate | undefined;
try {
  if (!demo || licensedDemo) license = await openInstallationLicense();
  await migrate(db);
  await initialize(db, demo);
  if (path) await registerEmbedded(path, db);
  const app = await buildApp(db, { demo, license, logger: true });
  app.addHook('onClose', async () => {
    try {
      await db.close();
    } finally {
      await license?.close();
    }
  });
  const close = () =>
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
  await app.listen({ host: process.env.HOST || '0.0.0.0', port });
} catch (error) {
  await db.close().catch(() => {});
  await license?.close().catch(() => {});
  throw error;
}
