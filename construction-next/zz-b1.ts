import { harness } from './zz-h';
const h = await harness({ staff: 5, projects: 4, months: 3 });
const j = async (u: string) => (await h.send('GET', u)).json() as any;
// per-project rows of the finance model, summed, must equal the "all projects" figures
const all = await j('/api/reports/finance?project=all');
const kinds = [...new Set(all.totals.map((t: any) => t.kind + ':' + t.currency))].sort();
for (const p of all.projects) {
  const one = await j(`/api/reports/finance?project=${p.id}`);
  if (one.projects.length !== 1 || one.projects[0].id !== p.id) console.log('scope leak', p.id, one.projects.map((x: any) => x.id));
}
let bad = 0;
for (const k of kinds) {
  const [kind, currency] = k.split(':');
  const total = all.totals.filter((t: any) => t.kind === kind && t.currency === currency).reduce((n: bigint, t: any) => n + BigInt(t.total), 0n);
  let sum = 0n;
  for (const p of all.projects) {
    const one = await j(`/api/reports/finance?project=${p.id}`);
    sum += one.totals.filter((t: any) => t.kind === kind && t.currency === currency).reduce((n: bigint, t: any) => n + BigInt(t.total), 0n);
  }
  if (sum !== total) { bad++; console.log('MISMATCH', k, 'all', String(total), 'sum of projects', String(sum)); }
}
console.log('totals tie across projects:', bad === 0, 'groups checked', kinds.length);
// The dashboard header table: is any project missing from the merged list, or duplicated?
console.log('projects in merged model', all.projects.map((p: any) => p.id).join(','), 'session projects', (await j('/api/session')).projects.map((p: any) => p.id).join(','));
await h.close();
