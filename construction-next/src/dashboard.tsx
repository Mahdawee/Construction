import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  Clock3,
  ListChecks,
  NotebookPen,
  Plus,
  Scale,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { canWrite, type Role } from '../shared/catalog';
import { today } from '../shared/values';
import { query, scopeValue, useRemote, type Project, type Row, type Scope } from './api';
import { ErrorBox, OnwardArrow, Select, dateNode } from './ui';
import { useI18n, type Key } from './i18n';

interface SetupProgress {
  projects: number;
  company: boolean;
  accounts: number;
  people: number;
  contracts: number;
  machines: number;
  opening: number;
  receipts: number;
  expenses: number;
}
interface GuideStep {
  title: Key;
  body: Key;
  action: Key;
  to: string;
  done: boolean;
}
const GUIDE_HIDDEN = 'bonyaad_guide_hidden';
const hiddenGuide = () => {
  try {
    return localStorage.getItem(GUIDE_HIDDEN) === '1';
  } catch {
    return false;
  }
};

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
 * The first-run guide. Each step ticks off on its own once the matching records really exist, so a
 * new office always knows the next step and a returning one never sees busywork. The whole card
 * disappears when everything is done, and can be dismissed by hand at any time.
 */
function SetupGuide({ progress, role }: { progress: SetupProgress | null | undefined; role: Role }) {
  const { t, n } = useI18n();
  const [hidden, setHidden] = useState(hiddenGuide);
  const [collapsed, setCollapsed] = useState(false);
  const data = progress;
  if (!data || hidden) return null;
  // The company record is the administrator's page, so a bookkeeper's guide does not send them to a
  // door that stays shut: the workspace they work in starts with accounts and projects.
  const steps: GuideStep[] = [
    ...(role === 'super_admin'
      ? [
          {
            title: 'setup.step1.title',
            body: 'setup.step1.body',
            action: 'setup.step1.action',
            to: '/m/company',
            done: data.company,
          } satisfies GuideStep,
        ]
      : []),
    {
      title: 'setup.step2.title',
      body: 'setup.step2.body',
      action: 'setup.step2.action',
      to: '/m/kahta',
      done: data.projects > 0 && data.accounts > 0,
    },
    {
      title: 'setup.step3.title',
      body: 'setup.step3.body',
      action: 'setup.step3.action',
      to: '/m/advances',
      done: data.opening > 0,
    },
    {
      title: 'setup.step4.title',
      body: 'setup.step4.body',
      action: 'setup.step4.action',
      to: '/m/receipts',
      done: data.receipts > 0,
    },
    {
      title: 'setup.step5.title',
      body: 'setup.step5.body',
      action: 'setup.step5.action',
      to: '/m/expenses',
      done: data.expenses > 0,
    },
    {
      title: 'setup.step6.title',
      body: 'setup.step6.body',
      action: 'setup.step6.action',
      to: '/m/accounts',
      done: data.people > 0,
    },
    {
      title: 'setup.step7.title',
      body: 'setup.step7.body',
      action: 'setup.step7.action',
      to: '/reports',
      done: data.receipts > 0 && data.expenses > 0,
    },
  ];
  const done = steps.filter((s) => s.done).length;
  const nextIndex = steps.findIndex((s) => !s.done);
  const next = steps[nextIndex];
  const dismiss = () => {
    try {
      localStorage.setItem(GUIDE_HIDDEN, '1');
    } catch {
      /* A private window may refuse storage; hiding still works for this session. */
    }
    setHidden(true);
  };
  // A finished workspace keeps one quiet line instead of disappearing without a trace, so the
  // office can still see that the setup is complete and put the card away for good.
  if (done === steps.length)
    return (
      <section className="guide guide-complete no-print" aria-label={t('setup.title')}>
        <span className="guide-icon">
          <Check size={18} />
        </span>
        <div className="guide-copy">
          <h2>{t('setup.completeTitle')}</h2>
          <p>{t('setup.progress', { done: n(done), total: n(steps.length) })}</p>
        </div>
        <div className="row-actions">
          <Link className="btn compact" to="/reports">
            {t('setup.step7.action')}
          </Link>
          <button className="text-btn" onClick={dismiss}>
            {t('setup.dismiss')}
          </button>
        </div>
      </section>
    );
  return (
    <section className={'guide' + (collapsed ? ' collapsed' : '')} aria-labelledby="guide-title">
      <header className="guide-head">
        <span className="guide-icon">
          <ListChecks size={18} />
        </span>
        <div className="guide-copy">
          <h2 id="guide-title">{t('setup.title')}</h2>
          <p>{t('setup.progress', { done: n(done), total: n(steps.length) })}</p>
        </div>
        <div className="guide-meter" aria-hidden="true">
          <i style={{ inlineSize: `${(done / steps.length) * 100}%` }} />
        </div>
        <div className="row-actions">
          <button
            className="btn compact"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((v) => !v)}
          >
            <ChevronDown size={15} className={'guide-chevron' + (collapsed ? ' flip' : '')} />
            {collapsed ? t('setup.show') : t('setup.collapse')}
          </button>
        </div>
      </header>
      {!collapsed && (
        <>
          <ol className="guide-steps">
            {steps.map((s, i) => (
              <li
                key={s.title}
                className={s.done ? 'done' : i === nextIndex ? 'next' : 'todo'}
                aria-current={i === nextIndex ? 'step' : undefined}
              >
                <span className="guide-mark" aria-hidden="true">
                  {s.done ? <Check size={14} /> : <b>{n(i + 1)}</b>}
                </span>
                <div className="guide-step-copy">
                  <strong>
                    {t(s.title)}
                    {s.done && <small className="guide-done-label">{t('setup.done')}</small>}
                  </strong>
                  <p>{t(s.body)}</p>
                </div>
                <Link className={'btn compact' + (i === nextIndex ? ' primary' : '')} to={s.to}>
                  {t(s.action)}
                </Link>
              </li>
            ))}
          </ol>
          <footer className="guide-foot">
            <span>
              {t('setup.next')}: <strong>{t(next.title)}</strong>
            </span>
            <button className="text-btn" onClick={dismiss}>
              {t('setup.dismiss')}
            </button>
          </footer>
        </>
      )}
    </section>
  );
}

