import { createRequire } from 'node:module';
import { createPublicKey } from 'node:crypto';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageClosure } from './stage-closure.ts';
import { checkBundle } from './bundle-check.ts';
import { copyRuntimeModules } from './offline-runtime.ts';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const base = JSON.parse(await readFile(join(cwd, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const REPO_PUBLISHER = join(cwd, 'publisher.pem');
const publicPem = async (path) => {
  const pem = (await readFile(path, 'utf8')).trim();
  if (
    pem.length > 2048 ||
    !/^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+=/\r\n]+-----END PUBLIC KEY-----$/.test(pem) ||
    createPublicKey(pem).asymmetricKeyType !== 'ed25519'
  )
    throw new Error('Only the Ed25519 PUBLIC KEY is accepted. Never use the private key in a build.');
  return pem + '\n';
};
// The key is public material: the checked-in publisher.pem is the reproducible default and no
// build secret is required. LICENSE_PUBLIC_KEY_FILE only overrides it for a one-off build.
const publisherMaterial = async (configured) => {
  if (!configured) {
    try {
      return await publicPem(REPO_PUBLISHER);
    } catch (e) {
      if (e.code === 'ENOENT')
        throw new Error(
          'Put the publisher’s public.pem at construction-next/publisher.pem (open the licence tool → «دریافت کلید عمومی»), or set LICENSE_PUBLIC_KEY_FILE to its absolute path.',
        );
      throw e;
    }
  }
  const pem = await publicPem(configured);
  if (configured !== REPO_PUBLISHER)
    console.warn(
      `Using ${configured} for this build; construction-next/publisher.pem stays the checked-in default.`,
    );
  return pem;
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
const stageSources = (directory) => stageClosure(directory);
function call(executable, args, directory) {
  const r = spawnSync(executable, args, { cwd: directory, stdio: 'inherit' });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`Build step failed (${r.status ?? r.signal}).`);
}
async function nodeNotice() {
  for (const candidate of [
    process.env.NODE_REDISTRIBUTION_LICENSE,
    join(dirname(process.execPath), 'LICENSE'),
    join(dirname(process.execPath), 'LICENSE.md'),
  ].filter(Boolean)) {
    const notice = await readFile(candidate, 'utf8').catch(() => null);
    if (notice && /Node\.js (is licensed|contributors)/i.test(notice)) return { notice, path: candidate };
  }
  return null;
}
async function prepareBundle(dir, pem, renewalUrl) {
  const bundled = await nodeNotice();
  if (!bundled)
    console.warn(
      'Warning: no Node.js LICENSE file found. The bundle still builds, but before distributing it add the LICENSE of the same official Node.js release as runtime/node.exe (optional NODE_REDISTRIBUTION_LICENSE=<path>), see docs/windows.md.',
    );
  const npm = process.env.npm_execpath;
  if (!npm || !isAbsolute(npm)) throw new Error('Run this build from npm run desktop:build.');
  call(process.execPath, [npm, 'run', 'build'], cwd);
  await mkdir(join(dir, 'runtime'));
  // Fail the build if the bundled server would miss a module the installed app needs.
  const sources = await stageSources(cwd);
  for (const relative of ['package.json', 'package-lock.json', ...sources]) {
    await mkdir(dirname(join(dir, relative)), { recursive: true });
    await cp(join(cwd, relative), join(dir, relative), { recursive: true });
  }
  // No npm and no network: the runtime modules are copied from the build machine's node_modules,
  // so the offline bundle is built identically on any machine that already ran `npm ci`.
  const runtime = await copyRuntimeModules(join(cwd, 'node_modules'), join(dir, 'node_modules'));
  if (runtime.missing.length)
    throw new Error(`Runtime modules missing from node_modules: ${runtime.missing.join(', ')}`);
  console.log(
    `Bundled ${runtime.packages.length} runtime packages (${(runtime.bytes / 1e6).toFixed(1)} MB, offline).`,
  );
  // The Windows launcher expects node.exe; a Linux/macOS preflight uses the same name.
  await cp(process.execPath, join(dir, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node'));
  if (bundled) await copyFile(bundled.path, join(dir, 'runtime', 'LICENSE.txt'));
  await writeFile(join(dir, 'publisher.pem'), pem);
  await writeFile(join(dir, 'local-installation.json'), JSON.stringify({ renewalUrl }, null, 2));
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
        ![
          '--check',
          '--run',
          '--local',
          '--shared',
          '--arm64',
          '--offline-webview',
          '--online-webview',
        ].includes(a),
    ) ||
    (args.includes('--local') && args.includes('--shared')) ||
    (args.includes('--offline-webview') && args.includes('--online-webview'))
  )
    throw new Error(
      'Usage: npm run desktop:build -- [--local|--shared] [--arm64] [--check [--run]] [--offline-webview|--online-webview]',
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
  const pem = local
    ? await publisherMaterial(
        process.env.LICENSE_PUBLIC_KEY_FILE && resolve(process.env.LICENSE_PUBLIC_KEY_FILE),
      )
    : undefined;
  const renewalUrl =
    local && process.env.LICENSE_RENEWAL_URL
      ? https(process.env.LICENSE_RENEWAL_URL, '/v1/lease', 'LICENSE_RENEWAL_URL')
      : undefined;
  const remoteUrl = local ? undefined : https(process.env.CONSTRUCTION_URL, '/', 'CONSTRUCTION_URL');
  const offlineWebview =
    args.includes('--offline-webview') || (local && !args.includes('--online-webview'));
  if (local) {
    // The bundle is also prepared for --check, so the preflight test runs on any host.
    staging = await mkdtemp(join(cwd, 'src-tauri', '.standalone-bundle-'));
    await prepareBundle(staging, pem, renewalUrl);
    const report = await checkBundle(staging, { run: !check || args.includes('--run') });
    // runtime/node.exe is the build host's own node, so a copy exists here too; only on Windows
    // does it carry the .exe suffix expected by the launcher.
    if (!report.ok) throw new Error('Standalone bundle check failed:\n- ' + report.problems.join('\n- '));
    console.log(`Standalone bundle ready: ${staging} (${report.modules} files).`);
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
