import { fail, storeUpload, type Actor } from './guard';
import { type Database, type Row, type Sql } from './db';

/**
 * The papers a purchase bill carries: bill photographs, a supplier's invoice, the office's own slip.
 *
 * They are kept on the bill (`expense_scans`) rather than on the attachment column, which holds one
 * file for the sections that have exactly one (a logo, a contract, a machine). Each scan points at
 * a row of `files`, so the bytes live in the same store and travel in the same backup as everything
 * else; what keeps a year of photographs from turning that backup into a problem is the upload
 * rule, not a second store: the browser downscales a photographed sheet before sending it, the
 * server caps one scan and one bill's total, and the office can read its standing weight from
 * `/api/scans/summary`.
 *
 * A scan that is only a bill's paper is stored in a format a browser draws (PNG or JPEG) or a PDF;
 * the office does not file a `.docx` photograph of a bill. A PDF is stored as it arrived.
 */

import { SCAN_MAX_BYTES, SCANS_PER_BILL, SCANS_PER_BILL_BYTES } from '../shared/scans';

export { SCAN_MAX_BYTES, SCANS_PER_BILL, SCANS_PER_BILL_BYTES };
/** The types a bill's paper may be: what a camera or a scanner produces, and a PDF. */
const SCAN_TYPES = ['image/png', 'image/jpeg', 'application/pdf'];

export interface ScanRow {
  id: number;
  expense_id: number;
  file_id: string;
  position: number;
  name: string;
  mime: string;
  size_bytes: number;
}

/** The scans of one bill, in the order they were filed. */
export async function scansOf(sql: Sql, projectId: number, expenseId: number): Promise<Row[]> {
  return sql.query(
    'SELECT id, expense_id, file_id, position, name, mime, size_bytes FROM expense_scans WHERE project_id=$1 AND expense_id=$2 ORDER BY position, id',
    [projectId, expenseId],
  );
}

/** The scans of many bills in one round trip, grouped by bill. */
export async function scansByBill(
  sql: Sql,
  projectId: number,
  expenseIds: number[],
): Promise<Map<number, Row[]>> {
  const out = new Map<number, Row[]>();
  if (!expenseIds.length) return out;
  const rows = await sql.query(
    'SELECT id, expense_id, file_id, position, name, mime, size_bytes FROM expense_scans WHERE project_id=$1 AND expense_id=ANY($2::integer[]) ORDER BY position, id',
    [projectId, expenseIds],
  );
  for (const row of rows) {
    const list = out.get(row.expense_id) ?? [];
    list.push(row);
    out.set(row.expense_id, list);
  }
  return out;
}

/**
 * Replace the scans of one bill with the set the form sent plus the ones it kept.
 *
 * The form sends every file it holds — either a newly chosen file (`base64`) or an existing scan it
 * is keeping (`id`) — so one rule decides what the bill ends up carrying. A kept scan that no longer
 * appears in the list is removed with its bytes; a new file is validated and stored. The whole set
 * is checked against the per-bill ceiling before anything is written, so a save that would go over
 * is refused with a sentence rather than half-done.
 */
