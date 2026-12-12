import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { BOARDING_FORMAT, MAX_LEASE_SECONDS } from '../shared/licensing';
import { LICENSE_PURPOSE, signed, type Lease } from '../server/license/crypto';
import { LicenseGate } from '../server/license/gate';

export const machine = 'BNY1-' + '1A'.repeat(32);
export const alternate = 'BNY1-' + '2B'.repeat(32);
/**
 * The moment a licence fixture is issued from: the top of the current hour, in real time.
 *
 * It used to be a fixed date. The licence desk refuses to issue a term that has already run out, so
 * the whole suite turned red on the day that date passed — a failing build that said nothing about
 * the code. Anchoring to now keeps «ten days from here» in the future for as long as the tests run,
 * and every assertion in them is written relative to it anyway.
 */
export const start = Math.floor(Date.now() / 3_600_000) * 3600;
export async function scratch(t: TestContext, name = 'license') {
  const dir = await mkdtemp(join(tmpdir(), `bonyaad-${name}-`));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
export async function activeFixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-fixture-'));
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  let now = start,
    mono = 0;
  const clock = { wall: () => now, monotonic: () => mono };
  const gate = await LicenseGate.open({ pub: publicKey, dir, machineKey: machine, clock, timers: false });
  t.after(async () => {
    try {
      await gate.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  const claim: Lease = {
    kind: 'lease',
    purpose: LICENSE_PURPOSE,
    id: randomUUID(),
    revision: 1,
    machineKey: machine,
    label: 'QA office',
    issuedAt: start,
    expiresAt: start + MAX_LEASE_SECONDS,
    validThrough: start + 10 * MAX_LEASE_SECONDS,
  };
  const file = { format: BOARDING_FORMAT, lease: signed(claim, privateKey) };
  return {
    gate,
    claim,
    file,
    dir,
    publicKey,
    privateKey,
    advance: (seconds: number) => {
      now += seconds;
      mono += seconds * 1000;
    },
  };
}
