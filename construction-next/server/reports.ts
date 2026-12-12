import { marks } from '../shared/catalog';
import { type FlowTotal } from '../shared/finance';
import type { Calendar } from '../shared/months';
import { maxPageSize, roundDiv } from '../shared/values';
import { today, inclusiveDays } from '../shared/values';
import { audit, bind, type Database, type Row, type Sql } from './db';
import {
  checkedDate,
  checkedMonth,
  cursorToken,
  archiver,
  fail,
  limit,
  id,
  obj,
  projectAccess,
  text,
  visibleProjects,
  writer,
  type Actor,
} from './guard';
// The repair re-posts through the same routine a save uses, so the two can never disagree.
import { postMovements } from './records';

export async function overview(sql: Sql, user: Actor, q: Row, dashboard = true) {
  const projects = await visibleProjects(sql, user);
  const pids: number[] =
    q.project && q.project !== 'all'
      ? [await projectAccess(sql, user, q.project)]
      : projects.map((p) => p.id);
  const from = q.from ? checkedDate(q.from) : null,
    to = q.to ? checkedDate(q.to) : null;
  if (from && to && from > to) fail(400, 'بازهٔ تاریخ درست نیست.');
  const daily = Boolean(from && to && inclusiveDays(from, to) <= 62);
  // The range is bound once and the same tokens are reused below: binding it a second time for the
  // ledger left the chart asking for a parameter nothing referenced (a 500), and joining the two
  // halves of the range without a separating space wrote `$4AND` into the statement.
  const params: unknown[] = [pids];
  const fromToken = from ? bind(params, from) : null,
    toToken = to ? bind(params, to) : null;
  const range = (column: string) =>
    (fromToken ? ` AND ${column} >= ${fromToken}` : '') + (toToken ? ` AND ${column} <= ${toToken}` : '');
  const dateFilter = range('entry_date');
  const cond = `project_id=ANY($1::integer[]) AND archived_at IS NULL${dateFilter}`;
  const union = `SELECT project_id,'receipt' AS kind,currency,amount FROM receipts WHERE ${cond}
    UNION ALL SELECT project_id,'expense',currency,amount FROM expenses WHERE approval_status='approved' AND ${cond}
    UNION ALL SELECT project_id,'revenue',currency,amount FROM revenue WHERE ${cond}
    UNION ALL SELECT project_id,'advance_'||source,currency,amount FROM advances WHERE ${cond}
    UNION ALL SELECT project_id,'equivalent',equivalent_currency,equivalent_amount FROM receipts WHERE equivalent_amount IS NOT NULL AND ${cond}
    UNION ALL SELECT l.project_id,'sarafi_balance',l.currency,l.debit-l.credit
      FROM ledger l JOIN kahta k ON k.project_id=l.project_id AND k.id=l.account_id AND k.owner_type='sarafi'
      WHERE l.project_id=ANY($1::integer[]) AND l.approval_status='approved'${range('l.entry_date')}`;
  const currency = q.currency === 'USD' ? 'USD' : 'AFN';
  const chartParams = [...params];
  const curToken = bind(chartParams, currency);
  // One round trip per group of statements: PGlite runs a multi-statement query in a single
  // message, so the dashboard no longer waits for four sequential trips (and still gets exactly
  // the same rows in the same order).
  const [totals, chart, categories, pending, byAccountType] = await Promise.all([
    sql.query<FlowTotal>(
      `SELECT project_id,kind,currency,SUM(amount) AS total FROM (${union}) flows GROUP BY project_id,kind,currency`,
      params,
    ),
    dashboard
      ? sql.query<Row>(
          `SELECT to_char(entry_date, '${daily ? 'YYYY-MM-DD' : 'YYYY-MM'}') AS bucket,
      COALESCE(SUM(amount) FILTER (WHERE kind='receipt'),0) AS receipt,
      COALESCE(SUM(amount) FILTER (WHERE kind='expense'),0) AS expense
      FROM (SELECT entry_date,'receipt' AS kind,amount FROM receipts WHERE ${cond} AND currency=${curToken}
        UNION ALL SELECT entry_date,'expense',amount FROM expenses WHERE ${cond} AND currency=${curToken} AND approval_status='approved') flows
      GROUP BY bucket ORDER BY bucket DESC LIMIT ${daily ? 62 : 12}`,
          chartParams,
        )
      : Promise.resolve([]),
    sql.query(
      `SELECT COALESCE(c.name,'بدون کتگوری') AS name,e.currency,SUM(e.amount) AS total
    FROM (SELECT category_id,currency,amount FROM expenses WHERE ${cond} AND approval_status='approved'${dashboard ? ` AND currency=${curToken}` : ''}) e
    LEFT JOIN categories c ON c.id=e.category_id GROUP BY COALESCE(c.name,'بدون کتگوری'),e.currency ORDER BY SUM(e.amount) DESC,name,e.currency`,
      dashboard ? chartParams : params,
    ),
    dashboard
      ? sql.query<{ count: number }>(
          // The tile is a work queue, not a figure of the chosen period: a bill waiting for review
          // still waits next month, and the list the tile opens is every pending bill of the scope.
          // Counted inside the date range it said «۲» while that list showed five, and it went to
          // zero the moment the reader looked at an old month — the very bills nobody had reviewed.
          `SELECT COUNT(*)::integer AS count FROM expenses WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL AND approval_status='pending'`,
          [pids],
        )
      : Promise.resolve([{ count: 0 }]),
    dashboard
      ? Promise.resolve([])
      : sql.query(
          `SELECT k.kind,a.currency,SUM(a.amount) AS total FROM (SELECT project_id,account_id,amount,currency FROM advances WHERE ${cond}) a JOIN kahta k ON k.id=a.account_id AND k.project_id=a.project_id GROUP BY k.kind,a.currency`,
          params,
        ),
  ]);
  const visible = new Set(pids);
  // The dashboard's first-run guide normally costs its own request. Asking for it here keeps the
  // guide and the figures on the same snapshot, which is both one round trip shorter and free of
  // the flicker where the guide briefly showed a step as missing.
  const setup = q.setup ? await setupProgress(sql, user, { project: q.setup }) : null;
  // The paper report has one block the earlier figures could not fill: what each sarafi still owes or
  // holds, per currency. It is a signed balance over the sarafi's accounts in these projects.
  const sarafi = await sql.query(
    `SELECT s.id,s.name,l.currency,SUM(l.debit-l.credit) AS balance
     FROM ledger l
     JOIN kahta k ON k.project_id=l.project_id AND k.id=l.account_id AND k.owner_type='sarafi'
     JOIN sarafi s ON s.id=k.owner_id
     WHERE l.project_id=ANY($1::integer[]) AND l.approval_status='approved'
       AND l.entry_date BETWEEN COALESCE($2::date,'1900-01-01') AND COALESCE($3::date,'2199-12-31')
     GROUP BY s.id,s.name,l.currency ORDER BY s.name,l.currency`,
    [pids, from, to],
  );
  return {
    setup,
    projects: projects.filter((p) => visible.has(p.id)),
    totals,
    chart: chart.reverse(),
    categories,
    currency,
    pending: pending[0]?.count ?? 0,
    byAccountType,
    sarafi,
    from,
    to,
  };
}
export async function accountSummary(sql: Sql, user: Actor, project: unknown, account: unknown) {
  const p = await projectAccess(sql, user, project),
    a = id(account);
  const [detail] = await sql.query(
    'SELECT * FROM kahta WHERE id=$1 AND project_id=$2 AND archived_at IS NULL',
    [a, p],
  );
  if (!detail) fail(404, 'کهاته یافت نشد.');
  // One statement for the balances and one for the history, together: the account dialog opens
  // on a click, so a needless second round trip is visible.
  // The account's own statement: one row per movement, signed, in the currency it moved in.
  const [sums, history] = await Promise.all([
    sql.query(
      `SELECT currency,'advance' AS kind,COALESCE(SUM(debit),0) AS total FROM ledger
        WHERE project_id=$1 AND account_id=$2 AND approval_status='approved' GROUP BY currency
      UNION ALL SELECT currency,'expense',COALESCE(SUM(credit),0) FROM ledger
        WHERE project_id=$1 AND account_id=$2 AND approval_status='approved' GROUP BY currency`,
      [p, a],
    ),
    sql.query(
      `SELECT id,entry_date,source AS kind,debit,credit,currency,
        COALESCE(description, doc_no) AS description,approval_status AS status
      FROM ledger WHERE project_id=$1 AND account_id=$2
      ORDER BY entry_date DESC,id DESC LIMIT 500`,
      [p, a],
    ),
  ]);
  return { detail, sums, history };
}

