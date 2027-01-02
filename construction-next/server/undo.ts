import { audit, type Sql, type Row } from './db';
import { cursorToken, fail, limit } from './guard';
import { spec } from './records';
import type { Actor } from './guard';

/**
 * Undo is read from the activity log, which already keeps the row before and after every change.
 *
 * A deletion is stored twice: the log line (whose `before_data` is the row as it stood) and a
 * `deleted_records` snapshot with the whole row, because the log hides binary columns. Putting a row
 * back therefore needs nothing but its own stored values — no re-typing, no guessing which account
 * it belonged to.
 *
 * An edit is undone from the log line itself: `before_data` holds the values the change replaced, so
 * applying them again returns the row to what it was. A row that has moved on since (someone edited
 * it again) is not silently overwritten; the office is told and asked to open the record first.
 */

/** A log line the office can still act on, with its stored values attached. */
export interface UndoEntry {
  activity_id: number;
  action: string;
  entity: string;
  record_id: number | null;
  project_id: number | null;
  actor: string | null;
  created_at: string;
  undone_at: string | null;
  /** `deleted` puts a whole row back; `edited` restores the values the change replaced. */
  kind: 'deleted' | 'edited';
  /** The values that would be written back. */
  values: Row | null;
  /** The values the row holds now, for a change that replaced something. */
  current: Row | null;
  /** True when the row no longer matches what the log recorded, so this line cannot be applied. */
  stale: boolean;
  /** The module's title key, so the interface can name what it is about to restore. */
  module: string;
}

const HIDDEN = new Set(['password_hash', 'bytes', 'token_hash']);

/** The row as it stands now, without binary or secret columns — one row, for one restore. */
async function currentRow(sql: Sql, entity: string, recordId: number) {
  const m = Object.hasOwn(specTable(), entity) ? spec(entity) : null;
  if (!m) return null;
  const [row] = await sql.query(`SELECT * FROM ${m.table} WHERE id=$1`, [recordId]).catch(() => []);
  return row ? redact(row) : null;
}
let tableCache: Record<string, unknown> | null = null;
function specTable() {
  tableCache ??= Object.fromEntries(
    [
      'receipts',
      'expenses',
      'revenue',
      'exchange',
      'kahta',
      // The personnel form is a record like any other: a post typed wrongly, a wage written in the wrong
      // place, and the super admin can walk it back from the log instead of retyping the file.
      'employees',
      'contracts',
      'machinery',
      'projects',
      'sarafi',
      'categories',
    ].map((k) => [k, true]),
  );
  return tableCache;
}
const redact = (row: Row) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => !HIDDEN.has(k) && k !== 'version'));

/**
 * The log lines a super administrator can still act on, newest first. A deletion that has already
 * been put back, and a line that was itself undone, drop out so the list only offers real work.
 */
