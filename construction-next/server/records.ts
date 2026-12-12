import { createHash } from 'node:crypto';
import { canWrite, modules, type Field, type Module } from '../shared/catalog';
import { MAX_APP_NAME, appNameProblem, cleanAppName } from '../shared/brand';
import { digits, inclusiveDays, parseFixed, roundDiv } from '../shared/values';
import { hireTotals, type HireMark } from '../shared/hire';
import type { Calendar } from '../shared/months';
import { bind, audit, type Sql, type Database, type Row } from './db';
import {
  admin,
  managerOrAdmin,
  personnel,
  archiver,
  checkedDate,
  checkedMonth,
  checkedMonthKey,
  fail,
  id,
  limit,
  obj,
  projectAccess,
  searchTerm,
  storeFile,
  text,
  writer,
  type Actor,
} from './guard';
import {
  ensureAccount,
  houseAccount,
  post,
  repost,
  sarafiAccount,
  unpost,
  type Movement,
  type OwnerKind,
} from './ledger';

export function spec(key: string): Module {
  return Object.hasOwn(modules, key) ? modules[key] : fail(404, 'این بخش وجود ندارد.');
}
/**
 * The four sections that are one person's file: the worker, the day they worked, the day they were
 * away, and the payslip their month earned. They are the manager's and the administrator's; «ناظر»
 * reads the money in the reports and the day book and is not shown a payroll page at all.
 */
const PERSONNEL = new Set(['employees', 'leaves', 'payroll']);
export function specFor(user: Actor, key: string): Module {
  const m = spec(key);
  if (PERSONNEL.has(key)) personnel(user);
  return m;
}
/**
 * The table a form's picker points at.
 *
 * Most pickers name a catalogue section; «حساب» names the accounts themselves, which are not a
 * section any more (they were rows of the parties page) but are still where a document's money
 * lands. So a reference resolves through this, and only the *listing* routes go through `spec` —
 * `/api/data/accounts` stays a 404 while a form can still point at an account.
 */
const accountsSpec: Module = {
  table: 'kahta',
  title: 'حساب',
  singular: 'حساب',
  hint: 'حساب‌های خود پروژه: دخل مرکزی، ساحوی و مصارف اداری.',
  fields: [],
  columns: [],
  search: [],
};
export function refSpec(key: string): Module {
  return key === 'accounts' ? accountsSpec : spec(key);
}
const ints = (n: unknown, title: string) => id(n, title);
const validVersion = (body: Row) => id(body.version, 'نسخهٔ رکورد');
/**
 * Which projects a request may read from: one project, or — for a list that carries its own project
 * picker — every project the reader can see, when they ask for `all`.
 *
 * A list without a project used to be refused outright, so a screen that counts documents across
 * the whole office (the dashboard) had no list to link to: its «pending» figure said six while the
 * page it opened showed the two of the current project. `all` is what such a link asks for now.
 */
export async function scope(
  tx: Sql,
  user: Actor,
  m: Module,
  project: unknown,
): Promise<number | 'all' | null> {
  // A `scope` names the *right* to the section, not one project inside it: these lists are the
  // workspace's own — the projects it has, the categories it files under — so there is no project id
  // to narrow them by and `null` is the scope the listing already understands.
  if (m.scope) {
    if (m.scope === 'admin') admin(user);
    else managerOrAdmin(user);
    return null;
  }
  if (project === 'all') return 'all';
  return projectAccess(tx, user, project);
}
/** A request that acts on one document needs one project; `all` is only a reading scope. */
export const oneProject = (
  pid: number | 'all' | null,
  message = 'برای این کار یک پروژه را انتخاب کنید.',
): number | null => (pid === 'all' ? fail(400, message) : pid);
function positive(v: unknown, title: string) {
  if (v == null || BigInt(String(v)) <= 0n) fail(400, `${title} باید بزرگ‌تر از صفر باشد.`);
}
function maxAmount(v: bigint) {
  if (v > 999999999999999999n || v < -999999999999999999n) fail(400, 'مبلغ خارج از محدودهٔ قابل ثبت است.');
  return v.toString();
}
function span(a: string, b: string) {
  try {
    return inclusiveDays(a, b);
  } catch {
    return fail(400, 'تاریخ ختم نمی‌تواند پیش از تاریخ آغاز باشد.');
  }
}

