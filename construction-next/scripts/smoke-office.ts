import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildApp } from '../server/app';
import { migrate, openDb } from '../server/db';
import { clearData, initialize } from '../server/seed';
import { fillSmokeOffice } from '../server/smoke';
import { LicenseGate } from '../server/license/gate';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { LICENSE_PURPOSE, signed } from '../server/license/crypto';
import { BOARDING_FORMAT, MAX_LEASE_SECONDS } from '../shared/licensing';

/**
 * A one-year, hundred-worker office to test against: builds a scratch database, writes the scenario
 * through `fillSmokeOffice`, and serves the real app on it — like the installed office, but on a
 * licensed demo so every page is open.
 *
 *   npm run smoke:office            # six projects, ~100 workers, twelve months
 *   npm run smoke:office -- --big   # the same with 40 workers per project
 *
 * Nothing is written into the working tree: the database and the licence live in a temporary folder
 * that is removed when the process stops.
 */
const big = process.argv.includes('--big');
const port = Number(process.env.PORT || 4180);
const dir = await mkdtemp(join(tmpdir(), 'bonyaad-smoke-'));
const db = await openDb({ path: join(dir, 'db') });
await migrate(db);
await initialize(db, true);

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const now = Math.floor(Date.now() / 1000);
const gate = await LicenseGate.open({
  pub: publicKey,
  dir: join(dir, 'license'),
  machineKey: 'BNY1-' + 'AB'.repeat(32),
  timers: false,
});
await gate.activate({
  format: BOARDING_FORMAT,
  lease: signed(
    {
      kind: 'lease',
      purpose: LICENSE_PURPOSE,
      id: randomUUID(),
      revision: 1,
      machineKey: 'BNY1-' + 'AB'.repeat(32),
      label: 'Smoke office',
      issuedAt: now,
      expiresAt: now + MAX_LEASE_SECONDS,
      validThrough: now + MAX_LEASE_SECONDS,
    },
    privateKey,
  ),
});

const [admin] = await db.query<{
  id: number;
  username: string;
  name: string;
  role: string;
  email: string | null;
  phone: string | null;
}>('SELECT id,username,name,role,email,phone FROM users ORDER BY id LIMIT 1');
const actor = { ...admin, role: admin.role as never };
// The demo start writes its own small sample office; the scenario replaces it rather than sitting
// beside it, so the books hold one year and not two.
await db.transaction((sql) => clearData(sql, { samples: false, categories: true }));
const started = Date.now();
const summary = await db.transaction((sql) =>
  fillSmokeOffice(sql, actor, big ? { staffPerProject: 40 } : {}),
);
console.log(`scenario built in ${Date.now() - started} ms:`, summary);

const app = await buildApp(db, { license: gate, demo: true, logger: process.env.SMOKE_LOG === '1' });
if (process.env.SMOKE_LOG === '1') process.env.DEBUG_SQL = '1';
await app.listen({ port, host: '0.0.0.0' });
const address = app.server.address() as AddressInfo;
console.log(`smoke office at http://127.0.0.1:${address.port}  (user: smoke)`);

const close = async () => {
  await app.close();
  await gate.close();
  await db.close();
  await rm(dir, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', close);
process.on('SIGTERM', close);
