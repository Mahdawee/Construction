import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../server/app';
import { openDb, migrate } from '../server/db';
import { initialize } from '../server/seed';

// A cold page used to cost several sequential requests for one screen (the listing plus its
// totals, the dashboard plus the setup guide, a lookup plus the row it already held). These are
// the request counts the browser really makes now; the point is that none of them creeps back.
test('a page load does not need more than one request per screen', { timeout: 60_000 }, async () => {
  const db = await openDb({ path: 'memory://' });
  await migrate(db);
  await initialize(db, true);
  const app = await buildApp(db, { demo: true });
  const calls: string[] = [];
  app.addHook('onRequest', async (req) => {
    if (req.url.startsWith('/api/')) calls.push(req.url.split('?')[0]);
  });
  try {
    const login = await app.inject({
      method: 'POST',
      url: '/api/demo',
      headers: { 'x-bonyaad-request': '1' },
    });
    const cookie = login.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const session = await (
      await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } })
    ).json();
    const project = session.projects[0].id;

    const counts = async (paths: string[]) => {
      calls.length = 0;
      for (const path of paths) {
        const r = await app.inject({ method: 'GET', url: path, headers: { cookie } });
        assert.equal(r.statusCode, 200, `${path} ${r.body.slice(0, 200)}`);
      }
      return calls.length;
    };

    // The dashboard: figures and the first-run guide in one reply.
    assert.equal(await counts([`/api/overview?project=all&currency=AFN&setup=all`]), 1);
    // A listing: the page and its currency totals in one reply.
    assert.equal(await counts([`/api/data/receipts?project=${project}&totals=1`]), 1);
    // A reference picker: the search list and the chosen row in one reply.
    assert.equal(await counts([`/api/lookup/accounts?project=${project}&selected=1`]), 1);
  } finally {
    await app.close();
    await db.close();
  }
});
