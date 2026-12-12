import {
  BookOpen,
  Building2,
  CalendarCheck,
  ChartNoAxesCombined,
  ClipboardCheck,
  ClipboardList,
  Coins,
  Construction,
  FileText,
  FolderKanban,
  History,
  Landmark,
  LayoutGrid,
  Receipt,
  Repeat,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '../shared/catalog';
import type { Key } from './i18n/messages';

/**
 * The workspace's map: every page the programme has, who may open it, and where it sits in the rail.
 *
 * This is the *only* list of that kind. The rail draws its sections from it and the router asks it
 * before rendering a route, so a page cannot be missing from the menu and still open by its address,
 * nor be listed and then refuse the reader. Before this file the two disagreed: the rail hid the
 * housekeeping pages from a project manager, but typing `/m/company` still rendered a card whose
 * whole content was «دسترسی ندارید» — a page that existed only to say it was not for you.
 *
 * `audience` is the answer to «who may open it», and it is deliberately coarse: it names the roles a
 * page is *for*, not the rows inside it. The server still checks every request (`scope: 'admin'` in
 * the catalogue, `admin()` on the route); this list only decides what the office is offered.
 */

/** A rail entry: address, icon, and the message key that names it. */
export type NavItem = [string, string, Key, LucideIcon];

/**
 * - `everyone` — every signed-in role. A viewer opens the same lists and prints the same sheets; the
 *   forms simply are not offered, and the server refuses a write from that role.
 * - `admin` — the housekeeping pages: company, projects, categories, sarafi, users, the activity log.
 *   These are the administrator's alone, and a project manager is not shown them at all.
 * - `office` — the books of the project: receipts, expenses, revenue, exchange, the people and the
 *   machines. This is the supervisor's day.
 * - `manager` — the project manager's own seven. He is not an administrator: the company card, the
 *   project list, the categories, the users and the activity log are not his pages, and he is not
 *   shown a page he would then be refused. Nor is he the accountant, who keeps the books.
 *
 * There is deliberately no middle case of «can open but every action is refused»: that is the shape
 * of the bug this file was written to fix.
 */
export type Audience = 'everyone' | 'admin' | 'office' | 'manager';

/** Which audiences each role belongs to. A role may be in several. */
const roleAudiences: Record<Role, Audience[]> = {
  super_admin: ['everyone', 'admin'],
  project_manager: ['everyone', 'manager'],
  accountant: ['everyone', 'office'],
  viewer: ['everyone', 'office'],
};

export interface Page {
  /** The route, exactly as the rail links it and the router matches it. */
  url: string;
  /** The module key under `/m/:kind`, when the page is a record list. */
  kind?: string;
  audience: Audience;
  /** Which rail group holds it. Pages that live inside Settings are marked in `subPages`. */
  group: string;
}

const page = (url: string, audience: Audience, group: string, kind?: string): Page => ({
  url,
  audience,
  group,
  kind,
});

/**
 * Every page, in the order the rail reads them: what happened, where the money is, what the site
 * does, who works, and — last — the housekeeping.
 */
export const pages: Page[] = [
  page('/', 'everyone', 'work'),
  page('/reports', 'everyone', 'work'),
  // The day book is a reading of the ledger, open to every role that may read the books; it is a
  // line of the manager's rail and a tab of the reports for everyone else.
  page('/cashbook', 'everyone', 'work'),
  page('/m/receipts', 'office', 'money', 'receipts'),
  page('/m/receipts', 'manager', 'work', 'receipts'),
  page('/m/expenses', 'office', 'money', 'expenses'),
  page('/m/expenses', 'manager', 'work', 'expenses'),
  page('/m/advances', 'office', 'money', 'advances'),
  page('/m/advances', 'manager', 'register', 'advances'),
  page('/m/settlements', 'office', 'money', 'settlements'),
  page('/m/revenue', 'office', 'money', 'revenue'),
  page('/m/revenue', 'manager', 'work', 'revenue'),
  page('/m/exchange', 'office', 'money', 'exchange'),
  page('/m/machinery', 'office', 'site', 'machinery'),
  page('/m/machinery', 'manager', 'register', 'machinery'),
  page('/m/logbook', 'office', 'site', 'logbook'),
  page('/m/employees', 'office', 'people', 'employees'),
  page('/m/employees', 'manager', 'register', 'employees'),
  page('/attendance', 'office', 'people'),
  page('/m/leaves', 'office', 'people', 'leaves'),
  page('/m/payroll', 'office', 'people', 'payroll'),
  // The settlement page is where a manager pays the people on his project, so it is his page as
  // well as the office's.
  page('/m/settlements', 'manager', 'work', 'settlements'),
  // The manager records the contract parties and the houses the money goes through, so both pages
  // are his as well — and a page he may open but is not shown would be the same lie in reverse.
  page('/m/contracts', 'office', 'site', 'contracts'),
  page('/m/contracts', 'manager', 'register', 'contracts'),
  page('/profile', 'everyone', 'admin'),
  page('/settings', 'everyone', 'admin'),
  // A licence is a fact about the installation every role may read: it says when the office must
  // renew, which is not a secret from the person doing the work.
  page('/license', 'everyone', 'admin'),
  page('/m/company', 'admin', 'admin', 'company'),
  page('/m/projects', 'admin', 'admin', 'projects'),
  page('/m/categories', 'admin', 'admin', 'categories'),
  page('/m/sarafi', 'admin', 'admin', 'sarafi'),
  page('/m/sarafi', 'manager', 'register', 'sarafi'),
  page('/users', 'admin', 'admin'),
  page('/audit', 'admin', 'admin'),
];

/** Pages that live *inside* Settings rather than as their own line in the rail. */
export const subPageUrls = ['/profile', '/m/company', '/m/projects', '/m/categories', '/users', '/audit'];
/**
 * Pages that are a line of their own in one role's rail but folded into Settings for another. The
 * sarafi list is the administrator's housekeeping and the project manager's register at once, so it
 * cannot simply be «always folded».
 */
const foldedFor = (url: string, role: Role) => url === '/m/sarafi' && role !== 'project_manager';

/** Every audience the pages at this address ask for; empty when the address is not a page at all. */
export function audiencesOf(url: string): Audience[] {
  return pages.filter((p) => p.url === url).map((p) => p.audience);
}

/** May this role open this page? A page is open when the role is in *one* of its audiences. An
 *  address no page claims is «no»: an unknown route is not a page this role may see. */
export function canOpen(url: string, role: Role): boolean {
  const wanted = audiencesOf(url);
  if (!wanted.length) return false;
  const mine = roleAudiences[role] ?? [];
  return wanted.some((a) => mine.includes(a));
}

/**
 * May this role *see* this page in the rail? Same answer as `canOpen`, minus the pages that are
 * folded into Settings — the rail draws those under their own heading, not as a line of their own.
 */
export const canSee = canOpen;

/** The rail's sections. `hint` is what the section holds, shown when the group is collapsed. */
export interface NavGroup {
  id: string;
  label: Key;
  icon: LucideIcon;
  entries: NavItem[];
}

/** The housekeeping pages drawn under the Settings group's own heading. */
export const adminExtra: NavItem[] = [
  ['/m/company', 'nav.company', 'nav.company', Building2],
  ['/m/categories', 'nav.categories', 'nav.categories', SlidersHorizontal],
  ['/m/projects', 'nav.projects', 'nav.projects', FolderKanban],
  ['/users', 'nav.users', 'nav.users', UserRound],
  ['/audit', 'nav.audit', 'nav.audit', History],
];

/** The icons the rail uses for a page, kept beside the page list so a new page has one place to land. */
const icons: Record<string, LucideIcon> = {
  '/': LayoutGrid,
  '/reports': ChartNoAxesCombined,
  '/cashbook': BookOpen,
  '/m/receipts': Wallet,
  '/m/expenses': Receipt,
  '/m/advances': Coins,
  '/m/settlements': ClipboardCheck,
  '/m/revenue': Coins,
  '/m/exchange': Repeat,
  '/m/machinery': Truck,
  '/m/logbook': Construction,
  '/m/employees': Users,
  '/attendance': CalendarCheck,
  '/m/leaves': ClipboardList,
  '/m/payroll': FileText,
  '/settings': Settings,
  '/license': ShieldCheck,
  '/m/sarafi': Landmark,
  '/m/company': Building2,
  '/m/projects': FolderKanban,
  '/m/categories': SlidersHorizontal,
  '/users': UserRound,
  '/audit': History,
  '/profile': UserRound,
};

/** The message key that names a page, so the rail, the breadcrumb and the tab say the same words. */
export const titles: Record<string, Key> = {
  '/': 'nav.dashboard',
  '/reports': 'nav.reports',
  '/cashbook': 'nav.cashbook',
  '/m/receipts': 'nav.receipts',
  '/m/expenses': 'nav.expenses',
  '/m/advances': 'nav.advances',
  '/m/settlements': 'nav.settlements',
  '/m/revenue': 'nav.revenue',
  '/m/exchange': 'nav.exchange',
  '/m/machinery': 'nav.machinery',
  '/m/logbook': 'nav.logbook',
  '/m/employees': 'nav.employees',
  '/attendance': 'nav.attendance',
  '/m/leaves': 'nav.leaves',
  '/m/payroll': 'nav.payroll',
  '/m/sarafi': 'nav.sarafi',
  '/m/company': 'nav.company',
  '/m/projects': 'nav.projects',
  '/m/categories': 'nav.categories',
  '/users': 'nav.users',
  '/audit': 'nav.audit',
  '/profile': 'nav.profile',
  '/settings': 'nav.appSettings',
  '/license': 'nav.license',
};

export const groupNames: Record<string, Key> = {
  work: 'nav.group.work',
  register: 'nav.group.register',
  money: 'nav.group.money',
  site: 'nav.group.site',
  people: 'nav.group.people',
  admin: 'nav.group.admin',
};

/**
 * The rail, built from `pages` and filtered by role.
 *
 * A group with nothing the reader may open is dropped, so a project manager never sees an empty
 * «مدیریت و تنظیمات» heading that unfolds onto nothing — the same promise as the pages themselves.
 */
/**
 * The project manager's six «ثبت» pages, in the order the office lists them.
 *
 * «کرایه» is deliberately absent from the mapping. The office is still deciding what that page is —
 * it is new, and it is not the machine logbook, the contract list or the machinery register under
 * another name — so it is not wired to an address here and does not appear. Pointing it at a page
 * now would be a guess printed in the menu, and a wrong guess is worse than a missing line: the
 * reader would record a hire in the wrong book and only notice at the end of the month.
 */
export const registerPages: NavItem[] = [
  ['/m/employees', 'nav.employees', 'nav.employees', Users],
  ['/m/machinery', 'nav.machinery', 'nav.machinery', Truck],
  ['/m/advances', 'nav.advances', 'nav.advances', Coins],
  ['/m/contracts', 'nav.contracts', 'nav.contracts', ClipboardCheck],
  ['/m/sarafi', 'nav.sarafi', 'nav.sarafi', Landmark],
];

/** The manager's rail, in his own order: ثبت, رسیدات, مصارف, روزنامچه, راپورها, تسویه, عواید. */
function managerRail(): NavGroup[] {
  return [
    { id: 'register', label: 'nav.group.register', icon: ClipboardList, entries: registerPages },
    ...['receipts', 'expenses', 'cashbook', 'reports', 'settlements', 'revenue'].map((id) => {
      const one: Record<string, NavGroup> = {
        receipts: {
          id: 'receipts',
          label: 'nav.receipts',
          icon: Wallet,
          entries: [_entry('/m/receipts', 'receipts', Wallet)],
        },
        expenses: {
          id: 'expenses',
          label: 'nav.expenses',
          icon: Receipt,
          entries: [_entry('/m/expenses', 'expenses', Receipt)],
        },
        cashbook: {
          id: 'cashbook',
          label: 'nav.cashbook',
          icon: BookOpen,
          entries: [['/cashbook', 'nav.cashbook', 'nav.cashbook', BookOpen]],
        },
        reports: {
          id: 'reports',
          label: 'nav.reports',
          icon: ChartNoAxesCombined,
          entries: [_entry('/reports', 'reports', ChartNoAxesCombined)],
        },
        settlements: {
          id: 'settlements',
          label: 'nav.settlements',
          icon: ClipboardCheck,
          entries: [_entry('/m/settlements', 'settlements', ClipboardCheck)],
        },
        revenue: {
          id: 'revenue',
          label: 'nav.revenue',
          icon: Coins,
          entries: [_entry('/m/revenue', 'revenue', Coins)],
        },
      };
      return one[id]!;
    }),
  ];
}
const _entry = (url: string, key: string, Icon: LucideIcon): NavItem => [
  url,
  url,
  `nav.${key}` as Key,
  Icon,
];

/**
 * The rail, built from `pages` and filtered by role.
 *
 * A group with nothing the reader may open is dropped, so a project manager never sees an empty
 * «مدیریت و تنظیمات» heading that unfolds onto nothing — the same promise as the pages themselves.
 *
 * The project manager's rail is not the general one with lines taken out: it is his own list, in his
 * own order, because «which seven things does a site manager open in a day» is a different question
 * from «what exists». He still passes through `canOpen` for every address, so the menu and the
 * router cannot disagree about what he may open.
 */
export function railFor(role: Role): NavGroup[] {
  const rail = role === 'project_manager' ? managerRail() : generalRail(role);
  // A role may not be offered an address it cannot open, whichever rail it came from.
  return rail
    .map((g) => ({ ...g, entries: g.entries.filter(([url]) => canOpen(url, role)) }))
    .filter((g) => g.entries.length > 0);
}

function generalRail(role: Role): NavGroup[] {
  // One line per address this role may open, in the order the page list reads them.
  const seen = new Set<string>();
  const open = pages.filter((p) => {
    // The day book is the reports page's tab; it is a rail line only for the manager, whose seven
    // lines name it directly.
    if (p.url === '/cashbook' || subPageUrls.includes(p.url) || foldedFor(p.url, role)) return false;
    if (!canOpen(p.url, role)) return false;
    if (seen.has(p.url)) return false;
    seen.add(p.url);
    return true;
  });
  const groupIcon: Record<string, LucideIcon> = {
    work: LayoutGrid,
    money: Wallet,
    site: Truck,
    people: Users,
    admin: Settings,
  };
  return ['work', 'money', 'site', 'people', 'admin']
    .map((id) => {
      const entries: NavItem[] = open
        .filter((p) => p.group === id)
        .map((p) => [p.url, p.url, titles[p.url], icons[p.url] ?? LayoutGrid]);
      return { id, label: groupNames[id], icon: groupIcon[id], entries };
    })
    .filter((g) => g.entries.length > 0 || g.id === 'admin');
}
