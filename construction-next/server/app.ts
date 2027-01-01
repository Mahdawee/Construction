import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import { existsSync } from 'node:fs';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { basename, join, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { PassThrough } from 'node:stream';
import type ExcelJS from 'exceljs';
import { openAsBlob } from 'node:fs';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  PREF_KEYS,
  accountKinds,
  currencies,
  fieldFor,
  roles,
  type Field,
  type Module,
} from '../shared/catalog';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../shared/audit';
import { MOVEMENT_LABEL } from '../shared/movements';
import { financeLines, financeReader } from '../shared/finance';
import { digits, formatFixed } from '../shared/values';
import { audit, bind, openDb, type Database, type Row, type Sql } from './db';
import { clearData, createFirstAdmin } from './seed';
import { SMOKE_USER } from './smoke';
import {
  inspectBackup,
  lastRestore,
  pendingRestore,
  stageRestore,
  visibleBackups,
  writeBackup,
} from './backup';
import { undoApply, undoList } from './undo';
import { LicenseError } from './license/crypto';
import type { LicenseGate } from './license/gate';
import { say, serverLang } from './messages';
import { cleanAppName } from '../shared/brand';
import { renameManifest, renameOfflineNotice } from './brand-assets';
import type { LicenseStatus } from '../shared/licensing';
import {
  AppError,
  admin,
  cookieName,
  currentActor,
  fail,
  hashPassword,
  id,
  limit,
  loginSession,
  logoutSession,
  obj,
  officeCalendar,
  pruneFile,
  projectAccess,
  requireActor,
  searchTerm,
  sortKey,
  storeBanner,
  text,
  username,
  verifyPassword,
  visibleProjects,
  writer,
  type Actor,
} from './guard';
import { scanFile, scanSummary } from './scans';
import {
  listSettlements,
  settlementDetail,
  settlementPreview,
  saveSettlement,
  archiveSettlement,
} from './settlements';
import {
  filter,
  fullRecord,
  lookup,
  recordArchive,
  recordGet,
  recordList,
  recordSave,
  oneProject,
  recordTotals,
  peekCounter,
  reviewExpense,
  scope,
  refSpec,
  spec,
  specFor,
} from './records';
import {
  accountLedger,
  accountSummary,
  cashBook,
  contractLedger,
  fuelReport,
  overview,
  pendingReviews,
} from './reports';

const params = (req: FastifyRequest) => req.params as Record<string, string>;
/** The folder the office can open in its file manager, shown on the backup screen. */
const backupDirectoryLabel = () => join(homedir(), 'Bonyaad', 'backups');
const query = (req: FastifyRequest) => req.query as Record<string, unknown>;
const quoteName = (name: string) =>
  encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const UPLOAD_LIMIT = 12 * 1024 * 1024;
const USER_FIELDS = 'id,username,name,email,phone,role,active,last_login,version';
// The activity log's wording lives in `shared/audit.ts` so the interface and the server's search
// agree on it; this alias keeps the Dari copy that the log has always returned.
const actions: Record<string, string> = Object.fromEntries(
  Object.entries(AUDIT_ACTIONS).map(([key, labels]) => [key, labels.fa]),
);
/** Keys whose wording in any language contains the search term, so search matches what is read. */
const matchedKeys = (table: Record<string, Record<string, string>>, term: string | null) => {
  // `searchTerm` wraps the term in `%` wildcards and escapes LIKE metacharacters; the wording is
  // compared as plain text.
  const plain = term
    ?.slice(1, -1)
    .replace(/\\([\\%_])/g, '$1')
    .toLocaleLowerCase();
  return plain
    ? Object.keys(table).filter((key) =>
        Object.values(table[key]).some((v) => v.toLocaleLowerCase().includes(plain)),
      )
    : null;
};
const matchedActions = (term: string | null) => matchedKeys(AUDIT_ACTIONS, term);
const matchedEntities = (term: string | null) => matchedKeys(AUDIT_ENTITIES, term);
const exportType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// The spreadsheet library is read on first use rather than when the server boots. Importing it at
// the top cost ~300 ms of every start — a wait the office met before the sign-in screen appeared —
// and no start needs it: a sheet is only written or read when somebody exports or imports one. The
// module is cached after the first load, so every later export pays nothing.
let excelBook: Promise<typeof import('exceljs')> | null = null;
// The package is CommonJS, so the namespace a dynamic import hands back carries the library under
// `default`; a bundler that inlines it may hand back the named exports directly. Both are the same
// object, and this reads whichever one arrived.
const spreadsheet = () =>
  (excelBook ??= import('exceljs').then(
    (m) =>
      ((m as unknown as { default?: typeof import('exceljs') }).default ?? m) as typeof import('exceljs'),
  ));

function xlsx(
  res: FastifyReply,
  name: string,
  fill: (book: ExcelJS.stream.xlsx.WorkbookWriter, closed: () => boolean) => Promise<void>,
) {
  const stream = new PassThrough();
  // The name carries both scripts: an old client keeps the Latin one, and the office's file manager
  // shows the Persian one.
  const persian = encodeURIComponent(`${name}.xlsx`);
  res
    .header('Content-Disposition', `attachment; filename="${name}.xlsx"; filename*=UTF-8''${persian}`)
    .header('Access-Control-Expose-Headers', 'Content-Disposition')
    .type(exportType)
    .send(stream);
  void (async () => {
    const ExcelJS = await spreadsheet();
    const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream, useStyles: true });
    await fill(book, () => stream.destroyed);
    if (!stream.destroyed) await book.commit();
  })().catch(() => stream.destroy(new Error('Export interrupted')));
  return res;
}
function workbookSheet(book: ExcelJS.stream.xlsx.WorkbookWriter, title: string, headers: string[]) {
  const sheet = book.addWorksheet(title, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  sheet.columns = headers.map((h) => ({ width: Math.max(18, Math.min(38, h.length + 8)) }));
  const row = sheet.addRow(headers);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF183147' } };
  row.commit();
  return sheet;
}
/** The columns a section exports: what the table shows, plus every field of its form. */
function fieldsForExport(key: string, m: Module) {
  // A retired field is not on the form, so its column holds a copy of what the one box wrote: an
  // exported sheet with both columns carried the same sentence twice, under two headings that read as
  // the same question. The sheet keeps the one the office sees; the database keeps both.
  return [
    ...new Set([
      ...m.columns,
      ...m.fields.filter((f) => !f.retired).map((f) => f.key),
      ...(m.fields.some((f) => f.key === 'currency') || key === 'payroll' ? ['currency'] : []),
    ]),
  ];
}
/** A document written by a machine, not a list to be filled from a sheet. */
const importable = (key: string) =>
  ![
    'company',
    'payroll',
    'projects',
    'sarafi',
    'categories',
    'contracts',
    'accounts',
    'credits',
    'settlements',
    'settlement_sheets',
  ].includes(key);
/** One cell of a CSV, safe in Excel: no leading formula, no stray quote, no broken line. */
function csvCell(cell: string) {
  const text = String(cell ?? '').replace(/[\r\n]+/g, ' ');
  // A leading =, +, - or @ would be read as a formula by a spreadsheet: prefix a quote.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
async function csvRows(
  sql: Sql,
  m: Module,
  pid: number | null | 'all',
  q: Row,
  columns: string[],
  allowed: number[] = [],
  /** Named projects, for a merged file (which must say which project each row belongs to). */
  projectNames?: Map<number, string>,
): Promise<{ rows: string[][]; truncated: boolean }> {
  const out: string[][] = [
    (projectNames ? ['پروژه', ...columns] : columns).map((k) =>
      k === 'currency' ? 'واحد پولی' : k === 'پروژه' ? k : fieldFor(m, k).label,
    ),
  ];
  let before: null | string | number = null,
    truncated = false,
    // `out` already holds the header row, so counting `out.length` against the document cap cut the
    // file one row short and reported it as complete: a sheet of exactly 50,000 documents came out as
    // 49,999 with no note, and 50,001 was cut at 50,000 without one. The documents are counted on
    // their own.
    exported = 0;
  do {
    const page = await recordList(sql, m, pid, { ...q, before, limit: 1000 }, 1000, false, allowed);
    for (const row of page.rows) {
      // A CSV handed to a bookkeeper is read in a spreadsheet, so the money column holds the same
      // figure the Excel export shows — ۱۶۰٬۰۰۰ افغانی, not 16000000. The two files used to disagree
      // by a factor of a hundred, and the CSV was the one that looked wrong on the page.
      if (exported === 50000) {
        truncated = true;
        break;
      }
      out.push(
        (projectNames ? ['پروژه', ...columns] : columns).map((k) => {
          if (k === 'پروژه') return projectNames?.get(Number(row.project_id)) ?? '';
          const f = fieldFor(m, k),
            v = row[k];
          if (v == null) return '';
          if (f.type === 'ref') return String(row[k + '_label'] ?? v);
          if (f.type === 'option') return f.options?.find(([val]) => val === v)?.[1] ?? String(v);
          if (f.type === 'bool') return v ? 'بلی' : 'نخیر';
          if (f.type === 'money' || f.type === 'decimal' || f.type === 'rate')
            return String(asNumber(String(v), f.type === 'rate' ? 4 : 2));
          return String(v);
        }),
      );
      exported++;
    }
    before = page.next;
    if (exported === 50000 && before) truncated = true;
  } while (before !== null && !truncated);
  // A cut-off file is stated in the file itself, exactly as the Excel sheet states it: a file that
  // stops at a round number without a word about it looks complete, and the total read from it is
  // silently wrong.
  if (truncated) out.push(['حداکثر ۵۰٬۰۰۰ سند؛ برای ادامه، فیلتر دقیق‌تر انتخاب کنید.']);
  return { rows: out, truncated };
}
/**
 * An uploaded sheet as the records it describes: the header row names the fields (by the labels the
 * export writes) and every following row becomes one record, with its line number for the message
 * that comes back if the server refuses it.
 */
/** Marks the example row in a downloaded template, so importing it untouched writes nothing. */
const TEMPLATE_MARK = 'ردیف نمونه — پاک شود';
/**
 * The day a spreadsheet shows for a date cell. Excel stores a date as midnight UTC, and a reader in
 * Kabul (UTC+4:30) would otherwise see the previous day if the cell were shifted into local time —
 * so the cell's own calendar day is what is read, never a converted instant.
 */
function localDay(date: Date, width = 10) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, width);
}
/**
 * A date cell reaches this point as text once the workbook is loaded, and a spreadsheet writes a date
 * as an instant. Checking the text alone refused the office's own dates («تاریخ معتبر نیست»), so the
 * day it shows is taken here — as written, never converted to another time zone.
 */
function readDay(v: unknown): unknown {
  if (v instanceof Date) return localDay(v);
  if (typeof v !== 'string') return v;
  const iso = /^(\d{4})-(\d{2})-(\d{2})T/.exec(v.trim());
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : v;
}
/**
 * A month cell written as text: either the plain month an office types, or the ISO instant a
 * spreadsheet cell serialises to. The month is taken as written, never converted.
 */
