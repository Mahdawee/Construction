import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_LEASE_SECONDS } from '../shared/licensing';
import { REPO_PUBLISHER_FILE, readPublisherFile } from '../publisher-pem';
import { fingerprint, publicKeysFromPem } from '../server/license/crypto';
import { LicenseGate } from '../server/license/gate';
import { Authority } from '../server/license/authority';
import { localMachineKey } from '../server/license/host';

// The key that ships in the installer is the operator's real publisher.pem. Every licence the
// installed app accepts must be signed by that key and nothing else.

const pass = 'operator-key-suite-passphrase-not-real';

test('the checked-in publisher.pem is the Ed25519 key the installer trusts', async () => {
  const pem = await readPublisherFile(REPO_PUBLISHER_FILE);
  assert.match(pem, /^-----BEGIN PUBLIC KEY-----/);
  // A licence desk may list more than one trusted key; the first block is always the pinned one,
  // and every block is public Ed25519 material.
  const keys = publicKeysFromPem(pem);
  const key = keys[0];
  assert.equal(key.type, 'public');
  assert.equal(key.asymmetricKeyType, 'ed25519');
  // Pinned: every installer built from this repo trusts this key. Changing it means re-issuing
  // every customer licence, so it must be a deliberate, reviewed edit.
  assert.equal(fingerprint(key), '93FD2F21EA358A39F472CC83');
  for (const k of keys) {
    assert.equal(k.type, 'public');
    assert.equal(k.asymmetricKeyType, 'ed25519');
  }
});

test('only the checked-in publisher key can unlock the app; every other key is refused', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-operator-key-'));
  const pub = publicKeysFromPem(await readPublisherFile(REPO_PUBLISHER_FILE));
  const machineKey = await localMachineKey();
  const start = Math.floor(Date.now() / 1000) - 60;
  const clock = { wall: () => start, monotonic: () => 0 };
  // This sandbox only has the PUBLIC key (the private half lives at the operator's signing desk),
  // so a valid lease cannot be produced here. The security property still is testable: nothing
  // signed by another key may pass.
  const desk = await Authority.create(join(dir, 'signer'), pass, () => start);
  const record = await desk.save({
    label: 'Impostor Desk',
    machineKey,
    online: false,
    revoked: false,
    validThrough: start + 5 * MAX_LEASE_SECONDS,
  });
  const foreign = await desk.issue(record.id);
  assert.ok(pub.every((k) => fingerprint(k) !== desk.keyId));
  const gate = await LicenseGate.open({ pub, machineKey, dir: join(dir, 'state'), clock, timers: false });
  t.after(async () => {
    await gate.close();
    await rm(dir, { recursive: true, force: true });
  });
  assert.equal(gate.status().reason, 'missing');
  // A well-formed, unexpired, correctly addressed lease from another key is refused.
  await assert.rejects(gate.activate(foreign), /معتبر|invalid/);
  assert.equal(gate.status().active, false);
  assert.equal(gate.status().reason, 'missing');
  // Tampering with a signed file also fails: the signature covers every field.
  const tampered = { ...foreign, lease: foreign.lease.slice(0, -4) + 'AAAA' };
  await assert.rejects(gate.activate(tampered), /معتبر|invalid/);

  // The signing desk stores the private key encrypted: no PEM of it may exist on disk.
  const encryptedDesk = JSON.parse(await readFile(join(dir, 'signer', 'signer.encrypted.json'), 'utf8'));
  assert.equal(encryptedDesk.privateKey, undefined);
  assert.ok(encryptedDesk.ciphertext && encryptedDesk.tag);
  // A private key file is never accepted as publisher.pem.
  const { privateKey } = generateKeyPairSync('ed25519');
  await writeFile(join(dir, 'private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
  await assert.rejects(readPublisherFile(join(dir, 'private.pem')), /PUBLIC KEY/);
  await assert.rejects(readPublisherFile(join(dir, 'missing.pem')), /publisher\.pem/);
});
