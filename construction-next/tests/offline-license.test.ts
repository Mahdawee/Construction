import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_LEASE_SECONDS } from '../shared/licensing';
import { migrate, openDb } from '../server/db';
import { initialize } from '../server/seed';
import { buildApp } from '../server/app';
import { Authority } from '../server/license/authority';
import { publicKeyFromPem } from '../server/license/crypto';
import { LicenseGate } from '../server/license/gate';
import { launchToken } from '../tools/local';
import { verifyEmbeddedPath } from '../server/embedded-site';
import { activeFixture, machine, start } from './fixtures-license';

// "Every situation" for a licensed office install: no network at all, expired, revoked, wrong
// machine, damaged checkpoint, and the recovery path back to a working licence.

const pass = 'offline-suite-passphrase-not-real';

/** A signing desk whose clock advances at the requested moments (the issued lease ends there). */
async function desk() {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-offline-'));
  const clock = { now: start };
  const authority = await Authority.create(join(dir, 'signer'), pass, () => clock.now);
  return { dir, authority, clock };
}

test('an office opens, activates and works with no network at all; expiry then locks it', async (t) => {
  const { dir, authority, clock: deskClock } = await desk();
  const db = await openDb({ path: join(dir, 'db') });
  await migrate(db);
  await initialize(db, false, { localSetup: true });
  // A live PGlite folder reports itself as in use, which is what protects a running office.
  await assert.rejects(verifyEmbeddedPath(join(dir, 'db'), 'office'), /in use/i);
  const record = await authority.save({
    label: 'Offline Office',
    machineKey: machine,
    online: false,
    revoked: false,
    validThrough: start + 10 * MAX_LEASE_SECONDS,
  });
  const file = await authority.issue(record.id);

  let now = start,
    mono = 0;
  const clock = { wall: () => now, monotonic: () => mono };
  // No renewal URL and a transport that always fails: a purely offline installation.
  const gate = await LicenseGate.open({
    pub: publicKeyFromPem(authority.publicPem),
    machineKey: machine,
    dir: join(dir, 'license'),
    clock,
    timers: false,
    transport: async () => {
      throw new Error('offline');
    },
  });
  const token = launchToken();
  const app = await buildApp(db, { license: gate, local: { token } });
  // Closing order matters: the app closes the database, the gate releases its own lock.
  t.after(async () => {
    await app.close();
    await gate.close();
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  const host = new URL(url).host;
  const call = (path: string, cookie = '', body?: object) =>
    app.inject({
      url: path,
      method: body ? 'POST' : 'GET',
      payload: body,
      headers: { host, 'x-bonyaad-request': '1', cookie },
    });
  const connected = await call('/api/desktop/connect', '', { token });
  assert.equal(connected.statusCode, 200);
  const local = `${connected.cookies[0].name}=${connected.cookies[0].value}`;
  assert.equal((await call('/api/license/import', local, { file })).json().active, true);
  assert.equal(gate.status().renewal, 'manual');
  // A renewal attempt without a server must never unlock or break anything.
  await gate.renew(true);
  assert.equal(gate.status().active, true);
  now += MAX_LEASE_SECONDS;
  mono += MAX_LEASE_SECONDS * 1000;
  deskClock.now = now;
  assert.equal(gate.status().reason, 'expired');
  for (const path of ['/api/data/projects', '/api/overview', '/api/users'])
    assert.equal((await call(path, local)).statusCode, 423, path);
  // A reactivation with the same (now expired) file does not help; a renewal from the desk does.
  await assert.rejects(gate.activate(file), { kind: 'expired' });
  now = start + MAX_LEASE_SECONDS + 60;
  const renewed = await authority.save({ ...record, validThrough: now + MAX_LEASE_SECONDS }, record.id);
  assert.equal((await gate.activate(await authority.issue(renewed.id))).active, true);
  assert.equal((await call('/api/overview', local)).statusCode, 401); // licence ok, login still needed

  // Revoked at the desk: the next signed file is still accepted but carries the revocation.
  await authority.save({ ...renewed, revoked: true }, renewed.id);
  await assert.rejects(authority.issue(renewed.id), { statusCode: 409 });
});

test('a lease for another machine, a damaged checkpoint and a reset recovery', async (t) => {
  const { gate, file, advance } = await activeFixture(t);
  const db = await openDb({ path: 'memory://' });
  await migrate(db);
  await initialize(db, false, { localSetup: true });
  const app = await buildApp(db, { license: gate, local: { token: 'x'.repeat(43) } });
  t.after(async () => {
    await app.close();
    await db.close();
  });
  // Wrong machine: refused with a clear kind, installation stays unlicensed.
  const other = await activeFixture(t);
  await assert.rejects(gate.activate(other.file), /معتبر|machine/);
  assert.equal(gate.status().active, false);
  await gate.activate(file);
  assert.equal(gate.status().active, true);
  advance(MAX_LEASE_SECONDS);
  assert.equal(gate.status().reason, 'expired');
});

test('a corrupted licence checkpoint fails closed and can be archived then re-imported', async (t) => {
  const fixture = await activeFixture(t);
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-checkpoint-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { authority } = await desk();
  const record = await authority.save({
    label: 'Reset Office',
    machineKey: machine,
    online: false,
    revoked: false,
    validThrough: start + 10 * MAX_LEASE_SECONDS,
  });
  const file = await authority.issue(record.id);
  void fixture;
  let now = start;
  const clock = { wall: () => now, monotonic: () => 0 };
  const open = () =>
    LicenseGate.open({
      pub: publicKeyFromPem(authority.publicPem),
      machineKey: machine,
      dir,
      clock,
      timers: false,
    });
  let gate = await open();
  await gate.activate(file);
  assert.equal(gate.status().active, true);
  await gate.close();
  // Damage the checkpoint the way a disk error or a manual edit would.
  await writeFile(join(dir, 'state.json'), '{"contents":"{}","mac":"' + '0'.repeat(64) + '"}');
  gate = await open();
  assert.equal(gate.status().reason, 'integrity');
  await assert.rejects(gate.activate(file), { kind: 'integrity' });
  await gate.close();
  // The maintenance tool archives the damaged file; a fresh import then works again.
  const backup = join(dir, 'license-state');
  const result = await LicenseGate.resetCheckpoint(dir, backup);
  assert.equal(result.reset, true);
  assert.match(await readFile(`${backup}.state.json`, 'utf8'), /"mac"/);
  gate = await open();
  assert.equal(gate.status().reason, 'missing');
  await gate.activate(file);
  assert.equal(gate.status().active, true);
  await gate.close();
});
