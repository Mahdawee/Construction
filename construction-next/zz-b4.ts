import { harness } from './zz-h';
const h = await harness({ staff: 4, projects: 3, months: 2 });
const j = async (u: string) => (await h.send('GET', u)).json() as any;
// A pending expense that lives in project 3, while the header project is 1.
const rows = (await j('/api/data/expenses?project=all&limit=100&status=pending')).rows.filter((r: any) => r.project_id !== 1);
const row = rows[0];
console.log('row', row.id, 'project', row.project_id, 'version', row.version);
// What the review dialog posts (it passes the header project, not the row's)
const wrong = await h.send('POST', `/api/expenses/${row.id}/review?project=1`, { status: 'approved', note: '', version: row.version });
console.log('review with header project', wrong.statusCode, wrong.body.slice(0, 70));
const right = await h.send('POST', `/api/expenses/${row.id}/review?project=${row.project_id}`, { status: 'approved', note: '', version: row.version });
console.log('review with row project   ', right.statusCode, right.body.slice(0, 70));
// Archive, same shape
const r2 = (await j('/api/data/receipts?project=all&limit=50')).rows.find((r: any) => r.project_id !== 1);
const a1 = await h.send('DELETE', `/api/data/receipts/${r2.id}?project=1`, { version: r2.version });
console.log('archive with header project', a1.statusCode, a1.body.slice(0, 70));
const a2 = await h.send('DELETE', `/api/data/receipts/${r2.id}?project=${r2.project_id}`, { version: r2.version });
console.log('archive with row project   ', a2.statusCode, a2.body.slice(0, 70));
// Creating a new document from a merged list
const created = await h.send('POST', '/api/data/receipts?project=1', { requestId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', data: { entry_date: '2026-05-01', sender: 's', receiver: 'r', amount: '1000', currency: 'AFN', account_id: 1, sarafi_id: 1 } });
console.log('create (header project 1)', created.statusCode);
const which = await h.db.query<any>('SELECT project_id FROM receipts WHERE id=$1', [(created.json() as any).id]);
console.log('landed in project', which[0]?.project_id);
await h.close();
