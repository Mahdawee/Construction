import { createHash, randomBytes, scrypt, timingSafeEqual, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyRequest, FastifyReply } from 'fastify';
import type { Role } from '../shared/catalog';
import { canArchive, canWrite } from '../shared/catalog';
import {
  digits,
  isDate,
  maxPageSize,
  monthRange,
  normalizeText,
  passwordMaxLength,
  passwordMinLength,
} from '../shared/values';
import { officeMonth, type Calendar } from '../shared/months';
import { audit, type Sql } from './db';

declare module 'fastify' {
  interface FastifyRequest {
    /** Read once per request by `officeCalendar`, so a report pays for one lookup, not three. */
    officeCalendar?: Calendar;
  }
}

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
export const fail = (status: number, message: string): never => {
  throw new AppError(status, message);
};
export function obj(value: unknown): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail(400, 'قالب اطلاعات معتبر نیست.');
  return value as Record<string, any>;
}
export function text(v: unknown, max = 180, title = 'متن'): string | null {
  if (v === '' || v == null) return null;
  if (typeof v !== 'string') return fail(400, `${title} معتبر نیست.`);
  const s = normalizeText(v);
  if (s.length > max || s.includes('\0')) return fail(400, `${title} بیش‌ازحد طولانی یا نامعتبر است.`);
  return s || null;
}
export function id(v: unknown, title = 'شناسه'): number {
  if (typeof v !== 'string' && typeof v !== 'number') return fail(400, `${title} معتبر نیست.`);
  const n = Number(v);
  if (!/^\d+$/.test(String(v)) || !Number.isInteger(n) || n < 1 || n > 2147483647)
    return fail(400, `${title} معتبر نیست.`);
  return n;
}
export function checkedDate(v: unknown, title = 'تاریخ'): string {
  const d = typeof v === 'string' ? digits(v) : v;
  if (!isDate(d)) return fail(400, `${title} معتبر نیست.`);
  return d;
}
/**
 * A month the office picked, in the days it really covers.
 *
 * `calendar` is the office's own calendar setting (`ui_prefs.dates`). It matters to the *days* and
 * never to the *key*: `2026-11` still names the stored month `2026-11`, but in a Jalali office that key
 * is «قوس» — 22 Nov to 21 Dec — and billing and payroll read those days. With
 * `gregorian` this is the plain month it always was.
 *
 * `keyOnly()` is for the callers that ask about *stored keys* rather than days (a payroll list, a
 * month-based goods and the settlement sheet): those keep the Gregorian boundaries and the `month` string they filter on.
 */
export function checkedMonth(v: unknown, calendar: Calendar = 'gregorian') {
  try {
    return officeMonth(typeof v === 'string' ? digits(v) : v, calendar);
  } catch {
    return fail(400, 'ماه معتبر انتخاب کنید.');
  }
}
/** The key a month filter names, validated the same way every other month is. */
export function checkedMonthKey(v: unknown) {
  try {
    return monthRange(typeof v === 'string' ? digits(v) : v).month;
  } catch {
    return fail(400, 'ماه معتبر انتخاب کنید.');
  }
}
export function limit(v: unknown, fallback = 25, max = maxPageSize) {
  const n = v == null || v === '' ? fallback : id(v, 'تعداد');
  // A page size above the cap is a typo or a probe, not a request for a million rows: ask for it to
  // be corrected instead of quietly returning the cap and leaving the caller to guess.
  if (n > max) return fail(400, `تعداد ردیف نباید بیشتر از ${max} باشد.`);
  return n;
}
/**
 * A page cursor, as a listing's `?before=` value: the row that closed the page just read.
 *
 * Every paged list walks the same way — newest first, `before=<id>` or `before=<date>:<id>` — so the
 * token is checked in one place. A token that is well-shaped but cannot be a row identifier used to
 * reach the query and come back as a 500 from the database; it is refused here as a sentence the
 * screen can show, which is also what the activity log and the undo list now use.
 */