/**
 * One month of attendance, ready to be edited cell by cell.
 *
 * The grid is people *and* machines: every active worker and every active machine gets a row, and the
 * row carries the mark of each day of the month. A day with no record is `null`, not a made-up status,
 * so the office can see what has not been marked yet and the payroll only counts what was saved.
 */
/** Every project the reader may open, in the order the header lists them. */
async function readableProjects(sql: Sql, user: Actor) {
  return (await visibleProjects(sql, user)).map((p: Row) => Number(p.id));
}
export async function attendanceList(sql: Sql, user: Actor, q: Row, calendar: Calendar = 'gregorian') {
  // `all` is the merged reading view: the same grid over every project the reader can open, with
  // each person's project beside their name. Marks are per project (a person belongs to one project),
  // so the merged grid is a report — the screen does not let it be edited, and a save always names
  // the one project it belongs to.
  const merged = q.project === 'all';
  const p = merged ? 0 : await projectAccess(sql, user, q.project);
  const scope = merged ? await readableProjects(sql, user) : [p];
  if (q.mode != null && q.mode !== 'month' && q.mode !== 'day') fail(400, 'نوع نمایش حاضری معتبر نیست.');
  // A month view that asked for a month must get that month or an error: silently answering with
  // today's single day would show an empty grid and look like a month with no attendance.
  const monthly = q.mode === 'month';
  if (monthly && !q.month) fail(400, 'ماه را انتخاب کنید.');
  const { start, end, days } = monthly ? checkedMonth(q.month, calendar) : { ...dayRange(q), days: 1 };
  if (!monthly) {
    const rows = await sql.query(
      `SELECT e.id,e.name,e.position,e.project_id,pr.name AS project_name,a.status,a.notes,a.version
         FROM employees e JOIN projects pr ON pr.id=e.project_id
         LEFT JOIN attendance a ON a.project_id=e.project_id AND a.employee_id=e.id AND a.entry_date=$2
        WHERE e.project_id=ANY($1::integer[]) AND e.archived_at IS NULL AND e.status='active'
        ORDER BY pr.name, e.id`,
      [scope, start],
    );
    const machines = await sql.query(
      `SELECT m.id,m.name,m.machine_type,m.project_id,pr.name AS project_name,m.status AS machine_status,ma.status,ma.notes,ma.version
         FROM machinery m JOIN projects pr ON pr.id=m.project_id
         LEFT JOIN machine_attendance ma
           ON ma.project_id=m.project_id AND ma.machine_id=m.id AND ma.entry_date=$2
        WHERE m.project_id=ANY($1::integer[]) AND m.archived_at IS NULL AND m.status='active'
        ORDER BY pr.name, m.id`,
      [scope, start],
    );
    return {
      mode: 'day',
      merged,
      date: start,
      rows: rows.map((r) => ({ ...r, kind: 'employee' })),
      machines: machines.map((r) => ({ ...r, kind: 'machine' })),
    };
  }
  // The whole month in one round trip: workers with a map of day → mark, then machines the same way.
  const staff = await sql.query<Row>(
    `WITH base AS (
       SELECT e.id,e.name,e.position,e.project_id,pr.name AS project_name,e.status AS employee_status,
              COALESCE(jsonb_object_agg(to_char(a.entry_date,'YYYY-MM-DD'), a.status)
                FILTER (WHERE a.entry_date IS NOT NULL), '{}'::jsonb) AS marks,
              COALESCE(jsonb_object_agg(to_char(a.entry_date,'YYYY-MM-DD'), a.version)
                FILTER (WHERE a.entry_date IS NOT NULL), '{}'::jsonb) AS versions
         FROM employees e JOIN projects pr ON pr.id=e.project_id
         LEFT JOIN attendance a ON a.project_id=e.project_id AND a.employee_id=e.id AND a.entry_date BETWEEN $2 AND $3
        WHERE e.project_id=ANY($1::integer[]) AND e.archived_at IS NULL AND e.status='active'
        GROUP BY e.id, pr.name
     )
     SELECT * FROM base ORDER BY project_name, id`,
    [scope, start, end],
  );
  const machines = await sql.query<Row>(
    `WITH base AS (
       SELECT m.id,m.name,m.machine_type,m.project_id,pr.name AS project_name,m.status AS machine_status,
              COALESCE(jsonb_object_agg(to_char(ma.entry_date,'YYYY-MM-DD'), ma.status)
                FILTER (WHERE ma.entry_date IS NOT NULL), '{}'::jsonb) AS marks,
              COALESCE(jsonb_object_agg(to_char(ma.entry_date,'YYYY-MM-DD'), ma.version)
                FILTER (WHERE ma.entry_date IS NOT NULL), '{}'::jsonb) AS versions
         FROM machinery m JOIN projects pr ON pr.id=m.project_id
         LEFT JOIN machine_attendance ma ON ma.project_id=m.project_id AND ma.machine_id=m.id AND ma.entry_date BETWEEN $2 AND $3
        WHERE m.project_id=ANY($1::integer[]) AND m.archived_at IS NULL AND m.status='active'
        GROUP BY m.id, pr.name
     )
     SELECT * FROM base ORDER BY project_name, id`,
    [scope, start, end],
  );
  return {
    mode: 'month',
    merged,
    month: String(q.month),
    days: dayList(start, days),
    rows: staff.map((r) => ({ ...r, kind: 'employee' })),
    machines: machines.map((r) => ({ ...r, kind: 'machine' })),
  };
}
function dayRange(q: Row) {
  const date = q.date ? checkedDate(q.date) : today();
  return { start: date, end: date };
}
/** Every day of the month with its weekday, so the grid can mark Fridays without a calendar client. */
function dayList(start: string, days: number) {
  const out: { date: string; weekday: number }[] = [];
  const from = new Date(start + 'T00:00:00Z');
  for (let i = 0; i < days; i++) {
    const d = new Date(from.getTime() + i * 86400000);
    out.push({ date: d.toISOString().slice(0, 10), weekday: d.getUTCDay() });
  }
  return out;
}
const markKeys = new Set(marks.map(([m]) => m));

