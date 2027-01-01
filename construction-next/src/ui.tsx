import {
  Component,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Eye,
  EyeOff,
  LoaderCircle,
  Plus,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { officeMonth } from '../shared/months';
import { formatFixed, formatWhole, pageSizes, wholeUnits } from '../shared/values';
import { DatePicker } from './datepicker';
import { useI18n } from './i18n';
import { layoutPx } from './zoom';
import { fieldFor, type Module } from '../shared/catalog';
import { api, message, query, useDebounce, useRemote, type Row } from './api';

/** A chevron that follows the reading direction instead of the physical screen. */
function DirChevron({ back }: { back: boolean }) {
  const Icon = back ? ChevronLeft : ChevronRight;
  return <Icon className="dir-arrow" size={16} />;
}
/**
 * An arrow that carries a meaning rather than a direction, so the reading direction draws it.
 *
 * Every one of these was a fixed `ArrowLeft` (or `ArrowRight`), which is right in Dari and Pashto and
 * wrong the moment the office switches to English: «How the trial works →» pointed left, and the way
 * back to the workspace pointed forward. The glyph is only one part of the meaning here, so the two
 * components below name the meaning — outward and back — and one CSS rule flips them in a
 * left-to-right office. They are separate from `.dir-arrow` because that one is used for the pager's
 * previous/next, which must not move with the language in the same way.
 */
export function OnwardArrow({ size = 17 }: { size?: number }) {
  return <ArrowLeft className="onward-arrow" size={size} aria-hidden="true" />;
}
export function BackArrow({ size = 17 }: { size?: number }) {
  return <ArrowRight className="back-arrow" size={size} aria-hidden="true" />;
}
/**
 * The letters a person is known by in the rail and the top bar.
 *
 * One letter was the old rule and it failed the moment the letters were not Latin: «احمد رحیمی» gave
 * a single alef, an alef is one vertical stroke, and a 35px pale tile holding one stroke read as a
 * stray `|` — a rendering fault rather than a person. Dari and Pashto initials are also drawn
 * joined, so a first letter alone can change shape. Two letters answer all of it: they are
 * unmistakably initials, and no name of the office loses its second one.
 */
export function initials(name: string) {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return [...parts[0]].slice(0, 2).join('');
  return [...parts[0]].slice(0, 1).join('') + [...parts[parts.length - 1]].slice(0, 1).join('');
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
/** A single grey placeholder bar. Its width and height come from the caller so the block sits
 * where the real text will sit. */
export function Skeleton({ width, height = 12 }: { width?: string | number; height?: number }) {
  return (
    <span
      className="skeleton"
      aria-hidden="true"
      style={{ inlineSize: width ?? '100%', blockSize: height }}
    />
  );
}

/**
 * A placeholder row: a few bars of different lengths, the way a table row reads — a short code, a
 * name, a figure. `cells` matches the real table so the columns line up before the data arrives.
 */
export function SkeletonText({ lines = 1, widths }: { lines?: number; widths?: (string | number)[] }) {
  return (
    <span className="skeleton-text">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={widths?.[i] ?? (i === lines - 1 ? '60%' : '100%')} />
      ))}
    </span>
  );
}

/**
 * A table whose first page has not arrived: the caller's own `<thead>` (it is the only part that is
 * already known) over a body of placeholder rows of the same height.
 *
 * The announcement is deliberately outside the table. The earlier version put it in a
 * visually-hidden row *inside* an `aria-hidden` body, so the one sentence that told a screen reader
 * why the page was empty was itself hidden — the loading state was silent. It is now a status line
 * beside the table, and only the decorative rows are hidden from assistive technology.
 */
