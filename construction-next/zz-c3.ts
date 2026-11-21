import { harness } from './zz-h';
const h = await harness({ staff: 3, projects: 2, months: 3 });
const j = async (u: string) => (await h.send('GET', u)).json() as any;
const finances = async () => {
  const all = await j('/api/reports/finance?project=all');
  return all.totals.filter((t: any) => t.kind === 'receipt' && t.currency === 'AFN').map((t: any) => `${t.project_id}=${t.total}`).join(' ');
};
console.log('baseline            ', await finances());
await h.db.query(`UPDATE expenses SET approval_status='approved' WHERE id=1`);
console.log('after approving 1   ', await finances());
const p2 = (await j('/api/session')).projects.find((p: any) => p.id !== 1);
await h.send('POST', `/api/data/receipts?project=${p2.id}`, { requestId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', data: { entry_date: '2026-05-01', sender: 's', receiver: 'r', amount: '7777777', currency: 'AFN', account_id: (await h.db.query<any>('SELECT id FROM kahta WHERE project_id=$1 LIMIT 1', [p2.id]))[0].id, sarafi_id: 1 } });
console.log('after a p2 receipt  ', await finances());
console.log('db truth            ', await h.db.query<any>(`SELECT project_id, SUM(amount)::text s FROM receipts WHERE archived_at IS NULL GROUP BY project_id ORDER BY project_id`));
await h.close();
