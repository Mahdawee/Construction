import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { buildApp } from '../server/app.ts';
import { openDb, migrate } from '../server/db.ts';
import { initialize } from '../server/seed.ts';

test('RTL browser flows, XLSX/print, and no cached accounting data', { timeout: 90_000 }, async () => {
  assert.ok(existsSync('./dist/index.html'), 'Run npm run build before the browser test.');
  const db = await openDb({ path: 'memory://' });
  let app, browser;
  try {
    await migrate(db);
    await initialize(db, true);
    app = await buildApp(db, { demo: true });
    // Private loopback test fixture, not a deployment. The real app serves the API and UI together.
    const origin = await app.listen({ port: 0, host: '127.0.0.1' });
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
      args: process.env.PLAYWRIGHT_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [],
    });
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
    });
    await page.goto(origin);
    await page.getByRole('heading', { name: 'داشبورد مالی' }).waitFor();
    await page.locator('.donut').waitFor();
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    // The project scope is the app's own combobox, not a native <select>: the assertion here looked
    // for a `select` with that label and a `value` property, and it had been failing since the day the
    // native control was replaced — so this whole file, the only test that drives the real screens,
    // was red and guarding nothing. The button carries the label and the chosen project is the words
    // on it.
    const scope = page.getByRole('combobox', { name: 'محدودهٔ پروژه', exact: true });
    await scope.waitFor();
    assert.match(await scope.innerText(), /مجتمع مسکونی آفتاب|سرک حلقوی|بازسازی/);
    await scope.click();
    await page.getByRole('option').last().click();
    await page.locator('.project-section tbody tr').first().waitFor();
    assert.equal(await page.locator('.project-section tbody tr').count(), 1);

    const expectMutation = async (p, method, pathFragment, button, code = 200) => {
      const reply = p.waitForResponse(
        (r) => r.request().method() === method && r.url().includes(pathFragment),
      );
      await button.click();
      const res = await reply;
      assert.equal(res.status(), code, await res.text());
      return res.json();
    };
    // The dashboard is a deck of the nine daily sections, and the receipt card carries the form's own
    // door: the link names the section it files in, so the reader knows which form is opening.
    await page.getByRole('link', { name: 'ثبت جدید: رسیدات پول' }).click();
    const receipt = page.getByRole('dialog', { name: 'ثبت رسید پول' });
    await receipt.waitFor();
    // A receipt now also names who received the money and which account holds it: the paper trail
    // needs both sides, and every amount belongs to a kahta.
    await receipt.getByLabel('فرستنده (تمویل‌کننده / منبع)', { exact: true }).fill('رسید آزمایش مرورگر');
    await receipt.getByLabel('گیرنده', { exact: true }).fill('دفتر مرکزی');
    await receipt.getByLabel('حساب کهاته (محل ثبت پول)', { exact: true }).fill('دفتر');
    await receipt.locator('.picker-list button').first().click();
    await receipt.getByLabel('مبلغ', { exact: true }).fill('۱۲٬۰۰۰');
    await receipt.getByLabel('نرخ تبدیل', { exact: true }).fill('۰٫۰۱');
    // A combobox, not a native <select>: the app draws its own list, so the option is chosen by
    // opening the control and clicking the row.
    await receipt.getByRole('combobox', { name: 'واحد پولی معادل', exact: true }).click();
    await page.getByRole('option', { name: 'دالر' }).click();
    // Two readings of every date, and each caption exactly once: the picker used to render its own
    // caption inside the form's label, so the date fields said their name twice.
    const field = receipt.locator('.date-field-wrap').first();
    assert.equal(await field.locator('.date-caption').count(), 1);
    assert.equal(await field.locator('.date-alt').count(), 1);
    const shown = (await field.locator('input').inputValue()).trim();
    const other = (await field.locator('.date-alt').innerText()).trim();
    assert.match(shown, /^[۰-۹]{4}\/[۰-۹]{2}\/[۰-۹]{2}$/);
    assert.match(other, /^[۰-۹]{4}\/[۰-۹]{2}\/[۰-۹]{2}$/);
    assert.notEqual(shown, other, 'the note must be the other calendar, not a copy');
    const caption = (await field.locator('.date-caption').innerText()).replace(/\s+/g, ' ');
    assert.equal(caption, 'تاریخ حصول *', 'the caption appears once, with its required mark');
    const allCaptions = await receipt
      .locator('.date-caption')
      .evaluateAll((nodes) => nodes.map((n) => n.innerText.replace(/\s+/g, ' ').trim()));
    assert.equal(
      allCaptions.some((c) => c.includes('تاریخ گزارش واتساپ تاریخ گزارش واتساپ')),
      false,
    );
    // The manual Jalali date is gone: every date already carries its other-calendar reading.
    assert.equal(await receipt.getByText('تاریخ شمسی دستی (اختیاری)').count(), 0);

    const r = await expectMutation(
      page,
      'POST',
      '/api/data/receipts',
      receipt.getByRole('button', { name: 'ذخیرهٔ رکورد' }),
      201,
    );
    assert.equal(r.equivalent_amount, '12000');
    await receipt.waitFor({ state: 'hidden' });
    await page.getByLabel('جست‌وجو…').fill('آزمایش مرورگر');
    const row = page.getByRole('row').filter({ hasText: 'رسید آزمایش مرورگر' });
    await row.waitFor();
    // The export is a button that reports what it wrote: the office asked for a visible result, so
    // the test checks the file *and* the line on screen instead of a silent download.
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: /خروجی/ }).first().click();
    const file = await downloaded;
    assert.match(file.suggestedFilename(), /receipts\.xlsx$/);
    assert.equal(await file.failure(), null);
    await page.getByText(/فایل «receipts.*\.xlsx» ذخیره شد/).waitFor();
    await row.getByRole('button', { name: 'مشاهده' }).click();
    await page.getByRole('dialog', { name: 'رسید پول', exact: true }).locator('.print-sheet').waitFor();
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.topbar').isVisible(), false);
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true });
    assert.equal(pdf.toString('ascii', 0, 5), '%PDF-');
    assert.ok(pdf.length > 10_000);
    await page.emulateMedia({ media: 'screen' });
    // The saved-file line above also carries a «بستن», so the dialog's own close is named here.
    await page
      .getByRole('dialog', { name: 'رسید پول', exact: true })
      .getByRole('button', { name: 'بستن', exact: true })
      .click();
    await page.getByRole('button', { name: 'بستن', exact: true }).click();

    await page.locator('.side-nav').getByRole('link', { name: 'مصارف', exact: true }).click();
    await page.getByRole('button', { name: 'مصرف جدید', exact: true }).click();
    const expense = page.getByRole('dialog', { name: 'ثبت مصرف', exact: true });
    await expense.getByLabel('مبلغ', { exact: true }).fill('218.90');
    await expense.getByLabel('مصرف‌کننده / پرداخت‌کننده', { exact: true }).fill('دفتر ساحه');
    // A category is what the expense reports are grouped by, so it is no longer optional.
    await expense.locator('[aria-label="کتگوری مصرف"]').click();
    await expense.locator('.picker-list button').first().click();
    await expense.getByLabel('شرح / تفصیل', { exact: true }).fill('مصرف آزمایش مرورگر');
    const e = await expectMutation(
      page,
      'POST',
      '/api/data/expenses',
      expense.getByRole('button', { name: 'ذخیرهٔ رکورد' }),
      201,
    );
    assert.equal(e.approval_status, 'pending');
    const expenseRow = page.getByRole('row').filter({ hasText: 'مصرف آزمایش مرورگر' });
    await expenseRow.getByRole('button', { name: 'بررسی مصرف' }).click();
    const review = page.getByRole('dialog', { name: 'بررسی مصرف' });
    const ok = await expectMutation(
      page,
      'POST',
      `/api/expenses/${e.id}/review`,
      review.getByRole('button', { name: 'ثبت نتیجه' }),
    );
    assert.equal(ok.approval_status, 'approved');
    await expenseRow.getByText('تأییدشده', { exact: true }).waitFor();
    await expenseRow.getByRole('button', { name: 'ویرایش' }).click();
    const edit = page.getByRole('dialog', { name: 'ویرایش مصرف' });
    await edit.getByLabel('مبلغ', { exact: true }).fill('219');
    const updated = await expectMutation(
      page,
      'PATCH',
      `/api/data/expenses/${e.id}`,
      edit.getByRole('button', { name: 'ذخیرهٔ رکورد' }),
    );
    assert.equal(updated.approval_status, 'pending');
    await expenseRow.getByText('در انتظار تأیید', { exact: true }).waitFor();
    await page.locator('.side-nav').getByRole('link', { name: 'راپورها', exact: true }).click();
    await page.getByRole('heading', { name: 'راپور مالی پروژه', exact: true }).waitFor();
    assert.ok(await page.getByText('طرف تمویل‌کننده: صرافی اعتبار', { exact: true }).isVisible());
    await page.getByRole('button', { name: 'دفتر قراردادی' }).click();
    // The reply picker is one searchable field now: open it and choose the contract from the list.
    await page.getByLabel('قرارداد', { exact: true }).click();
    const contractOption = page.locator('.picker-list button').filter({ hasText: 'خاک‌برداری' });
    await contractOption.first().waitFor();
    await contractOption.first().click();
    await page.getByRole('heading', { name: /خاک‌برداری/ }).waitFor();
    await page.getByRole('button', { name: 'تیل و کارکرد' }).click();
    await page.getByLabel('ماشین', { exact: true }).click();
    const machineOption = page.locator('.picker-list button').filter({ hasText: 'CAT 320D' });
    await machineOption.first().waitFor();
    await machineOption.first().click();
    await page.getByRole('heading', { name: /CAT 320D/ }).waitFor();

    // The rail is one flat list of pages with a single branch: the settings and the housekeeping
    // pages sit under one «تنظیمات برنامه» caption, everything else is a line of its own. The
    // company/workspace block under the logo is gone, and the old per-area captions with it.
    assert.equal(await page.locator('.sidebar .workspace').count(), 0, 'no company block under the logo');
    assert.equal(await page.locator('.nav-caption').count(), 1, 'one caption in the rail, the settings');
    assert.equal(
      await page.locator('.nav-caption').first().innerText(),
      'تنظیمات برنامه',
      'the only caption names the settings branch',
    );
    // The settings caption folds, is remembered across a reload, and marks the page it holds.
    const settingsBranch = page.locator('.nav-caption', { hasText: 'تنظیمات برنامه' });
    await settingsBranch.click();
    assert.equal(await settingsBranch.getAttribute('aria-expanded'), 'false');
    await page.reload();
    await page.locator('.side-nav').waitFor();
    assert.equal(
      await page.locator('.nav-caption', { hasText: 'تنظیمات برنامه' }).getAttribute('aria-expanded'),
      'false',
      'the folded settings branch stays folded after a reload',
    );
    await page.locator('.nav-caption', { hasText: 'تنظیمات برنامه' }).click();
    assert.equal(
      await page.locator('.nav-caption', { hasText: 'تنظیمات برنامه' }).getAttribute('aria-expanded'),
      'true',
      'the caption opens the branch again',
    );

    // Back and forward work like a browser's: open a second page from the rail, step back, and
    // forward is live and returns to the page the reader came from. It used to stay dead because the
    // arrival at an earlier page cut the list at that point (`src/steps.ts`).
    await page.locator('.side-nav').getByRole('link', { name: 'راپورها', exact: true }).click();
    await page.getByRole('heading', { name: 'راپور مالی پروژه', exact: true }).waitFor();
    const back = page.getByRole('button', { name: 'به صفحهٔ قبلی', exact: true });
    const forward = page.getByRole('button', { name: 'به صفحهٔ بعدی', exact: true });
    await back.click();
    await forward.waitFor();
    assert.equal(await forward.isEnabled(), true, 'forward is live after stepping back');
    await forward.click();
    await page.getByRole('heading', { name: 'راپور مالی پروژه', exact: true }).waitFor();

    // The interface zoom: the cluster beside the page arrows steps the whole interface and the
    // percentage resets it; the choice survives a reload because it is stored with the settings.
    const zoomIn = page.getByRole('button', { name: 'بزرگ‌تر', exact: true });
    const zoomOut = page.getByRole('button', { name: 'کوچک‌تر', exact: true });
    await zoomIn.click();
    assert.equal(
      await page.locator('html').evaluate((el) => getComputedStyle(el).zoom),
      '1.1',
      'one press of + takes the next rung of the zoom ladder',
    );
    assert.equal(
      await page.getByRole('button', { name: 'بازگشت به ۱۰۰٪', exact: true }).innerText(),
      '۱۱۰٪',
    );
    // Zooming far enough reflows to the narrow layout, exactly as a browser at that zoom would:
    // the document is laid out at 1280 / 2.5 = 512px, below the 940px drawer breakpoint.
    for (let i = 0; i < 6; i++) await zoomIn.click();
    assert.equal(
      await page
        .locator('html')
        .getAttribute('data-width')
        .then((v) => /max940/.test(v ?? '')),
      true,
      'at 250% the page is laid out in the narrow layout',
    );
    await page.reload();
    await page.locator('.side-nav').waitFor();
    assert.equal(
      await page.locator('html').evaluate((el) => getComputedStyle(el).zoom),
      '2.5',
      'the zoom is remembered across a reload',
    );
    await page.getByRole('button', { name: 'بازگشت به ۱۰۰٪', exact: true }).click();
    assert.equal(await page.locator('html').evaluate((el) => getComputedStyle(el).zoom), '1');

    // The field theme is a palette of its own, not a tint: the attribute, the ink and the heavier
    // rule all change together, and the choice survives a reload.
    await page.goto(origin + '/settings');
    await page.getByRole('button', { name: /آفتابی/ }).click();
    const daylight = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      ink: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(),
      line: getComputedStyle(document.documentElement).getPropertyValue('--line').trim(),
    }));
    assert.equal(daylight.theme, 'daylight');
    assert.equal(daylight.ink, '#08131d');
    assert.notEqual(daylight.line, '#e3e9ef');
    await page.reload();
    await page.locator('.theme-card').first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'daylight');

    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const m = await mobile.newPage();
    m.setDefaultTimeout(7000);
    await m.goto(origin);
    // «صفحهٔ شروع» defaults to «آخرین صفحه», so the root of the site now honestly reopens the page
    // the reader closed in — and the licence check paints a loading card before any screen exists.
    // Both are waited for instead of sampled, and the dashboard is opened the way a reader opens it:
    // through the sidebar's own link.
    const openDashboard = async () => {
      await m.getByRole('button', { name: 'منوی حساب' }).waitFor();
      if (await m.locator('.donut').count()) return;
      const narrow = (await m.viewportSize()).width <= 940;
      if (narrow) await m.getByRole('button', { name: 'باز کردن منو' }).click();
      await m.locator('.side-nav').getByRole('link', { name: 'داشبورد', exact: true }).click();
      await m.locator('.donut').waitFor();
    };
    for (const width of [390, 820, 1024]) {
      await m.setViewportSize({ width, height: 844 });
      await openDashboard();
      const [client, content] = await m.evaluate(() => [
        document.documentElement.clientWidth,
        document.documentElement.scrollWidth,
      ]);
      assert.equal(client, content, `Body must fit at ${width}px (data tables can scroll independently)`);
      if (width <= 940) {
        await m.getByRole('button', { name: 'باز کردن منو' }).click();
        await m.locator('.side-nav').getByRole('link', { name: 'حاضری روزانه', exact: true }).click();
        await m.getByRole('heading', { name: 'حاضری کارمندان' }).waitFor();
        // One cell is one click: the month grid cycles the mark, then the whole page is saved in a
        // single call that reports how many cells were written.
        const row = m.getByRole('row').filter({ hasText: 'مریم حسینی' });
        await row.locator('.att-cell').first().click();
        await expectMutation(m, 'POST', '/api/attendance', m.getByRole('button', { name: 'ذخیرهٔ حاضری' }));
        await m.getByRole('status').filter({ hasText: 'حاضری ثبت شد' }).first().waitFor();
      }
    }
    await openDashboard();
    // The notice is cached; the accounting figures never are. A reload with the notice in place must
    // still paint the dashboard, and the cache must hold nothing but the two files listed below.
    await m.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await m.reload();
    await m.getByRole('heading', { name: 'داشبورد مالی' }).waitFor();
    const cached = await m.evaluate(async () => {
      const directories = await caches.keys();
      const files = await Promise.all(
        directories.map(async (name) =>
          (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname),
        ),
      );
      return files.flat().sort();
    });
    // The cache holds the offline notice and its marks — and nothing else. The list is compared
    // exactly, so a file added to the notice's `cache.addAll` must be added here too, and a document
    // or a figure can never slip in: those would be accounting data served from the browser.
    assert.deepEqual(cached, [
      '/apple-touch-icon.png',
      '/favicon.ico',
      '/favicon.svg',
      '/icon-192.png',
      '/offline.html',
    ]);
    await mobile.setOffline(true);
    await m.goto(origin + '/reports');
    await m.getByRole('heading', { name: 'ارتباط با سرور قطع است' }).waitFor();
    await mobile.setOffline(false);

    await page.getByRole('button', { name: 'منوی حساب' }).click();
    await page.getByRole('button', { name: 'خروج', exact: true }).click();
    await page.getByRole('heading', { name: 'ورود به بنیاد' }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await app?.close();
    await db.close();
  }
});
