import { marks } from '../shared/catalog';
import { type FlowTotal } from '../shared/finance';
import { today, inclusiveDays } from '../shared/values';
import { audit, bind, type Database, type Row, type Sql } from './db';
import {
  checkedDate,
  checkedMonth,
  fail,
  id,
  limit,
  obj,
  projectAccess,
  text,
  visibleProjects,
  writer,
  type Actor,
} from './guard';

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
  const params: unknown[] = [pids];
  const dateFilter =
    (from ? ` AND entry_date >= ${bind(params, from)}` : '') +
    (to ? ` AND entry_date <= ${bind(params, to)}` : '');
  const cond = `project_id=ANY($1::integer[]) AND archived_at IS NULL${dateFilter}`;
  const union = `SELECT project_id,'receipt' AS kind,currency,amount FROM receipts WHERE ${cond}
    UNION ALL SELECT project_id,'expense',currency,amount FROM expenses WHERE approval_status='approved' AND ${cond}
    UNION ALL SELECT project_id,'revenue',currency,amount FROM revenue WHERE ${cond}
    UNION ALL SELECT project_id,'advance_'||source,currency,amount FROM advances WHERE ${cond}
    UNION ALL SELECT project_id,'equivalent',equivalent_currency,equivalent_amount FROM receipts WHERE equivalent_amount IS NOT NULL AND ${cond}`;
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
          `SELECT COUNT(*)::integer AS count FROM expenses WHERE ${cond} AND approval_status='pending'`,
          params,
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
  return {
    setup,
    projects: projects.filter((p) => visible.has(p.id)),
    totals,
    chart: chart.reverse(),
    categories,
    currency,
    pending: pending[0]?.count ?? 0,
    byAccountType,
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
  const [sums, history] = await Promise.all([
    sql.query(
      `SELECT currency,'advance' AS kind,SUM(amount) AS total FROM advances WHERE project_id=$1 AND account_id=$2 AND archived_at IS NULL GROUP BY currency
    UNION ALL SELECT currency,'expense',SUM(amount) FROM expenses WHERE project_id=$1 AND account_id=$2 AND archived_at IS NULL AND approval_status='approved' GROUP BY currency`,
      [p, a],
    ),
    sql.query(
      `SELECT * FROM (
      (SELECT id,entry_date,'advance' AS kind,amount,currency,notes AS description,'approved' AS status FROM advances WHERE project_id=$1 AND account_id=$2 AND archived_at IS NULL ORDER BY entry_date DESC,id DESC LIMIT 12)
      UNION ALL (SELECT id,entry_date,'expense',amount,currency,description,approval_status FROM expenses WHERE project_id=$1 AND account_id=$2 AND archived_at IS NULL ORDER BY entry_date DESC,id DESC LIMIT 12)
    ) movements ORDER BY entry_date DESC,id DESC,kind LIMIT 12`,
      [p, a],
    ),
  ]);
  return { detail, sums, history };
}

