import { harness } from './zz-h';
const h = await harness({ staff: 3, projects: 1, months: 3 });
const j = async (u: string) => (await h.send('GET', u)).json() as any;
// One project, then add a second project through the API (as the office would).
const before = await j('/api/reports/finance?project=all');
console.log('1 project merged', before.totals.filter((t: any) => t.kind === 'receipt').map((t: any) => t.total));
const p2 = await h.send('POST', '/api/data/projects', { data: { name: 'zz second', code: 'ZZ-2' } });
console.log('created project', p2.statusCode, p2.body.slice(0, 60));
const after = await j('/api/reports/finance?project=all');
console.log('2 projects merged projects', after.projects.map((p: any) => p.id).join(','));
console.log('2 projects merged receipts', after.totals.filter((t: any) => t.kind === 'receipt').map((t: any) => t.total));
console.log('session projects', (await j('/api/session')).projects.map((p: any) => p.id).join(','));
await h.close();