/**
 * Save a month of attendance in one go.
 *
 * Each cell is a (record, day, mark). Sending the whole grid means a day the office cleared is
 * written as cleared, not silently kept: the payload is the truth for the days it names. Every row is
 * version-checked, so two people marking the same month cannot overwrite each other, and the whole
 * month lands in one transaction — a half-saved month would make a wrong payslip.
 */
export async function saveAttendance(
  db: Database,
  user: Actor,
  q: Row,
  raw: unknown,
  calendar: Calendar = 'gregorian',
) {
  writer(user);
  const b = obj(raw);
  const monthly = b.mode === 'month';
  const cells = b.cells;
  if (!Array.isArray(cells) || cells.length < 1 || cells.length > 6000)
    fail(400, 'تعداد خانه‌های حاضری باید بین ۱ و ۶۰۰۰ باشد.');
  // A mark belongs to one person in one project. The merged grid is a report, so a save that names
  // no single project is refused here with a sentence instead of failing on a missing id later.
  if (q.project === 'all') fail(400, 'برای ثبت حاضری، یک پروژه را انتخاب کنید.');
  return db.transaction(async (sql) => {
    const p = await projectAccess(sql, user, q.project);
    const month = monthly ? checkedMonth(b.month, calendar) : null;
    const single = monthly ? null : checkedDate(b.date);
    const seen = new Set<string>();
    const parsed = (cells as unknown[]).map((raw) => {
      const v = obj(raw);
      const kind: 'employee' | 'machine' | null =
        v.kind === 'machine' ? 'machine' : v.kind === 'employee' ? 'employee' : null;
      if (!kind) fail(400, 'نوع ردیف حاضری معتبر نیست.');
      const record = id(v.id, kind === 'machine' ? 'ماشین' : 'کارمند');
      const date = single ?? checkedDate(v.date);
      if (month && (date < month.start || date > month.end))
        fail(400, 'تاریخ حاضری باید در همان ماه انتخاب‌شده باشد.');
      // `null` clears the day: the office wiped the cell on purpose.
      const status = v.status == null ? null : String(v.status);
      if (status !== null && !markKeys.has(status as never)) fail(400, 'وضعیت حاضری معتبر نیست.');
      const key = `${kind}:${record}:${date}`;
      if (seen.has(key)) fail(400, 'یک خانه دو بار فرستاده شده است.');
      seen.add(key);
      return {
        kind,
        record,
        date,
        status,
        notes: text(v.notes, 500, 'یادداشت'),
        version: v.version == null ? null : id(v.version, 'نسخهٔ حاضری'),
      };
    });
    // Every named row must belong to this project. A mark is only *written* for a row that is still
    // active — that is the point of the check — but a *clear* is a deletion of what is already there:
    // a worker who left, or a machine sold, can still have a day that was marked in error, and the
    // office has to be able to take it back. Requiring an active row for a clear refused the whole
    // batch («همهٔ کارمندان باید فعال…») whenever the grid held one inactive row, so nothing on the
    // screen could be corrected until that row was removed from the grid.
    const staffIds = [...new Set(parsed.filter((c) => c.kind === 'employee').map((c) => c.record))];
    const machineIds = [...new Set(parsed.filter((c) => c.kind === 'machine').map((c) => c.record))];
    const written = <T extends { kind: string | null; status: string | null }>(rows: T[], kind: string) =>
      rows.filter((c) => c.kind === kind && c.status !== null);
    const writeStaff = [...new Set(written(parsed, 'employee').map((c) => c.record))];
    const writeMachines = [...new Set(written(parsed, 'machine').map((c) => c.record))];
    if (staffIds.length) {
      const found = await sql.query(
        'SELECT id FROM employees WHERE project_id=$1 AND id=ANY($2::int[]) AND archived_at IS NULL',
        [p, staffIds],
      );
      if (found.length !== staffIds.length) fail(400, 'همهٔ کارمندان باید متعلق به همین پروژه باشند.');
    }
    if (machineIds.length) {
      const found = await sql.query(
        'SELECT id FROM machinery WHERE project_id=$1 AND id=ANY($2::int[]) AND archived_at IS NULL',
        [p, machineIds],
      );
      if (found.length !== machineIds.length) fail(400, 'همهٔ ماشین‌ها باید متعلق به همین پروژه باشند.');
    }
    if (writeStaff.length) {
      const active = await sql.query(
        "SELECT id FROM employees WHERE project_id=$1 AND id=ANY($2::int[]) AND status='active'",
        [p, writeStaff],
      );
      if (active.length !== writeStaff.length)
        fail(400, 'برای کارمند غیرفعال نمی‌توان حاضری نوشت؛ فقط پاک‌کردن روزها ممکن است.');
    }
    if (writeMachines.length) {
      const active = await sql.query(
        "SELECT id FROM machinery WHERE project_id=$1 AND id=ANY($2::int[]) AND status<>'inactive'",
        [p, writeMachines],
      );
      if (active.length !== writeMachines.length)
        fail(400, 'برای ماشین غیرفعال نمی‌توان حاضری نوشت؛ فقط پاک‌کردن روزها ممکن است.');
    }
    const conflict = () => fail(409, 'حاضری تغییر کرده است. صفحه را تازه کنید و دوباره ثبت کنید.');
    const saveOne = async (table: string, column: string, owner: number[]) => {
      if (!owner.length) return { saved: 0, cleared: 0 };
      const before = await sql.query(
        `SELECT ${column} AS owner,entry_date,version FROM ${table}
          WHERE project_id=$1 AND ${column}=ANY($2::int[]) AND entry_date = ANY($3::date[]) FOR UPDATE`,
        [p, owner, datesOf(parsed, column)],
      );
      const versions = new Map(before.map((r) => [`${r.owner}:${r.entry_date}`, r.version]));
      const mine = parsed.filter((c) =>
        column === 'employee_id' ? c.kind === 'employee' : c.kind === 'machine',
      );
      for (const c of mine) if ((versions.get(`${c.record}:${c.date}`) ?? null) !== c.version) conflict();
      // Two lists of values do not describe two cells: `=ANY(people) AND =ANY(days)` is the whole
      // grid of that rectangle, so clearing two diagonal cells wiped four — the two the office meant
      // and the two it had marked the day before. Each cell is named as the pair it is.
      const clear = mine.filter((c) => c.status === null);
      // A clear is reported as the number of cells that were really wiped, not the number asked for:
      // the grid sends every cell the reader touched, and a day that was already blank has nothing to
      // remove — counting it again told the reader «۳ پاک شد» for one deletion.
      const wiped = clear.length
        ? await sql.query(
            `DELETE FROM ${table} t USING jsonb_to_recordset($2::jsonb) AS c(owner int,entry_date date)
              WHERE t.project_id=$1 AND t.${column}=c.owner AND t.entry_date=c.entry_date
              RETURNING t.entry_date`,
            [p, JSON.stringify(clear.map((c) => ({ owner: c.record, entry_date: c.date })))],
          )
        : [];
      const write = mine.filter((c) => c.status !== null);
      if (!write.length) return { saved: 0, cleared: wiped.length };
      const saved = await sql.query<Row>(
        `WITH changes AS (SELECT * FROM jsonb_to_recordset($3::jsonb) AS r(owner int,entry_date date,status text,notes text,version int))
         INSERT INTO ${table}(project_id,${column},entry_date,status,notes,updated_by)
         SELECT $1,owner,entry_date,status,notes,$2 FROM changes ORDER BY owner,entry_date
         ON CONFLICT(${column},entry_date) DO UPDATE
           SET status=excluded.status,notes=excluded.notes,updated_by=excluded.updated_by,updated_at=now(),version=${table}.version+1
           WHERE ${table}.version=(SELECT version FROM changes WHERE owner=excluded.${column} AND entry_date=excluded.entry_date)
         RETURNING ${column} AS owner,entry_date`,
        [
          p,
          user.id,
          JSON.stringify(
            write.map((c) => ({
              owner: c.record,
              entry_date: c.date,
              status: c.status,
              notes: c.notes,
              version: c.version,
            })),
          ),
        ],
      );
      if (saved.length !== write.length) conflict();
      return { saved: saved.length, cleared: wiped.length };
    };
    const staff = await saveOne('attendance', 'employee_id', staffIds);
    const machines = await saveOne('machine_attendance', 'machine_id', machineIds);
    await audit(
      sql,
      user.id,
      'upsert',
      'attendance',
      null,
      p,
      null,
      { mode: monthly ? 'month' : 'day', date: single, month: month?.start?.slice(0, 7) ?? null },
      { reversible: false },
    );
    return { saved: staff.saved + machines.saved, cleared: staff.cleared + machines.cleared };
  });
}
/** The dates a batch actually touches for one owner kind, so the version lock reads only those. */
function datesOf(cells: { kind: string | null; date: string }[], column: string) {
  return [
    ...new Set(
      cells
        .filter((c) => (column === 'employee_id' ? c.kind === 'employee' : c.kind === 'machine'))
        .map((c) => c.date),
    ),
  ];
}
export async function generatePayroll(
  db: Database,
  user: Actor,
  q: Row,
  raw: unknown,
  calendar: Calendar = 'gregorian',
) {
  writer(user);
  const { start, end, days, month } = checkedMonth(obj(raw).month, calendar);
  return db.transaction(async (sql) => {
    const p = await projectAccess(sql, user, q.project);
    await sql.query('SELECT id FROM projects WHERE id=$1 FOR UPDATE', [p]);
    const [result] = await sql.query(
      // Paid days follow the attendance, with one exception: a slip the office edited by hand keeps the
      // number it was given. The two cases are told apart by comparing the stored `paid_days` with the
      // `present_days` the same run produced — while they agree the figure is the machine's, and the
      // moment they differ somebody typed it.
      //
      // This used to keep the old `paid_days` unconditionally, so a day marked absent after the first
      // payroll run never reached the money: a slip read «۳۰ روز حاضر» beside a wage for ۳۱, and the
      // `gross` was rebuilt from the same stale number, so the total did not move either.
      //
      // A *paid* day is a day present or a day on paid leave (the payroll's own «مرخصی» mark); an
      // absence and a holiday are the two days that are not paid. `present_days` keeps its own
      // meaning — the days the office marked present — so a printed slip still says what it always
      // said. While the generator paid `present` only, a worker on approved paid leave lost a day's
      // wage for a day they were entitled to: the one place attendance was *wrong* about money
      // rather than silent.
      `WITH marks AS (
        SELECT employee_id,COUNT(*)::integer AS present FROM attendance WHERE project_id=$1 AND entry_date BETWEEN $2 AND $3 AND status='present' GROUP BY employee_id
      ), paid_marks AS (
        SELECT employee_id,COUNT(*)::integer AS paid FROM attendance WHERE project_id=$1 AND entry_date BETWEEN $2 AND $3 AND status IN ('present','leave') GROUP BY employee_id
      ), paid_in_month AS (
        -- Money a worker has already received this month, read from the one ledger: an advance paid into
        -- their account, or a wage posted straight to the person as an expense. Both are already in
        -- hand, so both are deducted when the payslip is made.
        SELECT l.account_id,l.currency,SUM(l.debit)::bigint AS amount FROM ledger l
        WHERE l.project_id=$1 AND l.approval_status='approved' AND l.debit>0
          AND l.entry_date BETWEEN $2 AND $3
          AND EXISTS (SELECT 1 FROM employees e2 WHERE e2.account_id=l.account_id AND e2.project_id=l.project_id AND e2.archived_at IS NULL)
        GROUP BY l.account_id,l.currency
      ), employees_in_month AS (
        -- Who was on the payroll that month is a question of dates, not of the status column today:
        -- a person hired in March has no payslip in January, and a person who left on the 9th is paid
        -- for the days they worked, with their last month cut at their leaving date. Reading only
        -- 'active' gave a December slip to everybody hired the following spring, and dropped the
        -- final month of everyone who had left — the one payslip an office is sure to look for.
        SELECT e.id,e.salary,e.currency,coalesce(m.present,0) AS present,coalesce(pm.paid,0) AS paid,
          coalesce(a.amount,0) AS advance,
          GREATEST($2::date,COALESCE(e.hire_date,$2::date)) AS first_day,
          LEAST($3::date,COALESCE(e.termination_date,$3::date)) AS last_day
        FROM employees e LEFT JOIN marks m ON m.employee_id=e.id
          LEFT JOIN paid_marks pm ON pm.employee_id=e.id
          LEFT JOIN paid_in_month a ON a.account_id=e.account_id AND a.currency=e.currency
        WHERE e.project_id=$1 AND e.archived_at IS NULL
          -- A staff row saved before the hire date was required has no date to compare: it is paid
          -- as it always was, rather than silently dropped from every month.
          AND (e.hire_date IS NULL OR e.hire_date <= $3::date)
          AND (e.termination_date IS NULL OR e.termination_date >= $2::date)
      ), published AS (
        INSERT INTO payroll(project_id,employee_id,pay_month,present_days,paid_days,salary,gross,advance,net,currency,created_by,priced_calendar)
        SELECT $1,id,$4,LEAST(present,last_day-first_day+1),LEAST(paid,last_day-first_day+1),salary,
          round(salary::numeric*LEAST(paid,last_day-first_day+1)/$5::integer)::bigint,advance,
          round(salary::numeric*LEAST(paid,last_day-first_day+1)/$5::integer)::bigint-advance,currency,$6,$7 FROM employees_in_month
        ON CONFLICT(project_id,employee_id,pay_month) DO UPDATE SET
          present_days=excluded.present_days,
          salary=excluded.salary,
          paid_days=CASE
            WHEN payroll.archived_at IS NULL AND payroll.paid_days <> payroll.present_days THEN payroll.paid_days
            ELSE excluded.paid_days END,
          gross=CASE
            WHEN payroll.archived_at IS NULL THEN round(excluded.salary::numeric * CASE
              WHEN payroll.paid_days <> payroll.present_days THEN payroll.paid_days
              ELSE excluded.paid_days END / $5::integer)::bigint
            ELSE excluded.gross END,
          currency=excluded.currency,advance=excluded.advance,
          deductions=CASE WHEN payroll.archived_at IS NULL THEN payroll.deductions ELSE 0 END,
          additions=CASE WHEN payroll.archived_at IS NULL THEN payroll.additions ELSE 0 END,
          topup=CASE WHEN payroll.archived_at IS NULL THEN payroll.topup ELSE 0 END,
          tax=CASE WHEN payroll.archived_at IS NULL THEN payroll.tax ELSE 0 END,
          notes=CASE WHEN payroll.archived_at IS NULL THEN payroll.notes ELSE NULL END,
          net=CASE WHEN payroll.archived_at IS NULL
            THEN round(excluded.salary::numeric * CASE
                 WHEN payroll.paid_days <> payroll.present_days THEN payroll.paid_days
                 ELSE excluded.paid_days END / $5::integer)::bigint
               - payroll.deductions - payroll.tax - excluded.advance + payroll.additions + payroll.topup
            ELSE excluded.net END,
          priced_calendar=excluded.priced_calendar,
          version=payroll.version+1,updated_at=now(),archived_at=NULL
        WHERE payroll.archived_at IS NOT NULL OR payroll.currency=excluded.currency
        RETURNING id
      ) SELECT (SELECT COUNT(*)::integer FROM published) AS saved,(SELECT COUNT(*)::integer FROM employees_in_month) AS eligible`,
      [p, start, end, month, days, user.id, calendar],
    );
    if (result.saved !== result.eligible)
      fail(409, 'واحد پولی معاش تغییر کرده است. پیش از تولید مجدد، فیش موجود را بررسی و بایگانی کنید.');
    // A slip made by an earlier run belongs to whoever was eligible then. Once the dates say a person
    // was never on the payroll in this month (hired later, or had already left), that slip is not a
    // record of anything — leaving it behind kept a wrong number in the payroll total for ever.
    const stale = await sql.query(
      `DELETE FROM payroll y USING employees e
        WHERE y.project_id=$1 AND y.pay_month=$2 AND y.employee_id=e.id AND y.archived_at IS NULL
          AND e.project_id=y.project_id
          AND ((e.hire_date IS NOT NULL AND e.hire_date > $3::date) OR (e.termination_date IS NOT NULL AND e.termination_date < $4::date))
        RETURNING y.id`,
      [p, month, end, start],
    );
    await audit(sql, user.id, 'generate', 'payroll', null, p, null, {
      month,
      saved: result.saved,
      removed: stale.length,
    });
    return { saved: result.saved as number, removed: stale.length };
  });
}
function reportRange(q: Row, calendar: Calendar = 'gregorian') {
  if (q.month) return checkedMonth(q.month, calendar);
  const start = q.from ? checkedDate(q.from) : '1900-01-01',
    end = q.to ? checkedDate(q.to) : '2199-12-31';
  if (start > end) fail(400, 'بازهٔ تاریخ درست نیست.');
  return { start, end };
}
export async function contractLedger(
  sql: Sql,
  user: Actor,
  q: Row,
  max = 500,
  calendar: Calendar = 'gregorian',
) {
  const p = await projectAccess(sql, user, q.project),
    contract = id(q.contract, 'قرارداد');
  const { start, end } = reportRange(q, calendar);
  // A contract is signed either with one of the office's own accounts (a contractor) or with a
  // buyer. The statement is the same paper in both cases, so both parties have to reach it: asking
  // only for `party_type='kahta'` made every buyer contract answer 404. The side is now the name the
  // contract itself carries, with the internal account as the fallback for a row saved before that.
  const [detail] = await sql.query(
    `SELECT c.id,c.doc_no,c.title,c.currency,c.party_type,
       COALESCE(NULLIF(c.party_name,''),k.name) AS party
     FROM contracts c
     LEFT JOIN kahta k ON k.project_id=c.project_id AND k.id=c.account_id
     WHERE c.project_id=$1 AND c.id=$2 AND c.archived_at IS NULL`,
    [p, contract],
  );
  if (!detail) fail(404, 'قرارداد یافت نشد.');
  const base = 'project_id=$1 AND contract_id=$2 AND archived_at IS NULL AND entry_date<=$4';
  const signed = "CASE WHEN kind='work' THEN amount ELSE -amount END";
  const params = [p, contract, start, end];
  const totals = await sql.query(
    `SELECT currency,COALESCE(SUM(${signed}) FILTER(WHERE entry_date<$3),0) AS opening,
     COALESCE(SUM(amount) FILTER(WHERE entry_date>=$3 AND kind='work'),0) AS work,COALESCE(SUM(amount) FILTER(WHERE entry_date>=$3 AND kind='payment'),0) AS payment,SUM(${signed}) AS closing
    FROM settlements WHERE ${base} GROUP BY currency ORDER BY currency`,
    params,
  );
  const page = await sql.query(
    `SELECT id,entry_date,kind,description,quantity,unit,unit_price,amount,currency,notes
    FROM settlements WHERE ${base} AND entry_date>=$3 ORDER BY entry_date,id LIMIT $5`,
    [...params, max + 1],
  );
  const running = new Map(totals.map((r) => [r.currency, BigInt(r.opening)]));
  const rows = page.slice(0, max).map((r) => {
    const balance = (running.get(r.currency) ?? 0n) + BigInt(r.amount) * (r.kind === 'work' ? 1n : -1n);
    running.set(r.currency, balance);
    return { ...r, balance: balance.toString() } as Row;
  });
  // A buyer contract has no settlement lines of its own — the money on it is the receipts of the
  // project — so the statement says so instead of showing an empty book that looks broken.
  return {
    detail,
    totals,
    rows,
    truncated: page.length > max,
    start,
    end,
    settlements: detail.party_type === 'kahta',
  };
}
export async function fuelReport(
  sql: Sql,
  user: Actor,
  q: Row,
  max = 500,
  calendar: Calendar = 'gregorian',
) {
  const p = await projectAccess(sql, user, q.project),
    mid = id(q.machine, 'ماشین');
  const { start, end } = reportRange(q, calendar);
  const [detail] = await sql.query(
    'SELECT id,name,serial_no FROM machinery WHERE project_id=$1 AND id=$2 AND archived_at IS NULL',
    [p, mid],
  );
  if (!detail) fail(404, 'ماشین یافت نشد.');
  const where = 'project_id=$1 AND machine_id=$2 AND entry_date BETWEEN $3 AND $4 AND archived_at IS NULL';
  const params = [p, mid, start, end];
  const [totals] = await sql.query<Row>(
    `SELECT COUNT(*)::integer AS trips,COALESCE(SUM(fuel_added),0) AS added,COALESCE(SUM(fuel_used),0) AS used,COALESCE(SUM(hours),0) AS hours,COALESCE(SUM(km_in-km_out),0) AS distance FROM machine_logs WHERE ${where}`,
    params,
  );
  const rows = await sql.query(
    `SELECT * FROM machine_logs WHERE ${where} ORDER BY entry_date,id LIMIT $5`,
    [...params, max + 1],
  );
  // Whether the machine worked on a day is the attendance grid's answer, not the logbook's: the
  // logbook holds the trips somebody remembered to write, the grid is filled every morning. The same
  // marks decide the machine's hire on a contract, so the fuel report and the contract finally agree
  // about a machine's month — the report used to show whatever trips had been written and nothing
  // said how many days of that month the machine had actually stood on site.
  const [attendance] = await sql.query<Row & { worked: number; idle: number; marked: number }>(
    `SELECT COUNT(*) FILTER (WHERE status='present')::integer AS worked,
            COUNT(*) FILTER (WHERE status<>'present')::integer AS idle,
            COUNT(*)::integer AS marked
       FROM machine_attendance
      WHERE project_id=$1 AND machine_id=$2 AND entry_date BETWEEN $3 AND $4`,
    params,
  );
  // Litres per worked day is the figure a workshop actually compares across machines; it is null
  // while nothing is marked rather than a division by zero dressed up as a number.
  //
  // The figure is returned in the same integer hundredths the litres are stored in, because that is
  // what the screen's money formatter reads: rounding it into a decimal string here made the panel
  // throw `Cannot convert 0.00 to a BigInt` and the whole fuel report render blank.
  const worked = Number(attendance?.worked ?? 0);
  const perDay = (v: unknown) =>
    worked > 0 ? roundDiv(BigInt(String(v ?? 0)), BigInt(worked)).toString() : null;
  return {
    detail,
    totals: {
      ...totals,
      worked_days: worked,
      idle_days: Number(attendance?.idle ?? 0),
      marked_days: Number(attendance?.marked ?? 0),
      used_per_day: perDay(totals.used),
      added_per_day: perDay(totals.added),
      // The logbook totals beside the grid's own counts. Cast to `Row` on purpose: the export reads
      // the figures by column name, so this object must keep the row's index signature.
    } as Row,
    rows: rows.slice(0, max),
    truncated: rows.length > max,
    start,
    end,
  };
}
/**
 * How many bills are waiting for a review in the header's scope.
 *
 * The bell in the header used to carry a dot that was drawn whether or not anything waited, so every
 * reader was told there was work and found none. It asks this instead — one count over the same set
 * the link opens (`/m/expenses?status=pending`), so a dot that is lit means a bill is really there.
 * Reading the whole dashboard to learn one number was the alternative, and it counts currencies,
 * categories and a twelve-week chart to answer a question with one digit in it.
 */
