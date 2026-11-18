import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_LEASE_SECONDS } from '../shared/licensing';
import { Authority } from '../server/license/authority';
import { fingerprint, publicKeyFromPem, signed, verified } from '../server/license/crypto';
import { LicenseGate } from '../server/license/gate';
import { machineKeyFor } from '../server/license/host';
import { readPublisherFile } from '../publisher-pem';
import { buildIssuer } from '../tools/issuer';
import { buildApp } from '../server/app';
import { migrate, openDb } from '../server/db';
import { initialize } from '../server/seed';
import { launchToken } from '../tools/local';
import { activeFixture, alternate, machine, scratch, start } from './fixtures-license';

const pass = 'never-a-production-phrase-and-only-for-this-test';

test('machine identifier is stable within an OS install and bound to the platform and identity', () => {
  const guid = 'af394893-237f-4d14-8a71-d9c66e2fc063';
  const key = machineKeyFor('win32', guid);
  assert.match(key, /^BNY1-[0-9A-F]{64}$/);
  assert.equal(machineKeyFor('win32', '{' + guid.toUpperCase() + '}'), key);
  assert.notEqual(machineKeyFor('linux', guid), key);
  assert.notEqual(machineKeyFor('win32', guid.replace('af3', 'fa3')), key);
  assert.throws(() => machineKeyFor('win32', '0'.repeat(32)));
});

test('issuer: encrypted key, record edits, contract cutoff, renewal credential, revocation and replay floor', async (t) => {
  const dir = await scratch(t);
  let now = start,
    mono = 0,
    network = true;
  const clock = { wall: () => now, monotonic: () => mono };
  const move = (n: number) => {
    now += n;
    mono += n * 1000;
  };
  const authority = await Authority.create(join(dir, 'signer'), pass, clock.wall);
  await assert.rejects(Authority.create(join(dir, 'signer'), pass, clock.wall), { statusCode: 409 });
  const encrypted = JSON.parse(await readFile(join(dir, 'signer', 'signer.encrypted.json'), 'utf8'));
  assert.ok(encrypted.ciphertext && encrypted.tag);
  assert.equal(encrypted.privateKey, undefined);
  await assert.rejects(Authority.unlock(join(dir, 'signer'), pass + '?'), { statusCode: 403 });
  const worker = await Authority.unlock(join(dir, 'signer'), pass, clock.wall);
  const key = publicKeyFromPem(authority.publicPem);
  assert.equal(fingerprint(key), worker.keyId);
  const primary = await authority.save({
    label: 'QA North',
    machineKey: machine,
    online: true,
    revoked: false,
    validThrough: start + 10 * MAX_LEASE_SECONDS,
  });
  await assert.rejects(authority.save({ ...primary, id: undefined }), { statusCode: 409 });
  const short = await authority.save({
    label: 'QA Short',
    machineKey: alternate,
    online: false,
    revoked: false,
    validThrough: start + 1800,
  });
  const shortFile = await authority.issue(short.id),
    limited = verified(shortFile.lease, key);
  assert.ok(limited.kind === 'lease');
  assert.equal(limited.expiresAt, start + 1800);
  assert.equal(shortFile.enrollment, undefined);
  const file = await authority.issue(primary.id),
    token = verified(file.lease, key);
  assert.ok(token.kind === 'lease');
  assert.equal(token.expiresAt - token.issuedAt, MAX_LEASE_SECONDS);
  const issuer = await buildIssuer(worker);
  t.after(() => issuer.close());
  const issuerRequest = (payload: unknown) =>
    issuer.inject({ method: 'POST', url: '/v1/lease', payload: payload as object });
  assert.equal((await issuer.inject({ method: 'GET', url: '/tool/licenses' })).statusCode, 404);
  assert.equal(
    (await issuerRequest({ id: primary.id, machineKey: machine, credential: 'x'.repeat(43) })).statusCode,
    401,
  );
  const gateSettings = {
    pub: key,
    machineKey: machine,
    dir: join(dir, 'state'),
    clock,
    renewalUrl: 'https://issuer.example.test/v1/lease',
    timers: false,
    transport: async (url: string, payload: unknown) => {
      assert.equal(url, 'https://issuer.example.test/v1/lease');
      if (!network) throw new Error('Disconnected');
      const reply = await issuerRequest(payload);
      return reply.json().token;
    },
  };
  await assert.rejects(
    LicenseGate.open({ ...gateSettings, renewalUrl: 'http://issuer.example.test/v1/lease' }),
  );
  let gate = await LicenseGate.open(gateSettings);
  try {
    assert.equal(gate.status().active, false);
    assert.equal((await gate.activate(file)).active, true);
    assert.equal(gate.status().renewal, 'automatic');
    move(6 * 60);
    const edited = await authority.save({ ...primary, label: 'QA South' }, primary.id);
    await assert.rejects(authority.save(primary, primary.id), { statusCode: 409 });
    await gate.renew();
    assert.equal(gate.status().label, 'QA South');
    assert.equal(gate.status().expiresAt, now + MAX_LEASE_SECONDS);
    await assert.rejects(gate.activate(file), { kind: 'older' });
    const beforeRevoke = await authority.issue(primary.id);
    const expiry = gate.status().expiresAt;
    move(6 * 60);
    network = false;
    const revoked = await authority.save({ ...edited, revoked: true }, primary.id);
    await assert.rejects(authority.issue(primary.id), { statusCode: 409 });
    await gate.renew();
    assert.equal(gate.status().active, true);
    assert.equal(gate.status().expiresAt, expiry);
    move(6 * 60);
    network = true;
    await gate.renew();
    assert.equal(gate.status().reason, 'revoked');
    await assert.rejects(gate.activate(beforeRevoke), { kind: 'older' });
    await gate.close();
    gate = await LicenseGate.open(gateSettings);
    assert.equal(gate.status().reason, 'revoked');
    await assert.rejects(gate.activate(beforeRevoke), { kind: 'older' });
    await authority.save({ ...revoked, revoked: false }, primary.id);
    move(1);
    assert.equal((await gate.activate(await authority.issue(primary.id))).active, true);
    network = false;
    move(MAX_LEASE_SECONDS);
    await gate.renew();
    assert.equal(gate.status().reason, 'expired');
  } finally {
    await gate.close();
  }
});