function readField(f: Field, v: unknown) {
  if (f.type === 'bool') {
    if (typeof v !== 'boolean') return fail(400, `${f.label} معتبر نیست.`);
    return v;
  }
  if (v == null || v === '') {
    if (f.required) return fail(400, `${f.label} را وارد کنید.`);
    return null;
  }
  switch (f.type) {
    case 'ref':
      return ints(v, f.label);
    case 'option':
      if (!f.options?.some(([value]) => value === v)) return fail(400, `${f.label} معتبر نیست.`);
      return v;
    case 'date':
      return checkedDate(v, f.label);
    case 'month':
      return checkedMonth(v).month;
    case 'time':
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) return fail(400, `${f.label} معتبر نیست.`);
      return v;
    case 'int':
    case 'money':
    case 'decimal':
    case 'rate': {
      if (typeof v !== 'string' && !(f.type === 'int' && typeof v === 'number'))
        return fail(400, `${f.label} باید به صورت متن عددی معتبر وارد شود.`);
      let p: bigint;
      try {
        p = parseFixed(v, f.type === 'int' ? 0 : f.type === 'rate' ? 4 : 2);
      } catch {
        return fail(400, `${f.label}: عدد یا تعداد اعشار معتبر نیست.`);
      }
      if (p < 0n || (f.type === 'int' && p > 999999n)) fail(400, `${f.label} خارج از محدودهٔ مجاز است.`);
      return f.type === 'int' ? Number(p) : p.toString();
    }
    default: {
      const s = text(v, f.type === 'area' ? 4000 : 180, f.label);
      if (!s && f.required) return fail(400, `${f.label} را وارد کنید.`);
      return s;
    }
  }
}
function aliases(m: Module) {
  const inputs = [...m.fields];
  if (m.table === 'payroll') inputs.push({ key: 'employee_id', label: '', type: 'ref', ref: 'employees' });
  const parts = inputs
    .filter((f) => f.type === 'ref')
    .map(
      (f) =>
        `(SELECT ${f.ref === 'contracts' ? "concat(r.doc_no, ' · ', r.title)" : 'r.name'} FROM ${refSpec(f.ref!).table} r WHERE r.id=t.${f.key}${refSpec(f.ref!).scope ? '' : ' AND r.project_id=t.project_id'}) AS ${f.key}_label`,
    );
  if (m.table === 'expenses')
    parts.push('(SELECT name FROM users u WHERE u.id=t.reviewed_by) AS reviewer_label');
  if (m.attach) parts.push('(SELECT name FROM files f WHERE f.id=t.file_id) AS attachment_name');
  return ['t.*', ...parts].join(', ');
}
export async function recordGet(sql: Sql, m: Module, rid: number, pid: number | null, lock = false) {
  const [row] = await sql.query(
    `SELECT ${lock ? 't.*' : aliases(m)} FROM ${m.table} t WHERE t.id=$1${pid === null ? '' : ' AND t.project_id=$2'} AND t.archived_at IS NULL${lock ? ' FOR UPDATE' : ''}`,
    pid === null ? [rid] : [rid, pid],
  );
  return row ?? fail(404, 'رکورد یافت نشد.');
}
export function filter(
  m: Module,
  pid: number | null | 'all',
  q: Row,
  allowed: number[] = [],
  /** The office's calendar: it decides which days a stored month key covers for a dated section. */
  calendar: Calendar = 'gregorian',
) {
  const p: unknown[] = [];
  const conditions = ['t.archived_at IS NULL'];
  // `all` means the projects this reader can see, never every project in the office.
  if (pid === 'all') conditions.push(`t.project_id=ANY(${bind(p, allowed)}::integer[])`);
  else if (pid !== null) conditions.push(`t.project_id=${bind(p, pid)}`);
  const term = searchTerm(q.q);
  if (term && m.search.length) {
    // A search column is normally a column of the section itself; an entry in parentheses is an
    // expression over `t` instead, which is how a payslip is found by the person's name — the name is
    // what the list shows, so it has to be what the search reads.
    const document = m.search
      .map((c) => `coalesce(${c.startsWith('(') ? c : `t.${c}`},'')`)
      .join(' || chr(31) || ');
    conditions.push(`(${document}) ILIKE ${bind(p, term)}`);
  }
  if (q.status && m.status) {
    const v = text(q.status, 32);
    if (v) conditions.push(`t.${m.status}=${bind(p, v)}`);
  }
  if (m.date) {
    const from = q.from ? checkedDate(q.from) : null;
    const to = q.to ? checkedDate(q.to) : null;
    if (from && to && from > to) fail(400, 'بازهٔ تاریخ درست نیست.');
    if (from) conditions.push(`t.${m.date}>=${bind(p, from)}`);
    if (to) conditions.push(`t.${m.date}<=${bind(p, to)}`);
  }
  // A payroll's month is a *key* — the slip is filed under the month it was made for — so it is
  // matched as a key, exactly the way it was stored.
  if (q.month && m.table === 'payroll') conditions.push(`t.pay_month=${bind(p, checkedMonthKey(q.month))}`);
  if (q.category && m.table === 'expenses') conditions.push(`t.category_id=${bind(p, id(q.category))}`);
  // A logbook month is a span of *days*: in a Jalali office «قوس» is 22 Nov – 21 Dec, and the report
  // for that machine already reads those days, so the listing beside it must too.
  if (q.month && m.table === 'machine_logs') {
    const { start, end } = checkedMonth(q.month, calendar);
    conditions.push(`t.entry_date BETWEEN ${bind(p, start)} AND ${bind(p, end)}`);
  }
  if (q.account && ['expenses', 'advances'].includes(m.table))
    conditions.push(`t.account_id=${bind(p, id(q.account))}`);
  if (q.contract && m.table === 'settlements') conditions.push(`t.contract_id=${bind(p, id(q.contract))}`);
  if (q.machine && m.table === 'machine_logs') conditions.push(`t.machine_id=${bind(p, id(q.machine))}`);
  return { conditions, p };
}
function recordOrder(m: Module) {
  return `${m.date ? `t.${m.date} DESC NULLS LAST, ` : ''}t.id DESC`;
}
function addCursor(m: Module, token: unknown, conditions: string[], p: unknown[]) {
  if (!m.date) {
    conditions.push(`t.id<${bind(p, id(token))}`);
    return;
  }
  if (typeof token !== 'string') return fail(400, 'نشانگر صفحه معتبر نیست.');
  const [date, rawId, ...rest] = token.split(':');
  if (rest.length) return fail(400, 'نشانگر صفحه معتبر نیست.');
  const column = `t.${m.date}`,
    cursorId = id(rawId);
  if (date === 'none') conditions.push(`${column} IS NULL AND t.id<${bind(p, cursorId)}`);
  else {
    const pair = `(${column},t.id)<(${bind(p, checkedDate(date))}::date,${bind(p, cursorId)}::integer)`;
    conditions.push(m.table === 'contracts' ? `(${pair} OR ${column} IS NULL)` : pair);
  }
}
/**
 * The accounts a document's money can land in: the three the project owns.
 *
 * «دفتر مرکزی», «دفتر ساحه» and «مصارف اداری» are made on first use (`houseAccount`), because a
 * project with no documents has no accounts yet and the form must still offer something. They are
 * read from the ledger's own table, so a project that already moved money finds its existing ones.
 */
export async function houseAccounts(
  sql: Sql,
  user: Actor,
  q: Row,
): Promise<{ id: number; label: string }[]> {
  // One project, not the merged view: an account belongs to a project, so there is no single answer
  // to «which account» across the whole company.
  const pid = oneProject(
    await scope(sql, user, spec('receipts'), q.project),
    'برای انتخاب حساب، یک پروژه را انتخاب کنید.',
  );
  // A null project is the merged view or the housekeeping scope; neither names an account.
  if (!pid) fail(400, 'برای انتخاب حساب، یک پروژه را انتخاب کنید.');
  const project = pid as number;
  for (const side of ['center', 'site', 'internal'] as const) await houseAccount(sql, project, side);
  const rows = await sql.query<{ id: number; label: string }>(
    "SELECT id, name AS label FROM kahta WHERE project_id=$1 AND kind='P' AND archived_at IS NULL ORDER BY code,id",
    [project],
  );
  return rows;
}

/** The one request a listing page makes: its page of rows and the currency totals beside it. */
export async function recordList(
  sql: Sql,
  m: Module,
  pid: number | null | 'all',
  q: Row,
  max = 100,
  withTotals = false,
  allowed: number[] = [],
  calendar: Calendar = 'gregorian',
) {
  const { conditions, p } = filter(m, pid, q, allowed, calendar);
  if (q.before) addCursor(m, q.before, conditions, p);
  const size = limit(q.limit, 25, max),
    order = recordOrder(m);
  const page = `SELECT ${aliases(m)} FROM ${m.table} t WHERE ${conditions.join(' AND ')} ORDER BY ${order} LIMIT ${bind(p, size + 1)}`;
  const statement = page;
  const wants = withTotals && Object.hasOwn(totalled, m.table);
  // The page and the totals describe the same filter but neither needs the other's result, so both
  // statements are in flight together instead of one after the other.
  const [pageRows, totals] = await Promise.all([
    sql.query(statement, p),
    wants ? recordTotals(sql, m, pid, q, allowed) : Promise.resolve(null),
  ]);
  const data = pageRows.slice(0, size),
    last = data.at(-1);
  const result: { rows: Row[]; next: string | number | null; total?: number } = {
    rows: data,
    next:
      pageRows.length > size && last ? (m.date ? `${last[m.date] ?? 'none'}:${last.id}` : last.id) : null,
  };
  // The pager used to be able to say only «rows on this page» and «is there a next one», so a reader
  // who wanted page seven of nine had to press «next» six times with no idea how far the end was. A
  // cursor list cannot know that from the rows it has, so the filter is counted once here — the same
  // conditions, the same parameters, no cursor — and the count travels with the page.
  result.total = await recordCount(sql, m, pid, q, allowed);
  // The totals beside a listing ignore the page cursor on purpose (they describe the whole filter).
  // Sections without a totals definition simply do not get one.
  if (!withTotals) return result;
  return { ...result, totals };
}
/** Sections whose listing can show a currency total beside it. */
const totalled: Record<string, true> = {
  receipts: true,
  expenses: true,
  advances: true,
  revenue: true,
  payroll: true,
};
/**
 * How many rows the current filter holds, in total.
 *
 * `recordList` binds the cursor into `conditions` before this runs only for its own page, so the
 * count is built from a fresh filter: a list that is three pages deep still reports the number of
 * documents the office has, not the number left after its cursor.
 */
