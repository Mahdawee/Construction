import { audit, bind, type Row, type Sql, type Database } from './db';
import {
  checkedDate,
  fail,
  id,
  limit,
  projectAccess,
  searchTerm,
  sortKey,
  text,
  writer,
  type Actor,
} from './guard';
import { post, projectAccountOf, repost, unpost } from './ledger';
import { type Calendar } from '../shared/months';
import { inclusiveDays, parseFixed } from '../shared/values';
import {
  settlementMonthAmount,
  settlementMonths,
  settlementUnit,
  type SettlementParty,
} from '../shared/settlement';
import { machineLabel, nextCounter } from './records';

/**
 * «تصفیه‌حساب» — the settlement sheet of one party.
 *
 * A sheet is a document with month rows: the party (a worker, a machine or a contract), the day its
 * contract started, the day it is being settled to, the monthly wage/rent (or the contract's lump
 * sum), and one row per office month holding the days or hours the reader typed. The money is
 * computed here — never typed — and what the party already received from the site and from the
 * centre is read out of the ledger, so the payable figure agrees with the accounts book.
 */

const PARTIES: SettlementParty[] = ['employee', 'machine', 'contract'];

/** The party's own file: its name, account, agreed figure and the day its contract started. */
export async function settlementParty(
  sql: Sql,
  pid: number,
  partyType: SettlementParty,
  partyId: number,
): Promise<{
  id: number;
  name: string;
  account_id: number | null;
  rate: string;
  start: string | null;
  currency: string;
}> {
  if (partyType === 'employee') {
    const [row] = await sql.query<Row>(
      'SELECT id,name,salary,hire_date,account_id FROM employees WHERE id=$1 AND project_id=$2 AND archived_at IS NULL',
      [partyId, pid],
    );
    if (!row) fail(400, 'این کارمند در این پروژه نیست.');
    return {
      id: row.id,
      name: String(row.name),
      account_id: row.account_id ?? null,
      rate: String(row.salary ?? 0),
      start: row.hire_date ?? null,
      // A worker's file carries no currency column: his wage is in afghanis, the book's own money.
      currency: 'AFN',
    };
  }
  if (partyType === 'machine') {
    const [row] = await sql.query<Row & { label: string }>(
      `SELECT id,${machineLabel('m')} AS label,monthly_rate,contract_start_date,account_id,currency
         FROM machinery m WHERE id=$1 AND project_id=$2 AND archived_at IS NULL`,
      [partyId, pid],
    );
    if (!row) fail(400, 'این ماشینری در این پروژه نیست.');
    return {
      id: row.id,
      name: String(row.label || row.name || ''),
      account_id: row.account_id ?? null,
      rate: String(row.monthly_rate ?? 0),
      start: row.contract_start_date ?? null,
      currency: row.currency ?? 'AFN',
    };
  }
  const [row] = await sql.query<Row>(
    "SELECT id,COALESCE(NULLIF(party_name,''),title) AS name,amount,start_date,account_id,currency FROM contracts WHERE id=$1 AND project_id=$2 AND archived_at IS NULL",
    [partyId, pid],
  );
  if (!row) fail(400, 'این قرارداد در این پروژه نیست.');
  return {
    id: row.id,
    name: String(row.name ?? ''),
    account_id: row.account_id ?? null,
    rate: String(row.amount ?? 0),
    start: row.start_date ?? null,
    currency: row.currency ?? 'AFN',
  };
}

/**
 * What the party already received, up to the settlement's own end day, split into money from the
 * site (ساحه) and from the centre (مرکز).
 *
 * The ledger is the truth here — the settlement posting itself is left out, so re-saving a sheet
 * never counts its own payable as money received. Two readings used to go wrong and are fixed here:
 *
 * * **The window starts at the contract's first day, not the contract's first day of *money*.** A
 *   party is settled for what he was paid over the whole of his engagement, so every movement up to
 *   the end day counts — including a wage paid before the day typed into the file, which used to be
 *   silently dropped from «رسیدات از ساحه» and left the sheet overstating what is still owed.
 * * **A sheet is reckoned in one currency.** Money received in the other currency used to be added
 *   to the same total — 500 afghanis and 5 dollars became 505 — which is not a number any office
 *   can read. The ledger is read in the sheet's own currency, and the money of the other currency
 *   is reported apart (`by_currency`) so the form can show it without mixing the two.
 */