test('reject wrong host, changed bytes, other publisher, oversize lease, clock rollback and corrupt checkpoint', async (t) => {
  const dir = await scratch(t);
  const { gate, file, claim, publicKey, privateKey, advance } = await activeFixture(t);
  const other = generateKeyPairSync('ed25519').privateKey;
  assert.throws(() => publicKeyFromPem(other.export({ type: 'pkcs8', format: 'pem' }).toString()));
  await assert.rejects(
    gate.activate({ ...file, lease: signed({ ...claim, machineKey: alternate }, privateKey) }),
    { kind: 'machine' },
  );
  await assert.rejects(gate.activate({ ...file, lease: signed(claim, other) }), { kind: 'invalid' });
  await assert.rejects(
    gate.activate({ ...file, lease: signed({ ...claim, expiresAt: claim.expiresAt + 1 }, privateKey) }),
    { kind: 'invalid' },
  );
  await assert.rejects(
    gate.activate({ ...file, lease: signed({ ...claim, issuedAt: start + 70 }, privateKey) }),
    { kind: 'clock' },
  );
  await assert.rejects(
    gate.activate({ ...file, lease: (file.lease[0] === 'A' ? 'B' : 'A') + file.lease.slice(1) }),
    { kind: 'invalid' },
  );
  assert.equal(gate.status().reason, 'missing');
  await gate.activate(file);
  advance(MAX_LEASE_SECONDS);
  assert.equal(gate.status().reason, 'expired');
  await assert.rejects(gate.activate(file), { kind: 'expired' });

  let wall = start,
    mono = 0;
  const opts = {
    pub: publicKey,
    machineKey: machine,
    dir,
    clock: { wall: () => wall, monotonic: () => mono },
    timers: false,
  };
  let testGate = await LicenseGate.open(opts);
  try {
    await testGate.activate(file);
    await assert.rejects(LicenseGate.open(opts)); // one date/lease owner per directory
    wall += 900;
    mono += 900_000;
    await testGate.flush();
    wall -= 180;
    assert.equal(testGate.status().reason, 'clock');
    await testGate.close();
    mono = 0;
    testGate = await LicenseGate.open(opts);
    assert.equal(testGate.status().reason, 'clock');
    wall = start + 900;
    assert.equal(testGate.status().active, true);
    await testGate.close();
    await writeFile(join(dir, 'state.json'), '{}');
    testGate = await LicenseGate.open(opts);
    assert.equal(testGate.status().reason, 'integrity');
    await assert.rejects(testGate.activate(file), { kind: 'integrity' });
    await testGate.close();
    await rm(join(dir, 'state.json'));
    testGate = await LicenseGate.open(opts);
    assert.equal(testGate.status().reason, 'integrity');
  } finally {
    await testGate.close();
  }
});