/**
 * The dashboard's answer: titles, not figures.
 *
 * The office asked for a screen that *offers* the numbers rather than one that spends its height on
 * them — a bookkeeper reading this page in the morning wants to know which report to open, and a
 * dashboard that already printed the totals made the reports look like a second copy of itself. Each
 * card is a door: the title names the report, and opening it shows the report's own arithmetic with
 * its own filters, so the figure a reader acts on is always the one whose rows are on screen.
 *
 * The card carries no amount at all. Not even a teaser: a total on a door is a number without its
 * rows, and the office would have to open the report anyway to see what it was made of.
 */
interface ReportDoor {
  to: string;
  icon: LucideIcon;
  title: Key;
  body: Key;
  tone: string;
}

const doors: ReportDoor[] = [
  {
    to: '/reports?tab=finance',
    icon: ChartNoAxesCombined,
    title: 'ops.reportFinance',
    body: 'dashboard.doorFinance',
    tone: 'blue',
  },
  {
    to: '/reports?tab=cashbook',
    icon: NotebookPen,
    title: 'ops.reportCashbook',
    body: 'dashboard.doorCashbook',
    tone: 'green',
  },
  {
    to: '/reports?tab=ledger',
    icon: Scale,
    title: 'ops.reportLedger',
    body: 'dashboard.doorLedger',
    tone: 'teal',
  },
  {
    to: '/reports?tab=fuel',
    icon: Truck,
    title: 'ops.reportMachinery',
    body: 'dashboard.doorMachinery',
    tone: 'purple',
  },
  {
    to: '/m/expenses?status=pending',
    icon: Clock3,
    title: 'dashboard.pending',
    body: 'dashboard.doorPending',
    tone: 'amber',
  },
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
  const i18n = useI18n();
  const { t } = i18n;
  const [refresh, setRefresh] = useState(0);
  // The guide is the only thing this page still reads: its counters are what a brand-new office
  // needs, and they are the one place a figure belongs on the dashboard (a step is done or it is
  // not). A workspace that has put the guide away pays for nothing.
  const merged = project === 'all' || project === null;
  const wantsGuide = !hiddenGuide();
  const { data, error } = useRemote<SetupProgress>(
    wantsGuide && typeof project === 'number'
      ? '/api/setup/progress' + query({ project: scopeValue(project) })
      : null,
    refresh,
  );
  return (
    <main className="page dashboard">
      <section className="hero">
        <div className="hero-content">
          <div className="hero-tag">
            <i /> {t('app.tagline')}
          </div>
          <h1>{t('dashboard.title')}</h1>
          <p>{t('dashboard.subtitle')}</p>
        </div>
        <div className="hero-actions no-print">
          <span className="hero-date">
            <CalendarDays size={15} />
            {dateNode(today())}
          </span>
          {/* A receipt belongs to one project, so the button is shown only when one is chosen. */}
          {canWrite(role) &&
            (typeof project === 'number' ? (
              <Link to="/m/receipts?new=1" className="btn gold">
                <Plus size={18} /> {t('dashboard.newReceipt')}
              </Link>
            ) : (
              <span className="hero-note" title={t('common.needsProjectHint')}>
                {t('common.needsProject')}
              </span>
            ))}
        </div>
      </section>
      <SetupGuide progress={data} role={role} />
      <section aria-label={t('dashboard.overview')}>
        <div className="section-head">
          <div>
            <h2>{t('dashboard.overview')}</h2>
            <p>{t('dashboard.overviewHint')}</p>
          </div>
          <div className="row-actions">
            {/* The same answer the header holds, and changing it here changes it there: one scope
                with two views of it, so the report a card opens covers the projects named above. */}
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
        <p className="scope-caption" role="status">
          {t('dashboard.scopeCaption')}{' '}
          <strong>
            {merged
              ? t('dashboard.allProjects')
              : (projects.find((p) => p.id === project)?.name ?? t('top.noProject'))}
          </strong>
        </p>
        <div className="doors">
          {doors.map(({ to, icon: Icon, title, body, tone }) => (
            <Link className="door" key={to} to={to}>
              <span className={'metric-icon ' + tone}>
                <Icon size={21} />
              </span>
              <strong>{t(title)}</strong>
              <span className="door-body">{t(body)}</span>
              <span className="door-go">
                {t('dashboard.openReport')} <OnwardArrow />
              </span>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
