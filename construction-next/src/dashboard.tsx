import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CalendarDays,
  ChevronDown,
  Clock3,
  Download,
  Plus,
  Receipt,
  WalletCards,
} from 'lucide-react';
import { canWrite, type Role } from '../shared/catalog';
import { dayOffset, today } from '../shared/values';
import { financeReader, type FlowTotal } from '../shared/finance';
import { query, useRemote, type Project, type Row } from './api';
import { Badge, Empty, ErrorBox, Loading, Money, dateNode } from './ui';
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
const getRange = (period: string) => {
  const d = today();
  switch (period) {
    case 'today':
      return { from: d, to: d };
    case 'yesterday':
      return { from: dayOffset(d, -1), to: dayOffset(d, -1) };
    case 'week':
      return { from: dayOffset(d, -6), to: d };
    case 'month':
      return { from: d.slice(0, 7) + '-01', to: d };
    case 'year':
      return { from: d.slice(0, 4) + '-01-01', to: d };
    default:
      return { from: '', to: '' };
  }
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
function Trend({ items, currency }: { items: Row[]; currency: string }) {
  const { t } = useI18n();
  if (!items.length) return <Empty title={t('dashboard.noFlow')} description={t('dashboard.noFlowHint')} />;
  const rows = items,
    labelStep = Math.ceil(rows.length / 10);
  const max = Math.max(1, ...rows.flatMap((x) => [Number(x.receipt) / 100, Number(x.expense) / 100]));
  const interval = 10 ** Math.floor(Math.log10(max / 4));
  const top = Math.ceil(max / (4 * interval)) * 4 * interval;
  const step = 548 / rows.length,
    bar = Math.min(25, step * 0.28),
    factor = 145 / top;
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
              stroke="#e7edee"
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
          const label = row.bucket.length === 7 ? row.bucket.slice(2) : row.bucket.slice(5);
          return (
            <g key={row.bucket}>
              <title>
                {row.bucket} · {shortNum(Number(row.receipt) / 100)} {currency} /{' '}
                {shortNum(Number(row.expense) / 100)} {currency}
              </title>
              <rect x={x - bar - 2} y={163 - a} width={bar} height={a} rx="3" fill="#214762" />
              <rect x={x + 2} y={163 - b} width={bar} height={b} rx="3" fill="#3C9D8A" />
              {i % labelStep === 0 && (
                <text x={x} y="187" textAnchor="middle" className="chart-axis">
                  {label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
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
export function Dashboard({ project, role }: { project: number | null; role: Role }) {
  const i18n = useI18n();
  const { t, tt } = i18n;
  const [selection, setSelection] = useState('all'),
    [period, setPeriod] = useState('all'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [unit, setUnit] = useState('AFN'),
    [refresh, setRefresh] = useState(0);
  const dates = period === 'custom' ? { from, to } : getRange(period);
  const filters = { project: selection === 'current' ? project : 'all', ...dates, currency: unit };
  const valid = !dates.from || !dates.to || dates.from <= dates.to;
  const { data, loading, error } = useRemote<Overview>(
    valid ? '/api/overview' + query(filters) : null,
    refresh,
  );
  const read = useMemo(() => financeReader(data?.totals ?? []), [data]);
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
      link: '/reports',
    },
  ];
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
        <div className="hero-actions">
          <span className="hero-date">
            <CalendarDays size={15} />
            {dateNode(today())}
          </span>
          {canWrite(role) && project && (
            <Link to="/m/receipts?new=1" className="btn gold">
              <Plus size={18} /> {t('dashboard.newReceipt')}
            </Link>
          )}
        </div>
      </section>
      <section aria-label={t('dashboard.overview')}>
        <div className="section-head">
          <div>
            <h2>{t('dashboard.overview')}</h2>
            <p>{t('dashboard.overviewHint')}</p>
          </div>
          <div className="row-actions">
            <div className="segments" aria-label="محدودهٔ پروژه">
              <button
                className={selection === 'all' ? 'on' : ''}
                aria-pressed={selection === 'all'}
                onClick={() => setSelection('all')}
              >
                {t('dashboard.allProjects')}
              </button>
              <button
                disabled={!project}
                className={selection === 'current' ? 'on' : ''}
                aria-pressed={selection === 'current'}
                onClick={() => setSelection('current')}
              >
                {t('dashboard.currentProject')}
              </button>
            </div>
            <label className="period">
              <CalendarDays size={16} />
              <select
                aria-label={t('dashboard.period')}
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              >
                {Object.entries(periodNames).map(([value, key]) => (
                  <option key={value} value={value}>
                    {t(key)}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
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
        <div className="metrics" aria-busy={loading}>
          {metrics.map(({ label, icon: Icon, tone, amount, secondary, link }) => (
            <article className="metric" key={label}>
              <div className="metric-head">
                <span className={'metric-icon ' + tone}>
                  <Icon size={21} />
                </span>
                <Link to={link} className="metric-go" aria-label={label}>
                  <ArrowLeft size={17} />
                </Link>
              </div>
              <div className="metric-label">{label}</div>
              <div className="metric-amount">{data ? <Money value={amount} currency="AFN" /> : '—'}</div>
              <div className="metric-extra">
                {data ? <Money value={secondary} currency="USD" /> : '—'}
                <span>{t('dashboard.toUsd')}</span>
              </div>
            </article>
          ))}
          <article className="metric">
            <div className="metric-head">
              <span className="metric-icon amber">
                <Clock3 size={21} />
              </span>
              <Link
                to="/m/expenses?status=pending"
                aria-label={t('dashboard.pendingAria')}
                className="metric-go"
              >
                <ArrowLeft size={17} />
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
            <select
              className="currency-picker"
              aria-label={t('dashboard.chartCurrency')}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            >
              <option value="AFN">{t('currency.afn')}</option>
              <option value="USD">{t('currency.usd')}</option>
            </select>
          </div>
          <div className="chart-legend">
            <span>
              <i /> {t('dashboard.receipts')}
            </span>
            <span>
              <i /> {t('dashboard.expenses')}
            </span>
          </div>
          {loading ? <Loading /> : <Trend items={data?.chart ?? []} currency={unit} />}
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
          {loading ? <Loading /> : <Donut items={data?.categories ?? []} currency={unit} />}
        </article>
      </section>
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
          <a className="btn compact" href={'/api/report-export/finance' + query(filters)} download>
            <Download size={16} /> {t('common.export')}
          </a>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('dashboard.colProject')}</th>
                <th>{t('dashboard.colStatus')}</th>
                <th>{t('dashboard.colReceipts')}</th>
                <th>{t('dashboard.colExpenses')}</th>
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
                    <Badge
                      value={p.status}
                      label={tt(
                        p.status === 'active'
                          ? 'فعال'
                          : p.status === 'completed'
                            ? 'تکمیل‌شده'
                            : 'تعلیق‌شده',
                      )}
                    />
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
