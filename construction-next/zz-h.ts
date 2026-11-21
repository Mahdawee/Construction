import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARDING_FORMAT, MAX_LEASE_SECONDS } from './shared/licensing';
import { LICENSE_PURPOSE, signed, type Lease } from './server/license/crypto';
import { LicenseGate } from './server/license/gate';
import { migrate, openDb, type Row } from './server/db';
import { initialize } from './server/seed';
import { buildApp } from './server/app';
import { SMOKE_PASSWORD, SMOKE_USER, fillSmokeOffice } from './server/smoke';
export async function harness(opts: { staff?: number; projects?: number; months?: number } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-zz-'));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const start = Math.floor(Date.now() / 1000);
  const machineKey = 'BNY1-' + '1A'.repeat(32);
  const gate = await LicenseGate.open({ pub: publicKey, dir, machineKey, clock: { wall: () => start, monotonic: () => start }, timers: false });
  const claim: Lease = { kind: 'lease', purpose: LICENSE_PURPOSE, id: randomUUID(), revision: 1, machineKey, label: 'ZZ', issuedAt: start, expiresAt: start + MAX_LEASE_SECONDS, validThrough: start + 10 * MAX_LEASE_SECONDS } as Lease;
  await gate.activate({ format: BOARDING_FORMAT, lease: signed(claim, privateKey) } as never);
  const db = await openDb({ path: 'memory://' });
  await migrate(db);
  process.env.ADMIN_USER = 'zz-admin'; process.env.ADMIN_PASSWORD = 'zz-office-password-2026';
  await initialize(db, false);
  const [admin] = await db.query<Row>('SELECT * FROM users ORDER BY id LIMIT 1');
  await db.transaction((sql) => fillSmokeOffice(sql, { ...admin, role: 'super_admin' } as never, { projects: opts.projects ?? 4, staffPerProject: opts.staff ?? 20, months: opts.months ?? 12 }));
  const app = await buildApp(db, { license: gate, dist: './not-a-built-website' });
  const jars = new Map<string, string>();
  const send = (method: string, url: string, payload?: unknown, as = SMOKE_USER) =>
    app.inject({ method: method as never, url, ...(payload === undefined ? {} : { payload: payload as never }),
      headers: { 'x-bonyaad-request': '1', ...(jars.get(as) ? { cookie: jars.get(as)! } : {}) } });
  const loginAs = async (username: string, password = SMOKE_PASSWORD) => {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { username, password }, headers: { 'x-bonyaad-request': '1' } });
    const set = r.headers['set-cookie']; if (set) jars.set(username, String(set).split(';')[0]);
    return r.statusCode;
  };
  if ((await loginAs(SMOKE_USER)) !== 200) throw new Error('login');
  return { app, db, gate, send, loginAs, jars, close: async () => { await app.close(); await db.close(); await gate.close(); await rm(dir, { recursive: true, force: true }); } };
}
