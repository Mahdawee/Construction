import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  LoaderCircle,
  Search,
  X,
} from 'lucide-react';
import { formatFixed } from '../shared/values';
import { useI18n } from './i18n';
import { fieldFor, type Module } from '../shared/catalog';
import { query, useDebounce, useRemote, type Row } from './api';

/** A chevron that follows the reading direction instead of the physical screen. */
function DirChevron({ back }: { back: boolean }) {
  const Icon = back ? ChevronLeft : ChevronRight;
  return <Icon className="dir-arrow" size={16} />;
}
export function Brand({ tiny = false }: { tiny?: boolean }) {
  const { t } = useI18n();
  return (
    <div className={`brand ${tiny ? 'tiny' : ''}`}>
      <img src="/app.svg" alt="" />
      <div>
        <strong>{t('app.name')}</strong>
        <small>{t('app.tagline')}</small>
      </div>
    </div>
  );
}
export function Loading({ label }: { label?: string }) {
  const { t } = useI18n();
  label ??= t('common.loading');
  return (
    <div className="feedback loading" role="status">
      <LoaderCircle size={20} />
      {label}
    </div>
  );
}
export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="feedback error" role="alert">
      <AlertCircle size={18} />
      <span>{text}</span>
      {onRetry && (
        <button className="btn compact" onClick={onRetry}>
          {t('common.retry')}
        </button>
      )}
    </div>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  const { t } = useI18n();
  title ??= t('common.none');
  description ??= t('common.noneHint');
  return (
    <div className="empty">
      <div className="empty-icon">
        <ClipboardList size={25} />
      </div>
      <strong>{title}</strong>
      <span>{description}</span>
      {action}
    </div>
  );
}
export function Money({ value, currency }: { value: unknown; currency?: string }) {
  return (
    <span className="number money" dir="ltr">
      <span>{value == null ? '—' : formatFixed(value, 2, true)}</span>
      {currency && value != null && <small>{currency}</small>}
    </span>
  );
}
/** A month value (`2026-11` or `1405-08`) with the other calendar's month beside it. */
export function MonthNode({ month }: { month: unknown }) {
  const { date, otherDate } = useI18n();
  const raw = String(month ?? '');
  if (!/^\d{4}-\d{2}$/.test(raw)) return <>{raw || '—'}</>;
  const first = `${raw}-01`;
  return (
    <span className="date-stack">
      <time title={date(first)}>{date(first).slice(0, 7)}</time>
      <small className="date-alt">{otherDate(first).slice(0, 7)}</small>
    </span>
  );
}
export const monthNode = (month: unknown) => <MonthNode month={month} />;

/**
 * A date anywhere the app uses a calendar. The office's own calendar is the reading line; the other
 * one sits under it in a muted, smaller weight so a document can always be cross-checked against a
 * Gregorian bill or a Jalali register. `compact` is for dense tables, where the alternate date drops
 * the year to keep the column narrow.
 */
