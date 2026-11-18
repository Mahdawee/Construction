import { generateKeyPairSync } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { previewBundle, prepareBundle, previewDataFolder, verifyBundle } from './bundle-build.ts';
import { previewGateway } from './preview-gateway.ts';
import { publicPem } from './bundle-flags.ts';

// `npm run desktop:preview` — build the offline bundle exactly like `desktop:build -- --local`,
// then run it in installed mode with a private data folder and open it in the browser.
// Nothing is installed, PostgreSQL is not involved, and a lock left by any other run (another
// copy of the app, a crashed preview, the dev server) cannot block it: the folder is always new
// unless BONYAAD_PREVIEW_DATA points at one you want to keep.

const cwd = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const known = ['--keep', '--no-build', '--verify-only', '--license', '--help', '--activate-with'];
const activateIndex = args.indexOf('--activate-with');
const activateFile = activateIndex >= 0 ? args[activateIndex + 1] : undefined;
const flags = activateIndex >= 0 ? args.filter((_, i) => i !== activateIndex + 1) : args;
if (args.includes('--help') || flags.some((a) => !known.includes(a))) {
  console.log(
    [
      'Usage: npm run desktop:preview -- [--license] [--no-build] [--keep] [--verify-only]',
      '',
      '  (default)      throwaway publisher key + build + start, so activation can be tried',
      '  --license      use construction-next/publisher.pem (you need a real licence file)',
      '  --activate-with <file>  preview only: install a licence file, then show the office app',
      '  --no-build     reuse the newest staged bundle instead of building again',
      '  --keep         keep the staged bundle and the data folder after Ctrl+C',
      '  --verify-only  build + preflight, then exit without starting the server',
      '',
      'Environment: BONYAAD_PREVIEW_DATA=<folder> reuses a data folder;',
      'LICENSE_PUBLIC_KEY_FILE=<pem> previews with another public key.',
    ].join('\n'),
  );
  process.exit(args.includes('--help') ? 0 : 2);
}
const licensed = args.includes('--license') || Boolean(activateFile);
if (activateIndex >= 0 && (!activateFile || activateFile.startsWith('--'))) {
  console.error('--activate-with needs the path of a licence file.');
  process.exit(2);
}
let staging;
try {
  if (args.includes('--no-build')) {
    const entries = await readdir(join(cwd, 'src-tauri')).catch(() => []);
    const stages = entries.filter((e) => e.startsWith('.standalone-bundle-')).sort();
    if (!stages.length) throw new Error('No staged bundle found; run without --no-build.');
    staging = join(cwd, 'src-tauri', stages[stages.length - 1]);
    console.log(`Reusing ${staging}`);
  } else {
    // A throwaway key keeps the preview self-contained: activation can be exercised without the
    // operator's private key, and construction-next/publisher.pem is never touched.
    // With --activate-with the key has to match the licence file, so --license-key can name it.
    const pem = licensed
      ? await publicPem(process.env.LICENSE_PUBLIC_KEY_FILE ?? join(cwd, 'publisher.pem'))
      : generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
    staging = await prepareBundle(cwd, pem, { label: 'preview' });
    const report = await verifyBundle(staging, { live: true });
    console.log(`Preflight passed: ${report.modules} files, the bundled server started.`);
  }
  if (args.includes('--verify-only')) {
    console.log(`Bundle verified, nothing started. Kept at ${staging}`);
  } else {
    if (!licensed)
      console.log(
        'Preview uses a throwaway publisher key, so the app shows the activation screen.\n' +
          'Use --license to preview with construction-next/publisher.pem and a real licence file.',
      );
    const data = await previewDataFolder('preview');
    if (activateFile) {
      // PREVIEW ONLY: the app is started, the licence installed through its own API, then closed,
      // so the browser preview shows the same office app a customer sees after activation.
      const { previewActivate } = await import('./preview-activate.ts');
      await previewActivate(staging, data, activateFile);
      console.log('The licence file was installed into this throwaway data folder.');
    }
    const app = await previewBundle(staging, { data, quiet: true });
    // The bundle itself is loopback-only and refuses framing, which is exactly right for an
    // installation and impossible to show in a browser tab. The gateway speaks to it the way the
    // native window does and lets the preview be reached from outside the sandbox.
    const gateway = await previewGateway(app.url, { port: Number(process.env.PREVIEW_PORT ?? 0) });
    // Stay attached until Ctrl+C, or until the server itself stops (a fatal error, a crash).
    const interrupted = new Promise((resolveStop) => {
      process.once('SIGINT', resolveStop);
      process.once('SIGTERM', resolveStop);
    });
    const previewUrl = `${gateway.url}/#desktop=${app.token}`;
    console.log(
      [
        '',
        '── پیش‌نمایش بنیاد — همان برنامهٔ نصب‌شده، بدون نصب ──',
        `  Open:  ${previewUrl}`,
        `  Also:  ${app.url} (only from this machine)`,
        `  Data:  ${app.data}`,
        '  No PostgreSQL, no server, no extra runtime is used; this is the installer’s own stack.',
        '  Ctrl+C stops it and closes the database cleanly.',
        '────────────────────────────────────────────────────────────',
        '',
      ].join('\n'),
    );
    const code = await Promise.race([interrupted.then(() => app.close()), app.exited]);
    await gateway.close().catch(() => {});
    if (code) process.exitCode = 1;
    // A server that stopped on its own has already released its locks; closing again is a no-op.
    await app.close().catch(() => {});
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  // A verified-only run keeps its bundle on purpose: it is what you point `--no-build` at.
  const keep = args.includes('--keep') || args.includes('--verify-only');
  if (staging && !keep) await rm(staging, { recursive: true, force: true }).catch(() => {});
}