export async function saveScans(
  sql: Sql,
  user: Actor,
  projectId: number,
  expenseId: number,
  list: unknown,
): Promise<Row[]> {
  const items = Array.isArray(list) ? list : fail(400, 'فهرست اسناد مصرف معتبر نیست.');
  if (items.length > SCANS_PER_BILL) fail(400, `یک مصرف حداکثر ${SCANS_PER_BILL} سند می‌تواند داشته باشد.`);
  const existing = await scansOf(sql, projectId, expenseId);
  // A kept scan must belong to this bill; an id from another bill is not a way to move a file.
  const byId = new Map(existing.map((s) => [Number(s.id), s]));
  const kept = new Set<number>();
  type Wanted =
    | { stored: Row; id: number; name: string; base64?: undefined }
    | { stored?: undefined; id?: undefined; name: string; base64: string };
  const wanted: Wanted[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(400, 'سند مصرف معتبر نیست.');
    const entry = item as Record<string, unknown>;
    if (entry.id != null && entry.id !== '') {
      const scanId = Number(entry.id);
      if (!Number.isInteger(scanId) || !byId.has(scanId)) fail(400, 'سند مصرف انتخاب‌شده معتبر نیست.');
      if (kept.has(scanId)) fail(400, 'یک سند مصرف دو بار فرستاده شده است.');
      kept.add(scanId);
      const stored = byId.get(scanId)!;
      wanted.push({ stored, id: scanId, name: String(stored.name) });
    } else if (typeof entry.base64 === 'string' && entry.base64) {
      wanted.push({ name: String(entry.name ?? ''), base64: entry.base64 });
    } else fail(400, 'سند مصرف معتبر نیست.');
  }
  // Every new file must be a picture or a PDF before anything is written: a bill's paper is what a
  // camera or a scanner produces, not a word-processing document.
  for (const w of wanted)
    if (!w.stored) {
      const ext = w.name.split('.').at(-1)?.toLowerCase() ?? '';
      if (!['png', 'jpg', 'jpeg', 'pdf'].includes(ext))
        fail(400, 'نوع سند مصرف باید عکس (PNG، JPG) یا PDF باشد.');
    }
  // What the bill will weigh once this save is done: the kept scans plus the new ones. The decoded
  // size of a new scan is checked by `storeUpload`; here the base64 length is close enough to refuse
  // a set that would go over the per-bill ceiling before any byte is stored.
  let total = 0;
  for (const w of wanted)
    total += w.stored ? Number(w.stored.size_bytes) : Math.floor(w.base64.length * 0.75);
  if (total > SCANS_PER_BILL_BYTES)
    fail(
      400,
      `مجموع اسناد یک مصرف نباید از ${Math.round(SCANS_PER_BILL_BYTES / (1024 * 1024))} مگابایت بیشتر باشد.`,
    );
  // Remove the scans the form dropped, with their bytes.
  for (const s of existing)
    if (!kept.has(Number(s.id))) {
      await sql.query('DELETE FROM expense_scans WHERE id=$1', [s.id]);
      await sql.query('DELETE FROM files WHERE id=$1', [s.file_id]);
    }
  // Append the new files after the kept ones, in the order the form sent them.
  let position = 0;
  for (const w of wanted) {
    if (w.stored) {
      await sql.query('UPDATE expense_scans SET position=$1 WHERE id=$2', [position++, w.id]);
      continue;
    }
    const stored = await storeUpload(sql, { name: w.name, base64: w.base64 }, { maxBytes: SCAN_MAX_BYTES });
    if (!SCAN_TYPES.includes(stored.mime)) fail(400, 'نوع سند مصرف باید عکس یا PDF باشد.');
    await sql.query(
      'INSERT INTO expense_scans(project_id,expense_id,file_id,position,name,mime,size_bytes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [projectId, expenseId, stored.id, position++, stored.name, stored.mime, stored.size, user.id],
    );
  }
  return scansOf(sql, projectId, expenseId);
}

/** One scan of one bill, checked against the reader's project: the bytes and their type. */
export async function scanFile(
  db: Sql,
  projectId: number,
  expenseId: number,
  scanId: number,
): Promise<{ name: string; mime: string; bytes: Buffer }> {
  const [row] = await db.query<{ name: string; mime: string; bytes: Buffer }>(
    `SELECT s.name, s.mime, f.bytes
       FROM expense_scans s JOIN files f ON f.id = s.file_id
      WHERE s.id=$1 AND s.expense_id=$2 AND s.project_id=$3`,
    [scanId, expenseId, projectId],
  );
  if (!row) fail(404, 'سند مصرف یافت نشد.');
  return row;
}

/**
 * The office's standing weight of scans, so the backup screen can say what a year of bills costs.
 *
 * It counts what is already stored rather than predicting: a count, the total bytes and the size of
 * the largest scan, across every project. It is a read, so any signed-in reader may see it.
 */
export async function scanSummary(db: Database): Promise<Row> {
  const [row] = await db.query<Row>(
    `SELECT COUNT(*)::integer AS count,
            COALESCE(SUM(size_bytes), 0)::text AS bytes,
            COALESCE(MAX(size_bytes), 0)::integer AS largest
       FROM expense_scans`,
  );
  const [bills] = await db.query<Row>(
    'SELECT COUNT(DISTINCT (project_id, expense_id))::integer AS count FROM expense_scans',
  );
  return {
    count: row?.count ?? 0,
    bytes: row?.bytes ?? '0',
    largest: row?.largest ?? 0,
    bills: bills?.count ?? 0,
    perBill: SCANS_PER_BILL_BYTES,
    maxFile: SCAN_MAX_BYTES,
    maxFiles: SCANS_PER_BILL,
  };
}
