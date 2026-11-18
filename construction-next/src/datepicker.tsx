import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useI18n } from './i18n';
import {
  addDays,
  fromIso,
  fromJalali,
  iso,
  jalaliMonthLength,
  toJalali,
  type DateParts,
} from './i18n/jalali';

// The date field the app uses everywhere: a Jalali grid by default (Gregorian when the office
// prefers it), keyboard accessible, RTL-aware, and always storing the Gregorian ISO value so the
// server and the database never depend on the display calendar.

type Mode = 'date' | 'month';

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
  const wrap = useRef<HTMLDivElement>(null);
  const generated = useId();
  const fieldId = id ?? `date-${generated}`;
  const jalali = prefs.dates === 'jalali';
  const selected = value ? (mode === 'month' ? `${value}-01` : value.slice(0, 10)) : '';
  const todayIso = iso(new Date());
  const anchor = useMemo(() => {
    const base = selected || todayIso;
    return fromIso(base.length === 10 ? base : `${base.slice(0, 7)}-01`);
  }, [selected, todayIso]);
  const [cursor, setCursor] = useState(() => toJalali(anchor));
  useEffect(() => setCursor(toJalali(anchor)), [anchor.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const pick = (date: Date) => {
    onChange(mode === 'month' ? iso(date).slice(0, 7) : iso(date));
    setOpen(false);
  };
  const display = () => {
    if (!value) return '';
    if (mode === 'month') {
      if (jalali) {
        const p = toJalali(fromIso(`${value.slice(0, 7)}-01`));
        return `${i18n.monthName(p.month)} ${i18n.n(p.year)}`;
      }
      return `${i18n.monthName(Number(value.slice(5, 7)))} ${i18n.n(Number(value.slice(0, 4)))}`;
    }
    return i18n.date(value);
  };

  const todayParts = toJalali(fromIso(todayIso));
  const bounds = { min: min ? fromIso(min) : null, max: max ? fromIso(max) : null };
  const allowed = (d: Date) =>
    (!bounds.min || iso(d) >= iso(bounds.min)) && (!bounds.max || iso(d) <= iso(bounds.max));

  return (
    <div className="field" ref={wrap}>
      <label htmlFor={fieldId}>{label}</label>
      <div className={'date-field' + (open ? ' open' : '')}>
        <input
          id={fieldId}
          name={name}
          readOnly
          required={required}
          disabled={disabled}
          value={display()}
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
          <div className="date-pop" role="dialog" aria-modal="false" aria-label={label}>
            {mode === 'date' && (
              <CalendarGrid
                cursor={cursor}
                setCursor={setCursor}
                selected={selected}
                today={todayParts}
                jalali={jalali}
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

function CalendarGrid({
  cursor,
  setCursor,
  selected,
  today,
  jalali,
  allowed,
  onPick,
  onToday,
}: {
  cursor: DateParts;
  setCursor: (p: DateParts) => void;
  selected: string;
  today: DateParts;
  jalali: boolean;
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
  // Kabul weeks start on Saturday; other zones follow the locale's first day where sensible.
  const start = jalali ? 6 : monthStart.getDay();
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
          {monthName(cursor.month)} {n(cursor.year)}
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
        {order.map((d) => (
          <span key={d} title={d}>
            {d.slice(0, 1)}
          </span>
        ))}
      </div>
      <div className="date-grid">
        {cells.map((day, i) => {
          if (!day) return <span key={i} className="date-blank" />;
          const date = jalali
            ? fromJalali({ year: cursor.year, month: cursor.month, day })
            : new Date(cursor.year, cursor.month - 1, day);
          const parts = { year: cursor.year, month: cursor.month, day };
          const isToday =
            parts.year === today.year && parts.month === today.month && parts.day === today.day;
          const isSelected =
            !!selectedParts &&
            selectedParts.year === parts.year &&
            selectedParts.month === parts.month &&
            selectedParts.day === parts.day;
          const friday = jalali ? (start + day - 1) % 7 === 0 : date.getDay() === 5;
          return (
            <button
              key={i}
              type="button"
              className={['date-cell', isToday && 'today', isSelected && 'selected', friday && 'holiday']
                .filter(Boolean)
                .join(' ')}
              disabled={!allowed(date)}
              aria-pressed={isSelected}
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
  const current = selected ? (jalali ? toJalali(fromIso(`${selected.slice(0, 7)}-01`)) : null) : null;
  const yearOf = () => (jalali ? cursor.year : (selected && Number(selected.slice(0, 4))) || cursor.year);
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
        <strong>{n(cursor.year)}</strong>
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
          const date = jalali
            ? fromJalali({ year: cursor.year, month, day: 1 })
            : new Date(yearOf(), month - 1, 1);
          const isSelected = jalali
            ? current?.year === cursor.year && current?.month === month
            : selected.slice(0, 7) === iso(date).slice(0, 7);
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

/** Convenience helpers used by search bars that filter a range. */
export const yesterday = () => iso(addDays(new Date(), -1));
export const firstOfMonth = () => `${iso(new Date()).slice(0, 7)}-01`;
