import { chromium } from 'playwright-core';
import { buildApp } from './server/app.ts';
import { openDb, migrate } from './server/db.ts';
import { initialize } from './server/seed.ts';
const db = await openDb({ path: 'memory://' });
await migrate(db); await initialize(db, true);
const app = await buildApp(db, { demo: true });
const o = await app.listen({ port: 0, host: '0.0.0.0' });
const b = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(String(e).slice(0, 120)));
p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errs.push(m.text().slice(0, 80)); });
await p.goto(o); await p.getByRole('heading').first().waitFor(); await p.waitForTimeout(3000);
// an empty project, then every screen against it
const pid = await p.evaluate(async () => {
  const H = { 'content-type': 'application/json', 'x-bonyaad-request': '1' };
  const r = await fetch('/api/data/projects', { method: 'POST', headers: H, body: JSON.stringify({ data: { name: 'پروژهٔ تهی', code: 'EMPTY-1', status: 'active' } }) });
  return (await r.json()).id;
});
console.log('empty project', pid);
const routes = ['/', '/m/receipts', '/m/kahta', '/m/contracts', '/m/machinery', '/m/payroll', '/attendance', '/reports?tab=fuel', '/reports?tab=ledger', '/m/logbook'];
const bad = [];
for (const r of routes) {
  errs.length = 0;
  await p.goto(o + r); await p.waitForTimeout(1600);
  await p.evaluate(async (id) => {
    const sel = document.querySelector('.project-picker button, .project-picker select, .select-button');
    if (sel) sel.click();
  }, pid).catch(() => {});
  await p.waitForTimeout(900);
  const opt = p.getByRole('option').filter({ hasText: 'پروژهٔ تهی' }).or(p.getByRole('menuitemradio').filter({ hasText: 'پروژهٔ تهی' }));
  await opt.first().click({ timeout: 4000 }).catch(() => {});
  await p.waitForTimeout(1600);
  const info = await p.evaluate(() => ({
    over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    text: document.body.innerText,
  }));
  for (const marker of ['undefined', 'NaN', 'Invalid Date', '[object Object]'])
    if (info.text.includes(marker)) bad.push([r, marker]);
  if (info.over > 1) bad.push([r, 'over ' + info.over]);
  if (errs.length) bad.push([r, errs[0]]);
}
console.log('EMPTY-PROJECT FLAGS', bad.length, JSON.stringify(bad.slice(0, 6)));
await b.close(); await app.close(); await db.close();