test('licensed demo keeps demo data but requires a real lease; --license never touches the public demo', async (t) => {
  const { gate, file } = await activeFixture(t);
  const db = await openDb({ path: 'memory://' });
  t.after(() => db.close());
  await migrate(db);
  await initialize(db, true); // demo samples, mode=demo
  const app = await buildApp(db, { demo: true, license: gate });
  t.after(() => app.close());
  const locked = await app.inject({ url: '/api/session', headers: { 'x-bonyaad-request': '1' } });
  const before = locked.json();
  assert.equal(locked.statusCode, 200);
  assert.equal(before.setupRequired, false); // reachable so the UI can show the activation card
  assert.equal(before.demo, true);
  assert.equal((await app.inject('/api/license/status')).json().active, false);
  assert.equal((await app.inject('/api/data/projects')).statusCode, 423);
  await gate.activate(file);
  assert.equal((await app.inject('/api/license/status')).json().active, true);
  assert.equal((await app.inject('/api/data/projects')).statusCode, 401); // still needs a login
  // A plain demo (no licence) never exposes the import route or locks the data.
  const plain = await buildApp(db, { demo: true });
  t.after(() => plain.close());
  assert.equal((await plain.inject('/api/license/status')).json().mode, 'demo');
  assert.equal(
    (await plain.inject({ url: '/api/license/import', method: 'POST', payload: { file } })).statusCode,
    404,
  );
});