export async function recordCount(
  sql: Sql,
  m: Module,
  pid: number | null | 'all',
  q: Row,
  allowed: number[] = [],
) {
  const { conditions, p } = filter(m, pid, q, allowed);
  const [row] = await sql.query<{ total: number }>(
    `SELECT COUNT(*)::integer AS total FROM ${m.table} t WHERE ${conditions.join(' AND ')}`,
    p,
  );
  return row?.total ?? 0;
}

export async function recordTotals(
  sql: Sql,
  m: Module,
  pid: number | null | 'all',
  q: Row,
  allowed: number[] = [],
) {
  if (!Object.hasOwn(totalled, m.table)) fail(404, 'جمع برای این بخش تعریف نشده است.');
  // The total beside a listing is the accounting figure, not a sum of whatever rows are on screen:
  // an expense total counts the approved money even while the reader is looking at the bills still
  // waiting for review, and the heading above it says so («جمع مصارف تأییدشده»). A status filter
  // therefore never narrows this figure — it narrows the rows.
  const { conditions, p } = filter(
    m,
    pid,
    { ...q, status: m.table === 'expenses' ? 'approved' : q.status },
    allowed,
  );
  const amount = m.table === 'payroll' ? 'net' : 'amount';
  return sql.query(
    `SELECT t.currency,SUM(t.${amount}) AS total FROM ${m.table} t WHERE ${conditions.join(' AND ')} GROUP BY t.currency`,
    p,
  );
}
/**
 * The extra condition a picker asks for. A contractor is a *contract*, not a party, so the rule
 * names the contract's own side; the two party rules («staff», «vendor») went with the page that
 * held the parties.
 */
const lookupRules: Record<string, string> = {
  contractor: "t.party_type='kahta'",
};
export async function lookup(sql: Sql, user: Actor, key: string, q: Row) {
  // A document's money lands in one of the project's own accounts — the centre's desk, the site's
  // desk, or the office's own spending. They were rows of the kahta page, which is gone; the picker
  // reads the accounts the ledger already keeps, so nothing had to be invented to replace it.
  if (key === 'accounts') return houseAccounts(sql, user, q);
  if (!['employees', 'contracts', 'machinery', 'categories', 'sarafi'].includes(key))
    fail(404, 'فهرست در دسترس نیست.');
  // The worker picker on an attendance or payslip form is a personnel page in a smaller shape.
  if (key === 'employees') personnel(user);
  const m = spec(key);
  // Reading the sarafi list is how a receipt, an exchange or a revenue names the house it was paid
  // through, so anyone allowed to write those forms has to be able to pick from it. Managing the
  // record itself — creating, editing, archiving — stays with the administrator.
  if (key === 'sarafi' && !canWrite(user.role)) fail(403, 'دسترسی شما فقط برای مشاهده است.');
  const p: unknown[] = [];
  const where = ['t.archived_at IS NULL'];
  if (!m.scope) where.push(`t.project_id=${bind(p, await projectAccess(sql, user, q.project))}`);
  const label = key === 'contracts' ? "concat(t.doc_no, ' · ', t.title)" : 't.name';
  const term = searchTerm(q.q);
  if (term) where.push(`${label} ILIKE ${bind(p, term)}`);
  if (key === 'employees') where.push("t.status='active'");
  if (key === 'machinery') where.push("t.status<>'inactive'");
  const filt = q.filter as keyof typeof lookupRules;
  if (filt === 'contractor' && key === 'contracts') where.push(lookupRules[filt]);
  // The list and the currently chosen row travel in one round trip: a form that edits an archived
  // or filtered-out record still shows its own label, without the client paying for a second call.
  const chosen = q.selected ? String(q.selected) : '';
  const list = `SELECT t.id, ${label} AS label FROM ${m.table} t WHERE ${where.join(' AND ')} ORDER BY label,t.id LIMIT 40`;
  if (!chosen) return sql.query(list, p);
  const chosenWhere = ['t.archived_at IS NULL'];
  if (!m.scope) chosenWhere.push(`t.project_id=${bind(p, await projectAccess(sql, user, q.project))}`);
  chosenWhere.push(`t.id=${bind(p, id(chosen))}`);
  return sql.query(
    `SELECT id,label FROM ((${list}) UNION ALL (SELECT t.id, ${label} AS label FROM ${m.table} t WHERE ${chosenWhere.join(' AND ')})) u GROUP BY id,label ORDER BY label,id`,
    p,
  );
}
async function next(sql: Sql, pid: number, key: string, explicit?: bigint) {
  const p = [pid, key, explicit?.toString() ?? '1'];
  const [r] = await sql.query(
    `INSERT INTO counters(project_id,namespace,value) VALUES($1,$2,$3) ON CONFLICT(project_id,namespace) DO UPDATE SET value=${explicit ? 'greatest(counters.value,excluded.value)' : 'counters.value+1'} RETURNING value`,
    p,
  );
  return String(r.value);
}
/**
 * The number the next save in this project would receive, without claiming it. The form shows it
 * beside the empty field so the office can see what is about to be written — `107`, `C4`, `S2` —
 * instead of finding out after saving. Nothing is written: a cancelled form must not burn a number.
 */
export async function peekCounter(
  sql: Sql,
  pid: number | null,
  key: string,
  m: Module,
  data: Row,
): Promise<{ field: string; value: string } | null> {
  if (pid === null) return null;
  if (m.counter === 'doc_no' || m.counter === 'code') {
    const supplied = data[m.counter];
    if (supplied) return { field: m.counter, value: String(supplied) };
  }
  if (m.counter === 'doc_no') {
    const [row] = await sql.query('SELECT value FROM counters WHERE project_id=$1 AND namespace=$2', [
      pid,
      key,
    ]);
    return { field: 'doc_no', value: String(Number(row?.value ?? 0) + 1) };
  }
  return null;
}
async function allocate(sql: Sql, pid: number, key: string, manual: string | null, prefix = '') {
  if (!manual) return prefix + (await next(sql, pid, key));
  const normalized = digits(manual);
  const n = prefix && !normalized.startsWith(prefix) ? '' : normalized.slice(prefix.length);
  if (/^[0-9]{1,15}$/.test(n) && BigInt(n) > 0n) await next(sql, pid, key, BigInt(n));
  return normalized;
}
/**
 * The account of a party named in a document — a contract's side, a person paid an advance.
 *
 * There is no parties page any more, so this is where a party is remembered: the project keeps one
 * internal account per name, and the next document that names the same party finds the same account
 * instead of making a second one. Renaming a party starts a new account rather than moving the old
 * one's history, which is what the office means when it types a different name.
 */