export async function settlementReceived(
  sql: Sql,
  pid: number,
  accountId: number | null,
  to: string,
  currency = 'AFN',
): Promise<{
  field: bigint;
  center: bigint;
  currency: string;
  other: { currency: string; field: string; center: string; count: number };
  rows: {
    id: number;
    entry_date: string;
    source: string;
    description: string | null;
    side: 'field' | 'center';
    amount: string;
    currency: string;
  }[];
}> {
  const money = currency === 'USD' ? 'USD' : 'AFN';
  const apart = money === 'USD' ? 'AFN' : 'USD';
  if (!accountId)
    return {
      field: 0n,
      center: 0n,
      currency: money,
      other: { currency: apart, field: '0', center: '0', count: 0 },
      rows: [],
    };
  const rows = await sql.query<Row>(
    `SELECT l.id,l.entry_date,l.source,l.description,l.debit,l.credit,l.currency,
            CASE
              WHEN l.source='advance' THEN COALESCE(a.source,'site')
              WHEN l.source='expense' THEN COALESCE(e.pay_side,'site')
              WHEN l.source='credit' THEN COALESCE(c.side,'site')
              WHEN l.source='receipt' THEN COALESCE(rc.side,'site')
              ELSE 'site'
            END AS paid_side
       FROM ledger l
       LEFT JOIN advances a ON l.source='advance' AND a.id=l.source_id AND a.project_id=l.project_id
       LEFT JOIN expenses e ON l.source='expense' AND e.id=l.source_id AND e.project_id=l.project_id
       LEFT JOIN credits c ON l.source='credit' AND c.id=l.source_id AND c.project_id=l.project_id
       LEFT JOIN receipts rc ON l.source='receipt' AND rc.id=l.source_id AND rc.project_id=l.project_id
      WHERE l.project_id=$1 AND l.account_id=$2 AND l.approval_status='approved'
        AND l.debit>0 AND l.source<>'settlement'
        AND l.entry_date <= $3
      ORDER BY l.entry_date, l.id`,
    [pid, accountId, to],
  );
  let field = 0n,
    center = 0n,
    apartField = 0n,
    apartCenter = 0n,
    apartCount = 0;
  const detail = rows
    .filter((r) => String(r.currency) === money)
    .map((r) => {
      const side = r.paid_side === 'center' ? 'center' : 'field';
      const amount = BigInt(String(r.debit ?? 0));
      if (side === 'center') center += amount;
      else field += amount;
      return {
        id: Number(r.id),
        entry_date: String(r.entry_date),
        source: String(r.source),
        description: r.description == null ? null : String(r.description),
        side: side as 'field' | 'center',
        amount: amount.toString(),
        currency: money,
      };
    });
  for (const r of rows.filter((row) => String(row.currency) === apart)) {
    const amount = BigInt(String(r.debit ?? 0));
    if (r.paid_side === 'center') apartCenter += amount;
    else apartField += amount;
    apartCount += 1;
  }
  return {
    field,
    center,
    currency: money,
    other: {
      currency: apart,
      field: apartField.toString(),
      center: apartCenter.toString(),
      count: apartCount,
    },
    rows: detail,
  };
}

/** The months of a sheet plus the typed days/hours, with each month's money computed. */
export function settlementRowAmounts(
  partyType: SettlementParty,
  rate: bigint,
  start: string,
  end: string,
  rows: readonly (Row | { period?: unknown; units?: unknown })[],
  calendar: Calendar,
): { period: string; unit: 'days' | 'hours'; units: bigint; amount: bigint }[] {
  const months = settlementMonths(start, end, calendar);
  const allowed = new Map(months.map((m) => [m.period, m]));
  const unit = settlementUnit(partyType);
  // One row per month: a request that carries the same month twice (a doubled form post, a merged
  // list) used to pay that month's wage twice over — the second row added a second full amount to
  // the sheet's total. The last row typed for a month is the one the reader meant.
  const latest = new Map<string, Row>();
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const period = String(r.period ?? '');
    if (period === '') continue;
    latest.set(period, r as Row);
  }
  return [...latest.values()].map((r) => {
    const period = String(r.period);
    const month = allowed.get(period);
    if (!month) fail(400, 'ماه ردیف تصفیه در بازهٔ قرارداد نیست.');
    const monthDays: number = allowed.get(period)!.days;
    const raw = String(r.units ?? '').trim();
    let units = 0n;
    if (raw) {
      // The reader types days («24») or hours («180.5»); stored in hundredths like every count.
      try {
        units = /^-?\d+$/.test(raw) ? BigInt(raw) * 100n : parseFixed(raw, 2);
      } catch {
        fail(400, 'عدد یا تعداد اعشار معتبر نیست.');
      }
      if (units < 0n) fail(400, 'روزها و ساعت‌های کارکرد نمی‌تواند منفی باشد.');
      if (unit === 'days' && units > BigInt(monthDays) * 100n)
        fail(400, 'روزهای کارکرد نباید از روزهای ماه بیشتر باشد.');
      if (unit === 'hours' && units > BigInt(monthDays) * 24n * 100n)
        fail(400, 'ساعات کارکرد از ساعت‌های همین ماه بیشتر است.');
    }
    return {
      period,
      unit,
      units,
      amount: settlementMonthAmount(partyType, rate, units, monthDays),
    };
  });
}