test('the checked-in publisher key is public material and private or absent files are rejected', async (t) => {
  const dir = await scratch(t),
    privatePath = join(dir, 'private.pem');
  const { privateKey } = generateKeyPairSync('ed25519');
  await writeFile(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
  await assert.rejects(readPublisherFile(privatePath), /PUBLIC KEY/);
  await assert.rejects(readPublisherFile(join(dir, 'missing.pem')), /publisher\.pem/);
  if (existsSync('publisher.pem'))
    assert.match(await readPublisherFile('publisher.pem'), /^-----BEGIN PUBLIC KEY-----/);
});

test('licensed routes fail closed before startup activation and after expiry, even with a signed-in cookie', async (t) => {
  const { gate, file, advance } = await activeFixture(t);
  const db = await openDb({ path: 'memory://' });
  t.after(() => db.close());
  await migrate(db);
  await initialize(db, false, { localSetup: true });
  await assert.rejects(buildApp(db, {}), /licensed installation/);
  await assert.rejects(buildApp(db, { demo: true }), /mode/);
  const remote = await buildApp(db, { license: gate, dist: './no-such-dist' });
  t.after(() => remote.close());
  assert.equal((await remote.inject('/api/license/status')).json().canImport, false);
  assert.equal((await remote.inject('/api/health')).statusCode, 200);
  const mark = { 'x-bonyaad-request': '1' };
  assert.equal(
    (await remote.inject({ url: '/api/license/import', method: 'POST', headers: mark, payload: { file } }))
      .statusCode,
    404,
  );
  const secret = launchToken(),
    app = await buildApp(db, { license: gate, local: { token: secret }, dist: './no-such-dist' });
  t.after(() => app.close());
  const root = await app.listen({ host: '127.0.0.1', port: 0 }),
    host = new URL(root).host;
  const send = (url: string, method: 'POST' | 'GET' = 'GET', payload?: object, cookie = '', headers = {}) =>
    app.inject({ url, method, payload, headers: { ...mark, host, cookie, ...headers } });
  assert.equal(
    (await send('/api/license/status', 'GET', undefined, '', { host: 'not-local.test' })).statusCode,
    403,
  );
  assert.equal((await send('/api/license/status')).statusCode, 401);
  assert.equal(
    (
      await send('/api/desktop/connect', 'POST', { token: secret }, '', {
        origin: 'https://not-local.test',
      })
    ).statusCode,
    403,
  );
  assert.equal((await send('/api/desktop/connect', 'POST', { token: 'a'.repeat(43) })).statusCode, 401);
  const connected = await send('/api/desktop/connect', 'POST', { token: secret });
  assert.equal(connected.statusCode, 200, connected.body);
  const { name, value } = connected.cookies[0],
    local = `${name}=${value}`;
  const status = await send('/api/license/status', 'GET', undefined, local);
  assert.equal(status.json().active, false);
  assert.equal(status.headers['cache-control'], 'no-store');
  const login = { username: 'office.qa', password: 'synthetic-password-2026' };
  const admin = { ...login, name: 'QA Administrator' };
  assert.equal((await send('/api/login', 'POST', login, local)).statusCode, 423);
  assert.equal((await send('/api/setup', 'POST', admin, local)).statusCode, 423);
  assert.equal(
    (await send('/api/license/import', 'POST', { file }, local, { 'x-bonyaad-request': '0' })).statusCode,
    403,
  );
  assert.equal((await send('/api/license/import', 'POST', { file }, local)).json().active, true);
  assert.equal((await send('/api/session', 'GET', undefined, local)).json().setupRequired, true);
  assert.equal((await send('/api/setup', 'POST', admin, local)).statusCode, 200);
  assert.equal((await send('/api/setup', 'POST', admin, local)).statusCode, 409);
  const logged = await send('/api/login', 'POST', login, local);
  assert.equal(logged.statusCode, 200, logged.body);
  const c = local + `; ${logged.cookies[0].name}=${logged.cookies[0].value}`;
  assert.equal((await send('/api/data/projects', 'GET', undefined, c)).statusCode, 200);
  advance(MAX_LEASE_SECONDS);
  const locked = await send('/api/session', 'GET', undefined, c);
  assert.equal(locked.statusCode, 200);
  assert.equal(locked.json().locked, true);
  assert.equal(locked.json().user, null);
  assert.equal(locked.json().company, null);
  for (const path of [
    '/api/data/projects',
    '/api/file/company/1',
    '/api/overview',
    '/api/export/receipts',
    '/api/users',
    '/api/audit',
  ]) {
    const result = await send(path, 'GET', undefined, c);
    assert.equal(result.statusCode, 423, path + ' ' + result.body);
  }
  assert.equal(
    (await send('/api/data/projects', 'POST', { data: { name: 'never saved' } }, c)).statusCode,
    423,
  );
  assert.equal((await send('/api/license/status', 'GET', undefined, c)).json().reason, 'expired');
  assert.equal((await db.query('SELECT count(*) AS n FROM projects'))[0].n, '0');
});

test('cannot open license state copied from another machine', async (t) => {
  const parent = await scratch(t),
    dir = join(parent, 'other');
  await mkdir(dir);
  const f = await activeFixture(t);
  await f.gate.activate(f.file);
  for (const name of ['state.json', 'checkpoint.key'])
    await writeFile(join(dir, name), await readFile(join(f.dir, name)));
  const foreign = await LicenseGate.open({
    dir,
    pub: f.publicKey,
    machineKey: alternate,
    clock: { wall: () => start, monotonic: () => 0 },
    timers: false,
  });
  try {
    assert.equal(foreign.status().reason, 'integrity');
  } finally {
    await foreign.close();
  }
});
