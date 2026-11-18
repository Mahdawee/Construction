import { resolve } from 'node:path';
import { LicenseGate } from './license/gate';
import { localMachineKey } from './license/host';
import { publicKeyFromPem } from './license/crypto';
import { resolvePublisherFile } from '../publisher-pem';

export async function openInstallationLicense(
  config: { publicKeyFile?: string; state?: string; renewal?: string; timers?: boolean } = {},
) {
  const pem = await resolvePublisherFile(config.publicKeyFile ?? process.env.LICENSE_PUBLIC_KEY_FILE);
  return LicenseGate.open({
    pub: publicKeyFromPem(pem),
    machineKey: await localMachineKey(),
    dir: resolve(config.state ?? process.env.LICENSE_STATE_DIR ?? './var/license'),
    renewalUrl: config.renewal ?? process.env.LICENSE_RENEWAL_URL,
    timers: config.timers,
  });
}