/** The month rows a request carries, whether a JSON list or an already-parsed body. */
function readRows(raw: unknown): Row[] {
  let value = raw;
  if (typeof value === 'string')
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  return Array.isArray(value) ? (value as Row[]) : [];
}

/**
 * The preview the form asks for while the reader is choosing: the party's own agreement, the months
 * the window covers, what was received so far and the payable figure for the days already typed.
 */
export async function settlementPreview(sql: Sql, user: Actor, q: Row, calendar: Calendar): Promise<Row> {
  const pid = await projectAccess(sql, user, q.project);
  const partyType = String(q.party_type ?? 'employee') as SettlementParty;
  if (!PARTIES.includes(partyType)) fail(400, 'نوعیت طرف معتبر نیست.');
  const partyId = id(
    q.party_id,
    partyType === 'machine' ? 'ماشینری' : partyType === 'contract' ? 'قرارداد' : 'کارمند',
  );
  const party = await settlementParty(sql, pid, partyType, partyId);
  // The reader may overwrite the two figures the party's own file fills: the day the contract
  // started and the wage/hire (or the contract's amount) it was agreed at. A typed figure wins,
  // an empty box falls back to the file.
  const rateText = String(q.monthly_rate ?? '').trim();
  let rate = BigInt(party.rate);
  if (rateText) {
    try {
      rate = parseFixed(rateText, 2);
    } catch {
      fail(400, 'عدد یا تعداد اعشار معتبر نیست.');
    }
    if (rate < 0n) fail(400, 'مبلغ معاش/کرایه نمی‌تواند منفی باشد.');
  }
  // A date handed to the ledger has to be a real day: an unreadable one used to travel straight to
  // the query and come back as an internal error instead of a sentence the form can show.
  const start = q.start_date ? checkedDate(q.start_date, 'تاریخ شروع قرارداد') : party.start;
  const end = q.end_date ? checkedDate(q.end_date, 'تاریخ ختم (تصفیه)') : start;
  if (start && end && end < start) fail(400, 'تاریخ ختم نمی‌تواند پیش از تاریخ آغاز باشد.');
  const months = start && end ? settlementMonths(start, end, calendar) : [];
  const totalDays = start && end ? inclusiveDays(start, end) : 0;
  // A party whose file carries no contract day yet — or a reader who has not reached the end day —
  // has no window to read receipts over. Asking the ledger for money «between» two empty days used
  // to be handed to the database as two blank dates and came back as an internal error; a window
  // with no days simply has nothing received in it.
  // The form's own currency box settles the sheet; a request that names none falls back to the
  // party's file, so an old link keeps the reading it always had.
  const sheetCurrency = String(q.currency ?? '').trim()
    ? String(q.currency)
    : ['AFN', 'USD'].includes(party.currency)
      ? party.currency
      : 'AFN';
  const received = await settlementReceived(sql, pid, party.account_id, String(end ?? ''), sheetCurrency);
  const rows = readRows(q.rows);
  const computed = start && end ? settlementRowAmounts(partyType, rate, start, end, rows, calendar) : [];
  const totalDue = partyType === 'contract' ? rate : computed.reduce((sum, r) => sum + r.amount, 0n);
  return {
    party: { ...party, type: partyType },
    start_date: start,
    end_date: end,
    total_days: totalDays,
    monthly_rate: rate.toString(),
    currency: sheetCurrency,
    unit: settlementUnit(partyType),
    months: months.map((m) => ({
      ...m,
      units: computed.find((r) => r.period === m.period)?.units.toString() ?? '',
      amount: computed.find((r) => r.period === m.period)?.amount.toString() ?? '0',
    })),
    total_due: totalDue.toString(),
    received_field: received.field.toString(),
    received_center: received.center.toString(),
    received_rows: received.rows,
    received_other: received.other,
  };
}