async function ensureParty(sql: Sql, pid: number, actor: number, name: string, kind = 'P') {
  const clean = name.trim().slice(0, 180);
  const [found] = await sql.query<{ id: number }>(
    'SELECT id FROM kahta WHERE project_id=$1 AND kind=$2 AND name=$3 AND archived_at IS NULL ORDER BY id LIMIT 1',
    [pid, kind, clean],
  );
  if (found) return found.id;
  return newAccount(sql, pid, actor, kind, clean);
}
/**
 * A fresh account of one series, with the first code that series has not already used.
 *
 * The three desks the project owns are made with fixed codes `P1`–`P3` and never claim a counter
 * number, so asking the counter for `P1` handed back a code that was already in use — the insert
 * failed with a duplicate and the *save* was reported as «این کد … قبلاً ثبت شده است», which named
 * nothing the reader had typed. So the code is checked before it is used, and the counter is asked
 * again until one is free.
 */
async function newAccount(sql: Sql, pid: number, actor: number, kind: string, name: string) {
  const clean = name.trim().slice(0, 180);
  for (let attempt = 0; ; attempt++) {
    const code = await allocate(sql, pid, `kahta:${kind}`, null, kind);
    const [taken] = await sql.query('SELECT id FROM kahta WHERE project_id=$1 AND code=$2', [pid, code]);
    if (!taken) {
      const [a] = await sql.query(
        'INSERT INTO kahta(project_id,kind,code,name) VALUES($1,$2,$3,$4) RETURNING *',
        [pid, kind, code, clean],
      );
      await audit(sql, actor, 'create', 'kahta', a.id, pid, null, a);
      return a.id as number;
    }
    if (attempt > 50) fail(500, 'کد حساب طرف قرارداد ساخته نشد.');
  }
}
/**
 * The account of a person's name, before or after they are hired.
 *
 * It is made as a staff account (`S…`, kind «پرسونل») and carries the name, because the two things
 * that will later look for it — the employee record and the payslip's own reading of the ledger — both
 * look for a person's account. An already-hired worker's existing account is never duplicated.
 */
async function partyAccount(sql: Sql, pid: number, actor: number, name: string) {
  return ensureParty(sql, pid, actor, name, 'S');
}
/**
 * The account the project already keeps for a name, if any.
 *
 * A party's account is made by the first document that names them — an advance to a worker, a
 * contract's side — and it carries that name. When the worker is hired afterwards, this finds it so
 * the payroll can deduct what they were already paid instead of opening a second, empty account.
 */
async function namedParty(sql: Sql, pid: number, name: string) {
  const [found] = await sql.query<{ id: number }>(
    `SELECT id FROM kahta WHERE project_id=$1 AND kind IN ('S','P') AND name=$2
        AND archived_at IS NULL AND (owner_type IS NULL OR owner_type='employee')
      ORDER BY (kind='S') DESC, id LIMIT 1`,
    [pid, name],
  );
  return found?.id ?? null;
}
async function checkReferences(sql: Sql, m: Module, data: Row, previous: Row | null, pid: number | null) {
  // Each reference is an independent lookup, so a form with four pickers checks them side by side
  // instead of waiting for four round trips before it can save.
  const checks = m.fields
    .filter((f) => f.type === 'ref')
    .map((f) => ({ f, val: data[f.key] }))
    .filter(({ f, val }) => val && val !== previous?.[f.key])
    .map(async ({ f, val }) => {
      const target = refSpec(f.ref!);
      const valid = await sql.query(
        `SELECT id FROM ${target.table} WHERE id=$1 AND archived_at IS NULL${target.scope ? '' : ' AND project_id=$2'}${f.refFilter ? ' AND ' + lookupRules[f.refFilter].replaceAll('t.', '') : ''}`,
        target.scope ? [val] : [val, pid],
      );
      if (!valid.length) fail(400, `${f.label} در این پروژه معتبر نیست.`);
    });
  await Promise.all(checks);
}
async function saveMachines(
  sql: Sql,
  pid: number,
  cid: number,
  raw: unknown,
  calendar: Calendar = 'gregorian',
) {
  if (!Array.isArray(raw) || raw.length > 100) return fail(400, 'فهرست ماشین‌ها معتبر نیست.');
  const before = await sql.query(
    'SELECT * FROM contract_machines WHERE contract_id=$1 ORDER BY machine_id',
    [cid],
  );
  const saved = new Map(before.map((x) => [x.machine_id, x]));
  const ids = new Set<number>();
  const lines = (raw as unknown[]).map((item) => {
    const row = obj(item),
      mid = id(row.machine_id, 'ماشین');
    if (ids.has(mid)) fail(400, 'ماشین تکراری است.');
    ids.add(mid);
    return { row, mid };
  });
  // One read for every machine on the contract instead of one read per line.
  const machines = new Map(
    (
      await sql.query<Row>(
        'SELECT * FROM machinery WHERE project_id=$1 AND archived_at IS NULL AND id=ANY($2::integer[])',
        [pid, lines.map((l) => l.mid)],
      )
    ).map((m) => [m.id as number, m]),
  );
  const windows = lines.map(({ row, mid }) => {
    const old = saved.get(mid),
      machine = machines.get(mid);
    if (!machine && !old) fail(400, 'ماشین به این پروژه تعلق ندارد.');
    const start = row.start_date ? checkedDate(row.start_date) : null,
      end = row.end_date ? checkedDate(row.end_date) : null;
    if (start && end && end < start) fail(400, 'تاریخ ختم کرایه نمی‌تواند پیش از آغازش باشد.');
    const rental = (old?.rental_type ?? machine!.rental_type) as 'daily' | 'monthly';
    const rate = old ? old.rate : rental === 'monthly' ? machine!.monthly_rate : machine!.daily_rate;
    return { mid, start, end, rental, rate: rate == null ? null : String(rate), calendar };
  });
  // The attendance of every machine on this contract, in one read. A daily hire is billed on the days
  // the machine was marked *working* (see `shared/hire.ts`), so the grid the office fills each morning
  // is the number the contract carries — it used to bill every calendar day of the window while the
  // grid had no say at all.
  const marksByMachine = new Map<number, HireMark[]>();
  const open = windows.filter((w) => w.start && w.end);
  const from = open.map((w) => w.start!).sort()[0],
    to = open
      .map((w) => w.end!)
      .sort()
      .at(-1);
  if (open.length && from && to) {
    const rows = await sql.query<Row>(
      `SELECT machine_id,to_char(entry_date,'YYYY-MM-DD') AS date,status FROM machine_attendance
        WHERE project_id=$1 AND machine_id=ANY($2::integer[])
          AND entry_date BETWEEN $3::date AND $4::date`,
      [pid, [...new Set(open.map((w) => w.mid))], from, to],
    );
    for (const r of rows) {
      const list = marksByMachine.get(r.machine_id) ?? [];
      list.push({ date: String(r.date), status: String(r.status) });
      marksByMachine.set(r.machine_id, list);
    }
  }
  const values: unknown[] = [];
  const tuples = windows.map((w) => {
    // A mark outside a line's own window is another line's business: two contracts can hire the same
    // machine in different months.
    const mine = (marksByMachine.get(w.mid) ?? []).filter(
      (m) => w.start && w.end && m.date >= w.start && m.date <= w.end,
    );
    const hire = hireTotals(w, mine);
    if (hire.total !== null) maxAmount(BigInt(hire.total));
    const base = values.length;
    values.push(
      pid,
      cid,
      w.mid,
      w.start,
      w.end,
      hire.units,
      w.rental,
      w.rate,
      hire.total,
      saved.get(w.mid)?.currency ?? machines.get(w.mid)!.currency,
      hire.workDays,
      hire.idleDays,
      hire.basis,
    );
    return `(${Array.from({ length: 13 }, (_, i) => `$${base + i + 1}`).join(',')})`;
  });
  if (tuples.length)
    await sql.query(
      `INSERT INTO contract_machines(project_id,contract_id,machine_id,start_date,end_date,units,rental_type,rate,total,currency,work_days,idle_days,basis)
      VALUES ${tuples.join(',')}
      ON CONFLICT (contract_id,machine_id) DO UPDATE SET start_date=excluded.start_date,end_date=excluded.end_date,units=excluded.units,total=excluded.total,work_days=excluded.work_days,idle_days=excluded.idle_days,basis=excluded.basis`,
      values,
    );
  await sql.query(
    'DELETE FROM contract_machines WHERE contract_id=$1 AND NOT (machine_id=ANY($2::integer[]))',
    [cid, [...ids]],
  );
  const after = await sql.query(
    'SELECT * FROM contract_machines WHERE contract_id=$1 ORDER BY machine_id',
    [cid],
  );
  return { before, after };
}
export async function fullRecord(sql: Sql, m: Module, rid: number, pid: number | null) {
  const row = await recordGet(sql, m, rid, pid);
  // A sarafi lives outside any one project but keeps an account in each, so its detail carries the
  // name of every account it holds and the standing balance per currency. That is what makes the
  // page a management screen for the sarafi rather than a second copy of its name.
  if (m.table === 'sarafi')
    row.accounts = await sql.query(
      `SELECT k.id, k.code, k.project_id, p.name AS project_label,
              COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.currency='AFN'), 0)::text AS afn,
              COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.currency='USD'), 0)::text AS usd
         FROM kahta k
         LEFT JOIN projects p ON p.id = k.project_id
         LEFT JOIN ledger l ON l.account_id = k.id AND l.project_id = k.project_id
        WHERE k.owner_type = 'sarafi' AND k.owner_id = $1 AND k.archived_at IS NULL
        GROUP BY k.id, k.code, k.project_id, p.name
        ORDER BY p.name NULLS LAST, k.code`,
      [rid],
    );
  if (m.table === 'contracts')
    row.machines = await sql.query(
      'SELECT a.*,m.name AS machine_label FROM contract_machines a JOIN machinery m ON m.id=a.machine_id WHERE a.contract_id=$1 AND a.project_id=$2 ORDER BY m.name,m.id',
      [rid, pid],
    );
  return row;
}

