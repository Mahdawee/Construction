import { harness } from './zz-h';
const h = await harness({ staff: 4, projects: 3, months: 6 });
const j = async (u: string) => (await h.send('GET', u)).json() as any;
const sum = (rows: any[], kind: string) => rows.filter((r) => r.kind === kind && r.currency === 'AFN').reduce((n, r) => n + BigInt(r.total), 0n);
const all = await j('/api/reports/finance?project=all');
console.log('merged projects', all.projects.map((p: any) => p.id).join(','));
console.log('merged receipt', String(sum(all.totals, 'receipt')), 'expense', String(sum(all.totals, 'expense')));
let r = 0n, e = 0n;
for (const p of all.projects) {
  const one = await j(`/api/reports/finance?project=${p.id}`);
  r += sum(one.totals, 'receipt'); e += sum(one.totals, 'expense');
  console.log(' p' + p.id, 'receipt', String(sum(one.totals, 'receipt')), 'expense', String(sum(one.totals, 'expense')));
}
console.log('sum receipt', String(r), 'sum expense', String(e), r === sum(all.totals, 'receipt') ? 'TIE' : 'MISMATCH');
// raw table totals, straight from the database
console.log('db receipts', await h.db.query<any>(`SELECT project_id, SUM(amount)::text s FROM receipts WHERE archived_at IS NULL GROUP BY project_id ORDER BY project_id`));
await h.close();
