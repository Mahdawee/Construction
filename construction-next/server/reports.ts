import { type FlowTotal } from '../shared/finance';
import type { Calendar } from '../shared/months';
import { maxPageSize, roundDiv } from '../shared/values';
import { inclusiveDays } from '../shared/values';
import { audit, bind, type Row, type Sql } from './db';
import {
  checkedDate,
  checkedMonth,
  cursorToken,
  archiver,
  fail,
  limit,
  id,
  projectAccess,
  searchTerm,
  text,
  visibleProjects,
  type Actor,
} from './guard';
// The repair re-posts through the same routine a save uses, so the two can never disagree.
import { postMovements, postOpening } from './records';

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
    UNION ALL SELECT project_id,'credit',currency,amount FROM credits WHERE kind='credit' AND ${cond}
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

/** The dates a report covers: one month when it names one, otherwise the range it was asked for. */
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
  // A machine's working days are the days its logbook has a line for — the trips and the hours are
  // written on the same sheet — so the report counts the days the machine was on site from the
  // logbook itself. The attendance grid that used to answer this is gone with the personnel section,
  // and a second set of marks would not have agreed with the fuel figures anyway.
  const [worked] = await sql.query<Row & { worked: number; marked: number; span: number }>(
    `SELECT COUNT(DISTINCT entry_date)::integer AS worked, COUNT(*)::integer AS marked,
            ($4::date - $3::date + 1)::integer AS span
       FROM machine_logs
      WHERE project_id=$1 AND machine_id=$2 AND entry_date BETWEEN $3 AND $4 AND archived_at IS NULL`,
    params,
  );
  // Litres per worked day is the figure a workshop actually compares across machines; it is null
  // while nothing is marked rather than a division by zero dressed up as a number.
  //
  // The figure is returned in the same integer hundredths the litres are stored in, because that is
  // what the screen's money formatter reads: rounding it into a decimal string here made the panel
  // throw `Cannot convert 0.00 to a BigInt` and the whole fuel report render blank.
  const workedDays = Number(worked?.worked ?? 0);
  const perDay = (v: unknown) =>
    workedDays > 0 ? roundDiv(BigInt(String(v ?? 0)), BigInt(workedDays)).toString() : null;
  return {
    detail,
    totals: {
      ...totals,
      worked_days: workedDays,
      idle_days: Math.max(0, Number(worked?.span ?? 0) - workedDays),
      marked_days: Number(worked?.marked ?? 0),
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
      (SELECT COUNT(*) FROM kahta WHERE project_id=ANY($1::integer[]) AND archived_at IS NULL AND kind='S')::integer AS people,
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
    people: Number(steps?.people ?? 0),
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
export async function accountLedger(
  sql: Sql,
  user: Actor,
  q: Row,
  rebuild: boolean,
  /** The most rows one call may ask for: a page of the card, or a whole statement for a sheet. */
  cap = maxPageSize,
): Promise<Row> {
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
    // The opening balances of every party, which no document carries: they are the party's own row.
    for (const [key, statement] of [
      ['receipts', 'SELECT * FROM receipts WHERE project_id=$1 AND archived_at IS NULL'],
      ['expenses', 'SELECT * FROM expenses WHERE project_id=$1 AND archived_at IS NULL'],
      ['advances', 'SELECT * FROM advances WHERE project_id=$1 AND archived_at IS NULL'],
      ['revenue', 'SELECT * FROM revenue WHERE project_id=$1 AND archived_at IS NULL'],
      // A wage is a document of the account like every other: a repair that left it out emptied the
      // party's card while the slip stood in the list, which is exactly the disagreement a repair is
      // meant to end.
      ['payroll', 'SELECT * FROM payroll WHERE project_id=$1 AND archived_at IS NULL'],
      // The currency desk is retired from the rail, but a database that still holds a deal must
      // rebuild it: a repair that dropped those rows would change a balance it was meant to fix.
      ['exchange', 'SELECT * FROM exchange WHERE project_id=$1 AND archived_at IS NULL'],
      // اﺟﺮاأت و جمع: the credit a supplier booked and the payment made against it.
      ['credits', 'SELECT * FROM credits WHERE project_id=$1 AND archived_at IS NULL'],
    ] as const)
      for (const row of await sql.query<Row>(statement, [p])) await postMovements(sql, user, key, row, p);
    for (const [key, statement] of [
      ['employees', 'SELECT * FROM employees WHERE project_id=$1 AND archived_at IS NULL'],
      ['machinery', 'SELECT * FROM machinery WHERE project_id=$1 AND archived_at IS NULL'],
      ['contracts', 'SELECT * FROM contracts WHERE project_id=$1 AND archived_at IS NULL'],
      ['timesheets', 'SELECT * FROM timesheets WHERE project_id=$1 AND archived_at IS NULL'],
    ] as const)
      for (const row of await sql.query<Row>(statement, [p]))
        await postOpening(sql, user, key, { ...row, account_id: row.account_id }, p);
    await audit(sql, user.id, 'generate', 'kahta', account, p, null, { rebuild: true });
  }
  // The statement walks back from the newest movement, a page at a time, exactly as the listings do:
  // the totals above it are the whole account, so a list that quietly stopped at its 500th movement
  // left the oldest rows — and the running balance carried on the top row — disagreeing with the
  // balance sheet beside it, with nothing on the card to say the list had been cut.
  const size = limit(q.limit, 50, cap);
  // An export asks for the whole statement, not a page of it: the caller names the cap (the export
  // route caps at the same 50,000 rows the other sheets do).
  const where = ['l.project_id=$1', 'l.account_id=$2', "l.approval_status='approved'"];
  const args: unknown[] = [p, account];
  // What a statement is read through: a currency, a kind of document, a search, and a date window.
  // They are filters of the *rows*, so the totals above them keep describing the whole account — the
  // same rule every listing follows.
  if (q.currency === 'AFN' || q.currency === 'USD') where.push(`l.currency=${bind(args, q.currency)}`);
  if (q.source) {
    const source = text(q.source, 20);
    if (
      !['receipt', 'expense', 'advance', 'revenue', 'exchange', 'payroll', 'credit', 'opening'].includes(
        String(source),
      )
    )
      fail(400, 'نوع گردش معتبر نیست.');
    where.push(`l.source=${bind(args, source)}`);
  }
  const from = q.from ? checkedDate(String(q.from), 'از تاریخ') : null;
  const to = q.to ? checkedDate(String(q.to), 'تا تاریخ') : null;
  if (from && to && from > to) fail(400, 'بازهٔ تاریخ درست نیست.');
  if (from) where.push(`l.entry_date>=${bind(args, from)}::date`);
  if (to) where.push(`l.entry_date<=${bind(args, to)}::date`);
  const term = searchTerm(q.q);
  if (term)
    where.push(
      `(coalesce(l.description,'') || chr(31) || coalesce(l.doc_no,'')) ILIKE ${bind(args, term)}`,
    );
  // The statement reads either way round. Newest first is the page the office checks against its
  // cash box; oldest first is the page it reads like a ledger book, and a reader who sorts by amount
  // is looking for the largest payment of the month. The running balance always follows the date, so
  // a sorted list still says what the account stood at on each day.
  const sort = String(q.sort ?? 'date_desc');
  const order =
    sort === 'date_asc'
      ? 'l.entry_date ASC,l.id ASC'
      : sort === 'amount_desc'
        ? 'GREATEST(l.debit,l.credit) DESC,l.entry_date DESC,l.id DESC'
        : sort === 'amount_asc'
          ? 'GREATEST(l.debit,l.credit) ASC,l.entry_date DESC,l.id DESC'
          : 'l.entry_date DESC,l.id DESC';
  // The page count describes the whole filter, not the rows left after the cursor — the same rule the
  // listings follow, so page two still says how long the statement is. The filter is read here, before
  // the cursor joins it.
  const countedWhere = where.join(' AND '),
    countedArgs = args.slice();
  if (q.before) {
    const token = cursorToken(q.before);
    const [date, rawId] = String(token).includes(':') ? String(token).split(':') : [null, String(token)];
    if (date) {
      // The cursor walks the order that was asked for: an oldest-first statement pages forward with
      // `>` and a newest-first one with `<`, or page two would be the page it came from.
      const pair = `(l.entry_date,l.id)${sort === 'date_asc' ? '>' : '<'}(${bind(args, checkedDate(date))}::date,${bind(args, Number(rawId))}::bigint)`;
      where.push(pair);
    } else where.push(`l.id${sort === 'date_asc' ? '>' : '<'}${bind(args, Number(rawId))}`);
  }
  // The page size is bound into a copy of the arguments: the count below is the same filter without a
  // limit, and a binding pushed into the shared array made it carry one parameter more than it had
  // placeholders for — a 500 on every statement.
  const pageArgs = args.slice(),
    pageSize = bind(pageArgs, size + 1);
  const rows = await sql.query(
    `SELECT l.id,l.entry_date,l.source,l.source_id,l.doc_no,l.description,l.debit,l.credit,l.currency,l.approval_status,
       SUM(l.debit-l.credit) OVER (PARTITION BY l.currency ORDER BY l.entry_date,l.id) AS running
     FROM ledger l WHERE ${where.join(' AND ')}
     ORDER BY ${order} LIMIT ${pageSize}`,
    pageArgs,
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
    `SELECT COUNT(*)::integer AS total FROM ledger l WHERE ${countedWhere}`,
    countedArgs,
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
  // The window is closed at both ends: the opening figure is everything before `start`, and the lines
  // are the days from `start` to `end` inclusive. The line query used to filter on `end` alone, so a
  // sheet asked for one day listed every movement the book had ever held, carried a running balance
  // from the beginning of time, and closed on the wrong figure.
  const openingArgs: unknown[] = [p, currency, start];
  const lineArgs: unknown[] = [p, currency, start, end];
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
     WHERE ${base.join(' AND ')}${accountClause(lineArgs)} AND l.entry_date>=$3 AND l.entry_date<=$4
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
