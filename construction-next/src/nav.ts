import {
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
 *
 * There is deliberately no third middle case: «can open but every action is refused» is the shape of
 * the bug this file was written to fix.
 */
export type Audience = 'everyone' | 'admin';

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
  page('/m/receipts', 'everyone', 'work', 'receipts'),
  page('/m/expenses', 'everyone', 'work', 'expenses'),
  page('/m/advances', 'everyone', 'work', 'advances'),
  page('/m/settlements', 'everyone', 'work', 'settlements'),
  page('/m/revenue', 'everyone', 'work', 'revenue'),
  page('/m/exchange', 'everyone', 'work', 'exchange'),
  page('/m/machinery', 'everyone', 'site', 'machinery'),
  page('/m/logbook', 'everyone', 'site', 'logbook'),
  page('/m/employees', 'everyone', 'people', 'employees'),
  page('/attendance', 'everyone', 'people'),
  page('/m/leaves', 'everyone', 'people', 'leaves'),
  page('/m/payroll', 'everyone', 'people', 'payroll'),
  page('/profile', 'everyone', 'admin'),
  page('/settings', 'everyone', 'admin'),
  // A licence is a fact about the installation every role may read: it says when the office must
  // renew, which is not a secret from the person doing the work.
  page('/license', 'everyone', 'admin'),
  page('/m/company', 'admin', 'admin', 'company'),
  page('/m/projects', 'admin', 'admin', 'projects'),
  page('/m/categories', 'admin', 'admin', 'categories'),
  page('/m/sarafi', 'admin', 'admin', 'sarafi'),
  page('/users', 'admin', 'admin'),
  page('/audit', 'admin', 'admin'),
];

/** Pages that live *inside* Settings rather than as their own line in the rail. */
export const subPageUrls = [
  '/profile',
  '/m/company',
  '/m/projects',
  '/m/categories',
  '/m/sarafi',
  '/users',
  '/audit',
];

/** The audience a page needs, or `null` when the address is not a page at all. */
export function audienceOf(url: string): Audience | null {
  const found = pages.find((p) => p.url === url);
  return found ? found.audience : null;
}

/** May this role open this page? An address no page claims is «no». */
export function canOpen(url: string, role: Role): boolean {
  const audience = audienceOf(url);
  if (audience === null) return false;
  return audience === 'admin' ? role === 'super_admin' : true;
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
export function railFor(role: Role): NavGroup[] {
  const open = pages.filter((p) => canOpen(p.url, role) && !subPageUrls.includes(p.url));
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
    .filter((g) => g.entries.length > 0 || (g.id === 'admin' && role === 'super_admin'));
}