export async function undoList(sql: Sql, q: Row) {
  // One paging rule for the whole app: the same size picker, the same cap, the same refusal of a
  // token that is not a row id. The list used to fix its own size at sixty and its own cap at two
  // hundred, so «در هر صفحه» could not be honoured here while it was honoured everywhere else.
  const n = limit(q.limit, 25);
  const before = cursorToken(q.before);
  // The log is filtered by project in the query text, so a value that is not a project id has to be
  // turned away before it is spliced in: `?project=all` used to reach the database as `NaN` and come
  // back as a 500, and anything more wordy would have been the caller's SQL.
  const project =
    q.project == null || q.project === ''
      ? null
      : /^\d{1,10}$/.test(String(q.project))
        ? Number(q.project)
        : fail(400, 'پروژه معتبر نیست.');
  // The log's own payload rides with the page instead of a second query per line, and every row a
  // line needs in order to be compared is read once per table below rather than once per line: a
  // page of twenty-five entries used to cost up to fifty round trips to draw.
  const rows = await sql.query<Row>(
    `SELECT a.id, a.action, a.entity, a.record_id, a.project_id, a.created_at, a.undone_at,
            a.before_data, a.after_data,
            u.name AS actor, d.id AS deleted_id, d.restored_at
       FROM activity a
       LEFT JOIN users u ON u.id = a.actor_id
       LEFT JOIN deleted_records d ON d.activity_id = a.id
      WHERE a.reversible AND a.record_id IS NOT NULL
        AND ($1::bigint IS NULL OR a.id < $1)
        ${project ? ' AND a.project_id = ' + project : ''}
        AND (d.id IS NULL OR d.restored_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM activity x WHERE x.undo_of = a.id)
      ORDER BY a.id DESC LIMIT $2`,
    [before, n + 1],
  );
  const page = rows.slice(0, n);
  // One read per table for every record the page names, in place of `SELECT * … WHERE id=$1` per
  // line. An id whose table refuses the read (a table of another installation) simply has no row.
  const wantedByEntity = new Map<string, number[]>();
  for (const r of page) {
    const m = Object.hasOwn(specTable(), r.entity) ? spec(r.entity) : null;
    if (!m) continue;
    const ids = wantedByEntity.get(r.entity) ?? [];
    ids.push(Number(r.record_id));
    wantedByEntity.set(r.entity, ids);
  }
  const currentByEntity = new Map<string, Map<number, Row>>();
  for (const [entity, ids] of wantedByEntity) {
    const m = spec(entity);
    const found = await sql
      .query<Row>(`SELECT * FROM ${m.table} WHERE id = ANY($1::integer[])`, [ids])
      .catch(() => []);
    currentByEntity.set(entity, new Map(found.map((row) => [Number(row.id), redact(row)])));
  }
  const entries: UndoEntry[] = [];
  for (const r of page) {
    const m = Object.hasOwn(specTable(), r.entity) ? spec(r.entity) : null;
    if (!m) continue;
    const values = r.before_data ?? null;
    const after = r.after_data ?? null;
    const current = currentByEntity.get(r.entity)?.get(Number(r.record_id)) ?? null;
    // A deletion is applied to the row as it is now (archived); an edit must still match the values
    // the log recorded, otherwise the office would overwrite a newer change.
    const stale = current == null ? true : r.action === 'archive' ? false : !matches(current, after);
    entries.push({
      activity_id: Number(r.id),
      action: r.action,
      entity: r.entity,
      record_id: r.record_id,
      project_id: r.project_id,
      actor: r.actor ?? null,
      created_at: r.created_at,
      undone_at: r.undone_at ?? null,
      kind: r.action === 'archive' ? 'deleted' : 'edited',
      values,
      current,
      stale,
      module: m.table,
    });
  }
  // The count behind the list, so the pager can say «صفحهٔ ۲ از ۵» instead of leaving the reader to
  // press «بعدی» and guess. Same conditions as the page, without the cursor — including the entity
  // list: a log line about a user, a session or a backup is skipped by the loop above (there is no
  // form to put one back), so counting it here would promise a page that never arrives.
  const [counted] = await sql.query<{ total: number }>(
    `SELECT COUNT(*)::integer AS total
       FROM activity a
       LEFT JOIN deleted_records d ON d.activity_id = a.id
      WHERE a.reversible AND a.record_id IS NOT NULL
        AND a.entity = ANY($1::text[])
        ${project ? ' AND a.project_id = ' + project : ''}
        AND (d.id IS NULL OR d.restored_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM activity x WHERE x.undo_of = a.id)`,
    [Object.keys(specTable())],
  );
  return {
    rows: entries,
    next: rows.length > n ? (page.at(-1)?.id ?? null) : null,
    total: counted?.total ?? 0,
  };
}

/** A value as the log stores it: dates become ISO strings, so a column read back from the table and
 * the same column read out of JSON compare equal. */
const plain = (v: unknown) =>
  v == null
    ? ''
    : v instanceof Date
      ? v.toISOString()
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v).replace(/\.000Z$/, 'Z');

/** Does a row still hold the values a log line recorded as its result? */
function matches(current: Row, after: Row | null | undefined) {
  if (!after) return false;
  for (const [k, v] of Object.entries(after))
    if (!HIDDEN.has(k) && k !== 'version' && plain(current[k]) !== plain(v)) return false;
  return true;
}

/**
 * Put a deleted row back, or walk a record back to the values an edit replaced.
 *
 * Everything happens in one transaction: the row is restored, its ledger movements are posted again,
 * the snapshot is closed and a new log line records who undid what. A deletion whose row no longer
 * exists at all is restored from the snapshot, so a record cleared by accident comes back with its
 * own id — the accounts and documents that point at it stay whole.
 */
