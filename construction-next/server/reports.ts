import { type FlowTotal } from '../shared/finance';
import { inclusiveDays, maxPageSize } from '../shared/values';
import { audit, bind, type Row, type Sql } from './db';
import {
  checkedDate,
  cursorToken,
  archiver,
  fail,
  limit,
  id,
  projectAccess,
  searchTerm,
  sortKey,
  text,
  visibleProjects,
  type Actor,
} from './guard';
// The repair re-posts through the same routine a save uses, so the two can never disagree.
import { postMovements, postOpening } from './records';
import { postSettlement } from './settlements';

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
  // A balance is not a flow: «بیلانس تمویل‌کننده‌گان» and «بیلانس اولیه» say what an account stood at
  // when the period *ended*, so they are read up to `to` (and ignore `from`): summing the movements
  // of one month would have called a month's change a balance, and showed a funder's balance as zero
  // the moment the reader looked at any window.
  const upto = toToken ? ` AND l.entry_date <= ${toToken}` : '';
  const union = `SELECT project_id,'receipt' AS kind,currency,amount FROM receipts WHERE ${cond}
    UNION ALL SELECT project_id,'receipt_'||source_kind,currency,amount FROM receipts WHERE ${cond}
    UNION ALL SELECT r.project_id,'receipt_other',r.currency,r.amount FROM receipts r
      WHERE r.project_id=ANY($1::integer[]) AND r.archived_at IS NULL${range('r.entry_date')}
        AND NOT EXISTS (SELECT 1 FROM kahta k WHERE k.project_id=r.project_id AND k.id=r.account_id
          AND (k.owner_type='project' OR (k.kind='P' AND k.owner_type IS NULL)))
    UNION ALL SELECT project_id,'expense',currency,amount FROM expenses WHERE ${cond}
    UNION ALL SELECT project_id,'revenue',currency,amount FROM revenue WHERE ${cond}
    UNION ALL SELECT project_id,'equivalent',equivalent_currency,equivalent_amount FROM receipts WHERE equivalent_amount IS NOT NULL AND ${cond}
    UNION ALL SELECT l.project_id,'opening',l.currency,l.credit-l.debit
      FROM ledger l
      WHERE l.project_id=ANY($1::integer[]) AND l.source='opening'
        AND l.account_id=l.source_id${upto}
    UNION ALL SELECT l.project_id,'sarafi_balance',l.currency,l.credit-l.debit
      FROM ledger l JOIN kahta k ON k.project_id=l.project_id AND k.id=l.account_id AND k.owner_type='sarafi'
      WHERE l.project_id=ANY($1::integer[])${upto}`;
  const currency = q.currency === 'USD' ? 'USD' : 'AFN';
  const chartParams = [...params];
  const curToken = bind(chartParams, currency);
  // One round trip per group of statements: PGlite runs a multi-statement query in a single
  // message, so the dashboard no longer waits for four sequential trips (and still gets exactly
  // the same rows in the same order).
  const [totals, chart, categories] = await Promise.all([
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
        UNION ALL SELECT entry_date,'expense',amount FROM expenses WHERE ${cond} AND currency=${curToken}) flows
      GROUP BY bucket ORDER BY bucket DESC LIMIT ${daily ? 62 : 12}`,
          chartParams,
        )
      : Promise.resolve([]),
    sql.query(
      `SELECT COALESCE(c.name,'بدون کتگوری') AS name,e.currency,SUM(e.amount) AS total
    FROM (SELECT project_id,category_id,currency,amount FROM expenses WHERE ${cond}${dashboard ? ` AND currency=${curToken}` : ''}) e
    LEFT JOIN categories c ON c.id=e.category_id AND c.project_id=e.project_id
    GROUP BY COALESCE(c.name,'بدون کتگوری'),e.currency ORDER BY SUM(e.amount) DESC,name,e.currency`,
      dashboard ? chartParams : params,
    ),
  ]);
  const visible = new Set(pids);
  // The paper report has one block the earlier figures could not fill: what each sarafi still owes or
  // holds, per currency. It is a signed balance over the sarafi's accounts in these projects.
  // A funder belongs to one project now, so its block is per project's funder and carries the
  // project it belongs to: two projects that bank with the same house are two separate balances.
  // The same rule as the statement line above: a funder's balance is what the period closed on, so
  // the range ends at `to` and does not start at `from`.
  const sarafi = await sql.query(
    `SELECT s.id,s.project_id,p.name AS project_name,s.name,l.currency,SUM(l.credit-l.debit) AS balance
     FROM ledger l
     JOIN kahta k ON k.project_id=l.project_id AND k.id=l.account_id AND k.owner_type='sarafi'
     JOIN sarafi s ON s.id=k.owner_id AND s.project_id=k.project_id
     JOIN projects p ON p.id=s.project_id
     WHERE l.project_id=ANY($1::integer[])
       AND l.entry_date <= COALESCE($2::date,'2199-12-31')
     GROUP BY s.id,s.project_id,p.name,s.name,l.currency ORDER BY p.name,s.name,l.currency`,
    [pids, to],
  );
  return {
    projects: projects.filter((p) => visible.has(p.id)),
    totals,
    chart: chart.reverse(),
    categories,
    currency,
    sarafi,
    from,
    to,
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
      ['revenue', 'SELECT * FROM revenue WHERE project_id=$1 AND archived_at IS NULL'],
      ['exchange', 'SELECT * FROM exchange WHERE project_id=$1 AND archived_at IS NULL'],
    ] as const)
      for (const row of await sql.query<Row>(statement, [p])) await postMovements(sql, user, key, row, p);
    // «تصفیه‌حساب»: each sheet's payable remainder is posted by its own routine, so the repair walks
    // the sheets the same way — a sheet standing in the list must have its movement in the book.
    for (const row of await sql.query<Row>(
      'SELECT * FROM settlement_sheets WHERE project_id=$1 AND archived_at IS NULL',
      [p],
    ))
      await postSettlement(sql, user, p, row);
    // Every row that carries an opening balance: the three party files, the funder's card and the
    // accounts book itself — the last two used to be skipped, so a repair dropped balances the
    // forms had promised to post.
    for (const [key, statement] of [
      ['employees', 'SELECT * FROM employees WHERE project_id=$1 AND archived_at IS NULL'],
      ['machinery', 'SELECT * FROM machinery WHERE project_id=$1 AND archived_at IS NULL'],
      ['contracts', 'SELECT * FROM contracts WHERE project_id=$1 AND archived_at IS NULL'],
      ['sarafi', 'SELECT * FROM sarafi WHERE project_id=$1 AND archived_at IS NULL'],
      [
        'accounts',
        'SELECT * FROM kahta WHERE project_id=$1 AND archived_at IS NULL AND (opening_afn<>0 OR opening_usd<>0)',
      ],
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
  const where = ['l.project_id=$1', 'l.account_id=$2'];
  const args: unknown[] = [p, account];
  // What a statement is read through: a currency, a kind of document, a search, and a date window.
  // They are filters of the *rows*, so the totals above them keep describing the whole account — the
  // same rule every listing follows.
  if (q.currency === 'AFN' || q.currency === 'USD') where.push(`l.currency=${bind(args, q.currency)}`);
  if (q.source) {
    const source = text(q.source, 20);
    if (!['receipt', 'expense', 'revenue', 'exchange', 'opening', 'settlement'].includes(String(source)))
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
  // The running balance is the account's whole balance at that movement, not the sum of the rows
  // this page happens to show: a filtered or paged statement restarted its running figure at zero,
  // so the top row of page two, or of «فقط رسیدها», disagreed with the balance sheet above it. The
  // window therefore walks the account's own book (one project, one account, approved rows) and the
  // page simply picks the rows it asked for from it.
  const rows = await sql.query(
    `SELECT l.id,l.entry_date,l.source,l.source_id,l.doc_no,l.description,l.debit,l.credit,l.currency,
       b.running
     FROM ledger l
     JOIN (
       SELECT w.id,
         SUM(w.credit-w.debit) OVER (PARTITION BY w.currency ORDER BY w.entry_date,w.id) AS running
       FROM ledger w WHERE w.project_id=$1 AND w.account_id=$2
     ) b ON b.id=l.id
     WHERE ${where.join(' AND ')}
     ORDER BY ${order} LIMIT ${pageSize}`,
    pageArgs,
  );
  const [totals] = await Promise.all([
    sql.query(
      `SELECT currency,SUM(debit) AS debit,SUM(credit) AS credit,SUM(credit-debit) AS balance
     FROM ledger WHERE project_id=$1 AND account_id=$2 GROUP BY currency ORDER BY currency`,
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
  // The day book covers one month when it names one, otherwise the range it was asked for.
  const start = q.from ? checkedDate(q.from) : '1900-01-01',
    end = q.to ? checkedDate(q.to) : '2199-12-31';
  if (start > end) fail(400, 'بازهٔ تاریخ درست نیست.');
  // The period is asked as `$3`/`$4` and the account as `$5`, so both statements below can share the
  // same argument list — binding a value twice wrote a statement whose parameter count and count of
  // `$n` did not match, and the page answered with a 500 for every period.
  const base = ['l.project_id=$1', 'l.currency=$2'];
  // Each statement carries exactly the arguments it references: a prepared statement refuses a list
  // with a parameter it never uses, which is what made every request a 500.
  // The window is closed at both ends: the opening figure is everything before `start`, and the lines
  // are the days from `start` to `end` inclusive. The line query used to filter on `end` alone, so a
  // sheet asked for one day listed every movement the book had ever held, carried a running balance
  // from the beginning of time, and closed on the wrong figure.
  const openingArgs: unknown[] = [p, currency, start];
  const lineArgs: unknown[] = [p, currency, start, end];
  const accountClause = (args: unknown[]) => (account ? ` AND l.account_id=${bind(args, account)}` : '');
  // The day book is read page by page like every other list: a cursor is the last movement's own
  // `entry_date:id`, the size is the reader's, and the count lets the pager name the page count.
  // The page's running balance starts from what the book held up to the line just before it, so the
  // figures still add down the page even though the page began in the middle of the period. A
  // cursor is written `entry_date:id` — the date is read back as a date, an id that is not a row is
  // refused with the same sentence the rest of the book uses.
  // The export path reads the whole book (`max` above the page cap): no cursor and no cap there.
  const whole = max >= 50000;
  const size = whole ? max : limit(q.limit, 100);
  const rawBefore = q.before == null || q.before === '' ? null : q.before;
  if (rawBefore !== null && typeof rawBefore !== 'string' && typeof rawBefore !== 'number')
    fail(400, 'نشانگر صفحه معتبر نیست.');
  let cursorDate: string | null = null,
    cursorId: number | null = null;
  if (rawBefore !== null) {
    const token = String(rawBefore),
      cut = token.lastIndexOf(':');
    if (cut < 0) fail(400, 'نشانگر صفحه معتبر نیست.');
    cursorDate = checkedDate(token.slice(0, cut), 'نشانگر صفحه');
    cursorId = id(token.slice(cut + 1));
  }
  // What the book already held when the period opened. The opening figure is read from the ledger
  // before `start` and not from the documents: a receipt whose entry date is the first of the month
  // is part of the period, and everything earlier is the opening balance, whichever section made it.
  const [opening] = await sql.query<{ balance: string }>(
    `SELECT COALESCE(SUM(l.credit-l.debit),0) AS balance FROM ledger l
      WHERE ${base.join(' AND ')}${accountClause(openingArgs)} AND l.entry_date<$3`,
    openingArgs,
  );
  // The order the reader asked for: oldest first is the way a day book is kept, and newest first is
  // the way the office checks the latest day. The cursor walks that same order, so page two is the
  // page that follows the one on screen in either direction.
  const descending = sortKey(q.sort, ['date_asc', 'date_desc'], 'date_asc') === 'date_desc';
  // Where the page's balance starts: oldest first starts before its first line, newest first at its
  // first (newest) line. Either way the figure beside a movement is the account's balance at that
  // movement, which is what a day book promises down the page.
  const startArgs: unknown[] = [p, currency, start, end];
  let pageStart = BigInt(opening?.balance ?? 0);
  if (descending) {
    const [period] = await sql.query<{ balance: string }>(
      `SELECT COALESCE(SUM(l.credit-l.debit),0) AS balance FROM ledger l
        WHERE ${base.join(' AND ')}${accountClause(startArgs)}
          AND l.entry_date>=$3 AND l.entry_date<=$4
          ${
            cursorDate !== null && cursorId !== null
              ? `AND (l.entry_date,l.id)<(${bind(startArgs, cursorDate)}::date,${bind(startArgs, cursorId)}::integer)`
              : ''
          }`,
      startArgs,
    );
    pageStart += BigInt(period?.balance ?? 0);
  } else if (cursorDate !== null && cursorId !== null) {
    const [prior] = await sql.query<{ balance: string }>(
      `SELECT COALESCE(SUM(l.credit-l.debit),0) AS balance FROM ledger l
        WHERE ${base.join(' AND ')}${accountClause(startArgs)}
          AND l.entry_date>=$3 AND l.entry_date<=$4
          AND (l.entry_date,l.id)<(${bind(startArgs, cursorDate)}::date,${bind(startArgs, cursorId)}::integer)`,
      startArgs,
    );
    pageStart += BigInt(prior?.balance ?? 0);
  }
  // The day's lines, oldest first (or newest first when asked), so the running balance grows down
  // the page the way a day book is read. A day's own total is worked out below from its lines rather
  // than by a second query.
  const lineArgs2: unknown[] = [...lineArgs];
  const cursorClause =
    cursorDate === null || cursorId === null
      ? ''
      : ` AND (l.entry_date,l.id)${descending ? '<' : '>'}(${bind(lineArgs2, cursorDate)}::date,${bind(lineArgs2, cursorId)}::integer)`;
  const lines = await sql.query<Row>(
    `SELECT l.id,l.entry_date,l.account_id,k.name AS account,l.source,l.source_id,l.doc_no,
       COALESCE(l.description,'') AS description,l.debit,l.credit,(l.credit-l.debit) AS change
     FROM ledger l JOIN kahta k ON k.project_id=l.project_id AND k.id=l.account_id
     WHERE ${base.join(' AND ')}${accountClause(lineArgs2)} AND l.entry_date>=$3 AND l.entry_date<=$4
       ${cursorClause}
     ORDER BY ${descending ? 'l.entry_date DESC,l.id DESC' : 'l.entry_date,l.id'} LIMIT ${Number(size) + 1}`,
    lineArgs2,
  );
  // The count is the same period and the same account as the lines, without the cursor. Its own
  // argument list, because a prepared statement refuses an argument it never references.
  const countArgs: unknown[] = [p, currency, start, end];
  const [counted] = await sql.query<{ total: number }>(
    `SELECT COUNT(*)::integer AS total FROM ledger l
      WHERE ${base.join(' AND ')}${accountClause(countArgs)}
        AND l.entry_date>=$3 AND l.entry_date<=$4`,
    countArgs,
  );
  // One page per day: the rows of a day, and the day's three figures. The running balance is carried
  // across the days, so the last figure of a day is the first figure of the next one — which is the
  // whole point of the book.
  const days: Row[] = [];
  let running = pageStart;
  // The figure the page closes on: the balance at the newest line it shows.
  const closing = descending && lines.length ? pageStart : null;
  for (const line of lines.slice(0, size)) {
    const change = BigInt(String(line.change ?? 0));
    // Newest first already starts at the balance of its first line; oldest first reaches it by
    // adding the line's own change.
    if (!descending) running += change;
    let day = days.at(-1);
    if (!day || day.date !== line.entry_date) {
      day = { date: line.entry_date, debit: 0n, credit: 0n, rows: [] as Row[], balance: '0' };
      days.push(day);
    }
    day.debit = BigInt(String(day.debit)) + BigInt(String(line.debit ?? 0));
    day.credit = BigInt(String(day.credit)) + BigInt(String(line.credit ?? 0));
    day.balance = running.toString();
    (day.rows as Row[]).push({ ...line, balance: running.toString() });
    if (descending) running -= change;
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
  const lastLine = lines[size - 1];
  return {
    currency,
    account,
    start,
    end,
    opening: String(opening?.balance ?? 0),
    closing: (closing ?? running).toString(),
    debit: totals.debit.toString(),
    credit: totals.credit.toString(),
    days,
    next: !whole && lines.length > size && lastLine ? `${lastLine.entry_date}:${lastLine.id}` : null,
    size,
    total: counted?.total ?? 0,
    truncated: (counted?.total ?? 0) > size,
  };
}
