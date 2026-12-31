import assert from 'node:assert/strict';
import test from 'node:test';
import { canWrite, type Role } from '../shared/catalog';
import { canOpen, homeFor, pages, railFor, subPageUrls } from '../src/nav';
import { fa, ps, en } from '../src/i18n/messages';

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

test('every line of the rail has a name in all three languages', () => {
  // This is the bug that opened the ticket: `/m/contracts` had no title key, so `titles['/m/contracts']`
  // reached the translator as `undefined`, the translator threw while React was drawing the rail, and
  // the office saw a white page. A menu line without a name is a broken build, and it is cheap to
  // say so here instead of in the browser.
  for (const role of roles)
    for (const group of railFor(role)) {
      assert.ok(group.label, `${role}: a rail group has no label key`);
      for (const language of [fa, ps, en])
        assert.equal(
          typeof language[group.label],
          'string',
          `${role}: group ${group.id} has no label in one language`,
        );
      for (const [url, , label, Icon] of group.entries) {
        assert.ok(
          url && label && Icon,
          `${role}: the line for ${url} is missing its address, name or icon`,
        );
        for (const language of [fa, ps, en])
          assert.equal(
            typeof language[label],
            'string',
            `${role}: ${url} (${label}) has no name in one language`,
          );
      }
    }
});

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

test('the project manager has the six things he asked for, first, in his own order', () => {
  const rail = railFor('project_manager');
  // No dashboard for him: the office asked that the manager's rail open at «ثبت» — the folder
  // holding the sections he records in — and after it the five single pages. That is his own order;
  // the rest of his project follows them. `/` is a redirect to the first of those pages (`homeFor`).
  // «اجراأت و جمع» was one of those lines and is set aside for now, like «معاشات».
  assert.deepEqual(
    rail.slice(0, 6).map((g) => g.id),
    ['register', 'receipts', 'expenses', 'cashbook', 'reports', 'revenue'],
  );
  assert.equal(
    rail.some((g) => g.id === 'home'),
    false,
    'the manager has no dashboard line',
  );
  assert.equal(canOpen('/', 'project_manager'), false, 'the dashboard is not his page');
  assert.equal(homeFor('project_manager'), '/m/receipts', 'he lands on the first page he records at');
  assert.equal(homeFor('super_admin'), '/');
  assert.equal(homeFor('viewer'), '/');
  // The register folder holds the sections that have a page today, and «حساب‌ها» leads them: it is
  // where every party those sections make becomes a balance; «کارمندان» sits beside it because the
  // people are the same parties, described; and «معاشات» closes them because a wage is paid to one of
  // those parties. «کرایه» is a section the office deliberately does not have, so it is absent rather
  // than pointed at a guess. «صرافی» left the folder: the currency houses are the head office's.
  assert.deepEqual(
    rail[0]!.entries.map(([url]) => url),
    ['/m/accounts', '/m/employees', '/m/machinery', '/m/contracts', '/m/settlement'],
  );
  // No page is offered twice in one rail: the office reported the same page twice once, and a menu
  // with two doors to one room is a menu that makes the reader choose at random.
  const seen = rail.flatMap((g) => g.entries.map(([url]) => url));
  assert.equal(new Set(seen).size, seen.length, 'no page is offered twice in one rail');
  // A rail that opens quiet: only «ثبت» and the four areas below the seven are folders, and a
  // single page is never a folder of one. What is left is a menu that reads at a glance instead of
  // eighteen lines to scroll.
  assert.ok(
    rail.slice(1, 6).every((g) => g.entries.length === 1),
    'each of the five daily pages is a line of its own',
  );
  assert.equal(
    rail.filter((g) => g.entries.length > 1).length,
    2,
    'the register folder and the one quiet area',
  );
  // And a rail for every other role keeps the same promise.
  for (const role of roles) {
    const urls = railFor(role).flatMap((g) => g.entries.map(([url]) => url));
    assert.equal(new Set(urls).size, urls.length, `${role} is offered a page twice`);
  }
});

