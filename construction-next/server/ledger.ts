import { audit, type Sql, type Row } from './db';
import { fail } from './guard';
import { accountKinds } from '../shared/catalog';

/** Which record of the app an account stands for. */
export type OwnerKind = 'machine' | 'employee' | 'contract' | 'customer' | 'sarafi' | 'project';
export type SourceKind =
  | 'receipt'
  | 'expense'
  | 'advance'
  | 'revenue'
  | 'exchange'
  | 'payroll'
  | 'credit'
  | 'opening'
  // «تصفیه‌حساب»: the payable remainder of a settlement sheet, posted to the party's account and
  // the project's own account (see `server/settlements.ts`).
  | 'settlement';

/** The kahta prefix each owner kind uses, so `M1` is a machine and `S1` a person. */
const prefix: Record<OwnerKind, string> = {
  machine: 'M',
  employee: 'S',
  contract: 'C',
  customer: 'U',
  sarafi: 'X',
  project: 'P',
};
export const ownerKinds = Object.keys(prefix) as OwnerKind[];
export const kindLabel = (k: string) => accountKinds.find(([id]) => id === k)?.[1] ?? k;

/**
 * The number of a new account in a series, taken from the project's counter in the same transaction
 * that writes the account, so two saves can never produce `M3` twice.
 */
export async function allocateCode(sql: Sql, project: number, kind: string) {
  const [row] = await sql.query<{ value: string }>(
    `INSERT INTO counters(project_id,namespace,value) VALUES($1,$2,1)
     ON CONFLICT(project_id,namespace) DO UPDATE SET value=counters.value+1 RETURNING value`,
    [project, `kahta:${kind}`],
  );
  return `${kind}${row.value}`;
}

/**
 * The account of a record: the one already linked, or a new one in that record's series. A machine
 * gets `M3`, a worker `S4`, a buyer `U2` — created the first time the record is saved and reused
 * afterwards, so editing a name never creates a second account for the same person. The caller must
 * have taken a row lock (or be inside the record's insert) for the record it belongs to.
 */
