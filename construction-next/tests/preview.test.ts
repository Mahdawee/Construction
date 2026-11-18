import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { previewGateway } from '../scripts/preview-gateway';
import { esbuildPlatformPkg, runtimePlatformProblem, toolsetStatus } from '../scripts/bundler-cache';

// Two ways the "it works on my machine" promise can break, both checked without Windows:
// the browser preview must reach the loopback-only bundle, and the bundle must not be missing a
// platform-specific binary or the Tauri tools an offline build needs.

test('the preview gateway speaks to the bundle the way its own window does', async () => {
  // A stand-in for the installed app: it only answers its own Host/Origin and refuses framing.
  const backend = createServer((req, res) => {
    const port = (backend.address() as { port: number }).port;
    if (
      req.headers.host !== `127.0.0.1:${port}` ||
      (req.headers.origin && req.headers.origin !== `http://127.0.0.1:${port}`)
    ) {
      res.writeHead(403).end('host rejected');
      return;
    }
    res.writeHead(200, {
      'content-type': 'application/json',
      'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
    });
    res.end(JSON.stringify({ path: req.url, host: req.headers.host, origin: req.headers.origin ?? null }));
  });
  await new Promise<void>((ready) => backend.listen(0, '127.0.0.1', ready));
  const port = (backend.address() as { port: number }).port;
  const gateway = await previewGateway(`http://127.0.0.1:${port}`);
  try {
    const answer = await fetch(`${gateway.url}/api/health`, {
      headers: { origin: 'https://preview.e2b.app', host: 'preview.e2b.app' },
    });
    assert.equal(answer.status, 200);
    // The bundle sees its own address, so its Host/Origin check still runs unchanged.
    const body = (await answer.json()) as { path: string; host: string; origin: string };
    assert.equal(body.path, '/api/health');
    assert.equal(body.host, `127.0.0.1:${port}`);
    assert.equal(body.origin, `http://127.0.0.1:${port}`);
    // Framing is the one thing the preview must relax, and only that directive.
    assert.equal(answer.headers.get('x-frame-options'), null);
    assert.equal(answer.headers.get('content-security-policy'), "default-src 'self'");
  } finally {
    await gateway.close();
    await new Promise<void>((done) => backend.close(() => done()));
  }
});

test('a bundle without the right esbuild binary is reported before it reaches a customer', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-platform-'));
  try {
    const expected = esbuildPlatformPkg(process.platform, process.arch);
    await mkdir(join(dir, 'node_modules', '@esbuild', 'win32-x64'), { recursive: true });
    const problem = runtimePlatformProblem(dir);
    assert.ok(problem, 'a bundle staged for another platform must be refused');
    assert.match(problem, new RegExp(expected.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')));
    await mkdir(join(dir, 'node_modules', ...expected.split('/')), { recursive: true });
    await writeFile(join(dir, 'node_modules', ...expected.split('/'), 'package.json'), '{}');
    assert.equal(runtimePlatformProblem(dir), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the offline build knows whether the Tauri tools are already cached', async () => {
  const cache = await mkdtemp(join(tmpdir(), 'bonyaad-tauri-cache-'));
  try {
    let status = await toolsetStatus('/', { arch: 'x64', cacheRoot: cache });
    assert.equal(status.directory, join(cache, 'tauri'));
    assert.equal(status.complete, false);
    assert.equal(status.nsis, false);
    assert.equal(status.webview2, null);

    await mkdir(join(cache, 'tauri', 'NSIS'), { recursive: true });
    await writeFile(join(cache, 'tauri', 'NSIS', 'makensis.exe'), '');
    status = await toolsetStatus('/', { arch: 'x64', cacheRoot: cache });
    assert.equal(status.nsis, true);
    assert.equal(status.complete, false, 'NSIS alone does not make an offline build possible');

    const installer = join(cache, 'tauri', 'x64', 'A1B2', 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe');
    await mkdir(join(cache, 'tauri', 'x64', 'A1B2'), { recursive: true });
    await writeFile(installer, '');
    status = await toolsetStatus('/', { arch: 'x64', cacheRoot: cache });
    assert.equal(status.webview2, installer);
    assert.equal(status.complete, true);
  } finally {
    await rm(cache, { recursive: true, force: true });
  }
});
