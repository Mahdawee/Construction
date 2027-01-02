/**
 * The signed papers of a settlement sheet.
 *
 * «تصفیه‌حساب» is printed, signed by the three people on the paper, and scanned back into the file.
 * The scan lives on `settlement_scans` — one row per file, bytes in the same `files` store as every
 * other attachment, so it travels in the backup with everything else. The rules are the ones the
 * bill's own scans kept: a PNG, a JPEG or a PDF, capped per file and per sheet, and a sheet may
 * carry at most eight of them.
 */
import { fail, pruneFile, storeUpload, type Actor } from './guard';
import type { Row, Sql } from './db';
import { SCAN_MAX_BYTES, SCANS_PER_BILL, SCANS_PER_BILL_BYTES } from '../shared/scans';

/** The types a signed sheet may be: what a camera or a scanner produces, and a PDF. */
const SCAN_TYPES = ['image/png', 'image/jpeg', 'application/pdf'];

export interface SettlementScanRow {
  id: number;
  sheet_id: number;
  file_id: string;
  position: number;
  name: string;
  mime: string;
  size_bytes: number;
}

/** The signed scans of one sheet, in the order they were filed. */
export async function settlementScansOf(sql: Sql, projectId: number, sheetId: number): Promise<Row[]> {
  return sql.query(
    'SELECT id, sheet_id, file_id, position, name, mime, size_bytes FROM settlement_scans WHERE project_id=$1 AND sheet_id=$2 ORDER BY position, id',
    [projectId, sheetId],
  );
}

/**
 * Replace the signed scans of one sheet with the set the form sent plus the ones it kept.
 *
 * The form sends every file it holds — a newly picked file (`base64`) or an existing scan it is
 * keeping (`id`) — so a save decides the sheet's whole set at once. A kept scan that no longer
 * appears is removed with its bytes. The set is checked against the sheet's ceiling before
 * anything is written, so a save that would go over is refused with a sentence rather than
 * half-done.
 */
export async function saveSettlementScans(
  sql: Sql,
  user: Actor,
  projectId: number,
  sheetId: number,
  list: unknown,
): Promise<Row[]> {
  const items = Array.isArray(list) ? list : fail(400, 'فهرست اسناد تصفیه‌حساب معتبر نیست.');
  if (items.length > SCANS_PER_BILL)
    fail(400, `یک تصفیه‌حساب حداکثر ${SCANS_PER_BILL} سند می‌تواند داشته باشد.`);
  const existing = await settlementScansOf(sql, projectId, sheetId);
  const byId = new Map(existing.map((s) => [Number(s.id), s]));
  const kept = new Set<number>();
  type Wanted =
    | { stored: Row; id: number; name: string; base64?: undefined }
    | { stored?: undefined; id?: undefined; name: string; base64: string };
  const wanted: Wanted[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(400, 'سند تصفیه‌حساب معتبر نیست.');
    const entry = item as Record<string, unknown>;
    if (entry.id != null && entry.id !== '') {
      const scanId = Number(entry.id);
      if (!Number.isInteger(scanId) || !byId.has(scanId))
        fail(400, 'سند تصفیه‌حساب انتخاب‌شده معتبر نیست.');
      if (kept.has(scanId)) fail(400, 'یک سند تصفیه‌حساب دو بار فرستاده شده است.');
      kept.add(scanId);
      const stored = byId.get(scanId)!;
      wanted.push({ stored, id: scanId, name: String(stored.name) });
    } else if (typeof entry.base64 === 'string' && entry.base64) {
      wanted.push({ name: String(entry.name ?? ''), base64: entry.base64 });
    } else fail(400, 'سند تصفیه‌حساب معتبر نیست.');
  }
  // Every new file must be a picture or a PDF before anything is written.
  for (const w of wanted)
    if (!w.stored) {
      const ext = w.name.split('.').at(-1)?.toLowerCase() ?? '';
      if (!['png', 'jpg', 'jpeg', 'pdf'].includes(ext))
        fail(400, 'نوع سند تصفیه‌حساب باید عکس (PNG، JPG) یا PDF باشد.');
    }
  let total = 0;
  for (const w of wanted)
    total += w.stored ? Number(w.stored.size_bytes) : Math.floor(w.base64.length * 0.75);
  if (total > SCANS_PER_BILL_BYTES)
    fail(
      400,
      `مجموع اسناد یک تصفیه‌حساب نباید از ${Math.round(SCANS_PER_BILL_BYTES / (1024 * 1024))} مگابایت بیشتر باشد.`,
    );
  for (const s of existing)
    if (!kept.has(Number(s.id))) {
      await sql.query('DELETE FROM settlement_scans WHERE id=$1', [s.id]);
      await pruneFile(sql, s.file_id);
    }
  let position = 0;
  for (const w of wanted) {
    if (w.stored) {
      await sql.query('UPDATE settlement_scans SET position=$1 WHERE id=$2', [position++, w.id]);
      continue;
    }
    const stored = await storeUpload(sql, { name: w.name, base64: w.base64 }, { maxBytes: SCAN_MAX_BYTES });
    if (!SCAN_TYPES.includes(stored.mime)) fail(400, 'نوع سند تصفیه‌حساب باید عکس یا PDF باشد.');
    await sql.query(
      'INSERT INTO settlement_scans(project_id,sheet_id,file_id,position,name,mime,size_bytes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [projectId, sheetId, stored.id, position++, stored.name, stored.mime, stored.size, user.id],
    );
  }
  return settlementScansOf(sql, projectId, sheetId);
}

/** One signed scan of one sheet: the bytes and their type, checked against the reader's project. */
export async function settlementScanFile(
  db: Sql,
  projectId: number,
  sheetId: number,
  scanId: number,
): Promise<{ name: string; mime: string; bytes: Buffer }> {
  const [row] = await db.query<{ name: string; mime: string; bytes: Buffer }>(
    `SELECT s.name, s.mime, f.bytes
       FROM settlement_scans s JOIN files f ON f.id = s.file_id
      WHERE s.id=$1 AND s.sheet_id=$2 AND s.project_id=$3`,
    [scanId, sheetId, projectId],
  );
  if (!row) fail(404, 'سند تصفیه‌حساب یافت نشد.');
  return row;
}
