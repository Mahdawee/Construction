import type { Row, Sql } from './db';
import { houseAccount } from './ledger';
import { hashPassword, type Actor } from './guard';
import { postMovements } from './records';

/**
 * A year of an office in one go, so the whole workspace can be tried against a real-size book
 * instead of the two-project sample: six projects, around a hundred workers, several thousand
 * documents, twelve months of attendance and payroll, leaves, contracts, machinery and settlements.
 *
 * Only reachable on a demo installation (`--demo`), where it is a scenario and not a ledger. It
 * writes the same rows a year of typing would — through the same tables, with the same checks — so
 * the reports, the account statements and the lists measure themselves against the rules they run on
 * real data. The numbers come from a seeded generator, so the same seed always builds the same year
 * and a finding can be reproduced.
 */
export const SMOKE_USER = 'smoke';
export const SMOKE_PASSWORD = 'SmokeOffice!2026';

/** A tiny deterministic generator: the same seed always builds the same year. */
function seeded(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  };
}

const dayOffset = (date: string, days: number) => {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const today = () => new Date().toISOString().slice(0, 10);
const monthOf = (date: string) => date.slice(0, 7);
/** The first day of the month `back` months before today, as YYYY-MM-01. */
const monthBack = (back: number) => {
  const now = new Date(today() + 'T00:00:00Z');
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  return d.toISOString().slice(0, 7);
};
const daysInMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

const FIRST = [
  'فرید',
  'مریم',
  'احمد',
  'زهرا',
  'عبدالله',
  'نرگس',
  'سمیع',
  'لیلا',
  'حکمت',
  'شکریه',
  'نصیر',
  'پروانه',
];
const LAST = [
  'احمدی',
  'حسینی',
  'صالحی',
  'نوری',
  'کریمی',
  'رضایی',
  'امینی',
  'حیدری',
  'سلطانی',
  'جوادی',
  'بابکر',
  'شریفی',
];
const POSITIONS = [
  'کارگر ساده',
  'بنا',
  'آرماتوربند',
  'نجار',
  'جوشکار',
  'راننده',
  'سرپرست ساحه',
  'انجنیر ساحه',
  'محاسب پروژه',
  'انباردار',
];
const DEPARTMENTS = ['اجرایی', 'فنی', 'مالی', 'تدارکات', 'اداری'];
const CATEGORIES = [
  'مواد ساختمانی',
  'اجرت کارگران',
  'حمل و نقل',
  'تیل و لوازم ماشین',
  'اداری',
  'کرایه ماشین',
  'خدمات',
  'متفرقه',
];
const PROJECTS = [
  ['مجتمع مسکونی آفتاب', 'PR-201', 'کابل، افغانستان', 'active'],
  ['سرک حلقوی شمال', 'PR-202', 'پروان، افغانستان', 'active'],
  ['بازسازی مکتب امید', 'PR-203', 'کابل، افغانستان', 'completed'],
  ['شفاخانهٔ ولایتی بامیان', 'PR-204', 'بامیان، افغانستان', 'active'],
  ['شبکهٔ آبرسانی کندز', 'PR-205', 'کندز، افغانستان', 'active'],
  ['پارک صنعتی هرات', 'PR-206', 'هرات، افغانستان', 'completed'],
] as const;
const SARAFI = ['صرافی اعتبار', 'صرافی نور', 'صرافی کابل بانک'];
const MACHINES = [
  ['بیل مکانیکی CAT 320D', 'بیل مکانیکی'],
  ['لودر کوماتسو WA380', 'لودر'],
  ['کمپرسی تویوتا ۱۰ تن', 'کمپرسی'],
  ['میکسر بنز ۲۶۳۰', 'میکسر'],
  ['بولدوزر کاتپیلر D6', 'بولدوزر'],
];

type Options = { projects?: number; staffPerProject?: number; months?: number; seed?: number };

/** Insert many rows that all share one shape, a few hundred at a time, in one statement per chunk. */
async function batch(
  sql: Sql,
  table: string,
  columns: string[],
  rows: unknown[][],
  tail = '',
  chunk = 300,
) {
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const values = part
      .map((_, r) => `(${columns.map((_, c) => `$${r * columns.length + c + 1}`).join(',')})`)
      .join(',');
    await sql.query(`INSERT INTO ${table}(${columns.join(',')}) VALUES${values}${tail}`, part.flat());
  }
}

