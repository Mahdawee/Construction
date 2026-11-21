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
import { formatFixed, pageSizes } from '../shared/values';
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
/**
 * The foot of a paged list.
 *
 * A cursor list cannot count its pages ahead of time without walking them (and a count that is one
 * query away is a count that goes stale between two saves), so the pager is honest about what it
 * knows: how many rows are on this page, which page this is, the size the reader chose, and whether
 * there is more. Three things it used to get wrong:
 *
 *  - `count` was the number of rows *on this page*, so the line read «۲۵ رکورد در این صفحه» on
 *    every page and never said where the reader was in the list;
 *  - a size could not be chosen at all: one number was baked into each list;
 *  - stepping back was a stack of cursors held in the page's own state, so a list that reset the
 *    stack on any filter change also forgot `hasMore` — while the page number kept counting up.
 *
 * Now the size is the reader's, it is reported back to the caller so the next request asks for the
 * same number, and «صفحهٔ ۳» is the page the screen is actually showing.
 */
export function Pager({
  page,
  hasMore,
  previous,
  next,
  count,
  size,
  onSize,
  onFirst,
  busy,
}: {
  page: number;
  hasMore: boolean;
  previous: () => void;
  next: () => void;
  count?: number;
  /** The rows per page; when `onSize` is given the pager offers the shared sizes. */
  size?: number;
  onSize?: (size: number) => void;
  onFirst?: () => void;
  busy?: boolean;
}) {
  const i18n = useI18n();
  const { t, n } = i18n;
  return (
    <div className={'pagination' + (busy ? ' busy' : '')}>
      <span>
        {count !== undefined && (
          <>
            {n(count)} {count === 1 ? t('common.recordOne') : t('common.records')} ·{' '}
          </>
        )}
        {t('common.page')} {n(page + 1)}
        {count !== undefined && count > 0 && (
          <>
            {' '}
            <small className="page-range">
              {n(page * (size ?? pageSizes[0]) + 1)}–{n(page * (size ?? pageSizes[0]) + count)}
            </small>
          </>
        )}
      </span>
      <div className="row-actions">
        {onFirst && (
          <button
            className="btn compact"
            disabled={!page || busy}
            onClick={onFirst}
            aria-label={t('common.first')}
          >
            {t('common.first')}
          </button>
        )}
        <button className="btn compact" disabled={!page || busy} onClick={previous}>
          <DirChevron back /> {t('common.previous')}
        </button>
        {onSize && (
          <label className="page-size">
            <span>{t('common.perPage')}</span>
            <select
              value={size}
              aria-label={t('common.perPage')}
              onChange={(e) => onSize(Number(e.target.value))}
            >
              {pageSizes.map((s) => (
                <option key={s} value={s}>
                  {n(s)}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="btn compact" disabled={!hasMore || busy} onClick={next}>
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
    // Whatever opened the dialog gets the focus back when it closes, so closing a record form does
    // not drop a keyboard user at the top of the page with the whole rail to tab through again.
    const opener = document.activeElement as HTMLElement | null;
    d.showModal();
    return () => {
      d.close();
      opener?.focus?.();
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
/**
 * One control for choosing a related record — a Kahta account, a machine, a contract, a category.
 *
 * It used to be a search box *plus* a dropdown side by side: the dropdown was already a search (the
 * browser filters a <select> as you type its first letters) so the two boxes competed for the same
 * label and the same width. Now the field itself is the search: type and it filters the list, pick a
 * row and the field shows that row's name, `Esc` or the × clears it. The list is still fetched while
 * you type, so a long ledger with hundreds of accounts stays usable.
 */
export function Lookup({
  target,
  filter,
  project,
  value,
  label,
  initial,
  onChange,
  required,
  clearable = true,
}: {
  target: string;
  filter?: string;
  project?: number | null;
  value: string;
  label: string;
  initial?: string;
  onChange: (s: string) => void;
  required?: boolean;
  /** Some pickers are a required choice with no "none" answer (a payroll month, a report subject). */
  clearable?: boolean;
}) {
  const { t, tt } = useI18n();
  const [term, setTerm] = useState('');
  // The text the user is typing is kept apart from the committed choice: while it is non-empty the
  // list follows it, and as soon as a row is picked the field goes back to showing that row.
  const [picked, setPicked] = useState<{ id: string; label: string } | null>(
    value && initial ? { id: value, label: initial } : null,
  );
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const needle = useDebounce(term, 180);
  // `selected` rides along with the search, so a form never needs a second request just to name the
  // row it already holds.
  // A picker that is closed is not asking anything. Opening it (or typing in it) is what fetches the
  // list, so a form with four pickers costs no lookup requests until a list is actually looked at.
  // The one exception is a form that already holds a choice: it asks once for that row's label, so the
  // field can show the name without the whole list being pulled.
  const [everOpened, setEverOpened] = useState(false);
  const labelled = Boolean(value && !initial);
  useEffect(() => {
    if (labelled) setEverOpened(true);
  }, [labelled]);
  const res = useRemote<{ id: number; label: string }[]>(
    open || everOpened
      ? `/api/lookup/${target}` + query({ project, filter, q: needle, selected: value || undefined })
      : null,
  );
  const opts = res.data ?? [];
  const chosen = picked && picked.id === value ? picked.label : (initial ?? '');
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) {
        setOpen(false);
        setTerm('');
      }
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  // A late answer must not overwrite a choice the user just made for a different record.
  useEffect(() => {
    setActive(0);
  }, [needle]);
  const pick = (o: { id: number; label: string }) => {
    setPicked({ id: String(o.id), label: o.label });
    onChange(String(o.id));
    setTerm('');
    setOpen(false);
  };
  const clear = () => {
    setPicked(null);
    onChange('');
  };
  const show = open ? term : chosen;
  return (
    <div className="lookup" ref={wrap}>
      <div className={'picker' + (open ? ' open' : '') + (required && !value ? ' needed' : '')}>
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${target}-${label}-list`}
          autoComplete="off"
          aria-label={label}
          aria-required={required || undefined}
          value={show}
          placeholder={`${t('common.search')} ${tt(label)}`}
          onFocus={() => {
            setOpen(true);
            setEverOpened(true);
          }}
          onChange={(e) => {
            setTerm(e.target.value);
            setOpen(true);
            setEverOpened(true);
            if (!e.target.value) setPicked(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              setActive((i) =>
                Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), Math.max(opts.length - 1, 0)),
              );
            } else if (e.key === 'Enter' && open && opts[active]) {
              e.preventDefault();
              pick(opts[active]);
            } else if (e.key === 'Escape') {
              setOpen(false);
              setTerm('');
            }
          }}
        />
        {clearable && value && !open && (
          <button type="button" className="picker-clear" aria-label={t('common.clear')} onClick={clear}>
            <X size={14} />
          </button>
        )}
        {open && (
          <ul className="picker-list" id={`${target}-${label}-list`} role="listbox" aria-label={label}>
            {res.loading && !opts.length && <li className="picker-note">{t('common.loading')}</li>}
            {!res.loading && !opts.length && <li className="picker-note">{t('common.none')}</li>}
            {opts.map((o, i) => (
              <li key={o.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={String(o.id) === value}
                  className={i === active ? 'active' : String(o.id) === value ? 'chosen' : ''}
                  onPointerDown={(e) => {
                    // Pointer-down, not click: the input's blur would close the list first.
                    e.preventDefault();
                    pick(o);
                  }}
                >
                  {o.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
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
export function NoProject({ merged = false }: { merged?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="panel">
      <Empty
        title={merged ? t('common.needsProject') : t('dashboard.noProject')}
        description={merged ? t('common.needsProjectHint') : t('dashboard.noProjectHint')}
        action={<CircleHelp size={18} />}
      />
    </div>
  );
}