export async function pendingReviews(sql: Sql, user: Actor, q: Row = {}) {
  const projects = await visibleProjects(sql, user);
  const pids =
    q.project && q.project !== 'all'
      ? [await projectAccess(sql, user, q.project)]
      : projects.map((p) => p.id);
  const [row] = await sql.query<{ count: number }>(
    `SELECT COUNT(*)::integer AS count FROM expenses
     WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL AND approval_status='pending'`,
    [pids],
  );
  return { pending: row?.count ?? 0 };
}

/**
 * How far the workspace has been set up, for the first-run guide on the dashboard.
 * Every step is a plain existence check, so the guide can never claim more than the data shows.
 */
export async function setupProgress(sql: Sql, user: Actor, q: Row = {}) {
  const projects = await visibleProjects(sql, user);
  // The guide sits on the dashboard, so it follows the same scope: one project when the workspace
  // is narrowed to one, and everything the user may see otherwise.
  const pids =
    q.project && q.project !== 'all'
      ? [await projectAccess(sql, user, q.project)]
      : projects.map((p) => p.id);
  // Every step is a count over the same project list, so they belong in one statement: PGlite runs
  // statements one after another anyway, and the dashboard paid eight round trips for six numbers.
  const [steps] = await sql.query<Record<string, number | boolean>>(
    `SELECT
      (SELECT COUNT(*) FROM kahta WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL AND kind<>'P')::integer AS accounts,
      (SELECT COUNT(*) FROM receipts WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL)::integer AS receipts,
      (SELECT COUNT(*) FROM expenses WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL)::integer AS expenses,
      (SELECT COUNT(*) FROM employees WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL)::integer AS staff,
      (SELECT COUNT(*) FROM contracts WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL)::integer AS contracts,
      (SELECT COUNT(*) FROM machinery WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL)::integer AS machines,
      (SELECT COUNT(*) FROM (SELECT project_id,account_id FROM advances WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL
        UNION SELECT project_id,account_id FROM expenses WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL) t)::integer AS opening,
      (SELECT btrim(COALESCE(name,'')) <> '' AND btrim(COALESCE(address,'')) <> '' FROM company WHERE id=1) AS company`,
    [pids],
  );
  return {
    projects: projects.length,
    company: Boolean(steps?.company),
    accounts: Number(steps?.accounts ?? 0),
    staff: Number(steps?.staff ?? 0),
    contracts: Number(steps?.contracts ?? 0),
    machines: Number(steps?.machines ?? 0),
    opening: Number(steps?.opening ?? 0),
    receipts: Number(steps?.receipts ?? 0),
    expenses: Number(steps?.expenses ?? 0),
  };
}