/**
 * Fill the installation with the scenario. The office's own tables are emptied first, so it can be
 * run twice without doubling the books; sign-in accounts are added, never replaced.
 */
export async function fillSmokeOffice(
  sql: Sql,
  user: Actor,
  { projects = PROJECTS.length, staffPerProject = 20, months = 12, seed = 2026 }: Options = {},
) {
  const rnd = seeded(seed);
  const actor = user.id;
  const todayIso = today();
  await sql.query("UPDATE company SET name='شرکت ساختمانی بنیاد',address='کابل، افغانستان' WHERE id=1");

  // The category list is the office's own; the scenario adds what it needs and keeps the existing
  // ids, because a document refers to its category by number.
  await sql.query('DELETE FROM categories');
  await sql.query(
    `INSERT INTO categories(id,name) SELECT n,name FROM unnest($1::text[]) WITH ORDINALITY AS t(name,n)`,
    [CATEGORIES],
  );
  await sql.query(
    "SELECT setval(pg_get_serial_sequence('categories','id'), (SELECT max(id) FROM categories))",
  );
  const sarafiIds: number[] = [];
  for (const [i, name] of SARAFI.entries())
    sarafiIds.push(
      (
        await sql.query<{ id: number }>(
          'INSERT INTO sarafi(name,contact,code,kind) VALUES($1,$2,$3,$4) RETURNING id',
          [name, 'دفتر مرکزی', `X${i + 1}`, 'sarafi'],
        )
      )[0].id,
    );

  const started = dayOffset(todayIso, -months * 30 - 15);
  const projectIds: number[] = [];
  for (const [i, [name, code, location, status]] of PROJECTS.slice(0, projects).entries()) {
    const [row] = await sql.query<{ id: number }>(
      `INSERT INTO projects(name,code,location,status,sarafi_id,start_date) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
      [name, code, location, status, sarafiIds[i % sarafiIds.length], dayOffset(started, i * 12)],
    );
    projectIds.push(row.id);
  }
  for (const pid of projectIds)
    for (const [houseCode, houseName] of [
      ['P1', 'دفتر مرکزی'],
      ['P2', 'دفتر ساحه'],
      ['P3', 'مصارف اداری'],
    ] as const)
      await sql.query(
        'INSERT INTO kahta(project_id,kind,code,name) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [pid, 'P', houseCode, houseName],
      );

  // Each document keeps its own number series, and the counters are left where a real office would
  // leave them: a form's «next number» must never be one the scenario already used.
  const series: Record<string, number> = {};
  const nextOf = (key: string) => String((series[key] = (series[key] ?? 0) + 1));
  let pending = 0,
    people = 0,
    documents = 0;

  for (const [pi, pid] of projectIds.entries()) {
    const startDate = dayOffset(started, pi * 12);
    const sarafi = sarafiIds[pi % sarafiIds.length];
    const centre = await houseAccount(sql, pid, 'center');
    const site = await houseAccount(sql, pid, 'site');
    const office = await houseAccount(sql, pid, 'internal');

    // ── People ────────────────────────────────────────────────────────────────────────────────
    const staff: {
      id: number;
      account: number;
      salary: number;
      active: boolean;
      hire: string;
      leftAt?: string;
    }[] = [];
    const count = Math.max(2, Math.round(staffPerProject * (pi < 4 ? 1 : 0.6)));
    let staffCode = 0;
    for (let i = 0; i < count; i++) {
      const kind = rnd.next() < 0.15 ? 'daily_wage' : rnd.next() < 0.5 ? 'contract' : 'permanent';
      const salary = rnd.int(9, 42) * 100_000;
      const name = `${rnd.pick(FIRST)} ${rnd.pick(LAST)}`;
      const [acc] = await sql.query<{ id: number }>(
        "INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'S',$2,$3) RETURNING id",
        [pid, `S${++staffCode}`, name],
      );
      const terminated = pi === projects - 1 && i % 7 === 0;
      // A person who has left was hired before they left: the hire date is drawn from the term of
      // service, not from the project's start, or the row would read as "left before being hired".
      // Hired on or after the project began, and (for someone who has left) early enough that their
      // leaving date still falls after their hire. Both bounds are dates, not statuses.
      // Hired on or after the project began, and (for someone who has left) early enough that their
      // leaving date still falls after their hire. Both bounds are dates, not statuses.
      const served = Math.round(
        (Date.parse(todayIso + 'T00:00:00Z') - Date.parse(startDate + 'T00:00:00Z')) / 86_400_000,
      );
      const hire = terminated
        ? dayOffset(todayIso, -Math.min(rnd.int(120, 400), Math.max(30, served - 30)))
        : dayOffset(startDate, rnd.int(0, Math.min(120, Math.max(0, served))));
      const [emp] = await sql.query<{ id: number }>(
        `INSERT INTO employees(project_id,name,father_name,identity_no,position,department,employment_type,hire_date,termination_date,salary,currency,status,account_id,created_by,phone)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'AFN',$11,$12,$13,$14) RETURNING id`,
        [
          pid,
          name,
          rnd.pick(LAST),
          // Every worker carries a tazkira number: it is a required field on the form, and a sample
          // office without one cannot hand its own staff list back as a sheet.
          `13${rnd.int(10, 99)}-${rnd.int(1000, 9999)}-${rnd.int(100, 999)}`,
          POSITIONS[i % POSITIONS.length],
          DEPARTMENTS[i % DEPARTMENTS.length],
          kind,
          hire,
          terminated ? dayOffset(todayIso, -20) : null,
          salary,
          terminated ? 'terminated' : 'active',
          acc.id,
          actor,
          `07${rnd.int(70, 99)} ${rnd.int(100, 999)} ${rnd.int(100, 999)}`,
        ],
      );
      await sql.query('UPDATE kahta SET owner_type=$1,owner_id=$2 WHERE id=$3', [
        'employee',
        emp.id,
        acc.id,
      ]);
      staff.push({
        id: emp.id,
        account: acc.id,
        salary,
        active: !terminated,
        hire,
        leftAt: terminated ? dayOffset(todayIso, -20) : undefined,
      });
      people += 1;
    }

    // ── Machines ──────────────────────────────────────────────────────────────────────────────
    const machines: { id: number; account: number; rate: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const [title, type] = rnd.pick(MACHINES);
      const rate = rnd.int(12, 30) * 100_000;
      const [acc] = await sql.query<{ id: number }>(
        "INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'M',$2,$3) RETURNING id",
        [pid, `M${i + 1}`, `${title} ${i + 1}`],
      );
      const [m] = await sql.query<{ id: number }>(
        `INSERT INTO machinery(project_id,name,machine_type,serial_no,ownership,owner,rental_type,daily_rate,status,account_id,created_by)
         VALUES($1,$2,$3,$4,$5,$6,'daily',$7,$8,$9,$10) RETURNING id`,
        [
          pid,
          `${title} ${i + 1}`,
          type,
          `KBL-${rnd.int(1000, 9999)}`,
          rnd.next() < 0.5 ? 'owned' : 'rented',
          'گروه سپهر',
          rate,
          i === 3 ? 'maintenance' : 'active',
          acc.id,
          actor,
        ],
      );
      await sql.query('UPDATE kahta SET owner_type=$1,owner_id=$2 WHERE id=$3', ['machine', m.id, acc.id]);
      machines.push({ id: m.id, account: acc.id, rate });
    }

    // ── One year of documents, month by month ─────────────────────────────────────────────────
    for (let back = months - 1; back >= 0; back--) {
      const month = monthBack(back);
      const length = daysInMonth(month);
      // A document cannot be written before its project existed: the first month of a project starts on
      // the day the project does, so the scenario never dates a receipt into a project's past.
      const dayIn = (n: number) => {
        const day = `${month}-${String(Math.min(length, Math.max(1, n))).padStart(2, '0')}`;
        return day < startDate ? startDate : day;
      };
      if (month > monthOf(todayIso)) continue;

      // Money in, in two or three instalments a month.
      for (let k = 0; k < rnd.int(2, 3); k++) {
        const amount = String(rnd.int(8, 40) * 1_000_000);
        const date = dayIn(rnd.int(1, length));
        const [row] = await sql.query<Row>(
          `INSERT INTO receipts(project_id,doc_no,entry_date,sender,receiver,description,amount,currency,transfer_no,created_by,sarafi_id,account_id)
           VALUES($1,$2,$3,$4,'دفتر مالی پروژه',$5,$6,'AFN',$7,$8,$9,$10) RETURNING *`,
          [
            pid,
            nextOf('receipts'),
            date,
            SARAFI[pi % SARAFI.length],
            'دریافت وجه مرحله‌ای قرارداد',
            amount,
            `HV-${rnd.int(10000, 99999)}`,
            actor,
            sarafi,
            centre,
          ],
        );
        await postMovements(sql, user, 'receipts', { ...row, amount, currency: 'AFN' }, pid);
        documents += 1;
      }

      // Expenses against the parties, most approved, some waiting for the reviewer.
      for (let k = 0; k < rnd.int(8, 14); k++) {
        const amount = String(rnd.int(2, 90) * 10_000);
        const date = dayIn(rnd.int(1, length));
        const account = rnd.next() < 0.75 ? site : office;
        const waiting = rnd.next() < 0.18;
        const [row] = await sql.query<Row>(
          `INSERT INTO expenses(project_id,doc_no,entry_date,payer,description,account_id,category_id,amount,currency,approval_status,reviewed_by,reviewed_at,created_by,pay_side)
           VALUES($1,$2,$3,'دفتر ساحه',$4,$5,$6,$7,'AFN',$8,$9,$10,$11,'site') RETURNING *`,
          [
            pid,
            nextOf('expenses'),
            date,
            rnd.pick(CATEGORIES),
            account,
            rnd.int(1, CATEGORIES.length),
            amount,
            waiting ? 'pending' : 'approved',
            waiting ? null : actor,
            waiting ? null : date + 'T09:00:00Z',
            actor,
          ],
        );
        documents += 1;
        if (waiting) pending += 1;
        // A bill is in the ledger from the moment it is written, waiting or not — the balance simply
        // only counts the approved ones. That is exactly what a save does, so the scenario posts both.
        await postMovements(sql, user, 'expenses', row, pid);
      }

      // A worker's advance from the site cash, so the payslip has something to deduct.
      {
        const paid = rnd.pick(staff);
        const amount = String(rnd.int(2, 9) * 100_000);
        const date = dayIn(rnd.int(1, 20));
        const [row] = await sql.query<Row>(
          `INSERT INTO advances(project_id,account_id,entry_date,source,amount,currency,created_by,notes)
           VALUES($1,$2,$3,'site',$4,'AFN',$5,'پیش‌پرداخت معاش') RETURNING *`,
          [pid, paid.account, date, amount, actor],
        );
        await postMovements(
          sql,
          user,
          'advances',
          { ...row, account_id: paid.account, amount, currency: 'AFN', notes: 'پیش‌پرداخت معاش' },
          pid,
        );
        documents += 1;
      }

      // An exchange at the sarafi: afghani handed over, dollars received, one rate for both rows.
      if (back % 3 === 0) {
        const date = dayIn(rnd.int(1, length));
        const usdMinor = rnd.int(3, 25) * 1000;
        const afnMinor = usdMinor * 70 * 1000;
        const [row] = await sql.query<Row>(
          `INSERT INTO exchange(project_id,sarafi_id,account_id,entry_date,from_amount,from_currency,to_amount,to_currency,rate,notes,created_by)
           VALUES($1,$2,$3,$4,$5,'AFN',$6,'USD',$7,'تبدیل ارز',$8) RETURNING *`,
          // The deal names the account the money is paid *from* — the sarafi is the other side of it.
          [pid, sarafi, centre, date, String(afnMinor), String(usdMinor), '700000', actor],
        );
        await postMovements(sql, user, 'exchange', row, pid);
        documents += 1;
      }

      // Revenue delivered to the sarafi.
      if (back % 2 === 0) {
        const amount = String(rnd.int(3, 12) * 100_000);
        const date = dayIn(rnd.int(1, length));
        const [row] = await sql.query<Row>(
          `INSERT INTO revenue(project_id,doc_no,entry_date,amount,currency,submitter,receiver,description,created_by,sarafi_id)
           VALUES($1,$2,$3,$4,'AFN','دفتر ساحه',$5,'تسلیمی عواید',$6,$7) RETURNING *`,
          [pid, nextOf('revenue'), date, amount, SARAFI[pi % SARAFI.length], actor, sarafi],
        );
        await postMovements(
          sql,
          user,
          'revenue',
          { ...row, amount, currency: 'AFN', sarafi_id: sarafi },
          pid,
        );
        documents += 1;
      }

      // Attendance: every active worker, every day so far, Fridays a holiday.
      // Everyone on the books is marked for the days they were there: a worker who has left was still
      // working until their last day, and their final payslip is built from those marks.
      const active = staff.filter(
        (person) => person.active || (person.leftAt && person.leftAt >= `${month}-01`),
      );
      const marks: unknown[][] = [];
      for (const person of active)
        for (let d = 1; d <= length; d++) {
          const date = `${month}-${String(d).padStart(2, '0')}`;
          if (date > todayIso) break;
          // Nobody is marked before they were hired or after the day they left: the app refuses a mark
          // there, and a scenario that writes one fills the office with days it cannot explain.
          if (date < person.hire || date < startDate || (person.leftAt && date > person.leftAt)) continue;
          const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
          const roll = rnd.next();
          marks.push([
            pid,
            person.id,
            date,
            weekday === 5 ? 'holiday' : roll < 0.06 ? 'absent' : roll < 0.09 ? 'leave' : 'present',
            actor,
          ]);
        }
      await batch(
        sql,
        'attendance',
        ['project_id', 'employee_id', 'entry_date', 'status', 'updated_by'],
        marks,
        ' ON CONFLICT DO NOTHING',
      );

      // A machine's day on the site, and an occasional leave request.
      if (machines.length) {
        const machine = rnd.pick(machines);
        const date = dayIn(rnd.int(1, length));
        const kmOut = rnd.int(1000, 200000);
        await sql.query(
          `INSERT INTO machine_logs(project_id,machine_id,entry_date,driver,destination,time_out,time_in,km_out,km_in,hours,fuel_added,fuel_used,created_by)
           VALUES($1,$2,$3,$4,'ساحهٔ شمالی','07:00','15:30',$5,$6,$7,$8,$9,$10)`,
          [
            pid,
            machine.id,
            date,
            `${rnd.pick(FIRST)} ${rnd.pick(LAST)}`,
            kmOut,
            kmOut + rnd.int(10, 500),
            rnd.int(6, 10),
            rnd.int(40, 120),
            rnd.int(30, 100),
            actor,
          ],
        );
        documents += 1;
      }
      if (back % 2 === 0) {
        const person = rnd.pick(active);
        const from = dayIn(rnd.int(1, 20));
        const days = rnd.int(1, 3);
        // Leave is taken while employed: skip the person if the span would run outside their service.
        if (from < person.hire || (person.leftAt && dayOffset(from, days - 1) > person.leftAt)) continue;
        await sql.query(
          `INSERT INTO leaves(project_id,employee_id,start_date,end_date,days,kind,status,reason,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,'مرخصی شخصی',$8)`,
          [
            pid,
            person.id,
            from,
            dayOffset(from, days - 1),
            days,
            rnd.pick(['annual', 'sick', 'unpaid', 'other']),
            rnd.pick(['pending', 'approved', 'approved', 'rejected']),
            actor,
          ],
        );
      }
    }

    // ── Customers, one of which the contract of the phase is signed with ───────────────────────
    const customerIds: number[] = [];
    for (let c = 0; c < 6; c++) {
      const name = `${rnd.pick(['شرکت', 'گروه', 'مؤسسهٔ'])} ${rnd.pick(LAST)} ${rnd.pick(['ساخت', 'تجارت', 'انکشاف'])}`;
      const [acc] = await sql.query<{ id: number }>(
        "INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'U',$2,$3) RETURNING id",
        [pid, `U${c + 1}`, name],
      );
      const [row] = await sql.query<{ id: number }>(
        `INSERT INTO customers(project_id,kind,name,contact,phone,email,address,account_id,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          pid,
          c % 3 ? 'company' : 'individual',
          name,
          `مسئول قرارداد ${c + 1}`,
          `07${rnd.int(70, 99)} ${rnd.int(100, 999)} ${rnd.int(100, 999)}`,
          `buyer${c + 1}@example.af`,
          rnd.pick(['کابل، شهر نو', 'کابل، کارتهٔ سه', 'هرات، جادهٔ مخابرات', 'مزار، ناحیهٔ چهارم']),
          acc.id,
          actor,
        ],
      );
      await sql.query(`UPDATE kahta SET owner_type='customer', owner_id=$1 WHERE id=$2`, [row.id, acc.id]);
      customerIds.push(row.id);
    }

    // ── Contracts, with their rental lines and settlements ────────────────────────────────────
    for (let c = 0; c < 3; c++) {
      const amount = String(rnd.int(40, 300) * 1_000_000);
      const date = dayOffset(startDate, 10 + c * 20);
      // A contract is signed either with one of the office's own accounts or with a buyer; both
      // kinds of party have to age as badly as each other over a year of documents.
      const buyer = c === 1 ? customerIds[pi % customerIds.length] : null;
      const [row] = await sql.query<{ id: number }>(
        `INSERT INTO contracts(project_id,title,doc_no,party_type,${buyer ? 'customer_id' : 'account_id'},entry_date,start_date,end_date,amount,currency,status,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$6,$7,$8,'AFN',$9,$10) RETURNING id`,
        [
          pid,
          rnd.pick(['اعمار فاز اول', 'خاک‌برداری و تسطیح', 'کارهای تاسیساتی', 'دیوار احاطه']),
          `CT-${String(pi + 1).padStart(2, '0')}${c + 1}`,
          buyer ? 'customer' : 'kahta',
          buyer ?? site,
          date,
          dayOffset(date, rnd.int(60, 180)),
          amount,
          c === 2 ? 'completed' : 'active',
          actor,
        ],
      );
      documents += 1;
      if (c === 0 && machines.length)
        await sql.query(
          `INSERT INTO contract_machines(project_id,contract_id,machine_id,start_date,end_date,units,rental_type,rate,total)
           VALUES($1,$2,$3,$4,$5,$6,'daily',$7,$8)`,
          [
            pid,
            row.id,
            machines[0].id,
            date,
            dayOffset(date, 5),
            6,
            machines[0].rate,
            machines[0].rate * 6,
          ],
        );
      // Settlements belong to a contractor's contract: the app refuses one on a buyer's contract, so
      // the scenario must not write one either.
      for (let s = 0; buyer ? false : s < 2; s++)
        await sql.query(
          `INSERT INTO settlements(project_id,contract_id,entry_date,kind,description,quantity,unit,unit_price,amount,currency,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'AFN',$10)`,
          [
            pid,
            row.id,
            dayOffset(date, 20 + s * 25),
            s ? 'payment' : 'work',
            s ? 'تادیهٔ قسط' : 'کارکرد مرحله',
            s ? null : rnd.int(100, 5000),
            s ? null : 'متر مکعب',
            s ? null : rnd.int(50, 200) * 1000,
            String(s ? rnd.int(5, 30) * 1_000_000 : rnd.int(10, 60) * 1_000_000),
            actor,
          ],
        );
      documents += buyer ? 0 : 2;
    }

    // ── Payroll for every month the attendance covers ─────────────────────────────────────────
    for (let back = months - 1; back >= 0; back--) {
      const month = monthBack(back);
      if (month > monthOf(todayIso)) continue;
      const length = daysInMonth(month);
      await sql.query(
        // A paid day is a day present or a day on paid leave, exactly as `generatePayroll` counts it:
        // a simulated month whose figures disagree with the generator's would fail the checks that
        // expect the two to be one rule.
        `WITH marks AS (
           SELECT employee_id,COUNT(*) FILTER (WHERE status='present')::integer AS present,
                  COUNT(*) FILTER (WHERE status IN ('present','leave'))::integer AS paid
             FROM attendance
           WHERE project_id=$1 AND entry_date BETWEEN $2 AND $3 AND status IN ('present','leave')
           GROUP BY employee_id
         )
         INSERT INTO payroll(project_id,employee_id,pay_month,present_days,paid_days,salary,gross,advance,net,currency,created_by)
         SELECT $1,e.id,$4,COALESCE(m.present,0),COALESCE(m.paid,0),e.salary,
                round(e.salary::numeric*COALESCE(m.paid,0)/$5::integer)::bigint,0,
                round(e.salary::numeric*COALESCE(m.paid,0)/$5::integer)::bigint,e.currency,$6
         FROM employees e LEFT JOIN marks m ON m.employee_id=e.id
         -- Who was employed in this month, by date: someone hired afterwards is not on it, and someone
         -- who left during it still is, with the marks they actually worked.
         WHERE e.project_id=$1 AND e.archived_at IS NULL
           AND e.hire_date <= $3::date AND (e.termination_date IS NULL OR e.termination_date >= $2::date)
         ON CONFLICT(project_id,employee_id,pay_month) DO NOTHING`,
        [pid, `${month}-01`, `${month}-${length}`, month, length, actor],
      );
    }

    // The counters continue where the numbers written above end, so a new save does not repeat one.
    for (const table of ['receipts', 'expenses', 'revenue'] as const) {
      const [row] = await sql.query<{ max: string | null }>(
        `SELECT MAX(NULLIF(regexp_replace(doc_no,'\\D','','g'),'')::int)::text AS max FROM ${table} WHERE project_id=$1`,
        [pid],
      );
      if (row?.max)
        await sql.query(
          'INSERT INTO counters(project_id,namespace,value) VALUES($1,$2,$3) ON CONFLICT(project_id,namespace) DO UPDATE SET value=greatest(counters.value,excluded.value)',
          [pid, table, Number(row.max)],
        );
    }
    for (const kind of ['S', 'M', 'P', 'C', 'V', 'U', 'X']) {
      const [row] = await sql.query<{ max: string | null }>(
        `SELECT MAX(NULLIF(regexp_replace(code,'\\D','','g'),'')::int)::text AS max FROM kahta WHERE project_id=$1 AND kind=$2`,
        [pid, kind],
      );
      if (row?.max)
        await sql.query(
          'INSERT INTO counters(project_id,namespace,value) VALUES($1,$2,$3) ON CONFLICT(project_id,namespace) DO UPDATE SET value=greatest(counters.value,excluded.value)',
          [pid, `kahta:${kind}`, Number(row.max)],
        );
    }
  }

  // Every numbered document section keeps its own counter, and the scenario leaves each one where a
  // real office would: otherwise the next receipt the app hands out is a number the scenario already
  // printed, and saving it fails on the unique number of the project.
  for (const pid of projectIds)
    for (const [key, value] of Object.entries(series))
      await sql.query(
        `INSERT INTO counters(project_id,namespace,value) VALUES($1,$2,$3)
         ON CONFLICT(project_id,namespace) DO UPDATE SET value=GREATEST(counters.value,excluded.value)`,
        [pid, key, Number(value)],
      );

  // The office's own people: an administrator, an accountant and a viewer, so the scenario can be
  // walked through every role without making a user by hand first.
  const hash = await hashPassword(SMOKE_PASSWORD);
  for (const [username, name, role] of [
    [SMOKE_USER, 'مدیر ساحه (نمونه)', 'super_admin'],
    ['smoke-accountant', 'محاسب نمونه', 'accountant'],
    ['smoke-viewer', 'مشاهده‌گر نمونه', 'viewer'],
  ] as const) {
    const [row] = await sql.query<{ id: number }>(
      `INSERT INTO users(username,name,role,password_hash,active) VALUES($1,$2,$3,$4,true)
       ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash RETURNING id`,
      [username, name, role, hash],
    );
    for (const pid of projectIds)
      await sql.query(
        'INSERT INTO user_projects(user_id,project_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [row.id, pid],
      );
  }
  return { projects: projectIds.length, staff: people, documents, pending };
}
