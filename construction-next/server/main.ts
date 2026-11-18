import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { openDb, migrate } from './db';
import { initialize } from './seed';
import { buildApp } from './app';

if (existsSync('.env')) process.loadEnvFile('.env');
const args = process.argv.slice(2);
if (
  args.some((v) => !['--demo', '--embedded'].includes(v)) ||
  (args.includes('--demo') && args.includes('--embedded'))
) {
  throw new Error('Use start for PostgreSQL, or choose exactly one of --demo and --embedded.');
}
const demo = args.includes('--demo'),
  embedded = args.includes('--embedded');
const url = demo || embedded ? undefined : process.env.DATABASE_URL;
if (!demo && !embedded && !url)
  throw new Error('Set DATABASE_URL to a dedicated PostgreSQL database, or use npm run preview:demo.');
const path = demo ? './var/demo' : process.env.DB_PATH || './var/main';
const demoDir = resolve('./var/demo'),
  dataDir = resolve(path);
if (embedded && (dataDir === demoDir || dataDir.startsWith(demoDir + sep)))
  throw new Error('Choose an embedded database path outside the demo database.');
const port = Number(process.env.PORT || '4173');
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PORT must be between 1 and 65535.');
const db = await openDb({ url, path });
try {
  await migrate(db);
  await initialize(db, demo);
  const app = await buildApp(db, { demo, logger: true });
  app.addHook('onClose', () => db.close());
  const close = () =>
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
  await app.listen({ host: process.env.HOST || '0.0.0.0', port });
} catch (error) {
  await db.close().catch(() => {});
  throw error;
}
