import { audit, type Sql, type Row } from './db';
import { fail } from './guard';
import { accountKinds } from '../shared/catalog';

/** Which record of the app an account stands for. */
export type OwnerKind = 'machine' | 'employee' | 'contract' | 'customer' | 'sarafi';
export type SourceKind = 'receipt' | 'expense' | 'advance' | 'revenue' | 'exchange';

/** The kahta prefix each owner kind uses, so `M1` is a machine and `S1` a person. */
const prefix: Record<OwnerKind, string> = {
  machine: 'M',
  employee: 'S',
  contract: 'C',
  customer: 'U',
  sarafi: 'X',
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
  const code = await allocateCode(sql, project, kind);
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
 * The account a sarafi is, on the project it works with. The sarafi list itself is company-wide, so
 * the account is created per project: money handed to a sarafi for one site must not change the
 * balance of another.
 */
export async function sarafiAccount(sql: Sql, actor: number, project: number, sarafi: number) {
  const [found] = await sql.query<{ id: number }>(
    'SELECT id FROM kahta WHERE project_id=$1 AND owner_type=$2 AND owner_id=$3 AND archived_at IS NULL',
    [project, 'sarafi', sarafi],
  );
  if (found) return found.id;
  const [row] = await sql.query<{ name: string }>('SELECT name FROM sarafi WHERE id=$1', [sarafi]);
  if (!row) fail(400, 'شرکت صرافی معتبر نیست.');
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
