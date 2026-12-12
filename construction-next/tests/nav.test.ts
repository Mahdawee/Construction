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

const roles: Role[] = ['super_admin', 'project_manager', 'accountant', 'viewer'];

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

test('the project manager has exactly the seven things he asked for', () => {
  const rail = railFor('project_manager');
  // «ثبت» is a folder holding the sections he records in; the other six are single pages. Seven
  // lines, in his own order.
  assert.deepEqual(
    rail.map((g) => g.id),
    ['register', 'receipts', 'expenses', 'cashbook', 'reports', 'settlements', 'revenue'],
  );
  // The register folder holds the five sections that have a page today. «کرایه» is a section the
  // office is still defining, so it is deliberately absent rather than pointed at a guess.
  assert.deepEqual(
    rail[0]!.entries.map(([url]) => url),
    ['/m/employees', '/m/machinery', '/m/advances', '/m/contracts', '/m/sarafi'],
  );
});

test('the pages a project manager must not have do not exist for him', () => {
  for (const url of ['/m/company', '/m/projects', '/m/categories', '/users', '/audit'])
    assert.equal(canOpen(url, 'project_manager'), false, `${url} must not open for a manager`);
  // And the books he is not the keeper of: attendance, leaves, payroll, the logbook, exchange.
  for (const url of ['/attendance', '/m/leaves', '/m/payroll', '/m/logbook', '/m/exchange'])
    assert.equal(canOpen(url, 'project_manager'), false, `${url} is not a manager's page`);
  // The housekeeping pages belong to the administrator alone.
  for (const url of ['/m/company', '/m/projects', '/m/categories', '/m/sarafi', '/users', '/audit'])
    assert.equal(canOpen(url, 'accountant'), false, `${url} must not open for an accountant`);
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

test('an address no page claims opens for nobody, and writing stays with the roles that write', () => {
  for (const role of roles) assert.equal(canOpen('/m/unknown', role), false);
  assert.equal(canOpen('/m/kahta', 'super_admin'), false, 'the parties page is gone');
  assert.equal(canOpen('/m/customers', 'super_admin'), false, 'the buyers page is gone');
  // The rail decides what is shown; the server decides who writes. They must agree on these.
  assert.equal(canWrite('project_manager'), true);
  assert.equal(canWrite('accountant'), true);
  assert.equal(canWrite('viewer'), false);
});
