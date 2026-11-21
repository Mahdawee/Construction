import { harness } from './zz-h';
const h = await harness({ staff: 4, projects: 3, months: 2 });
// In a merged list the page still holds the header project in `project`: what does a create do?
const header = 1, mergedRowProject = 3;
const before = await h.db.query<any>('SELECT count(*)::int n FROM receipts WHERE project_id=$1', [header]);
const r = await h.send('POST', '/api/import/receipts', { project: header, file: 'x' });
console.log('import with header project', r.statusCode);
console.log('receipts in header project', before[0].n);
// payroll generate in a merged list would bill the header project
const gen = await h.send('POST', '/api/payroll/generate?project=' + header, { month: '2026-05-01'.slice(0, 7) });
console.log('payroll for header project only', gen.statusCode, gen.body.slice(0, 60));
console.log('payroll rows per project', await h.db.query<any>('SELECT project_id, count(*)::int n FROM payroll GROUP BY project_id ORDER BY project_id'));
await h.close();
