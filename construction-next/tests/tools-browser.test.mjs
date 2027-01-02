import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { localMachineKey } from '../server/license/host.ts';
import { openDb } from '../server/db.ts';
import { buildLicenseTool } from '../tools/license/server.ts';
import { buildHandoverTool } from '../tools/maintenance/server.ts';
import { launchToken } from '../tools/local.ts';
import { activeFixture } from './fixtures-license.ts';
import { buildApp } from '../server/app.ts';
import { migrate } from '../server/db.ts';
import { initialize } from '../server/seed.ts';
import { MAX_LEASE_SECONDS } from '../shared/licensing.ts';

const repo = fileURLToPath(new URL('../', import.meta.url));
const launch = () =>
  chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
    args: process.env.PLAYWRIGHT_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
  });
const listen = (app) => app.listen({ host: '127.0.0.1', port: 0 });
const screenshot = async (page, name) => {
  if (process.env.BONYAAD_SCREENSHOTS)
    await page.screenshot({ path: join(process.env.BONYAAD_SCREENSHOTS, name + '.png'), fullPage: true });
};
function boot(cwd, data) {
  const proc = spawn(
    process.execPath,
    ['--import', import.meta.resolve('tsx'), join(repo, 'server', 'standalone.ts'), data],
    { cwd, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let stderr = '',
    out = '';
  proc.stderr.on('data', (b) => {
    stderr += String(b);
  });
  const closed = once(proc, 'exit');
  const ready = new Promise((resolve, reject) => {
    proc.once('error', reject);
    proc.stdout.on('data', (b) => {
      out += String(b);
      const match = /^BONYAAD_READY (http:\/\/127\.0\.0\.1:\d+) ([A-Za-z0-9_-]{43})\r?\n/.exec(out);
      if (match) resolve({ url: match[1], token: match[2] });
    });
    void closed.then(([code]) => reject(new Error(`Desktop backend exited (${code}): ${stderr}`)));
  });
  async function close() {
    proc.stdin.end();
    const [code] = await closed;
    assert.equal(code, 0, stderr);
  }
  return { ready, close, proc };
}
async function fileFrom(page, click, where, pattern) {
  const promise = page.waitForEvent('download');
  await click();
  const file = await promise;
  assert.match(file.suggestedFilename(), pattern);
  assert.equal(await file.failure(), null);
  await file.saveAs(where);
}

test(
  'graphical issuer → signed public key/file → standalone local startup → zero-data handoff',
  { timeout: 105_000 },
  async () => {
    assert.ok(existsSync(join(repo, 'dist', 'index.html')), 'Run npm run build first.');
    const dir = await mkdtemp(join(tmpdir(), 'bonyaad-graphical-'));
    const data = join(dir, 'app-data'),
      bundle = join(dir, 'bundle'),
      backups = join(dir, 'backups');
    const prev = process.cwd();
    process.chdir(dir);
    // The test must never overwrite the operator's checked-in publisher.pem.
    const repoPublisher = join(repo, 'publisher.pem');
    const previousPublisher = await readFile(repoPublisher, 'utf8').catch(() => null);
    const signToken = launchToken(),
      resetToken = launchToken();
    const manager = buildLicenseTool(join(dir, 'employer'), signToken),
      handover = buildHandoverTool(backups, resetToken);
    let browser, backend;
    try {
      await mkdir(bundle);
      await cp(join(repo, 'dist'), join(bundle, 'dist'), { recursive: true });
      const signer = await listen(manager),
        tool = await listen(handover);
      browser = await launch();
      const ctx = await browser.newContext({
        viewport: { width: 1240, height: 900 },
        acceptDownloads: true,
      });
      const qa = await ctx.newPage(),
        client = await ctx.newPage(),
        maintenance = await ctx.newPage();
      const errors = [];
      for (const p of [qa, client, maintenance]) p.on('pageerror', (e) => errors.push(e.message));
      const acceptDialog = (d) => d.accept();
      qa.on('dialog', acceptDialog);
      await qa.goto(signer + '/#' + signToken);
      const secret = 'fixture-employer-key-phrase-not-real';
      await qa.locator('#passphrase').fill(secret);
      await qa.locator('#repeat').fill(secret);
      await qa.getByRole('button', { name: 'ایجاد دفتر امضا' }).click();
      await qa.getByRole('heading', { name: /مجوزها/ }).waitFor();
      assert.equal(new URL(qa.url()).hash, '');
      // The operator's real publisher.pem is checked in; the bundle ships exactly that file and
      // the licence desk must not overwrite it with its own test key.
      await cp(repoPublisher, join(bundle, 'publisher.pem'));
      assert.match(await readFile(join(bundle, 'publisher.pem'), 'utf8'), /^-----BEGIN PUBLIC KEY-----/);
      qa.off('dialog', acceptDialog);
      let warning = '';
      qa.once('dialog', (d) => {
        warning = d.message();
        void d.dismiss();
      });
      await qa.getByRole('button', { name: 'نوشتن publisher.pem در مخزن' }).click();
      await qa.getByText('publisher.pem تغییر نکرد.').waitFor();
      assert.match(warning, /کلید دیگری/);
      assert.equal(await readFile(repoPublisher, 'utf8'), previousPublisher);
      qa.on('dialog', acceptDialog);
      await fileFrom(
        qa,
        () => qa.getByRole('button', { name: 'کلید عمومی (public.pem)' }).click(),
        join(dir, 'public.pem'),
        /public\.pem$/,
      );
      // The test desk is not the operator's desk, so this throwaway bundle is built with the test
      // key (the same thing LICENSE_PUBLIC_KEY_FILE does for a one-off build). The repo file stays.
      await cp(join(dir, 'public.pem'), join(bundle, 'publisher.pem'));
      // No local-installation.json: a manual-renewal install must start without one.
      backend = boot(bundle, data);
      const { url, token } = await backend.ready;
      assert.equal((await fetch(url + '/api/license/status')).status, 401);
      await client.goto(url + '/#desktop=' + token);
      await client.getByRole('heading', { name: 'فعال‌سازی بنیاد' }).waitFor();
      assert.equal(new URL(client.url()).hash, '');
      assert.equal(await client.getByRole('heading', { name: 'ورود به بنیاد' }).count(), 0);
      const machine = await client.locator('#machine-key').inputValue();
      assert.equal(machine, await localMachineKey());
      await client.getByRole('button', { name: 'کاپی کلید دستگاه' }).click();
      await client.locator('.license-note').waitFor();
      await screenshot(client, 'bonyaad-activation');

      await qa.locator('#label').fill('دفتر آزمون مشتری');
      await qa.locator('#machine').fill(machine);
      await qa.getByRole('button', { name: 'ذخیرهٔ مجوز' }).click();
      const row = qa.getByRole('row').filter({ hasText: 'دفتر آزمون مشتری' });
      await row.waitFor();
      await qa.getByRole('button', { name: 'ویرایش دفتر آزمون مشتری' }).click();
      await qa.locator('#label').fill('دفتر آزمون کابل');
      await qa.getByRole('button', { name: 'ذخیرهٔ مجوز' }).click();
      const updated = qa.getByRole('row').filter({ hasText: 'دفتر آزمون کابل' });
      await updated.waitFor();
      // The desk also hands the signed licence over as text, for pasting into the app.
      await updated.getByRole('button', { name: 'متن مجوز' }).click();
      await qa.locator('#handover').waitFor();
      const licenceText = await qa.locator('#license-text').inputValue();
      assert.match(licenceText, /"format": "bonyaad-activation-v1"/);
      assert.ok(licenceText.length > 200);
      // Pashto and English rewrite the same page in place, without a reload.
      await qa.getByRole('button', { name: 'English' }).click();
      await qa.getByRole('heading', { name: 'Licences' }).waitFor();
      assert.equal(await qa.evaluate(() => document.documentElement.dir), 'ltr');
      await qa.getByRole('button', { name: 'پښتو' }).click();
      await qa.getByRole('heading', { name: 'جوازونه' }).waitFor();
      assert.equal(await qa.evaluate(() => document.documentElement.dir), 'rtl');
      await qa.getByRole('button', { name: 'دری' }).click();
      await qa.getByRole('heading', { name: 'مجوزها' }).waitFor();
      await screenshot(qa, 'bonyaad-license-tool');
      const activation = join(dir, 'office.bonyaad-license');
      await fileFrom(
        qa,
        () => updated.getByRole('button', { name: 'فایل مجوز' }).click(),
        activation,
        /\.bonyaad-license$/,
      );
      await client.locator('#activation-file').setInputFiles({
        name: 'broken.bonyaad-license',
        mimeType: 'application/json',
        buffer: Buffer.from('{"bad":true}'),
      });
      await client.getByRole('button', { name: 'وارد کردن فایل' }).click();
      await client.getByText('فایل یا امضای مجوز معتبر نیست.').waitFor();
      await client.locator('#activation-file').setInputFiles(activation);
      await client.getByRole('button', { name: 'وارد کردن فایل' }).click();
      await client.getByRole('heading', { name: 'ایجاد مدیر نخست' }).waitFor();
      // By the accessible name, not by the label's text. Every required caption ends with an
      // `aria-hidden` star, and `getByLabel` reads the label's raw text — star included — so
      // «نام مدیر» matched nothing and this whole file (the only one that drives the licence desk,
      // the first-admin form and a real install) had been red since the mark was introduced.
      await client.getByRole('textbox', { name: 'نام مدیر', exact: true }).fill('کاربر آزمون');
      await client.getByRole('textbox', { name: 'نام کاربری', exact: true }).fill('scratch-admin');
      const password = 'not-a-real-office-password';
      await client.getByLabel('رمز عبور', { exact: true }).fill(password);
      await client.getByLabel('تکرار رمز عبور', { exact: true }).fill(password);
      await client.getByRole('button', { name: 'ساخت حساب مدیر' }).click();
      await client.getByRole('heading', { name: 'ورود به بنیاد' }).waitFor({ timeout: 20_000 });
      await client.getByRole('textbox', { name: 'نام کاربری', exact: true }).fill('scratch-admin');
      await client.getByLabel('رمز عبور', { exact: true }).fill(password);
      await client.getByRole('button', { name: 'ورود به فضای کاری' }).click();
      await client.getByRole('heading', { name: 'داشبورد مالی' }).waitFor();
      await backend.close();
      backend = undefined;
      assert.ok(
        !existsSync(join(data, 'data', 'db.lock')) && !existsSync(join(data, 'license', 'runtime.lock')),
      );

      // Recovery after a crash: the licence state and the database lock are both abandoned PIDs.
      await writeFile(join(data, 'data', 'db.lock'), '999998\n');
      await writeFile(join(data, 'license', 'runtime.lock'), '999998\n');
      backend = boot(bundle, data);
      const again = await backend.ready;
      // The signed lease survived: the restarted installation is licensed without reactivation.
      const connect = await fetch(again.url + '/api/desktop/connect', {
        method: 'POST',
        headers: { 'x-bonyaad-request': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ token: again.token }),
      });
      assert.equal(connect.status, 200);
      const local = (connect.headers.get('set-cookie') || '').split(';')[0];
      const status = await fetch(again.url + '/api/license/status', { headers: { cookie: local } })
        .then((r) => r.json())
        .catch((e) => ({ error: String(e) }));
      assert.equal(status.active, true, JSON.stringify(status));
      const session = await fetch(again.url + '/api/session', { headers: { cookie: local } }).then((r) =>
        r.json(),
      );
      assert.equal(session.setupRequired, false);
      await client.goto(again.url + '/#desktop=' + again.token);
      // The old session cookie is still valid on 127.0.0.1, so the dashboard may open directly.
      await client.waitForFunction(() =>
        ['ورود به بنیاد', 'داشبورد مالی'].some((name) =>
          [...document.querySelectorAll('h1,h2')].some((h) => h.textContent?.includes(name)),
        ),
      );
      if (await client.getByRole('heading', { name: 'ورود به بنیاد' }).count()) {
        await client.getByRole('textbox', { name: 'نام کاربری', exact: true }).fill('scratch-admin');
        await client.getByLabel('رمز عبور', { exact: true }).fill(password);
        await client.getByRole('button', { name: 'ورود به فضای کاری' }).click();
      }
      await client.getByRole('heading', { name: 'داشبورد مالی' }).waitFor({ timeout: 20_000 });
      // The maintenance tool can also release such a lock when the app is closed.
      await backend.close();
      backend = undefined;
      await writeFile(join(data, 'data', 'db.lock'), '999997\n');
      await maintenance.goto(tool + '/#' + resetToken);
      await maintenance.waitForFunction(() => !document.querySelector('#check-service').disabled);
      await maintenance.locator('#service-path').fill(join(data, 'data', 'db'));
      await maintenance.getByRole('button', { name: 'آزادکردن قفل باقی‌مانده' }).click();
      await maintenance.getByText(/قفل\(های\) باقی‌مانده آزاد شد/).waitFor();
      assert.equal(existsSync(join(data, 'data', 'db.lock')), false);
      backend = boot(bundle, data);
      await backend.ready;
      await backend.close();
      backend = undefined;

      // Key management: self-test, then archive → wipe → restore with the same passphrase.
      await qa.getByRole('button', { name: 'آزمون امضا و تأیید' }).click();
      // This desk's key is not the operator's checked-in publisher.pem, so the tool reports the
      // mismatch instead of a false success; the signature itself is still verified.
      await qa.getByText(/کلید دفتر دیگری است|آزمون موفق/).waitFor();
      const archiveFile = join(dir, 'key-archive.json');
      await fileFrom(
        qa,
        () => qa.getByRole('button', { name: 'دریافت آرشیو کلید' }).click(),
        archiveFile,
        /^bonyaad-key-.*\.json$/,
      );
      const archiveJson = JSON.parse(await readFile(archiveFile, 'utf8'));
      assert.equal(archiveJson.format, 'bonyaad-key-archive-v1');
      assert.match(archiveJson.fingerprint, /^[0-9A-F]{24}$/);
      assert.equal(archiveJson.counts.active >= 1, true);
      // A restore into a folder that already holds a different key needs an explicit replace.
      const otherDir = join(dir, 'other-desk');
      const otherToken = launchToken();
      const other = buildLicenseTool(otherDir, otherToken);
      const otherUrl = await listen(other);
      const otherPage = await ctx.newPage();
      otherPage.setDefaultTimeout(8000);
      otherPage.on('pageerror', (e) => errors.push(e.message));
      otherPage.on('dialog', (d) => d.accept());
      await otherPage.goto(otherUrl + '/#' + otherToken);
      const otherSecret = 'a-second-desk-passphrase-not-real';
      await otherPage.locator('#passphrase').fill(otherSecret);
      await otherPage.locator('#repeat').fill(otherSecret);
      await otherPage.getByRole('button', { name: 'ایجاد دفتر امضا' }).click();
      await otherPage.getByRole('heading', { name: /مجوزها/ }).waitFor();
      await otherPage.locator('#key-file').setInputFiles(archiveFile);
      await otherPage.locator('#import-fingerprint').waitFor();
      assert.equal(await otherPage.locator('#replace-field').isVisible(), true);
      await otherPage.locator('#import-confirm').fill(archiveJson.fingerprint);
      await otherPage.locator('#import-pass').fill(secret);
      await otherPage.getByRole('button', { name: 'بازیابی کلید' }).click();
      await otherPage.locator('#import-warning').waitFor();
      await otherPage.locator('#import-replace').check();
      await otherPage.getByRole('button', { name: 'بازیابی کلید' }).click();
      await otherPage.getByText(/کلید بازیابی شد/).waitFor();
      assert.equal(await otherPage.locator('#fingerprint').textContent(), archiveJson.fingerprint);
      const restoredRows = await otherPage.getByRole('row').filter({ hasText: 'دفتر آزمون' }).count();
      assert.ok(restoredRows >= 1);
      await other.close();

      await qa.getByRole('button', { name: 'قفل دفتر' }).click();
      await qa.getByRole('heading', { name: 'دفتر قفل است' }).waitFor();
      await qa.locator('#passphrase').fill(secret);
      await qa.getByRole('button', { name: 'باز کردن دفتر' }).click();
      await qa.getByRole('heading', { name: /مجوزها/ }).waitFor();
      assert.equal(await qa.locator('#fingerprint').textContent(), archiveJson.fingerprint);

      await qa.getByRole('button', { name: 'ویرایش دفتر آزمون کابل' }).click();
      await qa.locator('#revoked').check();
      await qa.getByRole('button', { name: 'ذخیرهٔ مجوز' }).click();
      await updated.getByText('لغو', { exact: true }).waitFor();
      assert.equal(await updated.getByRole('button', { name: 'فایل مجوز' }).isDisabled(), true);
      await qa.getByRole('button', { name: 'قفل دفتر' }).click();
      await qa.getByRole('heading', { name: 'دفتر قفل است' }).waitFor();

      await maintenance.goto(tool + '/#' + resetToken);
      await maintenance.waitForFunction(
        (expected) => document.querySelector('#backup-dir').textContent === expected,
        backups,
      );
      await maintenance.locator('#operation').selectOption('reset-office');
      await maintenance.locator('#target-path').fill(join(data, 'data', 'db'));
      await maintenance.getByRole('button', { name: 'بررسی هدف' }).click();
      await maintenance.locator('#confirmation').waitFor();
      await screenshot(maintenance, 'bonyaad-maintenance-tool');
      await maintenance.locator('#reviewed').check();
      await maintenance.locator('#code').fill('not the confirmation');
      await maintenance.getByRole('button', { name: 'تأیید عملیات' }).click();
      await maintenance.getByText('عبارت تأیید دقیقاً مطابق نوشته نیست.').waitFor();
      await maintenance.locator('#code').fill(await maintenance.locator('#confirmation').textContent());
      await maintenance.getByRole('button', { name: 'تأیید عملیات' }).click();
      await maintenance.getByRole('heading', { name: 'عملیات کامل شد' }).waitFor({ timeout: 25_000 });
      assert.match(await maintenance.locator('#sha').textContent(), /^[0-9a-f]{64}$/);
      assert.ok((await readFile(await maintenance.locator('#archive').textContent())).length > 0);
      assert.ok(existsSync(join(data, 'license', 'state.json')));
      for (const [op, name] of [
        ['install-demo', 'دمو با نمونه'],
        ['remove-demo', 'دمو بدون نمونه'],
      ]) {
        await maintenance.locator('#operation').selectOption(op);
        await maintenance.getByRole('button', { name: 'بررسی هدف' }).click();
        await maintenance.locator('#confirmation').waitFor();
        await maintenance.locator('#reviewed').check();
        await maintenance.locator('#code').fill(await maintenance.locator('#confirmation').textContent());
        await maintenance.getByRole('button', { name: 'تأیید عملیات' }).click();
        await maintenance.getByRole('heading', { name: 'عملیات کامل شد' }).waitFor({ timeout: 25_000 });
        assert.equal(await maintenance.locator('#result-backup').isVisible(), op === 'remove-demo', name);
      }
      // The stop/restart panel reports the service state of the office database.
      await maintenance.locator('#service-path').fill(join(data, 'data', 'db'));
      await maintenance.getByRole('button', { name: 'بررسی وضعیت سرویس' }).click();
      await maintenance.waitForFunction(() =>
        /قفل فعالی نیست|باز است|قفل باقی‌مانده/.test(
          document.querySelector('#service-state').textContent || '',
        ),
      );
      await maintenance.setViewportSize({ width: 390, height: 850 });
      assert.equal(
        await maintenance.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      assert.deepEqual(errors, []);
    } finally {
      if (previousPublisher === null) await rm(repoPublisher, { force: true });
      else await writeFile(repoPublisher, previousPublisher);
      await browser?.close();
      await backend?.close().catch(() => backend?.proc.kill());
      await manager.close();
      await handover.close();
      process.chdir(prev);
      await rm(dir, { recursive: true, force: true });
    }
  },
);

test('browser removes the workspace when the server lease expires', { timeout: 40_000 }, async (t) => {
  const { gate, file, advance } = await activeFixture(t),
    db = await openDb({ path: 'memory://' });
  let browser, app;
  try {
    await migrate(db);
    await initialize(db, false, { localSetup: true });
    await gate.activate(file);
    const token = launchToken();
    app = await buildApp(db, { license: gate, local: { token } });
    const url = await listen(app);
    browser = await launch();
    const page = await browser.newPage();
    await page.goto(url + '/#desktop=' + token);
    await page.getByRole('heading', { name: 'ایجاد مدیر نخست' }).waitFor();
    advance(MAX_LEASE_SECONDS);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByRole('heading', { name: 'مهلت مجوز تمام شد' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'ایجاد مدیر نخست' }).count(), 0);
    await page.setViewportSize({ width: 390, height: 850 });
    // `data-width` is written by the resize listener, not by the layout pass, so the narrow rules are
    // not in force until the attribute flips: measuring in the same tick read the old wide layout and
    // called a page that fits «overflowing» (the check failed on the base commit too, with no change
    // to the page — a race, not a regression).
    await page.waitForFunction(() => document.documentElement.dataset.width?.includes('max430'));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } finally {
    await browser?.close();
    await app?.close();
    await db.close();
  }
});
