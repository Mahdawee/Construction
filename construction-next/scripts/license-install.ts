import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { openInstallationLicense } from '../server/install-license';
import { localMachineKey } from '../server/license/host';

if (existsSync('.env')) process.loadEnvFile('.env');
const [action, file, ...extra] = process.argv.slice(2);
try {
  if (action === 'machine-key' && !file) console.log(await localMachineKey());
  else if (action === 'import' && file && extra.length === 0) {
    if ((await stat(file)).size > 12_000) throw new Error('فایل مجوز بیش از حد بزرگ است.');
    const gate = await openInstallationLicense({ timers: false });
    try {
      const status = await gate.activate(await readFile(file, 'utf8'));
      if (!status.active) throw new Error('مجوز فعال نشد؛ ساعت سیستم را بررسی کنید.');
      console.log(`مجوز فعال شد. اعتبار تا ${new Date(status.expiresAt! * 1000).toISOString()} (UTC).`);
    } finally {
      await gate.close();
    }
  } else throw new Error('Usage: npm run license:installation -- machine-key | import FILE');
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