export async function undoApply(sql: Sql, user: Actor, activityId: number) {
  const [entry] = await sql.query<Row>(
    `SELECT a.id, a.action, a.entity, a.record_id, a.project_id, a.before_data, a.after_data,
            a.undone_at,
            (SELECT 1 FROM activity x WHERE x.undo_of = a.id) AS already_undone
       FROM activity a WHERE a.id=$1 AND a.reversible FOR UPDATE`,
    [activityId],
  );
  if (!entry) fail(404, 'این تغییر در سابقه پیدا نشد.');
  if (entry.already_undone) fail(409, 'این تغییر قبلاً بازگردانده شده است.');
  if (entry.undone_at) fail(409, 'این تغییر قبلاً بازگردانده شده است.');
  const entity = String(entry.entity);
  if (!Object.hasOwn(specTable(), entity)) fail(400, 'این نوع رکورد قابل بازگردانی نیست.');
  const m = spec(entity);
  const recordId = Number(entry.record_id);
  // The log is the super admin's page, so a line about any project is his to act on; nothing is
  // narrowed here. A category and a funder belong to one project each, and their snapshot carries
  // `project_id` like every other row's, so the restore puts the same row back under the same project.

  if (entry.action === 'archive') {
    const [snapshot] = await sql.query<Row>(
      'SELECT id FROM deleted_records WHERE activity_id=$1 AND restored_at IS NULL',
      [activityId],
    );
    if (!snapshot) fail(409, 'نسخهٔ حذف‌شدهٔ این رکورد در دسترس نیست.');
    const [restored] = await sql
      .query<Row>(
        `UPDATE ${m.table} SET archived_at=NULL, version=version+1, updated_at=now()
        WHERE id=$1 RETURNING *`,
        [recordId],
      )
      .catch(() => []);
    if (!restored) fail(409, 'ردیف حذف‌شده دیگر در جدول نیست؛ از نسخهٔ پشتیبان بازیابی کنید.');
    // A money document names the account whose balance it moves. If that account was archived while the
    // document was away, putting the document back posts an approved ledger row against an account no
    // list shows — the finance report counts the money and the account card that could explain it is
    // gone. The restore has to be refused with a way out, not performed into an unreconcilable book.
    if (Object.hasOwn(restored, 'account_id') && restored.account_id != null) {
      const [account] = await sql.query<Row>(
        'SELECT archived_at FROM kahta WHERE id=$1 AND project_id=$2',
        [restored.account_id, restored.project_id],
      );
      if (!account || account.archived_at)
        fail(409, 'حساب این سند بایگانی شده است؛ نخست حساب را از سابقه بازگردانید، سپس سند را.');
    }
    await sql.query('UPDATE deleted_records SET restored_at=now() WHERE activity_id=$1', [activityId]);
    // Money documents come back into the ledger exactly as they were: the posting is rebuilt from the
    // restored row, not re-typed.
    await repostIfMoney(sql, user, entity, restored);
    await audit(sql, user.id, 'restore', entity, recordId, entry.project_id ?? null, null, restored, {
      undoOf: activityId,
    });
    return { restored: true, entity, record_id: recordId };
  }

  // An edit: the log line keeps what the row held *before* the change.
  const values: Row = (entry.before_data ?? {}) as Row;
  if (!Object.keys(values).length) fail(409, 'مقادیر قبلی این تغییر ثبت نشده است.');
  const current = await currentRow(sql, entity, recordId);
  if (!current) fail(409, 'این ردیف دیگر وجود ندارد؛ آن را از سابقهٔ حذف‌ها بازگردانید.');
  if (!matches(current as Row, entry.after_data))
    fail(409, 'این رکورد پس از آن تغییر کرده است. نخست تغییر تازه‌تر را بازگردانید.');
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const f of m.fields) {
    if (!Object.hasOwn(values, f.key)) continue;
    params.push(values[f.key]);
    sets.push(`${f.key}=$${params.length}`);
  }
  if (!sets.length) fail(409, 'این تغییر ستونی برای بازگردانی ندارد.');
  params.push(recordId);
  const [row] = await sql.query<Row>(
    `UPDATE ${m.table} SET ${sets.join(',')}, version=version+1, updated_at=now()
      WHERE id=$${params.length} RETURNING *`,
    params,
  );
  await repostIfMoney(sql, user, entity, row);
  await sql.query('UPDATE activity SET undone_at=now() WHERE id=$1', [activityId]);
  await audit(sql, user.id, 'undo', entity, recordId, entry.project_id ?? null, current, row, {
    undoOf: activityId,
    reversible: false,
  });
  return { restored: true, entity, record_id: recordId };
}

/**
 * A money document that comes back must write its ledger row again, through the same posting code
 * the original save used, so an undo never invents a balance the documents cannot explain.
 */
async function repostIfMoney(sql: Sql, user: Actor, entity: string, row: Row) {
  const { postMovements } = await import('./records');
  // A settlement sheet is not posted by the generic routine: since «صفر کامل» it writes two
  // documents — the accrual pair of `total_due` and its own settlement receipt of `payable` — and
  // only the sheet's own posting code writes both. A restore goes through it, so a sheet that
  // comes back keeps the receipt and the balance the save had made; the generic routine knows
  // nothing of `settlement_sheets` and would leave the book empty for the sheet.
  if (entity === 'settlement_sheets') {
    const pid = row.project_id == null ? null : Number(row.project_id);
    if (pid === null) return;
    const { postSettlement } = await import('./settlements');
    await postSettlement(sql, user, pid, row);
    return;
  }
  await postMovements(sql, user, entity, row, row.project_id ?? null);
}
