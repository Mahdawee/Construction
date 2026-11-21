import { randomUUID } from 'node:crypto';
import { harness } from './zz-h';
const h = await harness({ staff: 4, projects: 3, months: 2 });
const j = async (u: string) => (await h.send('GET', u)).json() as any;
// 1. merged list + totals must equal the sum of the per-project lists
for (const kind of ['receipts', 'expenses', 'kahta']) {
  const all = await j(`/api/data/${kind}?project=all&limit=100`);
  let n = 0;
  for (const p of (await j('/api/session')).projects) n += (await j(`/api/data/${kind}?project=${p.id}&limit=100`)).rows.length;
  console.log(kind.padEnd(9), 'all', String(all.rows.length).padStart(3), 'sum of projects', String(n).padStart(3), all.rows.length === n ? 'tie' : 'DIFF');
}
// 2. per-project totals vs merged totals on the list endpoint
for (const kind of ['receipts', 'expenses']) {
  const all = await j(`/api/data/${kind}?project=all&limit=10&totals=1`);
  const parts = all.totals;
  let merged = 0n;
  for (const p of (await j('/api/session')).projects) {
    const one = await j(`/api/data/${kind}?project=${p.id}&limit=10&totals=1`);
    merged += one.totals.reduce((n: bigint, t: any) => n + BigInt(t.total), 0n);
  }
  const shown = parts.reduce((n: bigint, t: any) => n + BigInt(t.total), 0n);
  console.log(kind.padEnd(9), 'merged total', String(shown), 'sum of projects', String(merged), shown === merged ? 'tie' : 'DIFF');
}
// 3. editing a row opened from the merged list lands in the right project
const first = (await j('/api/data/receipts?project=all&limit=5')).rows.find((r: any) => r.project_id !== 1);
const patch = await h.send('PATCH', `/api/data/receipts/${first.id}?project=${first.project_id}`, { version: first.version, data: { ...first, description: 'zz merged edit' } });
const back = await h.send('GET', `/api/data/receipts/${first.id}?project=${first.project_id}`);
console.log('edit from merged list', patch.statusCode, 'project', first.project_id, (back.json() as any).description);
const wrong = await h.send('PATCH', `/api/data/receipts/${first.id}?project=1`, { version: first.version, data: { ...first, description: 'zz wrong' } });
console.log('same edit in the wrong project', wrong.statusCode, wrong.body.slice(0, 60));
await h.close();