export async function ensureAccount(
  sql: Sql,
  actor: number,
  project: number,
  owner: { type: OwnerKind; id: number },
  name: string,
  current?: number | null,
): Promise<number> {
  if (current) return current;
  const [found] = await sql.query<{ id: number }>(
    'SELECT id FROM kahta WHERE project_id=$1 AND owner_type=$2 AND owner_id=$3 AND archived_at IS NULL',
    [project, owner.type, owner.id],
  );
  if (found) return found.id;
  const kind = prefix[owner.type];
  // The `P` series is shared by the three desks (`P1`–`P3`) the project owns from the start and by
  // the project's own account, so the counter can hand back a code already in use. The first free one
  // is taken instead, which is what the account book means by "the next account".
  let code = await allocateCode(sql, project, kind);
  for (let attempt = 0; ; attempt++) {
    const [taken] = await sql.query('SELECT id FROM kahta WHERE project_id=$1 AND code=$2', [
      project,
      code,
    ]);
    if (!taken) break;
    code = await allocateCode(sql, project, kind);
    if (attempt > 500) fail(500, 'کد حساب آزاد پیدا نشد.');
  }
  const [account] = await sql.query<Row>(
    `INSERT INTO kahta(project_id,kind,code,name,owner_type,owner_id)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
    [project, kind, code, name.slice(0, 180), owner.type, owner.id],
  );
  await audit(sql, actor, 'create', 'kahta', account.id, project, null, account);
  return account.id as number;
}

/**
 * The project's own house account — «دفتر مرکزی», «دفتر ساحه», «مصارف اداری» — made on first use.
 * These are the accounts money moves from and to when no person or machine is involved.
 */
export async function houseAccount(sql: Sql, project: number, side: 'center' | 'site' | 'internal') {
  const [code, name] = (
    {
      center: ['P1', 'دفتر مرکزی'],
      site: ['P2', 'دفتر ساحه'],
      internal: ['P3', 'مصارف اداری'],
    } as const
  )[side];
  const [existing] = await sql.query<{ id: number }>(
    'SELECT id FROM kahta WHERE project_id=$1 AND kind=$2 AND code=$3 AND archived_at IS NULL',
    [project, 'P', code],
  );
  if (existing) return existing.id;
  const [row] = await sql.query<{ id: number }>(
    'INSERT INTO kahta(project_id,kind,code,name) VALUES($1,$2,$3,$4) RETURNING id',
    [project, 'P', code, name],
  );
  return row.id;
}

/**
 * The project's own account — the one that answers «what has this project cost, and what does it
 * hold?» for the project as a whole, beside the three desks it keeps.
 *
 * It is made when the migration runs and found here by its owner, so a project renamed on the
 * projects page keeps the same balance and a new project gets one the first time anything looks.
 */
export async function projectAccountOf(sql: Sql, actor: number, project: number) {
  const [found] = await sql.query<{ id: number }>(
    'SELECT id FROM kahta WHERE project_id=$1 AND owner_type=$2 AND owner_id=$1 AND archived_at IS NULL',
    [project, 'project'],
  );
  if (found) return found.id;
  const [row] = await sql.query<Row>('SELECT name FROM projects WHERE id=$1', [project]);
  if (!row) fail(400, 'پروژه معتبر نیست.');
  // The code is `PR` whenever it is free — the same code the migration writes — so a project made
  // after the migration reads the same as one made before it. A project that has already spent `PR`
  // on a hand-written account falls back to the next free number of the series.
  const [taken] = await sql.query('SELECT id FROM kahta WHERE project_id=$1 AND code=$2', [project, 'PR']);
  if (taken) return ensureAccount(sql, actor, project, { type: 'project', id: project }, String(row.name));
  const [account] = await sql.query<Row>(
    "INSERT INTO kahta(project_id,kind,code,name,owner_type,owner_id) VALUES($1,'P','PR',$2,'project',$1) RETURNING *",
    [project, String(row.name).slice(0, 180)],
  );
  await audit(sql, actor, 'create', 'kahta', account.id, project, null, account);
  return account.id as number;
}

/**
 * The broker's account — «واسطه‌های کرایه و متفرقه» — one per project, code `H1`.
 *
 * The office pays odd hands and small rentals through a broker it does not keep a file on, and the
 * office asked for that money to have an account of its own rather than land in a desk. There is one
 * per project, made with the project, so the account book always shows it beside the desks.
 */
export async function brokerAccount(sql: Sql, actor: number, project: number) {
  const [found] = await sql.query<{ id: number }>(
    "SELECT id FROM kahta WHERE project_id=$1 AND kind='H' AND code='H1' AND archived_at IS NULL",
    [project],
  );
  if (found) return found.id;
  const [row] = await sql.query<Row>(
    "INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'H','H1','واسطه‌های کرایه و متفرقه') ON CONFLICT DO NOTHING RETURNING id",
    [project],
  );
  if (!row) return brokerAccount(sql, actor, project);
  await audit(sql, actor, 'create', 'kahta', row.id, project, null, row);
  return row.id as number;
}

/**
 * Every account a project owns by itself, whatever its documents say: the three desks, the project's
 * own account and the broker's.
 *
 * A project that has never recorded a movement still deals with all of them — the office pays small
 * rentals through the broker and reads the project's balance before anything is saved — so they are
 * made on first use and the accounts page opens on a book that is not half empty.
 */
export async function standingAccounts(sql: Sql, actor: number, project: number) {
  for (const side of ['center', 'site', 'internal'] as const) await houseAccount(sql, project, side);
  await projectAccountOf(sql, actor, project);
  await brokerAccount(sql, actor, project);
}

/**
 * The accounting account of a funder (a sarafi, a bank, a partner) on one project.
 *
 * Each project keeps its own funders, and the account is the project's own: money handed to a funder
 * for one site must not change the balance of another, and a funder id of another project is
 * refused rather than given an account here. The kind stays `X` in storage — the code the office
 * reads is «تمویل‌کننده».
 */
export async function sarafiAccount(sql: Sql, actor: number, project: number, sarafi: number) {
  const [found] = await sql.query<{ id: number }>(
    'SELECT id FROM kahta WHERE project_id=$1 AND owner_type=$2 AND owner_id=$3 AND archived_at IS NULL',
    [project, 'sarafi', sarafi],
  );
  if (found) return found.id;
  const [row] = await sql.query<{ name: string }>('SELECT name FROM sarafi WHERE id=$1 AND project_id=$2', [
    sarafi,
    project,
  ]);
  if (!row) fail(400, 'حساب تمویل‌کننده معتبر نیست.');
  return ensureAccount(sql, actor, project, { type: 'sarafi', id: sarafi }, row.name);
}

export type Movement = {
  project: number;
  account: number;
  date: string;
  source: SourceKind;
  sourceId: number | null;
  docNo?: string | null;
  description?: string | null;
  debit?: string | bigint | number;
  credit?: string | bigint | number;
  currency: string;
  approval?: string;
  actor: number;
};

/**
 * Write one dated row of an account. Every section posts through here, so the balance of an account
 * can never disagree with the documents that made it: one document, one row, in one transaction.
 */
export async function post(sql: Sql, m: Movement, position = 0) {
  const debit = String(m.debit ?? 0);
  const credit = String(m.credit ?? 0);
  if (BigInt(debit) === 0n && BigInt(credit) === 0n) return;
  await sql.query(
    `INSERT INTO ledger(project_id,account_id,entry_date,source,source_id,doc_no,description,debit,credit,currency,approval_status,direction,position,created_by)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (project_id,source,source_id,position) WHERE source_id IS NOT NULL
     DO UPDATE SET entry_date=excluded.entry_date,doc_no=excluded.doc_no,description=excluded.description,
       debit=excluded.debit,credit=excluded.credit,currency=excluded.currency,approval_status=excluded.approval_status`,
    [
      m.project,
      m.account,
      m.date,
      m.source,
      m.sourceId,
      m.docNo ?? null,
      m.description ?? null,
      debit,
      credit,
      m.currency,
      m.approval ?? 'approved',
      BigInt(debit) > 0n ? 'in' : 'out',
      position,
      m.actor,
    ],
  );
}

/** Remove the rows of a document that is being deleted, archived or re-pointed. */
export async function unpost(sql: Sql, project: number, source: SourceKind, sourceId: number) {
  await sql.query('DELETE FROM ledger WHERE project_id=$1 AND source=$2 AND source_id=$3', [
    project,
    source,
    sourceId,
  ]);
}

/**
 * Replace every row a document posted. A save is not a patch of one row: changing the account, the
 * amount or the currency of a receipt moves money from one account to another, so the old rows are
 * dropped inside the same transaction that writes the new ones.
 */
export async function repost(
  sql: Sql,
  project: number,
  source: SourceKind,
  sourceId: number,
  rows: Movement[],
) {
  await unpost(sql, project, source, sourceId);
  for (const [i, row] of rows.entries()) await post(sql, { ...row, project, source, sourceId }, i);
}