export function cursorToken(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' && typeof v !== 'number') return fail(400, 'نشانگر صفحه معتبر نیست.');
  const token = String(v);
  if (/^\d{1,19}$/.test(token)) return token;
  const pair = /^(\d{4}-\d{2}-\d{2}|none):(\d{1,19})$/.exec(token);
  if (pair && (pair[1] === 'none' || isDate(pair[1]))) return token;
  return fail(400, 'نشانگر صفحه معتبر نیست.');
}
/**
 * The order a report was asked for, out of the words that report can walk. An unknown word used to
 * fall through to the default: a link with `?sort=datedesc` looked sorted and was not, with nothing
 * on the page to say so. Every list now names its orders and refuses anything else.
 */
export function sortKey(v: unknown, allowed: readonly string[], fallback = ''): string {
  if (v == null || v === '') return fallback;
  if (typeof v !== 'string' || !allowed.includes(v)) fail(400, 'ترتیب درخواستی معتبر نیست.');
  return String(v);
}
export function searchTerm(v: unknown) {
  const s = text(v, 100, 'جست‌وجو');
  return s ? `%${s.replace(/[\\%_]/g, '\\$&')}%` : null;
}

export interface Actor {
  id: number;
  username: string;
  name: string;
  role: Role;
  email: string | null;
  phone: string | null;
}
const scryptAsync = promisify(scrypt);
export async function hashPassword(p: unknown) {
  if (typeof p !== 'string' || p.length < passwordMinLength || p.length > passwordMaxLength)
    return fail(400, `رمز عبور باید بین ${passwordMinLength} تا ${passwordMaxLength} کاراکتر باشد.`);
  const salt = randomBytes(16).toString('hex');
  const key = (await scryptAsync(p, salt, 64)) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}
