import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  HandCoins,
  NotebookPen,
  Receipt,
  Scale,
  Truck,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { canWrite, modules, type Role } from '../shared/catalog';
import { today } from '../shared/values';
import { query, scopeValue, useRemote, type Project, type Row, type Scope } from './api';
import { ErrorBox, OnwardArrow, Select, dateNode } from './ui';
import { useI18n, type Key } from './i18n';

export interface Overview {
  projects: Project[];
  totals: Row[];
  chart: Row[];
  categories: Row[];
  pending: number;
  currency: string;
  byAccountType: Row[];
  from: string | null;
  to: string | null;
}

/**
 * A door on the dashboard's command deck.
 *
 * `to` is where the card goes; `newTo` is the same section *with its form open*, which is the whole
 * point of the deck: the office asked for quick access to «ثبت», not to a list it then has to look
 * for a button in. A section with no form of its own (a report, the day book) has no `newTo` and the
 * card is one door.
 */
interface QuickAction {
  key: string;
  to: string;
  newTo?: string;
  icon: LucideIcon;
  title: Key;
  body: string;
  tone: string;
}

/**
 * The eight things the office does, in the order it does them.
 *
 * The first four are the daily paper of a site — a receipt, a bill, the people, the machines — and
 * they carry a second door that opens the form straight away. The rest are how the month is read
 * and closed: the day book, the reports, the revenue, the accounts. Each one borrows its words from
 * the section itself (`modules[kind].hint`), so a card can never describe a page differently from
 * the page it opens. «اجراأت و جمع» is set aside for now, like «معاشات», so its card is gone too.
 */
/**
 * A card's description is either a catalogue label (a module's own hint, written in Dari and
 * translated through the vocabulary) or a message key of its own (`dashboard.doorCashbook`). Both used
 * to go through `tt`, which only knows the vocabulary — so the two cards whose text was a message key
 * printed `dashboard.doorCashbook` and `dashboard.doorFinance` on the dashboard, in every language.
 */
const doorText = (
  body: string,
  t: (key: Key) => string,
  tt: (dari: string) => string,
): string => (body.includes('.') ? t(body as Key) : tt(body));

const quick: QuickAction[] = [
  {
    key: 'receipts',
    to: '/m/receipts',
    newTo: '/m/receipts?new=1',
    icon: Wallet,
    title: 'nav.receipts',
    body: modules.receipts.hint,
    tone: 'green',
  },
  {
    key: 'expenses',
    to: '/m/expenses',
    newTo: '/m/expenses?new=1',
    icon: Receipt,
    title: 'nav.expenses',
    body: modules.expenses.hint,
    tone: 'amber',
  },
  {
    key: 'accounts',
    to: '/m/accounts',
    icon: Wallet,
    title: 'nav.accounts',
    body: modules.accounts.hint,
    tone: 'purple',
  },
  {
    key: 'employees',
    to: '/m/employees',
    newTo: '/m/employees?new=1',
    icon: UserRound,
    title: 'nav.employees',
    body: modules.employees.hint,
    tone: 'blue',
  },
  {
    key: 'machinery',
    to: '/m/machinery',
    newTo: '/m/machinery?new=1',
    icon: Truck,
    title: 'nav.machinery',
    body: modules.machinery.hint,
    tone: 'teal',
  },
  {
    key: 'cashbook',
    to: '/cashbook',
    icon: NotebookPen,
    title: 'nav.cashbook',
    body: 'dashboard.doorCashbook',
    tone: 'steel',
  },
  {
    key: 'reports',
    to: '/reports',
    icon: ChartNoAxesCombined,
    title: 'nav.reports',
    body: 'dashboard.doorFinance',
    tone: 'navy',
  },
  {
    key: 'revenue',
    to: '/m/revenue',
    newTo: '/m/revenue?new=1',
    icon: HandCoins,
    title: 'nav.revenue',
    body: modules.revenue.hint,
    tone: 'olive',
  },
];

/** The reports the deck's last card offers, in the order the reports page tabs them. */
const reportTabs: { to: string; icon: LucideIcon; title: Key; tone: string }[] = [
  { to: '/reports?tab=finance', icon: ChartNoAxesCombined, title: 'ops.reportFinance', tone: 'blue' },
  { to: '/reports?tab=cashbook', icon: NotebookPen, title: 'ops.reportCashbook', tone: 'green' },
  { to: '/reports?tab=ledger', icon: Scale, title: 'ops.reportLedger', tone: 'teal' },
];