export function DateNode({ date, alt = true }: { date: unknown; alt?: boolean }) {
  const { date: show, input, altDate } = useI18n();
  if (!date) return <>—</>;
  const label = show(date);
  const other = altDate(date);
  // `dateTime` carries the machine-readable ISO value for assistive tools and exports; the tooltip
  // repeats both readings, so hovering never leaks a calendar the office did not choose.
  return (
    <span className="date-stack">
      <time title={other ? `${label} · ${other}` : label} dateTime={input(date) || undefined}>
        {label}
      </time>
      {alt && other && <small className="date-alt">{other}</small>}
    </span>
  );
}
export const dateNode = (date: unknown) => <DateNode date={date} />;
const tones: Record<string, string> = {
  approved: 'green',
  active: 'green',
  present: 'green',
  true: 'green',
  completed: 'blue',
  rejected: 'red',
  absent: 'red',
  terminated: 'gray',
  false: 'gray',
  inactive: 'gray',
  pending: 'amber',
  recheck: 'amber',
  maintenance: 'amber',
  holiday: 'blue',
  payment: 'blue',
  work: 'green',
  suspended: 'amber',
};
export function Badge({ value, label }: { value: unknown; label?: string }) {
  const { tt } = useI18n();
  return (
    <span className={'badge ' + (tones[String(value)] || 'gray')}>
      <i />
      {label ? tt(label) : String(value)}
    </span>
  );
}
export function Cell({ module: m, name, row }: { module: Module; name: string; row: Row }) {
  const { tt, t } = useI18n();
  const f = fieldFor(m, name),
    v = row[name];
  if (v == null || v === '') return <>—</>;
  if (f.type === 'option') {
    const label = tt(f.options?.find(([value]) => value === v)?.[1] ?? String(v));
    return name === 'status' ||
      name === 'approval_status' ||
      (name === 'kind' && m.table === 'settlements') ? (
      <Badge value={v} label={label} />
    ) : (
      <>{label}</>
    );
  }
  if (f.type === 'ref') return <>{row[name + '_label'] || `#${v}`}</>;
  if (f.type === 'money')
    return (
      <Money value={v} currency={name === 'equivalent_amount' ? row.equivalent_currency : row.currency} />
    );
  if (f.type === 'decimal' || f.type === 'rate')
    return (
      <span className="number" dir="ltr">
        {formatFixed(v, f.type === 'rate' ? 4 : 2, true)}
      </span>
    );
  if (f.type === 'date') return <DateNode date={v} />;
  if (f.type === 'bool') return <Badge value={v} label={v ? t('common.active') : t('common.inactive')} />;
  if (f.type === 'month' || f.type === 'int' || name === 'doc_no' || name === 'code')
    return <bdi className="number">{String(v)}</bdi>;
  return (
    <span className="cell-truncate" title={typeof v === 'string' ? v : undefined}>
      {String(v)}
    </span>
  );
}
export function PageTitle({
  overline,
  title,
  detail,
  actions,
}: {
  overline?: string;
  title: string;
  detail?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        {overline && <span className="overline">{overline}</span>}
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {actions && <div className="row-actions">{actions}</div>}
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (s: string) => void;
  label?: string;
}) {
  const { t } = useI18n();
  label ??= t('common.search');
  return (
    <label className="searchbox">
      <Search size={18} />
      <input
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
      />
      {value && (
        <button type="button" className="clear" aria-label={t('common.clear')} onClick={() => onChange('')}>
          <X size={15} />
        </button>
      )}
    </label>
  );
}
export function Pager({
  page,
  hasMore,
  previous,
  next,
  count,
}: {
  page: number;
  hasMore: boolean;
  previous: () => void;
  next: () => void;
  count?: number;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <div className="pagination">
      <span>
        {count !== undefined && (
          <>
            {i18n.n(count)} {t('common.records')} ·{' '}
          </>
        )}
        {t('common.page')} {i18n.n(page + 1)}
      </span>
      <div className="row-actions">
        <button className="btn compact" disabled={!page} onClick={previous}>
          <DirChevron back /> {t('common.previous')}
        </button>
        <button className="btn compact" disabled={!hasMore} onClick={next}>
          {t('common.next')} <DirChevron back={false} />
        </button>
      </div>
    </div>
  );
}
export function Dialog({
  title,
  hint,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  hint?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null),
    titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    d.showModal();
    return () => {
      d.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={'dialog ' + (wide ? 'wide' : '')}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head no-print">
        <div>
          <h2 id={titleId}>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label={t('common.close')}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Lookup({
  target,
  filter,
  project,
  value,
  label,
  initial,
  onChange,
  required,
}: {
  target: string;
  filter?: string;
  project?: number | null;
  value: string;
  label: string;
  initial?: string;
  onChange: (s: string) => void;
  required?: boolean;
}) {
  const { t, tt } = useI18n();
  const [term, set] = useState(''),
    needle = useDebounce(term, 180);
  // `selected` rides along with the search, so a form never needs a second request just to name
  // the row it already holds.
  const res = useRemote<{ id: number; label: string }[]>(
    `/api/lookup/${target}` + query({ project, filter, q: needle, selected: value || undefined }),
  );
  const opts = res.data ?? [],
    missing = value && !opts.some((x) => String(x.id) === value);
  return (
    <div className="lookup">
      <input
        type="search"
        value={term}
        onChange={(e) => set(e.target.value)}
        placeholder={`${t('common.search')} ${tt(label)}`}
        aria-label={`${t('common.search')} ${label}`}
      />
      <select
        aria-label={label}
        value={value}
        required={required}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{res.loading ? t('common.loading') : `${t('common.search')} ${tt(label)}`}</option>
        {missing && <option value={value}>{initial || `#${value}`}</option>}
        {opts.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {res.error && <small className="field-error">{res.error}</small>}
    </div>
  );
}
export function ExportLink({ href, label }: { href: string; label?: string }) {
  const { t, tt } = useI18n();
  label ??= t('common.export');
  return (
    <a className="btn" href={href} download>
      <ArrowLeft size={17} />
      {tt(label)}
    </a>
  );
}
export function NoProject() {
  const { t } = useI18n();
  return (
    <div className="panel">
      <Empty
        title={t('dashboard.noProject')}
        description={t('dashboard.noProjectHint')}
        action={<CircleHelp size={18} />}
      />
    </div>
  );
}