function dayText(text: string, width: number) {
  const iso = /^(\d{4}-\d{2}-\d{2})T/.exec(text);
  return iso ? iso[1].slice(0, width) : text.slice(0, width);
}
function sheetRows(
  sheet: ExcelJS.Worksheet,
  m: Module,
  max = 1000,
): { lines: [number, Row][]; marked: number; overflow: boolean; present: Set<string> } {
  const labels = new Map<string, string>();
  for (const f of [...m.fields, ...m.columns.map((k) => fieldFor(m, k))])
    if (!labels.has(f.label)) labels.set(f.label, f.key);
  const header = (sheet.getRow(1).values as unknown[]).slice(1).map((v) => String(v ?? '').trim());
  const keys = header.map((h) => labels.get(h) ?? null);
  // A merged export carries a «پروژه» column that is not a field of the section. Its rows used to be
  // imported silently into whichever project the page had picked, with the column dropped — the same
  // sheet, filed in the wrong books, and nothing said. The rows of a merged file name their project,
  // and only that project may receive them, so the reader is told to use a single project's file.
  if (header.includes('پروژه'))
    fail(
      400,
      'این برگه خروجی «همهٔ پروژه‌ها» است و ستون پروژه دارد؛ برای وارد کردن، خروجی یک پروژه را بگیرید یا ستون «پروژه» را بردارید.',
    );
  if (!keys.some(Boolean)) fail(400, 'عنوان ستون‌ها با قالب این بخش نمی‌خواند؛ نخست خروجی اکسل بگیرید.');
  // A required column absent from the sheet can never be filled: every row would be refused one by
  // one with «enter …», which reads like a mistake in the rows rather than in the headers. The sheet
  // is told once, by name, before a single row is read.
  const missing = m.fields.filter((f) => f.required && !keys.includes(f.key)).map((f) => f.label);
  if (missing.length)
    fail(
      400,
      `این ستون‌ها در برگه نیستند: ${missing.map((label) => label).join('، ')}. عنوان ستون‌ها را از «قالب ورودی» بردارید.`,
    );
  const lines: [number, Row][] = [];
  // A row the template marked is its own example or its note, never a record to import. It is counted
  // so that an office which typed its data *over* the example row is told why nothing arrived,
  // instead of reading «هیچ ردیف داده‌ای ندارد» beside a sheet that looks full.
  let marked = 0,
    // A sheet with more rows than one import may carry used to be cut at the thousandth row without a
    // word: the office saw «۱۰۰۰ سطر وارد شد» above a file it had filled with ۱۰۴۰ and kept the rest
    // in Excel, unaware. The overflow is counted here and refused below, so a partial import is
    // impossible — the reader is told to split the file instead of silently losing rows.
    overflow = false;
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    if (lines.length >= max) {
      // Only a row that really holds something counts as overflow; blank trailing rows in a used
      // spreadsheet are not data and must not refuse a file.
      if ((row.values as unknown[]).some((v) => String(v ?? '').trim() !== '')) overflow = true;
      return;
    }
    if ((row.values as unknown[]).some((v) => String(v ?? '').includes(TEMPLATE_MARK))) {
      marked += 1;
      return;
    }
    const data: Row = {};
    (row.values as unknown[]).slice(1).forEach((raw, i) => {
      const field = keys[i] ? fieldFor(m, keys[i]!) : null;
      if (!field) return;
      // A rich-text cell and a formula both count as their displayed text — and a date is read from
      // its own value. An Excel date cell is an object, and reading it through the text branches
      // turned it into an empty string: the office typed a date and the import answered «enter the
      // date». A date cell is now read as the day it shows.
      const raw2 = raw as {
        text?: string;
        result?: unknown;
        richText?: { text: string }[];
        value?: unknown;
      } | null;
      // `??` would stop at the empty string a date cell carries in `text`, so each form is tested for
      // content: the displayed text first, then a formula's result, then the cell's own value.
      const first = (...options: unknown[]) => options.find((o) => o != null && o !== '') ?? '';
      const value =
        raw2 && typeof raw2 === 'object'
          ? // An object that is neither rich text nor a formula is the cell's own value, written as a
            // date, a number or a hyperlink. It used to be read as an empty cell.
            !Array.isArray(raw2.richText) && raw2.text == null && raw2.result == null
            ? first(raw)
            : first(
                raw2.richText?.map((x) => x.text).join(''),
                raw2.text,
                raw2.result == null ? null : String(raw2.result),
                raw2.value,
              )
          : raw;
      if (value == null || value === '') return;
      // A numeric cell is written as the number it is, not through JavaScript's float-to-string
      // conversion: 0.1 + 0.2 typed by a spreadsheet, and any value a sheet stores as a double, came
      // through as `160000.00000000003` and was refused as «too many decimals».
      const text =
        typeof value === 'number' && Number.isFinite(value)
          ? value.toFixed(2).replace(/\.?0+$/, '')
          : String(value).trim();
      if (!text) return;
      if (field.type === 'option')
        data[field.key] =
          field.options?.find(([, label]) => label === text)?.[0] ??
          field.options?.find(([code]) => code === text)?.[0] ??
          text;
      else if (field.type === 'bool') data[field.key] = /^(بلی|بله|yes|true|1)$/i.test(text);
      else if (field.type === 'ref')
        // A reference is written by its name; the numeric id still works.
        data[field.key] = /^\d+$/.test(text) ? text : `=${text}`;
      // A date reaches this point either as a Date or as the instant a Date serialises to, so both
      // forms are read as the day the sheet shows. A month cell keeps its own width.
      else if (field.type === 'date') data[field.key] = readDay(value);
      else if (field.type === 'month')
        data[field.key] = value instanceof Date ? localDay(value, 7) : dayText(text, 7);
      else data[field.key] = text;
    });
    if (Object.keys(data).length) lines.push([index, data]);
  });
  // The fields whose column this sheet actually carries. A required column that is *missing* keeps the
  // form's default (an older, narrower sheet still imports); a required column that is *there* and left
  // blank in a row is a mistake in that row, and is reported instead of quietly taking the default —
  // which is how an exchange row with both currency cells empty became «AFN → USD» and a receipt with
  // no currency became افغانی, with no word to the office.
  return { lines, marked, overflow, present: new Set(keys.filter((k): k is string => Boolean(k))) };
}
/**
 * A named reference inside the same project (or a shared list such as the exchange offices).
 *
 * A reference can be named two ways, and both are written by this app: the plain name, which the
 * import guide asks for, and the label an export shows — «U6 · مؤسسهٔ حیدری ساخت» or
 * «CT-011 · دیوار احاطه». Matching only the name meant an office that exported its sheet, edited it
 * and handed it back was told its own records do not exist, so both spellings are accepted here and
 * the exact name still wins. A contract has a title, not a name, and naming the column after the
 * module is what keeps one query honest for every referenced section.
 */
async function referenceByName(sql: Sql, user: Actor, f: Field, name: string, project: unknown) {
  const target = refSpec(f.ref!),
    column = f.ref === 'contracts' ? 'title' : 'name',
    label = f.ref === 'contracts' ? `concat(r.doc_no, ' · ', r.${column})` : null,
    scoped = target.scope ? 'TRUE' : 'project_id=$2';
  const [found] = await sql.query(
    `SELECT r.id FROM ${target.table} r
      WHERE ${scoped} AND r.archived_at IS NULL AND (r.${column}=$1${label ? ` OR ${label}=$1` : ''})
      ORDER BY (r.${column}=$1) DESC, r.id LIMIT 1`,
    target.scope ? [name] : [name, await projectAccess(sql, user, project)],
  );
  return found ? (found.id as number) : null;
}
/**
 * What a database error means to the person who caused it. A form and an import row fail for the same
 * reasons — a duplicated code, a broken reference, a value too large — so both read the same sentence
 * instead of one of them showing the database's own English text.
 */
function databaseMessage(code: string | undefined): { status: number; message: string } | null {
  if (code === '23505') return { status: 409, message: 'این کد، نمبر یا نام قبلاً ثبت شده است.' };
  if (['23503', '23502', '23514', '22003', '22008', '22P02'].includes(code ?? ''))
    return {
      status: 400,
      message: 'اطلاعات با قواعد این رکورد سازگار نیست. مقادیر و ارتباط‌ها را بررسی کنید.',
    };
  return null;
}
function error_log(e: Error, req: FastifyRequest) {
  console.error(JSON.stringify({ url: req.url, code: (e as { code?: string }).code, message: e.message }));
}
/** A stored figure as a whole number of its own unit. A count column comes back from the database as
 * `2500.00` for the hundredths it is stored in, so the trailing zeros are dropped before the figure is
 * read; a rate column is already whole. */
function storedUnits(s: unknown) {
  return String(s ?? '0').replace(/\.0+$/, '');
}
function asNumber(s: string, places = 2) {
  const exact = formatFixed(storedUnits(s), places).replace('−', '-');
  return String(s).replace(/^-/, '').length <= 15 ? Number(exact) : exact;
}

