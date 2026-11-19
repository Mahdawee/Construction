import { chromium } from 'playwright-core';
const B = process.env.BASE ?? 'http://127.0.0.1:4336';
const b = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox'] });
const page = await (await b.newContext({ viewport: { width: 1440, height: 950 } })).newPage();
await page.goto(B + '/', { waitUntil: 'networkidle' });
if (await page.locator('form input[autocomplete="username"]').count()) {
  await page.evaluate(() => fetch('/api/demo', { method: 'POST', headers: { 'x-bonyaad-request': '1' } }));
  await page.reload({ waitUntil: 'networkidle' });
}
await page.waitForSelector('.guide');
const g = page.locator('.guide');
console.log('guide text:', JSON.stringify(await g.innerText()));
const box = await g.boundingBox();
await page.screenshot({ path: '/tmp/guide.png', clip: box });
for (const lang of ['en', 'ps']) {
  await page.evaluate((lang) => {
    const p = JSON.parse(localStorage.getItem('bonyaad_prefs_v1') || '{}');
    localStorage.setItem('bonyaad_prefs_v1', JSON.stringify({ ...p, lang, dates: lang === 'en' ? 'gregorian' : 'jalali' }));
  }, lang);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.guide');
  const gg = page.locator('.guide');
  console.log(lang, 'guide:', JSON.stringify(await gg.innerText()), 'overflow?', await gg.evaluate((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1));
  await page.screenshot({ path: `/tmp/guide-${lang}.png`, clip: await gg.boundingBox() });
}
await b.close();
