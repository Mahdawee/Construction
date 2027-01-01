/**
 * «نرخ روز»: the daily dollar rate a funder (or the office) declares.
 *
 * The funder's supervisor signs in and records today's rate once. From that day on, until a newer
 * rate is recorded, the receipt form offers that last figure as the suggestion beside its
 * «نرخ تبدیل» box; the clerk can accept it or type the day's real figure. Nothing in the ledger
 * changes because a rate was recorded: the rate that moves money is still the one saved on the
 * document itself, so re-reading a rate never rewrites an old receipt.
 *
 * Who may write:
 *
 *   * a manager or the super admin records any funder's rate, and the project's general rate;
 *   * a «ناظر» bound to one funder (`users.sarafi_id`) records *that* funder's rate only — and
 *     nothing else in the book, since the supervisor's pen is only for the rate they declare;
 *   * any other supervisor reads the page and writes nothing.
 *
 * A rate older than the window (seven days by default) is history; the office corrects it through
 * the manager's own edit rather than by a supervisor rewriting the past.
 */
import { audit, type Database, type Row, type Sql } from './db';
import { checkedDate, fail, id, projectAccess, text, type Actor } from './guard';
import { canWrite } from '../shared/catalog';
import { formatRate, parseRate } from '../shared/rates';

/** How far back a supervisor may still record or correct a rate. */
export const RATE_BACKDATE_DAYS = 7;

/** The funder a supervisor is bound to, or null when the user is not bound to one. */
export async function boundFunder(sql: Sql, userId: number): Promise<number | null> {
  const [row] = await sql.query<{ sarafi_id: number | null }>('SELECT sarafi_id FROM users WHERE id=$1', [
    userId,
  ]);
  return row?.sarafi_id ?? null;
}

/** May this actor record a rate for this funder (null = the project's general rate)? */
export async function canWriteRate(sql: Sql, user: Actor, funderId: number | null): Promise<boolean> {
  if (canWrite(user.role)) return true;
  if (user.role !== 'viewer') return false;
  const bound = await boundFunder(sql, user.id);
  if (bound === null) return false;
  return funderId === null ? false : Number(bound) === Number(funderId);
}

/**
 * The rate that stands on a day for one funder: the latest recorded on or before that day, the
 * funder's own when they recorded one, otherwise the project's general rate.
 *
 * «آخرین نرخ ثبت‌شده» is the whole rule: a funder who has not recorded a rate for a week keeps the
 * figure from the last day they did. A future rate (recorded for tomorrow) is not read for today.
 */
export async function currentRate(
  sql: Sql,
  pid: number,
  funderId: number | null,
  onDate: string,
): Promise<{
  rate: string;
  rate_value: string;
  rate_date: string;
  source: 'funder' | 'general';
  sarafi_id: number | null;
} | null> {
  if (funderId !== null) {
    const [own] = await sql.query<{ rate: string; rate_date: string }>(
      `SELECT rate::text AS rate, to_char(rate_date,'YYYY-MM-DD') AS rate_date
         FROM exchange_rates
        WHERE project_id=$1 AND sarafi_id=$2 AND rate_date <= $3
        ORDER BY rate_date DESC, id DESC LIMIT 1`,
      [pid, funderId, onDate],
    );
    if (own) {
      const value = BigInt(own.rate);
      return {
        rate: formatRate(value),
        rate_value: value.toString(),
        rate_date: own.rate_date,
        source: 'funder',
        sarafi_id: funderId,
      };
    }
  }
  const [general] = await sql.query<{ rate: string; rate_date: string }>(
    `SELECT rate::text AS rate, to_char(rate_date,'YYYY-MM-DD') AS rate_date
       FROM exchange_rates
      WHERE project_id=$1 AND sarafi_id IS NULL AND rate_date <= $2
      ORDER BY rate_date DESC, id DESC LIMIT 1`,
    [pid, onDate],
  );
  if (!general) return null;
  const value = BigInt(general.rate);
  return {
    rate: formatRate(value),
    rate_value: value.toString(),
    rate_date: general.rate_date,
    source: 'general',
    sarafi_id: null,
  };
}

/** The rows of the rate page: newest first, narrowed by funder and by a date window. */
export async function rateHistory(
  sql: Sql,
  pid: number,
  funderId: number | null,
  limit = 60,
): Promise<Row[]> {
  const rows = await sql.query<Row>(
    `SELECT r.id, r.sarafi_id, s.name AS funder, to_char(r.rate_date,'YYYY-MM-DD') AS rate_date,
            r.rate::text AS rate, r.note, r.version,
            u.name AS created_by_name, r.created_at
       FROM exchange_rates r
       LEFT JOIN sarafi s ON s.id = r.sarafi_id
       LEFT JOIN users u ON u.id = r.created_by
      WHERE r.project_id=$1 AND r.sarafi_id IS NOT DISTINCT FROM $2
      ORDER BY r.rate_date DESC, r.id DESC LIMIT $3`,
    [pid, funderId, limit],
  );
  return rows.map((row) => ({ ...row, rate: formatRate(BigInt(String(row.rate))) }));
}

/**
 * Save (or correct) one day's rate.
 *
 * A second save for the same funder on the same day rewrites that day's row rather than adding a
 * second figure for one day — «یک نرخ برای یک روز». The row's `version` is checked when the form
 * sends one, so two clerks correcting the same day cannot silently overwrite each other.
 */