export async function verifyPassword(p: unknown, hash?: string) {
  if (typeof p !== 'string' || p.length > 160) return false;
  const [salt, known] = (hash ?? `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
  if (!salt || !known || !/^[0-9a-f]{128}$/.test(known)) return false;
  const actual = (await scryptAsync(p, salt, 64)) as Buffer;
  return timingSafeEqual(Buffer.from(known, 'hex'), actual) && Boolean(hash);
}
export function username(v: unknown) {
  const s = (text(v, 60, 'نام کاربری') ?? '').toLowerCase();
  if (!/^[a-z0-9_.-]{3,60}$/.test(s)) return fail(400, 'نام کاربری باید حداقل ۳ حرف لاتین یا عدد باشد.');
  return s;
}
export const cookieName = 'bonyaad_session';
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export async function currentActor(db: Sql, req: FastifyRequest): Promise<Actor | null> {
  const token = req.cookies[cookieName];
  if (!token || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return null;
  const [row] = await db.query(
    'SELECT u.id,u.username,u.name,u.role,u.email,u.phone FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active AND u.archived_at IS NULL',
    [digest(token)],
  );
  return (row as Actor) ?? null;
}
export async function requireActor(db: Sql, req: FastifyRequest) {
  return (await currentActor(db, req)) ?? fail(401, 'لطفاً دوباره وارد شوید.');
}
/**
 * The calendar that decides the *days* of a month, for this office.
 *
 * It is read from the company row rather than from the reader's settings on purpose: it changes what
 * a month means to the money, so two clerks with two different display preferences must still bill a
 * month the same way. The days a hire, a payslip or a month grid covers are an office fact.
 *
 * The read is cached per request (`req.officeCalendar`) so a report that asks three times pays once.
 */
export async function officeCalendar(sql: Sql, req?: FastifyRequest): Promise<Calendar> {
  if (req && req.officeCalendar) return req.officeCalendar;
  const [row] = await sql.query<{ calendar?: string }>('SELECT calendar FROM company WHERE id=1');
  const value: Calendar = row?.calendar === 'jalali' ? 'jalali' : 'gregorian';
  if (req) req.officeCalendar = value;
  return value;
}
export function admin(u: Actor) {
  if (u.role !== 'super_admin') fail(403, 'این عملیات فقط برای سوپر ادمین مجاز است.');
}
/**
 * The administrator *and* the project manager — the two roles that run the office.
 *
 * It is for the lists the office keeps as a list rather than as a documents: the company card, the
 * projects it works in, the categories it files bills under and the exchange houses it pays through.
 * A site manager needs all four to do his day, so refusing him would leave him with a form he cannot
 * complete. It is deliberately narrow: the users and the activity log are not here.
 */
export function managerOrAdmin(u: Actor) {
  if (u.role !== 'super_admin' && u.role !== 'project_manager')
    fail(403, 'این عملیات فقط برای مدیر پروژه و سوپر ادمین مجاز است.');
}
export function writer(u: Actor) {
  if (!canWrite(u.role)) fail(403, 'دسترسی شما فقط برای مشاهده است.');
}
export function archiver(u: Actor) {
  if (!canArchive(u.role)) fail(403, 'اجازهٔ بایگانی این رکورد را ندارید.');
}
export async function visibleProjects(sql: Sql, u: Actor) {
  return sql.query(
    `SELECT p.id,p.name,p.location,p.status,s.name AS sarafi FROM projects p LEFT JOIN sarafi s ON s.id=p.sarafi_id WHERE p.archived_at IS NULL ${u.role === 'super_admin' ? '' : 'AND EXISTS (SELECT 1 FROM user_projects up WHERE up.project_id=p.id AND up.user_id=$1)'} ORDER BY p.name,p.id`,
    u.role === 'super_admin' ? [] : [u.id],
  );
}
export async function projectAccess(sql: Sql, u: Actor, project: unknown) {
  const pid = id(project, 'پروژه');
  const [row] = await sql.query(
    `SELECT p.id FROM projects p WHERE p.id=$1 AND p.archived_at IS NULL ${u.role === 'super_admin' ? '' : 'AND EXISTS (SELECT 1 FROM user_projects WHERE project_id=p.id AND user_id=$2)'}`,
    u.role === 'super_admin' ? [pid] : [pid, u.id],
  );
  if (!row) fail(403, 'پروژه در دسترس شما نیست.');
  return pid;
}
export const cookieOptions = (req: FastifyRequest, demo = false) => {
  const preview =
    demo &&
    process.env.PREVIEW_COOKIES === '1' &&
    /\.e2b\.app(?::\d+)?$/.test((req.headers['x-forwarded-host'] as string) ?? req.hostname);
  return {
    path: '/',
    httpOnly: true,
    secure: preview || process.env.SECURE_COOKIES === '1' || req.protocol === 'https',
    sameSite: preview ? ('none' as const) : ('lax' as const),
    partitioned: preview,
  };
};
export async function loginSession(
  db: Sql,
  req: FastifyRequest,
  reply: FastifyReply,
  user: number,
  demo = false,
) {
  const newToken = randomBytes(32).toString('base64url');
  const oldToken = req.cookies[cookieName];
  if (oldToken) await db.query('DELETE FROM sessions WHERE token_hash=$1', [digest(oldToken)]);
  await db.query('DELETE FROM sessions WHERE expires_at<=now()');
  await db.query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '12 hours')",
    [digest(newToken), user],
  );
  await db.query('UPDATE users SET last_login=now() WHERE id=$1', [user]);
  await audit(db, user, 'login', 'auth', user);
  reply.setCookie(cookieName, newToken, { ...cookieOptions(req, demo), maxAge: 12 * 3600 });
}
export async function logoutSession(db: Sql, req: FastifyRequest, res: FastifyReply, demo = false) {
  const user = await currentActor(db, req);
  if (req.cookies[cookieName])
    await db.query('DELETE FROM sessions WHERE token_hash=$1', [digest(req.cookies[cookieName])]);
  if (user) await audit(db, user.id, 'logout', 'auth', user.id);
  res.clearCookie(cookieName, cookieOptions(req, demo));
}

const types = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;
export interface StoredUpload {
  id: string;
  name: string;
  mime: string;
  /** The size of the decoded file in bytes. */
  size: number;
}
/**
 * Check an uploaded file and keep its bytes in `files`.
 *
 * One path for every upload — a logo, a contract's paper, a bill's scan — so the allowed types and
 * the size ceiling are enforced in one place. `maxBytes` is the caller's ceiling; the magic-byte
 * check still decides whether the bytes match the name, which is what keeps an HTML file from
 * entering the store under a .png name.
 */
export async function storeUpload(
  db: Sql,
  upload: unknown,
  options: { maxBytes: number; imagesOnly?: boolean },
): Promise<StoredUpload> {
  const body = obj(upload);
  const filename = (text(body.name, 180, 'نام فایل') ?? '').replace(/[\\/\r\n]/g, '_');
  const ext = filename.split('.').at(-1)?.toLowerCase() as keyof typeof types;
  const b64 = body.base64;
  const max = options.maxBytes;
  if (!Object.hasOwn(types, ext) || (options.imagesOnly && !types[ext].startsWith('image/')))
    fail(400, 'نوع فایل مجاز نیست.');
  if (typeof b64 !== 'string' || b64.length > Math.ceil(max / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64))
    fail(400, 'فایل نامعتبر است یا حجم آن بیش‌ازحد مجاز است.');
  const b = Buffer.from(b64, 'base64');
  const starts = (hex: string) => b.subarray(0, hex.length / 2).equals(Buffer.from(hex, 'hex'));
  const valid = {
    png: starts('89504e470d0a1a0a'),
    jpg: starts('ffd8ff'),
    jpeg: starts('ffd8ff'),
    gif: starts('47494638'),
    pdf: starts('255044462d'),
    doc: starts('d0cf11e0a1b11ae1'),
    docx: starts('504b0304') && b.includes('word/') && b.includes('[Content_Types].xml'),
  }[ext];
  if (!valid || b.length > max) fail(400, 'محتوا یا حجم فایل معتبر نیست.');
  const fileId = randomUUID();
  await db.query("INSERT INTO files(id,name,mime,bytes) VALUES($1,$2,$3,decode($4,'base64'))", [
    fileId,
    filename,
    types[ext],
    b64,
  ]);
  return { id: fileId, name: filename, mime: types[ext], size: b.length };
}
/**
 * Every document column that can point at a stored file. A file row is deleted only when nothing
 * quotes it: the four callers that used to run `DELETE FROM files WHERE id=$1` straight after
 * replacing a logo, a banner or a bill's scan could leave a live row with a dangling `file_id`
 * (and the foreign key then turned the next move of that row into a 500), or remove an attachment
 * another record had adopted as its own.
 */
const FILE_REFERENCES: [table: string, column: string][] = [
  ['company', 'file_id'],
  ['company', 'banner_id'],
  ['customers', 'file_id'],
  ['machinery', 'file_id'],
  ['contracts', 'file_id'],
  ['timesheets', 'file_id'],
  ['expenses', 'file_id'],
  ['expense_scans', 'file_id'],
  ['settlement_scans', 'file_id'],
];
/**
 * Delete a stored file when, and only when, no row of the office points at it any more. Returns
 * whether the bytes were removed.
 */
export async function pruneFile(db: Sql, fileId: unknown): Promise<boolean> {
  const fid = typeof fileId === 'string' && /^[0-9a-f-]{36}$/i.test(fileId) ? fileId : null;
  if (!fid) return false;
  for (const [table, column] of FILE_REFERENCES) {
    const [used] = await db.query(`SELECT 1 FROM ${table} WHERE ${column}=$1 LIMIT 1`, [fid]);
    if (used) return false;
  }
  await db.query('DELETE FROM files WHERE id=$1', [fid]);
  return true;
}
export async function storeFile(db: Sql, upload: unknown, logo: boolean) {
  const stored = await storeUpload(db, upload, {
    maxBytes: (logo ? 2 : 8) * 1024 * 1024,
    imagesOnly: logo,
  });
  return stored.id;
}
/**
 * The dashboard's header banner: an image of the office's own choosing, uploaded from the dashboard
 * itself. It is an image and nothing else — the same magic-byte check a logo passes — with room for
 * a wide photograph rather than a square logo.
 */
export async function storeBanner(db: Sql, upload: unknown) {
  const stored = await storeUpload(db, upload, { maxBytes: 5 * 1024 * 1024, imagesOnly: true });
  return stored.id;
}