/**
 * Which piece of the app each section is the account of, and which series its account uses. A
 * contract, a party and the house desks are found by name; these two are linked through AUTO_OWNER.
 */
const AUTO_OWNER: Record<string, { type: OwnerKind; field: string }> = {
  machinery: { type: 'machine', field: 'account_id' },
  employees: { type: 'employee', field: 'account_id' },
};

/** The account a saved document moved money in, and the rows it posted to the ledger. */
export async function postMovements(sql: Sql, user: Actor, key: string, row: Row, pid: number | null) {
  if (pid === null) return;
  const { id: sourceId } = row;
  if (key === 'receipts' && row.account_id) {
    const rows: Movement[] = [
      {
        project: pid,
        account: row.account_id,
        date: row.entry_date,
        source: 'receipt' as const,
        sourceId,
        docNo: row.doc_no,
        description: row.description,
        debit: row.amount,
        currency: row.currency,
        actor: user.id,
      },
    ];
    // A second amount in another currency is the sarafi paying the money out in that currency: the
    // same receipt is a credit of the other currency in the same account, so both balances move.
    // The sarafi's own account answers the paper question «چه مقدار از صرافی حصول شد؟»: every receipt
    // that came from a sarafi is money it paid out, so it is a credit in that account.
    if (row.sarafi_id) {
      const sarafi = await sarafiAccount(sql, user.id, pid, row.sarafi_id);
      rows.push({
        project: pid,
        account: sarafi,
        date: row.entry_date,
        source: 'receipt',
        sourceId,
        docNo: row.doc_no,
        description: `رسید پول از صرافی — ${row.description ?? ''}`.trim(),
        credit: row.amount,
        currency: row.currency,
        actor: user.id,
      });
    }
    if (row.equivalent_amount && row.equivalent_currency && row.equivalent_currency !== row.currency)
      rows.push({
        project: pid,
        account: row.account_id,
        date: row.entry_date,
        source: 'receipt',
        sourceId,
        docNo: row.doc_no,
        description: `معادل ارزی رسید (${row.equivalent_currency})`,
        credit: row.equivalent_amount,
        currency: row.equivalent_currency,
        actor: user.id,
      });
    await repost(sql, pid, 'receipt', sourceId, rows);
  }
  if (key === 'expenses' && row.account_id)
    await repost(sql, pid, 'expense', sourceId, [
      {
        project: pid,
        account: row.account_id,
        date: row.entry_date,
        source: 'expense',
        sourceId,
        docNo: row.doc_no,
        description: row.description,
        debit: 0,
        credit: row.amount,
        currency: row.currency,
        approval: row.approval_status,
        actor: user.id,
      },
    ]);
  if (key === 'advances')
    await repost(sql, pid, 'advance', sourceId, [
      {
        project: pid,
        account: row.account_id,
        date: row.entry_date,
        source: 'advance',
        sourceId,
        description: row.notes,
        debit: row.amount,
        currency: row.currency,
        actor: user.id,
      },
    ]);
  if (key === 'exchange') {
    // The office gives one currency and receives the other: the given side is a credit in the account
    // it was paid from, and the received side a debit of the sarafi's account in the other currency.
    const sarafi = row.sarafi_id ? await sarafiAccount(sql, user.id, pid, row.sarafi_id) : null;
    const rows: Movement[] = [
      {
        project: pid,
        account: row.account_id,
        date: row.entry_date,
        source: 'exchange',
        sourceId: row.id,
        description: `پرداخت ارز داده‌شده (${row.from_currency})`,
        credit: row.from_amount,
        currency: row.from_currency,
        actor: user.id,
      },
      {
        project: pid,
        account: row.account_id,
        date: row.entry_date,
        source: 'exchange',
        sourceId: row.id,
        description: `دریافت ارز گرفته‌شده (${row.to_currency})`,
        debit: row.to_amount,
        currency: row.to_currency,
        actor: user.id,
      },
    ];
    // In the sarafi's account the deal reads the other way round: it received what we gave
    // (a debit — the sarafi now holds that money for us) and paid out what we took.
    if (sarafi) {
      rows.push({
        project: pid,
        source: 'exchange',
        sourceId: row.id,
        account: sarafi,
        date: row.entry_date,
        debit: row.from_amount,
        currency: row.from_currency,
        actor: user.id,
        description: `دریافت از دفتر (${row.from_currency})`,
      });
      rows.push({
        project: pid,
        source: 'exchange',
        sourceId: row.id,
        account: sarafi,
        date: row.entry_date,
        credit: row.to_amount,
        currency: row.to_currency,
        actor: user.id,
        description: `پرداخت به دفتر (${row.to_currency})`,
      });
    }
    // The rows of one document can land in different accounts, so they are posted as they are (a
    // `repost` would force every row into the one source and account of the document).
    await unpost(sql, pid, 'exchange', sourceId);
    for (const [i, movement] of rows.entries()) await post(sql, movement, i);
  }
  if (key === 'revenue') {
    // Money handed to the sarafi leaves the office: it is a credit in the sarafi's account, and a
    // later receipt from that sarafi clears it.
    const account = row.sarafi_id
      ? await sarafiAccount(sql, user.id, pid, row.sarafi_id)
      : await houseAccount(sql, pid, 'center');
    await repost(sql, pid, 'revenue', sourceId, [
      {
        project: pid,
        account,
        date: row.entry_date,
        source: 'revenue',
        sourceId,
        docNo: row.doc_no,
        description: row.description,
        ...(row.sarafi_id
          ? // Handed to the sarafi: it is now money the sarafi is holding for the office.
            { debit: row.amount }
          : { credit: row.amount }),
        currency: row.currency,
        actor: user.id,
      },
    ]);
  }
}
/** The sections whose rows post to the ledger. */
const POSTS = new Set(['receipts', 'expenses', 'advances', 'revenue', 'exchange']);

