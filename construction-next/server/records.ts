import { createHash } from 'node:crypto';
import { accountKinds, canWrite, modules, type Field, type Module } from '../shared/catalog';
import { MAX_APP_NAME, appNameProblem, cleanAppName } from '../shared/brand';
import { digits, inclusiveDays, parseFixed, roundDiv } from '../shared/values';
import { hireTotals } from '../shared/hire';
import { STANDARD_HOURS, hireForHours, wageForDays } from '../shared/payroll';
import { officeMonth } from '../shared/months';
import type { Calendar } from '../shared/months';
import { bind, audit, type Sql, type Database, type Row } from './db';
import {
  admin,
  managerOrAdmin,
  archiver,
  checkedDate,
  checkedMonth,
  checkedMonthKey,
  fail,
  id,
  limit,
  obj,
  projectAccess,
  pruneFile,
  searchTerm,
  storeFile,
  text,
  writer,
  type Actor,
} from './guard';
import { saveScans, scansOf } from './scans';
import { seedProjectCategories, seedProjectFunder } from './directories';
import {
  ensureAccount,
  houseAccount,
  standingAccounts,
  post,
  projectAccountOf,
  repost,
  sarafiAccount,
  unpost,
  type Movement,
  type OwnerKind,
} from './ledger';

export function spec(key: string): Module {
  return Object.hasOwn(modules, key) ? modules[key] : fail(404, 'این بخش وجود ندارد.');
}
/** The section a request names, once the request's own rules have had their say. */
export function specFor(_user: Actor, key: string): Module {
  return spec(key);
}
/** Sections whose rows are written by their own routine, not by the generic record save. */
export const OWN_SAVE = new Set(['settlement_sheets']);
/**
 * The table a form's picker points at.
 *
 * Most pickers name a catalogue section; «حساب» names the accounts themselves, whose page is a
 * *reading* of the book (`readOnly` in the catalogue) but which are still where a document's money
 * lands. A picker therefore resolves to the same module the page lists — one description of the book,
 * not a second one kept in step by hand.
 */
export function refSpec(key: string): Module {
  return spec(key);
}
/**
 * The words a picker's chosen row is shown by, read from the row itself.
 *
 * Most sections are named (`name`); a contract is its number and its title, which is how the office
 * files one.
 */
export function refLabel(f: Field): string {
  if (f.ref === 'contracts') return "concat(r.doc_no, ' · ', r.title)";
  // A machine is always written «type · name» — «تراکتور · کابل-۱». Two loaders on one site are told
  // apart by their type first, and the office reads a logbook row without having to remember which
  // «لودر» was meant. Either half may be missing (both are optional now), and the one present is
  // written alone — never with a stray separator.
  if (f.ref === 'machinery') return machineLabel('r');
  return 'r.name';
}
/** «نوع · نام» of a machinery row — the one way a machine is written anywhere in the app. */
export const machineLabel = (alias: string) =>
  `concat_ws(' · ', NULLIF(${alias}.machine_type,''), NULLIF(${alias}.name,''))`;
/** Tables whose rows carry no `created_by`: the project's own directories and its funders. */
const NO_AUTHOR = new Set(['kahta', 'categories', 'sarafi']);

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
  // workspace's own — the projects it has, the company card — so there is no project id to narrow
  // them by and `null` is the scope the listing already understands. The expense categories and the
  // funders are *not* here any more: each project keeps its own list (`project_id`), so they are
  // scoped like every other project document.
  if (m.scope) {
    if (m.scope === 'admin') admin(user);
    else managerOrAdmin(user);
    return null;
  }
  // An account belongs to one project — its code, its balance and its documents are that site's — so
  // the merged scope has no single book to read and says which choice it needs.
  if (project === 'all' && m.table === 'kahta') fail(400, 'برای خواندن حساب‌ها یک پروژه را انتخاب کنید.');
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
      // Only a *signed* box (the opening balance) reads a minus as an answer; every other figure is
      // an amount, and a negative amount is a typing slip the save turns away.
      if ((p < 0n && !f.signed) || (f.type === 'int' && p > 999999n))
        fail(400, `${f.label} خارج از محدودهٔ مجاز است.`);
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
  // A key may appear in more than one box of a form: the wage form draws «کارمند» for a worker and
  // «ماشین» for a machine, both writing `party_account`, and only one of them is on screen. The
  // column is read once, so its label is looked up once too.
  const seen = new Set<string>();
  const inputs = m.fields.filter((f) => !seen.has(f.key) && seen.add(f.key));
  // A reference of a project section names a row of the *same* project. The two workspace-wide
  // modules have no `project_id` of their own: the project list's own funder column (retired, kept
  // for older rows) points at the funder of the very project that row is, and a desk section with no
  // project at all (the company card) has no project to narrow by.
  const parts = inputs
    .filter((f) => f.type === 'ref' && !f.derived)
    .map((f) => {
      const target = refSpec(f.ref!);
      const sameProject = target.scope
        ? ''
        : m.table === 'projects'
          ? ' AND r.project_id=t.id'
          : m.scope
            ? ''
            : ' AND r.project_id=t.project_id';
      return `(SELECT ${refLabel(f)} FROM ${target.table} r WHERE r.id=t.${f.key}${sameProject}) AS ${f.key}_label`;
    });
  if (m.table === 'expenses')
    parts.push('(SELECT name FROM users u WHERE u.id=t.reviewed_by) AS reviewer_label');
  // The book of parties is read for one figure before any other: what each of them stands at. It is
  // summed here rather than joined, so the listing keeps one row per account and its page cursor and
  // count are unaffected by how many movements the account holds.
  if (m.table === 'kahta')
    parts.push(
      `(SELECT COALESCE(SUM(l.credit-l.debit),0) FROM ledger l WHERE l.project_id=t.project_id AND l.account_id=t.id AND l.currency='AFN' AND l.approval_status='approved')::text AS afn`,
      `(SELECT COALESCE(SUM(l.credit-l.debit),0) FROM ledger l WHERE l.project_id=t.project_id AND l.account_id=t.id AND l.currency='USD' AND l.approval_status='approved')::text AS usd`,
      // Which form edits this account: the employee file when the party is a person on the staff, the
      // account form itself when it is a party the office added by hand. The page does not guess —
      // the row says where it is edited.
      `(SELECT e.id FROM employees e WHERE e.project_id=t.project_id AND e.account_id=t.id AND e.archived_at IS NULL ORDER BY e.id LIMIT 1) AS employee_id`,
    );
  // A funder holds an account in every project it deals with; the list shows the funder's own
  // standing balance across all of them, in both currencies, so the bookkeeper sees who holds the
  // office's money before opening a single card. The same figure the detail card reads (`fullRecord`),
  // summed over the projects.
  if (m.table === 'sarafi')
    parts.push(
      `(SELECT COALESCE(SUM(l.credit-l.debit),0) FROM ledger l JOIN kahta k ON k.project_id=l.project_id AND k.id=l.account_id
        WHERE k.project_id=t.project_id AND k.owner_type='sarafi' AND k.owner_id=t.id AND k.archived_at IS NULL AND l.currency='AFN' AND l.approval_status='approved')::text AS afn`,
      `(SELECT COALESCE(SUM(l.credit-l.debit),0) FROM ledger l JOIN kahta k ON k.project_id=l.project_id AND k.id=l.account_id
        WHERE k.project_id=t.project_id AND k.owner_type='sarafi' AND k.owner_id=t.id AND k.archived_at IS NULL AND l.currency='USD' AND l.approval_status='approved')::text AS usd`,
      `(SELECT COUNT(*)::integer FROM kahta k WHERE k.project_id=t.project_id AND k.owner_type='sarafi' AND k.owner_id=t.id AND k.archived_at IS NULL) AS account_count`,
    );
  if (m.attach) parts.push('(SELECT name FROM files f WHERE f.id=t.file_id) AS attachment_name');
  // A bill's papers: how many scans it carries, so the list can say «۲ سند» without a second request.
  if (m.table === 'expenses')
    parts.push(
      `(SELECT COUNT(*)::integer FROM expense_scans s WHERE s.project_id=t.project_id AND s.expense_id=t.id) AS scan_count`,
    );
  // A wage names the party it pays, and the form opens that party's own file beside it — «کارمندان»
  // for a worker, «ماشینری» for a machine — so the reader can see and correct the wage the slip is
  // reckoned from. `party_edit` is that file's row, in whichever section the party belongs to.
  // The form holds the *file* the party was picked from, so the slip hands that id back under the key
  // the picker reads (`party_id`), and it edits an existing slip without hunting for the party again.
  if (m.table === 'payroll')
    parts.push(
      // A worker's file is «کارمندان»; a machine and a rented vehicle are rows of «ماشینری».
      "CASE t.party_type WHEN 'employee' THEN (SELECT e.id FROM employees e WHERE e.project_id=t.project_id AND e.account_id=t.party_account AND e.archived_at IS NULL ORDER BY e.id LIMIT 1) ELSE (SELECT m.id FROM machinery m WHERE m.project_id=t.project_id AND m.account_id=t.party_account AND m.archived_at IS NULL ORDER BY m.id LIMIT 1) END AS party_id",
      // The picker shows the party the way the party is named everywhere else: type · name for a
      // machine (the same label `refLabel` builds for its picker), and the name the slip was written
      // with for a worker — kept even if the account is archived afterwards.
      `CASE t.party_type WHEN 'employee' THEN t.party_name ELSE COALESCE((SELECT ${machineLabel('m')} FROM machinery m WHERE m.project_id=t.project_id AND m.account_id=t.party_account AND m.archived_at IS NULL ORDER BY m.id LIMIT 1), t.party_name) END AS party_id_label`,
    );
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
  if (q.account && ['expenses', 'advances', 'credits'].includes(m.table))
    conditions.push(`t.account_id=${bind(p, id(q.account))}`);
  // The book of parties is read by kind: «کارمندان» of the project is one list, the machines'
  // accounts another. It narrows the rows only, so the balance each row carries is still the
  // whole account's.
  if (q.kind && m.listKinds) {
    const kind = text(q.kind, 2);
    if (kind) {
      if (!accountKinds.some(([k]) => k === kind)) fail(400, 'نوعیت حساب معتبر نیست.');
      conditions.push(`t.kind=${bind(p, kind)}`);
    }
  }
  if (q.contract && m.table === 'settlements') conditions.push(`t.contract_id=${bind(p, id(q.contract))}`);
  if (q.machine && m.table === 'machine_logs') conditions.push(`t.machine_id=${bind(p, id(q.machine))}`);
  return { conditions, p };
}
/**
 * The order a list was asked for.
 *
 * Every section's default is «newest first» on its own date column, and the page that walk is one
 * cursor behind it. The office also reads a list by its largest or smallest figure, by a party's
 * name, or by its own oldest document first — so «ترتیب» is a request parameter the server answers
 * with the same walk, not a sort of the page in the browser (that would sort 25 rows and say «صفحهٔ
 * ۱» over rows that belong to page four).
 *
 * Only the keys a section actually has are accepted: a date sort needs `m.date`, an amount sort a
 * money column, a name sort a `name` or `title` column. Anything else falls back to the default —
 * a spelling the server does not know is not a reason to stop drawing the list.
 */
