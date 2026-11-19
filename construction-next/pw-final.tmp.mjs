import { chromium } from 'playwright-core';
const B = process.env.BASE ?? 'http://127.0.0.1:4336';
const b = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 950 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
page.on('response', (r) => r.status() >= 400 && !r.url().includes('/nope') && errs.push(`${r.status()} ${r.url()}`));
await page.goto(B + '/', { waitUntil: 'networkidle' });
if (await page.locator('form input[autocomplete="username"]').count()) {
  await page.evaluate(() => fetch('/api/demo', { method: 'POST', headers: { 'x-bonyaad-request': '1' } }));
  await page.reload({ waitUntil: 'networkidle' });
}
await page.waitForSelector('.hero-actions');
// 1. dashboard guide + figures on one request
const calls = [];
page.on('request', (r) => r.url().includes('/api/') && calls.push(r.url().replace(B, '')));
await page.goto(B + '/', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
console.log('dashboard api calls:', calls.filter((u) => !u.includes('license')));
await page.screenshot({ path: '/tmp/final-dashboard.png' });
// 2. a form with a reference picker: how many lookup calls?
calls.length = 0;
await page.goto(B + '/m/expenses?new=1', { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
console.log('new expense form lookups:', calls.filter((u) => u.includes('lookup')));
console.log('form lookups total:', calls.filter((u) => u.includes('lookup')).length);
await page.screenshot({ path: '/tmp/final-form.png' });
// 3. totals strip appears without a second request
calls.length = 0;
await page.goto(B + '/m/expenses', { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
console.log('expenses page calls:', calls.filter((u) => u.includes('/api/data') || u.includes('/api/totals')));
console.log('totals strip:', (await page.locator('.list-totals').innerText()).replace(/\n/g, ' | '));
// 4. paging
await page.screenshot({ path: '/tmp/final-expenses.png' });
// 5. audit in English with 12-hour clock and UTC
await page.evaluate(() => localStorage.setItem('bonyaad_prefs_v1', JSON.stringify({ lang: 'en', theme: 'dark', digits: 'latin', dates: 'gregorian', clock: 12, timezone: 'UTC' })));
await page.goto(B + '/audit', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
console.log('audit en rows:', await page.$$eval('tbody tr', (t) => t.slice(0, 2).map((r) => [...r.querySelectorAll('td')].slice(0, 4).map((c) => c.innerText.trim()))));
await page.screenshot({ path: '/tmp/final-audit-en.png' });
console.log('errors:', errs.length ? errs.slice(0, 4) : 'none');
await b.close();
