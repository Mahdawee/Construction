import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Download,
  ListChecks,
  Plus,
  Receipt,
  WalletCards,
} from 'lucide-react';
import { canWrite, fieldFor, modules, type Role } from '../shared/catalog';
import { periodRange, today } from '../shared/values';
import { financeReader, type FlowTotal } from '../shared/finance';
import { message, query, scopeValue, useRemote, type Project, type Row, type Scope } from './api';
import { fileSize, useDownload } from './download';
import { toJalali } from './i18n/jalali';
import { Badge, Empty, ErrorBox, Money, OnwardArrow, Select, Skeleton, dateNode } from './ui';
import { DatePicker } from './datepicker';
import { useI18n, type Key } from './i18n';

export interface Overview {
  projects: Project[];
  totals: FlowTotal[];
  chart: Row[];
  categories: Row[];
  pending: number;
  currency: string;
  byAccountType: Row[];
  from: string | null;
  to: string | null;
  /** The first-run guide's counters, only when the dashboard asked for them. */
  setup: SetupProgress | null;
}
const palette = ['#167A71', '#2F5069', '#E5AA55', '#65AD9E', '#9EADC1', '#836CA3', '#B1784F', '#B3CBC8'];
const shortNum = (n: number) =>
  n >= 1e6
    ? `${Number((n / 1e6).toFixed(1))}m`
    : n >= 1000
      ? `${Number((n / 1000).toFixed(0))}k`
      : String(n);
