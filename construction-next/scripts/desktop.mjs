import { createRequire } from 'node:module';
import { readFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareBundle, verifyBundle } from './bundle-build.ts';
import { publicPem } from './bundle-flags.ts';
import {
  defaultCacheRoot,
  fixedRuntimeDirectory,
  fixedRuntimeStatus,
  toolsetStatus,
} from './bundler-cache.ts';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const base = JSON.parse(await readFile(join(cwd, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const REPO_PUBLISHER = join(cwd, 'publisher.pem');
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
function call(executable, args, directory) {
  const r = spawnSync(executable, args, { cwd: directory, stdio: 'inherit' });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`Build step failed (${r.status ?? r.signal}).`);
}
function configuration({ local, stage, remoteUrl, webview }) {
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
        webviewInstallMode: webview,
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
          '--embed-webview',
          '--fixed-runtime',
          '--offline',
        ].includes(a),
    ) ||
    (args.includes('--local') && args.includes('--shared')) ||
    (args.includes('--offline-webview') && args.includes('--embed-webview')) ||
    (args.includes('--fixed-runtime') &&
      (args.includes('--offline-webview') || args.includes('--embed-webview')))
  )
    throw new Error(
      'Usage: npm run desktop:build -- [--local|--shared] [--arm64] [--check [--run]] [--offline-webview|--embed-webview|--fixed-runtime] [--offline]',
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
  // Four ways to answer «which WebView2 does the installer bring». The default is
  // `downloadBootstrapper`: the offline installer is a second copy of Windows' own browser engine
  // (~250–280 MB today) and alone made the package ~338 MB, while Windows 10 (2018+) and Windows
  // 11 already ship WebView2 — Tauri's installer checks the registry first and downloads nothing
  // when the runtime is there, so the customer still installs without internet.
  //
  // - downloadBootstrapper (the default, also in tauri.conf.json): nothing is downloaded at build
  //   time. If the runtime is absent the installer fetches the ~2 MB bootstrapper and runs it;
  //   that needs internet, so it is not for an air-gapped PC *without* WebView2.
  // - embedBootstrapper (`--embed-webview`): the ~2 MB bootstrapper sits inside the setup.exe, so
  //   the install needs no network even for that download — but the *build* fetches the 2 MB stub
  //   once from Microsoft.
  // - offlineInstaller (`--offline-webview`): bundles Microsoft's ~250–280 MB standalone installer
  //   into the setup.exe; the only mode that works on a customer PC with no internet *and* no
  //   WebView2 at all. Tauri downloads it on the first build (~127 MB then, larger now) and caches
  //   it; on a machine without DNS this is where `os error 11001` arrives — after Rust compiled.
  // - fixedRuntime (`--fixed-runtime`): the operator unzips Microsoft's fixed-version runtime into
  //   `src-tauri/webview2-fixed/`; nothing downloaded at build or install time.
  const fixed = args.includes('--fixed-runtime'),
    offlineWebview = !fixed && args.includes('--offline-webview');
  let webview = base.bundle.windows.webviewInstallMode;
  if (fixed) {
    const runtime = await fixedRuntimeStatus(cwd);
    // A missing folder is not a warning here: the build would either fall back to a download or
    // package a runtime that is not there, and both are discovered by the compile's last step.
    if (!runtime)
      throw new Error(
        `--fixed-runtime needs Microsoft's fixed WebView2 runtime extracted into ${fixedRuntimeDirectory(cwd)}: download the .cab from https://developer.microsoft.com/en-us/microsoft-edge/webview2/ and extract it there (the folder must contain msedgewebview2.exe and its name must say the architecture, e.g. Microsoft.WebView2.FixedVersionRuntime.<version>.x64).`,
      );
    if (runtime.arch && runtime.arch !== (arm ? 'arm64' : 'x64'))
      throw new Error(
        `The fixed runtime in src-tauri/webview2-fixed is ${runtime.arch}, but the build is for ${arm ? 'arm64' : 'x64'}. Download the ${arm ? 'ARM64' : 'X64'} .cab.`,
      );
    webview = { type: 'fixedRuntime', path: fixedRuntimeDirectory(cwd) };
  } else if (offlineWebview) webview = { type: 'offlineInstaller', silent: true };
  else if (args.includes('--embed-webview')) webview = { type: 'embedBootstrapper', silent: true };
  else webview = { type: 'downloadBootstrapper', silent: true };

  // Tauri downloads NSIS once per machine, and the WebView2 offline installer only for the
  // --offline-webview build. --offline refuses a build whose cache is incomplete instead of failing
  // after the compile. In the default mode nothing else is downloaded at build time.
  if (!check && (offlineWebview || args.includes('--offline'))) {
    const tools = await toolsetStatus(cwd, { arch: arm ? 'arm64' : 'x64', cacheRoot: defaultCacheRoot() });
    const missing = [
      !tools.nsis && 'NSIS',
      offlineWebview && !tools.webview2 && 'WebView2 offline installer',
    ].filter(Boolean);
    if (missing.length)
      console.warn(
        `Warning: the Tauri tool cache is incomplete (${missing.join(', ')} missing in ${tools.directory ?? 'an unknown folder'}). The first build on this machine needs a network for those files; docs/windows.md explains how to copy them from a machine that has built before.`,
      );
  }
  if (!check && args.includes('--offline')) {
    const tools = await toolsetStatus(cwd, { arch: arm ? 'arm64' : 'x64', cacheRoot: defaultCacheRoot() });
    const missing = [
      !tools.nsis && 'NSIS missing',
      offlineWebview && !tools.webview2 && 'WebView2 offline installer missing',
    ].filter(Boolean);
    if (missing.length)
      throw new Error(
        `--offline was requested but the Tauri tool cache is not ready: ${missing.join(
          ', ',
        )} in ${tools.directory ?? 'an unknown folder'}. Copy that folder from a machine that has built once (docs/windows.md).`,
      );
  }
  if (local) {
    // The bundle is also prepared for --check, so the preflight test runs on any host.
    staging = await prepareBundle(cwd, pem, { renewalUrl });
    // The real preflight: the staged bundle starts its own server with its own node and modules.
    // runtime/node.exe is the build host's own node, so a copy exists here too; only on Windows
    // does it carry the .exe suffix expected by the launcher.
    const report = await verifyBundle(staging, { live: !check || args.includes('--run') });
    console.log(`Standalone bundle ready: ${staging} (${report.modules} files).`);
  }
  const config = configuration({
    local,
    stage: staging ? basename(staging) : '.standalone-bundle-example',
    remoteUrl,
    webview,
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