export async function saveRate(db: Database, user: Actor, q: Row, body: Row, today: string): Promise<Row> {
  const pid = await projectAccess(db, user, q.project);
  const input = (body.data ?? body) as Row;
  const onDate = checkedDate(String(input.rate_date ?? today).trim(), 'تاریخ نرخ');
  if (onDate > today) fail(400, 'نرخ فردا را نمی‌توان ثبت کرد؛ تاریخ نرخ تا امروز است.');
  // A supervisor's window: seven days back, so today's and this week's rate can be fixed without
  // rewriting last month's books.
  const earliest = shiftDate(today, -RATE_BACKDATE_DAYS);
  if (!canWrite(user.role)) {
    const bound = await boundFunder(db, user.id);
    if (bound === null) fail(403, 'دسترسی شما فقط برای مشاهده است.');
    if (onDate < earliest)
      fail(403, `ناظر نرخ را تا ${RATE_BACKDATE_DAYS} روز گذشته می‌تواند ثبت یا اصلاح کند.`);
    // A supervisor declares *their funder's* rate and nothing else: the general rate belongs to the
    // office, and naming no funder at all would quietly write it.
    const wanted =
      input.sarafi_id == null || input.sarafi_id === '' ? bound : id(input.sarafi_id, 'تمویل‌کننده');
    if (Number(wanted) !== Number(bound))
      fail(403, 'نرخ هر تمویل‌کننده را فقط ناظر همان تمویل‌کننده ثبت می‌کند.');
  }
  const funderId =
    input.sarafi_id == null || input.sarafi_id === '' ? null : id(input.sarafi_id, 'تمویل‌کننده');
  if (funderId !== null) {
    const [owned] = await db.query<{ id: number }>(
      'SELECT id FROM sarafi WHERE id=$1 AND project_id=$2 AND archived_at IS NULL',
      [funderId, pid],
    );
    if (!owned) fail(400, 'حساب تمویل‌کننده معتبر نیست.');
  }
  const parsed = parseRate(input.rate);
  if (parsed === null)
    return fail(400, 'نرخ تبدیل معتبر نیست؛ عددی بین ۱ و ۱٬۰۰۰٬۰۰۰ با حداکثر چهار رقم اعشار.');
  const note = text(input.note, 400, 'یادداشت');
  return db.transaction(async (sql) => {
    // A supervisor writing on behalf of their funder without naming it: the rate is theirs.
    let target = funderId;
    if (target === null && user.role === 'viewer') target = await boundFunder(sql, user.id);
    const [before] = await sql.query<Row>(
      `SELECT * FROM exchange_rates
        WHERE project_id=$1 AND sarafi_id IS NOT DISTINCT FROM $2 AND rate_date=$3 FOR UPDATE`,
      [pid, target, onDate],
    );
    // The form sends the row's version beside the data (the record routes' own envelope); a version
    // inside the data is read too, since an importer may rebuild the body that way.
    const sentVersion = input.version !== undefined ? input.version : body.version;
    if (before && sentVersion !== undefined && Number(sentVersion) !== Number(before.version))
      fail(409, 'این نرخ در همین حال عوض شده است؛ صفحه را تازه کنید.');
    let saved: Row;
    if (before) {
      [saved] = await sql.query<Row>(
        `UPDATE exchange_rates SET rate=$1, note=$2, updated_at=now(), version=version+1
          WHERE id=$3 RETURNING *`,
        [parsed.toString(), note, before.id],
      );
    } else {
      [saved] = await sql.query<Row>(
        `INSERT INTO exchange_rates(project_id, sarafi_id, rate_date, rate, note, created_by)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
        [pid, target, onDate, parsed.toString(), note, user.id],
      );
    }
    await audit(
      sql,
      user.id,
      before ? 'update' : 'create',
      'exchange_rates',
      Number(saved.id),
      pid,
      before ?? null,
      saved,
    );
    return {
      ...saved,
      rate: formatRate(BigInt(String(saved.rate))),
      rate_date: onDate,
    };
  });
}

/** Delete one day's rate (a correction that removes a wrongly entered figure outright). */
export async function removeRate(db: Database, user: Actor, q: Row, rid: number): Promise<Row> {
  const pid = await projectAccess(db, user, q.project);
  return db.transaction(async (sql) => {
    const [row] = await sql.query<Row>(
      'SELECT * FROM exchange_rates WHERE id=$1 AND project_id=$2 FOR UPDATE',
      [rid, pid],
    );
    if (!row) fail(404, 'نرخ یافت نشد.');
    if (!canWrite(user.role)) {
      const bound = await boundFunder(sql, user.id);
      if (bound === null || Number(row.sarafi_id) !== Number(bound))
        fail(403, 'دسترسی شما فقط برای مشاهده است.');
    }
    await sql.query('DELETE FROM exchange_rates WHERE id=$1', [rid]);
    await audit(sql, user.id, 'delete', 'exchange_rates', rid, pid, row, null);
    return { ok: true };
  });
}

/** A YYYY-MM-DD date shifted by whole days (UTC arithmetic, no local-time drift). */
export function shiftDate(date: string, days: number): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

/** The Kabul calendar's today, the day every rate is recorded against. */
export function kabulToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kabul' }).format(new Date());
}