const periodNames: Record<string, Key> = {
  all: 'dashboard.periodAll',
  today: 'dashboard.periodToday',
  yesterday: 'dashboard.periodYesterday',
  week: 'dashboard.periodWeek',
  month: 'dashboard.periodMonth',
  year: 'dashboard.periodYear',
  custom: 'dashboard.periodCustom',
};
export function Dates({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (a: string, b: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="dates">
      <DatePicker label={t('dashboard.from')} value={from} onChange={(v) => onChange(v, to)} />
      <DatePicker label={t('dashboard.to')} value={to} onChange={(v) => onChange(from, v)} />
    </div>
  );
}
/**
 * The money-flow chart, drawn by hand so the bundle stays free of a charting library and the page
 * never waits for one. It follows the reference dashboards: hairline dashed grid, muted axis labels,
 * two flat bar series and a hover readout that follows the pointer instead of a permanent legend.
 */
function Trend({ items, currency }: { items: Row[]; currency: string }) {
  const i18n = useI18n();
  const { t, n, tt, monthNames } = i18n;
  const [hover, setHover] = useState<number | null>(null);
  if (!items.length) return <Empty title={t('dashboard.noFlow')} description={t('dashboard.noFlowHint')} />;
  const rows = items,
    labelStep = Math.ceil(rows.length / 10);
  const max = Math.max(1, ...rows.flatMap((x) => [Number(x.receipt) / 100, Number(x.expense) / 100]));
  const interval = 10 ** Math.floor(Math.log10(max / 4));
  const top = Math.ceil(max / (4 * interval)) * 4 * interval;
  const step = 548 / rows.length,
    bar = Math.min(25, step * 0.28),
    factor = 145 / top;
  // Buckets are stored Gregorian (`YYYY-MM` or `YYYY-MM-DD`). The axis wants a short label and the
  // readout the full date, both in the calendar and numerals the office chose; a Jalali month is
  // translated through the same break-table the date picker uses, never through `Intl`.
  const monthIndex = (bucket: string) => {
    const [year, month] = bucket.split('-').map(Number);
    return i18n.prefs.dates === 'gregorian' ? month - 1 : toJalali(new Date(year, month - 1, 1)).month - 1;
  };
  const bucketLabel = (bucket: string) =>
    bucket.length === 7 ? (monthNames[monthIndex(bucket)] ?? bucket.slice(5)) : i18n.date(bucket);
  const bucketFull = (bucket: string) =>
    bucket.length === 7 ? `${bucketLabel(bucket)} ${n(Number(bucket.slice(0, 4)))}` : i18n.date(bucket);
  const active = hover == null ? null : rows[hover];
  return (
    <div className="trend" dir="ltr">
      <svg viewBox="0 0 612 202" role="img" aria-label={`${t('dashboard.flow')} ${currency}`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}>
            <line
              x1="46"
              x2="608"
              y1={18 + i * 36.25}
              y2={18 + i * 36.25}
              stroke="var(--line)"
              strokeDasharray={i === 4 ? '' : '4 5'}
            />
            <text x="37" y={22 + i * 36.25} textAnchor="end" className="chart-axis">
              {shortNum((top * (4 - i)) / 4)}
            </text>
          </g>
        ))}
        {rows.map((row, i) => {
          const x = 52 + step * (i + 0.5);
          const a = (Number(row.receipt) / 100) * factor,
            b = (Number(row.expense) / 100) * factor;
          return (
            <g
              key={row.bucket}
              className={'trend-col' + (hover === i ? ' on' : '')}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
            >
              <title>
                {bucketLabel(row.bucket)} · {shortNum(Number(row.receipt) / 100)} {currency} /{' '}
                {shortNum(Number(row.expense) / 100)} {currency}
              </title>
              <rect x={x - step / 2} y={10} width={step} height={166} fill="transparent" />
              <rect
                x={x - bar - 2}
                y={163 - a}
                width={bar}
                height={a}
                rx="3"
                className="trend-bar receipt"
              />
              <rect x={x + 2} y={163 - b} width={bar} height={b} rx="3" className="trend-bar expense" />
              {i % labelStep === 0 && (
                <text x={x} y="187" textAnchor="middle" className="chart-axis">
                  {bucketLabel(row.bucket)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {active && (
        <div className="trend-tip" role="status">
          <strong>{bucketFull(active.bucket)}</strong>
          <span>
            <i className="receipt" /> {t('dashboard.receipts')}
            <b dir="ltr">{n(Number(active.receipt) / 100)}</b>
          </span>
          <span>
            <i className="expense" /> {t('dashboard.expenses')}
            <b dir="ltr">{n(Number(active.expense) / 100)}</b>
          </span>
          <small>{tt(currency === 'USD' ? 'دالر' : 'افغانی')}</small>
        </div>
      )}
    </div>
  );
}

function Donut({ items, currency }: { items: Row[]; currency: string }) {
  const { t, tt } = useI18n();
  if (!items.length)
    return <Empty title={t('dashboard.noExpense')} description={t('dashboard.noExpenseHint')} />;
  const displayed =
    items.length > 5
      ? [
          ...items.slice(0, 4),
          {
            name: t('dashboard.otherCategories'),
            total: items
              .slice(4)
              .reduce((n, r) => n + BigInt(r.total), 0n)
              .toString(),
          },
        ]
      : items;
  const total = items.reduce((n, r) => n + BigInt(r.total), 0n);
  let start = 0;
  const colors = displayed.map((r, i) => {
    const from = start;
    start += (Number(r.total) / Number(total)) * 100;
    return `${palette[i % palette.length]} ${from}% ${start}%`;
  });
  return (
    <div className="donut-grid">
      <div
        className="donut"
        style={{ background: `conic-gradient(${colors.join(',')})` }}
        aria-label={t('dashboard.expensesByCategory')}
      >
        <div>
          <span>{t('dashboard.totalExpenses')}</span>
          <strong>{shortNum(Number(total) / 100)}</strong>
          <small>{currency}</small>
        </div>
      </div>
      <ul className="donut-legend">
        {displayed.map((r, i) => (
          <li key={r.name}>
            <i style={{ background: palette[i % palette.length] }} />
            <span>{tt(r.name)}</span>
            <strong dir="ltr">{Math.round((Number(r.total) / Number(total)) * 100)}%</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
export interface SetupProgress {
  projects: number;
  company: boolean;
  accounts: number;
  staff: number;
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
      to: '/m/employees',
      done: data.staff > 0,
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

/** The catalogue's own wording for a project status, so the badge never invents a fourth value. */
const projectStatusLabel = (status: unknown) =>
  fieldFor(modules.projects, 'status').options?.find(([value]) => value === status)?.[1] ?? 'فعال';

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
  const { t, tt } = i18n;
  const [period, setPeriod] = useState('all'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [unit, setUnit] = useState('AFN'),
    [refresh, setRefresh] = useState(0);
  const dates = period === 'custom' ? { from, to } : periodRange(period, i18n.prefs.dates);
  // The dashboard reads the header's scope — never a scope of its own. A page that answered a
  // different question from the one the top bar asks is how a figure ends up saying "this project"
  // while the report behind it said "the whole company".
  const merged = project === 'all' || project === null;
  const filters = { project: scopeValue(project), ...dates, currency: unit };
  const valid = !dates.from || !dates.to || dates.from <= dates.to;
  // The list a figure opens must be the same set the figure counted. It is, without the link
  // carrying anything: the header's picker is the one place that says which projects a page covers,
  // and every list the tiles open reads that same answer. A link with a scope of its own is how a
  // tile could promise a company-wide total and open one site's rows.
  // A workspace that has put the guide away should not keep paying for its counters.
  const wantsGuide = !hiddenGuide();
  const { data, loading, error } = useRemote<Overview>(
    valid
      ? '/api/overview' + query({ ...filters, setup: project && wantsGuide ? 'all' : undefined })
      : null,
    refresh,
  );
  const read = useMemo(() => financeReader(data?.totals ?? []), [data]);
  // The export button reports its own result: the name of the file and its size, or why it failed.
  const download = useDownload();
  const [savedFile, setSavedFile] = useState<{ name: string; bytes: number } | null>(null);
  const [fileError, setFileError] = useState('');
  const saveFinance = async () => {
    setFileError('');
    setSavedFile(null);
    try {
      setSavedFile(await download.run('finance', '/api/report-export/finance' + query(filters)));
    } catch (e) {
      setFileError(message(e));
    }
  };
  const metrics = [
    {
      label: t('dashboard.receipts'),
      icon: ArrowDownLeft,
      tone: 'blue',
      amount: read('receipt', 'AFN'),
      secondary: read('receipt', 'USD'),
      link: '/m/receipts',
    },
    {
      label: t('dashboard.expenses'),
      icon: ArrowUpRight,
      tone: 'teal',
      amount: read('expense', 'AFN'),
      secondary: read('expense', 'USD'),
      link: '/m/expenses?status=approved',
    },
    {
      label: t('dashboard.balance'),
      icon: WalletCards,
      tone: 'purple',
      amount: read('balance', 'AFN'),
      secondary: read('balance', 'USD'),
      // The balance is the same subtraction on the same scope, so the finance sheet is the page
      // that can explain it — it now follows the header too.
      link: '/reports',
    },
  ];
  return (
    <main className="page dashboard">
      {/* The dashboard prints as a whole page, so it is deliberately *not* a `.print-sheet`: that class
          means «this document is the page» and would hide every figure under the hero. Its actions and
          its setup card are screen furniture and say so with `no-print`. */}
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
          {/* A receipt belongs to one project. `project` is truthy for «همهٔ پروژه‌ها» too, so the
              button used to appear in the merged view and open a form that could not be filed: the
              records page refuses a document with no project. It is shown only when one project is
              chosen, and says where to choose one otherwise. */}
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
      <SetupGuide progress={data?.setup} role={role} />
      <section aria-label={t('dashboard.overview')}>
        <div className="section-head">
          <div>
            <h2>{t('dashboard.overview')}</h2>
            <p>{t('dashboard.overviewHint')}</p>
          </div>
          <div className="row-actions">
            {/* The same answer the header holds, and changing it here changes it there: two
                independent scope switches used to let the top bar say «یک پروژه» while the tiles
                below summed the whole company — so it is one value with two views of it. The second
                view keeps its own name for a screen reader, which otherwise announced two controls
                called «محدودهٔ پروژه» on one page with no way to tell which was which. */}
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
            <div className="period">
              <CalendarDays size={16} />
              <Select
                label={t('dashboard.period')}
                value={period}
                onChange={(v) => setPeriod(v as typeof period)}
                options={Object.entries(periodNames).map(([value, key]): [string, string] => [
                  value,
                  t(key),
                ])}
              />
            </div>
          </div>
        </div>
        {period === 'custom' && (
          <div className="panel pad date-panel">
            <Dates
              from={from}
              to={to}
              onChange={(a, b) => {
                setFrom(a);
                setTo(b);
              }}
            />
          </div>
        )}
        {!valid && <ErrorBox text={t('dashboard.badRange')} />}
        {error && <ErrorBox text={error} onRetry={() => setRefresh((v) => v + 1)} />}
        <p className="scope-caption" role="status">
          {t('dashboard.scopeCaption')}{' '}
          <strong>
            {merged
              ? t('dashboard.allProjects')
              : (projects.find((p) => p.id === project)?.name ?? t('top.noProject'))}
          </strong>
        </p>
        <div className="metrics" aria-busy={loading}>
          {metrics.map(({ label, icon: Icon, tone, amount, secondary, link }) => (
            <article className="metric" key={label}>
              <div className="metric-head">
                <span className={'metric-icon ' + tone}>
                  <Icon size={21} />
                </span>
                <Link to={link} className="metric-go" aria-label={label}>
                  <OnwardArrow />
                </Link>
              </div>
              <div className="metric-label">{label}</div>
              {/* While the figures are in flight the tile keeps its own shape: a bar where the
                  amount will be, a smaller one where the dollar figure will be. It used to print
                  «—» and then replace it with a number, so four tiles changed width at once. */}
              {loading ? (
                <div className="metric-amount metric-wait" aria-hidden="true">
                  <Skeleton width="72%" height={22} />
                </div>
              ) : (
                <div className="metric-amount">{data ? <Money value={amount} currency="AFN" /> : '—'}</div>
              )}
              <div className="metric-extra">
                {loading ? <Skeleton width={88} height={11} /> : <Money value={secondary} currency="USD" />}
                <span>{t('dashboard.toUsd')}</span>
              </div>
            </article>
          ))}
          <article className="metric">
            <div className="metric-head">
              <span className="metric-icon amber">
                <Clock3 size={21} />
              </span>
              {/* The count is the whole office; the list it opens must be the same set. */}
              <Link
                to="/m/expenses?status=pending"
                aria-label={t('dashboard.pendingAria')}
                className="metric-go"
              >
                <OnwardArrow />
              </Link>
            </div>
            <div className="metric-label">{t('dashboard.pending')}</div>
            <div className="metric-amount">
              <span className="number">{data ? i18n.n(data.pending) : '—'}</span>{' '}
              <small>{t('dashboard.documents')}</small>
            </div>
            <div className="metric-extra">
              <Badge value="pending" label={tt('نیازمند بازبینی')} />
            </div>
          </article>
        </div>
      </section>
      <section className="chart-grid" aria-label={t('dashboard.charts')}>
        <article className="panel chart-card">
          <div className="panel-head">
            <div className="panel-title">
              <span className="panel-icon">
                <Activity size={19} />
              </span>
              <div>
                <h3>{t('dashboard.flowTitle')}</h3>
                <p>{t('dashboard.flowHint')}</p>
              </div>
            </div>
            <Select
              className="currency-picker"
              label={t('dashboard.chartCurrency')}
              value={unit}
              onChange={(v) => setUnit(v as typeof unit)}
              align="end"
              options={[
                ['AFN', t('currency.afn')],
                ['USD', t('currency.usd')],
              ]}
            />
          </div>
          <div className="chart-legend">
            <span>
              <i /> {t('dashboard.receipts')}
            </span>
            <span>
              <i /> {t('dashboard.expenses')}
            </span>
          </div>
          {/* The chart area holds its height while it fills: a spinner here let the two panels
              below it slide up and then back down. The bars are the shape of the answer. */}
          {loading ? (
            <div className="chart-wait trend-wait" aria-hidden="true">
              {[54, 78, 40, 92, 66, 84, 48].map((h, i) => (
                <Skeleton key={i} width="100%" height={h} />
              ))}
            </div>
          ) : (
            <Trend items={data?.chart ?? []} currency={unit} />
          )}
          <p className="chart-note">
            {dates.from && dates.to && data?.chart.some((r) => r.bucket.length === 10)
              ? t('dashboard.dailyView')
              : t('dashboard.monthlyView')}
          </p>
        </article>
        <article className="panel chart-card">
          <div className="panel-head">
            <div className="panel-title">
              <span className="panel-icon">
                <Receipt size={18} />
              </span>
              <div>
                <h3>{t('dashboard.categories')}</h3>
                <p>{t('dashboard.categoriesHint')}</p>
              </div>
            </div>
            <span className="unit-chip">{unit}</span>
          </div>
          {loading ? (
            <div className="chart-wait donut-wait" aria-hidden="true">
              <span className="skeleton skeleton-donut" />
            </div>
          ) : (
            <Donut items={data?.categories ?? []} currency={unit} />
          )}
        </article>
      </section>
      {savedFile && (
        <div role="status" className="feedback success">
          <Check size={18} />
          <span>
            {t('records.fileSaved')
              .replace('{name}', savedFile.name)
              .replace('{size}', fileSize(savedFile.bytes, t('common.kb'), t('common.mb')))}
          </span>
          <button type="button" className="btn compact" onClick={() => setSavedFile(null)}>
            {t('common.hide')}
          </button>
        </div>
      )}
      {fileError && <ErrorBox text={fileError} />}
      <section className="panel project-section">
        <div className="panel-head">
          <div className="panel-title">
            <span className="panel-icon">
              <Building2 size={18} />
            </span>
            <div>
              <h3>{t('dashboard.projects')}</h3>
              <p>{t('dashboard.projectsHint')}</p>
            </div>
          </div>
          <button
            className="btn compact"
            disabled={download.busy === 'finance'}
            onClick={() => void saveFinance()}
            title={t('dashboard.exportHint')}
          >
            <Download size={16} />{' '}
            {download.busy === 'finance' ? t('common.preparing') : t('common.export')}
          </button>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('dashboard.colProject')}</th>
                <th>{t('dashboard.colStatus')}</th>
                {/* Every money column names its currency. The two left unnamed were AFN, so the
                    only columns that said which money they held were the two balances — a reader
                    could not tell whether «رسیدات» was afghanis or a mix. */}
                <th>{t('dashboard.colReceipts')} (AFN)</th>
                <th>{t('dashboard.colExpenses')} (AFN)</th>
                <th>{t('dashboard.colBalance')} (AFN)</th>
                <th>{t('dashboard.colBalance')} (USD)</th>
              </tr>
            </thead>
            <tbody>
              {data?.projects.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.name}</strong>
                    <small className="table-sub" dir="ltr">
                      {p.code || '—'}
                    </small>
                  </td>
                  <td>
                    <Badge value={p.status} label={tt(projectStatusLabel(p.status))} />
                  </td>
                  <td>
                    <Money value={read('receipt', 'AFN', p.id)} />
                  </td>
                  <td>
                    <Money value={read('expense', 'AFN', p.id)} />
                  </td>
                  <td>
                    <strong>
                      <Money value={read('balance', 'AFN', p.id)} />
                    </strong>
                  </td>
                  <td>
                    <Money value={read('balance', 'USD', p.id)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && !data?.projects.length && (
          <Empty title={t('dashboard.noProject')} description={t('dashboard.noProjectHint')} />
        )}
      </section>
    </main>
  );
}
