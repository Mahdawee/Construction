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
import { formatFixed, dateLabel } from '../shared/values';
import { fieldFor, type Module } from '../shared/catalog';
import { query, useDebounce, useRemote, type Row } from './api';

export function Brand({ tiny = false }: { tiny?: boolean }) {
  return (
    <div className={`brand ${tiny ? 'tiny' : ''}`}>
      <img src="/app.svg" alt="" />
      <div>
        <strong>بنیاد</strong>
        <small>مدیریت پروژه‌های ساختمانی</small>
      </div>
    </div>
  );
}
export function Loading({ label = 'در حال بارگیری…' }: { label?: string }) {
  return (
    <div className="feedback loading" role="status">
      <LoaderCircle size={20} />
      {label}
    </div>
  );
}
export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="feedback error" role="alert">
      <AlertCircle size={18} />
      <span>{text}</span>
      {onRetry && (
        <button className="btn compact" onClick={onRetry}>
          تلاش مجدد
        </button>
      )}
    </div>
  );
}
export function Empty({
  title = 'رکوردی یافت نشد',
  description = 'فیلترها را تغییر دهید یا یک رکورد جدید ثبت کنید.',
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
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
export const dateNode = (date: unknown) =>
  date ? (
    <time title={String(date)} dateTime={String(date)}>
      {dateLabel(date)}
    </time>
  ) : (
    '—'
  );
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
  return (
    <span className={'badge ' + (tones[String(value)] || 'gray')}>
      <i />
      {label ?? String(value)}
    </span>
  );
}
export function Cell({ module: m, name, row }: { module: Module; name: string; row: Row }) {
  const f = fieldFor(m, name),
    v = row[name];
  if (v == null || v === '') return <>—</>;
  if (f.type === 'option') {
    const label = f.options?.find(([value]) => value === v)?.[1] ?? String(v);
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
  if (f.type === 'date') return <>{dateNode(v)}</>;
  if (f.type === 'bool') return <Badge value={v} label={v ? 'فعال' : 'غیرفعال'} />;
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
  label = 'جست‌وجو…',
}: {
  value: string;
  onChange: (s: string) => void;
  label?: string;
}) {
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
        <button type="button" className="clear" aria-label="پاک کردن جست‌وجو" onClick={() => onChange('')}>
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
  return (
    <div className="pagination">
      <span>
        {count !== undefined && <>{count.toLocaleString('fa-AF')} رکورد در این صفحه · </>}صفحهٔ{' '}
        {(page + 1).toLocaleString('fa-AF')}
      </span>
      <div className="row-actions">
        <button className="btn compact" disabled={!page} onClick={previous}>
          <ChevronRight size={16} /> قبلی
        </button>
        <button className="btn compact" disabled={!hasMore} onClick={next}>
          بعدی <ChevronLeft size={16} />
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
        <button type="button" className="icon-btn" onClick={onClose} aria-label="بستن">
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
  const [term, set] = useState(''),
    needle = useDebounce(term, 180);
  const res = useRemote<{ id: number; label: string }[]>(
    `/api/lookup/${target}` + query({ project, filter, q: needle }),
  );
  const remote = useRemote<{ id: number; label: string }[]>(
    value && !res.data?.some((x) => String(x.id) === value)
      ? `/api/lookup/${target}` + query({ project, selected: value })
      : null,
  );
  const opts = res.data ?? [],
    missing = value && !opts.some((x) => String(x.id) === value);
  return (
    <div className="lookup">
      <input
        type="search"
        value={term}
        onChange={(e) => set(e.target.value)}
        placeholder={`جست‌وجوی ${label}`}
        aria-label={`جست‌وجوی ${label}`}
      />
      <select
        aria-label={label}
        value={value}
        required={required}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{res.loading ? 'در حال دریافت…' : `انتخاب ${label}`}</option>
        {missing && <option value={value}>{remote.data?.[0]?.label || initial || `#${value}`}</option>}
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
export function ExportLink({ href, label = 'خروجی اکسل' }: { href: string; label?: string }) {
  return (
    <a className="btn" href={href} download>
      <ArrowLeft size={17} />
      {label}
    </a>
  );
}
export function NoProject() {
  return (
    <div className="panel">
      <Empty
        title="پروژه‌ای در دسترس نیست"
        description="از مدیر سیستم بخواهید پروژه را بسازد یا دسترسی شما را مشخص کند."
        action={<CircleHelp size={18} />}
      />
    </div>
  );
}
