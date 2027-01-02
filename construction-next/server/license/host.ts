import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { join } from 'node:path';

const run = promisify(execFile);
export function machineKeyFor(platform: string, id: string) {
  const normalized = id.trim().toLowerCase().replace(/[{}-]/g, '');
  if (!/^[0-9a-f]{32}$/.test(normalized) || /^0+$/.test(normalized) || /^f+$/.test(normalized))
    throw new Error('This system does not provide a supported machine identifier.');
  return (
    'BNY1-' +
    createHash('sha256')
      .update(`bonyaad/installation/v1\0${platform}\0${normalized}`)
      .digest('hex')
      .toUpperCase()
  );
}
export async function localMachineKey() {
  // No application-supplied machine ID and no fallback to a hostname or random value.
  if (process.platform === 'win32') {
    const system = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
    const { stdout } = await run(
      system,
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'],
      { windowsHide: true, timeout: 5000, maxBuffer: 8192 },
    );
    return machineKeyFor('win32', /MachineGuid\s+REG_SZ\s+([0-9a-f{}-]+)/i.exec(stdout)?.[1] ?? '');
  }
  if (process.platform === 'linux') {
    const id = await readFile('/etc/machine-id', 'utf8').catch(() =>
      readFile('/var/lib/dbus/machine-id', 'utf8'),
    );
    return machineKeyFor('linux', id);
  }
  if (process.platform === 'darwin') {
    const { stdout } = await run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], {
      timeout: 5000,
      maxBuffer: 65536,
    });
    return machineKeyFor('darwin', /"IOPlatformUUID"\s*=\s*"([0-9A-F-]+)"/i.exec(stdout)?.[1] ?? '');
  }
  throw new Error('Machine binding is supported on Windows, macOS, and Linux hosts.');
}