export function Dashboard({
  project,
  setProject,
  projects,
  role,
}: {
  project: Scope;
  setProject: (p: Scope) => void;
  /** Every project the reader may open — the same list the header picker offers. */
  projects: Project[];
  role: Role;
}) {
  const { t, tt } = useI18n();
  const [refresh, setRefresh] = useState(0);
  // A document belongs to one project. The deck's forms are drawn only when the workspace is narrowed
  // to one — the same rule the header's receipt button keeps — so a card never opens a form that
  // cannot say which site it files under. Records may only be written by the roles that write.
  const writes = canWrite(role);
  const one = typeof project === 'number' ? project : null;
  const merged = project === 'all' || project === null;
  // The one figure the deck carries: the bills waiting for approval, drawn as a line under the deck
  // that opens the list it counts. Every card is a door; this is the only number on the page, and it
  // is the one that asks to be acted on.
  const { data, error } = useRemote<{ pending: number }>(
    one ? '/api/overview' + query({ project: scopeValue(project) }) : null,
    refresh,
  );
  return (
    <main className="page dashboard">
      <section aria-label={t('dashboard.quickAccess')}>
        <div className="section-head">
          <div>
            <h1 className="page-h1">{t('dashboard.title')}</h1>
            <p>{t('dashboard.quickHint')}</p>
          </div>
          <div className="row-actions">
            <span className="deck-date">
              <CalendarDays size={15} />
              {dateNode(today())}
            </span>
            {/* Changing the scope here changes it in the header too: one answer to «which project»,
                so the form a card opens files under the project named above it. */}
            <div className="period">
              <Building2 size={16} />
              <Select
                label={t('dashboard.projectScopePanel')}
                value={project === null ? '' : String(project)}
                onChange={(v) => setProject(v === 'all' ? 'all' : v ? Number(v) : null)}
                options={[
                  ...(projects.length > 1
                    ? ([['all', t('dashboard.allProjects')]] as [string, string][])
                    : []),
                  ...projects.map((p): [string, string] => [String(p.id), p.name]),
                ]}
              />
            </div>
          </div>
        </div>
        {error && <ErrorBox text={error} onRetry={() => setRefresh((v) => v + 1)} />}
        {!one && (
          <p className="deck-note" role="status">
            {t('dashboard.pickProjectForForms')}{' '}
            <strong>
              {merged
                ? t('dashboard.allProjects')
                : (projects.find((p) => p.id === project)?.name ?? t('top.noProject'))}
            </strong>
          </p>
        )}
        <div className="deck">
          {quick.map(({ key, to, newTo, icon: Icon, title, body, tone }) => {
            // The form door is drawn only where a form exists and the reader may fill it.
            const form = writes && one && newTo ? newTo : null;
            return (
              <article className={'deck-card tone-' + tone} key={key}>
                <Link className="deck-main" to={to}>
                  <span className="deck-icon">
                    <Icon size={20} />
                  </span>
                  <strong>{t(title)}</strong>
                  <span className="deck-body">{doorText(body, t, tt)}</span>
                  <span className="deck-go">
                    {t('dashboard.openSection')} <OnwardArrow />
                  </span>
                </Link>
                {form && (
                  <Link
                    className="deck-add"
                    to={form}
                    aria-label={`${t('dashboard.newRecord')}: ${t(title)}`}
                  >
                    <span aria-hidden="true">+</span>
                    {t('dashboard.newRecord')}
                  </Link>
                )}
              </article>
            );
          })}
          <article className="deck-card tone-slate deck-reports">
            <div className="deck-main">
              <span className="deck-icon">
                <Scale size={20} />
              </span>
              <strong>{t('dashboard.overview')}</strong>
              <span className="deck-body">{t('dashboard.overviewHint')}</span>
            </div>
            <ul className="deck-links">
              {reportTabs.map(({ to, icon: Icon, title, tone }) => (
                <li key={to}>
                  <Link to={to}>
                    <span className={'metric-icon ' + tone}>
                      <Icon size={15} />
                    </span>
                    {t(title)}
                  </Link>
                </li>
              ))}
            </ul>
          </article>
        </div>
      </section>
      {data && data.pending > 0 && (
        <p className="deck-pending no-print">
          <ClipboardList size={16} />
          <Link to="/m/expenses?status=pending">
            {t('dashboard.pendingBills', { n: String(data.pending) })}
          </Link>
        </p>
      )}
    </main>
  );
}
