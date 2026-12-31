import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useI18n } from './i18n';
import { layoutPx } from './zoom';
import {
  fromIso,
  fromJalali,
  iso,
  jalaliMonthLength,
  toJalali,
  jalaliMonthOf,
  type DateParts,
} from './i18n/jalali';

// The date field the app uses everywhere: a Jalali grid by default (Gregorian when the office
// prefers it), keyboard accessible, RTL-aware, and always storing the Gregorian ISO value so the
// server and the database never depend on the display calendar.
//
// The popup is positioned against the viewport (fixed) instead of the field box: a field inside a
// scrollable table or near the bottom of the window used to have its calendar clipped or hidden
// under the next card. It now flips above the field when there is no room below and stays inside
// the window on every screen size.

type Mode = 'date' | 'month';

interface Placement {
  top: number;
  left: number;
}

export function DatePicker({
  value,
  onChange,
  label,
  mode = 'date',
  required,
  disabled,
  id,
  name,
  min,
  max,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  mode?: Mode;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  name?: string;
  min?: string;
  max?: string;
}) {
  const i18n = useI18n();
  const { t, prefs } = i18n;
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const generated = useId();
  const fieldId = id ?? `date-${generated}`;
  const jalali = prefs.dates === 'jalali';
  const selected = value ? (mode === 'month' ? `${value}-01` : value.slice(0, 10)) : '';
  // The office's own day, not the machine's: a visit from another zone used to open the calendar
  // on yesterday and mark it as today (see `i18n.today`).
  const todayIso = i18n.today();
  const anchor = useMemo(() => {
    const base = selected || todayIso;
    return fromIso(base.length === 10 ? base : `${base.slice(0, 7)}-01`);
  }, [selected, todayIso]);
  const [cursor, setCursor] = useState(() => cursorFor(anchor, jalali));
  // The calendar follows the setting, so switching Jalali ↔ Gregorian in Settings must re-anchor
  // the grid on the same real day instead of keeping the old calendar's year and month.
  useEffect(() => setCursor(cursorFor(anchor, jalali)), [anchor.getTime(), jalali]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!wrap.current?.contains(target) && !pop.current?.contains(target)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  // Keep the calendar on-screen while the page scrolls, the window resizes, or a dialog moves.
  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null);
      return;
    }
    const place = () => {
      const field = wrap.current?.querySelector('.date-field');
      if (!field) return;
      // The measured box is in screen pixels (scaled by the interface zoom); the popup is `position:
      // fixed`, so its top/left are layout pixels. Divide by the zoom (`src/zoom.ts`) or the calendar
      // opens away from its field at any zoom but ۱۰۰٪. The popup's own size is already layout pixels.
      const box = field.getBoundingClientRect();
      const left = layoutPx(box.left);
      const top = layoutPx(box.top);
      const bottom = layoutPx(box.bottom);
      const height = pop.current?.offsetHeight ?? 344;
      const width = pop.current?.offsetWidth ?? 284;
      const gap = 6;
      const below = window.innerHeight - bottom - gap;
      const above = top - gap;
      const flip = below < height && above > below;
      const y = flip
        ? Math.max(8, Math.min(above - height, window.innerHeight - height - 8))
        : Math.min(bottom + gap, Math.max(8, window.innerHeight - height - 8));
      const x = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - width - 8));
      setPlacement({ top: y, left: x });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, cursor.year, cursor.month]);

  // A month is stored as the Gregorian month its first day falls in. In a Jalali office that is not
  // the month the reader picked: «میزان» begins on 23 September, so storing the Gregorian month of
  // the 1st stored September and every month field then named the month before — a payroll run for
  // «میزان» was saved as «شهریور» and held a month of the wrong days. The pair below is matched
  // (pick: the month the 1st falls in; display: the month whose 1st falls in this stored month, or
  // the next one when that 1st is still inside it), and every Jalali month of a year round-trips.
  const pick = (date: Date) => {
    onChange(mode === 'month' ? iso(date).slice(0, 7) : iso(date));
    setOpen(false);
  };
  const display = () => {
    if (!value) return '';
    if (mode === 'month') {
      if (jalali) {
        const p = jalaliMonthOf(value.slice(0, 7));
        return `${i18n.monthName(p.month)} ${i18n.n(p.year, { grouping: false })}`;
      }
      return `${i18n.monthName(Number(value.slice(5, 7)))} ${i18n.n(Number(value.slice(0, 4)), {
        grouping: false,
      })}`;
    }
    return i18n.date(value);
  };
  // The same day in the other calendar, written inside the field: the reading line keeps the
  // office's calendar and the note beside it lets the reader check the other one at a glance.
  // A month field shows a whole month, so its equivalent is the other calendar's month too.
  const equivalent = !value
    ? ''
    : mode === 'month'
      ? // The month the field names, written in the other calendar: the day its own month starts.
        i18n
          .otherDate(
            jalali
              ? iso(fromJalali({ ...jalaliMonthOf(value.slice(0, 7)), day: 1 }))
              : `${value.slice(0, 7)}-01`,
          )
          .slice(0, 7)
      : i18n.otherDate(value);

  const bounds = { min: min ? fromIso(min) : null, max: max ? fromIso(max) : null };
  const allowed = (d: Date) =>
    (!bounds.min || iso(d) >= iso(bounds.min)) && (!bounds.max || iso(d) <= iso(bounds.max));

  return (
    // The caption is a real <label for> and the field is its own card, so the form grid can place
    // them as two rows without nesting one label inside another.
    <div className="date-field-wrap" ref={wrap}>
      <label className="date-caption" htmlFor={fieldId}>
        {label}
        {required && (
          <b className="field-mark" aria-hidden="true">
            {' *'}
          </b>
        )}
      </label>
      <div className={'date-field' + (open ? ' open' : '')}>
        <input
          id={fieldId}
          name={name}
          readOnly
          required={required}
          disabled={disabled}
          value={display()}
          aria-describedby={equivalent ? `${fieldId}-alt` : undefined}
          placeholder={mode === 'month' ? t('picker.pickMonth') : t('picker.pickDate')}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => !disabled && setOpen((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen((v) => !v);
            }
          }}
        />
        {equivalent && (
          <span className="date-alt" id={`${fieldId}-alt`} title={display()}>
            {equivalent}
          </span>
        )}
        <button
          type="button"
          className="date-icon"
          aria-label={mode === 'month' ? t('picker.pickMonth') : t('picker.pickDate')}
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
        >
          <CalendarDays size={17} />
        </button>
        {value && !required && !disabled && (
          <button
            type="button"
            className="date-clear"
            aria-label={t('picker.clear')}
            onClick={() => onChange('')}
          >
            <X size={14} />
          </button>
        )}
        {open && (
          <div
            className={'date-pop' + (placement ? ' placed' : '')}
            ref={pop}
            role="dialog"
            aria-modal="false"
            aria-label={label}
            style={
              placement
                ? { top: `${placement.top}px`, left: `${placement.left}px` }
                : { top: 0, left: 0, visibility: 'hidden' }
            }
          >
            {mode === 'date' && (
              <CalendarGrid
                cursor={cursor}
                setCursor={setCursor}
                selected={selected}
                jalali={jalali}
                todayIso={todayIso}
                allowed={allowed}
                onPick={pick}
                onToday={() => pick(fromIso(todayIso))}
              />
            )}
            {mode === 'month' && (
              <MonthGrid
                cursor={cursor}
                setCursor={setCursor}
                selected={value}
                jalali={jalali}
                onPick={pick}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The grid cursor of whichever calendar the office chose. */
function cursorFor(date: Date, jalali: boolean): DateParts {
  if (jalali) return toJalali(date);
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

/** A weekday heading: one glyph in Dari/Pashto, two in English (Su, Mo, …). */
const firstLetter = (name: string) => (/^[A-Za-z]/.test(name) ? name.slice(0, 2) : name.slice(0, 1));

/** Kabul weeks start on Saturday, so Saturday is column 0 and Friday is the last column. */
const column = (weekday: number) => (weekday + 1) % 7;

function CalendarGrid({
  cursor,
  setCursor,
  selected,
  jalali,
  todayIso,
  allowed,
  onPick,
  onToday,
}: {
  cursor: DateParts;
  setCursor: (p: DateParts) => void;
  selected: string;
  jalali: boolean;
  /** The office's own day, so «امروز» is marked on the day the office is having. */
  todayIso: string;
  allowed: (d: Date) => boolean;
  onPick: (d: Date) => void;
  onToday: () => void;
}) {
  const { t, prefs, n, monthName, dayNames } = useI18n();
  const monthStart = jalali
    ? fromJalali({ year: cursor.year, month: cursor.month, day: 1 })
    : new Date(cursor.year, cursor.month - 1, 1);
  const days = jalali
    ? jalaliMonthLength(cursor.year, cursor.month)
    : new Date(cursor.year, cursor.month, 0).getDate();
  // The first day of a month is rarely a Saturday, so the offset is read from the real weekday.
  const start = column(monthStart.getDay());
  const selectedParts = selected ? toJalali(fromIso(selected)) : null;
  const shift = (delta: number) => {
    if (!jalali) {
      const d = new Date(cursor.year, cursor.month - 1 + delta, 1);
      setCursor({ year: d.getFullYear(), month: d.getMonth() + 1, day: 1 });
      return;
    }
    let month = cursor.month + delta,
      year = cursor.year;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    if (month > 12) {
      month = 1;
      year += 1;
    }
    setCursor({ year, month, day: 1 });
  };
  const order = [...dayNames.slice(6), ...dayNames.slice(0, 6)];
  const cells = Array.from({ length: Math.ceil((start + days) / 7) * 7 }, (_, i) => {
    const index = i - start + 1;
    return index >= 1 && index <= days ? index : null;
  });
  return (
    <>
      <div className="date-head">
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('picker.prevMonth')}
          onClick={() => shift(-1)}
        >
          <ChevronRight size={16} />
        </button>
        <strong>
          {monthName(cursor.month)} {n(cursor.year, { grouping: false })}
        </strong>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('picker.nextMonth')}
          onClick={() => shift(1)}
        >
          <ChevronLeft size={16} />
        </button>
      </div>
      <div className="date-week">
        {/* Persian-script names are distinct in their first letter; English needs two
            (Sunday/Saturday) so the row does not read as a single repeated glyph. */}
        {order.map((d) => (
          <span key={d} title={d} aria-label={d}>
            {firstLetter(d)}
          </span>
        ))}
      </div>
      <div className="date-grid">
        {cells.map((day, i) => {
          if (!day) return <span key={i} className="date-blank" />;
          const date = jalali
            ? fromJalali({ year: cursor.year, month: cursor.month, day })
            : new Date(cursor.year, cursor.month - 1, day);
          const value = iso(date);
          const isToday = value === todayIso;
          const isSelected = jalali
            ? Boolean(
                selectedParts &&
                selectedParts.year === cursor.year &&
                selectedParts.month === cursor.month &&
                selectedParts.day === day,
              )
            : value === selected;
          return (
            <button
              key={i}
              type="button"
              className={[
                'date-cell',
                isToday && 'today',
                isSelected && 'selected',
                date.getDay() === 5 && 'holiday',
              ]
                .filter(Boolean)
                .join(' ')}
              disabled={!allowed(date)}
              aria-pressed={isSelected}
              aria-current={isToday ? 'date' : undefined}
              onClick={() => onPick(date)}
            >
              {n(day)}
            </button>
          );
        })}
      </div>
      <div className="date-foot">
        <button type="button" className="text-btn" onClick={onToday}>
          {t('picker.today')}
        </button>
        <small>{prefs.timezone.replace('_', ' ')}</small>
      </div>
    </>
  );
}

function MonthGrid({
  cursor,
  setCursor,
  selected,
  jalali,
  onPick,
}: {
  cursor: DateParts;
  setCursor: (p: DateParts) => void;
  selected: string;
  jalali: boolean;
  onPick: (d: Date) => void;
}) {
  const { t, n, monthName } = useI18n();
  const current = jalali ? (selected ? toJalali(fromIso(`${selected.slice(0, 7)}-01`)) : null) : null;
  // The year on screen is the grid's own cursor in both calendars. It used to be read back out of
  // the chosen value in Gregorian mode, so the year arrows moved a number nothing displayed and
  // picking a month always wrote the year the field already had.
  const year = cursor.year;
  return (
    <>
      <div className="date-head">
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('picker.prevMonth')}
          onClick={() => setCursor({ ...cursor, year: cursor.year - 1 })}
        >
          <ChevronRight size={16} />
        </button>
        <strong>{n(year, { grouping: false })}</strong>
        <button
          type="button"
          className="icon-btn small"
          aria-label={t('picker.nextMonth')}
          onClick={() => setCursor({ ...cursor, year: cursor.year + 1 })}
        >
          <ChevronLeft size={16} />
        </button>
      </div>
      <div className="month-grid">
        {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => {
          const date = jalali ? fromJalali({ year, month, day: 1 }) : new Date(year, month - 1, 1);
          const isSelected = jalali
            ? current?.year === year && current?.month === month
            : Boolean(selected) && selected.slice(0, 7) === iso(date).slice(0, 7);
          return (
            <button
              key={month}
              type="button"
              className={'date-cell' + (isSelected ? ' selected' : '')}
              onClick={() => onPick(date)}
            >
              {monthName(month)}
            </button>
          );
        })}
      </div>
    </>
  );
}

// The two date helpers that lived here (`yesterday`, `firstOfMonth`) read the browser's clock, were
// used nowhere, and would have brought the same zone bug back to the first caller that found them.
// A range that means «this month» comes from `periodRange` in `shared/values.ts`, which reads the
// office's own calendar.