export function TableSkeleton({
  head,
  rows = 6,
  cells,
  className,
}: {
  head: ReactNode;
  rows?: number;
  cells: number;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="table-scroll">
      <span className="visually-hidden" role="status">
        {t('common.loading')}
      </span>
      <table className={className} aria-busy="true">
        {head}
        <tbody aria-hidden="true" className="skeleton-rows">
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
              {Array.from({ length: cells }, (_, c) => (
                <td key={c}>
                  {/* The first column reads as a code (short), the middle ones as text of varying
                      length, and the last as the action buttons the row will hold. The row's height
                      follows the tallest cell, which on a real row is the 32px button. */}
                  <Skeleton
                    width={c === 0 ? 46 : c === cells - 1 ? 54 : c % 2 ? '72%' : '88%'}
                    height={c === cells - 1 ? 32 : 11}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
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
/**
 * The last line of defence between a bug and an empty screen.
 *
 * A render error used to unmount everything above it, so one broken label or one bad row left the
 * office staring at a white page with no sentence, no button and nothing in the tab. React still
 * logs the error for us; the reader gets the same look as any other empty state, with the one
 * action that actually helps (reload) and the error's own words behind a details toggle, so a
 * support call can start with the sentence instead of «it is white».
 */
export class ErrorBoundary extends Component<
  { children: ReactNode; onError?: (error: Error) => void },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    // Kept in the console rather than swallowed: the boundary is a net under the page, not a lid
    // over the bug.
    console.error(error, info.componentStack);
    this.props.onError?.(error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <CrashScreen error={this.state.error} onRetry={() => this.setState({ error: null })} />;
  }
}
function CrashScreen({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <main className="page">
      <div className="empty" role="alert">
        <div className="empty-icon">
          <AlertCircle size={25} />
        </div>
        <strong>{t('common.crash')}</strong>
        <span>{t('common.crashHint')}</span>
        <div className="row-actions">
          <button
            className="btn primary"
            onClick={() => {
              onRetry();
              window.location.reload();
            }}
          >
            {t('common.retry')}
          </button>
          <button className="btn" onClick={onRetry}>
            {t('common.back')}
          </button>
        </div>
        <details className="crash-detail">
          <summary>{t('common.more')}</summary>
          <code dir="ltr">{error.message}</code>
        </details>
      </div>
    </main>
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
/**
 * A figure and its currency.
 *
 * A negative amount is the one number the office must not miss — an overdrawn sarafi, a project that
 * spent more than it took in — and it was printed in the same ink as every other figure. The
 * stylesheet has had `.negative` for that purpose all along (the account cards use it by hand); this
 * is the component that draws most of the app's money, so the mark belongs here, where every figure
 * gets it. The test is on the sign of the stored integer, not on a formatted string, so the Persian
 * minus sign and the locale's digits cannot hide it.
 */
export function Money({ value, currency }: { value: unknown; currency?: string }) {
  // The office reads whole numbers: the stored hundredths stay exact, the screen shows the rounded
  // unit. The sign is read from the same rounded figure the screen prints, so a tiny negative that
  // rounds to zero is not drawn as «−0».
  const units = value == null ? 0n : wholeUnits(value, 2);
  const negative = units < 0n;
  return (
    <span className={'number money' + (negative ? ' negative' : '')} dir="ltr">
      <span>{value == null ? '—' : formatWhole(value, 2, true)}</span>
      {currency && value != null && <small>{currency}</small>}
    </span>
  );
}
/**
 * A stored month key with the office's own month beside it.
 *
 * The key is a Gregorian `YYYY-MM`, and the office month it names is read through the same pair the
 * month field writes and reads with (`shared/months`) — so a slip filed under `2026-11` says «قوس
 * ۱۴۰۵» in a Jalali office, and not «عقرب», which is what the key's own 1st would have said.
 */
export function MonthNode({ month }: { month: unknown }) {
  const { date, otherDate } = useI18n();
  const raw = String(month ?? '');
  if (!/^\d{4}-\d{2}$/.test(raw)) return <>{raw || '—'}</>;
  // The office month the key names, written on its own first day so it keeps the app's numerals and
  // its zero padding — `date()` of the month's start, cut back to the month.
  const start = officeMonth(raw, 'jalali').start;
  const keyDay = `${raw}-01`;
  return (
    <span className="date-stack">
      <time title={otherDate(keyDay)}>{date(start).slice(0, 7)}</time>
      <small className="date-alt">{otherDate(start).slice(0, 7)}</small>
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
  if (f.type === 'rate')
    return (
      <span className="number" dir="ltr">
        {formatFixed(v, 4, true)}
      </span>
    );
  if (f.type === 'decimal')
    return (
      <span className="number" dir="ltr">
        {formatWhole(v, 2, true)}
      </span>
    );
  if (f.type === 'date') return <DateNode date={v} />;
  if (f.type === 'bool') return <Badge value={v} label={v ? t('common.active') : t('common.inactive')} />;
  // A month is a value of the office's calendar, not a raw key: the payroll list printed `2026-11` in
  // a column headed «ماه معاش» on a Jalali screen, which is neither the month the clerk chose nor a
  // number anybody can read. `MonthNode` writes it the way the field above it writes it.
  if (f.type === 'month') return <MonthNode month={v} />;
  if (f.type === 'int' || name === 'doc_no' || name === 'code')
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
  // Every page prints, because every page is something the office has to hand somebody: the account
  // of a kahta, the month's payroll, the dashboard for the week's meeting. It used to be a per-screen
  // affair, so «چاپ» existed on a receipt and nowhere else — a reader who wanted the list in front of
  // them had to photograph the screen. One button here reaches every page that has a title, and the
  // stylesheet already knows how to lay a page of paper out.
  const { t } = useI18n();
  return (
    <div className="page-title">
      <div>
        {overline && <span className="overline">{overline}</span>}
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      <div className="row-actions">
        {actions}
        <PagePrintButton label={t('common.print')} />
      </div>
    </div>
  );
}
/** «چاپ» in the header of every page. Hidden on paper: a printed sheet does not offer to print. */
export function PagePrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="btn no-print"
      onClick={() => window.print()}
      title={label}
      aria-label={label}
    >
      <Printer size={17} />
      <span className="print-label">{label}</span>
    </button>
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
  total,
  size,
  onSize,
  onFirst,
  onLast,
  onGoTo,
  busy,
}: {
  page: number;
  hasMore: boolean;
  previous: () => void;
  next: () => void;
  /** How many rows are on the page being read. */
  count?: number;
  /**
   * How many rows the filter holds altogether. Given it, the pager can name the range the reader is
   * inside, the number of pages, and the last page — a cursor list otherwise offers «next» for ever
   * and a reader who wants page seven of nine has to count presses.
   */
  total?: number;
  /** The rows per page; when `onSize` is given the pager offers the shared sizes. */
  size?: number;
  onSize?: (size: number) => void;
  onFirst?: () => void;
  /** Shown only when the filter's length is known, since it needs the page count to make sense. */
  onLast?: () => void;
  /**
   * Move to a page by number. The list owns the cursors and the requests, so the pager asks rather
   * than trying to press its own buttons: `direction` says whether the reader collected the cursors
   * already (`back`, a slice) or the pages still have to be read from the server (`forward`).
   */
  onGoTo?: (page: number, direction: 'back' | 'forward') => void;
  busy?: boolean;
}) {
  const i18n = useI18n();
  const { t, n } = i18n;
  const per = size ?? pageSizes[0];
  const pages = total !== undefined ? Math.max(1, Math.ceil(total / per)) : null;
  // The range is worked out from the total, not from the rows on screen: the count of a page is 25,
  // or 3 on the last one, and reading the second number as the first made the last page claim to end
  // at a row the office does not have.
  const from = page * per + 1,
    to = total !== undefined ? Math.min((page + 1) * per, total) : (count ?? 0) + page * per;
  // A jump box is only honest when the number of pages is known; otherwise it would be a box that
  // cannot check what was typed into it.
  //
  // Going *back* is free: the cursors the reader has already used are in hand, so it is a slice of an
  // array. Going *forward* is a request per page and cannot be done from here — the cursor for the
  // page after this one is not known until this page has been read, so calling `next` three times in
  // a row would append the same cursor three times and land on the same page. The parent owns the
  // fetching, so it receives the target page instead.
  // The box is drawn only when the list can honour a jump. Without `onGoTo` the only way forward is
  // one `next` at a time, so a box that accepted «۷» would sit there and do nothing — and looping
  // `previous()` here is no better: those calls all see the same cursor, so five typed pages walked
  // back one.
  const [jump, setJump] = useState('');
  const canJump = Boolean(onGoTo) && pages !== null && pages > 1;
  // One quick step of ±5 or ±10 pages. It is the same jump as the box — it lands on a page by
  // number — and the caller is told which way to walk: backwards from the cursors already in hand,
  // forwards by reading the pages in between. A step that would leave the list is clamped, so the
  // button is a real step and never a dead end.
  const step = (by: number) => {
    if (!onGoTo || !pages) return;
    const wanted = Math.min(pages - 1, Math.max(0, page + by));
    if (wanted !== page) onGoTo(wanted, wanted < page ? 'back' : 'forward');
  };
  const goTo = () => {
    const wanted = Number(jump);
    if (!canJump || !pages || !Number.isInteger(wanted) || wanted < 1 || wanted > pages) {
      setJump('');
      return;
    }
    onGoTo!(wanted - 1, wanted - 1 < page ? 'back' : 'forward');
    setJump('');
  };
  return (
    // The pager is a tool for finding a page in the app; on paper it prints as «page 3 of 3» beside
    // rows the reader can already see the end of, which is noise on a filed document.
    <div className={'pagination no-print' + (busy ? ' busy' : '')}>
      <span>
        {total !== undefined ? (
          <>
            {n(total)} {total === 1 ? t('common.recordOne') : t('common.records')}
            {total > 0 && (
              <>
                {' · '}
                <small className="page-range">
                  {n(from)}–{n(to)}
                </small>
              </>
            )}
            {' · '}
          </>
        ) : (
          count !== undefined && (
            <>
              {n(count)} {count === 1 ? t('common.recordOne') : t('common.records')} ·{' '}
            </>
          )
        )}
        {t('common.page')} {n(page + 1)}
        {pages !== null && pages > 1 && (
          <>
            {' '}
            <small className="page-range">{t('common.ofPages').replace('{n}', n(pages))}</small>
          </>
        )}
        {pages === null && count !== undefined && count > 0 && (
          <>
            {' '}
            <small className="page-range">
              {n(page * per + 1)}–{n(page * per + count)}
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
            <Select
              className="page-size-select"
              label={t('common.perPage')}
              value={String(size)}
              onChange={(v) => onSize(Number(v) as NonNullable<typeof size>)}
              align="end"
              options={pageSizes.map((s): [string, string] => [String(s), n(s)])}
            />
          </label>
        )}
        {canJump && pages !== null && pages > 1 && (
          <span className="page-steps">
            <button
              type="button"
              className="btn compact"
              disabled={busy || page < 5}
              onClick={() => step(-5)}
              aria-label={t('common.jumpBack5')}
              title={t('common.jumpBack5')}
            >
              −5
            </button>
            <button
              type="button"
              className="btn compact"
              disabled={busy || page < 10}
              onClick={() => step(-10)}
              aria-label={t('common.jumpBack10')}
              title={t('common.jumpBack10')}
            >
              −10
            </button>
            <button
              type="button"
              className="btn compact"
              disabled={busy || page + 5 >= pages}
              onClick={() => step(5)}
              aria-label={t('common.jumpForward5')}
              title={t('common.jumpForward5')}
            >
              +5
            </button>
            <button
              type="button"
              className="btn compact"
              disabled={busy || page + 10 >= pages}
              onClick={() => step(10)}
              aria-label={t('common.jumpForward10')}
              title={t('common.jumpForward10')}
            >
              +10
            </button>
          </span>
        )}
        {canJump && (
          <label className="page-jump">
            <span>{t('common.goToPage')}</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={pages}
              value={jump}
              aria-label={t('common.goToPage')}
              placeholder={String(page + 1)}
              // Enter and the button do the same thing; blurring with a number typed in commits it,
              // because a reader who typed «7» and clicked away meant page seven.
              onChange={(e) => setJump(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  goTo();
                }
              }}
              onBlur={() => jump && goTo()}
            />
          </label>
        )}
        <button className="btn compact" disabled={!hasMore || busy} onClick={next}>
          {t('common.next')} <DirChevron back={false} />
        </button>
        {/* «آخر» can only be offered when the list can be walked there in one instruction: a cursor
            list cannot jump, and pressing `next` in a loop from here would read a cursor that has not
            arrived yet. */}
        {(onGoTo || onLast) && pages !== null && pages > 1 && (
          <button
            className="btn compact"
            disabled={busy || page + 1 >= pages}
            onClick={() => (onGoTo ? onGoTo(pages - 1, 'forward') : onLast?.())}
            aria-label={t('common.last')}
          >
            {t('common.last')}
          </button>
        )}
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
/**
 * A password box with a reveal button, in every place a password is typed — signing in, creating a
 * user, changing your own, the data screens.
 *
 * The eye is our own control, drawn inside the field, and it is there every time: relying on the
 * browser's own reveal meant it appeared once (while the field was being filled) and then vanished —
 * Chrome and Edge draw it only for a focused, non-empty field and remove it again, so the one moment
 * a reader wants to check what they typed had no button at all. It is a real `<button>` with
 * `aria-pressed`, it keeps the caret where it was, and it says what it does in every language.
 */
export function PasswordField({
  value,
  onChange,
  label,
  autoComplete = 'current-password',
  required = false,
  minLength,
  maxLength,
  title,
  placeholder,
  dir = 'ltr',
  onCaps,
  name,
  defaultValue,
}: {
  /**
   * Controlled when `value` is given. The first-run form submits its fields by name, so the field also
   * works on its own: without `value` it keeps its own state and still posts through the form.
   */
  value?: string;
  onChange?: (next: string) => void;
  name?: string;
  defaultValue?: string;
  /** Shown as the field's own caption; the caller may also print a label of its own. */
  label?: string;
  autoComplete?: 'current-password' | 'new-password';
  required?: boolean;
  minLength?: number;
  /** The server refuses more than 160 characters; the field says so before it is submitted. */
  maxLength?: number;
  title?: string;
  placeholder?: string;
  dir?: 'ltr' | 'rtl';
  /**
   * Told whether Caps Lock is on while the reader is in the field. A masked password typed with the
   * key on is refused with «wrong password», and the dots hide the reason; the caller prints the hint.
   */
  onCaps?: (on: boolean) => void;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const [own, setOwn] = useState(defaultValue ?? '');
  const current = value !== undefined ? value : own;
  const field = useRef<HTMLInputElement>(null);
  const toggle = () => {
    const input = field.current;
    const at = input?.selectionStart ?? null;
    setShown((v) => !v);
    // The caret stays where the reader left it: re-rendering as text and back must not send a person
    // typing a long password to the end of the line.
    if (input && at !== null)
      requestAnimationFrame(() => {
        input.focus();
        try {
          input.setSelectionRange(at, at);
        } catch {
          /* Some engines refuse a selection on a field that is not of a text type yet; the focus stands. */
        }
      });
  };
  return (
    <div className="password-field">
      <input
        ref={field}
        name={name}
        dir={dir}
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        title={title}
        placeholder={placeholder}
        aria-label={label}
        value={current}
        onChange={(e) => {
          if (value === undefined) setOwn(e.target.value);
          onChange?.(e.target.value);
        }}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onKeyDown={(e) => onCaps?.(e.getModifierState?.('CapsLock') ?? false)}
        onKeyUp={(e) => onCaps?.(e.getModifierState?.('CapsLock') ?? false)}
        onBlur={() => onCaps?.(false)}
      />
      <button
        type="button"
        className="password-eye"
        onClick={toggle}
        aria-pressed={shown}
        aria-label={shown ? t('common.hidePassword') : t('common.showPassword')}
        title={shown ? t('common.hidePassword') : t('common.showPassword')}
      >
        {shown ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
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
  clearable = true,
  quickAccount = false,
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
  /**
   * Offer to open a plain account on the spot for the name the reader typed.
   *
   * «گیرنده» of a receipt names whoever received the money, and the office often knows the name
   * before the account book has a row for it. Picking a type-ahead row that only some other page
   * created would mean leaving the receipt half-written; here the book opens the account (the same
   * `POST /api/data/accounts` the accounts page writes) and the receipt holds its id. The account is
   * an ordinary plain one — it carries its balance and is managed in «حساب‌ها» like every other.
   */
  quickAccount?: boolean;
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
  // A plain account opened from this picker: the name typed, the 「حساب تازه」 row, and its answer.
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const wrap = useRef<HTMLDivElement>(null),
    list = useRef<HTMLUListElement>(null);
  // Two pickers with the same label on one screen (a filter row and a dialog, say) used to build the
  // same element ids from `target` and the label, so `aria-controls` pointed at the first list and the
  // second one named a list it did not own. An id from React belongs to this control and to nothing else.
  const uid = useId(),
    listId = `${uid}-list`,
    optionId = (id: number | string) => `${uid}-opt-${id}`;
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
  // The highlight follows the list it is on: reopening after a narrow search, or a list that came back
  // with fewer rows, must not leave `active` pointing past the last option — a stale index made Enter
  // pick nothing and the arrow keys appear to do nothing at all.
  useEffect(() => {
    setActive((i) => Math.min(i, Math.max(opts.length - 1, 0)));
  }, [opts.length, open]);
  // Keyboard users never see the mouse highlight, so the row they moved to has to be scrolled into
  // view — a list taller than the box otherwise announces a row nobody can see.
  useEffect(() => {
    if (!open) return;
    const row = list.current?.children[active]?.querySelector('button');
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);
  const pick = (o: { id: number; label: string }) => {
    setPicked({ id: String(o.id), label: o.label });
    onChange(String(o.id));
    setTerm('');
    setOpen(false);
  };
  /** Open a plain account for the typed name and pick it — the receipt's «گیرنده» in one step. */
  const createAccount = async () => {
    const name = (term || chosen).trim().slice(0, 180);
    if (!name || !project) return;
    setCreating(true);
    setCreateError('');
    try {
      const account = await api<{ id: number; code: string; name: string }>(
        `/api/data/accounts` + query({ project }),
        'POST',
        { data: { name, kind: 'P' } },
      );
      pick({ id: account.id, label: `${account.code} · ${account.name}` });
    } catch (e) {
      setCreateError(message(e));
    } finally {
      setCreating(false);
    }
  };
  // «حساب تازه» is offered only on the account picker of a form that asked for it, while a name is
  // typed. It deliberately does not wait for the list to come back empty under the name: a name the
  // office types here is often close to an existing one, and the row is exactly the shortcut it was
  // asked for — the list stays beside it so an existing account is still one click away.
  const typed = (term || '').trim();
  const canCreate = quickAccount && target === 'accounts' && !!project && typed.length > 0 && !creating;
  const clear = () => {
    setPicked(null);
    onChange('');
  };
  // What the field reads. Focusing a picker that already holds a choice must keep showing that choice:
  // «open ? term : chosen» emptied the box the moment it was clicked, so a filled form looked blank at
  // the one moment the reader was checking it. `term` is only ever what the reader typed, so it wins
  // while it is there and the committed label returns when it is erased.
  const show = term || chosen;
  return (
    <div className="lookup" ref={wrap}>
      <div className={'picker' + (open ? ' open' : '') + (required && !value ? ' needed' : '')}>
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && opts[active] ? optionId(opts[active].id) : undefined}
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
            // Erasing the text erases the choice. Keeping the old id behind an empty box meant a
            // form saved a value the reader could no longer see.
            if (!e.target.value) {
              setPicked(null);
              onChange('');
            }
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
          <ul className="picker-list" id={listId} role="listbox" aria-label={label} ref={list}>
            {res.loading && !opts.length && <li className="picker-note">{t('common.loading')}</li>}
            {!res.loading && !opts.length && <li className="picker-note">{t('common.none')}</li>}
            {opts.map((o, i) => (
              <li key={o.id}>
                <button
                  type="button"
                  role="option"
                  id={optionId(o.id)}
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
            {canCreate && (
              <li>
                <button
                  type="button"
                  className="picker-create"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    void createAccount();
                  }}
                >
                  <Plus size={14} /> {t('lookup.createAccount')} «{typed}»
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
      {res.error && <small className="field-error">{res.error}</small>}
      {createError && <small className="field-error">{createError}</small>}
    </div>
  );
}
/**
 * One field of a form: a caption, the control, and whatever the field has to say about itself.
 *
 * Every form had built this by hand, and the hand-built versions disagreed. The record form drew its
 * caption as a `<span class="field-caption">`; the login form and the review dialog drew it as a
 * `<label>` wrapping the control; the date field brought a third arrangement of its own. The required
 * mark is where the disagreement became visible: `.field-caption` sat in the same rule as those
 * labels, which sets `display: grid` with a 3px gap — so «نام گیرنده *» was laid out as **two rows**,
 * the name on one line and the asterisk under it, and that field grew taller than its neighbour. The
 * grid then aligned each control against an unequal box and the form read as if three people had
 * assembled it.
 *
 * One structure fixes it for every form at once: the caption is a single line of flow (the mark can
 * never drop to a second row), the caption band has a reserved height so a field with a mark and one
 * without it start their control at the same y, and the control sits in its own box so a caption that
 * wraps to two lines in a narrow column cannot push only that one field down.
 */
export function FormField({
  label,
  required = false,
  hint,
  error,
  wide = false,
  labelFor,
  children,
}: {
  label?: string;
  required?: boolean;
  /** A quiet line under the control: a suggestion, the reason a field is disabled. */
  hint?: ReactNode;
  /** A refusal from the server, drawn in place of the hint. */
  error?: string;
  /** Span the whole form: a description, a password, a note. */
  wide?: boolean;
  /**
   * The id of the control, when the control is a bare `<input>`. The caption then *is* the control's
   * label. Controls that carry their own `aria-label` (the picker, the select, the date field) pass
   * nothing: they are already labelled, and a second label would make a screen reader say the name
   * twice.
   */
  labelFor?: string;
  children: ReactNode;
}) {
  return (
    <div className={'field' + (wide ? ' field-wide' : '') + (required ? ' field-required' : '')}>
      {label && (
        <span className="field-head">
          {labelFor ? (
            <label className="field-caption" htmlFor={labelFor}>
              {label}
              {required && (
                <b className="field-mark" aria-hidden="true">
                  {' *'}
                </b>
              )}
            </label>
          ) : (
            <span className="field-caption">
              {label}
              {required && (
                <b className="field-mark" aria-hidden="true">
                  {' *'}
                </b>
              )}
            </span>
          )}
        </span>
      )}
      <div className="field-control">{children}</div>
      {error ? (
        <small className="field-error" role="alert">
          {error}
        </small>
      ) : hint ? (
        <small className="field-hint">{hint}</small>
      ) : null}
    </div>
  );
}

/**
 * A choice from a short, fixed list — a scope, a period, a page size, a status.
 *
 * This replaces the browser's own `<select>`. Its popup cannot be styled at all: it opens as a bare
 * rectangle with a grey strip across the top, the chosen row drawn white on that grey, and on
 * Windows it ignores the page's radius, shadow and font. It looked like part of another program.
 * Here the button and the list are ordinary markup, so they follow the app's own tokens in all three
 * themes.
 *
 * It keeps everything the native control gave for free, because losing those would be a worse trade
 * than the ugly popup: the closed button is a real `<button>` in the tab order, the open list is a
 * `role="listbox"` with `aria-activedescendant`, arrows and Home/End move, Enter and Space choose,
 * Escape closes and returns focus, a click outside closes, and typing a letter jumps to the first row
 * that starts with it. `disabled` and the form's `required` still mean what they meant.
 */
export function Select({
  value,
  onChange,
  options,
  label,
  disabled = false,
  id,
  className,
  align = 'start',
}: {
  value: string;
  onChange: (next: string) => void;
  /** `[value, label]` pairs, in the order the office expects to read them. */
  options: [string, string][];
  /** The accessible name. Every one of these controls is icon-only or unlabelled on screen. */
  label: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  /** Which edge the list lines up with. Near the end of a row it opens inward instead. */
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  // The row the keyboard is on, which is not the same as the chosen row until Enter is pressed.
  const [active, setActive] = useState(() =>
    Math.max(
      options.findIndex((o) => o[0] === value),
      0,
    ),
  );
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Where the list is painted, measured from the button rather than from the control's box.
  //
  // The list used to be `position: absolute` inside the control. That is only correct while nothing
  // above it clips: inside a dialog, a card with `overflow: hidden`, or the horizontally scrolling
  // `.table-scroll`, the list was cut off — and because nothing kept it on screen it could be wider
  // than the space beside its button and push the page sideways. The same defect was fixed in the
  // date field by pinning its calendar to the viewport, and this is that arrangement, adapted: the
  // list is `position: fixed` at the measured box, flips above the button when there is no room
  // below, and pulls itself inside the window edge instead of hanging off it.
  const [placement, setPlacement] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const base = useId();
  const listId = `${base}-list`;
  const optionId = (i: number) => `${base}-opt-${i}`;
  const chosen = options.find((o) => o[0] === value);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const openList = () => {
    setActive(
      Math.max(
        options.findIndex((o) => o[0] === value),
        0,
      ),
    );
    setOpen(true);
  };
  const pick = (i: number) => {
    const o = options[i];
    if (!o) return;
    onChange(o[0]);
    close();
  };

  // A click anywhere else closes the list. Pointer-down, so it happens before the click lands on
  // whatever is underneath.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  // The list can be longer than its box (a hundred page sizes never, a hundred projects possibly),
  // so the row the keyboard moved to is scrolled into view: an active row nobody can see announces
  // a choice that is not on screen.
  useEffect(() => {
    if (!open) return;
    listRef.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  // A control that goes away while its list is open would leave the list behind, floating.
  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  // Keep the list beside its button: on first paint, while the page scrolls (a toolbar sits under a
  // sticky header that moves), when the window is resized, and when the list itself is taller than
  // the room below and has to open upwards. The width is taken from the button so the list lines up
  // with it, but it is then clamped to the window: a 320px list beside a button near the edge is what
  // used to widen the document and shove the whole page sideways.
  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null);
      return;
    }
    const place = () => {
      const box = button.current?.getBoundingClientRect();
      if (!box) return;
      // `getBoundingClientRect()` is in *screen* pixels — scaled by the interface zoom — while a
      // `position: fixed` offset and `window.innerWidth/innerHeight` are in *layout* pixels. Divide the
      // measured box by the zoom (see `src/zoom.ts`) or a list at 150% lands 50% too far from its
      // button. The list's own width and height are layout pixels already (offset*), so are not scaled.
      const margin = 8;
      const gap = 5;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const left = layoutPx(box.left);
      const top = layoutPx(box.top);
      const right = layoutPx(box.right);
      const bottom = layoutPx(box.bottom);
      const boxWidth = layoutPx(box.width);
      // A short list (three page sizes) keeps its natural height; a long one is capped, which is what
      // makes the flip decision below meaningful.
      const wanted = listRef.current?.offsetHeight ?? 0;
      const width = Math.min(Math.max(boxWidth, 168), Math.min(320, viewportWidth - margin * 2));
      const roomBelow = viewportHeight - bottom - gap - margin;
      const roomAbove = top - gap - margin;
      const flip = wanted > roomBelow && roomAbove > roomBelow;
      const maxHeight = Math.max(120, Math.min(264, flip ? roomAbove : roomBelow));
      const height = Math.min(wanted || 264, maxHeight);
      // `align="end"` lines the list up with the button's end edge; either way the result is pulled
      // back inside the window so no part of it can lie off-screen.
      const preferred = align === 'end' ? right - width : left;
      const x = Math.min(Math.max(margin, preferred), viewportWidth - width - margin);
      const y = flip ? top - gap - height : bottom + gap;
      setPlacement({ top: Math.max(margin, y), left: x, width, maxHeight });
    };
    place();
    // Scrolling raises one event per frame and each one re-measures the button; the work is folded
    // into the next paint so a fast scroll cannot turn into a queue of layouts.
    let queued = 0;
    const schedule = () => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        place();
      });
    };
    window.addEventListener('resize', schedule);
    // `true`: listen in the capture phase so a scroll inside any ancestor (the dialog body, a table's
    // own scroller) moves the list with its button instead of leaving it behind.
    window.addEventListener('scroll', schedule, true);
    return () => {
      if (queued) cancelAnimationFrame(queued);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [open, align, options.length]);

  return (
    <div className={`select${className ? ' ' + className : ''}${open ? ' open' : ''}`} ref={wrap}>
      <button
        type="button"
        id={id}
        ref={button}
        className="select-button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) return openList();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((i) => Math.min(Math.max(i + step, 0), options.length - 1));
          } else if (e.key === 'Home' || e.key === 'End') {
            if (!open) return;
            e.preventDefault();
            setActive(e.key === 'Home' ? 0 : options.length - 1);
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (open) pick(active);
            else openList();
          } else if (e.key === 'Escape') {
            if (!open) return;
            e.preventDefault();
            close();
          } else if (e.key === 'Tab') {
            // Tabbing away is leaving; the list must not stay open over the next field.
            if (open) setOpen(false);
          } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // Type-ahead, the way a native select works: the next row beginning with the letter.
            const letter = e.key.toLocaleLowerCase();
            const from = open ? active + 1 : 0;
            const ordered = [...options.slice(from), ...options.slice(0, from)];
            const hit = ordered.find((o) => o[1].toLocaleLowerCase().startsWith(letter));
            if (hit) {
              e.preventDefault();
              const i = options.indexOf(hit);
              if (open) setActive(i);
              else onChange(hit[0]);
            }
          }
        }}
      >
        <span className="select-value">{chosen?.[1] ?? ''}</span>
        <ChevronDown className="select-caret" size={14} aria-hidden="true" />
      </button>
      {open && (
        <ul
          className="select-list"
          id={listId}
          role="listbox"
          aria-label={label}
          ref={listRef}
          // Painted at the measured box rather than inside the control, so no ancestor's `overflow`
          // can clip it and nothing can push the page sideways. `visibility` keeps the first frame
          // invisible: the list has to be in the document once to be measured.
          style={{
            top: placement?.top ?? 0,
            left: placement?.left ?? 0,
            inlineSize: placement?.width,
            maxBlockSize: placement?.maxHeight,
            visibility: placement ? 'visible' : 'hidden',
          }}
        >
          {options.map(([optionValue, optionLabel], i) => (
            <li key={optionValue}>
              <button
                type="button"
                role="option"
                id={optionId(i)}
                aria-selected={optionValue === value}
                className={(i === active ? 'active' : '') + (optionValue === value ? ' chosen' : '')}
                // Pointer-down, not click: the button's own blur would otherwise close the list
                // before the click was read, which is the classic "the menu closes and nothing is
                // chosen" bug. The same reason `Lookup` uses it.
                onPointerDown={(e) => {
                  e.preventDefault();
                  pick(i);
                }}
                onPointerMove={() => setActive(i)}
              >
                <span>{optionLabel}</span>
                {optionValue === value && <Check size={14} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
export function ExportLink({ href, label }: { href: string; label?: string }) {
  const { t, tt } = useI18n();
  label ??= t('common.export');
  return (
    <a className="btn" href={href} download>
      {/* An export goes outward, to a file: the arrow follows the reading direction like the rest. */}
      <OnwardArrow />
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