interface AppOptions {
  demo?: boolean;
  license?: LicenseGate;
  local?: { token: string };
  /**
   * A single-process office on this machine (the installed app, `start:embedded`, or the Windows
   * launcher). It activates through the licence page, shows the first-admin screen, and never
   * accepts a public binding — with or without the desktop launch token.
   */
  installation?: boolean;
  dist?: string;
  logger?: boolean;
}
const LOCAL_COOKIE = 'bonyaad_desktop';
const demoLicense: LicenseStatus = {
  mode: 'demo',
  active: true,
  reason: 'demo',
  renewal: 'manual',
  canImport: false,
};
const publicRoutes = new Set([
  '/api/health',
  '/api/brand', // the office's name for the product: the tab and the sign-in screen need it first
  '/api/session', // tells the UI whether the first local admin still has to be created
  '/api/license/status',
  '/api/license/import',
  '/api/license/renew',
  '/api/desktop/connect',
  '/api/license/trial',
]);
function matchesToken(v: unknown, token: string) {
  return (
    typeof v === 'string' &&
    /^[A-Za-z0-9_-]{43}$/.test(v) &&
    timingSafeEqual(Buffer.from(v), Buffer.from(token))
  );
}
export async function buildApp(db: Database, opts: AppOptions) {
  // `demo` + `license` is the opt-in licensed demo: demo data, real activation gate.
  if (!opts.demo && !opts.license) throw new Error('Choose an isolated demo or a licensed installation.');
  if (opts.demo && opts.local) throw new Error('The desktop launch token requires an office database.');
  if (opts.local && !/^[A-Za-z0-9_-]{43}$/.test(opts.local.token))
    throw new Error('Invalid desktop launch token.');
  // Anything that is not a shared server is a local installation: it owns the licence of this
  // machine, so the trial, the import box and the first-admin screen are all available.
  const local = Boolean(opts.local) || Boolean(opts.installation);
  const [installation] = await db.query('SELECT mode FROM app_installation WHERE singleton');
  if (installation?.mode !== (opts.demo ? 'demo' : 'office'))
    throw new Error('Application mode does not match the database.');
  const status = () => {
    const value = opts.license?.status(local) ?? demoLicense;
    return local ? { ...value, desktop: true } : { ...value, licenseId: undefined, label: undefined };
  };
  const app = Fastify({
    logger: opts.logger
      ? { level: 'info', redact: ['req.headers.cookie', 'res.headers.set-cookie'] }
      : false,
    trustProxy: !opts.local && process.env.TRUST_PROXY === '1' ? 'loopback' : false,
    bodyLimit: 1024 * 1024,
    requestTimeout: 30000,
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  app.addHook('onRequest', async (req, res) => {
    res
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'same-origin')
      // The app uses no camera, microphone, location, payment or USB: saying so stops a borrowed
      // browser profile from prompting for them.
      .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()')
      // Cross-origin isolation headers: nothing the office loads comes from another origin, and the
      // browser is told so, which also blocks a cross-origin window from embedding a document.
      .header('Cross-Origin-Opener-Policy', 'same-origin')
      .header('Cross-Origin-Resource-Policy', 'same-origin');
    // A shared server behind TLS learns that it must stay on HTTPS for a year. A local installation
    // speaks plain HTTP to 127.0.0.1, where HSTS would be wrong (and ignored anyway).
    const secure =
      req.protocol === 'https' || (req.headers['x-forwarded-proto'] as string | undefined) === 'https';
    if (secure && !opts.local)
      res.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (!opts.demo) res.header('X-Frame-Options', 'DENY');
    if (opts.local) {
      // The native window speaks to its own local process; no proxy or arbitrary Host is trusted.
      const port = (app.server.address() as AddressInfo | null)?.port;
      const host = `127.0.0.1:${port}`;
      if (
        !port ||
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== `http://${host}`)
      )
        fail(403, 'فقط کلاینت محلی می‌تواند به این نصب وصل شود.');
    }
    // Compare the matched Fastify route (not a user-supplied path prefix) to avoid alternate-path bypasses.
    const route = req.routeOptions.url;
    if (route?.startsWith('/api/')) {
      res.header('Cache-Control', 'no-store');
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-bonyaad-request'] !== '1')
        fail(403, 'درخواست تأیید نشد. صفحه را دوباره باز کنید.');
      if (
        opts.local &&
        route !== '/api/desktop/connect' &&
        !matchesToken(req.cookies[LOCAL_COOKIE], opts.local.token)
      )
        fail(401, 'برنامهٔ ویندوز را دوباره از میانبر باز کنید.');
      if (!publicRoutes.has(route) && !status().active)
        fail(423, 'مجوز فعال نیست؛ از کارفرما فایل مجوز معتبر بگیرید.');
    }
  });
  app.setErrorHandler((error, resReq, res) => {
    const e = error as Error & { code?: string; statusCode?: number };
    // The client asks for its own language, so a rejected form speaks the reader's language.
    const lang = serverLang(resReq.headers['x-bonyaad-lang']);
    const send = (status: number, message: string) => res.code(status).send({ error: say(lang, message) });
    if (e instanceof LicenseError) return send(e.kind === 'integrity' ? 423 : 400, e.message);
    if (e instanceof AppError) return send(e.statusCode, e.message);
    if (['40001', '40P01', '55P03'].includes(e.code ?? ''))
      return send(409, 'عملیات همزمان انجام شد. تازه کنید و دوباره تلاش کنید.');
    if (e.code === '57014')
      return send(503, 'راپور طول کشید. بازهٔ کوتاه‌تر یا فیلتر دقیق‌تر انتخاب کنید.');
    const known = databaseMessage(e.code);
    if (known) {
      if (known.status >= 500 || process.env.DEBUG_SQL || local) error_log(e, resReq);
      return send(known.status, known.message);
    }
    if (e.statusCode && e.statusCode < 500)
      return send(
        e.statusCode,
        e.statusCode === 429
          ? 'تعداد درخواست‌ها زیاد است؛ چند دقیقه بعد دوباره تلاش کنید.'
          : e.statusCode === 413
            ? 'حجم فایل یا درخواست بیش از حد مجاز است.'
            : 'درخواست معتبر نیست.',
      );
    if (process.env.DEBUG_SQL === '1') resReq.log.error(e);
    else resReq.log.error({ code: e.code ?? 'internal' }, 'Request failed');
    return res.code(500).send({ error: 'خطای داخلی رخ داد. دوباره تلاش کنید.' });
  });
  const actor = (req: FastifyRequest) => requireActor(db, req);
  const inSnapshot = <T>(fn: (sql: import('./db').Sql) => Promise<T>) =>
    db.transaction(async (sql) => {
      if (db.engine === 'postgres')
        await sql.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      return fn(sql);
    });
  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });
  app.get('/api/license/status', async () => status());
  // The name this installation goes by — the office's own, or the built-in one. It is public on
  // purpose and carries nothing else: the sign-in screen, the licence face and the browser tab all
  // have to say it before anyone has signed in, and a name is not a secret.
  const officeName = async (): Promise<string | null> => {
    const [row] = await db.query<{ app_name?: string | null }>('SELECT app_name FROM company WHERE id=1');
    return cleanAppName(row?.app_name);
  };
  app.get('/api/brand', async () => ({ name: await officeName() }));
  app.post(
    // A local installation may try the product for 7 days before a lease is bought. The start
    // second is sealed into the same tamper-evident checkpoint, and only the desktop build may
    // ask for it: a shared server is licensed by the server owner, not by each visitor.
    '/api/license/trial',
    { bodyLimit: 512, config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } },
    async () => {
      const licence = opts.license;
      if (!local || !licence) fail(403, 'دورهٔ آزمایشی فقط در نصب محلی در دسترس است.');
      return licence!.startTrial();
    },
  );
  // The sample office is used to try the whole workspace against a year of books and a hundred
  // staff. Getting into that account must not need a hand-typed name: while a demo installation is
  // running, the launcher may ask for the sample administrator itself, exactly as `/api/demo` does
  // for the small showcase office.
  if (opts.demo)
    app.post(
      '/api/demo/smoke',
      { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } },
      async (req, res) => {
        const [smoke] = await db.query(
          "SELECT id FROM users WHERE username=$1 AND role='super_admin' AND active AND archived_at IS NULL",
          [SMOKE_USER],
        );
        if (!smoke) return fail(404, 'دفتر نمونهٔ بزرگ در این نصب برابر نشده است.');
        await db.transaction((tx) => loginSession(tx, req, res, smoke.id, true));
        return { ok: true };
      },
    );
  app.post(
    '/api/license/renew',
    { bodyLimit: 2048, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      // Renewal spends this installation's own enrolled credential, so the request itself carries no
      // secret — and an anonymous caller could still make the office knock on the issuer's door as
      // often as it liked, for nothing. A shared server therefore asks the caller to be signed in; a
      // local installation keeps the one anonymous caller it needs, the activation screen, which
      // comes before any session exists.
      // A local installation keeps the anonymous caller the activation screen needs — and only
      // that one: once the licence is active there is no activation screen to speak for, and a
      // renewal is a signed-in administrator's request.
      if (!local) await requireActor(db, req);
      else if (status().active) admin(await requireActor(db, req));
      await opts.license?.renew(true);
      return status();
    },
  );
  if (opts.local) {
    app.post(
      '/api/desktop/connect',
      { bodyLimit: 1024, config: { rateLimit: { max: 8, timeWindow: '1 minute' } } },
      async (req, res) => {
        const body = obj(req.body);
        if (!matchesToken(body.token, opts.local!.token))
          return fail(401, 'نشست کلاینت معتبر نیست. برنامه را دوباره باز کنید.');
        res.setCookie(LOCAL_COOKIE, opts.local!.token, {
          path: '/',
          httpOnly: true,
          sameSite: 'strict',
          secure: false,
        });
        return { ok: true };
      },
    );
  }
  if (local) {
    app.post(
      '/api/license/import',
      { bodyLimit: 16 * 1024, config: { rateLimit: { max: 8, timeWindow: '1 minute' } } },
      async (req) => {
        // The signed file is its own authorisation: it names this machine, and only the publisher can
        // produce one. Installing it decides how long the office keeps working, so a signed-in reader
        // must be an administrator to hand one over — while the activation screen, which has no
        // session yet, is the one caller that may do it anonymously.
        // The anonymous caller is the activation screen, which only exists while the licence is
        // inactive. An active installation answers an import to a signed-in administrator alone.
        if (req.cookies[cookieName] || status().active) admin(await requireActor(db, req));
        await opts.license!.activate(obj(req.body).file);
        return status();
      },
    );
    app.post(
      '/api/setup',
      { bodyLimit: 4096, config: { rateLimit: { max: 8, timeWindow: '5 minutes' } } },
      async (req) => {
        if (!status().active) fail(423, 'مجوز فعال نیست؛ از کارفرما فایل مجوز معتبر بگیرید.');
        return createFirstAdmin(db, obj(req.body));
      },
    );
  }
  // ── «داده‌های نمونه و صفر کردن» ────────────────────────────────────────────────────────────────
  // Installs a sample ledger that covers every section, clears it again, or empties the whole
  // installation, so the app can be tried and demonstrated before it is finished. It is reachable
  // only on a local installation (the installed app or `start:embedded`), needs the administrator's
  // own password for anything destructive, and takes a verified backup before it touches a row.
  const labRoutes = local && db.engine === 'embedded' && db.path;
  const dataLab = async (
    req: FastifyRequest,
    action: 'fill' | 'clear' | 'reset',
  ): Promise<{ backup: string | null; samples: boolean }> => {
    const u = await actor(req);
    // Emptying or refilling an installation is the owner's decision, not every bookkeeper's.
    admin(u);
    if (!labRoutes) fail(403, 'بخش داده‌های نمونه فقط در نصب محلی در دسترس است.');
    const body = obj(req.body);
    if (String(body.confirm ?? '') !== 'DATALAB') fail(400, 'تأیید عملیات ارسال نشد.');
    // A password, not just a click: emptying an installation cannot be undone by accident.
    const [account] = await db.query('SELECT password_hash FROM users WHERE id=$1', [u.id]);
    if (!(await verifyPassword(body.password, account?.password_hash)))
      fail(403, 'رمز عبور شما درست نیست.');
    const directory = join(homedir(), 'Bonyaad', 'backups');
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const file = join(
      directory,
      `bonyaad-before-${action}-${new Date().toISOString().replace(/[:.]/g, '-')}.tar.gz`,
    );
    // The archive is written and read back before anything changes: a failed backup stops the reset.
    const archive = await db.dumpDataDir!();
    await writeFile(file, Buffer.from(await archive.arrayBuffer()), { mode: 0o600 });
    const check = await openDb({
      path: join(directory, `.verify-${process.pid}`),
      loadDataDir: await openAsBlob(file),
    });
    try {
      await check.query('SELECT 1 FROM schema_migrations LIMIT 1');
    } finally {
      await check.close();
      await rm(join(directory, `.verify-${process.pid}`), { recursive: true, force: true });
    }
    // «نصب نمونه» empties first and then writes a fresh ledger; «حذف نمونه» empties the ledger and
    // keeps the company card; «صفر کردن» empties everything and puts the company card back to blank,
    // so the office starts on the first-run screen instead of on a filled sample ledger.
    const samples = action === 'fill';
    await db.transaction((sql) => clearData(sql, { samples, company: action === 'reset' }));
    await audit(db, u.id, 'data_reset', 'installation', null, null, null, { samples, action });
    return { backup: basename(file), samples };
  };
  app.post('/api/data-lab/fill', async (req) => dataLab(req, 'fill'));
  app.post('/api/data-lab/clear', async (req) => dataLab(req, 'clear'));
  app.post('/api/data-lab/reset', async (req) => dataLab(req, 'reset'));
  // The office's own interface settings. The window keeps a copy in localStorage and posts it here
  // after each change; on start the interface asks for this copy first, so the language, calendar and
  // theme survive a new browser profile, a reinstalled window or a recycled loopback port.
  app.get('/api/prefs', async (req) => {
    const user = await actor(req);
    const [row] = await db.query('SELECT prefs FROM ui_prefs WHERE "user"=$1', [user.id]);
    return { prefs: row?.prefs ?? null };
  });
  app.put(
    '/api/prefs',
    { bodyLimit: 4096, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req) => {
      const user = await actor(req);
      const input = obj(req.body).prefs;
      if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'تنظیمات معتبر نیست.');
      // Only the known settings are stored, and only as short scalars: this endpoint must never
      // become a place to park arbitrary data.
      const raw = input as Record<string, unknown>;
      const clean: Record<string, string | number | boolean> = {};
      for (const key of PREF_KEYS) {
        const value = raw[key];
        if (value === undefined) continue;
        if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value;
        else if (typeof value === 'boolean') clean[key] = value;
        else if (typeof value === 'string' && value.length <= 40) clean[key] = value;
      }
      // A save that changes nothing still sends valid values, so `clean` is filled by it; an empty
      // `clean` means every value was unknown or out of range, and that is refused rather than
      // quietly accepted as «nothing to do».
      if (!Object.keys(clean).length) fail(400, 'تنظیمات معتبر نیست.');
      // The request names the settings it changed; a setting it does not name keeps what it had.
      // The row used to be replaced whole, so a save from one screen — a language, a calendar —
      // quietly wiped every other choice stored beside it.
      await db.transaction(async (sql) => {
        const [row] = await sql.query<{ prefs?: Record<string, unknown> | null }>(
          'SELECT prefs FROM ui_prefs WHERE "user"=$1 FOR UPDATE',
          [user.id],
        );
        const stored =
          row?.prefs && typeof row.prefs === 'object' && !Array.isArray(row.prefs) ? row.prefs : {};
        const merged: Record<string, unknown> = { ...stored };
        for (const [key, value] of Object.entries(clean)) merged[key] = value;
        await sql.query(
          `INSERT INTO ui_prefs("user",prefs) VALUES($1,$2)
           ON CONFLICT ("user") DO UPDATE SET prefs=$2, updated_at=now()`,
          [user.id, JSON.stringify(merged)],
        );
      });
      return { ok: true };
    },
  );
  app.get('/api/session', async (req) => {
    const user = await currentActor(db, req);
    // Public so the UI can ask whether a first admin exists; it never carries data while locked.
    // «اولین مدیر» is a local-installation screen only: on a shared server the flag is always false
    // (its first admin is made by the installer), so an anonymous caller learns nothing about
    // whether the user table is empty. The key is always present — the locked screen reads it first.
    const setupRequired = async () => local && !(await db.query('SELECT 1 FROM users LIMIT 1')).length;
    if (!status().active)
      return {
        user: null,
        demo: Boolean(opts.demo),
        projects: [],
        company: null,
        locked: true,
        setupRequired: await setupRequired(),
      };
    if (!user)
      return {
        user: null,
        demo: Boolean(opts.demo),
        projects: [],
        company: null,
        setupRequired: await setupRequired(),
      };
    // The shell needs both the company header and the project list; neither depends on the other.
    // The office's calendar rides with the session: it decides which *days* a month means, so every
    // screen that draws a month — attendance, payroll, a hire — has to know it before its first request.
    const [[company], projects] = await Promise.all([
      db.query(
        `SELECT name,address,phone,version,calendar,app_name,file_id IS NOT NULL AS logo,
                banner_id IS NOT NULL AS banner,
                left(md5(coalesce(banner_id::text,'')),8) AS banner_key
           FROM company WHERE id=1`,
      ),
      visibleProjects(db, user),
    ]);
    return { user, demo: Boolean(opts.demo), projects, company };
  });
  app.post(
    '/api/login',
    { config: { rateLimit: { max: 12, timeWindow: '5 minutes' } } },
    async (req, res) => {
      const b = obj(req.body),
        userName = username(b.username);
      const [user] = await db.query(
        'SELECT id,password_hash,active FROM users WHERE username=$1 AND archived_at IS NULL',
        [userName],
      );
      const valid = await verifyPassword(b.password, user?.password_hash);
      if (!valid || !user?.active) {
        await audit(db, null, 'login_failed', 'auth', null, null, null, { username: userName });
        return fail(401, 'نام کاربری یا رمز عبور درست نیست.');
      }
      await db.transaction((sql) => loginSession(sql, req, res, user.id, opts.demo));
      return { ok: true };
    },
  );
  if (opts.demo)
    app.post(
      '/api/demo',
      { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
      async (req, res) => {
        const [demo] = await db.query(
          "SELECT id FROM users WHERE username='demo' AND role='super_admin' AND active AND archived_at IS NULL",
        );
        if (!demo) return fail(503, 'حساب آزمایشی فعال نیست.');
        await db.transaction((tx) => loginSession(tx, req, res, demo.id, true));
        return { ok: true };
      },
    );
  app.post('/api/logout', async (req, res) => {
    await db.transaction((tx) => logoutSession(tx, req, res, opts.demo));
    return { ok: true };
  });
  app.patch('/api/profile', async (req, res) => {
    const u = await actor(req),
      b = obj(req.body),
      name = text(b.name),
      email = text(b.email),
      phone = text(b.phone);
    if (!name) fail(400, 'نام را وارد کنید.');
    const passwordChanged = Boolean(b.password);
    const hash = passwordChanged ? await hashPassword(b.password) : null;
    const result = await db.transaction(async (sql) => {
      const [before] = await sql.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [u.id]);
      if (hash && !(await verifyPassword(b.currentPassword, before.password_hash)))
        fail(400, 'رمز فعلی نادرست است.');
      const [after] = await sql.query(
        `UPDATE users SET name=$1,email=$2,phone=$3,password_hash=coalesce($4,password_hash),version=version+1,updated_at=now() WHERE id=$5 RETURNING ${USER_FIELDS}`,
        [name, email, phone, hash, u.id],
      );
      // A new password ends every other session — that is the point of changing one — but the person
      // doing it is standing in front of this screen, and signing them out of their own window made
      // the screen empty itself while the save answered «done». Every other session goes; this one is
      // replaced by a fresh one below, after the change is committed.
      if (hash) await sql.query('DELETE FROM sessions WHERE user_id=$1', [u.id]);
      await audit(sql, u.id, 'update', 'users', u.id, null, before, after);
      return { user: after, passwordChanged };
    });
    // The fresh session carries the same cookie shape as the one the reader signed in with.
    if (hash) await loginSession(db, req, res, u.id, Boolean(opts.demo));
    return result;
  });
  app.get('/api/users', async (req) => {
    const u = await actor(req);
    admin(u);
    const q = query(req),
      size = limit(q.limit),
      term = searchTerm(q.q),
      // One paging rule for every list: the same sentence when a token is not one this list handed
      // out, and the same cap. A page size is the reader's choice, not each route's.
      raw = q.before == null || q.before === '' ? null : q.before;
    if (raw !== null && typeof raw !== 'string' && typeof raw !== 'number')
      fail(400, 'نشانگر صفحه معتبر نیست.');
    // The order the reader chose, in the same vocabulary as every other list. A name order walks
    // the person's name, a login order walks the username, and the default is newest first on the
    // id. The cursor breaks ties on the id in the same direction as the order — the text token is
    // `<value>:<id>`, with the id as its last piece because a name may hold a colon.
    const wanted = sortKey(
        q.sort,
        ['name_asc', 'name_desc', 'login_asc', 'login_desc', 'date_asc', 'date_desc'],
        '',
      ),
      byName = wanted === 'name_asc' || wanted === 'name_desc',
      byLogin = wanted === 'login_asc' || wanted === 'login_desc',
      byText = byName || byLogin,
      column = byName ? 'u.name' : byLogin ? 'u.username' : 'u.id',
      dir = wanted.endsWith('_asc') ? 'ASC' : 'DESC',
      cmp = wanted.endsWith('_asc') ? '>' : '<';
    // Each statement carries exactly the arguments it references: a prepared statement refuses a
    // list with a parameter it never uses.
    const args: unknown[] = [],
      where = ['u.archived_at IS NULL'];
    if (term) where.push(`(u.name ILIKE ${bind(args, term)} OR u.username ILIKE ${bind(args, term)})`);
    if (raw !== null) {
      const text = String(raw);
      const cut = text.lastIndexOf(':');
      if (byText) {
        if (cut < 0) fail(400, 'نشانگر صفحه معتبر نیست.');
        where.push(
          `(${column},u.id)${cmp}(${bind(args, text.slice(0, cut))}::text,${bind(args, id(text.slice(cut + 1)))}::integer)`,
        );
      } else {
        where.push(`u.id${cmp}${bind(args, id(text))}::integer`);
      }
    }
    const limitArg = bind(args, size + 1);
    const rows = await db.query(
      `SELECT ${USER_FIELDS.split(',')
        .map((f) => 'u.' + f)
        .join(',')},ARRAY(SELECT up.project_id FROM user_projects up JOIN projects p ON p.id=up.project_id
        WHERE up.user_id=u.id AND p.archived_at IS NULL ORDER BY up.project_id) AS projects
      FROM users u WHERE ${where.join(' AND ')}
      ORDER BY ${column} ${dir},u.id ${dir} LIMIT ${limitArg}`,
      args,
    );
    // The size of the user list, for a pager that can name the page count rather than only offering
    // «next» until it runs out.
    const [counted] = await db.query<{ total: number }>(
      'SELECT COUNT(*)::integer AS total FROM users u WHERE u.archived_at IS NULL AND ($1::text IS NULL OR u.name ILIKE $1 OR u.username ILIKE $1)',
      [term],
    );
    return {
      rows: rows.slice(0, size),
      next:
        rows.length > size
          ? byText
            ? `${String(rows[size - 1][byName ? 'name' : 'username'] ?? '')}:${rows[size - 1].id}`
            : rows[size - 1].id
          : null,
      size,
      total: counted?.total ?? 0,
      sort: wanted || 'date_desc',
    };
  });
  async function lockAdministrator(sql: import('./db').Sql, u: Actor) {
    if (db.engine === 'postgres') await sql.query('SELECT pg_advisory_xact_lock(728431905)');
    if (
      !(
        await sql.query(
          "SELECT id FROM users WHERE id=$1 AND role='super_admin' AND active AND archived_at IS NULL",
          [u.id],
        )
      ).length
    )
      fail(403, 'دسترسی مدیریت شما تغییر کرده است.');
  }
  async function saveUser(req: FastifyRequest, rid: number | null) {
    const u = await actor(req);
    admin(u);
    const b = obj(req.body);
    const name = text(b.name),
      uname = username(b.username),
      email = text(b.email),
      phone = text(b.phone),
      role = b.role;
    if (!name || !roles.some(([r]) => role === r) || typeof b.active !== 'boolean')
      fail(400, 'نام، نقش و وضعیت کاربر معتبر نیست.');
    if (!Array.isArray(b.projects) || b.projects.length > 5000) fail(400, 'لیست پروژه‌ها نامعتبر است.');
    const projects = [...new Set<number>((b.projects as unknown[]).map((x) => id(x, 'پروژه')))];
    const pwHash = !rid || b.password ? await hashPassword(b.password) : null;
    if (u.id === rid && (role !== 'super_admin' || !b.active))
      fail(409, 'نمی‌توانید دسترسی یا وضعیت حساب خود را محدود کنید.');
    if (opts.demo && u.id === rid && uname !== 'demo') fail(409, 'نام حساب دمو قابل تغییر نیست.');
    return db.transaction(async (sql) => {
      await lockAdministrator(sql, u);
      if (
        projects.length !==
        (
          await sql.query('SELECT id FROM projects WHERE id=ANY($1::int[]) AND archived_at IS NULL', [
            projects,
          ])
        ).length
      )
        fail(400, 'یکی از پروژه‌ها دیگر در دسترس نیست.');
      const [before] = rid
        ? await sql.query('SELECT * FROM users WHERE id=$1 AND archived_at IS NULL FOR UPDATE', [rid])
        : [];
      if (rid && !before) return fail(404, 'کاربر یافت نشد.');
      if (before && id(b.version, 'نسخهٔ رکورد') !== before.version) fail(409, 'کاربر تغییر کرده است.');
      const oldProjects = before
        ? (await sql.query('SELECT project_id FROM user_projects WHERE user_id=$1', [rid])).map(
            (p) => p.project_id,
          )
        : [];
      const [after] = rid
        ? await sql.query(
            `UPDATE users SET username=$1,name=$2,email=$3,phone=$4,role=$5,active=$6,password_hash=coalesce($7,password_hash),version=version+1,updated_at=now() WHERE id=$8 RETURNING ${USER_FIELDS}`,
            [uname, name, email, phone, role, b.active, pwHash, rid],
          )
        : await sql.query(
            `INSERT INTO users(username,name,email,phone,role,active,password_hash) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${USER_FIELDS}`,
            [uname, name, email, phone, role, b.active, pwHash],
          );
      await sql.query('DELETE FROM user_projects WHERE user_id=$1', [after.id]);
      await sql.query('INSERT INTO user_projects(user_id,project_id) SELECT $1,unnest($2::int[])', [
        after.id,
        projects,
      ]);
      if (pwHash || !b.active) await sql.query('DELETE FROM sessions WHERE user_id=$1', [after.id]);
      await audit(
        sql,
        u.id,
        rid ? 'update' : 'create',
        'users',
        after.id,
        null,
        before ? { ...before, projects: oldProjects } : null,
        { ...after, projects },
      );
      return { ...after, projects };
    });
  }
  app.post('/api/users', (req) => saveUser(req, null));
  app.patch('/api/users/:id', (req) => saveUser(req, id(params(req).id)));
  app.delete('/api/users/:id', async (req) => {
    const u = await actor(req);
    admin(u);
    const rid = id(params(req).id);
    if (rid === u.id) fail(409, 'حساب خودتان را نمی‌توانید بایگانی کنید.');
    return db.transaction(async (sql) => {
      await lockAdministrator(sql, u);
      const [before] = await sql.query(
        'SELECT * FROM users WHERE id=$1 AND archived_at IS NULL FOR UPDATE',
        [rid],
      );
      if (!before) return fail(404, 'کاربر یافت نشد.');
      if (before.version !== id(obj(req.body).version, 'نسخهٔ رکورد')) fail(409, 'کاربر تغییر کرده است.');
      await sql.query(
        'UPDATE users SET active=false,archived_at=now(),updated_at=now(),version=version+1 WHERE id=$1',
        [rid],
      );
      await sql.query('DELETE FROM sessions WHERE user_id=$1', [rid]);
      await audit(sql, u.id, 'archive', 'users', rid, null, before);
      return { ok: true };
    });
  });
  app.get('/api/audit', async (req) => {
    const u = await actor(req);
    admin(u);
    const q = query(req),
      n = limit(q.limit),
      term = searchTerm(q.q);
    // The order the reader chose. The log's own default is newest first; «قدیمی‌ترین» walks the
    // same rows the other way, and the two actor orders sort by the person who made the change.
    // The log's id is the tie-breaker on every order, so the cursor is the last row's id in all of
    // them — one shape, and a token that is not an id is refused as everywhere else.
    const wanted = sortKey(q.sort, ['date_asc', 'date_desc', 'actor_asc', 'actor_desc'], ''),
      asc = wanted === 'date_asc' || wanted === 'actor_asc',
      dir = wanted.endsWith('_asc') ? 'ASC' : 'DESC',
      byActor = wanted === 'actor_asc' || wanted === 'actor_desc',
      column = byActor ? "COALESCE(u.name,'')" : 'a.id',
      cmp = asc ? '>' : '<';
    let afterId: number | null = null,
      afterValue: string | null = null;
    if (q.before != null && q.before !== '') {
      if (typeof q.before !== 'string' && typeof q.before !== 'number')
        fail(400, 'نشانگر صفحه معتبر نیست.');
      const text = String(q.before);
      if (byActor) {
        const cut = text.lastIndexOf(':');
        if (cut < 0) fail(400, 'نشانگر صفحه معتبر نیست.');
        afterValue = text.slice(0, cut);
        afterId = id(text.slice(cut + 1));
      } else afterId = id(text);
    }
    const args: unknown[] = [],
      where = [
        '($1::text IS NULL OR a.entity ILIKE $1 OR u.name ILIKE $1 OR a.action ILIKE $1 OR a.action = ANY($2::text[]) OR a.entity = ANY($3::text[]))',
      ];
    args.push(term, matchedActions(term), matchedEntities(term));
    if (afterId !== null) {
      where.push(
        byActor
          ? `(${column},a.id)${cmp}(${bind(args, afterValue ?? '')}::text,${bind(args, afterId)}::integer)`
          : `a.id${cmp}${bind(args, afterId)}::integer`,
      );
    }
    const rows = await db.query(
      `SELECT a.*,u.name AS actor FROM activity a LEFT JOIN users u ON u.id=a.actor_id
      WHERE ${where.join(' AND ')} ORDER BY ${column} ${dir},a.id ${dir} LIMIT ${bind(args, n + 1)}`,
      args,
    );
    // `action` stays the machine key the client translates; `action_label` is the Dari fallback
    // for any key this build does not know yet. Searching accepts either spelling.
    // The pager names the number of pages, which a cursor page cannot work out for itself: the count
    // is the same filter without the cursor, so a reader sees «صفحهٔ ۳ از ۹» instead of counting
    // presses of «بعدی».
    const [counted] = await db.query<{ total: number }>(
      `SELECT COUNT(*)::integer AS total FROM activity a LEFT JOIN users u ON u.id=a.actor_id
      WHERE ($1::text IS NULL OR a.entity ILIKE $1 OR u.name ILIKE $1 OR a.action ILIKE $1
        OR a.action = ANY($2::text[]) OR a.entity = ANY($3::text[]))`,
      [term, matchedActions(term), matchedEntities(term)],
    );
    const page = rows.slice(0, n);
    const last = page.at(-1);
    return {
      rows: page.map((r) => ({ ...r, action_label: actions[r.action] ?? r.action })),
      next: rows.length > n && last ? (byActor ? `${String(last.actor ?? '')}:${last.id}` : last.id) : null,
      size: n,
      total: counted?.total ?? 0,
      sort: wanted || 'date_desc',
    };
  });
  // ── Undo ─────────────────────────────────────────────────────────────────────────────────────
  // The activity log already records what every change replaced. These two endpoints turn that
  // record into a button: the list names what can be put back, and the post puts it back.
  app.get('/api/undo', async (req) => {
    const u = await actor(req);
    admin(u);
    return undoList(db, query(req));
  });
  app.post('/api/undo/:id', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const u = await actor(req);
    admin(u);
    // Undoing is editing the books, not reading them: the reviewer role is the minimum.
    writer(u);
    const id = Number(params(req).id);
    if (!Number.isInteger(id) || id < 1) fail(400, 'شناسهٔ سابقه معتبر نیست.');
    return db.transaction((sql) => undoApply(sql, u, id));
  });
  // ── Backups of this installation ─────────────────────────────────────────────────────────────
  // A single-machine office keeps its database as a folder; a backup is that folder in one verified
  // archive. Only a real local installation has such a folder, and only an administrator may touch it.
  const backupsAvailable = local && db.engine === 'embedded' && Boolean(db.path);
  app.get('/api/backups', async (req) => {
    const u = await actor(req);
    admin(u);
    const install = await db.query('SELECT name FROM company WHERE id=1');
    return {
      available: backupsAvailable,
      directory: backupsAvailable ? backupDirectoryLabel() : null,
      installation: install[0]?.name ?? null,
      // `all=1` also lists the copies the app itself takes before a reset or a sample install.
      files: backupsAvailable ? await visibleBackups({ all: String(query(req).all ?? '') === '1' }) : [],
      // A queued restore is only half the story: the folder is swapped at the next start, so the
      // screen also reports the last restore that really happened.
      last: backupsAvailable && db.path ? await lastRestore(db.path) : null,
      pending: backupsAvailable && db.path ? await pendingRestore(db.path) : null,
    };
  });
  app.post(
    '/api/backups',
    { bodyLimit: 4096, config: { rateLimit: { max: 6, timeWindow: '5 minutes' } } },
    async (req) => {
      const u = await actor(req);
      admin(u);
      if (!backupsAvailable) fail(403, 'پشتیبان‌گیری فقط در نصب محلی در دسترس است.');
      const [company] = await db.query('SELECT name FROM company WHERE id=1');
      const file = await writeBackup(db, {
        kind: String(obj(req.body).kind ?? 'manual').slice(0, 20),
        label: company?.name ?? '',
      });
      await audit(db, u.id, 'backup', 'backups', null, null, null, { name: file.name, bytes: file.size });
      return file;
    },
  );
  app.post(
    '/api/backups/inspect',
    { bodyLimit: 4096, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req) => {
      const u = await actor(req);
      admin(u);
      if (!backupsAvailable) fail(403, 'بازیابی فقط در نصب محلی در دسترس است.');
      return inspectBackup(obj(req.body).name);
    },
  );
  app.post(
    '/api/backups/restore',
    { bodyLimit: 4096, config: { rateLimit: { max: 4, timeWindow: '5 minutes' } } },
    async (req) => {
      const u = await actor(req);
      admin(u);
      if (!backupsAvailable) fail(403, 'بازیابی فقط در نصب محلی در دسترس است.');
      const body = obj(req.body);
      if (String(body.confirm ?? '') !== 'RESTORE') fail(400, 'تأیید بازیابی ارسال نشد.');
      const [account] = await db.query('SELECT password_hash FROM users WHERE id=$1', [u.id]);
      if (!(await verifyPassword(body.password, account?.password_hash)))
        fail(403, 'رمز عبور شما درست نیست.');
      // The copy that is about to be replaced is itself backed up first: a restore of the wrong file is
      // one more restore away from being undone.
      const [company] = await db.query('SELECT name FROM company WHERE id=1');
      const safety = await writeBackup(db, {
        kind: 'restore',
        label: `${company?.name ?? ''} — پیش از بازیابی`,
      });
      const queued = await stageRestore(body.name, u.id, db.path);
      await audit(db, u.id, 'restore_backup', 'backups', null, null, null, {
        name: queued.archive,
        safety: safety.name,
      });
      return { ...queued, safety: safety.name };
    },
  );
  // A lookup runs on every keystroke of a picker (a project list holds hundreds of accounts), so it
  // gets its own headroom: sharing the default limit with every other read made a fast typist meet a
  // 429 in the middle of a form. It is still bounded per minute.
  app.get(
    '/api/lookup/:key',
    { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
    async (req) => lookup(db, await actor(req), params(req).key, query(req)),
  );
  // The number the next save would get, shown in the form before it is written. Read-only: a form
  // that is cancelled never skips a number.
  app.get('/api/next/:key', async (req) => {
    const u = await actor(req),
      m = specFor(u, params(req).key),
      q = query(req);
    const field = oneProject(await scope(db, u, m, q.project), 'برای ثبت، یک پروژه انتخاب کنید.');
    const data: Row = {};
    if (typeof q.kind === 'string') data.kind = q.kind;
    if (typeof q.doc_no === 'string') data.doc_no = digits(q.doc_no);
    if (typeof q.code === 'string') data.code = digits(q.code);
    return peekCounter(db, field, params(req).key, m, data);
  });
  // A list that carries its own project picker can ask for every project the reader can see; the
  // ids come from that reader's own project list, so `all` never reaches a project they cannot open.
  const readable = async (u: Actor) => (await visibleProjects(db, u)).map((p: Row) => p.id);
  app.get('/api/data/:key', async (req) => {
    const u = await actor(req),
      m = specFor(u, params(req).key),
      q = query(req),
      pid = await scope(db, u, m, q.project);
    return recordList(
      db,
      m,
      pid,
      q,
      100,
      q.totals === '1',
      pid === 'all' ? await readable(u) : [],
      await officeCalendar(db, req),
    );
  });
  app.get('/api/totals/:key', async (req) => {
    const u = await actor(req),
      m = specFor(u, params(req).key),
      q = query(req),
      pid = await scope(db, u, m, q.project);
    return recordTotals(db, m, pid, q, pid === 'all' ? await readable(u) : []);
  });
  app.get('/api/data/:key/:id', async (req) => {
    const u = await actor(req),
      m = specFor(u, params(req).key),
      q = query(req);
    const pid = oneProject(await scope(db, u, m, q.project), 'برای دیدن یک سند، یک پروژه انتخاب کنید.');
    return fullRecord(db, m, id(params(req).id), pid);
  });
  app.post('/api/data/:key', { bodyLimit: UPLOAD_LIMIT }, async (req, res) => {
    const key = params(req).key,
      u = await actor(req);
    const row = await recordSave(
      db,
      u,
      key,
      specFor(u, key),
      query(req).project,
      null,
      req.body,
      undefined,
      await officeCalendar(db, req),
    );
    return res.code(201).send(row);
  });
  app.patch('/api/data/:key/:id', { bodyLimit: UPLOAD_LIMIT }, async (req) => {
    const key = params(req).key,
      u = await actor(req);
    return recordSave(
      db,
      u,
      key,
      specFor(u, key),
      query(req).project,
      id(params(req).id),
      req.body,
      undefined,
      await officeCalendar(db, req),
    );
  });
  app.delete('/api/data/:key/:id', async (req) => {
    const key = params(req).key,
      u = await actor(req);
    return recordArchive(db, u, key, specFor(u, key), query(req).project, id(params(req).id), req.body);
  });
  app.post('/api/expenses/:id/review', async (req) =>
    reviewExpense(db, await actor(req), query(req).project, id(params(req).id), req.body),
  );
  app.get('/api/overview', async (req) => {
    const u = await actor(req);
    return inSnapshot((sql) => overview(sql, u, query(req)));
  });
  app.get('/api/pending-reviews', async (req) => {
    const u = await actor(req);
    return pendingReviews(db, u, query(req));
  });
  // The account page: every movement of one which account, and a repair that recomputes its balance
  // from the documents.
  app.get('/api/accounts/ledger', async (req) => {
    const u = await actor(req);
    return inSnapshot((sql) => accountLedger(sql, u, query(req), false));
  });
  app.post('/api/accounts/rebuild', async (req) => {
    const u = await actor(req);
    return inSnapshot((sql) => accountLedger(sql, u, query(req), true));
  });
  app.get('/api/kahta/:id/summary', async (req) => {
    const u = await actor(req);
    return inSnapshot((sql) => accountSummary(sql, u, query(req).project, params(req).id));
  });
  // The attendance grid and the payroll run that read it are gone with the personnel section: a wage
  // is now a document of «حساب‌ها» (see the `payroll` module in `shared/catalog.ts`), saved like any
  // other record and posted into the party's own account.
  // «تصفیه‌حساب»: the settlement sheet of one party. Its rows and its computed money are the
  // server's own (see `server/settlements.ts`), so it has its own small set of routes rather than
  // the generic record save.
  app.get('/api/settlement-sheets/preview', async (req) => {
    const u = await actor(req);
    return settlementPreview(db, u, query(req), await officeCalendar(db, req));
  });
  app.get('/api/settlement-sheets', async (req) => {
    const u = await actor(req);
    return listSettlements(db, u, query(req));
  });
  app.get('/api/settlement-sheets/:id', async (req) => {
    const u = await actor(req);
    return settlementDetail(db, u, query(req), id(params(req).id));
  });
  app.post('/api/settlement-sheets', async (req, res) => {
    const u = await actor(req);
    const row = await saveSettlement(db, u, query(req), obj(req.body), await officeCalendar(db, req));
    return res.code(201).send(row);
  });
  app.patch('/api/settlement-sheets/:id', async (req) => {
    const u = await actor(req);
    const body = obj(req.body);
    return saveSettlement(
      db,
      u,
      query(req),
      { ...body, data: { ...(obj(body.data) as Row), id: id(params(req).id) } },
      await officeCalendar(db, req),
    );
  });
  app.delete('/api/settlement-sheets/:id', async (req) => {
    const u = await actor(req);
    return archiveSettlement(db, u, query(req), id(params(req).id));
  });
  app.get('/api/reports/finance', async (req) => {
    const u = await actor(req);
    return inSnapshot((sql) => overview(sql, u, query(req), false));
  });
  app.get('/api/reports/ledger', async (req) => {
    const u = await actor(req),
      calendar = await officeCalendar(db, req);
    return inSnapshot((sql) => contractLedger(sql, u, query(req), 500, calendar));
  });
  app.get('/api/reports/cashbook', async (req) => {
    const u = await actor(req);
    return inSnapshot((sql) => cashBook(sql, u, query(req)));
  });
  app.get('/api/reports/fuel', async (req) => {
    const u = await actor(req),
      calendar = await officeCalendar(db, req);
    return inSnapshot((sql) => fuelReport(sql, u, query(req), 500, calendar));
  });
  // ── The dashboard's banner ─────────────────────────────────────────────────────────────────────
  // A wide image across the top of the super admin's dashboard, carrying the office's own name over
  // it. It is the office's picture, not a file shipped with the programme: the administrator uploads
  // it from the header and replaces it whenever the office wants another. Every signed-in reader sees
  // it (the dashboard is read by the administrator and «ناظر»), the upload is the administrator's
  // alone — the same line the company card's logo draws.
  app.get('/api/company/banner', async (req, res) => {
    await actor(req);
    const [row] = await db.query<{ bytes: Uint8Array; mime: string; key: string }>(
      `SELECT f.bytes, f.mime, left(md5(c.banner_id::text),8) AS key
         FROM company c JOIN files f ON f.id = c.banner_id WHERE c.id=1`,
    );
    if (!row) fail(404, 'بنر تعیین نشده است.');
    return res
      .type(row.mime)
      .header('Cache-Control', 'private, max-age=3600')
      .header('Content-Disposition', 'inline')
      .send(Buffer.from(row.bytes));
  });
  app.post('/api/company/banner', { bodyLimit: UPLOAD_LIMIT }, async (req) => {
    const u = await actor(req);
    admin(u);
    const body = obj(req.body);
    const before = await db.query<{ banner_id: string | null }>('SELECT banner_id FROM company WHERE id=1');
    const fileId = await db.transaction(async (sql) => {
      const id = await storeBanner(sql, body.image);
      await sql.query('UPDATE company SET banner_id=$1,version=version+1,updated_at=now() WHERE id=1', [
        id,
      ]);
      if (before[0]?.banner_id) await pruneFile(sql, before[0].banner_id);
      return id;
    });
    await audit(db, u.id, 'update', 'company', 1, null, null, { banner: true });
    const [key] = await db.query<{ key: string }>('SELECT left(md5($1),8) AS key', [fileId]);
    return { banner: true, banner_key: key?.key ?? '' };
  });
  app.delete('/api/company/banner', async (req) => {
    const u = await actor(req);
    admin(u);
    const [before] = await db.query<{ banner_id: string | null }>(
      'SELECT banner_id FROM company WHERE id=1',
    );
    await db.transaction(async (sql) => {
      await sql.query('UPDATE company SET banner_id=NULL,version=version+1,updated_at=now() WHERE id=1');
      if (before?.banner_id) await pruneFile(sql, before.banner_id);
    });
    await audit(db, u.id, 'update', 'company', 1, null, null, { banner: false });
    return { banner: false, banner_key: '' };
  });
  app.get('/api/file/:key/:id', async (req, res) => {
    const u = await actor(req),
      key = params(req).key,
      m = spec(key),
      rid = id(params(req).id);
    if (!m.attach) fail(404, 'ضمیمه یافت نشد.');
    const pid =
      key === 'company'
        ? null
        : oneProject(
            await scope(db, u, m, query(req).project),
            'برای دیدن یک ضمیمه، یک پروژه انتخاب کنید.',
          );
    const row = await recordGet(db, m, rid, pid);
    const [f] = row.file_id
      ? await db.query('SELECT name,mime,bytes FROM files WHERE id=$1', [row.file_id])
      : [];
    if (!f) return fail(404, 'ضمیمه یافت نشد.');
    return res
      .type(f.mime)
      .header(
        'Content-Disposition',
        `${key === 'company' ? 'inline' : 'attachment'}; filename*=UTF-8''${quoteName(f.name)}`,
      )
      .send(Buffer.from(f.bytes));
  });
  // The scans of a purchase bill: one scan's bytes, and the office's standing weight of them.
  // A scan is read in the same scope as the bill it belongs to — one project, which the reader may
  // open — so a photo of a bill is never a way to read a project that is not theirs.
  app.get('/api/scans/:id/file', async (req, res) => {
    const u = await actor(req),
      q = query(req),
      scoped = oneProject(
        await scope(db, u, spec('expenses'), q.project),
        'برای دیدن سند مصرف، یک پروژه انتخاب کنید.',
      );
    if (scoped === null) fail(400, 'برای دیدن سند مصرف، یک پروژه انتخاب کنید.');
    const bill = id(q.expense, 'مصرف');
    await recordGet(db, spec('expenses'), bill, scoped);
    const f = await scanFile(db, scoped!, bill, id(params(req).id, 'سند مصرف'));
    // A PDF is shown in the browser's viewer; a photograph is shown inline too. The bytes are what
    // the office filed, so the download name is the one it gave them.
    return res
      .type(f.mime)
      .header('Content-Disposition', `inline; filename*=UTF-8''${quoteName(f.name)}`)
      .send(Buffer.from(f.bytes));
  });
  app.get('/api/scans/summary', async (req) => {
    await actor(req);
    return scanSummary(db);
  });
  const exportLimit = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } };
  app.get('/api/export/:key', exportLimit, async (req, res) => {
    const u = await actor(req),
      key = params(req).key,
      q = query(req),
      m = specFor(u, key),
      p = await scope(db, u, m, q.project),
      allowed = p === 'all' ? await readable(u) : [];
    // The names of those projects, read once, so a merged row can say which one it belongs to.
    const projectNames = new Map(
      p === 'all' ? (await visibleProjects(db, u)).map((x: Row) => [Number(x.id), String(x.name)]) : [],
    );
    // The Excel sheet and the CSV file are one list of columns (`fieldsForExport`), so a column the
    // sheet leaves out — a retired field — is left out of both. This handler kept its own copy of the
    // list, and the copy still offered «ملاحظات» beside «شرح / تفصیل» with the same sentence in both.
    const columns = fieldsForExport(key, m);
    filter(m, p, q, allowed); // Validate the filters before any download header is sent.
    // A sheet that spans the office must say which project each row belongs to. The merged list on
    // screen has a project column for exactly that reason, and the file it hands out had none: a
    // bookkeeper comparing two sites' bills could not tell which site a line came from, and the total
    // of the file could not be split back. The column is added only to a merged export, so a single
    // project's sheet keeps the shape the import expects.
    const columnsWithProject = p === 'all' ? ['project_name', ...columns] : columns;
    return xlsx(res, key, (book, closed) =>
      inSnapshot(async (sql) => {
        await scope(sql, u, m, q.project);
        const sheet = workbookSheet(
          book,
          'داده‌ها',
          columnsWithProject.map((k) =>
            k === 'project_name' ? 'پروژه' : k === 'currency' ? 'واحد پولی' : fieldFor(m, k).label,
          ),
        );
        let before: null | string | number = null,
          exported = 0,
          truncated = false;
        do {
          const page = await recordList(sql, m, p, { ...q, before, limit: 1000 }, 1000, false, allowed);
          for (const row of page.rows) {
            if (exported === 50000) {
              truncated = true;
              break;
            }
            sheet
              .addRow(
                columnsWithProject.map((key) => {
                  if (key === 'project_name') return projectNames.get(Number(row.project_id)) ?? null;
                  const f = fieldFor(m, key),
                    v = row[key];
                  if (v == null) return null;
                  if (f.type === 'ref') return row[key + '_label'] ?? v;
                  if (f.type === 'money' || f.type === 'decimal' || f.type === 'rate')
                    return asNumber(v, f.type === 'rate' ? 4 : 2);
                  if (f.type === 'option') return f.options?.find(([val]) => val === v)?.[1] ?? v;
                  if (f.type === 'bool') return v ? 'بلی' : 'نخیر';
                  return v;
                }),
              )
              .commit();
            exported++;
          }
          before = page.next;
          if (exported === 50000 && before) truncated = true;
        } while (before && !truncated && !closed());
        if (truncated) sheet.addRow(['حداکثر ۵۰٬۰۰۰ سند؛ برای ادامه، فیلتر دقیق‌تر انتخاب کنید.']).commit();
        sheet.commit();
      }),
    );
  });
  // CSV for a spreadsheet the office already has open, and for the tools that cannot read XLSX.
  // Same columns, same filters and the same snapshot as the XLSX export; values stay as the file
  // shows them (a label instead of a raw id, a readable option instead of a code).
  app.get('/api/export-csv/:key', exportLimit, async (req, res) => {
    const u = await actor(req),
      key = params(req).key,
      q = query(req),
      m = specFor(u, key),
      p = await scope(db, u, m, q.project),
      allowed = p === 'all' ? await readable(u) : [];
    filter(m, p, q, allowed); // Validate the filters before any download header is sent.
    const columns = fieldsForExport(key, m);
    // The CSV of a merged scope names the project of each row, exactly as the Excel sheet does.
    const projectNames =
      p === 'all'
        ? new Map((await visibleProjects(db, u)).map((x: Row) => [Number(x.id), String(x.name)]))
        : undefined;
    const { rows } = await inSnapshot((sql) => csvRows(sql, m, p, q, columns, allowed, projectNames));
    const csv = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    // The BOM makes Excel open a UTF-8 CSV with Persian text instead of mojibake.
    return res
      .type('text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${key}.csv"`)
      .send('\uFEFF' + csv);
  });
  // Filling a section from an Excel sheet: the office already keeps the list, so it hands the sheet
  // over instead of retyping it. The header row is the same label the export writes; every row goes
  // through the validation a typed record goes through. A row that cannot be saved is reported with
  // its line number and nothing is written — a half-imported ledger is worse than a rejected file.
  // A small file with the right header row and one worked example, so the office can fill a sheet in
  // and hand it back instead of guessing what the columns are called.
  app.get('/api/import-template/:key', exportLimit, async (req, res) => {
    const u = await actor(req),
      key = params(req).key,
      m = specFor(u, key);
    if (!importable(key)) fail(400, 'برای این بخش ورودی اکسل در دسترس نیست.');
    const columns = fieldsForExport(key, m);
    return xlsx(res, `${key}-template`, async (book) => {
      const sheet = workbookSheet(
        book,
        'قالب',
        columns.map((k) => (k === 'currency' ? 'واحد پولی' : fieldFor(m, k).label)),
      );
      // One example row per required field, so the sheet shows the shape a row must have. Values are
      // written as text on purpose: a reader is expected to replace them, not to import them.
      const example = columns.map((k) => {
        const f = fieldFor(m, k);
        if (k === 'currency') return 'افغانی';
        if (f.type === 'option') return f.options?.[0]?.[1] ?? '';
        if (f.type === 'bool') return 'بلی';
        if (f.type === 'date') return '۲۰۲۶-۱۱-۱۸';
        if (f.type === 'money' || f.type === 'decimal' || f.type === 'rate') return '0';
        if (f.type === 'ref') return 'نام کامل همان ردیف';
        return f.required ? 'الزامی' : '';
      });
      // The example row is a shape, not a record: importing an untouched template used to create a
      // customer called «الزامی». It now carries a marker in the column after the last one, which is
      // outside the header and so belongs to no field; a reader who deletes the row — or writes over
      // its cells — loses the marker with it, and their own rows are read normally.
      const sample = sheet.addRow(example);
      sample.getCell(columns.length + 2).value = TEMPLATE_MARK;
      sample.commit();
      sheet.addRow([]).commit();
      sheet.addRow([`${TEMPLATE_MARK} — ردیف نمونه را پاک کنید و ردیف‌های خودتان را بنویسید.`]).commit();
      sheet.commit();
      // The sheet is a template, not a document: it is not counted as a real import.
      const guide = book.addWorksheet('راهنما', { views: [{ rightToLeft: true }] });
      guide.addRow(['راهنمای ورود داده از اکسل']).commit();
      guide.addRow(['۱. تنها برگهٔ «قالب» خوانده می‌شود؛ عنوان ستون‌ها را تغییر ندهید.']).commit();
      guide.addRow(['۲. ردیف نمونه را پاک کنید و ردیف‌های خودتان را بنویسید.']).commit();
      guide
        .addRow([
          '۳. هر ردیف با همان قواعد فورم بررسی می‌شود؛ اگر یک ردیف خطا داشته باشد هیچ‌چیز ثبت نمی‌شود و شمارهٔ خط گفته می‌شود.',
        ])
        .commit();
      guide
        .addRow([
          '۴. خانه‌های الزامی خالی نمانند: ' +
            m.fields
              .filter((f) => f.required)
              .map((f) => f.label)
              .join('، '),
        ])
        .commit();
      guide
        .addRow([
          // The guide used to tell the office that `160000` means «۱۶۰٬۰۰۰ افغانی», while the importer
          // read a typed number as the unit the export writes — one hundredth of a unit — so a sheet
          // filled in exactly as instructed was saved a hundred times too large. The guide now states
          // the unit the importer actually uses: `1600.00` is ۱۶۰۰ افغانی.
          '۵. مبلغ‌ها را با همان واحد پول بنویسید: ۱۶۰۰ یعنی ۱۶۰۰ افغانی و ۱۲٫۵۰ یعنی ۱۲ افغانی و ۵۰ پول؛ تا دو رقم اعشار پذیرفته می‌شود.',
        ])
        .commit();
      guide
        .addRow([
          '۶. ستون‌های مرجع (کهاته، قرارداد) را با همان نامی بنویسید که در فهرست می‌بینید؛ نام یا «کد · نام» هر دو خوانده می‌شود.',
        ])
        .commit();
      guide
        .addRow([
          '۷. ستون نمبر سند را خالی بگذارید تا برنامه خودش بشمارد؛ شمار تکراری کل فایل را رد می‌کند.',
        ])
        .commit();
      guide.commit();
      sheet.commit();
      void u;
    });
  });
  app.post(
    '/api/import/:key',
    // A setup session imports one sheet per section, one after another; six a minute refused the
    // seventh file of an ordinary afternoon. It stays bounded, and the body limit is what protects
    // the machine.
    { bodyLimit: 24 * 1024 * 1024, config: { rateLimit: { max: 12, timeWindow: '1 minute' } } },
    async (req) => {
      const u = await actor(req),
        key = params(req).key,
        m = specFor(u, key);
      writer(u);
      if (!importable(key)) fail(400, 'برای این بخش ورودی اکسل در دسترس نیست؛ رکوردها را دستی ثبت کنید.');
      const body = obj(req.body),
        project = body.project;
      const bytes = Buffer.from(String(body.file ?? ''), 'base64');
      if (!bytes.length || bytes.length > 20 * 1024 * 1024)
        fail(400, 'حجم فایل اکسل باید کمتر از ۲۰ مگابایت باشد.');
      const ExcelJS = await spreadsheet();
      const book = new ExcelJS.Workbook();
      try {
        await book.xlsx.load(bytes as unknown as ExcelJS.Buffer);
      } catch {
        fail(400, 'فایل اکسل خوانده نشد؛ خروجی اکسل همین بخش را به‌عنوان قالب استفاده کنید.');
      }
      const sheet = book.worksheets[0];
      if (!sheet) fail(400, 'فایل اکسل هیچ برگه‌ای ندارد.');
      const { lines, marked, overflow, present } = sheetRows(sheet, m);
      // Every required column this sheet carries must be filled in every row it holds.
      const demanding = m.fields.filter((f) => f.required && present.has(f.key));
      for (const [line, data] of lines) {
        const blank = demanding.find((f) => data[f.key] == null || data[f.key] === '');
        if (blank)
          fail(
            400,
            `ردیف ${line}: ${blank.label} را وارد کنید. این ستون در برگه خالی است و پر کردنش با مقدار پیش‌فرض، سند را بی‌آنکه کسی بداند عوض می‌کند.`,
          );
      }
      // The size is refused before anything is written, so a file is either imported whole or not at
      // all. This check used to sit after a reader that already stopped at the thousandth row, so it
      // could never fire and the rest of the sheet was dropped in silence.
      if (overflow)
        fail(
          400,
          `در هر بار حداکثر ۱۰۰۰ ردیف وارد می‌شود و این برگه ردیف بیشتری دارد. فایل را به بخش‌های ۱۰۰۰ ردیفی تقسیم کنید و هر بخش را جدا وارد کنید؛ هیچ ردیفی از این فایل ثبت نشد.`,
        );
      if (!lines.length)
        fail(
          400,
          marked
            ? 'تنها ردیف نمونهٔ قالب در فایل بود؛ آن را پاک کنید و ردیف‌های خودتان را بنویسید.'
            : 'فایل اکسل هیچ ردیف داده‌ای ندارد.',
        );
      const imported = await db.transaction(async (sql) => {
        await scope(sql, u, m, project);
        const ids: number[] = [];
        for (const [line, data] of lines) {
          // A reference is written by its name in the sheet and resolved before the normal save path.
          for (const f of m.fields) {
            const v = data[f.key];
            if (f.type !== 'ref' || typeof v !== 'string' || !v.startsWith('=')) continue;
            const found = await referenceByName(sql, u, f, v.slice(1), project);
            if (!found) fail(400, `ردیف ${line}: ${f.label} «${v.slice(1)}» در این پروژه پیدا نشد.`);
            data[f.key] = String(found);
          }
          try {
            const row = await recordSave(
              db,
              u,
              key,
              m,
              project,
              null,
              { data, requestId: randomUUID() },
              sql,
            );
            if (row?.id) ids.push(row.id as number);
          } catch (error) {
            // A rejected row says why in the same words a typed record would, with its line number.
            const known = databaseMessage((error as { code?: string }).code);
            if (known?.status === 409)
              throw new AppError(
                409,
                `ردیف ${line}: ${known.message} نمبر سند را خالی بگذارید تا خودکار شمرده شود.`,
              );
            throw new AppError(400, `ردیف ${line}: ${known?.message ?? (error as Error).message}`);
          }
        }
        return ids.length;
      });
      return { imported };
    },
  );
  app.get('/api/report-export/:kind', exportLimit, async (req, res) => {
    const u = await actor(req),
      q = query(req),
      kind = params(req).kind;
    if (kind === 'finance') {
      const model = await inSnapshot((sql) => overview(sql, u, q, false));
      return xlsx(res, 'finance', async (book) => {
        const read = financeReader(model.totals);
        const sheet = workbookSheet(book, 'راپور مالی', ['پروژه', 'شرح', 'افغانی', 'دالر']);
        sheet.addRow(['بازه', model.from ?? 'از ابتدا', model.to ?? 'تا آخر']).commit();
        // The saved sheet says which project(s) it covers, so a file that leaves the office is never
        // a set of figures whose scope the reader has to guess from the filename.
        sheet
          .addRow([
            'محدوده',
            model.projects.length === 1 ? model.projects[0]!.name : 'همهٔ پروژه‌ها (مدغم)',
          ])
          .commit();
        for (const project of model.projects)
          for (const [key, label] of financeLines) {
            sheet
              .addRow([
                project.name,
                label,
                ...currencies.map(([c]) => asNumber(String(read(key, c, project.id)))),
              ])
              .commit();
          }
        // The merged sheet also carries the sum itself, beside the project-by-project figures it
        // sums: a reader who adds the lines above can see the total agree with them.
        if (model.projects.length > 1)
          for (const [key, label] of financeLines)
            sheet
              .addRow([
                'همهٔ پروژه‌ها (مدغم)',
                label,
                ...currencies.map(([c]) => asNumber(String(read(key, c)))),
              ])
              .commit();
        sheet.commit();
        const categories = workbookSheet(book, 'کتگوری‌های مصرف', ['کتگوری', 'واحد پولی', 'مصرف تأییدشده']);
        for (const r of model.categories)
          categories.addRow([r.name, r.currency, asNumber(r.total)]).commit();
        categories.commit();
        const account = workbookSheet(book, 'پیش‌پرداخت‌ها', ['نوع کهاته', 'واحد پولی', 'پیش‌پرداخت']);
        for (const [key, label] of accountKinds)
          for (const [currency] of currencies) {
            const total =
              model.byAccountType.find((r) => r.kind === key && r.currency === currency)?.total ?? '0';
            account.addRow([label, currency, asNumber(total)]).commit();
          }
        account.commit();
      });
    }
    if (kind === 'ledger') {
      const model = await inSnapshot((sql) => contractLedger(sql, u, q, 50000));
      return xlsx(res, kind, async (book) => {
        const t = workbookSheet(book, 'خلاصه', ['ارز', 'مانده انتقالی', 'کارکرد', 'تادیه', 'مانده نهایی']);
        for (const r of model.totals)
          t.addRow([
            r.currency,
            ...['opening', 'work', 'payment', 'closing'].map((k) => asNumber(r[k])),
          ]).commit();
        t.commit();
        const sheet = workbookSheet(book, 'ریز دفتر', [
          'تاریخ',
          'نوع',
          'شرح',
          'مقدار',
          'واحد',
          'فی واحد',
          'ارز',
          'مبلغ',
          'مانده',
        ]);
        for (const r of model.rows)
          sheet
            .addRow([
              r.entry_date,
              r.kind === 'work' ? 'کارکرد' : 'تادیه',
              r.description,
              r.quantity == null ? null : asNumber(r.quantity),
              r.unit,
              r.unit_price == null ? null : asNumber(r.unit_price),
              r.currency,
              asNumber(r.amount),
              asNumber(r.balance),
            ])
            .commit();
        if (model.truncated) sheet.addRow(['جدول محدود به ۵۰٬۰۰۰ ردیف است.']).commit();
        sheet.commit();
      });
    }
    if (kind === 'cashbook') {
      const model = await inSnapshot((sql) => cashBook(sql, u, q, 50000));
      return xlsx(res, kind, async (book) => {
        const sheet = workbookSheet(book, 'روزنامچه', [
          'تاریخ',
          'حساب',
          'نوع',
          'نمبر سند',
          'شرح',
          'وارد',
          'صادر',
          'مانده',
        ]);
        sheet
          .addRow(['ماندهٔ آغاز دوره', null, null, null, null, null, null, asNumber(model.opening)])
          .commit();
        for (const day of model.days as Row[]) {
          for (const line of day.rows as Row[])
            sheet
              .addRow([
                line.entry_date,
                line.account,
                MOVEMENT_LABEL[line.source as string] ?? line.source,
                line.doc_no,
                line.description,
                asNumber(line.debit),
                asNumber(line.credit),
                asNumber(line.balance),
              ])
              .commit();
          // The day closes with its own total, printed on the line that carries the day's date alone:
          // a book whose days are not totalled is a list of movements, not a day book.
          sheet
            .addRow([
              day.date,
              null,
              'جمع روز',
              null,
              null,
              asNumber(day.debit),
              asNumber(day.credit),
              asNumber(day.balance),
            ])
            .commit();
        }
        sheet
          .addRow([
            'ماندهٔ ختم دوره',
            null,
            null,
            null,
            null,
            asNumber(model.debit),
            asNumber(model.credit),
            asNumber(model.closing),
          ])
          .commit();
        sheet.commit();
      });
    }
    if (kind === 'account') {
      // One account's statement as a sheet: the same rows, running balance and totals the card on
      // screen prints, so the office can hand out the file instead of photographing the page.
      const model = await inSnapshot((sql) => accountLedger(sql, u, { ...q, limit: 50000 }, false, 50000));
      return xlsx(res, kind, async (book) => {
        const head = workbookSheet(book, 'حساب', ['کد', 'نام', 'نوعیت', 'ارز']);
        head
          .addRow([model.detail.code, model.detail.name, model.detail.kind, model.detail.currency ?? ''])
          .commit();
        head.commit();
        const totals = workbookSheet(book, 'بیلانس', [
          'ارز',
          'آمد (بدهکار)',
          'رفت (بستانکار)',
          'بیلانس (خارج + / داخل −)',
        ]);
        for (const r of model.totals)
          totals.addRow([r.currency, asNumber(r.debit), asNumber(r.credit), asNumber(r.balance)]).commit();
        totals.commit();
        const sheet = workbookSheet(book, 'رفت و آمد', [
          'تاریخ',
          'گردش',
          'نمبر سند',
          'تفصیل',
          'آمد',
          'رفت',
          'ارز',
          'بیلانس تا این تاریخ (خارج + / داخل −)',
        ]);
        for (const r of model.rows)
          sheet
            .addRow([
              r.entry_date,
              // The movement in the words the office reads, exactly as the screen names it: the raw
              // source key («receipt», «settlement») is not a word any reader of the sheet knows.
              MOVEMENT_LABEL[String(r.source)] ?? r.source,
              r.doc_no,
              r.description,
              asNumber(r.debit),
              asNumber(r.credit),
              r.currency,
              asNumber(r.running),
            ])
            .commit();
        if (model.total > model.rows.length)
          sheet.addRow([`جدول محدود به ${model.rows.length} ردیف از ${model.total} ردیف است.`]).commit();
        sheet.commit();
      });
    }
    if (kind === 'fuel') {
      const model = await inSnapshot((sql) => fuelReport(sql, u, q, 50000));
      return xlsx(res, kind, async (book) => {
        const summary = workbookSheet(book, 'خلاصه', [
          'ماشینری',
          'سفر',
          'روزهای کارکرد',
          'روزهای بی‌کار',
          'تیل افزوده',
          'تیل مصرف',
          'خالص تیل',
          'ساعت کار',
          'مسافت',
          'تیل مصرف در روز کارکرد',
        ]);
        const r = model.totals;
        summary
          .addRow([
            model.detail.name,
            r.trips,
            r.worked_days,
            r.idle_days,
            asNumber(r.added),
            asNumber(r.used),
            asNumber(String(BigInt(r.added) - BigInt(r.used))),
            asNumber(r.hours),
            asNumber(r.distance),
            r.used_per_day == null ? null : asNumber(r.used_per_day),
          ])
          .commit();
        summary.commit();
        const sheet = workbookSheet(book, 'لاگ‌بوک', [
          'تاریخ',
          'دریور',
          'مقصد',
          'ساعت کار',
          'تیل افزوده',
          'تیل مصرف',
          'کیلومتر خروج',
          'کیلومتر ورود',
        ]);
        for (const r of model.rows)
          sheet
            .addRow([
              r.entry_date,
              r.driver,
              r.destination,
              ...['hours', 'fuel_added', 'fuel_used', 'km_out', 'km_in'].map((k) =>
                r[k] == null ? null : asNumber(r[k]),
              ),
            ])
            .commit();
        if (model.truncated) sheet.addRow(['جدول محدود به ۵۰٬۰۰۰ ردیف است.']).commit();
        sheet.commit();
      });
    }
    return fail(404, 'این راپور وجود ندارد.');
  });
  // An unknown API path answers in the office's language whether or not the website has been built:
  // the handler used to live with the built files, so a server run without them — development, a
  // test, a fresh install — fell back to Fastify's own English «Not Found».
  app.setNotFoundHandler((req, res) => {
    const path = req.url.split('?')[0];
    return !['GET', 'HEAD'].includes(req.method) ||
      path === '/api' ||
      path.startsWith('/api/') ||
      /\.[a-z0-9]+$/i.test(path)
      ? res.code(404).send({ error: 'صفحه پیدا نشد.' })
      : res.sendFile('index.html');
  });
  const dist = resolve(opts.dist ?? './dist');
  // The home-screen label and the offline notice name the product, and both are read before any
  // script of ours runs. An office that chose its own name gets it here; every other file of the
  // build is served by `@fastify/static` untouched.
  const NAMED_FILES: Record<string, (text: string, name: string | null) => string> = {
    'manifest.webmanifest': renameManifest,
    'offline.html': renameOfflineNotice,
  };
  if (existsSync(resolve(dist, 'index.html'))) {
    for (const [file, rewrite] of Object.entries(NAMED_FILES))
      app.get(
        `/${file}`,
        { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
        async (_req, res) => {
          const path = join(dist, file);
          res
            .header('Cache-Control', 'no-cache')
            .header('X-Content-Type-Options', 'nosniff')
            .type(
              file.endsWith('.webmanifest')
                ? 'application/manifest+json; charset=utf-8'
                : 'text/html; charset=utf-8',
            );
          try {
            return res.send(rewrite(await readFile(path, 'utf8'), await officeName()));
          } catch {
            // A build without the file answers like any other missing path rather than claiming to have it.
            return res.code(404).send({ error: 'صفحه پیدا نشد.' });
          }
        },
      );
    await app.register(staticFiles, {
      root: dist,
      maxAge: '0',
      dotfiles: 'deny',
      setHeaders: (res, path) => {
        res.header(
          'Content-Security-Policy',
          `default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'self'`,
        );
        res.header(
          'Cache-Control',
          relative(dist, path).split(sep)[0] === 'assets'
            ? 'public,max-age=31536000,immutable'
            : 'no-cache',
        );
      },
    });
  }
  return app;
}
