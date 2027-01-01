import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  HandCoins,
  ImagePlus,
  NotebookPen,
  Receipt,
  Scale,
  Trash2,
  Truck,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { canWrite, modules, type Role } from '../shared/catalog';
import { today } from '../shared/values';
import {
  api,
  message,
  query,
  scopeValue,
  useRemote,
  type Project,
  type Row,
  type Scope,
  type Session,
} from './api';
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
const doorText = (body: string, t: (key: Key) => string, tt: (dari: string) => string): string =>
  body.includes('.') ? t(body as Key) : tt(body);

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
  session,
  reload,
}: {
  project: Scope;
  setProject: (p: Scope) => void;
  /** Every project the reader may open — the same list the header picker offers. */
  projects: Project[];
  role: Role;
  session: Session;
  reload: () => Promise<void>;
}) {
  const { t, tt } = useI18n();
  const [refresh, setRefresh] = useState(0);
  // The header banner: the office's own photograph across the top of its dashboard, uploaded here and
  // replaced whenever the office wants another. The token in `banner_key` changes when the image does,
  // so the browser never shows yesterday's picture under today's name.
  const [bannerBusy, setBannerBusy] = useState(false);
  const [bannerNote, setBannerNote] = useState('');
  const [bannerErr, setBannerErr] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const company = session.company;
  const isAdmin = role === 'super_admin';
  const bannerUrl = company?.banner
    ? `/api/company/banner?v=${encodeURIComponent(company.banner_key ?? String(company.version))}`
    : '';
  const uploadBanner = async (file: File | null | undefined) => {
    if (!file) return;
    setBannerErr('');
    setBannerNote('');
    // A wide photograph is often larger than the 5 MB the server accepts; anything over that is
    // refused here with a sentence rather than sent and refused after the wait.
    if (file.size > 5 * 1024 * 1024) {
      setBannerErr(t('records.maxSize').replace('{n}', '5'));
      return;
    }
    setBannerBusy(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(new Error('read'));
        reader.readAsDataURL(file);
      });
      await api('/api/company/banner', 'POST', { image: { name: file.name, base64 } });
      await reload();
      setBannerNote(t('dashboard.bannerSaved'));
    } catch (e) {
      setBannerErr(message(e));
    } finally {
      setBannerBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const removeBanner = async () => {
    setBannerErr('');
    setBannerNote('');
    setBannerBusy(true);
    try {
      await api('/api/company/banner', 'DELETE');
      await reload();
      setBannerNote(t('dashboard.bannerRemoved'));
    } catch (e) {
      setBannerErr(message(e));
    } finally {
      setBannerBusy(false);
    }
  };
  // A document belongs to one project. The deck's forms are drawn only when the workspace is narrowed
  // to one — the same rule the header's receipt button keeps — so a card never opens a form that
  // cannot say which site it files under. Records may only be written by the roles that write.
  const writes = canWrite(role);
  const one = typeof project === 'number' ? project : null;
  const merged = project === 'all' || project === null;
  // The one figure the deck carries: the bills waiting for approval, drawn as a line under the deck
  // that opens the list it counts. Every card is a door; this is the only number on the page, and it
  // is the one that asks to be acted on.
  // The pending tile reads the same overview for the chosen scope, single project or «همه پروژه‌ها»:
  // the server already accepts `all` and counts the signed-in reader's visible projects, so the deck
  // used to hide a real work queue behind a missing message the moment the reader widened the scope.
  const { data, error } = useRemote<{ pending: number }>(
    '/api/overview' + query({ project: scopeValue(project) }),
    refresh,
  );
  return (
    <main className="page dashboard">
      {/* The office's own heading: its name written large over a wide photograph it chose, with the
          date and the project scope sitting on the same strip. Without an uploaded picture the panel
          draws its own artwork, so a fresh installation is still a finished header rather than an
          empty grey rectangle. */}
      <header className={'dash-banner' + (bannerUrl ? '' : ' dash-banner-empty')}>
        {bannerUrl ? (
          <img className="dash-banner-img" src={bannerUrl} alt={t('dashboard.bannerAlt')} />
        ) : (
          <svg
            className="dash-banner-art"
            viewBox="0 0 1200 300"
            preserveAspectRatio="xMidYMid slice"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="dash-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#0c2637" />
                <stop offset="0.62" stopColor="#14505c" />
                <stop offset="1" stopColor="#1c7b6d" />
              </linearGradient>
              <linearGradient id="dash-road" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#0b1b27" stopOpacity="0.1" />
                <stop offset="0.5" stopColor="#f4d9a0" stopOpacity="0.85" />
                <stop offset="1" stopColor="#0b1b27" stopOpacity="0.1" />
              </linearGradient>
            </defs>
            <rect width="1200" height="300" fill="url(#dash-sky)" />
            <circle cx="1010" cy="74" r="38" fill="#f6dfa8" opacity="0.5" />
            <path
              d="M0 214 L150 132 L262 198 L392 92 L544 214 L640 168 L790 226 L930 146 L1080 214 L1200 172 L1200 300 L0 300 Z"
              fill="#081824"
              opacity="0.6"
            />
            <path
              d="M0 252 L190 198 L372 246 L560 180 L748 250 L950 204 L1200 254 L1200 300 L0 300 Z"
              fill="#06131d"
              opacity="0.85"
            />
            <path d="M596 300 L620 248 L680 248 L704 300 Z" fill="url(#dash-road)" />
            <path
              d="M648 254 L652 300"
              stroke="#f4d9a0"
              strokeWidth="4"
              strokeDasharray="14 12"
              opacity="0.7"
            />
          </svg>
        )}
        <div className="dash-banner-veil" aria-hidden="true" />
        <div className="dash-banner-copy">
          <span className="dash-banner-kicker">
            <Building2 size={14} /> {t('dashboard.bannerCompany')}
          </span>
          <h1 className="dash-banner-name">{company?.name || t('dashboard.title')}</h1>
          <div className="dash-banner-meta">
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
        {isAdmin && (
          <div className="dash-banner-tools no-print">
            <input
              ref={fileRef}
              type="file"
              accept=".png,.jpg,.jpeg,.gif"
              className="visually-hidden"
              aria-label={t('dashboard.bannerChange')}
              onChange={(e) => void uploadBanner(e.target.files?.[0])}
            />
            <button
              type="button"
              className="banner-btn"
              onClick={() => fileRef.current?.click()}
              disabled={bannerBusy}
              title={t('dashboard.bannerHint')}
            >
              <ImagePlus size={16} /> {t('dashboard.bannerChange')}
            </button>
            {company?.banner && (
              <button
                type="button"
                className="banner-btn ghost"
                onClick={() => void removeBanner()}
                disabled={bannerBusy}
              >
                <Trash2 size={16} /> {t('dashboard.bannerRemove')}
              </button>
            )}
          </div>
        )}
      </header>
      {(bannerNote || bannerErr) && (
        <p className={'dash-banner-note no-print ' + (bannerErr ? 'bad' : 'good')} role="status">
          {bannerErr || bannerNote}
        </p>
      )}
      <section aria-label={t('dashboard.quickAccess')}>
        <div className="section-head">
          <div>
            <h2 className="page-h1">{t('dashboard.title')}</h2>
            <p>{t('dashboard.quickHint')}</p>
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
        {/* The deck is the sections the office works in; the panel beside it is how they are read.
            Two columns rather than one long row: the header above is wide, and a single row of nine
            cards under it left the page scrolled for the one thing it was opened for — the figures. */}
        <div className="dash-body">
          <div className="deck">
            {quick.map(({ key, to, newTo, icon: Icon, title, body, tone }) => {
              // The form door is drawn only where a form exists and the reader may fill it.
              const form = writes && one && newTo ? newTo : null;
              return (
                <article className={'deck-card tone-' + tone} key={key}>
                  <Link className="deck-main" to={to} title={t('dashboard.openSection')}>
                    <span className="deck-head">
                      <span className="deck-icon">
                        <Icon size={18} />
                      </span>
                      <strong>{t(title)}</strong>
                      <span className="deck-go" aria-hidden="true">
                        <OnwardArrow size={15} />
                      </span>
                    </span>
                    <span className="deck-body">{doorText(body, t, tt)}</span>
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
          </div>
          <aside className="dash-side">
            <article className="deck-card tone-slate deck-reports">
              <div className="deck-main">
                <span className="deck-head">
                  <span className="deck-icon">
                    <Scale size={18} />
                  </span>
                  <strong>{t('dashboard.overview')}</strong>
                </span>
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
                      <OnwardArrow size={15} />
                    </Link>
                  </li>
                ))}
              </ul>
            </article>
            {data && data.pending > 0 && (
              <p className="deck-pending no-print">
                <ClipboardList size={16} />
                <Link to="/m/expenses?status=pending">
                  {t('dashboard.pendingBills', { n: String(data.pending) })}
                </Link>
              </p>
            )}
          </aside>
        </div>
      </section>
    </main>
  );
}