/**
 * The account's own page: every movement of one account in date order with a running balance, the
 * way the paper balance sheet reads, plus the two figures the office checks first — what came in and
 * what went out, per currency. `rebuild` recomputes the ledger from the documents themselves, which is
 * how an old installation (or a failed import) repairs its balances without touching a document.
 */
export async function accountLedger(sql: Sql, user: Actor, q: Row, rebuild: boolean): Promise<Row> {
  // Reading an account's statement is a reading right: a viewer who may open the project is allowed
  // to see one account's balance and movements. Only the repair rewrites the ledger, and the button
  // that starts it is shown to the roles that may archive — so the server asks for the same right
  // rather than the looser "any writer".
  if (rebuild) archiver(user);
  const p = await projectAccess(sql, user, q.project);
  const account = id(q.account);
  const [detail] = await sql.query('SELECT * FROM kahta WHERE id=$1 AND project_id=$2', [account, p]);
  if (!detail) fail(404, 'کهاته یافت نشد.');
  if (rebuild) {
    // Documents are the truth; the ledger is their shadow. This repair re-posts the project from its
    // documents through the very routine a save uses, instead of keeping a second copy of those rules:
    // the hand-written version had already drifted, rebuilding three of the five sources and losing a
    // sarafi's revenue and exchange rows — a repair that changed the balance it was meant to fix.
    await sql.query('DELETE FROM ledger WHERE project_id=$1', [p]);
    for (const [key, statement] of [
      ['receipts', 'SELECT * FROM receipts WHERE project_id=$1 AND archived_at IS NULL'],
      ['expenses', 'SELECT * FROM expenses WHERE project_id=$1 AND archived_at IS NULL'],
      ['advances', 'SELECT * FROM advances WHERE project_id=$1 AND archived_at IS NULL'],
      ['revenue', 'SELECT * FROM revenue WHERE project_id=$1 AND archived_at IS NULL'],
      ['exchange', 'SELECT * FROM exchange WHERE project_id=$1 AND archived_at IS NULL'],
    ] as const)
      for (const row of await sql.query<Row>(statement, [p])) await postMovements(sql, user, key, row, p);
    await audit(sql, user.id, 'generate', 'kahta', account, p, null, { rebuild: true });
  }
  // The statement walks back from the newest movement, a page at a time, exactly as the listings do:
  // the totals above it are the whole account, so a list that quietly stopped at its 500th movement
  // left the oldest rows — and the running balance carried on the top row — disagreeing with the
  // balance sheet beside it, with nothing on the card to say the list had been cut.
  const size = limit(q.limit, 50, maxPageSize);
  const where = ['l.project_id=$1', 'l.account_id=$2', "l.approval_status='approved'"];
  const args: unknown[] = [p, account];
  if (q.before) {
    const token = cursorToken(q.before);
    const [date, rawId] = String(token).includes(':') ? String(token).split(':') : [null, String(token)];
    if (date) {
      const pair = `(l.entry_date,l.id)<(${bind(args, checkedDate(date))}::date,${bind(args, Number(rawId))}::bigint)`;
      where.push(pair);
    } else where.push(`l.id<${bind(args, Number(rawId))}`);
  }
  const rows = await sql.query(
    `SELECT l.id,l.entry_date,l.source,l.source_id,l.doc_no,l.description,l.debit,l.credit,l.currency,l.approval_status,
       SUM(l.debit-l.credit) OVER (PARTITION BY l.currency ORDER BY l.entry_date,l.id) AS running
     FROM ledger l WHERE ${where.join(' AND ')}
     ORDER BY l.entry_date DESC,l.id DESC LIMIT ${bind(args, size + 1)}`,
    args,
  );
  const [totals] = await Promise.all([
    sql.query(
      `SELECT currency,SUM(debit) AS debit,SUM(credit) AS credit,SUM(debit-credit) AS balance
     FROM ledger WHERE project_id=$1 AND account_id=$2 AND approval_status='approved' GROUP BY currency ORDER BY currency`,
      [p, account],
    ),
  ]);
  const page = rows.slice(0, size),
    last = page.at(-1);
  // How many movements the account has, so the pager can name the page count beside the whole-account
  // totals it already shows. The statement had a next-cursor but no end, so a reader could not tell
  // «one more page» from «a year more pages».
  const [counted] = await sql.query<{ total: number }>(
    `SELECT COUNT(*)::integer AS total FROM ledger l
      WHERE l.project_id=$1 AND l.account_id=$2 AND l.approval_status='approved'`,
    [p, account],
  );
  return {
    detail,
    rows: page,
    totals,
    total: counted?.total ?? 0,
    rebuilt: rebuild,
    size,
    // The cursor is the row's date and id: two movements on one day are common, so the id keeps the
    // walk from skipping or repeating a row at a page boundary.
    next: rows.length > size && last ? `${last.entry_date}:${last.id}` : null,
  };
}

