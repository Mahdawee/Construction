import {
  ArrowLeftRight,
  BookOpen,
  Building2,
  Calculator,
  ChartNoAxesCombined,
  ClipboardCheck,
  ClipboardList,
  Coins,
  FolderKanban,
  History,
  Landmark,
  LayoutGrid,
  Receipt,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  Truck,
  UserRound,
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
 * - `everyone` — every signed-in role: the dashboard, the reports, the profile, the settings and the
 *   licence. What a page *does* there depends on the role — a supervisor reads, a manager writes.
 * - `admin` — the super admin's own page: the users, the activity log and the last-resort repair of
 *   the ledger. The company card, the projects and the categories are **not** here any more: a
 *   project manager needs them (he names a project, he picks a category), so they are `books`.
 * - `books` — the documents of the project: the receipts, the bills, the revenue, the currency
 *   deal, the machines, the contracts, the accounts and the people. The manager writes them;
 *   «ناظر» — the owner or the chairman — reads the same lists and prints the same sheets, which is
 *   exactly what a supervisor is for.
 * - `desk` — the pages that belong to the *project*, not to a person: the company card, the project
 *   list, the expense categories, the exchange houses. A manager needs all four to run a site, and
 *   a supervisor who does not sit in the office is not given them.
 * - `people` — the accounts book and the wages: «حساب‌ها» and «معاشات». A manager writes them; a
 *   supervisor reads and prints them, because an account's balance is money.
 *
 * There is deliberately no case of «can open but every action is refused»: that is the shape of the
 * bug this file was written to fix. A «ناظر» opens a page and reads it; the buttons are not drawn,
 * and the server refuses the write — the page itself is real, which is what a chairman wants.
 */
export type Audience = 'everyone' | 'admin' | 'books' | 'desk' | 'people';

/** Which audiences each role belongs to. A role may be in several. */
const roleAudiences: Record<Role, Audience[]> = {
  super_admin: ['everyone', 'admin', 'books', 'desk', 'people'],
  project_manager: ['everyone', 'books', 'desk', 'people'],
  // The supervisor reads the money and the lists — the accounts book included, which he may print
  // and download — and nothing that writes; the office's own settings are not his, and neither is a
  // page that rewinds the ledger.
  viewer: ['everyone', 'books'],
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
  // The day book is a reading of the ledger: a line of the manager's rail, a tab of the reports for
  // everyone else. It is open to any role that may read the books — the rail decides who gets a line.
  page('/cashbook', 'everyone', 'work'),
  page('/m/receipts', 'books', 'money', 'receipts'),
  page('/m/expenses', 'books', 'money', 'expenses'),
  // «اجراأت و جمع», «پیش‌پرداخت‌ها» and the two settlement lists are deleted outright, together
  // with «معاشات» and the machine logbook: their addresses are no pages for anyone (see the nav
  // test), and a bookmarked one answers «چنین صفحه‌ای نیست».
  page('/m/revenue', 'books', 'money', 'revenue'),
  // «تبدیل ارز»: a currency deal with a funder — one currency handed over, the other taken. It has
  // its own line in the rail beside the revenue, and the funder's own card still opens the same
  // form for the account the reader is looking at.
  page('/m/exchange', 'books', 'money', 'exchange'),
  // «نرخ روز»: the daily dollar rate a funder — or the office — declares. It belongs with the
  // project's money, beside the exchange it is read against, and every reader of the books may open
  // it: the rate is a fact about the money, not a private note of the person who wrote it.
  page('/rates', 'books', 'money'),
  page('/m/machinery', 'books', 'site', 'machinery'),
  page('/m/contracts', 'books', 'site', 'contracts'),
  // The accounts book is a reading of the money the office holds with each party, so it belongs to
  // the books: a chairman who may read a receipt may read the balance it landed in, and print it.
  page('/m/accounts', 'books', 'people', 'accounts'),
  // «کارمندان» is the personnel file of the same parties the accounts book balances: a worker's
  // details are typed once, and the settlement sheet and the statement both read the account that
  // saving them opens. A supervisor may read it — a name, a post and a wage are the file a chairman
  // asks for — and writes nothing.
  page('/m/employees', 'books', 'people', 'employees'),
  /**
   * The statement of one account, read on its own page.
   *
   * A party's statement is a reading of the book, so it belongs to the same audience as the book
   * itself: whoever may read «حساب‌ها» may read one account's movements, at the size of a page. The
   * id is in the address so a statement can be bookmarked and printed; the server still answers only
   * for a project the reader may open.
   */
  page('/m/accounts/:id', 'books', 'people', 'accounts'),
  // «تصفیه‌حساب» is the section that settles a party's money.
  page('/m/settlement', 'books', 'people', 'settlement_sheets'),
  page('/profile', 'everyone', 'admin'),
  page('/settings', 'everyone', 'admin'),
  // A licence is a fact about the installation every role may read: it says when the office must
  // renew, which is not a secret from the person doing the work.
  page('/license', 'everyone', 'admin'),
  // The office's own desks — the company card, the project list, the currency houses — are the super
  // admin's. A project manager runs one site, and these three are the installation's: the letterhead
  // is printed for the office, a project is opened for the office, and a sarafi is a house the office
  // deals with, not a desk of the site. He lost them when the office asked for the split, and what he
  // has in their place is his own book: «حساب‌ها» and «کارمندان».
  page('/m/company', 'admin', 'admin', 'company'),
  page('/m/projects', 'admin', 'admin', 'projects'),
  // The categories stay his: a bill is filed under one, and he picks it while writing the bill.
  page('/m/categories', 'desk', 'admin', 'categories'),
  page('/m/sarafi', 'admin', 'admin', 'sarafi'),
  page('/users', 'admin', 'admin'),
  page('/audit', 'admin', 'admin'),
];

/**
 * Which settings pages sit *inside* Settings rather than as their own line in the rail.
 *
 * Only the two the super admin owns are folded away for him. The company card, the projects and the
 * categories are a manager's pages in the ordinary rail — hiding them under Settings would be the
 * same lie in the other direction: he may open them, and a menu with no line for them would leave
 * him guessing the address.
 */
export const subPageUrls = ['/profile', '/users', '/audit'];

/**
 * Does a page's address cover the address the reader is on?
 *
 * An address in `pages` is a pattern: `:id` stands for one whole path segment, and nothing else in
 * it is a wildcard. So `/m/accounts/:id` answers for `/m/accounts/7` and not for `/m/accounts/7/x`,
 * and every page without a `:id` keeps matching exactly as it always has.
 */
function covers(pattern: string, url: string): boolean {
  if (!pattern.includes(':')) return pattern === url;
  const a = pattern.split('/'),
    b = url.split('/');
  if (a.length !== b.length) return false;
  return a.every((part, i) => (part.startsWith(':') ? (b[i] ?? '') !== '' : part === b[i]));
}

/**
 * The page a long address belongs to: the section whose line the rail should mark, and whose name
 * the header should wear.
 *
 * A statement (`/m/accounts/7`) is read *inside* «حساب‌ها»; without this the rail highlighted
 * nothing and the header fell back to «فضای کاری», so a reader was told they were nowhere.
 */
export function sectionOf(url: string): string {
  const exact = pages.find((p) => p.url === url);
  if (exact) return exact.url;
  const pattern = pages.find((p) => covers(p.url, url));
  if (!pattern) return url;
  // A pattern resolves to its own prefix (`/m/accounts/:id` → `/m/accounts`), because that is the
  // line the rail draws; the statement page itself is not a line of its own.
  const at = pattern.url.indexOf('/:');
  return at < 0 ? pattern.url : pattern.url.slice(0, at);
}

/** Every audience the pages at this address ask for; empty when the address is not a page at all. */
export function audiencesOf(url: string): Audience[] {
  return pages.filter((p) => covers(p.url, url)).map((p) => p.audience);
}

/** May this role open this page? A page is open when the role is in *one* of its audiences. An
 *  address no page claims is «no»: an unknown route is not a page this role may see. */
export function canOpen(url: string, role: Role): boolean {
  // The project manager has no dashboard of his own: the workspace front door (`/`) redirects him to
  // the first page he records in, so `/` is not a page for him — see `homeFor`.
  if (url === '/' && role === 'project_manager') return false;
  const wanted = audiencesOf(url);
  if (!wanted.length) return false;
  const mine = roleAudiences[role] ?? [];
  return wanted.some((a) => mine.includes(a));
}

/**
 * The page a role lands on when it asks for the workspace's front door.
 *
 * The super admin and «ناظر» read the dashboard; the project manager does not have one. His day
 * starts at the first page he records in — the first single line of his rail after the register
 * folder, which is «رسیدات پول» — so `/` is a redirect to that page rather than a screen he has no
 * use for. The address is derived from the rail, so a reordered rail moves the landing with it.
 */
export function homeFor(role: Role): string {
  if (role !== 'project_manager') return '/';
  const daily = railFor(role).find((g) => g.entries.length === 1 && g.entries[0]![0] !== '/');
  return daily?.entries[0]![0] ?? '/m/receipts';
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
export const icons: Record<string, LucideIcon> = {
  '/': LayoutGrid,
  '/reports': ChartNoAxesCombined,
  '/cashbook': BookOpen,
  '/m/receipts': Wallet,
  '/m/expenses': Receipt,
  '/m/revenue': Coins,
  '/m/exchange': ArrowLeftRight,
  '/rates': TrendingUp,
  '/m/machinery': Truck,
  '/m/contracts': ClipboardCheck,
  '/m/accounts': Wallet,
  '/m/employees': UserRound,
  '/m/settlement': Calculator,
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
  '/m/revenue': 'nav.revenue',
  '/m/exchange': 'nav.exchange',
  '/rates': 'nav.rates',
  '/m/machinery': 'nav.machinery',
  '/m/contracts': 'nav.contracts',

  '/m/accounts': 'nav.accounts',
  '/m/employees': 'nav.employees',
  '/m/settlement': 'nav.settlement',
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
  ['/m/accounts', 'nav.accounts', 'nav.accounts', Wallet],
  // «کارمندان» sits beside the accounts book because that is what it is: the same people, with the
  // details the office keeps about them, and the wage typed where the person is.
  ['/m/employees', 'nav.employees', 'nav.employees', UserRound],
  ['/m/machinery', 'nav.machinery', 'nav.machinery', Truck],
  ['/m/contracts', 'nav.contracts', 'nav.contracts', ClipboardCheck],
  ['/m/settlement', 'nav.settlement', 'nav.settlement', Calculator],
  // The folder holds the five sections that have a page today: «اجراأت و جمع» and «پیش‌پرداخت‌ها»
  // were deleted. «ثبت» holds the sections a document is *filed* in; a page that also owns a line of
  // its own keeps that line.
];

const _entry = (url: string, key: string, Icon: LucideIcon): NavItem => [
  url,
  url,
  `nav.${key}` as Key,
  Icon,
];

/**
 * The manager's rail, in his own order: his lines first, then the pages he is responsible for.
 *
 * The lines are what the office asked for — ثبت, رسیدات, مصارف, روزنامچه, راپورها, تسویه, عواید —
 * and they come first because they are his day. Everything below them is the rest of his project,
 * which he may open and does open: the accounts book, the machines, the payslips, the currency desk,
 * and the settings he owns as the person running the site — the company card he prints on his
 * documents, the project list he works in, and the categories his bills are filed under.
 *
 * What is *not* here is the super admin's own page: the users and the activity log. He is not the
 * administrator of the installation, and a page that resets passwords or rewinds the ledger is not a
 * page a site manager should be able to reach.
 */
function managerRail(): NavGroup[] {
  // The seven, drawn as their own lines rather than as folders: each one is a page he opens every
  // day, and a folder holding a single link is a click that buys nothing.
  // The dashboard is not his: it is the office's financial overview, and the office asked that a
  // project manager never have it. His day opens at «ثبت» and the daily lines below it; `/` is
  // redirected to `homeFor('project_manager')` (`src/main.tsx`), so the address he lands on is a
  // page he actually works in rather than one he has no use for.
  const daily: NavGroup[] = [
    { id: 'register', label: 'nav.group.register', icon: ClipboardList, entries: registerPages },
    {
      id: 'receipts',
      label: 'nav.receipts',
      icon: Wallet,
      entries: [_entry('/m/receipts', 'receipts', Wallet)],
    },
    {
      id: 'expenses',
      label: 'nav.expenses',
      icon: Receipt,
      entries: [_entry('/m/expenses', 'expenses', Receipt)],
    },
    {
      id: 'cashbook',
      label: 'nav.cashbook',
      icon: BookOpen,
      entries: [['/cashbook', 'nav.cashbook', 'nav.cashbook', BookOpen]],
    },
    {
      id: 'reports',
      label: 'nav.reports',
      icon: ChartNoAxesCombined,
      entries: [_entry('/reports', 'reports', ChartNoAxesCombined)],
    },
    { id: 'revenue', label: 'nav.revenue', icon: Coins, entries: [_entry('/m/revenue', 'revenue', Coins)] },
    // The currency deal the office makes with its funder is money work too, so it keeps a line of
    // its own beside the revenue rather than hiding behind a funder's card.
    {
      id: 'exchange',
      label: 'nav.exchange',
      icon: ArrowLeftRight,
      entries: [_entry('/m/exchange', 'exchange', ArrowLeftRight)],
    },
    // «نرخ روز»: the day's dollar rate, recorded daily and read as a suggestion in the forms.
    {
      id: 'rates',
      label: 'nav.rates',
      icon: TrendingUp,
      entries: [_entry('/rates', 'rates', TrendingUp)],
    },
  ];
  // Everything else he is responsible for still has to be reachable, and it was eleven more lines
  // under the seven — a rail of eighteen lines to scroll through to reach the one page you wanted.
  // His own daily seven stay exactly as they are; what sits below them is the rest of one project in
  // four quiet folders, in the same order the rest of the office reads them.
  const named = new Set(daily.flatMap((g) => g.entries.map(([url]) => url)));
  // One quiet area below the seven: the categories his bills are filed under, and the app's own
  // settings — which is also where the reader finds their profile, so the rail stops saying
  // «شناسنامه» three lines above a page that opens onto it.
  //
  // Two folders that used to sit here are gone with the pages they held. The company card, the project
  // list and the currency desk are the head office's (`pages` says so), and a
  // folder whose every line he cannot open is dropped by `railFor` anyway — better not to build
  // it than to build it and have it vanish.
  const extra: NavGroup[] = [
    {
      id: 'admin',
      label: 'nav.group.admin',
      icon: Settings,
      entries: [
        _entry('/m/categories', 'categories', SlidersHorizontal),
        _entry('/settings', 'appSettings', Settings),
      ],
    },
  ];
  // A line the role cannot open is dropped here rather than drawn and refused; the fold itself
  // disappears when it holds nothing, so no caption ever opens onto an empty list.
  return [
    ...daily,
    ...extra
      .map((g) => ({ ...g, entries: g.entries.filter(([url]) => !named.has(url)) }))
      .filter((g) => g.entries.length > 0),
  ];
}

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
    if (p.url === '/cashbook' || subPageUrls.includes(p.url)) return false;
    // A page addressed *under* another — a statement at `/m/accounts/:id` — is read inside the line
    // that holds it (`sectionOf`), not as a line of its own.
    if (p.url.includes('/:')) return false;
    if (!canOpen(p.url, role)) return false;
    if (seen.has(p.url)) return false;
    seen.add(p.url);
    return true;
  });
  const groupIcon: Record<string, LucideIcon> = {
    work: LayoutGrid,
    money: Wallet,
    site: Truck,
    people: Wallet,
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