export async function attendanceList(sql: Sql, user: Actor, q: Row) {
  const p = await projectAccess(sql, user, q.project);
  const monthly = q.mode === 'month';
  const { start, end } = monthly
    ? checkedMonth(q.month)
    : { start: q.date ? checkedDate(q.date) : today(), end: null };
  const n = limit(q.limit, 40, 100),
    after = q.after ? id(q.after) : 0;
  if (!monthly) {
    const rows = await sql.query(
      `SELECT e.id,e.name,e.position,a.status,a.notes,a.version FROM employees e LEFT JOIN attendance a ON a.project_id=e.project_id AND a.employee_id=e.id AND a.entry_date=$2 WHERE e.project_id=$1 AND e.archived_at IS NULL AND e.status='active' AND e.id>$3 ORDER BY e.id LIMIT $4`,
      [p, start, after, n + 1],
    );
    return { rows: rows.slice(0, n), next: rows.length > n ? rows[n - 1].id : null };
  }
  const rows = await sql.query(
    `WITH staff AS (SELECT id,name,position FROM employees WHERE project_id=$1 AND archived_at IS NULL AND id>$4 ORDER BY id LIMIT $5)
    SELECT e.id,e.name,e.position,COUNT(*) FILTER(WHERE a.status='present')::integer AS present,COUNT(*) FILTER(WHERE a.status='absent')::integer AS absent,
     COUNT(*) FILTER(WHERE a.status='leave')::integer AS leave,COUNT(*) FILTER(WHERE a.status='holiday')::integer AS holiday,COUNT(a.employee_id)::integer AS marked
    FROM staff e LEFT JOIN attendance a ON a.project_id=$1 AND a.employee_id=e.id AND a.entry_date BETWEEN $2 AND $3 GROUP BY e.id,e.name,e.position ORDER BY e.id`,
    [p, start, end, after, n + 1],
  );
  return { rows: rows.slice(0, n), next: rows.length > n ? rows[n - 1].id : null };
}
export async function saveAttendance(db: Database, user: Actor, q: Row, raw: unknown) {
  writer(user);
  const b = obj(raw),
    date = checkedDate(b.date),
    changes = b.rows;
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > 100)
    fail(400, 'یک تا ۱۰۰ رکورد حاضری لازم است.');
  return db.transaction(async (sql) => {
    const p = await projectAccess(sql, user, q.project);
    const seen = new Set<number>();
    const list = (changes as unknown[]).map((r) => {
      const v = obj(r),
        employee_id = id(v.id, 'کارمند');
      if (seen.has(employee_id)) fail(400, 'کارمند تکراری است.');
      seen.add(employee_id);
      if (!marks.some(([m]) => m === v.status)) fail(400, 'وضعیت حاضری معتبر نیست.');
      return {
        employee_id,
        status: v.status,
        notes: text(v.notes, 500, 'یادداشت'),
        version: v.version == null ? null : id(v.version, 'نسخهٔ حاضری'),
      };
    });
    const ids = [...seen];
    const existing = await sql.query(
      'SELECT id FROM employees WHERE project_id=$1 AND id=ANY($2::int[]) AND archived_at IS NULL AND status=$3',
      [p, ids, 'active'],
    );
    if (existing.length !== ids.length) fail(400, 'همهٔ کارمندان باید فعال و متعلق به همین پروژه باشند.');
    const conflict = () => fail(409, 'حاضری تغییر کرده است. صفحه را تازه کنید و دوباره ثبت کنید.');
    const before = await sql.query(
      'SELECT employee_id,status,notes,version FROM attendance WHERE project_id=$1 AND entry_date=$2 AND employee_id=ANY($3::int[]) ORDER BY employee_id FOR UPDATE',
      [p, date, ids],
    );
    const versions = new Map(before.map((r) => [r.employee_id, r.version]));
    if (list.some((r) => (versions.get(r.employee_id) ?? null) !== r.version)) conflict();
    const saved = await sql.query(
      `WITH changes AS (SELECT * FROM jsonb_to_recordset($4::jsonb) AS r(employee_id int,status text,notes text,version int))
      INSERT INTO attendance(project_id,employee_id,entry_date,status,notes,updated_by)
      SELECT $1,employee_id,$2,status,notes,$3 FROM changes ORDER BY employee_id
      ON CONFLICT(employee_id,entry_date) DO UPDATE SET status=excluded.status,notes=excluded.notes,updated_by=excluded.updated_by,updated_at=now(),version=attendance.version+1
      WHERE attendance.version=(SELECT version FROM changes WHERE employee_id=excluded.employee_id) RETURNING employee_id,status,notes,version`,
      [p, date, user.id, JSON.stringify(list)],
    );
    if (saved.length !== list.length) conflict();
    await audit(
      sql,
      user.id,
      'upsert',
      'attendance',
      null,
      p,
      { date, rows: before },
      { date, rows: saved },
    );
    return { saved: saved.length };
  });
}
export async function generatePayroll(db: Database, user: Actor, q: Row, raw: unknown) {
  writer(user);
  const { start, end, days, month } = checkedMonth(obj(raw).month);
  return db.transaction(async (sql) => {
    const p = await projectAccess(sql, user, q.project);
    await sql.query('SELECT id FROM projects WHERE id=$1 FOR UPDATE', [p]);
    const [result] = await sql.query(
      `WITH marks AS (
        SELECT employee_id,COUNT(*)::integer AS present FROM attendance WHERE project_id=$1 AND entry_date BETWEEN $2 AND $3 AND status='present' GROUP BY employee_id
      ), advances_in_month AS (
        SELECT account_id,currency,SUM(amount)::bigint AS amount FROM advances WHERE project_id=$1 AND archived_at IS NULL AND entry_date BETWEEN $2 AND $3 GROUP BY account_id,currency
      ), employees_in_month AS (
        SELECT e.id,e.salary,e.currency,coalesce(m.present,0) AS present,coalesce(a.amount,0) AS advance
        FROM employees e LEFT JOIN marks m ON m.employee_id=e.id LEFT JOIN advances_in_month a ON a.account_id=e.account_id AND a.currency=e.currency
        WHERE e.project_id=$1 AND e.status='active' AND e.archived_at IS NULL
      ), published AS (
        INSERT INTO payroll(project_id,employee_id,pay_month,present_days,paid_days,salary,gross,advance,net,currency,created_by)
        SELECT $1,id,$4,present,present,salary,round(salary::numeric*present/$5::integer)::bigint,advance,round(salary::numeric*present/$5::integer)::bigint-advance,currency,$6 FROM employees_in_month
        ON CONFLICT(project_id,employee_id,pay_month) DO UPDATE SET
          present_days=excluded.present_days,
          salary=excluded.salary,
          paid_days=CASE WHEN payroll.archived_at IS NULL THEN payroll.paid_days ELSE excluded.paid_days END,
          gross=CASE WHEN payroll.archived_at IS NULL THEN round(excluded.salary::numeric*payroll.paid_days/$5::integer)::bigint ELSE excluded.gross END,
          currency=excluded.currency,advance=excluded.advance,
          deductions=CASE WHEN payroll.archived_at IS NULL THEN payroll.deductions ELSE 0 END,
          additions=CASE WHEN payroll.archived_at IS NULL THEN payroll.additions ELSE 0 END,
          topup=CASE WHEN payroll.archived_at IS NULL THEN payroll.topup ELSE 0 END,
          tax=CASE WHEN payroll.archived_at IS NULL THEN payroll.tax ELSE 0 END,
          notes=CASE WHEN payroll.archived_at IS NULL THEN payroll.notes ELSE NULL END,
          net=CASE WHEN payroll.archived_at IS NULL THEN round(excluded.salary::numeric*payroll.paid_days/$5::integer)::bigint-payroll.deductions-payroll.tax-excluded.advance+payroll.additions+payroll.topup ELSE excluded.net END,
          version=payroll.version+1,updated_at=now(),archived_at=NULL
        WHERE payroll.archived_at IS NOT NULL OR payroll.currency=excluded.currency
        RETURNING id
      ) SELECT (SELECT COUNT(*)::integer FROM published) AS saved,(SELECT COUNT(*)::integer FROM employees_in_month) AS eligible`,
      [p, start, end, month, days, user.id],
    );
    if (result.saved !== result.eligible)
      fail(409, 'واحد پولی معاش تغییر کرده است. پیش از تولید مجدد، فیش موجود را بررسی و بایگانی کنید.');
    await audit(sql, user.id, 'generate', 'payroll', null, p, null, { month, saved: result.saved });
    return { saved: result.saved as number };
  });
}
function reportRange(q: Row) {
  if (q.month) return checkedMonth(q.month);
  const start = q.from ? checkedDate(q.from) : '1900-01-01',
    end = q.to ? checkedDate(q.to) : '2199-12-31';
  if (start > end) fail(400, 'بازهٔ تاریخ درست نیست.');
  return { start, end };
}
export async function contractLedger(sql: Sql, user: Actor, q: Row, max = 500) {
  const p = await projectAccess(sql, user, q.project),
    contract = id(q.contract, 'قرارداد');
  const { start, end } = reportRange(q);
  const [detail] = await sql.query(
    "SELECT c.id,c.doc_no,c.title,c.currency,k.name AS party FROM contracts c JOIN kahta k ON k.project_id=c.project_id AND k.id=c.account_id WHERE c.project_id=$1 AND c.id=$2 AND c.party_type='kahta' AND c.archived_at IS NULL",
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
  return { detail, totals, rows, truncated: page.length > max, start, end };
}
export async function fuelReport(sql: Sql, user: Actor, q: Row, max = 500) {
  const p = await projectAccess(sql, user, q.project),
    mid = id(q.machine, 'ماشین');
  const { start, end } = reportRange(q);
  const [detail] = await sql.query(
    'SELECT id,name,serial_no FROM machinery WHERE project_id=$1 AND id=$2 AND archived_at IS NULL',
    [p, mid],
  );
  if (!detail) fail(404, 'ماشین یافت نشد.');
  const where = 'project_id=$1 AND machine_id=$2 AND entry_date BETWEEN $3 AND $4 AND archived_at IS NULL';
  const params = [p, mid, start, end];
  const [totals] = await sql.query(
    `SELECT COUNT(*)::integer AS trips,COALESCE(SUM(fuel_added),0) AS added,COALESCE(SUM(fuel_used),0) AS used,COALESCE(SUM(hours),0) AS hours,COALESCE(SUM(km_in-km_out),0) AS distance FROM machine_logs WHERE ${where}`,
    params,
  );
  const rows = await sql.query(
    `SELECT * FROM machine_logs WHERE ${where} ORDER BY entry_date,id LIMIT $5`,
    [...params, max + 1],
  );
  return { detail, totals, rows: rows.slice(0, max), truncated: rows.length > max, start, end };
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
      (SELECT COUNT(*) FROM kahta WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL)::integer AS accounts,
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
