import { harness } from './zz-h';
const h = await harness({ staff: 4, projects: 3, months: 2 });
const j = async (u: string) => (await h.send('GET', u)).json() as any;
const all = await j('/api/overview?project=all');
const one = await j('/api/overview?project=1');
console.log('pending all', all.pending, 'pending p1', one.pending, 'p2', (await j('/api/overview?project=2')).pending);
// What the merged list a metric link opens shows, vs the metric itself
const merged = await j('/api/data/receipts?project=all&limit=10&totals=1');
const single = await j('/api/data/receipts?project=1&limit=10&totals=1');
console.log('metric (all)  ', merged.totals.map((t: any) => t.currency + ':' + t.total).join(' '));
console.log('link /m/receipts opens (project 1)', single.totals.map((t: any) => t.currency + ':' + t.total).join(' '));
console.log('reports finance project=all ok?', (await h.send('GET', '/api/reports/finance?project=all')).statusCode);
await h.close();
