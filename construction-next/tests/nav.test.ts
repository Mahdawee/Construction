import assert from 'node:assert/strict';
import test from 'node:test';
import { canWrite, type Role } from '../shared/catalog';
import { canOpen, pages, railFor, subPageUrls } from '../src/nav';

/**
 * The rail is the promise the office reads: this is the menu, and behind each line is a page.
 *
 * Two failures are possible and both have happened. A page listed for a role that the router then
 * refuses — the reader clicks a line and is told «دسترسی ندارید», so the menu lied. And a page the
 * role may not have that is reachable by its address anyway, which is the same lie with a bookmark
 * instead of a click. `nav.ts` answers both from one list, so this test pins the list and the
 * addresses together, role by role.
 */

const roles: Role[] = ['super_admin', 'project_manager', 'viewer'];

test('the rail offers only pages the role can open, for every role', () => {
  for (const role of roles)
    for (const group of railFor(role))
      for (const [url, , label] of group.entries)
        assert.ok(canOpen(url, role), `${role} is offered ${url} (${label}) but cannot open it`);
});

test('a page no role may open is not in the rail, and a page in the rail is a real address', () => {
  for (const role of roles) {
    for (const group of railFor(role))
      for (const [url] of group.entries) {
        // Every rail line is an address `pages` knows, so the router and the menu cannot disagree.
        assert.ok(
          pages.some((p) => p.url === url),
          `${url} is in the rail but is not a page`,
        );
        assert.equal(subPageUrls.includes(url), false, `${url} is folded into Settings, not a line`);
      }
  }
});

test('the project manager has the seven things he asked for, first, in his own order', () => {
  const rail = railFor('project_manager');
  // «ثبت» is a folder holding the sections he records in; the other six are single pages. Those
  // seven come first, in his own order; the rest of his project follows them.
  assert.deepEqual(
    rail.slice(0, 7).map((g) => g.id),
    ['register', 'receipts', 'expenses', 'cashbook', 'reports', 'settlements', 'revenue'],
  );
  // The register folder holds the five sections that have a page today. «کرایه» is a section the
  // office is still defining, so it is deliberately absent rather than pointed at a guess.
  assert.deepEqual(
    rail[0]!.entries.map(([url]) => url),
    ['/m/employees', '/m/machinery', '/m/advances', '/m/contracts', '/m/sarafi'],
  );
});

test('a project manager runs the whole project, and only the installation is not his', () => {
  // Everything that belongs to a project: the documents, the people, the machines, the currency desk,
  // and the two desks of the site — the company card he prints and the project list he works in.
  for (const url of [
    '/m/receipts',
    '/m/expenses',
    '/m/advances',
    '/m/settlements',
    '/m/revenue',
    '/m/exchange',
    '/m/contracts',
    '/m/machinery',
    '/m/logbook',
    '/m/employees',
    '/attendance',
    '/m/leaves',
    '/m/payroll',
    '/m/company',
    '/m/projects',
    '/m/categories',
    '/m/sarafi',
    '/cashbook',
  ])
    assert.ok(canOpen(url, 'project_manager'), `${url} is part of running the project`);
  // What is not his: the users of the installation, and the log that rewinds it.
  for (const url of ['/users', '/audit'])
    assert.equal(canOpen(url, 'project_manager'), false, `${url} is the installation's, not a site's`);
});

test('«ناظر» reads the money and the lists, and gets no personnel file', () => {
  // What a chairman opens: the dashboard, the reports, the documents, the contracts and machines.
  for (const url of [
    '/',
    '/reports',
    '/m/receipts',
    '/m/expenses',
    '/m/advances',
    '/m/settlements',
    '/m/revenue',
    '/m/exchange',
    '/m/contracts',
    '/m/machinery',
    '/m/logbook',
    '/cashbook',
    '/profile',
    '/settings',
  ])
    assert.ok(canOpen(url, 'viewer'), `${url} is a reading page`);
  // And what he does not: the workers' files and the site's own settings.
  for (const url of [
    '/m/employees',
    '/attendance',
    '/m/leaves',
    '/m/payroll',
    '/m/company',
    '/m/projects',
    '/m/categories',
    '/m/sarafi',
    '/users',
    '/audit',
  ])
    assert.equal(canOpen(url, 'viewer'), false, `${url} is not the supervisor's page`);
  // The rail agrees: no «پرسونل» and no office desk in it.
  const rail = railFor('viewer');
  assert.equal(
    rail.some((g) => g.id === 'people'),
    false,
  );
  for (const group of rail)
    for (const [url] of group.entries)
      assert.equal(
        ['/m/employees', '/attendance', '/m/leaves', '/m/payroll', '/m/company'].includes(url),
        false,
      );
});

test('every role keeps the pages it shares: the dashboard, the reports and the day book', () => {
  for (const role of roles) {
    for (const url of ['/', '/reports', '/profile', '/settings', '/license'])
      assert.ok(canOpen(url, role), `${role} must still open ${url}`);
  }
  // The day book is a reading of the ledger, so every role that reads the books may open it: it is a
  // line in the manager's rail and a tab of the reports for everyone else.
  for (const role of roles) assert.ok(canOpen('/cashbook', role), `${role} may read the day book`);
});

test('the super admin keeps every page, including the installation', () => {
  for (const p of pages) assert.ok(canOpen(p.url, 'super_admin'), `${p.url} is the admin's`);
});

test('an address no page claims opens for nobody, and writing stays with the roles that write', () => {
  for (const role of roles) assert.equal(canOpen('/m/unknown', role), false);
  assert.equal(canOpen('/m/kahta', 'super_admin'), false, 'the parties page is gone');
  assert.equal(canOpen('/m/customers', 'super_admin'), false, 'the buyers page is gone');
  // The rail decides what is shown; the server decides who writes. They must agree on these.
  assert.equal(canWrite('project_manager'), true);
  assert.equal(canWrite('super_admin'), true);
  assert.equal(canWrite('viewer'), false);
});