/**
 * The day book: one page per day, in date order, with the cash that came in, the cash that went out
 * and the balance it left behind.
 *
 * This is the page an office actually keeps by hand — «روزنامچه» — and it is never written by hand
 * here: every line is a movement the ledger already holds, made by a receipt, an approved expense, an
 * advance, revenue handed to a sarafi or a currency deal. Writing it from the documents instead of
 * from the ledger would be a second set of rules to keep in step; reading the ledger means the day's
 * closing figure is by construction the balance the finance report and the account statements show.
 *
 * Two choices are deliberately visible on the page rather than hidden:
 *
 *   * it is one currency, because «the balance» of a book holding both afghanis and dollars is not a
 *     number until the two are converted, and the office's rate changes daily;
 *   * it is one account or all of them, because a cashier closes one drawer and a manager closes the
 *     project. The account column is shown in both cases, so a merged page still says where each
 *     line moved.
 *
 * A day with no movement is left out rather than printed as an empty ruled line.
 */
export async function cashBook(sql: Sql, user: Actor, q: Row, max = 5000): Promise<Row> {
  const p = await projectAccess(sql, user, q.project);
  const currency = q.currency === 'USD' ? 'USD' : 'AFN';
  // The account is chosen from the project's own, and a chosen account of another project is refused
  // instead of silently answered with this project's merged book.
  const account = q.account ? id(q.account, 'حساب') : null;
  if (account) {
    const [own] = await sql.query('SELECT id FROM kahta WHERE id=$1 AND project_id=$2', [account, p]);
    if (!own) fail(404, 'حساب یافت نشد.');
  }
  const { start, end } = reportRange(q);
  // The period is asked as `$3`/`$4` and the account as `$5`, so both statements below can share the
  // same argument list — binding a value twice wrote a statement whose parameter count and count of
  // `$n` did not match, and the page answered with a 500 for every period.
  const base = ['l.project_id=$1', 'l.currency=$2', "l.approval_status='approved'"];
  // Each statement carries exactly the arguments it references: a prepared statement refuses a list
  // with a parameter it never uses, which is what made every request a 500.
  const openingArgs: unknown[] = [p, currency, start];
  const lineArgs: unknown[] = [p, currency, end];
  const accountClause = (args: unknown[]) => (account ? ` AND l.account_id=${bind(args, account)}` : '');
  // What the book already held when the period opened. The opening figure is read from the ledger
  // before `start` and not from the documents: a receipt whose entry date is the first of the month
  // is part of the period, and everything earlier is the opening balance, whichever section made it.
  const [opening] = await sql.query<{ balance: string }>(
    `SELECT COALESCE(SUM(l.debit-l.credit),0) AS balance FROM ledger l
      WHERE ${base.join(' AND ')}${accountClause(openingArgs)} AND l.entry_date<$3`,
    openingArgs,
  );
  // The day's lines, oldest first, so the running balance grows down the page the way a day book is
  // read. A day's own total is worked out below from its lines rather than by a second query.
  const lines = await sql.query<Row>(
    `SELECT l.id,l.entry_date,l.account_id,k.name AS account,l.source,l.source_id,l.doc_no,
       COALESCE(l.description,'') AS description,l.debit,l.credit,(l.debit-l.credit) AS change
     FROM ledger l JOIN kahta k ON k.project_id=l.project_id AND k.id=l.account_id
     WHERE ${base.join(' AND ')}${accountClause(lineArgs)} AND l.entry_date<=$3
     ORDER BY l.entry_date,l.id LIMIT ${Number(max) + 1}`,
    lineArgs,
  );
  // One page per day: the rows of a day, and the day's three figures. The running balance is carried
  // across the days, so the last figure of a day is the first figure of the next one — which is the
  // whole point of the book.
  const days: Row[] = [];
  let running = BigInt(opening?.balance ?? 0);
  for (const line of lines.slice(0, max)) {
    const change = BigInt(String(line.change ?? 0));
    running += change;
    let day = days.at(-1);
    if (!day || day.date !== line.entry_date) {
      day = { date: line.entry_date, debit: 0n, credit: 0n, rows: [] as Row[], balance: '0' };
      days.push(day);
    }
    day.debit = BigInt(String(day.debit)) + BigInt(String(line.debit ?? 0));
    day.credit = BigInt(String(day.credit)) + BigInt(String(line.credit ?? 0));
    day.balance = running.toString();
    (day.rows as Row[]).push({ ...line, balance: running.toString() });
  }
  // BigInt does not survive JSON, and these figures are read by the screen's money formatter, so each
  // day is handed over as strings — the same shape the account statement already uses.
  for (const day of days) {
    day.debit = String(day.debit);
    day.credit = String(day.credit);
  }
  const totals = days.reduce(
    (sum, day) => ({
      debit: sum.debit + BigInt(String(day.debit)),
      credit: sum.credit + BigInt(String(day.credit)),
    }),
    { debit: 0n, credit: 0n },
  );
  return {
    currency,
    account,
    start,
    end,
    opening: String(opening?.balance ?? 0),
    closing: running.toString(),
    debit: totals.debit.toString(),
    credit: totals.credit.toString(),
    days,
    truncated: lines.length > max,
  };
}
