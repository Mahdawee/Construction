import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { openDb, migrate } from '../server/db';
import { DEMO_PATH, optionalStat, registerEmbedded, verifyEmbeddedPath } from '../server/embedded-site';
import { createFirstAdmin, initialize } from '../server/seed';
import { restoreEmbedded } from '../scripts/embedded-backup';
import { buildHandoverTool } from '../tools/maintenance/server';
import { launchToken } from '../tools/local';

const config = {
  name: 'مدیر آزمون',
  username: 'office-test',
  password: 'synthetic-office-password-for-test',
};

test(
  'handover and synthetic demo maintenance are explicit, isolated and backup-verified',
  { timeout: 95_000 },
  async () => {
    const parent = await mkdtemp(join(tmpdir(), 'bonyaad-maintenance-test-'));
    const cwd = process.cwd();
    process.chdir(parent);
    const path = join(parent, 'office', 'data', 'db'),
      backupDir = join(parent, 'backups');
    const license = join(parent, 'office', 'license');
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
    const token = launchToken(),
      app = buildHandoverTool(backupDir, token);
    const send = (
      route: string,
      payload: object,
      opts: { token?: string; host?: string; origin?: string } = {},
    ) =>
      app.inject({
        url: `/tool/${route}`,
        method: 'POST',
        payload,
        headers: {
          host: opts.host ?? '127.0.0.1:4193',
          'x-bonyaad-tool': opts.token ?? token,
          ...(opts.origin ? { origin: opts.origin } : {}),
        },
      });
    const inspect = async (operation: string, path?: string) => {
      const response = await send('inspect', { operation, path });
      assert.equal(response.statusCode, 200, response.body);
      return response.json();
    };
    const execute = async (code: string) => {
      const response = await send('execute', { code, reviewed: true });
      assert.equal(response.statusCode, 200, response.body);
      return response.json();
    };
    try {
      await mkdir(license, { recursive: true });
      await writeFile(join(license, 'state.json'), 'license state is separate');
      await mkdir(join(parent, 'legacy'));
      await writeFile(join(parent, 'legacy', 'install.sql'), 'legacy stays');
      const data = await openDb({ path });
      try {
        await migrate(data);
        await initialize(data, false, { localSetup: true });
        await createFirstAdmin(data, config);
        await data.query("UPDATE company SET name='دفتر آزمایشی مشخص' WHERE id=1");
        await data.query("INSERT INTO projects(name,status) VALUES('دادهٔ نابیودنی تا پشتیبان','active')");
        await registerEmbedded(path, data);
        const failed = await send('inspect', { operation: 'reset-office', path });
        assert.equal(failed.statusCode, 409, failed.body); // running database
      } finally {
        await data.close();
      }
      const payload = { operation: 'reset-office', path };
      assert.equal((await send('inspect', payload, { host: 'example.test' })).statusCode, 403);
      assert.equal((await send('inspect', payload, { origin: 'http://malicious.test' })).statusCode, 403);
      assert.equal((await send('inspect', payload, { token: '' })).statusCode, 401);
      assert.equal((await send('inspect', { ...payload, path: './office/data/db' })).statusCode, 400);
      assert.equal((await send('inspect', { ...payload, path: join(parent, 'legacy') })).statusCode, 409);
      assert.equal((await send('inspect', { ...payload, path: license })).statusCode, 409);
      if (process.platform !== 'win32') {
        const alias = join(parent, 'symlink');
        await symlink(path, alias, 'dir');
        assert.equal((await send('inspect', { ...payload, path: alias })).statusCode, 409);
      }
      assert.equal((await send('execute', { code: 'RESET X', reviewed: true })).statusCode, 409);
      let plan = await inspect('reset-office', path);
      assert.equal(plan.current.counts.users, '1');
      assert.equal(plan.current.counts.projects, '1');
      assert.equal((await send('execute', { code: plan.code, reviewed: false })).statusCode, 400);
      assert.equal((await send('execute', { code: 'no', reviewed: true })).statusCode, 400);
      await writeFile(backupDir, 'path becomes a non-directory after preview');
      const refused = await send('execute', { code: plan.code, reviewed: true });
      assert.equal(refused.statusCode, 409, refused.body);
      await rm(backupDir);
      plan = await inspect('reset-office', path);
      assert.equal(plan.current.counts.projects, '1');
      const rs = await execute(plan.code);
      assert.equal(rs.current.counts.users, '0');
      assert.equal(rs.current.counts.projects, '0');
      // Categories are the projects' own now; the reset emptied the projects, so none is left.
      assert.equal(rs.current.counts.categories, '0');
      assert.equal(rs.current.name, 'شرکت خدماتی و لوژستیکی سرک‌سازی و ساختمانی هارون خپلواک');
      assert.equal(rs.current.id, plan.current.id);
      assert.equal(sha(await readFile(rs.backup.path)), rs.backup.sha256);
      assert.equal((await send('execute', { code: plan.code, reviewed: true })).statusCode, 409);
      assert.equal(await readFile(join(license, 'state.json'), 'utf8'), 'license state is separate');
      assert.equal(await readFile(join(parent, 'legacy', 'install.sql'), 'utf8'), 'legacy stays');
      const restoredPath = join(parent, 'recovered');
      await restoreEmbedded(rs.backup.path, restoredPath);
      const restored = await openDb({ path: restoredPath });
      try {
        assert.equal((await restored.query('SELECT username FROM users'))[0].username, config.username);
        // The project a backup restored is the one that was in the office before the reset — named
        // by its name now that the project's `code` column is gone.
        assert.equal(
          (await restored.query('SELECT name FROM projects'))[0].name,
          'دادهٔ نابیودنی تا پشتیبان',
        );
      } finally {
        await restored.close();
      }

      const demo = await inspect('install-demo', path); // supplied office path is intentionally ignored in demo mode
      assert.equal(demo.current, null);
      assert.equal(demo.path, resolve(DEMO_PATH));
      const sample = await execute(demo.code);
      assert.equal(sample.backup, null);
      assert.equal(sample.current.samples, true);
      assert.ok(Number(sample.current.counts.receipts) > 0);
      assert.equal((await send('inspect', { operation: 'reset-office', path: demo.path })).statusCode, 409);
      const removed = await execute((await inspect('remove-demo')).code);
      assert.equal(removed.current.samples, false);
      assert.equal(removed.current.counts.users, '1');
      assert.equal(removed.current.counts.projects, '0');
      assert.equal(removed.current.counts.receipts, '0');
      assert.ok(removed.backup.sha256);
      const rerun = await openDb({ path: demo.path });
      try {
        await initialize(rerun, true);
        assert.equal((await rerun.query('SELECT count(*) AS n FROM receipts'))[0].n, '0');
        await assert.rejects(initialize(rerun, false), /other mode/);
      } finally {
        await rerun.close();
      }
      assert.equal(await optionalStat(demo.path + '.maintenance.lock'), null);
      await assert.rejects(verifyEmbeddedPath(demo.path, 'office'), /separate/);
      assert.equal((await inspect('reset-office', path)).current.counts.users, '0');
    } finally {
      await app.close();
      process.chdir(cwd);
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test('a damaged licence checkpoint can be archived and reset without touching the ledger', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-test-license-reset-'));
  const licenseDir = join(dir, 'license');
  const dbPath = join(dir, 'data', 'db');
  const token = launchToken(),
    app = buildHandoverTool(join(dir, 'backups'), token);
  const call = (body: object) =>
    app.inject({
      url: '/tool/reset-license',
      method: 'POST',
      payload: body,
      headers: { host: '127.0.0.1:4193', 'x-bonyaad-tool': token },
    });
  try {
    await mkdir(licenseDir, { recursive: true });
    await mkdir(dbPath, { recursive: true });
    assert.equal((await call({ path: dbPath })).statusCode, 400); // explicit confirmation only
    assert.equal((await call({ path: dbPath, confirm: true })).statusCode, 200); // nothing to reset
    await writeFile(join(licenseDir, 'state.json'), '{"contents":"{}","mac":"00"}');
    await writeFile(join(licenseDir, 'runtime.lock'), `${process.pid}\n`);
    assert.equal((await call({ path: dbPath, confirm: true })).statusCode, 409); // in use
    await rm(join(licenseDir, 'runtime.lock'));
    const done = await call({ path: dbPath, confirm: true });
    assert.equal(done.statusCode, 200, done.body);
    const body = done.json();
    assert.equal(body.reset, true);
    assert.match(body.backup, /licence-state-before-reset-/);
    assert.equal(await readFile(`${body.backup}.state.json`, 'utf8'), '{"contents":"{}","mac":"00"}');
    assert.equal(await optionalStat(join(licenseDir, 'state.json')), null);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('the tool finds and resets the installed app through LOCALAPPDATA without a typed path', async () => {
  // The installed Windows app keeps data/db and license under %LOCALAPPDATA%\<identifier>; the
  // operator should not have to reconstruct that path from memory.
  const root = await mkdtemp(join(tmpdir(), 'bonyaad-installed-'));
  const previous = process.env.BONYAAD_INSTALLED_DATA;
  process.env.BONYAAD_INSTALLED_DATA = root;
  const path = join(root, 'data', 'db'),
    licenseDir = join(root, 'license');
  const token = launchToken(),
    app = buildHandoverTool(join(root, 'backups'), token);
  const send = (route: string, payload?: object) =>
    app.inject({
      url: `/tool/${route}`,
      method: payload ? 'POST' : 'GET',
      ...(payload ? { payload } : {}),
      headers: { host: '127.0.0.1:4193', 'x-bonyaad-tool': token },
    });
  try {
    await mkdir(licenseDir, { recursive: true });
    await writeFile(join(licenseDir, 'state.json'), 'licence survives a handover');
    const status = (await send('status')).json();
    assert.equal(status.installed.root, root);
    assert.equal(status.installed.path, path);
    assert.equal(status.localPath, path);
    assert.equal(status.installed.found, false);
    // Nothing exists yet: the screen says so instead of opening a folder somewhere else.
    const located = (await send('databases')).json();
    assert.equal(located.installed, true);
    assert.equal(located.office.path, path);
    assert.equal(located.office.exists, false);
    assert.equal(located.licenseDir, licenseDir);
    const data = await openDb({ path });
    try {
      await migrate(data);
      await initialize(data, false, { localSetup: true });
      await createFirstAdmin(data, { ...config, username: 'installed-admin' });
      await registerEmbedded(path, data);
    } finally {
      await data.close();
    }
    const fresh = (await send('databases')).json();
    assert.equal(fresh.office.exists, true);
    assert.equal(fresh.office.summary.name, 'شرکت خدماتی و لوژستیکی سرک‌سازی و ساختمانی هارون خپلواک');
    // No path in the body: the tool uses the installed folder it discovered.
    const plan = (await send('inspect', { operation: 'reset-office' })).json();
    assert.equal(plan.path, path);
    assert.equal(plan.current.counts.users, '1');
    const done = (await send('execute', { code: plan.code, reviewed: true })).json();
    assert.equal(done.current.counts.users, '0');
    assert.ok(done.backup.sha256);
    assert.equal(await readFile(join(licenseDir, 'state.json'), 'utf8'), 'licence survives a handover');
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.BONYAAD_INSTALLED_DATA;
    else process.env.BONYAAD_INSTALLED_DATA = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test('the preflight accepts a plain folder that Windows names two ways and refuses a real link', async () => {
  // GitHub's Windows runner sets TEMP to the 8.3 short path `C:\Users\RUNNER~1\AppData\Local\Temp`.
  // `realpath` expands RUNNER~1 to runneradmin, so comparing the two spellings refused a normal
  // temporary folder — and the installer's live preflight, which makes its data folder under
  // os.tmpdir(), died right after staging the bundle. Plain folders must be accepted; a link is a
  // different matter and is still refused, wherever it sits above the folder.
  const { existingFolder, linksAbove } = await import('../server/embedded-site');
  const parent = await mkdtemp(join(tmpdir(), 'bonyaad-short-name-'));
  try {
    const plain = join(parent, 'RUNNER~1', 'AppData', 'Local', 'Temp', 'bonyaad-preflight-X');
    await mkdir(join(plain, 'data'), { recursive: true });
    assert.equal(await existingFolder(plain), plain);
    assert.equal(await linksAbove(plain), null);
    // Same folder with a trailing separator and an un-normalised parent: still the same folder.
    const untidy =
      join(parent, 'RUNNER~1', 'AppData', 'Local', 'Temp', '..', 'Temp', 'bonyaad-preflight-X') + '/';
    assert.equal(await existingFolder(untidy), plain);

    if (process.platform !== 'win32') {
      await symlink(parent, join(parent, 'alias'), 'dir');
      const throughLink = join(
        parent,
        'alias',
        'RUNNER~1',
        'AppData',
        'Local',
        'Temp',
        'bonyaad-preflight-X',
      );
      assert.equal(await linksAbove(throughLink), join(parent, 'alias'));
      await assert.rejects(existingFolder(throughLink), /symbolic link/);
    }
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