export async function recordSave(
  db: Database,
  user: Actor,
  key: string,
  m: Module,
  project: unknown,
  recordId: number | null,
  raw: unknown,
  /** An open transaction to save inside (a bulk import), instead of one transaction per record. */
  outer?: Sql,
  /** The office's calendar — it decides how a monthly machine hire is counted (see `shared/hire.ts`). */
  calendar: Calendar = 'gregorian',
) {
  writer(user);
  const envelope = obj(raw),
    input = obj(envelope.data);
  const requestId = recordId === null ? envelope.requestId : null;
  if (
    requestId != null &&
    (typeof requestId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))
  )
    fail(400, 'شناسهٔ ثبت معتبر نیست.');
  const payloadHash = requestId
    ? createHash('sha256')
        .update(JSON.stringify([input, envelope.attachment, envelope.machines]))
        .digest('hex')
    : null;
  if ((key === 'company' || key === 'payroll') && !recordId) fail(405, 'ثبت مستقیم در این بخش مجاز نیست.');
  const save = async (sql: Sql) => {
    // A save is always inside one project; `all` is a reading scope, not a place to write.
    const pid = oneProject(await scope(sql, user, m, project), 'برای ثبت، یک پروژه انتخاب کنید.');
    if (requestId) {
      const [claimed] = await sql.query(
        `INSERT INTO create_requests (user_id,request_id,entity,project_id,payload_hash)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT (user_id,request_id) DO NOTHING RETURNING request_id`,
        [user.id, requestId, key, pid, payloadHash],
      );
      if (!claimed) {
        const [previous] = await sql.query(
          'SELECT entity,project_id,payload_hash,record_id FROM create_requests WHERE user_id=$1 AND request_id=$2',
          [user.id, requestId],
        );
        if (
          !previous ||
          previous.entity !== key ||
          previous.project_id !== pid ||
          previous.payload_hash !== payloadHash ||
          !previous.record_id
        )
          fail(409, 'درخواست با این شناسه قبلاً ثبت شده است. نخست فهرست اسناد را بازبینی کنید.');
        return fullRecord(sql, m, previous.record_id, pid);
      }
    }
    const before = recordId === null ? null : await recordGet(sql, m, recordId, pid, true);
    if (before && validVersion(envelope) !== before.version)
      return fail(409, 'رکورد تغییر کرده است؛ آن را دوباره باز کنید.');
    const data: Row = {};
    for (const f of m.fields) {
      // A retired field is not on the form, so its column is never written from a save: the value a
      // document already holds stays exactly as it was, and the box that replaced it writes it (see
      // `mirror` below). Keeping it out of the row also keeps it out of the UPDATE.
      if (f.retired) continue;
      data[f.key] = Object.hasOwn(input, f.key)
        ? readField(f, input[f.key])
        : before
          ? before[f.key]
          : readField(f, f.initial ?? null);
    }
    // The one explanation box writes both columns. The value it holds is the box's own, so a document
    // whose text was in the retired column is carried into the one the office now sees — including
    // when the box comes back empty, which empties both on purpose.
    for (const f of m.fields) if (f.mirror) data[f.mirror] = data[f.key];
    if (key === 'contracts') {
      // The side of a contract is a name, not a row in another page: both pages that held parties
      // («کهاته‌ها», «مشتریان») are gone. The name still has to reach the ledger, so the project keeps
      // one internal account per named side and finds it again by that name — see `ensureParty`.
      data.party_name = text(data.party_name ?? input.new_party, 180, 'نام طرف قرارداد');
      if (!data.party_name) fail(400, 'نام طرف قرارداد را وارد کنید.');
      if (
        before?.party_type === 'kahta' &&
        data.party_type === 'customer' &&
        (
          await sql.query(
            'SELECT id FROM settlements WHERE contract_id=$1 AND archived_at IS NULL LIMIT 1',
            [before.id],
          )
        ).length
      )
        fail(409, 'قرارداد دارای تسویه است و نوع طرف آن قابل تغییر نیست.');
      // The schema keeps one rule about a contract's side: a contractor's contract names its account,
      // a buyer's names the buyer. `party_name` is the word the office reads, and both kinds reach the
      // ledger through an account the project keeps for that name.
      const named = await ensureParty(sql, pid!, user.id, String(data.party_name));
      if (data.party_type === 'customer') data.customer_id = data.customer_id ?? named;
      data.account_id = data.account_id ?? named;
      if (data.party_type !== 'customer') data.customer_id = null;
    }
    await checkReferences(sql, m, data, before, pid);
    // The office's own name for the product is one short line, not free text: it is normalised here
    // so a name typed with a stray line break or trailing spaces is stored exactly as the header,
    // the tab and the printed head will show it — and an emptied box is stored as «no name», which
    // is what puts the built-in name back.
    if (key === 'company') {
      // Refused, not quietly repaired: a name carrying markup or a quote would land verbatim in the
      // tab, the printed head and the home-screen label, and a name longer than the header has room
      // for would be silently cut. Both are the office's own words, so they get a sentence back.
      const problem = appNameProblem(data.app_name);
      if (problem === 'markup') fail(400, 'نام برنامه نمی‌تواند دارای < > " \' ` باشد.');
      if (problem === 'length') fail(400, `نام برنامه نباید بیش از ${MAX_APP_NAME} کاراکتر باشد.`);
      if (problem === 'type') fail(400, 'نام برنامه معتبر نیست.');
      data.app_name = cleanAppName(data.app_name);
    }
    if (data.start_date && data.end_date) span(data.start_date, data.end_date);
    if (key === 'employees' && data.hire_date && data.termination_date)
      span(data.hire_date, data.termination_date);
    if (m.counter === 'doc_no' && (!before || data.doc_no !== before.doc_no))
      data.doc_no = await allocate(sql, pid!, key, data.doc_no);
    if (key === 'receipts') {
      // Money always lands in an account. When the office picked one the receipt keeps it; otherwise
      // it lands in the centre's own account, so a receipt is never an orphan amount.
      positive(data.amount, 'مبلغ رسید');
      data.account_id = data.account_id ?? (await houseAccount(sql, pid!, 'center'));
      if (data.exchange_rate != null) {
        positive(data.exchange_rate, 'نرخ تبدیل');
        if (!data.equivalent_currency) fail(400, 'واحد پولی معادل را انتخاب کنید.');
        if (data.equivalent_amount == null)
          data.equivalent_amount = maxAmount(
            roundDiv(BigInt(data.amount) * BigInt(data.exchange_rate), 10000n),
          );
      }
      if (data.equivalent_amount != null && !data.equivalent_currency)
        fail(400, 'واحد پولی معادل را انتخاب کنید.');
      // An equivalent in the receipt's own currency is not an equivalent: it would be a second posting
      // of the same money in the same currency — once as a receipt, once as its own mirror — so the
      // balance of the account would double. The form only offers the other currency, but the importer
      // and an older sheet can still carry this, and the office saw it silently vanish into a rejected
      // ledger row instead of being told.
      if (data.equivalent_amount != null && data.equivalent_currency === data.currency)
        fail(400, 'واحد پولی معادل باید با واحد پولی خود رسید متفاوت باشد.');
    }
    if (key === 'exchange') {
      positive(data.from_amount, 'مبلغ داده‌شده');
      positive(data.to_amount, 'مبلغ گرفته‌شده');
      if (data.from_currency === data.to_currency) fail(400, 'دو واحد پولی معامله باید متفاوت باشند.');
    }
    if (['expenses', 'revenue', 'advances'].includes(key)) positive(data.amount, 'مبلغ');
    if (key === 'expenses') {
      Object.assign(data, {
        approval_status: 'pending',
        reviewed_by: null,
        reviewed_at: null,
        approval_note: null,
      });
      // The paper form asks «پرداخت از»: the side that paid is an account of its own, and a bill with
      // no named receiver is charged to that side.
      const side = (data.pay_side ?? 'site') as 'center' | 'site' | 'internal';
      data.account_id = data.account_id ?? (await houseAccount(sql, pid!, side));
    }
    // A machine and a worker each own exactly one account; the first save makes it. A new record has
    // no id yet, so its insert runs first and the account is linked right after it.
    const owner = AUTO_OWNER[key];
    if (key === 'employees') {
      // A worker owns exactly one account, and it is theirs — the same account the salary and the
      // advances are posted to. An account already carrying their name (an advance was paid to them
      // before anyone hired them) is adopted instead of a second one being opened, so money they have
      // already received is still theirs to deduct. A *new* worker has no id yet, so nothing is linked
      // here: `AUTO_OWNER` makes the account after the insert, when the id exists.
      if (!before) data.account_id = await namedParty(sql, pid!, String(data.name));
      data.salary ??= '0';
    }
    if (key === 'advances') {
      // An advance is money a person has already received, so it belongs to *their* account — which is
      // exactly what the payslip deducts from. Naming a worker therefore credits the worker, even when
      // nobody has hired them yet: the account is made under their name and the employee record adopts
      // it later, so no advance ever lands somewhere the payroll cannot see.
      data.payee = text(data.payee, 180, 'دریافت‌کننده');
      if (!data.payee) fail(400, 'دریافت‌کننده را وارد کنید.');
      const [staff] = await sql.query<{ id: number; account_id: number | null }>(
        'SELECT id,account_id FROM employees WHERE project_id=$1 AND name=$2 AND archived_at IS NULL ORDER BY id LIMIT 1',
        [pid, data.payee],
      );
      data.account_id = staff
        ? await ensureAccount(
            sql,
            user.id,
            pid!,
            { type: 'employee', id: staff.id },
            String(data.payee),
            staff.account_id,
          )
        : (data.account_id ?? (await partyAccount(sql, pid!, user.id, String(data.payee))));
    }
    if (key === 'settlements') {
      // Keep a contract read lock until this write commits, so the party type cannot change underneath it.
      const [contract] = await sql.query(
        "SELECT id FROM contracts WHERE id=$1 AND project_id=$2 AND party_type='kahta' AND archived_at IS NULL FOR SHARE",
        [data.contract_id, pid],
      );
      if (!contract) fail(400, 'قرارداد برای تسویه معتبر نیست.');
      if (data.kind === 'work' && data.amount == null && data.quantity != null && data.unit_price != null)
        data.amount = maxAmount(roundDiv(BigInt(data.quantity) * BigInt(data.unit_price), 100n));
      positive(data.amount, 'مبلغ کارکرد / تادیه');
    }
    if (
      key === 'logbook' &&
      data.km_in != null &&
      data.km_out != null &&
      BigInt(data.km_in) < BigInt(data.km_out)
    )
      fail(400, 'کیلومتر ورود نمی‌تواند از کیلومتر خروج کمتر باشد.');
    if (key === 'leaves') data.days = span(data.start_date, data.end_date);
    if (key === 'payroll') {
      const { days } = checkedMonth(before!.pay_month, calendar);
      if (data.paid_days > days) fail(400, 'روزهای قابل پرداخت نباید از تعداد روزهای ماه بیشتر باشد.');
      for (const f of ['salary', 'deductions', 'additions', 'topup', 'tax', 'advance']) data[f] ??= '0';
      const gross = roundDiv(BigInt(data.salary) * BigInt(data.paid_days), BigInt(days));
      data.gross = maxAmount(gross);
      data.net = maxAmount(
        gross -
          BigInt(data.deductions) -
          BigInt(data.tax) -
          BigInt(data.advance) +
          BigInt(data.additions) +
          BigInt(data.topup),
      );
    }
    if (m.attach && envelope.attachment != null)
      data.file_id = await storeFile(sql, envelope.attachment, key === 'company');
    else if (m.attach && envelope.removeAttachment === true) data.file_id = null;
    let current: Row;
    const params: unknown[] = [];
    if (before) {
      const assignments = Object.entries(data).map(([k, v]) => `${k}=${bind(params, v)}`);
      const rowId = bind(params, recordId);
      [current] = await sql.query(
        `UPDATE ${m.table} SET ${assignments.join(',')},version=version+1,updated_at=now() WHERE id=${rowId} RETURNING *`,
        params,
      );
    } else {
      if (pid !== null) {
        data.project_id = pid;
        data.created_by = user.id;
      }
      [current] = await sql.query(
        `INSERT INTO ${m.table} (${Object.keys(data).join(',')}) VALUES (${Object.values(data)
          .map((v) => bind(params, v))
          .join(',')}) RETURNING *`,
        params,
      );
    }
    // The record now has an id, so its account can be linked (and named after it) in the same
    // transaction. Renaming a machine renames its account; the balance stays where it is.
    if (owner && pid !== null) {
      // The form may already name the account (a worker paid from their own «همکار» account), so the
      // saved row decides, not only the row that existed before.
      const beforeAccount = (current[owner.field] ?? before?.[owner.field] ?? null) as number | null;
      const account = await ensureAccount(
        sql,
        user.id,
        pid,
        { type: owner.type, id: current.id },
        String(current.name),
        beforeAccount,
      );
      if (account !== beforeAccount)
        [current] = await sql.query(`UPDATE ${m.table} SET ${owner.field}=$1 WHERE id=$2 RETURNING *`, [
          account,
          current.id,
        ]);
      else if (before && current.name !== before.name)
        await sql.query(
          'UPDATE kahta SET name=$1,version=version+1,updated_at=now() WHERE project_id=$2 AND id=$3 AND owner_id=$4 AND owner_type=$5',
          [current.name, pid, account, current.id, owner.type],
        );
    }
    // The movement this document makes in the account it belongs to.
    if (POSTS.has(key)) await postMovements(sql, user, key, current, pid);
    const assignments =
      key === 'contracts' && (envelope.machines != null || !before)
        ? await saveMachines(sql, pid!, current.id, envelope.machines ?? [], calendar)
        : null;
    // An edit can be walked back from this line: it keeps the values it replaced.
    await audit(
      sql,
      user.id,
      before ? 'update' : 'create',
      key,
      current.id,
      pid,
      assignments && before ? { ...before, machines: assignments.before } : before,
      assignments ? { ...current, machines: assignments.after } : current,
      { reversible: Boolean(before) },
    );
    if (m.attach && before?.file_id && before.file_id !== current.file_id)
      await sql.query('DELETE FROM files WHERE id=$1', [before.file_id]);
    if (requestId)
      await sql.query('UPDATE create_requests SET record_id=$1 WHERE user_id=$2 AND request_id=$3', [
        current.id,
        user.id,
        requestId,
      ]);
    return fullRecord(sql, m, current.id, pid);
  };
  return outer ? save(outer) : db.transaction(save);
}
export async function recordArchive(
  db: Database,
  user: Actor,
  key: string,
  m: Module,
  project: unknown,
  rid: number,
  raw: unknown,
) {
  archiver(user);
  if (key === 'company') fail(405, 'شرکت قابل بایگانی نیست.');
  // A project is not one of the site's documents: closing it takes the whole office out of view for
  // everybody working in it, so it stays the super admin's decision even though the manager keeps
  // the list it is drawn from.
  if (key === 'projects') admin(user);
  return db.transaction(async (sql) => {
    const pid = oneProject(
      await scope(sql, user, m, project),
      'برای بایگانی یک سند، یک پروژه انتخاب کنید.',
    );
    const before = await recordGet(sql, m, rid, pid, true);
    if (validVersion(obj(raw)) !== before.version) fail(409, 'رکورد تغییر کرده است؛ فهرست را تازه کنید.');
    await sql.query(
      `UPDATE ${m.table} SET archived_at=now(),version=version+1,updated_at=now() WHERE id=$1`,
      [rid],
    );
    // The whole deleted row is kept beside the log line, so putting it back needs nothing but itself.
    const [line] = await sql.query<{ id: string }>(
      `INSERT INTO activity(actor_id,action,entity,record_id,project_id,before_data,reversible)
       VALUES($1,'archive',$2,$3,$4,$5::jsonb,TRUE) RETURNING id`,
      [user.id, key, rid, pid, JSON.stringify(before)],
    );
    await sql.query(
      `INSERT INTO deleted_records(activity_id,project_id,entity,record_id,data,deleted_by)
       VALUES($1,$2,$3,$4,$5::jsonb,$6)`,
      [line.id, pid, key, rid, JSON.stringify(before), user.id],
    );
    // An archived document is not part of the office's money any more.
    // Every document that posted to the ledger takes its rows back out when it is archived. An
    // exchange was missing from this map, so archiving one left both of its sides — the currency
    // given and the currency received — standing in the two accounts for ever, while the document
    // itself had gone: a balance the office could not explain from any paper.
    const source = (
      {
        receipts: 'receipt',
        expenses: 'expense',
        advances: 'advance',
        revenue: 'revenue',
        exchange: 'exchange',
      } as const
    )[key];
    // The project already known above, not the scope read a second time — that second read could
    // answer `all` and leave the ledger rows behind while the document was gone.
    if (source && pid !== null) await unpost(sql, pid, source, rid);
    return { ok: true };
  });
}
export async function reviewExpense(
  db: Database,
  user: Actor,
  project: unknown,
  rid: number,
  raw: unknown,
) {
  admin(user);
  const b = obj(raw),
    status = b.status,
    note = text(b.note, 2000, 'یادداشت');
  if (!['approved', 'rejected', 'recheck'].includes(status)) fail(400, 'وضعیت تأیید معتبر نیست.');
  return db.transaction(async (sql) => {
    const pid = await projectAccess(sql, user, project);
    const before = await recordGet(sql, modules.expenses, rid, pid, true);
    if (validVersion(b) !== before.version) fail(409, 'مصرف تغییر کرده است؛ دوباره آن را باز کنید.');
    const [row] = await sql.query(
      'UPDATE expenses SET approval_status=$1,approval_note=$2,reviewed_by=$3,reviewed_at=now(),version=version+1,updated_at=now() WHERE id=$4 RETURNING *',
      [status, note, user.id, rid],
    );
    // The balance of an account follows the review: a rejected bill leaves the account alone.
    await postMovements(sql, user, 'expenses', row, pid);
    await audit(sql, user.id, 'review', 'expenses', rid, pid, before, row);
    return row;
  });
}