/** Re-point a settlement's month rows and write its whole computed figures back to the sheet. */
export async function saveSettlementRows(
  sql: Sql,
  user: Actor,
  pid: number,
  sheetId: number,
  computed: { period: string; unit: 'days' | 'hours'; units: bigint; amount: bigint }[],
): Promise<void> {
  await sql.query('DELETE FROM settlement_rows WHERE settlement_id=$1 AND project_id=$2', [sheetId, pid]);
  for (const [i, row] of computed.entries())
    await sql.query(
      `INSERT INTO settlement_rows(settlement_id,project_id,seq,period,unit,units,amount)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [sheetId, pid, i + 1, row.period, row.unit, row.units.toString(), row.amount.toString()],
    );
  await audit(sql, user.id, 'upsert', 'settlement_sheets', sheetId, pid, null, {
    rows: computed.length,
  });
}

/** The month rows of a sheet, for its detail card and its printed document. */
export async function settlementRowsOf(sql: Sql, pid: number, sheetId: number): Promise<Row[]> {
  return sql.query(
    'SELECT seq,period,unit,units,amount FROM settlement_rows WHERE project_id=$1 AND settlement_id=$2 ORDER BY seq',
    [pid, sheetId],
  );
}

/** The account a party's settlement is posted into: the party's own, made if the file has none. */
async function settlementAccount(
  sql: Sql,
  pid: number,
  actor: number,
  partyType: SettlementParty,
  partyId: number,
  party: { name: string; account_id: number | null },
): Promise<number> {
  if (party.account_id) return party.account_id;
  const { ensureAccount } = await import('./ledger');
  const kind = partyType === 'employee' ? 'employee' : partyType === 'machine' ? 'machine' : 'contract';
  return ensureAccount(sql, actor, pid, { type: kind, id: partyId }, party.name);
}

/**
 * Post a settlement's payable remainder: the party's own account gains it as money received (a
 * debit) and the project's own account carries the paying side (a credit) — the same pair the
 * payroll and credit documents write, so the party's card and the project's balance both agree
 * with the sheet. A negative remainder is the mirror: the party owes the project (it drew ahead).
 */
export async function postSettlement(sql: Sql, user: Actor, pid: number, sheet: Row): Promise<void> {
  const payable = BigInt(String(sheet.payable ?? 0));
  if (payable === 0n) {
    await unpost(sql, pid, 'settlement', Number(sheet.id));
    return;
  }
  const projectAccount = await projectAccountOf(sql, user.id, pid);
  const partyAccount = Number(sheet.party_account);
  const amount = (payable < 0n ? -payable : payable).toString();
  const due = payable > 0n;
  await repost(sql, pid, 'settlement', Number(sheet.id), [
    {
      project: pid,
      account: partyAccount,
      date: String(sheet.end_date),
      source: 'settlement',
      sourceId: Number(sheet.id),
      description: `تصفیه‌حساب تا ${sheet.end_date} — ${sheet.party_name}`,
      ...(due ? { debit: amount } : { credit: amount }),
      currency: String(sheet.currency ?? 'AFN'),
      actor: user.id,
    },
    {
      project: pid,
      account: projectAccount,
      date: String(sheet.end_date),
      source: 'settlement',
      sourceId: Number(sheet.id),
      description: `تصفیه‌حساب ${sheet.party_name} تا ${sheet.end_date}`,
      ...(due ? { credit: amount } : { debit: amount }),
      currency: String(sheet.currency ?? 'AFN'),
      actor: user.id,
    },
  ]);
  void post;
}

/** The saved sheet as the detail card, its printed document and its edit form read it. */
export async function settlementDetail(sql: Sql, user: Actor, q: Row, sid: number): Promise<Row> {
  const pid = await projectAccess(sql, user, q.project);
  const [row] = await sql.query<Row>(
    'SELECT * FROM settlement_sheets WHERE id=$1 AND project_id=$2 AND archived_at IS NULL',
    [sid, pid],
  );
  if (!row) fail(404, 'تصفیه‌حساب یافت نشد.');
  row.rows = await settlementRowsOf(sql, pid, sid);
  return row;
}

/**
 * The listing of a project's settlement sheets, read like every other list in the book.
 *
 * It walks one cursor (`before`), counts the whole filter (`total`) so the pager can name the page
 * count, searches the code and the party's name, and narrows by party type, by a date window on the
 * settlement's end day and by the order the reader asked for. The server answers `next` so the page
 * that is on screen is always the page that was asked for — the client never sorts a page of 25 and
 * calls it page one.
 */
export async function listSettlements(sql: Sql, user: Actor, q: Row): Promise<Row> {
  const pid = await projectAccess(sql, user, q.project);
  const size = limit(q.limit);
  const where = ['project_id=$1', 'archived_at IS NULL'];
  const p: unknown[] = [pid];
  const term = searchTerm(q.q);
  if (term) {
    // The code the office writes on the paper, the party's name and the sheet's own note: one box
    // searches all three, so «۲» finds sheet 2 and «احمد» finds Ahmed's sheet.
    const like = bind(p, term);
    where.push(
      `(coalesce(code,'') ILIKE ${like} OR coalesce(party_name,'') ILIKE ${like} OR coalesce(notes,'') ILIKE ${like})`,
    );
  }
  if (typeof q.kind === 'string' && PARTIES.includes(q.kind as SettlementParty)) {
    where.push(`party_type=${bind(p, q.kind)}`);
  }
  const from = q.from ? checkedDate(q.from, 'از تاریخ') : null;
  const to = q.to ? checkedDate(q.to, 'تا تاریخ') : null;
  if (from && to && from > to) fail(400, 'بازهٔ تاریخ درست نیست.');
  if (from) where.push(`end_date>=${bind(p, from)}::date`);
  if (to) where.push(`end_date<=${bind(p, to)}::date`);
  // The order the reader chose. «newest» and «oldest» walk the settlement's end day; the two money
  // orders walk the payable figure; the two name orders walk the party's name. Unknown words fall
  // back to the default rather than failing the list.
  const sortValue = sortKey(
    q.sort,
    ['date_asc', 'date_desc', 'amount_asc', 'amount_desc', 'name_asc', 'name_desc'],
    'date_desc',
  );
  const sort = ['date_desc', 'date_asc', 'amount_desc', 'amount_asc', 'name_asc', 'name_desc'].includes(
    sortValue,
  )
    ? sortValue
    : 'date_desc';
  // Every order ends in `id` in the same direction, because that is the column the cursor breaks
  // ties on: `(end_date, id) < (…)` walks exactly what `ORDER BY end_date DESC, id DESC` printed.
  const order =
    sort === 'date_asc'
      ? 'end_date ASC, id ASC'
      : sort === 'amount_desc'
        ? 'payable DESC, id DESC'
        : sort === 'amount_asc'
          ? 'payable ASC, id ASC'
          : sort === 'name_asc'
            ? 'party_name ASC, id ASC'
            : sort === 'name_desc'
              ? 'party_name DESC, id DESC'
              : 'end_date DESC, id DESC';
  const countedWhere = where.join(' AND '),
    countedArgs = p.slice();
  // The cursor is the last row of the page just read, in the shape `next` was handed out in: the
  // sort column's own value, a colon, then the row id. The id is the last piece, because a party's
  // name may hold a colon. A token that does not parse is a request the list can answer with a
  // sentence rather than a 500.
  if (q.before) {
    if (typeof q.before !== 'string' && typeof q.before !== 'number') fail(400, 'نشانگر صفحه معتبر نیست.');
    const token = String(q.before);
    const cut = token.lastIndexOf(':');
    if (cut < 0) fail(400, 'نشانگر صفحه معتبر نیست.');
    const value = token.slice(0, cut),
      cursorId = id(token.slice(cut + 1)),
      asc = sort === 'date_asc' || sort === 'name_asc' || sort === 'amount_asc',
      cmp = asc ? '>' : '<';
    if (sort === 'date_asc' || sort === 'date_desc') {
      where.push(
        `(end_date,id)${cmp}(${bind(p, checkedDate(value, 'نشانگر صفحه'))}::date,${bind(p, cursorId)}::integer)`,
      );
    } else if (sort === 'amount_asc' || sort === 'amount_desc') {
      if (!/^-?\d{1,20}$/.test(value)) fail(400, 'نشانگر صفحه معتبر نیست.');
      where.push(`(payable,id)${cmp}(${bind(p, value)}::bigint,${bind(p, cursorId)}::integer)`);
    } else {
      where.push(`(party_name,id)${cmp}(${bind(p, value)},${bind(p, cursorId)}::integer)`);
    }
  }
  const pageArgs = p.slice(),
    pageSize = bind(pageArgs, size + 1);
  const rows = await sql.query<Row>(
    `SELECT * FROM settlement_sheets WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${pageSize}`,
    pageArgs,
  );
  const [counted] = await sql.query<{ total: number }>(
    `SELECT COUNT(*)::integer AS total FROM settlement_sheets WHERE ${countedWhere}`,
    countedArgs,
  );
  const page = rows.slice(0, size),
    last = page.at(-1);
  const next =
    rows.length > size && last
      ? sort === 'date_asc' || sort === 'date_desc'
        ? `${last.end_date}:${last.id}`
        : sort === 'amount_asc' || sort === 'amount_desc'
          ? `${last.payable}:${last.id}`
          : `${last.party_name}:${last.id}`
      : null;
  return { rows: page, next, size, total: counted?.total ?? 0 };
}

/**
 * Save (or correct) one settlement sheet: compute every month's money from the party's own agreed
 * rate and the typed days/hours, read what the party already received off the ledger, store the
 * sheet with its rows and post the payable remainder with source `settlement`.
 */
export async function saveSettlement(
  db: Database,
  user: Actor,
  q: Row,
  body: Row,
  calendar: Calendar,
): Promise<Row> {
  writer(user);
  const pid = await projectAccess(db, user, q.project);
  const input = (body.data ?? body) as Row;
  const partyType = String(input.party_type ?? 'employee') as SettlementParty;
  if (!PARTIES.includes(partyType)) fail(400, 'نوعیت طرف معتبر نیست.');
  const partyId = id(
    input.party_id,
    partyType === 'machine' ? 'ماشینری' : partyType === 'contract' ? 'قرارداد' : 'کارمند',
  );
  const endDateRaw = String(input.end_date ?? '').trim();
  if (!endDateRaw) fail(400, 'تاریخ ختم (تصفیه) را وارد کنید.');
  const endDate = checkedDate(endDateRaw, 'تاریخ ختم (تصفیه)');
  const oilRaw = String(input.oil_remainder ?? '').trim();
  let oil = 0n;
  if (oilRaw) {
    try {
      oil = parseFixed(oilRaw, 2);
    } catch {
      fail(400, 'عدد یا تعداد اعشار معتبر نیست.');
    }
    if (oil < 0n) fail(400, 'باقی‌داری روغنیات نمی‌تواند منفی باشد.');
  }
  if (partyType !== 'machine') oil = 0n;

  return db.transaction(async (sql) => {
    const party = await settlementParty(sql, pid, partyType, partyId);
    // A sheet is reckoned in one of the two currencies. An empty box falls back to the party's own
    // file (a dollar contract stays in dollars), never silently to afghanis.
    const currency = String(input.currency ?? '').trim() || party.currency;
    if (!['AFN', 'USD'].includes(currency)) fail(400, 'واحد پولی معتبر نیست.');
    const startRaw = String(input.start_date ?? party.start ?? '').trim();
    if (!startRaw) fail(400, 'تاریخ شروع قرارداد را وارد کنید.');
    const start = checkedDate(startRaw, 'تاریخ شروع قرارداد');
    if (endDate < start) fail(400, 'تاریخ ختم نمی‌تواند پیش از تاریخ آغاز باشد.');
    // The wage/hire (or the contract's amount) typed on the sheet wins over the party's file, so a
    // settlement can be drawn at the figure the office agreed for that period.
    const rateText = String(input.monthly_rate ?? '').trim();
    let rate = BigInt(party.rate);
    if (rateText) {
      try {
        rate = parseFixed(rateText, 2);
      } catch {
        fail(400, 'عدد یا تعداد اعشار معتبر نیست.');
      }
      if (rate < 0n) fail(400, 'مبلغ معاش/کرایه نمی‌تواند منفی باشد.');
    }
    const account = await settlementAccount(sql, pid, user.id, partyType, partyId, party);

    // The month rows the reader typed (the form sends `rows: [{period,units}]`).
    const rawRows = readRows(input.rows);
    const computed =
      partyType === 'contract'
        ? []
        : settlementRowAmounts(partyType, rate, start, endDate, rawRows, calendar);
    const totalDue = partyType === 'contract' ? rate : computed.reduce((sum, r) => sum + r.amount, 0n);

    // What the party already took, read off the ledger up to the end day (the settlement's own
    // posting is excluded, so re-saving never counts its own money as received).
    const received = await settlementReceived(sql, pid, account, endDate, currency);
    const payable = totalDue - received.field - received.center - oil;
    const totalDays = inclusiveDays(start, endDate);

    const existing = input.id ? Number(input.id) : null;
    const data: Row = {
      project_id: pid,
      party_type: partyType,
      party_id: partyId,
      party_account: account,
      party_name: party.name,
      start_date: start,
      end_date: endDate,
      total_days: totalDays,
      monthly_rate: rate.toString(),
      currency,
      total_due: totalDue.toString(),
      received_field: received.field.toString(),
      received_center: received.center.toString(),
      oil_remainder: oil.toString(),
      payable: payable.toString(),
      notes: text(input.notes, 4000) ?? null,
    };
    let sheet: Row;
    if (existing) {
      const [before] = await sql.query<Row>(
        'SELECT * FROM settlement_sheets WHERE id=$1 AND project_id=$2 AND archived_at IS NULL FOR UPDATE',
        [existing, pid],
      );
      if (!before) fail(404, 'تصفیه‌حساب یافت نشد.');
      // Two windows correcting the same sheet: the second one must know it is writing over the first
      // reader's saved copy, the same rule every other record's edit follows.
      if (input.version !== undefined && Number(input.version) !== Number(before.version))
        fail(409, 'رکورد تغییر کرده است؛ فهرست را تازه کنید.');
      const keys = Object.keys(data).filter((k) => k !== 'project_id');
      const params: unknown[] = [];
      for (const k of keys) params.push(data[k]);
      params.push(existing, pid);
      [sheet] = await sql.query<Row>(
        `UPDATE settlement_sheets SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(',')},
           version=version+1, updated_at=now()
         WHERE id=$${keys.length + 1} AND project_id=$${keys.length + 2} RETURNING *`,
        params,
      );
    } else {
      data.created_by = user.id;
      // «کد یا نمبر تصفیه‌حساب»: the project's own series — the same way a receipt's `doc_no` is
      // minted — so every sheet has a number the office can write on the paper and search by.
      data.code = await nextCounter(sql, pid, 'settlement_sheets');
      const keys = Object.keys(data);
      const params = keys.map((k) => data[k]);
      [sheet] = await sql.query<Row>(
        `INSERT INTO settlement_sheets (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
        params,
      );
    }
    await saveSettlementRows(sql, user, pid, Number(sheet.id), computed);
    await postSettlement(sql, user, pid, sheet);
    await audit(
      sql,
      user.id,
      existing ? 'update' : 'create',
      'settlement_sheets',
      Number(sheet.id),
      pid,
      null,
      sheet,
    );
    sheet.rows = await settlementRowsOf(sql, pid, Number(sheet.id));
    return sheet;
  });
}

/** Archive a settlement sheet: its ledger movement goes with it. */
export async function archiveSettlement(db: Database, user: Actor, q: Row, sid: number): Promise<Row> {
  writer(user);
  const pid = await projectAccess(db, user, q.project);
  return db.transaction(async (sql) => {
    const [row] = await sql.query<Row>(
      'SELECT * FROM settlement_sheets WHERE id=$1 AND project_id=$2 AND archived_at IS NULL FOR UPDATE',
      [sid, pid],
    );
    if (!row) fail(404, 'تصفیه‌حساب یافت نشد.');
    await sql.query(
      'UPDATE settlement_sheets SET archived_at=now(), version=version+1, updated_at=now() WHERE id=$1 AND project_id=$2',
      [sid, pid],
    );
    await unpost(sql, pid, 'settlement', sid);
    await audit(sql, user.id, 'archive', 'settlement_sheets', sid, pid, row, null);
    return { ok: true };
  });
}