type SortKey = { kind: 'date' | 'amount' | 'name' | 'id'; dir: 'asc' | 'desc' };
const AMOUNT_FIELD = (m: Module) =>
  m.fields.find((f) => f.key === 'amount' && (f.type === 'money' || f.type === 'decimal')) ??
  m.fields.find((f) => f.key === 'net' && f.type === 'money');
const NAME_FIELD = (m: Module) =>
  m.fields.find((f) => ['name', 'title', 'party_name'].includes(f.key) && f.type === 'text');
const SORT_VALUES = new Set([
  'date_asc',
  'date_desc',
  'amount_asc',
  'amount_desc',
  'name_asc',
  'name_desc',
]);
export function parseSort(m: Module, raw: unknown): SortKey {
  const value = typeof raw === 'string' ? raw : '';
  // The order the reader asked for must be an order this section can walk. An unknown word used to
  // fall through to the default silently — a link with `?sort=datedesc` looked sorted and was not.
  if (value && !SORT_VALUES.has(value)) fail(400, 'ترتیب درخواستی معتبر نیست.');
  if (value === 'date_asc' && m.date) return { kind: 'date', dir: 'asc' };
  if (value === 'date_desc' && m.date) return { kind: 'date', dir: 'desc' };
  if (value === 'amount_asc' && AMOUNT_FIELD(m)) return { kind: 'amount', dir: 'asc' };
  if (value === 'amount_desc' && AMOUNT_FIELD(m)) return { kind: 'amount', dir: 'desc' };
  if (value === 'name_asc' && NAME_FIELD(m)) return { kind: 'name', dir: 'asc' };
  if (value === 'name_desc' && NAME_FIELD(m)) return { kind: 'name', dir: 'desc' };
  if (m.date) return { kind: 'date', dir: 'desc' };
  return { kind: 'id', dir: 'desc' };
}
/** The column expression a sort walks, and whether its values can be null. */
function sortColumn(m: Module, sort: SortKey): { expr: string; typed: 'date' | 'bigint' | 'text' | 'id' } {
  if (sort.kind === 'date' && m.date) return { expr: `t.${m.date}`, typed: 'date' };
  if (sort.kind === 'amount') {
    const f = AMOUNT_FIELD(m)!;
    return { expr: `COALESCE(t.${f.key},0)`, typed: 'bigint' };
  }
  if (sort.kind === 'name') {
    const f = NAME_FIELD(m)!;
    return { expr: `COALESCE(t.${f.key},'')`, typed: 'text' };
  }
  return { expr: 't.id', typed: 'id' };
}
function recordOrder(m: Module, sort: SortKey) {
  if (sort.kind === 'id') return 't.id DESC';
  const { expr, typed } = sortColumn(m, sort);
  const dir = sort.dir.toUpperCase();
  // Date columns may be null on old rows (a contract saved before the start date was required). The
  // nulls go last in both directions so «newest» and «oldest» both start with a real date, and the
  // cursor below knows how to step past them.
  const nulls = typed === 'date' ? ' NULLS LAST' : '';
  return `${expr} ${dir}${nulls}, t.id ${dir}`;
}
function addCursor(m: Module, token: unknown, conditions: string[], p: unknown[], sort: SortKey) {
  if (sort.kind === 'id') {
    conditions.push(`t.id<${bind(p, id(token))}`);
    return;
  }
  if (typeof token !== 'string' && typeof token !== 'number') return fail(400, 'نشانگر صفحه معتبر نیست.');
  const raw = String(token);
  // The id is the last piece: a name cursor is free text and may itself hold a colon.
  const cut = raw.lastIndexOf(':');
  const value = cut < 0 ? raw : raw.slice(0, cut),
    rawId = cut < 0 ? undefined : raw.slice(cut + 1);
  const cursorId = id(rawId),
    cmp = sort.dir === 'asc' ? '>' : '<';
  const { expr, typed } = sortColumn(m, sort);
  if (typed === 'date' && value === 'none')
    return conditions.push(`${expr} IS NULL AND t.id${cmp}${bind(p, cursorId)}`);
  if (typed === 'date') {
    const pair = `(${expr},t.id)${cmp}(${bind(p, checkedDate(value))}::date,${bind(p, cursorId)}::integer)`;
    // A null date sits after every dated row in both directions, so a walk that reaches the nulls
    // must include them rather than stop at the last dated row.
    conditions.push(`(${pair} OR ${expr} IS NULL)`);
    return;
  }
  if (typed === 'bigint') {
    if (!/^-?\d{1,20}$/.test(value)) return fail(400, 'نشانگر صفحه معتبر نیست.');
    conditions.push(`(${expr},t.id)${cmp}(${bind(p, value)}::bigint,${bind(p, cursorId)}::integer)`);
    return;
  }
  // A name cursor is the text itself (a label can hold a colon, so the id is the last piece). The
  // walk is by (name, id) in the same direction and the same collation as `ORDER BY`.
  conditions.push(`((${expr},t.id)${cmp}(${bind(p, value)},${bind(p, cursorId)}::integer))`);
}
/** The token the next page starts after, in the shape `addCursor` reads for the same sort. */
function nextToken(m: Module, sort: SortKey, last: Row): string | number {
  if (sort.kind === 'id') return last.id;
  if (sort.kind === 'date') return `${last[m.date!] ?? 'none'}:${last.id}`;
  if (sort.kind === 'amount') {
    const f = AMOUNT_FIELD(m)!;
    return `${last[f.key] ?? 0}:${last.id}`;
  }
  const f = NAME_FIELD(m)!;
  return `${String(last[f.key] ?? '')}:${last.id}`;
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
  // A picker is a read: the standing accounts are made with the project (see `recordSave`), so this
  // used to write five accounts and five audit rows on a GET whenever a project lacked them.
  const project = pid as number;
  const rows = await sql.query<{ id: number; label: string }>(
    "SELECT id, name AS label FROM kahta WHERE project_id=$1 AND kind='P' AND archived_at IS NULL ORDER BY code,id",
    [project],
  );
  return rows;
}

/**
 * The accounts a picker offers: every account of one project, by kind, searched by code or name.
 *
 * `houseAccounts` is still what a document uses when it must land in one of the project's own desks;
 * this is what a form offers when the money can go to *any* party — a settlement paid to a
 * contractor, a wage to a worker, an advance to whoever received it.
 */
