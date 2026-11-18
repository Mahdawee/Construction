import { createRequire } from 'node:module';
import { createPublicKey } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const base = JSON.parse(await readFile(join(cwd, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const publisherMaterial = async (path) => {
  if (!path || !isAbsolute(path))
    throw new Error('Set LICENSE_PUBLIC_KEY_FILE to an absolute path to the employer’s public PEM.');
  const pem = (await readFile(path, 'utf8')).trim();
  if (
    pem.length > 2048 ||
    !/^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+=/\r\n]+-----END PUBLIC KEY-----$/.test(pem) ||
    createPublicKey(pem).asymmetricKeyType !== 'ed25519'
  )
    throw new Error('Only the Ed25519 PUBLIC KEY is accepted. Never use the private key in a build.');
  return pem + '\n';
};
const https = (value, path, variable) => {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== path ||
      url.search ||
      url.hash
    )
      throw new Error();
    return url.href;
  } catch {
    throw new Error(
      `${variable} must be an HTTPS URL ending in ${path}, with no credentials, query, or fragment.`,
    );
  }
};
const stageSources = [
  'dist',
  'shared',
  'server/app.ts',
  'server/db.ts',
  'server/embedded-site.ts',
  'server/guard.ts',
  'server/install-license.ts',
  'server/migrations',
  'server/private-files.ts',
  'server/records.ts',
  'server/reports.ts',
  'server/seed.ts',
  'server/standalone.ts',
  'server/license/crypto.ts',
  'server/license/gate.ts',
  'server/license/host.ts',
];
function call(executable, args, directory) {
  const r = spawnSync(executable, args, { cwd: directory, stdio: 'inherit' });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`Build step failed (${r.status ?? r.signal}).`);
}
async function prepareBundle(dir, pem, renewalUrl) {
  const license = process.env.NODE_REDISTRIBUTION_LICENSE || join(dirname(process.execPath), 'LICENSE');
  const notice = await readFile(license, 'utf8').catch(() => null);
  if (!notice || !/Node\.js (is licensed|contributors)/i.test(notice))
    throw new Error(
      'Set NODE_REDISTRIBUTION_LICENSE to the LICENSE file from the same official Node.js distribution as node.exe.',
    );
  const npm = process.env.npm_execpath;
  if (!npm || !isAbsolute(npm)) throw new Error('Run this build from npm run desktop:build.');
  call(process.execPath, [npm, 'run', 'build'], cwd);
  await mkdir(join(dir, 'runtime'));
  for (const relative of ['package.json', 'package-lock.json', ...stageSources]) {
    await mkdir(dirname(join(dir, relative)), { recursive: true });
    await cp(join(cwd, relative), join(dir, relative), { recursive: true });
  }
  call(
    process.execPath,
    [npm, 'ci', '--omit=dev', '--ignore-scripts', '--no-fund', '--no-audit', '--bin-links=false'],
    dir,
  );
  await cp(process.execPath, join(dir, 'runtime', 'node.exe'));
  await writeFile(join(dir, 'runtime', 'LICENSE.txt'), notice);
  await writeFile(join(dir, 'publisher.pem'), pem);
  await writeFile(join(dir, 'local-installation.json'), JSON.stringify({ renewalUrl }));
}
function configuration({ local, stage, remoteUrl, offlineWebview }) {
  return {
    ...base,
    ...(local
      ? { productName: 'Bonyaad Construction Local', identifier: 'com.bonyaad.construction.local' }
      : {}),
    app: {
      ...base.app,
      windows: [{ ...base.app.windows[0], url: local ? 'index.html' : remoteUrl }],
    },
    bundle: {
      ...base.bundle,
      ...(local ? { resources: { [`./${stage}/`]: 'standalone/' } } : {}),
      windows: {
        ...base.bundle.windows,
        webviewInstallMode: offlineWebview
          ? { type: 'offlineInstaller', silent: true }
          : base.bundle.windows.webviewInstallMode,
      },
    },
  };
}
let staging;
try {
  const args = process.argv.slice(2);
  if (
    args.some(
      (a) =>
        !['--check', '--local', '--shared', '--arm64', '--offline-webview', '--online-webview'].includes(a),
    ) ||
    (args.includes('--local') && args.includes('--shared')) ||
    (args.includes('--offline-webview') && args.includes('--online-webview'))
  )
    throw new Error(
      'Usage: npm run desktop:build -- [--local|--shared] [--arm64] [--check] [--offline-webview|--online-webview]',
    );
  const check = args.includes('--check'),
    local = args.includes('--local');
  const arm = args.includes('--arm64'),
    target = arm ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  if (!check && process.platform !== 'win32')
    throw new Error(
      'Build the NSIS installer on Windows with Rust MSVC and C++ Build Tools. Use --check on other hosts.',
    );
  if (!check && local && process.arch !== (arm ? 'arm64' : 'x64'))
    throw new Error(
      'For the local bundle install an official Node.js executable with the same architecture as the Windows target.',
    );
  const pem = local ? await publisherMaterial(process.env.LICENSE_PUBLIC_KEY_FILE) : undefined;
  const renewalUrl =
    local && process.env.LICENSE_RENEWAL_URL
      ? https(process.env.LICENSE_RENEWAL_URL, '/v1/lease', 'LICENSE_RENEWAL_URL')
      : undefined;
  const remoteUrl = local ? undefined : https(process.env.CONSTRUCTION_URL, '/', 'CONSTRUCTION_URL');
  const offlineWebview =
    args.includes('--offline-webview') || (local && !args.includes('--online-webview'));
  if (local && !check) {
    staging = await mkdtemp(join(cwd, 'src-tauri', '.standalone-bundle-'));
    await prepareBundle(staging, pem, renewalUrl);
  }
  const config = configuration({
    local,
    stage: staging ? basename(staging) : '.standalone-bundle-example',
    remoteUrl,
    offlineWebview,
  });
  if (check) console.log(JSON.stringify(config, null, 2));
  else
    call(
      process.execPath,
      [
        require.resolve('@tauri-apps/cli/tauri.js'),
        'build',
        '--target',
        target,
        '--ci',
        ...(local ? ['--features', 'local-installation'] : []),
        '--config',
        JSON.stringify(config),
      ],
      cwd,
    );
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  if (staging) await rm(staging, { recursive: true, force: true });
}