test('a project manager runs the whole project, and only the installation is not his', () => {
  // Everything that belongs to a project: the documents, the people, the machines, the currency desk,
  // and the two desks of the site — the company card he prints and the project list he works in.
  for (const url of [
    '/m/receipts',
    '/m/expenses',
    '/m/revenue',
    '/m/contracts',
    '/m/machinery',
    '/m/accounts',
    // The people are the project's, and their file is the page the wage is recorded from.
    '/m/employees',
    // «تصفیه‌حساب» replaced the payslips for now: a party's money is settled on its own sheet.
    '/m/settlement',
    '/m/categories',
    '/cashbook',
  ])
    assert.ok(canOpen(url, 'project_manager'), `${url} is part of running the project`);
  // The wage section and «اجراأت و جمع» are set aside for now — neither the manager nor any role is
  // offered them, and a bookmarked address answers «چنین صفحه‌ای نیست».
  assert.equal(canOpen('/m/payroll', 'project_manager'), false, 'the payslips are hidden');
  assert.equal(canOpen('/m/credits', 'project_manager'), false, 'the credit book is hidden');
  // What is not his: the users of the installation, the log that rewinds it, and the head office's
  // own desks. «مشخصات شرکت» is the letterhead the office prints, «پروژه‌ها» is the list of the
  // office's sites, «صرافی» is the house the office deals through and «تبدیل ارز» and «لاگ‌بوک» are
  // the currency desk and the machines' own day book — the office asked for a manager who is not
  // shown them, and what he has instead is his own book: «حساب‌ها» and «کارمندان».
  for (const url of [
    '/users',
    '/audit',
    '/m/company',
    '/m/projects',
    '/m/sarafi',
    '/m/exchange',
    '/m/logbook',
    '/m/advances',
    '/m/settlements',
  ])
    assert.equal(canOpen(url, 'project_manager'), false, `${url} is the office's, not a site's`);
  // And the rail agrees: no line he may not open, and no folder left empty by the four that went.
  for (const group of railFor('project_manager'))
    for (const [url] of group.entries)
      assert.equal(
        ['/m/company', '/m/projects', '/m/sarafi', '/m/exchange', '/m/logbook'].includes(url),
        false,
        `${url} is not the manager's line`,
      );
});

test('«ناظر» reads the money and the lists, and gets no page that writes', () => {
  // What a chairman opens: the dashboard, the reports, the documents, the contracts and machines.
  for (const url of [
    '/',
    '/reports',
    '/m/receipts',
    '/m/expenses',
    '/m/revenue',
    '/m/contracts',
    '/m/machinery',
    // The accounts book is money: the chairman reads a party's balance, its movements and its
    // transactions, and prints or downloads the statement. He writes nothing in it — and the same
    // goes for the statement on its own page (/m/accounts/7) and for the people's file.
    '/m/accounts',
    '/m/accounts/7',
    '/m/employees',
    '/cashbook',
    '/profile',
    '/settings',
  ])
    assert.ok(canOpen(url, 'viewer'), `${url} is a reading page`);
  // And what he does not: the wage documents and the site's own settings.
  for (const url of [
    '/m/payroll',
    '/m/company',
    '/m/projects',
    '/m/categories',
    '/m/sarafi',
    '/m/exchange',
    '/m/logbook',
    '/m/advances',
    '/m/settlements',
    '/users',
    '/audit',
    // An address under a page he *may* read is still only what that page says: a statement of one
    // account is his, a made-up sub-address is nobody's.
    '/m/accounts/7/extra',
    '/m/payroll/7',
  ])
    assert.equal(canOpen(url, 'viewer'), false, `${url} is not the supervisor's page`);
  // The rail agrees: the accounts book is in it, the wage documents and the office's desks are not.
  const rail = railFor('viewer');
  assert.ok(
    rail.some((g) => g.entries.some(([url]) => url === '/m/accounts')),
    'the supervisor is offered the accounts book',
  );
  for (const group of rail)
    for (const [url] of group.entries)
      assert.equal(
        ['/m/payroll', '/m/company', '/m/projects', '/m/categories'].includes(url),
        false,
        `${url} is not the supervisor's line`,
      );
});

test('every role keeps the pages it shares: the reports and the day book', () => {
  // The dashboard is the office's reading page: the super admin and «ناظر» open it, and the project
  // manager does not (his `/` redirects — see `homeFor`).
  for (const role of roles) {
    const shared =
      role === 'project_manager'
        ? ['/reports', '/profile', '/settings', '/license']
        : ['/', '/reports', '/profile', '/settings', '/license'];
    for (const url of shared) assert.ok(canOpen(url, role), `${role} must still open ${url}`);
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
  // «کارمندان» is back as the *form* of a worker, not as the attendance ledger it used to feed.
  assert.equal(canOpen('/m/employees', 'super_admin'), true, 'the personnel form is a page');
  assert.equal(canOpen('/m/attendance', 'super_admin'), false, 'no attendance grid');
  assert.equal(canOpen('/attendance', 'super_admin'), false, 'the attendance grid is gone');
  assert.equal(canOpen('/m/leaves', 'super_admin'), false, 'the leaves are gone');
  assert.equal(canOpen('/m/customers', 'super_admin'), false, 'the buyers page is gone');
  // The rail decides what is shown; the server decides who writes. They must agree on these.
  assert.equal(canWrite('project_manager'), true);
  assert.equal(canWrite('super_admin'), true);
  assert.equal(canWrite('viewer'), false);
});
