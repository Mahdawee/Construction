import type { Row, Sql } from './db';
import { houseAccount, projectAccountOf } from './ledger';
import { hashPassword, type Actor } from './guard';
import { postMovements } from './records';
import { seedProjectCategories } from './directories';
import { postSettlement } from './settlements';
import { settlementMonthAmount, settlementMonths } from '../shared/settlement';

/**
 * A year of an office in one go, so the whole workspace can be tried against a real-size book
 * instead of the two-project sample: six projects, around a hundred workers, several thousand
 * documents, twelve months of wages, contracts, machinery and settlements.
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
  ['مجتمع مسکونی آفتاب', 'کابل، افغانستان', 'active'],
  ['سرک حلقوی شمال', 'پروان، افغانستان', 'active'],
  ['بازسازی مکتب امید', 'کابل، افغانستان', 'completed'],
  ['شفاخانهٔ ولایتی بامیان', 'بامیان، افغانستان', 'active'],
  ['شبکهٔ آبرسانی کندز', 'کندز، افغانستان', 'active'],
  ['پارک صنعتی هرات', 'هرات، افغانستان', 'completed'],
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

  // The category list and the funders are the project's own now: the scenario gives every project
  // the office's list and its own houses, and a document names the rows of its own project.
  await sql.query('DELETE FROM categories');
  await sql.query('DELETE FROM sarafi');

  const started = dayOffset(todayIso, -months * 30 - 15);
  const projectIds: number[] = [];
  const catIds: Record<number, number[]> = {};
  const funders: Record<number, number[]> = {};
  for (const [i, [name, location, status]] of PROJECTS.slice(0, projects).entries()) {
    const [row] = await sql.query<{ id: number }>(
      `INSERT INTO projects(name,location,status,start_date) VALUES($1,$2,$3,$4) RETURNING id`,
      [name, location, status, dayOffset(started, i * 12)],
    );
    projectIds.push(row.id);
  }
  for (const pid of projectIds) {
    catIds[pid] = await seedProjectCategories(sql, pid, CATEGORIES);
    funders[pid] = [];
    for (const [i, name] of SARAFI.entries())
      funders[pid]!.push(
        (
          await sql.query<{ id: number }>(
            'INSERT INTO sarafi(project_id,name,contact,code,kind) VALUES($1,$2,$3,$4,$5) RETURNING id',
            [pid, name, 'دفتر مرکزی', `X${i + 1}`, 'sarafi'],
          )
        )[0].id,
      );
    // The project card's own «حساب تمویل‌کننده» (retired from the form, still read as the default) is
    // the first house of this project.
    await sql.query('UPDATE projects SET sarafi_id=$1 WHERE id=$2', [funders[pid]![0], pid]);
    for (const [houseCode, houseName] of [
      ['P1', 'دفتر مرکزی'],
      ['P2', 'دفتر ساحه'],
      ['P3', 'مصارف اداری'],
    ] as const)
      await sql.query(
        'INSERT INTO kahta(project_id,kind,code,name) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [pid, 'P', houseCode, houseName],
      );
  }
  await sql.query(
    'INSERT INTO counters(project_id,namespace,value) SELECT id,$1,$2 FROM projects ON CONFLICT (project_id,namespace) DO UPDATE SET value=GREATEST(counters.value,excluded.value)',
    ['sarafi', SARAFI.length],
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
    const sarafi = funders[pid]![pi % funders[pid]!.length]!;
    const centre = await houseAccount(sql, pid, 'center');
    const site = await houseAccount(sql, pid, 'site');
    const office = await houseAccount(sql, pid, 'internal');

    // ── People ────────────────────────────────────────────────────────────────────────────────
    // A person is an account of the project — there is no personnel file any more — so a worker is
    // an `S…` row in the book, and the wage paid to that account is a document beside it.
    const staff: { id: number; account: number; name: string; rate: number; days: number }[] = [];
    const count = Math.max(2, Math.round(staffPerProject * (pi < 4 ? 1 : 0.6)));
    for (let i = 0; i < count; i++) {
      const rate = rnd.int(40, 160) * 10_000;
      const name = `${rnd.pick(FIRST)} ${rnd.pick(LAST)}`;
      const [acc] = await sql.query<{ id: number }>(
        "INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'S',$2,$3) RETURNING id",
        [pid, `S${i + 1}`, name],
      );
      // A worker is a row of «کارمندان» as well as an account: the settlement sheet reads his
      // contract start (hire date) and his monthly wage from that file.
      const [emp] = await sql.query<{ id: number }>(
        `INSERT INTO employees(project_id,name,position,hire_date,salary,account_id,status,created_by)
         VALUES($1,$2,'کارگر',$3,$4,$5,'active',$6) RETURNING id`,
        [pid, name, startDate, rate, acc.id, actor],
      );
      staff.push({ id: emp.id, account: acc.id, name, rate, days: rnd.int(18, 26) });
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
        `INSERT INTO machinery(project_id,name,machine_type,serial_no,ownership,owner,monthly_rate,account_id,contract_start_date,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [
          pid,
          `${title} ${i + 1}`,
          type,
          `KBL-${rnd.int(1000, 9999)}`,
          rnd.next() < 0.5 ? 'owned' : 'rented',
          'گروه سپهر',
          rate,
          acc.id,
          startDate,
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
          `INSERT INTO receipts(project_id,doc_no,entry_date,sender,receiver,description,amount,currency,transfer_no,created_by,sarafi_id,account_id,source_kind)
           VALUES($1,$2,$3,$4,'دفتر مالی پروژه',$5,$6,'AFN',$7,$8,$9,$10,'funder') RETURNING *`,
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
        // Every bill is paid out of the project's own book («پرداخت از» is gone): one of its three
        // desks — the site pays most of its own bills, the centre's office the rest — and a funder's
        // account is never credited with a bill. `pay_side` and `income_side` are written here exactly
        // as a save writes them, so the scenario reads like a year of real bills.
        const account = rnd.next() < 0.75 ? site : office;
        const waiting = rnd.next() < 0.18;
        const [row] = await sql.query<Row>(
          `INSERT INTO expenses(project_id,doc_no,entry_date,payer,description,account_id,category_id,amount,currency,approval_status,reviewed_by,reviewed_at,created_by,pay_side,income_side)
           VALUES($1,$2,$3,'دفتر ساحه',$4,$5,$6,$7,'AFN',$8,$9,$10,$11,$12,$13) RETURNING *`,
          [
            pid,
            nextOf('expenses'),
            date,
            rnd.pick(CATEGORIES),
            account,
            catIds[pid]![rnd.int(0, CATEGORIES.length - 1)],
            amount,
            waiting ? 'pending' : 'approved',
            waiting ? null : actor,
            waiting ? null : date + 'T09:00:00Z',
            actor,
            'site',
            'project',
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

      // A machine's day on the site.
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
    }

    // ── The sides contracts are signed with. The buyers page is gone, so each side is an account
    //     carrying the name the office would have typed, and a contract names it in words.
    const buyerAccounts: { id: number; name: string }[] = [];
    for (let c = 0; c < 6; c++) {
      const name = `${rnd.pick(['شرکت', 'گروه', 'مؤسسهٔ'])} ${rnd.pick(LAST)} ${rnd.pick(['ساخت', 'تجارت', 'انکشاف'])}`;
      const [acc] = await sql.query<{ id: number; name: string }>(
        "INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'U',$2,$3) RETURNING id,name",
        [pid, `U${pi * 10 + c + 1}`, name],
      );
      buyerAccounts.push(acc);
    }

    // ── Contracts, with their rental lines and settlements ────────────────────────────────────
    for (let c = 0; c < 3; c++) {
      const amount = String(rnd.int(40, 300) * 1_000_000);
      const date = dayOffset(startDate, 10 + c * 20);
      // A contract is signed either with one of the office's own accounts or with a buyer; both
      // kinds of party have to age as badly as each other over a year of documents.
      const buyer = c === 1 ? buyerAccounts[pi % buyerAccounts.length] : null;
      const [row] = await sql.query<{ id: number }>(
        `INSERT INTO contracts(project_id,title,doc_no,party_type,party_name,account_id,entry_date,start_date,end_date,amount,currency,status,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,'AFN',$10,$11) RETURNING id`,
        [
          pid,
          rnd.pick(['اعمار فاز اول', 'خاک‌برداری و تسطیح', 'کارهای تاسیساتی', 'دیوار احاطه']),
          `CT-${String(pi + 1).padStart(2, '0')}${c + 1}`,
          buyer ? 'customer' : 'kahta',
          buyer ? buyer.name : 'دفتر ساحه',
          buyer ? buyer.id : site,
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

    // ── A wage for every month: the workers by days, the machines by days and hours ────────────
    //    The wage is a document of the account book, posted the way the form posts one — debit the
    //    party's own account, credit the project's — so a year of the scenario leaves every account
    //    card agreeing with the payroll list. The project's own account is made here, once.
    await projectAccountOf(sql, actor, pid);
    {
      for (let back = months - 1; back >= 0; back--) {
        const month = monthBack(back);
        if (month > monthOf(todayIso)) continue;
        for (const worker of staff) {
          // A day count and a rate are both stored in hundredths, so the wage is the product of the
          // two divided by a hundred — the same arithmetic `recordSave` does for a typed slip.
          const gross = String(worker.rate * worker.days);
          const [row] = await sql.query<Row>(
            `INSERT INTO payroll(project_id,party_type,party_name,party_account,pay_month,days,basis,rate,gross,net,currency,created_by)
             VALUES($1,'employee',$2,$3,$4,$5,'daily',$6,$7,$7,'AFN',$8)
             ON CONFLICT (project_id,party_account,pay_month) WHERE archived_at IS NULL AND party_account IS NOT NULL DO NOTHING RETURNING *`,
            [pid, worker.name, worker.account, month, worker.days * 100, worker.rate, gross, actor],
          );
          if (row) await postMovements(sql, user, 'payroll', row, pid);
          documents += 1;
        }
        for (const machine of machines) {
          const hours = rnd.int(160, 260);
          const hourly = 90_000;
          const gross = String(hourly * hours);
          const [row] = await sql.query<Row>(
            `INSERT INTO payroll(project_id,party_type,party_name,party_account,pay_month,days,hours,basis,rate,gross,net,currency,created_by)
             VALUES($1,'machine','ماشین‌ری '||$2,$3,$4,2600,$5,'hourly',$6,$7,$7,'AFN',$8)
             ON CONFLICT (project_id,party_account,pay_month) WHERE archived_at IS NULL AND party_account IS NOT NULL DO NOTHING RETURNING *`,
            [pid, String(machine.id), machine.account, month, hours * 100, hourly, gross, actor],
          );
          if (row) await postMovements(sql, user, 'payroll', row, pid);
          documents += 1;
        }
      }
    }

    // ── A settlement sheet for one worker and one machine, so the «تصفیه‌حساب» page has rows ──
    //    The sheet is the office's own reckoning: the contract's start date, the chosen end date, the
    //    days or hours of each month (here: the days the worker attends, and the hours a machine
    //    runs), and what is left to pay — posted into the party's account with source `settlement`.
    {
      const endDate = dayOffset(startDate, 150);
      const settle = async (
        partyType: 'employee' | 'machine',
        partyId: number,
        partyAccount: number,
        partyName: string,
        rate: number,
        units: number,
        oil: number,
      ) => {
        const months = settlementMonths(startDate, endDate, 'gregorian');
        const rows = months.map((m, i) => ({
          period: m.period,
          unit: partyType === 'machine' ? ('hours' as const) : ('days' as const),
          units: BigInt(units + i) * 100n,
          amount: settlementMonthAmount(partyType, BigInt(rate), BigInt(units + i) * 100n, m.days),
        }));
        const totalDue = rows.reduce((sum, r) => sum + r.amount, 0n);
        const received = await sql.query<{ debit: string }>(
          `SELECT COALESCE(SUM(l.debit),0)::text AS debit FROM ledger l
            WHERE l.project_id=$1 AND l.account_id=$2 AND l.approval_status='approved'
              AND l.debit>0 AND l.source<>'payroll' AND l.source<>'settlement'
              AND l.entry_date BETWEEN $3 AND $4`,
          [pid, partyAccount, startDate, endDate],
        );
        const taken = BigInt(received[0]?.debit ?? 0);
        const oilStored = BigInt(oil);
        const payable = totalDue - taken - (partyType === 'machine' ? oilStored : 0n);
        const [sheet] = await sql.query<Row>(
          `INSERT INTO settlement_sheets(project_id,party_type,party_id,party_account,party_name,start_date,end_date,total_days,monthly_rate,currency,total_due,received_field,received_center,oil_remainder,payable,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'AFN',$10,$11,0,$12,$13,$14) RETURNING *`,
          [
            pid,
            partyType,
            partyId,
            partyAccount,
            partyName,
            startDate,
            endDate,
            settlementMonths(startDate, endDate, 'gregorian').length * 30,
            String(rate),
            totalDue.toString(),
            taken.toString(),
            oilStored.toString(),
            payable.toString(),
            actor,
          ],
        );
        for (const [seq, r] of rows.entries())
          await sql.query(
            `INSERT INTO settlement_rows(settlement_id,project_id,seq,period,unit,units,amount)
             VALUES($1,$2,$3,$4,$5,$6,$7)`,
            [sheet.id, pid, seq + 1, r.period, r.unit, r.units.toString(), r.amount.toString()],
          );
        await postSettlement(sql, user, pid, sheet);
        documents += 1;
      };
      if (staff.length) {
        const w = staff[0]!;
        await settle('employee', w.id, w.account, w.name, w.rate, w.days, 0);
      }
      if (machines.length) {
        const m = machines[0]!;
        await settle('machine', m.id, m.account, `ماشین‌ری ${m.id}`, m.rate, 200, 150000);
      }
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
    for (const kind of ['S', 'M', 'P', 'C', 'U', 'X', 'H']) {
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

  // The office's own people: an administrator, a project manager and a supervisor, so the scenario
  // can be walked through each of the three roles without making a user by hand first.
  const hash = await hashPassword(SMOKE_PASSWORD);
  for (const [username, name, role] of [
    [SMOKE_USER, 'مدیر ساحه (نمونه)', 'super_admin'],
    ['smoke-manager', 'مدیر پروژهٔ نمونه', 'project_manager'],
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