async function accountPicker(sql: Sql, user: Actor, q: Row) {
  // An account belongs to a project, so the merged view has no single list to offer.
  const pid = oneProject(
    await scope(sql, user, spec('accounts'), q.project),
    'برای انتخاب حساب، یک پروژه را انتخاب کنید.',
  );
  if (!pid) fail(400, 'برای انتخاب حساب، یک پروژه را انتخاب کنید.');
  const project = pid as number,
    p: unknown[] = [project];
  // The desks, the project's own account and the broker's are made with the project itself, so a
  // project that has never moved money still offers the whole book without this read writing to it.
  // The project is the one thing a picker never crosses: an account of another site is not a choice,
  // however it is asked for.
  const where = ['k.project_id=$1', 'k.archived_at IS NULL'];
  // The selected row is what the form already holds, so it is answered even when the search or the
  // kind would hide it — but only it: the form asked what its choice is called, not for a list. The
  // id is still read inside the project, so a guessed id from another site names nothing.
  const selected = typeof q.selected === 'string' && /^\d+$/.test(q.selected) ? Number(q.selected) : null;
  if (selected !== null) where.push(`k.id=${bind(p, selected)}`);
  else {
    if (typeof q.kind === 'string' && /^[SMPCVUXH]$/.test(q.kind)) where.push(`k.kind=${bind(p, q.kind)}`);
    if (typeof q.exclude === 'string' && /^\d+$/.test(q.exclude))
      where.push(`k.id<>${bind(p, Number(q.exclude))}`);
    const term = searchTerm(q.q);
    if (term) where.push(`(k.name ILIKE ${bind(p, `%${term}%`)} OR k.code ILIKE ${bind(p, `%${term}%`)})`);
  }
  const rows = await sql.query(
    `SELECT k.id, k.code, k.kind, k.name,
            COALESCE(SUM(l.credit-l.debit) FILTER (WHERE l.currency='AFN'),0)::text AS afn,
            COALESCE(SUM(l.credit-l.debit) FILTER (WHERE l.currency='USD'),0)::text AS usd
       FROM kahta k LEFT JOIN ledger l ON l.project_id=k.project_id AND l.account_id=k.id
      WHERE ${where.join(' AND ')}
      GROUP BY k.id, k.code, k.kind, k.name
      ORDER BY k.code
      LIMIT 50`,
    p,
  );
  return rows.map((r) => ({
    ...r,
    label: `${r.code} · ${r.name}`,
    hint: accountKinds.find(([k]) => k === r.kind)?.[1] ?? '',
  }));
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
  const sort = parseSort(m, q.sort);
  // The count describes the filter, not the page: the cursor is added to copies below so the count
  // is built from the conditions and arguments as they stood before it.
  const countedConditions = conditions.slice(),
    countedArgs = p.slice();
  if (q.before) addCursor(m, q.before, conditions, p, sort);
  const size = limit(q.limit, 25, max),
    order = recordOrder(m, sort);
  const page = `SELECT ${aliases(m)} FROM ${m.table} t WHERE ${conditions.join(' AND ')} ORDER BY ${order} LIMIT ${bind(p, size + 1)}`;
  const statement = page;
  const wants = withTotals && Object.hasOwn(totalled, m.table);
  // The page, the totals and the count describe the same filter but none needs another's result, so
  // all three are in flight together instead of the count waiting for the page it describes. The
  // count is built from the filter before the cursor was added to it (`p` is copied further down),
  // the same way a standalone count did.
  const counted = sql.query<{ total: number }>(
    `SELECT COUNT(*)::integer AS total FROM ${m.table} t WHERE ${countedConditions.join(' AND ')}`,
    countedArgs,
  );
  const [pageRows, totals, [countedRow]] = await Promise.all([
    sql.query(statement, p),
    wants ? recordTotals(sql, m, pid, q, allowed) : Promise.resolve(null),
    counted,
  ]);
  const data = pageRows.slice(0, size),
    last = data.at(-1);
  const result: { rows: Row[]; next: string | number | null; total?: number } = {
    rows: data,
    next: pageRows.length > size && last ? nextToken(m, sort, last) : null,
  };
  // The pager used to be able to say only «rows on this page» and «is there a next one», so a reader
  // who wanted page seven of nine had to press «next» six times with no idea how far the end was. A
  // cursor list cannot know that from the rows it has, so the filter is counted once here — the same
  // conditions, the same parameters, no cursor — and the count travels with the page.
  result.total = countedRow?.total ?? 0;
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
  // A document's money lands in an account of the project. That used to be one of the three desks
  // the project owns; now it can be any party — the worker paid, the machine hired, the sarafi — so
  // the picker searches the whole book, by code or by name, filtered by kind when the form asks.
  if (key === 'accounts') return accountPicker(sql, user, q);
  if (!['contracts', 'machinery', 'categories', 'sarafi', 'employees'].includes(key))
    fail(404, 'فهرست در دسترس نیست.');
  const m = spec(key);
  // Reading the funder list is how a receipt, an exchange or a revenue names the house it was paid
  // through, so anyone allowed to write those forms has to be able to pick from it. Managing the
  // record itself — creating, editing, archiving — stays with the writers as well.
  if (key === 'sarafi' && !canWrite(user.role)) fail(403, 'دسترسی شما فقط برای مشاهده است.');
  const p: unknown[] = [];
  const where = ['t.archived_at IS NULL'];
  if (!m.scope) where.push(`t.project_id=${bind(p, await projectAccess(sql, user, q.project))}`);
  // The words a picker shows are the words the office recognises: a contract is its number and title,
  // a worker his name and post (two men can share a name), a machine its name and plate.
  const label =
    key === 'contracts'
      ? "concat(t.doc_no, ' · ', t.title)"
      : key === 'employees'
        ? "concat(t.name, CASE WHEN t.position IS NULL THEN '' ELSE ' · ' || t.position END)"
        : key === 'machinery'
          ? // A machine is named by its type and then its name («تراکتور · کابل-۱»), the same
            // order and the same separator the reference label uses, so the picker and the saved row
            // agree word for word.
            machineLabel('t')
          : key === 'sarafi'
            ? // A funder is named by its code, its name and how to reach it: the pipe shows both so a
              // picker reads like the register, and the search below covers every column.
              "concat(COALESCE(NULLIF(t.code,''), ''), CASE WHEN t.code IS NULL OR t.code='' THEN '' ELSE ' · ' END, t.name)"
            : 't.name';
  const term = searchTerm(q.q);
  if (term)
    where.push(
      key === 'sarafi'
        ? `(coalesce(t.code,'') || chr(31) || coalesce(t.name,'') || chr(31) || coalesce(t.contact,'') || chr(31) || coalesce(t.phone,'') || chr(31) || coalesce(t.identity_no,'') || chr(31) || coalesce(t.address,'') || chr(31) || coalesce(t.email,'')) ILIKE ${bind(p, term)}`
        : `${label} ILIKE ${bind(p, term)}`,
    );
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
/** The next number of a project's own series (`doc_no`, the settlement code), claimed in one call. */
export async function nextCounter(sql: Sql, pid: number, key: string, explicit?: bigint) {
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
  // A funder's code is the project's own series now (`sarafi` counter), like `doc_no` of any other
  // document: the list is one project's, so its numbering is too.
  if (m.counter === 'code' && m.table === 'sarafi') {
    if (pid === null) return null;
    const supplied = data.code;
    if (supplied) return { field: 'code', value: String(supplied) };
    const [row] = await sql.query('SELECT value FROM counters WHERE project_id=$1 AND namespace=$2', [
      pid,
      'sarafi',
    ]);
    return { field: 'code', value: `T${Number(row?.value ?? 0) + 1}` };
  }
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
  if (!manual) return prefix + (await nextCounter(sql, pid, key));
  const normalized = digits(manual);
  const n = prefix && !normalized.startsWith(prefix) ? '' : normalized.slice(prefix.length);
  if (/^[0-9]{1,15}$/.test(n) && BigInt(n) > 0n) await nextCounter(sql, pid, key, BigInt(n));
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
async function partyAccount(sql: Sql, pid: number, actor: number, name: string, kind = 'S') {
  return ensureParty(sql, pid, actor, name, kind);
}

/**
 * The sarafi's own account on this project — the house the office keeps its money with.
 *
 * The office named one house as the source of its receipts for now; the project card names it, and
 * a bill paid «از دخل صرافی» comes out of that house's account. A project with no house named yet
 * falls back to the first sarafi the workspace has, and only then to the project's own desk, so a
 * bill can always be saved and a balance always read.
 */
export async function sarafiAccountOf(sql: Sql, actor: number, pid: number, named?: number | null) {
  let house = named ? Number(named) : null;
  if (!house) {
    // The funder named on the project's own card, and only this project's funders: a funder of
    // another project is never the fallback.
    const [row] = await sql.query<{ id: number }>(
      `SELECT COALESCE(p.sarafi_id, (SELECT id FROM sarafi WHERE project_id=p.id AND archived_at IS NULL ORDER BY id LIMIT 1)) AS id
       FROM projects p WHERE p.id=$1`,
      [pid],
    );
    house = row?.id ?? null;
  }
  if (!house) return houseAccount(sql, pid, 'center');
  return sarafiAccount(sql, actor, pid, house);
}

/** What a bill's category is called — the two categories that need a sheet are decided by its name. */
async function categoryName(sql: Sql, categoryId: unknown, pid: number): Promise<string> {
  if (!categoryId) return '';
  const [row] = await sql.query<{ name: string }>(
    'SELECT name FROM categories WHERE id=$1 AND project_id=$2',
    [Number(categoryId), pid],
  );
  return row?.name ?? '';
}

/** The buyer's own account when one is named, the project's desk when the income came in cash. */
async function partyOrHouse(sql: Sql, pid: number, account: number | null) {
  if (account) return account;
  return houseAccount(sql, pid, 'center');
}
async function checkReferences(sql: Sql, m: Module, data: Row, previous: Row | null, pid: number | null) {
  // Each reference is an independent lookup, so a form with four pickers checks them side by side
  // instead of waiting for four round trips before it can save.
  const checks = m.fields
    .filter((f) => f.type === 'ref' && !f.derived)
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
  if (!Array.isArray(raw) || raw.length > 100) return fail(400, 'فهرست ماشینری معتبر نیست.');
  const before = await sql.query(
    'SELECT * FROM contract_machines WHERE contract_id=$1 ORDER BY machine_id',
    [cid],
  );
  const saved = new Map(before.map((x) => [x.machine_id, x]));
  const ids = new Set<number>();
  const lines = (raw as unknown[]).map((item) => {
    const row = obj(item),
      mid = id(row.machine_id, 'ماشینری');
    if (ids.has(mid)) fail(400, 'ماشینری تکراری است.');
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
    if (!machine && !old) fail(400, 'ماشینری به این پروژه تعلق ندارد.');
    const start = row.start_date ? checkedDate(row.start_date) : null,
      end = row.end_date ? checkedDate(row.end_date) : null;
    if (start && end && end < start) fail(400, 'تاریخ ختم کرایه نمی‌تواند پیش از آغازش باشد.');
    // A contract line is let by the month or by the day. The machinery card carries one monthly hire
    // and no rental type any more, so a line's own `rental_type` (a caller or an old sheet) wins
    // first, then the type the machine was saved with, and a new line is monthly: the hire the
    // office agreed for a month. A daily line prices the hire by the month's days (below).
    const asked = row.rental_type === 'daily' || row.rental_type === 'monthly' ? row.rental_type : null;
    const rental = (asked ?? old?.rental_type ?? machine!.rental_type ?? 'monthly') as 'daily' | 'monthly';
    // The hire is one figure for a month, so that is what a monthly line reads. A contract line hired
    // by the day is the same money by the day — the month's hire over a 30-day month — because the
    // machine's card no longer carries a second, daily price. A line that already holds its own rate
    // keeps it: the price agreed when the line was written never moves with the card.
    const rate = old
      ? old.rate
      : rental === 'monthly'
        ? machine!.monthly_rate
        : machine!.daily_rate || roundDiv(BigInt(String(machine!.monthly_rate ?? 0)), 30n).toString();
    return { mid, start, end, rental, rate: rate == null ? null : String(rate), calendar };
  });
  // The hire of a line is its own window (see `shared/hire.ts`): the attendance grid that once
  // decide a daily hire's days is gone, so the contract's dates are the count.
  const values: unknown[] = [];
  const tuples = windows.map((w) => {
    // A mark outside a line's own window is another line's business: two contracts can hire the same
    // machine in different months.
    const hire = hireTotals(w, []);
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
      saved.get(w.mid)?.currency ?? machines.get(w.mid)?.currency ?? 'AFN',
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
  // A funder is the project's own party now, and it keeps one account in this project: its detail
  // carries that account and the standing balance per currency — what the card and the printed
  // statement read.
  if (m.table === 'sarafi') {
    row.accounts = await sql.query(
      `SELECT k.id, k.code, k.project_id, p.name AS project_label,
              COALESCE(SUM(l.credit - l.debit) FILTER (WHERE l.currency='AFN'), 0)::text AS afn,
              COALESCE(SUM(l.credit - l.debit) FILTER (WHERE l.currency='USD'), 0)::text AS usd
         FROM kahta k
         LEFT JOIN projects p ON p.id = k.project_id
         LEFT JOIN ledger l ON l.account_id = k.id AND l.project_id = k.project_id
        WHERE k.project_id = $2 AND k.owner_type = 'sarafi' AND k.owner_id = $1 AND k.archived_at IS NULL
        GROUP BY k.id, k.code, k.project_id, p.name
        ORDER BY k.code`,
      [rid, pid],
    );
    // The funder's own balance in this project: the one account added per currency.
    row.afn = row.accounts.reduce((sum: bigint, a: Row) => sum + BigInt(a.afn ?? 0), 0n).toString();
    row.usd = row.accounts.reduce((sum: bigint, a: Row) => sum + BigInt(a.usd ?? 0), 0n).toString();
  }
  if (m.table === 'contracts')
    row.machines = await sql.query(
      `SELECT a.*, ${machineLabel('m')} AS machine_label
         FROM contract_machines a JOIN machinery m ON m.id=a.machine_id WHERE a.contract_id=$1 AND a.project_id=$2 ORDER BY m.name,m.id`,
      [rid, pid],
    );
  // The scans of a bill travel with its detail, so the card, the printed sheet and the edit form all
  // read one list. A bill saved before the scan table existed already had its single attachment
  // copied into it by migration 024.
  if (m.table === 'expenses' && pid !== null) row.scans = await scansOf(sql, pid, rid);
  return row;
}

/**
 * Which piece of the app each section is the account of, and which series its account uses. A
 * contract, a party and the house desks are found by name; these two are linked through AUTO_OWNER.
 */
const AUTO_OWNER: Record<string, { type: OwnerKind; field: string }> = {
  machinery: { type: 'machine', field: 'account_id' },
};

/** The account a saved document moved money in, and the rows it posted to the ledger. */
export async function postMovements(
  sql: Sql,
  user: Actor,
  key: string,
  row: Row,
  pid: number | null,
  calendar: Calendar = 'gregorian',
) {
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
    // A funder's own account answers the paper question «چه مقدار از تمویل‌کننده حصول شد؟»: every
    // receipt is money that funder paid out, so it is a credit in that account — and under the
    // office's one sign rule (money leaving an account is positive) the funder's balance rises by
    // the amount while the receiver's falls. A receipt saved earlier under the retired «عواید»
    // source never touched a funder's balance, and this keeps that reading for it.
    //
    // When the receipt carries a currency equivalent (the sarafi booked 1,000 USD for the 60,000 AFN
    // it handed over), the funder's account is credited with **that equivalent in its own currency**
    // — the funder's book — while the receipt's own currency and amount stay what was actually
    // received and spent in the project. Crediting the funder's account twice (once in the receipt's
    // currency and once in the equivalent) was one payment booked as two.
    const hasEquivalent =
      row.equivalent_amount && row.equivalent_currency && row.equivalent_currency !== row.currency;
    if (row.source_kind === 'funder' && row.sarafi_id) {
      const sarafi = await sarafiAccount(sql, user.id, pid, row.sarafi_id);
      rows.push({
        project: pid,
        account: sarafi,
        date: row.entry_date,
        source: 'receipt',
        sourceId,
        docNo: row.doc_no,
        description: `رسید پول از تمویل‌کننده — ${row.description ?? ''}`.trim(),
        credit: hasEquivalent ? row.equivalent_amount : row.amount,
        currency: hasEquivalent ? row.equivalent_currency : row.currency,
        actor: user.id,
      });
    }
    if (hasEquivalent && row.source_kind !== 'funder')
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
  if (key === 'expenses' && row.account_id) {
    // A bill is always paid out of the project's own book: «پرداخت از» is gone, and a funder's
    // account is never credited with a bill. A row saved earlier under the retired `income_side`
    // «دخل تمویل‌کننده» still reads its own account, so nothing already booked changes.
    const paidFrom =
      row.income_side === 'sarafi' ? await sarafiAccountOf(sql, user.id, pid) : row.account_id;
    const rows: Movement[] = [
      {
        project: pid,
        account: paidFrom,
        date: row.entry_date,
        source: 'expense',
        sourceId,
        docNo: row.doc_no,
        description: row.description,
        credit: row.amount,
        currency: row.currency,
        approval: row.approval_status,
        actor: user.id,
      },
    ];
    // The receiver may be a party of the book: the bill then settles into that party's account as
    // money it received, so its statement says what was paid and when.
    if (row.payee_account && Number(row.payee_account) !== Number(paidFrom))
      rows.push({
        project: pid,
        account: row.payee_account,
        date: row.entry_date,
        source: 'expense',
        sourceId,
        docNo: row.doc_no,
        description: `دریافتی از بل ${row.doc_no ?? ''} — ${row.receiver ?? ''}`.trim(),
        debit: row.amount,
        currency: row.currency,
        approval: row.approval_status,
        actor: user.id,
      });
    // A second amount in another currency is the bill reckoned in the other currency: the same
    // document writes the opposite side of that amount, exactly as a receipt does.
    if (row.equivalent_amount && row.equivalent_currency && row.equivalent_currency !== row.currency)
      rows.push({
        project: pid,
        account: paidFrom,
        date: row.entry_date,
        source: 'expense',
        sourceId,
        docNo: row.doc_no,
        description: `معادل ارزی بل (${row.equivalent_currency})`,
        debit: row.equivalent_amount,
        currency: row.equivalent_currency,
        approval: row.approval_status,
        actor: user.id,
      });
    await repost(sql, pid, 'expense', sourceId, rows);
  }
  if (key === 'credits') {
    // اجراأت: a credit raises what the project owes the party (a credit row in its account), and the
    // payment against it lowers the same balance. The project's own account carries the mirror, so
    // the cost is on the project as well as the debt on the party.
    const projectAccount = await projectAccountOf(sql, user.id, pid);
    const party = row.kind === 'payment' ? row.amount : 0;
    const owed = row.kind === 'credit' ? row.amount : 0;
    await repost(sql, pid, 'credit', sourceId, [
      {
        project: pid,
        account: row.account_id,
        date: row.entry_date,
        source: 'credit',
        sourceId,
        docNo: row.doc_no,
        description: row.description,
        credit: owed,
        debit: party,
        currency: row.currency,
        actor: user.id,
      },
      {
        project: pid,
        account: projectAccount,
        date: row.entry_date,
        source: 'credit',
        sourceId,
        docNo: row.doc_no,
        description: `${row.kind === 'credit' ? 'اجرا / جمع' : 'تادیه'} — ${row.party_name}`,
        debit: owed,
        credit: party,
        currency: row.currency,
        actor: user.id,
      },
    ]);
  }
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
  if (key === 'payroll') {
    // A wage leaves the project and belongs to the party it was paid to. The party's account gains
    // it as money received (a debit: the office now owes it, or has settled it), and the project's
    // own account pays it out — the same pair every other document writes, so the wage appears on
    // the worker's card, on the machine's card and in the project's balance, from one save.
    const projectAccount = await projectAccountOf(sql, user.id, pid);
    await repost(sql, pid, 'payroll', sourceId, [
      {
        project: pid,
        account: row.party_account,
        date: monthEnd(row.pay_month, calendar),
        source: 'payroll',
        sourceId,
        description: `معاش ${row.pay_month} — ${row.party_name}`,
        debit: row.net,
        currency: row.currency,
        actor: user.id,
      },
      {
        project: pid,
        account: projectAccount,
        date: monthEnd(row.pay_month, calendar),
        source: 'payroll',
        sourceId,
        description: `پرداخت معاش ${row.pay_month} — ${row.party_name}`,
        credit: row.net,
        currency: row.currency,
        actor: user.id,
      },
    ]);
  }
  if (key === 'revenue') {
    // What the income does depends on how it reached the office:
    //   * handed to the sarafi — the sarafi now holds it for the office, so it is a debit of the
    //     sarafi's account (the house owes the project that money);
    //   * cash — it is money in the project's own account;
    //   * credit — nobody has paid yet, so the buyer's account is charged and the project's income
    //     is only a promise; nothing is debited until the money arrives.
    const rows: Movement[] = [];
    const buyer = row.customer_account ? Number(row.customer_account) : null;
    if (buyer)
      rows.push({
        project: pid,
        account: buyer,
        date: row.entry_date,
        source: 'revenue',
        sourceId,
        docNo: row.doc_no,
        description: `عواید — ${row.title ?? row.description ?? ''}`.trim(),
        // The buyer owes the income: money they still hold against the office's work.
        credit: row.amount,
        currency: row.currency,
        actor: user.id,
      });
    if (row.delivery === 'sarafi')
      rows.push({
        project: pid,
        account: await sarafiAccountOf(sql, user.id, pid, row.sarafi_id ?? null),
        date: row.entry_date,
        source: 'revenue',
        sourceId,
        docNo: row.doc_no,
        description: row.description,
        debit: row.amount,
        currency: row.currency,
        actor: user.id,
      });
    else if (row.delivery === 'cash')
      rows.push({
        project: pid,
        account: await partyOrHouse(sql, pid, buyer),
        date: row.entry_date,
        source: 'revenue',
        sourceId,
        docNo: row.doc_no,
        description: row.description,
        debit: row.amount,
        currency: row.currency,
        actor: user.id,
      });
    await repost(sql, pid, 'revenue', sourceId, rows);
  }
}
/**
 * The day a month's wage is dated: the last day of that office month.
 *
 * A slip names a month, not a day, and the ledger is a book of days. The end of the month is the
 * day the wage became due, so the account's running balance reads «paid by the end of the month» and
 * a worker's card in December shows November's wage below November's movements rather than above
 * them.
 */
function monthEnd(key: string, calendar: Calendar) {
  const month = officeMonth(key, calendar);
  return month.end;
}

/** The sections whose rows post to the ledger. */
const POSTS = new Set(['receipts', 'expenses', 'advances', 'revenue', 'exchange', 'payroll', 'credits']);

/**
 * The sections whose record carries its party's opening balance.
 *
 * A party is registered once and the balance it starts with is part of who it is: the worker's file,
 * the machine's card, the contract's party, the sarafi's card and an account of the book itself all
 * offer the two boxes. The row they belong to is the *account*, so the posting is the account's, and
 * the document that names it only says how much it starts at.
 */
const OPENING = new Set(['employees', 'machinery', 'contracts', 'sarafi', 'accounts']);

/**
 * The opening balance of a party, written as the first row of its account.
 *
 * It is a movement with no document behind it (`source='opening'`), dated the day the party was
 * registered — so every statement opens with it, the running balance includes it, and the two
 * currencies are kept apart exactly as the rest of the book keeps them. Saving the form again
 * rewrites the same row instead of adding a second one, which is what «editable later» means.
 */
export async function postOpening(sql: Sql, user: Actor, key: string, row: Row, pid: number) {
  // The account this opening balance belongs to. A worker's, a machine's and a contract's own row
  // already names it (`account_id`); a funder's is the house's account on this project, and a row of
  // «حساب‌ها» *is* the account itself. The funder and the account book carry the two boxes too, and
  // both used to stop here at an empty `account_id`, so their opening balances never reached the
  // ledger while the form promised they would.
  const accountId =
    key === 'sarafi'
      ? await sarafiAccountOf(sql, user.id, pid, Number(row.id))
      : key === 'accounts'
        ? Number(row.id)
        : Number(row.account_id ?? 0);
  if (!accountId) return;
  // A funder's account is owned by the funder's card: its opening balance is posted from there, and
  // an edit of the same row through «حساب‌ها» must not rewrite (and empty) the funder's opening.
  if (key === 'accounts' && row.owner_type === 'sarafi') return;
  // A contract's opening balance belongs to the party it was signed with; an employee's and a
  // machine's to their own account; a sarafi's to the house's account on this project.
  const account = accountId;
  // A party's file asks for **one signed figure** — «خارج + / داخل −» — read by the office's one sign
  // rule: + means money left this party's account, − means money arrived in it. Where the form still offers the two-currency pair (an account in the
  // book, a sarafi's holding) that pair is the input instead. Both are read here, so a row saved
  // either way posts exactly one opening balance per currency.
  const signed = BigInt(String(row.opening_side ?? 0));
  const amounts: [bigint, 'AFN' | 'USD'][] =
    signed !== 0n
      ? [[signed < 0n ? -signed : signed, 'AFN']]
      : [
          [BigInt(String(row.opening_afn ?? 0)), 'AFN'],
          [BigInt(String(row.opening_usd ?? 0)), 'USD'],
        ];
  const [projectAccount] = await Promise.all([projectAccountOf(sql, user.id, pid)]);
  // The day the balance belongs to: the day the registered row names (a hire date, a contract's
  // start, a machine's start) or — for a funder or an account of the book — the day the row was
  // written. The row's own `created_at` keeps a re-save from moving an old opening to today.
  const created = row.created_at instanceof Date ? row.created_at.toISOString().slice(0, 10) : null;
  const date =
    (key === 'employees' && row.hire_date) ||
    (key === 'contracts' && row.start_date) ||
    (key === 'machinery' && (row.purchase_date || row.contract_start_date)) ||
    created ||
    new Date().toISOString().slice(0, 10);
  const rows: Movement[] = [];
  for (const [amount, currency] of amounts) {
    if (amount <= 0n) continue;
    // The side decides the direction, read by the office's one sign rule: money leaving the account
    // is positive (a credit in the account's own book), money arriving is negative. The project's
    // own account carries the mirror, so the two books agree to the cent.
    const credit = signed !== 0n ? signed > 0n : false;
    const debit = !credit;
    rows.push({
      project: pid,
      account,
      date: String(date),
      source: 'opening',
      sourceId: accountId,
      description: `بیلانس اولیه (${currency})`,
      ...(debit ? { debit: amount } : { credit: amount }),
      currency,
      actor: user.id,
    });
    if (account !== projectAccount)
      rows.push({
        project: pid,
        account: projectAccount,
        date: String(date),
        source: 'opening',
        sourceId: accountId,
        description: `بیلانس اولیهٔ طرف (${currency})`,
        ...(debit ? { credit: amount } : { debit: amount }),
        currency,
        actor: user.id,
      });
  }
  await repost(sql, pid, 'opening', accountId, rows);
}

/**
 * The row of the party's own file that a saved slip was written from.
 *
 * A slip keeps the party's *account* and the name it was paid under; the file is found again from the
 * account, in the section that kind of party belongs to. It is what a patch that changes only the days
 * needs, and what the page hands the form so its picker shows the party already chosen.
 */
async function payrollPartyRow(sql: Sql, slip: Row): Promise<number | null> {
  // A worker is on the staff file; a machine and a rented vehicle are both rows of `machinery`.
  const table = slip.party_type === 'employee' ? 'employees' : 'machinery';
  const [row] = await sql.query<{ id: number }>(
    `SELECT id FROM ${table} WHERE project_id=$1 AND account_id=$2 AND archived_at IS NULL ORDER BY id LIMIT 1`,
    [Number(slip.project_id), Number(slip.party_account)],
  );
  return row?.id ?? null;
}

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
  if (key === 'company' && !recordId) fail(405, 'ثبت مستقیم در این بخش مجاز نیست.');
  // «حساب‌ها» is written by the documents, never by hand: the party is made by the contract, the
  // advance or the wage that names it, and the account page only explains what those wrote. A typed
  // account would stand beside the real one with half the balance in each. Editing is the one thing
  // this page still allows — a phone number, a note — because that is the party's own information
  // and not its money.
  // «حساب‌ها» used to refuse a hand-typed row outright. It is now the book the receipt form's inline
  // «quick account» writes into as well (a party with no account gets one on the spot), so the
  // generic save is allowed for it like every other section — the ledger still decides what moves.
  if (key === 'settlement_sheets') fail(405, 'تصفیه‌حساب از مسیر خودش ثبت می‌شود.');
  const save = async (sql: Sql, envelope: Row = obj(raw)) => {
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
      // `mirror` below). Keeping it out of the row also keeps it out of the UPDATE. A derived box is
      // skipped for the same reason from the other side: its value does not live in a column of this
      // table — the wage form's picker names a row of the party's own file.
      if (f.retired || f.derived) continue;
      data[f.key] = Object.hasOwn(input, f.key)
        ? readField(f, input[f.key])
        : before
          ? before[f.key]
          : readField(f, f.initial ?? null);
    }
    // The two opening-balance boxes are money, not optional text: an empty box is «nothing yet», which
    // is a zero and never a NULL in a column that a balance is summed from.
    // (The same for the other money columns a form offers but does not require — a machine's contract
    // total, a commission, a daily wage.)
    for (const f of [
      'opening_afn',
      'opening_usd',
      'opening_side',
      'contract_total',
      'daily_wage',
      'hire_months',
    ])
      if (f in data && data[f] == null) data[f] = '0';
    // The hire is at least one month: a machine is not let for none, and the column says so.
    if ('hire_months' in data && data.hire_months === '0') data.hire_months = '1';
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
      // «نوع طرف قرارداد» left the form: a side is its name. A new contract is a contractor's one;
      // an existing contract keeps the kind it was written with (a buyer's contract stays a buyer's),
      // so nothing already booked changes book.
      data.party_type = before?.party_type ?? data.party_type ?? 'kahta';
      if (!['customer', 'kahta'].includes(String(data.party_type))) data.party_type = 'kahta';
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
      const named = await ensureParty(sql, pid!, user.id, String(data.party_name), 'C');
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
    // The end date is chosen at settlement time (see «تصفیه‌حساب»), so a contract saves with its
    // start date alone: no start/end span is checked for it here.
    if (data.start_date && data.end_date && key !== 'contracts') span(data.start_date, data.end_date);
    if (m.counter === 'doc_no' && (!before || data.doc_no !== before.doc_no))
      data.doc_no = await allocate(sql, pid!, key, data.doc_no);
    // The funder's code is the project's own series: a new funder with no code typed gets the next
    // `T…` from this project's `sarafi` counter, and a code the office did type is kept as written
    // (trimmed) so an older list's codes are never renumbered.
    if (key === 'sarafi') {
      const supplied = data.code ? text(data.code, 60, 'کد') : null;
      if (supplied) data.code = supplied;
      else if (!before || !before.code) data.code = await allocate(sql, pid!, 'sarafi', null, 'T');
    }
    if (key === 'receipts') {
      // Money always lands in an account. When the office picked one the receipt keeps it; otherwise
      // it lands in the centre's own account, so a receipt is never an orphan amount.
      positive(data.amount, 'مبلغ رسید');
      // «گیرنده» is the account that receives the money — picked from the book, or created on the
      // spot (the form creates it inline and sends its id) — or a free-typed name when the office
      // picks no account, in which case the money lands in the project's own account (the old
      // «حساب (دخل مرکزی / ساحوی / داخلی)» box is gone). An account id in `account_id` wins; a name
      // that matches an account of the project adopts it.
      data.receiver = text(data.receiver, 180, 'گیرنده');
      if (data.account_id) {
        // The account the office picked is the receiver; a receipt saved with no name for it takes
        // the account's own name, so the list and the printed sheet still say who received the money.
        const [chosen] = await sql.query<{ id: number; name: string }>(
          'SELECT id,name FROM kahta WHERE id=$1 AND project_id=$2 AND archived_at IS NULL',
          [data.account_id, pid],
        );
        if (!chosen) fail(400, 'حساب گیرنده در این پروژه معتبر نیست.');
        data.account_id = chosen.id;
        if (!data.receiver) data.receiver = String(chosen.name).slice(0, 180);
      } else {
        // With no account picked the name is free text: the money simply enters the project's own
        // account and the manager spends it from «مصارف». A name that already is an account of this
        // project is adopted instead, so the same party is not booked twice.
        const named = String(data.receiver ?? '').trim();
        if (!named) fail(400, 'گیرنده را وارد کنید.');
        const [found] = await sql.query<{ id: number }>(
          'SELECT id FROM kahta WHERE project_id=$1 AND name=$2 AND archived_at IS NULL ORDER BY id LIMIT 1',
          [pid, named],
        );
        data.account_id = found?.id ?? (await projectAccountOf(sql, user.id, pid!));
      }
      // Where the money reached the office: the site or the centre. The box is retired from the
      // form, so a *new* receipt takes the reading every earlier receipt had — «ساحه» — while a
      // receipt saved earlier keeps the side it was booked with when it is edited: the settlement
      // sheet splits what a party received by this column, and a re-save must not move money from
      // the centre to the site.
      if (!before) data.side = 'site';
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
      // Every receipt is money a funder put in — the «عواید» source is retired from the form for now
      // — so a *new* receipt is a funder's: the money leaves that funder's account (positive there)
      // and lands in the account picked as «حساب گیرنده» (negative there). A row that was saved
      // earlier under «عواید» keeps its own source, kind and invoice number when it is edited: the
      // three columns are retired, so a save never writes over them, and the ledger row the receipt
      // posted is rebuilt from what the document says.
      if (!before) {
        data.source_kind = 'funder';
        data.revenue_kind = null;
        data.invoice_no = null;
      }
    }
    if (key === 'exchange') {
      positive(data.from_amount, 'مبلغ داده‌شده');
      positive(data.to_amount, 'مبلغ گرفته‌شده');
      if (data.from_currency === data.to_currency) fail(400, 'دو واحد پولی معامله باید متفاوت باشند.');
    }
    if (['expenses', 'revenue', 'advances'].includes(key)) positive(data.amount, 'مبلغ');
    if (key === 'expenses') {
      // A *new* bill waits for review. An *edit* of an approved bill used to be thrown back into
      // «در انتظار» on every save — even for a corrected typo, which pulled an already-approved
      // expense out of every report and the ledger without anyone asking. The edit keeps the
      // review it had, exactly as long as the money it moves is the same money; changing the
      // amount, the currency or the equivalent asks for a fresh review and clears the old one.
      if (!before)
        Object.assign(data, {
          approval_status: 'pending',
          reviewed_by: null,
          reviewed_at: null,
          approval_note: null,
        });
      // A bill is paid out of the project's own book and to somebody: «پرداخت از» is gone, and no
      // bill moves a funder's account.
      //
      //   * The account the money is credited out of is the project's own — the project account
      //     itself, unless the office named one of the project's desks («دفتر مرکزی»، «دفتر ساحه»),
      //     which the import and the printed sheets still do. A funder's account is never one.
      //   * «گیرنده» is either a free-typed name (a shop, a driver) or a party that already holds an
      //     account — and then the bill settles into that party's statement.
      // «پرداخت از» is retired: a new bill is paid from the project's own book. A bill saved earlier
      // under «دخل تمویل‌کننده» keeps that reading when it is edited — the column is frozen, so the
      // save never rewrites the drawer its ledger row was posted from.
      if (!before) data.income_side = 'project';
      // The account picker («حساب پرداخت‌کننده (اختیاری)») is retired from the bill's form, so the
      // generic loop above does not carry `account_id` — but an importer, an older client or a
      // spreadsheet may still name the desk the money left, and the ledger must post to that desk.
      // Read it from the request when it is there; otherwise the project's own account pays.
      const pickedDesk = input.account_id ?? data.account_id ?? before?.account_id;
      const named = pickedDesk == null || pickedDesk === '' ? null : Number(pickedDesk);
      let desk = named;
      if (named) {
        const [found] = await sql.query<{ owner_type: string | null }>(
          'SELECT owner_type FROM kahta WHERE id=$1 AND project_id=$2',
          [named, pid],
        );
        if (!found || found.owner_type === 'sarafi') desk = null;
      }
      data.account_id = desk ?? (await projectAccountOf(sql, user.id, pid!));
      if (before) {
        const moneySame =
          String(before.amount ?? '0') === String(data.amount ?? '0') &&
          String(before.currency ?? 'AFN') === String(data.currency ?? 'AFN') &&
          String(before.equivalent_amount ?? '') === String(data.equivalent_amount ?? '') &&
          String(before.equivalent_currency ?? '') === String(data.equivalent_currency ?? '');
        Object.assign(
          data,
          moneySame
            ? {
                approval_status: before.approval_status ?? 'pending',
                reviewed_by: before.reviewed_by ?? null,
                reviewed_at: before.reviewed_at ?? null,
                approval_note: before.approval_note ?? null,
              }
            : { approval_status: 'pending', reviewed_by: null, reviewed_at: null, approval_note: null },
        );
      }
      // «گیرنده» is either a free-typed name (a shop that holds no account of the book) or a party of
      // the project that already has one — and then the bill settles into that party's statement. An
      // account picked in the box wins; a name that already is an account of this project is adopted,
      // the same rule a receipt keeps, so the shop that received the money is the shop whose card
      // shows it. A name nobody has an account for stays a name on the paper: the office did not ask
      // for a new account on every bill.
      let payeeAccount = data.payee_account ? Number(data.payee_account) : null;
      if (payeeAccount) {
        const [found] = await sql.query('SELECT name FROM kahta WHERE id=$1 AND project_id=$2', [
          payeeAccount,
          pid,
        ]);
        if (!found) fail(400, 'حساب گیرنده در این پروژه معتبر نیست.');
        data.payee_account = payeeAccount;
        data.receiver = String(data.receiver || found.name).slice(0, 180);
      } else {
        const named = String(data.receiver ?? '').trim();
        if (named) {
          const [found] = await sql.query<{ id: number }>(
            'SELECT id FROM kahta WHERE project_id=$1 AND name=$2 AND archived_at IS NULL ORDER BY id LIMIT 1',
            [pid, named],
          );
          payeeAccount = found?.id ?? null;
        }
        data.payee_account = payeeAccount && payeeAccount !== Number(data.account_id) ? payeeAccount : null;
      }
      // A new bill is «ساحوی» (its default); an older bill keeps the drawer it was booked with, so an
      // edit never moves its money from the centre to the site in the settlement split.
      if (!before) data.pay_side = 'site';
      data.receiver = text(data.receiver, 180, 'گیرنده');
      data.via = text(data.via, 180, 'بدست / از طریق');
      data.bill_no = text(data.bill_no, 120, 'نمبر بل');
      positive(data.amount, 'مبلغ');
      // The same rule a receipt keeps: an equivalent in the bill's own currency would be the same
      // money twice in the same account.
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
      if (data.equivalent_amount != null && data.equivalent_currency === data.currency)
        fail(400, 'واحد پولی معادل باید با واحد پولی خود بل متفاوت باشد.');
      // A wage and a hire used to be billed from this form against a scanned attendance sheet. They
      // are written on «معاشات و کرایه ماشین‌ها» now, where the party is picked from the file and the
      // money is computed from the month — so a bill in those two categories asks for no sheet and no
      // month, and what is left of that rule is where the money lands.
      const category = await categoryName(sql, data.category_id, pid!);
      const needsSheet = ['معاشات', 'کرایه وسایط'].includes(category);
      // A wage and a hire are paid *to a party of the project*: «معاشات» settles into the worker's own
      // `S…` account and «کرایه وسایط» into the machine's `M…`, whether or not the receiver's account
      // was picked — the name is the same name the party's file carries. Adopting it here is what
      // makes the employee page's wage land on the employee's statement.
      if (needsSheet && !data.payee_account && data.receiver) {
        const kind = category === 'کرایه وسایط' ? 'M' : 'S';
        const [house] = await sql.query<{ id: number }>(
          'SELECT id FROM kahta WHERE project_id=$1 AND kind=$2 AND name=$3 AND archived_at IS NULL ORDER BY id LIMIT 1',
          [pid, kind, String(data.receiver)],
        );
        data.payee_account =
          house?.id ?? (await partyAccount(sql, pid!, user.id, String(data.receiver), kind));
      }
    }
    if (key === 'credits') {
      data.party_name = text(data.party_name, 180, 'نام طرف');
      if (!data.party_name) fail(400, 'نام طرف را وارد کنید.');
      data.side = ['center', 'site'].includes(String(data.side)) ? data.side : 'site';
      data.kind = ['credit', 'payment'].includes(String(data.kind)) ? data.kind : 'credit';
      // A credit may be written as «how much of what, at what price»: the amount is then that
      // product, computed here exactly as a contract's work line is, and stored the same way.
      if (data.kind === 'credit') {
        // The form sends the amount as typed; when it was left empty the product fills it. Both the
        // count and the price are stored in hundredths, so the product is scaled back by 100.
        const typed = String(data.amount ?? '')
          .replace(/[^0-9.-]/g, '')
          .trim();
        const qty = BigInt(String(data.quantity ?? '0')),
          price = BigInt(String(data.unit_price ?? '0'));
        if (!typed && qty > 0n && price > 0n) data.amount = maxAmount(roundDiv(qty * price, 100n));
      }
      positive(data.amount, 'مبلغ اجرا / تادیه');
      // The party is an account of the book, adopted by name if it already has one.
      data.account_id = await partyAccount(sql, pid!, user.id, String(data.party_name), 'C');
    }
    if (key === 'revenue') {
      data.kind = data.kind === 'internal' ? 'internal' : 'invoice';
      data.title = text(data.title, 180, 'عنوان');
      data.invoice_no = text(data.invoice_no, 60, 'نمبر بل عواید');
      // «حساب مشتری / خریدار» and «طرز تسلیمی» are retired from this form for now: a row saved
      // earlier keeps what it said (the columns are frozen), and a new row asks neither — it is
      // delivered to the funder named on it and has no buyer's account. Writing the defaults only for
      // a new row keeps an edit of an old revenue from moving its money out of the buyer's account.
      if (!before) {
        data.delivery = ['sarafi', 'cash', 'credit'].includes(String(data.delivery))
          ? data.delivery
          : 'sarafi';
        data.customer_account = data.customer_account ? Number(data.customer_account) : null;
        if (data.customer_account) {
          const [found] = await sql.query('SELECT id FROM kahta WHERE id=$1 AND project_id=$2', [
            data.customer_account,
            pid,
          ]);
          if (!found) fail(400, 'حساب مشتری در این پروژه معتبر نیست.');
        }
      }
    }
    // A machine and a worker each own exactly one account; the first save makes it. A new record has
    // no id yet, so its insert runs first and the account is linked right after it.
    const owner = AUTO_OWNER[key];
    if (key === 'advances') {
      // An advance is money a person has already received, so it belongs to *their* account — which is
      // exactly what the accounts page shows and what a wage is paid against. The receiver is a party
      // of the project, so they are an account like every other: the account already named in the book
      // is adopted, and a name nobody has an account for yet gets one, in the personnel series.
      data.payee = text(data.payee, 180, 'دریافت‌کننده');
      if (!data.payee) fail(400, 'دریافت‌کننده را وارد کنید.');
      // The receiver's kind picks the series: a worker in the personnel series, the hire broker in
      // the broker's, a supplier in the vendors'. An account that already exists under the name is
      // adopted whatever its series, so the office never ends up with two of the same party.
      const partyKind = String(data.party_kind ?? 'S');
      if (!['S', 'H', 'U', 'C', 'M'].includes(partyKind)) fail(400, 'نوعیت دریافت‌کننده معتبر نیست.');
      data.account_id =
        data.account_id ?? (await partyAccount(sql, pid!, user.id, String(data.payee), partyKind));
    }
    if (key === 'employees') {
      // The person's name is the account's name, and the account is what the money lands in. A wage
      // or an advance may already have opened an `S…` account under this name — the one the office
      // has been paying — so that account is *adopted*, not duplicated: the worker saved here is the
      // same party the money already moves for. Only a name nobody has an account for gets a new one.
      data.name = text(data.name, 180, 'نام کارمند');
      if (!data.name) fail(400, 'نام کارمند را وارد کنید.');
      data.employment ??= 'permanent';
      data.status ??= 'active';
      data.salary ??= '0';
      data.identity_no = text(data.identity_no, 60, 'نمبر تذکره');
      data.father_name = text(data.father_name, 180, 'نام پدر');
      if (data.hire_date) data.hire_date = checkedDate(data.hire_date, 'تاریخ استخدام');
      data.account_id ??= await partyAccount(sql, pid!, user.id, String(data.name), 'S');
    }
    if (key === 'accounts') {
      // The account book is written by hand only when the office adds a party of its own — the broker,
      // a supplier, a customer. The series the code belongs to is the kind's own, so `S` accounts
      // remain the people's and `M` the machines'.
      data.name = text(data.name, 180, 'نام حساب');
      if (!data.name) fail(400, 'نام حساب را وارد کنید.');
      data.kind ??= 'P';
      if (!accountKinds.some(([k]) => k === data.kind)) fail(400, 'نوعیت حساب معتبر نیست.');
      const supplied = data.code ? digits(String(data.code)) : '';
      data.code = await allocate(sql, pid!, `kahta:${data.kind}`, supplied || null, String(data.kind));
      // A code the book already holds is never handed out twice. The desks and the broker's account
      // are made with fixed codes (`P1`–`P3`, `H1`) and claim no counter number, so the counter can
      // still be sitting on one of them; the next free code of the series is taken instead of the
      // save failing on a duplicate the office never typed.
      if (!supplied)
        for (let n = 0; ; n++) {
          const [taken] = await sql.query('SELECT id FROM kahta WHERE project_id=$1 AND code=$2', [
            pid,
            data.code,
          ]);
          if (!taken) break;
          if (n > 50) fail(500, 'کد حساب ساخته نشد.');
          data.code = await allocate(sql, pid!, `kahta:${data.kind}`, null, String(data.kind));
        }
      if (!before) {
        // A hand-made account is a party of the project, not a document: it owns no record behind it.
        data.owner_type = null;
        data.owner_id = null;
      }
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
    if (key === 'payroll') {
      // A slip is one party, one month, one figure. A worker is paid his month's wage for the days he
      // was present; a machine its month's hire for the hours it ran. The party is *chosen from the
      // file* — «کارمندان» for a worker, «ماشینری» for a machine — so the wage lands on the account
      // that file opened and a slip can never invent a person the office does not have.
      data.pay_month = String((data.pay_month ?? before?.pay_month) || '');
      const { days: monthDays } = checkedMonth(data.pay_month, calendar);
      // A slip is normally written for a month the office has already reached, but a future month is
      // NOT refused: the office sometimes opens next month's slip for a day already worked (and a
      // refusal told it nothing about why its save vanished). The month is accepted and the form
      // shows a plain warning beside the box (see `records.futureMonth`), so the clerk sees the typo
      // before it is saved instead of being stopped after.
      data.party_type ??= 'employee';
      if (!['employee', 'machine', 'rented_vehicle'].includes(String(data.party_type)))
        fail(400, 'نوعیت معاش معتبر نیست.');
      // A rented vehicle («موتر های کرایه‌ای») is paid **per day present like an employee**: its card
      // lives in the machinery register and carries one monthly hire, which is divided over the
      // month's days. Only a machine is paid by the hours it ran.
      const isMachine = data.party_type === 'machine';
      // A rented truck's card is picked from «ماشینری» like a machine's, so every sentence and every
      // refusal below names the party by what its slip actually says.
      const partyWord = data.party_type === 'rented_vehicle' ? 'موتر کرایه‌ای' : 'ماشینری';
      const wageForm = data.party_type === 'employee' ? spec('employees') : spec('machinery');
      // The picker names a row of the party's own file — a worker in «کارمندان», a machine in
      // «ماشینری» — and that row is what says the wage, the account and the name.
      // A patch that does not re-pick the party keeps the one the slip was written with: the form sends
      // it every time, and an API caller changing only the days sends nothing.
      const chosen = input.party_id ?? (before ? await payrollPartyRow(sql, before) : null);
      const partyId = chosen == null || chosen === '' ? null : Number(chosen);
      if (!partyId) fail(400, isMachine ? `${partyWord} را انتخاب کنید.` : 'کارمند را انتخاب کنید.');
      // A row of the file — and from it, the party's account, its name and the figure the office
      // agreed. The file is what the office maintains; the slip only says which month and how much of
      // it was worked.
      const [party] = await sql.query<Row>(
        `SELECT t.id, t.account_id, ${data.party_type === 'employee' ? 't.name, t.salary' : machineLabel('t') + ' AS name, t.monthly_rate, t.hire_months, t.currency'}
       FROM ${wageForm.table} t
      WHERE t.id=$1 AND t.project_id=$2 AND t.archived_at IS NULL`,
        [partyId, pid],
      );
      if (!party)
        fail(400, isMachine ? `${partyWord} در این پروژه معتبر نیست.` : 'این کارمند در این پروژه نیست.');
      // A party saved before its account was linked (an import, an old row) is given one now, in the
      // same series the file would have opened: the slip still settles into the party's own account.
      data.party_account =
        party.account_id ??
        (await partyAccount(
          sql,
          pid!,
          user.id,
          String(party.name),
          data.party_type === 'employee' ? 'S' : 'M',
        ));
      data.party_name = String(party.name).slice(0, 180);
      // The slip's currency is the party's own: a machine hired in dollars is paid in dollars, and a
      // worker's wage is in afghanis (his file carries no currency column). The form asks for no
      // currency box, so reading it from the card is what keeps the two ledger rows in the currency
      // the hire was agreed in instead of always posting afghanis.
      data.currency = party.currency === 'USD' ? 'USD' : 'AFN';
      // The agreed figure: a worker's monthly wage, a machine's or a rented truck's monthly hire. It
      // is read from the file, never typed on the slip, so the two can never disagree.
      const wage = BigInt(
        String((data.party_type === 'employee' ? party.salary : party.monthly_rate) ?? 0),
      );
      if (wage <= 0n)
        fail(
          400,
          data.party_type === 'rented_vehicle'
            ? 'برای این موتر کرایه‌ای کرایهٔ ماهانه در کارت آن ثبت نشده است.'
            : isMachine
              ? 'برای این ماشینری کرایهٔ ماهانه در کارت ماشینری ثبت نشده است.'
              : 'برای این کارمند معاش ماهانه در فایل او ثبت نشده است.',
        );
      // What was worked. A count is kept to the hundredth of a unit, like every other decimal figure
      // in the book, and the reader may type it either way («26» or «25.5»).
      const unitsOf = (v: unknown) => {
        const t = String(v ?? '0').trim();
        if (/^-?\d+$/.test(t)) return BigInt(t);
        try {
          return parseFixed(t, 2);
        } catch {
          return fail(400, 'عدد یا تعداد اعشار معتبر نیست.');
        }
      };
      // `data` holds what the form sent — and a money/count field arrives already read into the
      // stored hundredths by `readField` — so the count is taken from there, not from `input`.
      // A slip changed from one party type to another sends no count for the new type (the box it
      // had was hidden), so the figure the other box held is carried over instead of reading zero.
      const countKey = isMachine ? 'hours' : 'days',
        otherKey = isMachine ? 'days' : 'hours';
      if (!data[countKey] && before) data[countKey] = before[countKey] ?? data[otherKey];
      const worked = unitsOf(data[countKey]);
      if (worked <= 0n) fail(400, isMachine ? 'ساعات کارکرد را بنویسید.' : 'روزهای حاضر را بنویسید.');
      // A month cannot hold more days than it has, and a machine cannot run more hours than a month
      // has in it — both are typos the form catches before the money is written.
      if (!isMachine && worked > BigInt(monthDays) * 100n)
        fail(400, 'روزهای حاضر نباید از روزهای ماه بیشتر باشد.');
      const cappedHours = BigInt(monthDays) * 24n * 100n;
      if (isMachine && worked > cappedHours) fail(400, 'ساعات کارکرد از ساعت‌های همین ماه بیشتر است.');
      const gross = isMachine ? hireForHours(wage, worked) : wageForDays(wage, worked, monthDays);
      maxAmount(gross);
      // The slip is the wage and nothing else: the five adjustment boxes the old form offered (base,
      // deduction, tax, addition, top-up) were never filled, so what is paid is what the month came
      // to. The columns stay in the schema for the slips already saved.
      data.gross = gross.toString();
      data.net = gross.toString();
      data.base = '0';
      data.deductions = '0';
      data.additions = '0';
      data.topup = '0';
      data.tax = '0';
      // What the figure was reckoned from, kept on the slip so a printed one still adds up.
      data.wage = wage.toString();
      data.rate = wage.toString();
      data.month_days = monthDays;
      data.standard_hours = isMachine ? STANDARD_HOURS : 0;
      data.basis = isMachine ? 'hourly' : 'monthly';
      if (isMachine) {
        data.hours = worked.toString();
        data.days = '0';
      } else {
        data.days = worked.toString();
        data.hours = '0';
      }
    }
    if (m.attach && envelope.attachment != null)
      data.file_id = await storeFile(sql, envelope.attachment, key === 'company');
    else if (m.attach && envelope.removeAttachment === true) data.file_id = null;
    // One live slip per party per month — whatever the slip calls its party type. A rented truck and a
    // machine are rows of the same register and share one account, so a truck could be paid twice in
    // one month (once as «ماشینری» and once as «موتر کرایه‌ای») — two wages for one hire. The
    // database's own unique error surfaces as a sentence about codes and names, which pointed at
    // nothing the office could see; the slip is found here first and reported as itself.
    // An edit is checked too: moving a slip to a month or a party that already has one is the same
    // duplicate, and the row being edited is not its own duplicate.
    if (key === 'payroll' && data.party_account) {
      const [taken] = await sql.query<{ id: number }>(
        `SELECT id FROM payroll
          WHERE project_id=$1 AND party_account=$2 AND pay_month=$3
            AND archived_at IS NULL AND id<>$4 LIMIT 1`,
        [pid, data.party_account, data.pay_month, recordId ?? 0],
      );
      if (taken) fail(409, 'برای این طرف در این ماه فیش معاش ثبت شده است؛ همان فیش را ویرایش کنید.');
    }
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
        // A document carries its author. The two project-only directories — the accounts book and the
        // project's categories — and the funders carry none: their tables have no `created_by`
        // column, because a category or a party stands for as long as the project does.
        if (!NO_AUTHOR.has(m.table)) data.created_by = user.id;
      }
      [current] = await sql.query(
        `INSERT INTO ${m.table} (${Object.keys(data).join(',')}) VALUES (${Object.values(data)
          .map((v) => bind(params, v))
          .join(',')}) RETURNING *`,
        params,
      );
    }
    // A new project opens with its own category list and its own funder, so a bill and a receipt
    // can be recorded in it at once instead of meeting two empty pickers.
    if (key === 'projects' && !before) {
      await seedProjectCategories(sql, current.id);
      await seedProjectFunder(sql, current.id);
      // The three desks, the project's own account and the broker's: made with the project, once,
      // in the transaction that created it — instead of being written by whichever picker a reader
      // happened to open, which put five INSERTs and five audit rows behind a read-only GET.
      await standingAccounts(sql, user.id, current.id);
    }
    // The record now has an id, so its account can be linked (and named after it) in the same
    // transaction. Renaming a machine renames its account; the balance stays where it is.
    // A bill's papers: the form sends the set it wants the bill to carry — the scans it kept and
    // the ones it added — and the same transaction replaces the set, so a refused save leaves
    // neither half-written rows nor orphaned bytes.
    if (key === 'expenses' && pid !== null && envelope.scans != null)
      await saveScans(sql, user, pid, current.id, envelope.scans);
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
    if (POSTS.has(key)) await postMovements(sql, user, key, current, pid, calendar);
    // What a party starts with is the first row of its account, and it is edited from the form that
    // holds the party — a worker, a machine, a contractor, a sarafi, or an account in the book.
    if (OPENING.has(key) && pid !== null) await postOpening(sql, user, key, current, pid);
    // The worker now owns the account the form adopted: `owner_type`/`owner_id` are what makes a
    // second save find *that* account instead of looking the name up again, and what lets a rename
    // carry the account's name with it.
    if (key === 'employees' && pid !== null && current.account_id) {
      const [owned] = await sql.query('SELECT id,name FROM kahta WHERE id=$1 AND project_id=$2', [
        current.account_id,
        pid,
      ]);
      if (owned)
        await sql.query(
          'UPDATE kahta SET name=$1,owner_type=$2,owner_id=$3,version=version+1,updated_at=now() WHERE id=$4',
          [String(current.name), 'employee', current.id, current.account_id],
        );
    }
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
      await pruneFile(sql, before.file_id);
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
  // «تصفیه‌حساب» archives through its own route, which also removes the movement the sheet posted:
  // the generic archive used to hide the sheet while its money stayed in the account card, so a
  // party's balance went on counting a settlement nobody could see any more.
  if (key === 'settlement_sheets') fail(405, 'تصفیه‌حساب از مسیر خودش بایگانی می‌شود.');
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
        // A wage is a document of the account like any other: archiving it must take its two rows
        // back out, or the party's card keeps a wage the office has already deleted.
        payroll: 'payroll',
        // A credit and the payment against it move both the party's account and the project's.
        credits: 'credit',
        // A settlement sheet's payable remainder posts with source `settlement`.
        settlement_sheets: 'settlement',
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
