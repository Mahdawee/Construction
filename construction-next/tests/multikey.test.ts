import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_LEASE_SECONDS } from '../shared/licensing';
import { fingerprint, publicKeysFromPem } from '../server/license/crypto';
import { LicenseGate } from '../server/license/gate';
import { Authority } from '../server/license/authority';
import { machine } from './fixtures-license';

// A publisher may hold more than one signing key. `publisher.pem` can list several PUBLIC KEY
// blocks and an installation trusts every one of them, so a desk can be rotated (or a second
// machine can issue licences) without cutting off installations that still hold an older licence.

const pass = 'multikey-test-passphrase-not-real';

test('publisher.pem may list several keys and each block is trusted', () => {
  const a = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const b = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const keys = publicKeysFromPem(a + b);
  assert.equal(keys.length, 2);
  assert.notEqual(fingerprint(keys[0]), fingerprint(keys[1]));
  // The same key twice is one trust entry, not two.
  assert.equal(publicKeysFromPem(a + a).length, 1);
  // A private key anywhere in the file is refused.
  const { privateKey } = generateKeyPairSync('ed25519');
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  assert.throws(() => publicKeysFromPem(a + priv), /PUBLIC KEY/);
  assert.throws(() => publicKeysFromPem(''), /PUBLIC KEY/);
});

test('a licence signed by either trusted desk opens the installation; an untrusted desk is refused', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-multikey-gate-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const now = Math.floor(Date.now() / 1000) - 60;
  const first = await Authority.create(join(dir, 'first'), pass, () => now);
  const second = await Authority.create(join(dir, 'second'), pass, () => now);
  const stranger = await Authority.create(join(dir, 'stranger'), pass, () => now);
  const trusted = publicKeysFromPem(first.publicPem + second.publicPem);
  assert.equal(trusted.length, 2);
  assert.notEqual(first.keyId, second.keyId);
  const record = await first.save({
    label: 'Multi key office',
    machineKey: machine,
    online: false,
    revoked: false,
    validThrough: now + 10 * MAX_LEASE_SECONDS,
  });
  const otherRecord = await second.save({
    label: 'Second desk office',
    machineKey: machine,
    online: false,
    revoked: false,
    validThrough: now + 10 * MAX_LEASE_SECONDS,
  });
  const strangeRecord = await stranger.save({
    label: 'Stranger office',
    machineKey: machine,
    online: false,
    revoked: false,
    validThrough: now + 10 * MAX_LEASE_SECONDS,
  });
  const gate = await LicenseGate.open({
    pub: trusted,
    machineKey: machine,
    dir: join(dir, 'state'),
    clock: { wall: () => now, monotonic: () => 0 },
    timers: false,
  });
  t.after(() => gate.close());
  assert.equal(gate.status().reason, 'missing');
  assert.match(gate.status().fingerprint ?? '', /·/);
  // Signed by the second desk, which is trusted: it opens the office.
  const fromSecond = await second.issue(otherRecord.id);
  const status = await gate.activate(fromSecond);
  assert.equal(status.active, true);
  assert.equal(status.label, 'Second desk office');
  // Signed by a desk that is not in publisher.pem: refused, and the state does not change.
  const fromStranger = await stranger.issue(strangeRecord.id);
  await assert.rejects(gate.activate(fromStranger), { kind: 'invalid' });
  assert.equal(gate.status().active, true);
  assert.equal(gate.status().label, 'Second desk office');
  // A single key still works exactly as it did (an older file with one block).
  const single = await LicenseGate.open({
    pub: publicKeysFromPem(first.publicPem),
    machineKey: machine,
    dir: join(dir, 'single'),
    clock: { wall: () => now, monotonic: () => 0 },
    timers: false,
  });
  t.after(() => single.close());
  const fromFirst = await first.issue(record.id);
  assert.equal((await single.activate(fromFirst)).active, true);
  // An empty trust list is refused at open: an installation must trust at least one key.
  await assert.rejects(
    LicenseGate.open({
      pub: [],
      machineKey: machine,
      dir: join(dir, 'empty'),
      timers: false,
    }),
  );
});
