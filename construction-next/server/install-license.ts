import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { LicenseGate } from './license/gate';
import { localMachineKey } from './license/host';
import { publicKeyFromPem } from './license/crypto';

export async function openInstallationLicense(
  config: { publicKeyFile?: string; state?: string; renewal?: string; timers?: boolean } = {},
) {
  const path = config.publicKeyFile ?? process.env.LICENSE_PUBLIC_KEY_FILE;
  if (!path)
    throw new Error(
      'Set LICENSE_PUBLIC_KEY_FILE to the employer’s Ed25519 public PEM. Only the isolated --demo works without a publisher key.',
    );
  return LicenseGate.open({
    pub: publicKeyFromPem(await readFile(path, 'utf8')),
    machineKey: await localMachineKey(),
    dir: resolve(config.state ?? process.env.LICENSE_STATE_DIR ?? './var/license'),
    renewalUrl: config.renewal ?? process.env.LICENSE_RENEWAL_URL,
    timers: config.timers,
  });
}
