import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  BookOpenCheck,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  Download,
  FileText,
  Layers,
  Moon,
  NotebookPen,
  Printer,
  Save,
  Truck,
} from 'lucide-react';
import { accountKinds, canWrite, currencies, fieldFor, marks, modules } from '../shared/catalog';
import { currentMonthKey } from '../shared/months';
import { formatFixed, today } from '../shared/values';
import { api, message, query, scopeValue, useRemote, type Row, type Scope, type Session } from './api';
import type { FlowTotal } from '../shared/finance';
import { type Overview } from './dashboard';
import { useI18n, type Key } from './i18n';
import { DatePicker } from './datepicker';
import { financeLines, financeReader } from '../shared/finance';
import { DocumentHeading, Signatures } from './records';
import { fileSize, useDownload } from './download';
import {
  Badge,
  Cell,
  Dialog,
  Empty,
  ErrorBox,
  Loading,
  Lookup,
  Money,
  NoProject,
  PageTitle,
  Select,
  TableSkeleton,
  dateNode,
  monthNode,
  Dates,
} from './ui';

/**
 * Attendance of a whole month, edited a cell at a time.
 *
 * People and machines share one grid: a click on a day walks that cell through the marks
 * (حاضر → غایب → مرخصی → رخصتی → خالی), a right click goes back one step, and the header of a row fills
 * the whole month with one mark. Nothing reaches the server until «ثبت حاضری» is pressed, so a month is
 * one deliberate save — and the payroll that reads it can only ever see a whole month.
 */
const markTone: Record<string, string> = {
  present: 'in',
  absent: 'out',
  leave: 'leave',
  holiday: 'holiday',
};
const nextMark = (current: string | null | undefined) => {
  const order = ['present', 'absent', 'leave', 'holiday'];
  if (!current) return order[0];
  const i = order.indexOf(current);
  return i === -1 || i === order.length - 1 ? null : order[i + 1];
};
type Cell = {
  status: string | null;
  version: number | null;
  /** The day's own note. The day screen edits it; the month grid leaves it as the record has it. */
  notes?: string | null;
};
type Grid = {
  mode: string;
  /** The grid covers every project the reader may open: a report, not a place to mark people. */
  merged?: boolean;
  date?: string;
  month?: string;
  days?: { date: string; weekday: number }[];
  rows: Row[];
  machines: Row[];
};
export function Attendance({ project, session }: { project: Scope; session: Session }) {
  const i18n = useI18n();
  const { t, tt } = i18n;
  // One project is a workplace to mark; every project is a report over all of them. A person's mark
  // belongs to the project that employes them, so the merged grid is read-only by design.
  const merged = project === 'all';
  const single = typeof project === 'number' ? project : null;
  const [mode, setMode] = useState('month'),
    [date, setDate] = useState(today()),
    // «این ماه» is the office's month, not the Gregorian one: on 10 November a Jalali office is in
    // «عقرب», which is filed as `2026-10`. Opening `2026-11` showed a month that had not begun.
    [month, setMonth] = useState(currentMonthKey(session.company?.calendar ?? 'gregorian')),
    [rev, setRev] = useState(0);
  // The edits live here until they are saved: `person:date` → the mark to write (null clears it).
  const [edits, setEdits] = useState<Record<string, Cell>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [flash, setFlash] = useState('');
  const editable = canWrite(session.user!.role) && !merged;
  // Moving to another month, day or project starts a fresh grid, so any mark typed but not yet
  // saved would vanish without a word. The grid is held until the reader says which they meant.
  const [pending, setPending] = useState<null | (() => void)>(null);
  const ask = (move: () => void) => {
    if (Object.keys(edits).length) setPending(() => move);
    else move();
  };
  const relayout = (next: () => void) => {
    setEdits({});
    setError('');
    setFlash('');
    next();
  };
  // The header's picker is a change of grid like the month and the day are, and it used to be the one
  // move that threw unsaved marks away without a word — with the next save then aimed at the wrong
  // project and refused. It cannot offer «ذخیره و رفتن» the way a month change does: the marks were
  // made in the project that was on screen, and the picker has already left it, so they are dropped
  // and the reader is told how many belonged to the old project.
  const [lost, setLost] = useState(0);
  const seenProject = useRef(project);
  useEffect(() => {
    if (seenProject.current === project) return;
    seenProject.current = project;
    // A guard dialog about a month or a day belongs to the grid that was replaced here.
    setPending(null);
    const count = Object.keys(edits).length;
    if (!count) return;
    setEdits({});
    setLost(count);
  }, [project, edits]);
  const r = useRemote<Grid>(
    project !== null && (mode === 'day' ? date : month)
      ? '/api/attendance' + query({ project, date, mode, month })
      : null,
    rev,
  );
  const dirty = Object.keys(edits).length > 0;
  // A cell can be a mark or a clear; saying «۵ تغییر» for five cleared days read as five new marks.
  const clearedEdits = Object.values(edits).filter((c) => c.status === null).length;
  // A row's own record decides a cell; an edit in this session wins over it.
  //
  // A month asks for the whole grid at once, so its rows carry a map of day → mark (`marks`) and
  // day → version. A single day has one mark per row and the server answers it flat (`status`,
  // `version`). Reading only the map made the day screen forget every mark that was already saved —
  // each person showed as «ثبت نشده» over a saved mark — and sent no version with the change, so the
  // first correction of a day was always refused with «حاضری تغییر کرده است». Both shapes are read.
  /** What the server recorded for a cell, before anything typed in this session. */
  const recorded = (row: Row, day: string) =>
    (row.marks?.[day] ?? (mode === 'day' ? (row.status ?? null) : null)) as string | null;
  const markOf = (row: Row, day: string) =>
    edits[`${row.kind}:${row.id}:${day}`]?.status ?? recorded(row, day);
  const versionOf = (row: Row, day: string) =>
    edits[`${row.kind}:${row.id}:${day}`]?.version ??
    row.versions?.[day] ??
    (mode === 'day' ? (row.version ?? null) : null);
  const setMark = (row: Row, day: string, status: string | null) => setCell(row, day, status);
  /**
   * The note the day screen shows for one row: what this session typed, else what the day record
   * carries.
   *
   * The day table has always had a «یادداشت» column and the server has always accepted a note with a
   * mark, but nothing on the screen could write one — the column only ever echoed a note that had
   * been put there by another path, so it read as a broken field. Writing it here goes through the
   * same cell the mark does, so one save carries both and the version lock covers both.
   */
  const noteOf = (row: Row, day: string) => {
    const edit = edits[`${row.kind}:${row.id}:${day}`];
    return edit && edit.notes !== undefined ? (edit.notes ?? '') : String(row.notes ?? '');
  };
  const setNote = (row: Row, day: string, notes: string) =>
    setEdits((old) => {
      const next = { ...old };
      write(next, row, day, markOf(row, day), notes);
      return next;
    });
  const cycle = (row: Row, day: string) => setMark(row, day, nextMark(markOf(row, day)));
  const backwards = (row: Row, day: string) => {
    const order = ['present', 'absent', 'leave', 'holiday'];
    const i = order.indexOf(markOf(row, day) ?? '');
    setMark(row, day, i <= 0 ? null : order[i - 1]);
  };
  /**
   * Record a mark for one cell, unless it is already what the cell says.
   *
   * Returning a cell to the mark it already had is not an edit: it used to stay in the map, so the
   * save button stayed lit, «۳ تغییر» counted cells nobody had changed, and the save wrote them all
   * again. An empty cell set to empty is the same story, and the server refuses a clear of a day
   * that was never recorded (it asks for the row to be active and present, and a fresh cell carries
   * no version), so sending those at all was one refused save for a grid with nothing to change.
   */
  const write = (
    next: Record<string, Cell>,
    row: Row,
    day: string,
    status: string | null,
    notes?: string,
  ) => {
    const key = `${row.kind}:${row.id}:${day}`;
    const kept = status === recorded(row, day);
    // A cell put back to what the server already holds is no longer an edit — and an empty cell set
    // to empty is not one either, whatever the screen says. A note is an edit of its own: changing it
    // without touching the mark still has to reach the server.
    const field = notes === undefined ? undefined : notes;
    const sameNote = field === undefined || field === String(row.notes ?? '');
    if (kept && sameNote) delete next[key];
    else
      next[key] = {
        status,
        version: versionOf(row, day),
        ...(field === undefined ? {} : { notes: field }),
      };
  };
  const setCell = (row: Row, day: string, status: string | null) =>
    setEdits((old) => {
      const next = { ...old };
      write(next, row, day, status);
      return next;
    });
  /** Fill a whole row, a whole day, or the whole month with one mark. */
  const fill = (rows: Row[], days: string[], status: string | null) =>
    setEdits((old) => {
      const next = { ...old };
      for (const row of rows) for (const day of days) write(next, row, day, status);
      return next;
    });
  /**
   * Saves the marks on screen and says whether it worked.
   *
   * «ذخیره و رفتن» used to move to the next month whatever the save answered: a refused save (a
   * stale version, a closed month) cleared the edits and left the reader on the new grid, and the
   * marks they had just typed were gone with a red line they had already scrolled past. The caller
   * only moves when this returns true.
   */
  const save = async () => {
    setBusy(true);
    setError('');
    setFlash('');
    try {
      const cells = Object.entries(edits).map(([key, cell]) => {
        const [kind, id, day] = key.split(':');
        return {
          kind,
          id,
          status: cell.status,
          date: day,
          version: cell.version,
          // Only a cell the day screen touched carries a note; the month grid's cells leave the
          // record's own note alone (`undefined`, not `null`, which the server reads as "clear it").
          ...(cell.notes === undefined ? {} : { notes: cell.notes || null }),
        };
      });
      const data = await api<{ saved: number; cleared: number }>(
        '/api/attendance' + query({ project: single }),
        'POST',
        { mode, month, date, cells },
      );
      setEdits({});
      setRev((v) => v + 1);
      setFlash(
        t('ops.attendanceSaved')
          .replace('{n}', i18n.n(data.saved))
          .replace('{c}', i18n.n(data.cleared ?? 0)),
      );
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const days = mode === 'month' ? (r.data?.days ?? []) : [];
  const everyone = [...(r.data?.rows ?? []), ...(r.data?.machines ?? [])];
  // Friday is the office's rest day, so a Friday nobody has marked reads as «رخصتی» — the same mark
  // the office gives it when it does mark it (the seed and the smoke run both write `holiday` on
  // Fridays). It is a *default*, not a record: it is drawn hollow, it is never pushed into `edits`,
  // and «رخصت جمعه» is the one deliberate button that writes it into the month. Showing it without
  // saving it keeps the wage honest too — an unrecorded day and a holiday are both "not present".
  const fridays = days.filter((d) => d.weekday === 5).map((d) => d.date);
  const todayIso = today();
  return (
    <main className="page attendance-page">
      <PageTitle
        overline={t('ops.hr')}
        title={t('ops.attendanceTitle')}
        detail={t('ops.attendanceHint')}
        actions={
          editable && single ? (
            <button className="btn primary" disabled={busy || !dirty} onClick={() => void save()}>
              <Save size={18} /> {busy ? t('common.saving') : t('ops.saveAttendance')}
            </button>
          ) : null
        }
      />
      {project === null ? (
        <NoProject />
      ) : (
        <>
          {merged && (
            <div className="scope-note" role="status">
              <Layers size={16} />
              <span>{t('ops.attendanceMerged')}</span>
            </div>
          )}
          {error && (
            <ErrorBox
              text={error}
              onRetry={() => {
                setEdits({});
                setError('');
                setRev((v) => v + 1);
              }}
            />
          )}
          {flash && (
            <div role="status" className="feedback success">
              <Check size={18} />
              {flash}
            </div>
          )}
          {lost > 0 && (
            <div role="status" className="feedback warn">
              <AlertCircle size={18} />
              <span>{t('ops.scopeChanged').replace('{n}', i18n.n(lost))}</span>
              <button type="button" className="btn compact" onClick={() => setLost(0)}>
                {t('common.hide')}
              </button>
            </div>
          )}
          {pending && (
            <Dialog
              title={t('ops.unsavedTitle')}
              hint={t('ops.unsavedHint').replace('{n}', i18n.n(Object.keys(edits).length))}
              onClose={() => setPending(null)}
            >
              <div className="dialog-body stack">
                <div className="row-actions">
                  <button
                    className="btn primary"
                    onClick={() => {
                      const move = pending;
                      setPending(null);
                      void save().then((ok) => {
                        if (ok) move();
                      });
                    }}
                  >
                    <Save size={17} /> {t('ops.saveThenMove')}
                  </button>
                  <button
                    className="btn"
                    onClick={() => {
                      const move = pending;
                      setPending(null);
                      relayout(move);
                    }}
                  >
                    {t('ops.discardAndMove')}
                  </button>
                </div>
              </div>
            </Dialog>
          )}
          <section className="panel listing attendance-panel">
            {/* One line, read from the start of the page: the mode, then the month or the day it
                covers, then what can be done to the whole sheet. It used to be a `.tool-row`
                split by `space-between` with a stacked date field inside it, so the picker, its
                caption and the buttons stood at three different heights and the row grew to
                ninety pixels on a wide desk. The caption is now the picker's own «aria-label» and
                is written in the toolbar as a word, so every control in the line is 40px tall and
                sits on one baseline. */}
            <div className="tool-row att-tools">
              <div className="segments" role="group" aria-label={t('ops.attendanceMode')}>
                <button
                  className={mode === 'day' ? 'on' : ''}
                  aria-pressed={mode === 'day'}
                  onClick={() => ask(() => relayout(() => setMode('day')))}
                >
                  {t('ops.daily')}
                </button>
                <button
                  className={mode === 'month' ? 'on' : ''}
                  aria-pressed={mode === 'month'}
                  onClick={() => ask(() => relayout(() => setMode('month')))}
                >
                  {t('ops.monthly')}
                </button>
              </div>
              <span className="att-tools-label" aria-hidden="true">
                {mode === 'day' ? t('ops.attendanceDate') : t('ops.attendanceMonth')}
              </span>
              {mode === 'day' ? (
                <DatePicker
                  label={t('ops.attendanceDate')}
                  value={date}
                  onChange={(v) => ask(() => relayout(() => setDate(v)))}
                />
              ) : (
                <DatePicker
                  mode="month"
                  label={t('ops.attendanceMonth')}
                  value={month}
                  onChange={(v) => ask(() => relayout(() => setMonth(v)))}
                />
              )}
              <div className="att-tools-end">
                {editable && everyone.length > 0 && mode === 'month' && fridays.length > 0 && (
                  <button
                    className="btn compact"
                    title={t('ops.fridayHint')}
                    onClick={() => fill(everyone, fridays, 'holiday')}
                  >
                    <Moon size={16} /> {t('ops.fridayHoliday')}
                  </button>
                )}
                {editable && everyone.length > 0 && (
                  <button
                    className="btn compact"
                    onClick={() =>
                      fill(everyone, mode === 'month' ? days.map((d) => d.date) : [date], 'present')
                    }
                  >
                    {t('ops.allPresent')}
                  </button>
                )}
                {dirty && (
                  <button className="btn compact" onClick={() => setEdits({})}>
                    {t('ops.discardEdits')}
                  </button>
                )}
              </div>
            </div>
            {mode === 'month' && (
              <div className="att-subbar">
                <p className="muted att-note">
                  {t('ops.gridHint')}
                  {/* The month's real days, written out. «قوس» is 22 Nov – 21 Dec, and a reader who
                      cannot see that has no way to tell whether the grid is covering the month the
                      office means — the old screen silently covered 1–30 November and looked right. */}
                  {days.length > 0 && (
                    <span className="att-range">
                      {' '}
                      {i18n.date(days[0].date)} — {i18n.date(days[days.length - 1].date)}
                    </span>
                  )}
                </p>
                <div className="att-tools-legend" role="group" aria-label={t('ops.status')}>
                  {marks.map(([key, label]) => (
                    <span key={key}>
                      <i className={markTone[key] ?? ''} />
                      {tt(label)}
                    </span>
                  ))}
                  <span>
                    <i className="att-blank" />
                    {t('ops.notRecorded')}
                  </span>
                  {/* The Friday default is its own key in the legend: a hollow purple square is a
                      Friday nobody has marked yet, and it must not be read as a saved holiday. */}
                  <span className="att-legend-friday" title={t('ops.fridayHint')}>
                    <i className="att-friday-default" />
                    {t('ops.fridayDefault')}
                  </span>
                </div>
              </div>
            )}
            {dirty && (
              <p className="muted att-note att-note-dirty" role="status">
                {t('ops.unsavedEdits')
                  .replace('{n}', i18n.n(Object.keys(edits).length))
                  .replace('{c}', i18n.n(clearedEdits))}
              </p>
            )}
            {/* The attendance grid has five known columns and one unknown body, so the head is
                drawn at once and only the rows wait: a spinner here used to push the whole grid
                down when it arrived, on the screen the office opens every morning. The month mode
                has no table at all, so it keeps the spinner. */}
            {r.loading && mode === 'day' ? (
              <TableSkeleton
                rows={7}
                cells={merged ? 5 : 4}
                head={
                  <thead>
                    <tr>
                      {merged && <th>{t('records.project')}</th>}
                      <th>{t('ops.attendanceRow')}</th>
                      <th>{t('ops.position')}</th>
                      <th>{t('ops.status')}</th>
                      <th>{t('ops.note')}</th>
                    </tr>
                  </thead>
                }
              />
            ) : r.loading ? (
              <Loading />
            ) : r.error ? (
              <ErrorBox text={r.error} />
            ) : !everyone.length ? (
              <Empty
                title={t('ops.noEmployee')}
                description={t('ops.noEmployeeHint')}
                action={
                  <Link className="btn" to="/m/employees">
                    {t('ops.employee')}
                  </Link>
                }
              />
            ) : mode === 'day' ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {merged && <th>{t('records.project')}</th>}
                      <th>{t('ops.attendanceRow')}</th>
                      <th>{t('ops.position')}</th>
                      <th>{t('ops.status')}</th>
                      <th>{t('ops.note')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...(r.data?.rows ?? []), ...(r.data?.machines ?? [])].map((p) => (
                      <tr key={`${p.kind}-${p.id}`}>
                        {merged && <td className="muted-cell">{p.project_name ?? '—'}</td>}
                        <td>
                          <b>{p.name}</b>
                        </td>
                        {/* A day row is a person *or* a machine, and the two do not have a «سمت»:
                            the machine's own type is what the reader needs, and the heading above
                            the column is «سمت» for the staff. */}
                        <td>{p.position || p.machine_type || '—'}</td>
                        <td>
                          {editable ? (
                            <Select
                              className="compact-select"
                              label={`${t('ops.status')} ${p.name}`}
                              value={markOf(p, date) ?? ''}
                              onChange={(v) => setMark(p, date, v || null)}
                              options={[
                                ['', t('ops.notRecorded')],
                                ...marks.map(([key, label]): [string, string] => [key, tt(label)]),
                              ]}
                            />
                          ) : markOf(p, date) ? (
                            <Badge
                              value={markOf(p, date)!}
                              label={marks.find(([s]) => s === markOf(p, date))?.[1]}
                            />
                          ) : (
                            <>{t('ops.notRecorded')}</>
                          )}
                        </td>
                        <td>
                          {editable ? (
                            <input
                              className="att-note-input"
                              type="text"
                              maxLength={500}
                              aria-label={`${t('ops.note')} ${p.name}`}
                              placeholder={t('ops.notePlaceholder')}
                              value={noteOf(p, date)}
                              onChange={(e) => setNote(p, date, e.target.value)}
                            />
                          ) : (
                            p.notes || '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="table-scroll att-grid-wrap">
                <table className="att-grid">
                  <thead>
                    <tr>
                      {merged && <th className="att-name att-project">{t('records.project')}</th>}
                      <th className="att-name">{t('ops.attendanceRow')}</th>
                      {days.map((d) => (
                        <th
                          key={d.date}
                          className={
                            'att-day' +
                            (d.weekday === 5 ? ' friday' : '') +
                            (d.date === todayIso ? ' today' : '')
                          }
                          title={`${d.date} · ${t(`ops.weekday.${d.weekday}` as Key)}`}
                        >
                          <span className="att-day-num">{i18n.n(Number(d.date.slice(8, 10)))}</span>
                          {/* The weekday is three letters — «یک» — and at 1024px a day column is
                              18px wide. Without this the short form was cut to one character («ی»),
                              so every column's weekday read as a fragment. It may ellipsis, but it
                              may no longer be clipped by the cell. */}
                          <small>{weekdayShort(t(`ops.weekday.${d.weekday}` as Key))}</small>
                        </th>
                      ))}
                      <th className="att-total" title={t('ops.presentHint')}>
                        {t('ops.present')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.data?.rows.length ? (
                      <tr className="att-group">
                        {merged && <td className="att-name att-project" />}
                        <td className="att-name">{t('ops.staffGroup')}</td>
                        <td colSpan={days.length} />
                        <td className="att-total" />
                      </tr>
                    ) : null}
                    {(r.data?.rows ?? []).map((p) => (
                      <AttendanceRow
                        key={`e-${p.id}`}
                        row={p}
                        days={days}
                        merged={merged}
                        editable={editable}
                        todayIso={todayIso}
                        markOf={markOf}
                        cycle={cycle}
                        backwards={backwards}
                        fillRow={(status) =>
                          fill(
                            [p],
                            days.map((d) => d.date),
                            status,
                          )
                        }
                      />
                    ))}
                    {r.data?.machines.length ? (
                      <tr className="att-group">
                        {merged && <td className="att-name att-project" />}
                        <td className="att-name">{t('ops.machineGroup')}</td>
                        <td colSpan={days.length} />
                        <td className="att-total" />
                      </tr>
                    ) : null}
                    {(r.data?.machines ?? []).map((p) => (
                      <AttendanceRow
                        key={`m-${p.id}`}
                        row={p}
                        days={days}
                        merged={merged}
                        editable={editable}
                        todayIso={todayIso}
                        markOf={markOf}
                        cycle={cycle}
                        backwards={backwards}
                        fillRow={(status) =>
                          fill(
                            [p],
                            days.map((d) => d.date),
                            status,
                          )
                        }
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
/**
 * A day column is 30px wide, so the weekday is written in the fewest letters that still identify it
 * («شنبه», «یکشنبه», … → «ش», «ی», …). The full name stays in the cell's title.
 */
const weekdayShort = (name: string) => name.replace(/\u200c/g, '').slice(0, 2);

function AttendanceRow({
  row,
  days,
  merged,
  editable,
  todayIso,
  markOf,
  cycle,
  backwards,
  fillRow,
}: {
  row: Row;
  days: { date: string; weekday: number }[];
  merged: boolean;
  editable: boolean;
  /** The office's day, drawn as a line down the grid so «today» is found without counting. */
  todayIso: string;
  markOf: (row: Row, day: string) => string | null;
  cycle: (row: Row, day: string) => void;
  backwards: (row: Row, day: string) => void;
  fillRow: (status: string | null) => void;
}) {
  const { t, tt } = useI18n();
  // «حاضر» in the total is the days the office recorded as present — the same number the payroll
  // reads. A Friday default is not one of them, and neither is an unmarked day.
  const present = days.filter((d) => markOf(row, d.date) === 'present').length;
  const label = (mark: string | null) =>
    mark ? tt(marks.find(([m]) => m === mark)?.[1] ?? mark) : t('ops.notRecorded');
  return (
    <tr>
      {merged && (
        <td className="att-name att-project" title={row.project_name ?? undefined}>
          {row.project_name ?? '—'}
        </td>
      )}
      <td className="att-name">
        <b>{row.name}</b>
        <small>
          {row.position || row.machine_type || '—'}
          {editable && (
            <span className="att-fill">
              <button type="button" title={t('ops.fillMonth')} onClick={() => fillRow('present')}>
                {t('ops.fillMonth')}
              </button>
              <button type="button" title={t('ops.clearMonth')} onClick={() => fillRow(null)}>
                {t('ops.clearMonth')}
              </button>
            </span>
          )}
        </small>
      </td>
      {days.map((d) => {
        const mark = markOf(row, d.date);
        // A Friday nobody has marked reads as «رخصتی» — it is the office's rest day — but it is drawn
        // hollow, with a dashed edge, and it is *not* in `edits`: nothing is saved until the office
        // presses «رخصت جمعه» or marks the cell itself. That keeps a month save from writing thirty
        // phantom rows and keeps an unmarked day out of the record.
        const fridayDefault = !mark && d.weekday === 5;
        const text = fridayDefault ? t('ops.fridayDefault') : label(mark);
        return (
          <td
            key={d.date}
            className={
              'att-cell' +
              // `att-blank`, not `empty`: the shared `.empty` class is the empty-state block's own.
              (mark ? ` ${markTone[mark] ?? ''}` : ' att-blank') +
              (fridayDefault ? ' holiday att-friday' : '') +
              (d.weekday === 5 ? ' friday' : '') +
              (d.date === todayIso ? ' today' : '')
            }
          >
            {editable ? (
              <button
                type="button"
                // Left click walks forward through the marks, right click walks back: one control per
                // choice, and no dropdown opened for a whole month of clicks.
                onClick={() => cycle(row, d.date)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  backwards(row, d.date);
                }}
                aria-label={`${row.name} · ${d.date} · ${text}`}
                title={fridayDefault ? `${text} — ${t('ops.fridayHint')}` : text}
              >
                {mark || fridayDefault ? <i /> : null}
              </button>
            ) : mark || fridayDefault ? (
              <span
                className={'att-pill' + (mark ? ` ${markTone[mark] ?? ''}` : ' holiday att-friday')}
                title={text}
              >
                <i />
              </span>
            ) : null}
          </td>
        );
      })}
      <td className="att-total">{present}</td>
    </tr>
  );
}
function Finance({ data }: { data: Overview }) {
  const { t, tt } = useI18n();
  const read = financeReader(data.totals as FlowTotal[]);
  // One project is one book. More than one is the merged sheet, and then the figures above are the
  // sum of the projects — which is right only because no document may name another project's account
  // (the schema enforces it with a composite key), so no riyal is counted in two books. The table
  // below spells the same figures out project by project, so the sum can be checked line by line.
  const merged = data.projects.length > 1;
  const byCategory = new Map<string, Map<string, string>>();
  for (const r of data.categories) {
    if (!byCategory.has(r.name)) byCategory.set(r.name, new Map());
    byCategory.get(r.name)!.set(r.currency, r.total);
  }
  return (
    <div className="report-tables">
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('ops.statementLine')}</th>
              <th>{t('ops.afn')}</th>
              <th>{t('ops.usd')}</th>
            </tr>
          </thead>
          <tbody>
            {/* The column heads name the currency, exactly as the two breakdown tables below do;
                stamping the code on every figure made the printed sheet hard to read. */}
            {financeLines.map(([key, label]) => (
              <tr key={key} className={['balance', 'sarafi'].includes(key) ? 'total-row' : ''}>
                <td>{tt(label)}</td>
                <td>
                  <Money value={read(key, 'AFN')} />
                </td>
                <td>
                  <Money value={read(key, 'USD')} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {merged && (
        <div className="table-scroll">
          <h3>{t('ops.everyProject')}</h3>
          <p className="help">{t('ops.everyProjectHint')}</p>
          <table>
            <thead>
              <tr>
                <th>{t('dashboard.colProject')}</th>
                {/* Both currencies, like the statement above: a project that bills in dollars only
                    used to read as a row of zeros beside a total that was all AFN. */}
                <th>
                  {t('dashboard.receipts')} · {t('ops.afn')}
                </th>
                <th>
                  {t('dashboard.receipts')} · {t('ops.usd')}
                </th>
                <th>
                  {t('dashboard.expenses')} · {t('ops.afn')}
                </th>
                <th>
                  {t('dashboard.expenses')} · {t('ops.usd')}
                </th>
                <th>
                  {t('dashboard.balance')} · {t('ops.afn')}
                </th>
                <th>
                  {t('dashboard.balance')} · {t('ops.usd')}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.projects.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>
                    <Money value={read('receipt', 'AFN', p.id)} />
                  </td>
                  <td>
                    <Money value={read('receipt', 'USD', p.id)} />
                  </td>
                  <td>
                    <Money value={read('expense', 'AFN', p.id)} />
                  </td>
                  <td>
                    <Money value={read('expense', 'USD', p.id)} />
                  </td>
                  <td>
                    <Money value={read('balance', 'AFN', p.id)} />
                  </td>
                  <td>
                    <Money value={read('balance', 'USD', p.id)} />
                  </td>
                </tr>
              ))}
              <tr className="total-row">
                <td>{t('ops.allProjectsSheet')}</td>
                <td>
                  <Money value={read('receipt', 'AFN')} />
                </td>
                <td>
                  <Money value={read('receipt', 'USD')} />
                </td>
                <td>
                  <Money value={read('expense', 'AFN')} />
                </td>
                <td>
                  <Money value={read('expense', 'USD')} />
                </td>
                <td>
                  <Money value={read('balance', 'AFN')} />
                </td>
                <td>
                  <Money value={read('balance', 'USD')} />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <div className="finance-breakdown">
        <div>
          <h3>{t('ops.advanceByType')}</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('ops.accountType')}</th>
                  <th>{t('ops.afn')}</th>
                  <th>{t('ops.usd')}</th>
                </tr>
              </thead>
              <tbody>
                {accountKinds.map(([k, l]) => (
                  <tr key={k}>
                    <td>{tt(l)}</td>
                    {['AFN', 'USD'].map((c) => (
                      <td key={c}>
                        <Money
                          value={data.byAccountType
                            .filter((r) => r.kind === k && r.currency === c)
                            .reduce((s, b) => s + BigInt(b.total), 0n)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h3>{t('ops.expensesByCategory')}</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('ops.category')}</th>
                  <th>{t('ops.afn')}</th>
                  <th>{t('ops.usd')}</th>
                </tr>
              </thead>
              <tbody>
                {[...byCategory].map(([name, values]) => (
                  <tr key={name}>
                    {/* The category name is the office's own word and stays as it is written; the one
                        name the server invents — a bill saved without a category — is a label, and it
                        is translated like the rest of the sheet. */}
                    <td>{tt(name)}</td>
                    <td>
                      <Money value={values.get('AFN') ?? 0} />
                    </td>
                    <td>
                      <Money value={values.get('USD') ?? 0} />
                    </td>
                  </tr>
                ))}
                {!byCategory.size && (
                  <tr>
                    <td colSpan={3}>{t('ops.noExpenseInRange')}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
function Ledger({ data }: { data: Row }) {
  const { t } = useI18n();
  return (
    <div className="report-tables">
      <h3>
        {data.detail.doc_no} · {data.detail.title}
      </h3>
      {data.detail.party && (
        <p className="help">
          {t('ops.party')} {data.detail.party}
        </p>
      )}
      {data.settlements === false && <p className="help">{t('ops.buyerContract')}</p>}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('ops.currency')}</th>
              <th>{t('ops.opening')}</th>
              <th>{t('ops.workThisRange')}</th>
              <th>{t('ops.paidThisRange')}</th>
              <th>{t('ops.closing')}</th>
            </tr>
          </thead>
          <tbody>
            {data.totals.map((r: Row) => (
              <tr key={r.currency}>
                {/* The row already names its currency, so the column of figures repeats the code
                    only in the header line above — four «AFN» in one row is noise on paper. */}
                <td>{r.currency}</td>
                {['opening', 'work', 'payment', 'closing'].map((k) => (
                  <td key={k}>
                    <Money value={r[k]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('ops.date')}</th>
              <th>{t('ops.type')}</th>
              <th>{t('ops.detail')}</th>
              <th>{t('ops.qty')}</th>
              <th>{t('ops.unitPrice')}</th>
              <th>{t('ops.amount')}</th>
              <th>{t('ops.balance')}</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r: Row) => (
              <tr key={r.id}>
                <td>{dateNode(r.entry_date)}</td>
                <td>
                  <Cell module={modules.settlements} name="kind" row={r} />
                </td>
                {/* A line saved before the two boxes were merged can carry its text in `notes`
                    only, and the statement has always printed `description`: those lines read as
                    empty. The one box writes both columns now, so either holds the whole text — and
                    a document from before is printed as it was written. */}
                <td>{r.description || r.notes || '—'}</td>
                <td>
                  {r.quantity == null ? '—' : formatFixed(r.quantity, 2, true)} {r.unit ?? ''}
                </td>
                <td>
                  <Money value={r.unit_price} currency={r.currency} />
                </td>
                <td>
                  <Money value={r.amount} currency={r.currency} />
                </td>
                <td>
                  <Money value={r.balance} currency={r.currency} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Signatures names={[t('sign.issuer'), t('sign.accountant'), t('sign.manager'), t('sign.party')]} />
    </div>
  );
}
/**
 * The day book, printed as the office keeps it: one block per day, the day's lines inside it, and the
 * day's total on the line that closes it.
 *
 * The running balance is repeated on every line before the day's total, because that is what makes a
 * day book useful at a glance — the reader follows the money down the page and can stop anywhere. The
 * closing figure of a day is the opening figure of the next, so the page adds up on its own.
 */
function CashBook({ data }: { data: Row }) {
  const { t } = useI18n();
  const days = (data.days ?? []) as Row[];
  const sourceLabel: Record<string, string> = {
    receipt: t('nav.receipts'),
    expense: t('nav.expenses'),
    advance: t('nav.advances'),
    revenue: t('nav.revenue'),
    exchange: t('nav.exchange'),
  };
  return (
    <div className="report-tables">
      <p className="help">{t('ops.cashbookHint')}</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('ops.date')}</th>
              <th>{t('ops.account')}</th>
              <th>{t('ops.type')}</th>
              <th>{t('ops.detail')}</th>
              <th>{t('ops.in')}</th>
              <th>{t('ops.out')}</th>
              <th>{t('ops.balance')}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="total">
              <td colSpan={6}>{t('ops.openingBalance')}</td>
              <td>
                <Money value={data.opening} currency={data.currency as string} />
              </td>
            </tr>
            {!days.length && (
              <tr>
                <td colSpan={7}>{t('ops.cashbookEmpty')}</td>
              </tr>
            )}
            {days.map((day) => (
              <Fragment key={day.date as string}>
                {(day.rows as Row[]).map((line) => (
                  <tr key={line.id}>
                    <td>{dateNode(line.entry_date)}</td>
                    <td>{line.account}</td>
                    <td>{sourceLabel[line.source as string] ?? line.source}</td>
                    {/* A movement names its paper: the document number is what a reader looks up. */}
                    <td>{[line.doc_no, line.description].filter(Boolean).join(' · ') || '—'}</td>
                    <td>
                      <Money value={line.debit} currency={data.currency as string} />
                    </td>
                    <td>
                      <Money value={line.credit} currency={data.currency as string} />
                    </td>
                    <td>
                      <Money value={line.balance} currency={data.currency as string} />
                    </td>
                  </tr>
                ))}
                <tr className="total">
                  <td>{dateNode(day.date)}</td>
                  <td colSpan={3}>{t('ops.dayTotal')}</td>
                  <td>
                    <Money value={day.debit} currency={data.currency as string} />
                  </td>
                  <td>
                    <Money value={day.credit} currency={data.currency as string} />
                  </td>
                  <td>
                    <Money value={day.balance} currency={data.currency as string} />
                  </td>
                </tr>
              </Fragment>
            ))}
            <tr className="total">
              <td colSpan={4}>{t('ops.closingBalance')}</td>
              <td>
                <Money value={data.debit} currency={data.currency as string} />
              </td>
              <td>
                <Money value={data.credit} currency={data.currency as string} />
              </td>
              <td>
                <Money value={data.closing} currency={data.currency as string} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <Signatures names={[t('sign.accountant'), t('sign.manager')]} />
    </div>
  );
}
function Fuel({ data }: { data: Row }) {
  const { t, tt } = useI18n();
  const row = data.totals;
  return (
    <div className="report-tables">
      <h3>
        {data.detail.name} · <bdi>{data.detail.serial_no}</bdi>
      </h3>
      <div className="ministats">
        {[
          ['trips', t('ops.trips'), row.trips],
          // Whether the machine worked is the attendance grid's answer — the same marks that bill a
          // daily hire on a contract. Reading it only from the logbook showed the trips somebody had
          // written down and said nothing about the days the machine stood idle.
          ['worked', t('ops.workedDays'), row.worked_days ?? 0],
          ['idle', t('ops.idleDays'), row.idle_days ?? 0],
          ['added', t('ops.fuelAdded'), formatFixed(row.added, 2, true)],
          ['used', t('ops.fuelUsed'), formatFixed(row.used, 2, true)],
          ['balance', t('ops.fuelBalance'), formatFixed(BigInt(row.added) - BigInt(row.used), 2, true)],
          [
            'per-day',
            t('ops.usedPerDay'),
            row.used_per_day == null ? '—' : formatFixed(row.used_per_day, 2, true),
          ],
          ['hours', t('ops.workHours'), formatFixed(row.hours, 2, true)],
          ['distance', t('ops.km'), formatFixed(row.distance, 2, true)],
        ].map(([key, t, v]) => (
          <div key={key}>
            <small>{t}</small>
            <strong className="number">{v}</strong>
          </div>
        ))}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {/* The headings are read from each column's own field, not from a hand-kept list beside
                  it: the list had six entries for five columns (the machine column is dropped, and
                  `driver` is not in the record's columns at all), so «ساعت کار» sat over the driver's
                  names and the last heading was missing — every column after the first was labelled
                  with its neighbour's title. */}
              {modules.logbook.columns
                .filter((k) => k !== 'machine_id')
                .map((k) => (
                  <th key={k}>{tt(fieldFor(modules.logbook, k).label)}</th>
                ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r: Row) => (
              <tr key={r.id}>
                {modules.logbook.columns
                  .filter((k) => k !== 'machine_id')
                  .map((k) => (
                    <td key={k}>
                      <Cell module={modules.logbook} name={k} row={r} />
                    </td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Signatures names={[t('sign.issuer'), t('sign.machinery'), t('sign.manager')]} />
    </div>
  );
}
/**
 * The day book on its own address, for the rail line that promises one.
 *
 * It is the same report the Reports page shows in its «روزنامچه» tab, and deliberately so: one
 * question — «what did the drawer hold, day by day» — with one answer, reachable from two places.
 * The page keeps its own period, account and currency so a reader who came here to close the cash
 * box does not have to reopen a report and find the tab first.
 */
export function CashBookPage({ project, session }: { project: Scope; session: Session }) {
  const { t, tt } = useI18n();
  const [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [account, setAccount] = useState(''),
    [currency, setCurrency] = useState('AFN');
  const merged = project === 'all' || project === null;
  const r = useRemote<Row>(
    !merged && project
      ? '/api/reports/cashbook' +
          query({
            project: scopeValue(project),
            from: from || null,
            to: to || null,
            account: account || null,
            currency,
          })
      : null,
  );
  const current = session.projects.find((p) => p.id === project);
  return (
    <main className="page">
      <div className="no-print">
        <PageTitle
          overline={t('ops.reporting')}
          title={t('ops.reportCashbook')}
          detail={t('ops.cashbookHint')}
          actions={
            r.data ? (
              <>
                <Link
                  className="btn"
                  to={`/reports?tab=cashbook${from || to ? `&from=${from}&to=${to}` : ''}`}
                >
                  <ChartNoAxesCombined size={17} /> {t('nav.reports')}
                </Link>
                <button className="btn primary" onClick={() => window.print()}>
                  <Printer size={17} /> {t('ops.printPdf')}
                </button>
              </>
            ) : null
          }
        />
      </div>
      <div className="panel report-tools no-print">
        <div className="report-controls">
          <Dates
            from={from}
            to={to}
            onChange={(a, b) => {
              setFrom(a);
              setTo(b);
            }}
          />
          <Lookup
            target="accounts"
            project={typeof project === 'number' ? project : null}
            label={t('ops.account')}
            value={account}
            onChange={setAccount}
          />
          <Select
            label={t('ops.currency')}
            value={currency}
            onChange={setCurrency}
            options={currencies.map(([code, name]) => [code, tt(name)] as [string, string])}
          />
        </div>
      </div>
      {merged ? (
        <NoProject merged />
      ) : r.loading ? (
        <Loading />
      ) : r.error ? (
        <ErrorBox text={r.error} />
      ) : (
        r.data && (
          <article className="panel document print-sheet report-sheet">
            <DocumentHeading
              title={t('ops.reportCashbook')}
              company={session.company}
              project={current?.name}
            />
            {(from || to) && (
              <p className="help">
                <CalendarDays size={15} /> {t('ops.range')} {dateNode(from)} — {dateNode(to)}
              </p>
            )}
            {r.data.truncated && <p className="help">{t('ops.rowsLimit')}</p>}
            <CashBook data={r.data} />
          </article>
        )
      )}
    </main>
  );
}

export function Reports({ project, session }: { project: Scope; session: Session }) {
  const { t, tt } = useI18n();
  const [params, setParams] = useSearchParams();
  const download = useDownload();
  const [saved_file, setSavedFile] = useState<{ name: string; bytes: number } | null>(null);
  const [fileError, setFileError] = useState('');
  const tab = ['ledger', 'fuel', 'cashbook'].includes(params.get('tab') ?? '')
    ? params.get('tab')!
    : 'finance';
  const [contract, setContract] = useState(params.get('contract') ?? ''),
    [machine, setMachine] = useState(params.get('machine') ?? ''),
    [month, setMonth] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [cashAccount, setCashAccount] = useState(''),
    [cashCurrency, setCashCurrency] = useState('AFN');
  // Switching from a contract statement to a machine's logbook (or back) used to keep the other tab's
  // choice in state: the sheet then asked the server for a machine in a contract's slot, and the
  // report that appeared was the previous subject's until the reader picked again. A contract and a
  // machine also belong to one project, so changing the header's picker has to drop them.
  useEffect(() => setContract(''), [tab, project]);
  useEffect(() => setMachine(''), [tab, project]);
  // The report follows the header's picker. With one project it is that project's sheet; with
  // «همهٔ پروژه‌ها» it is the whole company — every figure summed and the paper naming the scope
  // instead of one site — so the report a reader opens is never a single project's numbers under a
  // title that says otherwise.
  const merged = project === 'all' || project === null;
  const filters = {
    project: scopeValue(project),
    contract: tab === 'ledger' ? contract : null,
    machine: tab === 'fuel' ? machine : null,
    month: tab === 'finance' ? null : month,
    from: tab === 'finance' || tab === 'cashbook' ? from : null,
    to: tab === 'finance' || tab === 'cashbook' ? to : null,
    account: tab === 'cashbook' && cashAccount ? cashAccount : null,
    currency: tab === 'cashbook' ? cashCurrency : null,
  };
  // Every saved file says so, and a failed export says why instead of writing an error page.
  const saveReport = async () => {
    setFileError('');
    setSavedFile(null);
    try {
      setSavedFile(await download.run('report', `/api/report-export/${tab}` + qs));
    } catch (e) {
      setFileError(message(e));
    }
  };
  const qs = query(filters),
    path = `/api/reports/${tab}`;
  // A contract statement and a machine's logbook are one contract's and one machine's: they need a
  // single project, and in the merged view the picker above the sheet asks for one.
  const ready =
    (merged || !!project) &&
    (tab === 'finance' || tab === 'cashbook' || (tab === 'ledger' ? !!contract : !!machine));
  const r = useRemote<Row>(ready ? path + qs : null);
  const current = session.projects.find((p) => p.id === project);
  const title =
    tab === 'finance'
      ? t('ops.reportFinance')
      : tab === 'ledger'
        ? t('ops.reportLedger')
        : tab === 'cashbook'
          ? t('ops.reportCashbook')
          : t('ops.reportMachinery');
  return (
    <main className="page">
      <div className="no-print">
        <PageTitle
          overline={t('ops.reporting')}
          title={t('ops.reportsTitle')}
          detail={t('ops.reportsHint')}
          actions={
            r.data ? (
              <>
                <button
                  className="btn"
                  disabled={download.busy === 'report'}
                  onClick={() => void saveReport()}
                >
                  <Download size={17} />{' '}
                  {download.busy === 'report' ? t('common.preparing') : t('ops.exportExcel')}
                </button>
                <button className="btn primary" onClick={() => window.print()}>
                  <Printer size={17} /> {t('ops.printPdf')}
                </button>
              </>
            ) : null
          }
        />
      </div>
      {saved_file && (
        <div role="status" className="feedback success no-print">
          <Check size={18} />
          <span>
            {t('records.fileSaved')
              .replace('{name}', saved_file.name)
              .replace('{size}', fileSize(saved_file.bytes, t('common.kb'), t('common.mb')))}
          </span>
          <button type="button" className="btn compact" onClick={() => setSavedFile(null)}>
            {t('common.hide')}
          </button>
        </div>
      )}
      {fileError && (
        <div className="no-print">
          <ErrorBox text={fileError} />
        </div>
      )}
      {!merged && !project ? (
        <NoProject />
      ) : merged && tab !== 'finance' ? (
        // A contract statement and a machine's logbook are one contract's and one machine's books.
        // They cannot be summed into a company-wide sheet, so the merged view points at the picker
        // instead of quietly reporting one site.
        <NoProject merged />
      ) : (
        <>
          <div className="panel report-tools no-print">
            <div className="segments">
              <button
                className={tab === 'finance' ? 'on' : ''}
                onClick={() => setParams({ tab: 'finance' })}
              >
                <FileText size={17} /> {t('ops.financeTab')}
              </button>
              <button
                className={tab === 'cashbook' ? 'on' : ''}
                onClick={() => setParams({ tab: 'cashbook' })}
              >
                <NotebookPen size={17} /> {t('ops.cashbookTab')}
              </button>
              <button className={tab === 'ledger' ? 'on' : ''} onClick={() => setParams({ tab: 'ledger' })}>
                <BookOpenCheck size={17} /> {t('ops.ledgerTab')}
              </button>
              <button className={tab === 'fuel' ? 'on' : ''} onClick={() => setParams({ tab: 'fuel' })}>
                <Truck size={17} /> {t('ops.machineryTab')}
              </button>
            </div>
            <div className="report-controls">
              {tab === 'cashbook' ? (
                <>
                  <Dates
                    from={from}
                    to={to}
                    onChange={(a, b) => {
                      setFrom(a);
                      setTo(b);
                    }}
                  />
                  <Lookup
                    target="accounts"
                    project={typeof project === 'number' ? project : null}
                    label={t('ops.account')}
                    value={cashAccount}
                    onChange={setCashAccount}
                  />
                  <Select
                    label={t('ops.currency')}
                    value={cashCurrency}
                    onChange={setCashCurrency}
                    options={currencies.map(([code, name]) => [code, tt(name)] as [string, string])}
                  />
                </>
              ) : tab === 'finance' ? (
                <Dates
                  from={from}
                  to={to}
                  onChange={(a, b) => {
                    setFrom(a);
                    setTo(b);
                  }}
                />
              ) : (
                <>
                  {/* Both kinds of contract have a statement: the contractor's book of work and
                      payments, and the buyer's contract, whose money is the project's receipts. */}
                  <Lookup
                    target={tab === 'ledger' ? 'contracts' : 'machinery'}
                    project={typeof project === 'number' ? project : null}
                    label={tab === 'ledger' ? t('ops.contract') : t('ops.machine')}
                    value={tab === 'ledger' ? contract : machine}
                    onChange={tab === 'ledger' ? setContract : setMachine}
                  />
                  <DatePicker
                    mode="month"
                    label={t('ops.optionalMonth')}
                    value={month}
                    onChange={setMonth}
                  />
                </>
              )}
            </div>
          </div>
          {!ready ? (
            <div className="panel">
              <Empty title={t('ops.pickSubject')} description={t('ops.pickSubjectHint')} />
            </div>
          ) : r.loading ? (
            <Loading />
          ) : r.error ? (
            <ErrorBox text={r.error} />
          ) : (
            r.data && (
              <article className="panel document print-sheet report-sheet">
                <DocumentHeading
                  title={title}
                  company={session.company}
                  project={merged ? t('ops.allProjectsSheet') : current?.name}
                />
                {tab === 'finance' && current?.sarafi && (
                  <p className="help">
                    {t('ops.sarafiParty')} {current.sarafi}
                  </p>
                )}
                {(tab === 'finance' || tab === 'cashbook' ? from || to : month) && (
                  <p className="help">
                    <CalendarDays size={15} /> {t('ops.range')}{' '}
                    {tab !== 'finance' && tab !== 'cashbook' && month ? (
                      monthNode(month)
                    ) : (
                      <>
                        {dateNode(from)} — {dateNode(to)}
                      </>
                    )}
                  </p>
                )}
                {r.data.truncated && <p className="help">{t('ops.rowsLimit')}</p>}
                {tab === 'finance' ? (
                  <Finance data={r.data as Overview} />
                ) : tab === 'ledger' ? (
                  <Ledger data={r.data} />
                ) : tab === 'cashbook' ? (
                  <CashBook data={r.data} />
                ) : (
                  <Fuel data={r.data} />
                )}
              </article>
            )
          )}
        </>
      )}
    </main>
  );
}
