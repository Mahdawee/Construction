import { randomBytes } from 'node:crypto';
import type { Database, Sql } from './db';
import { fail, hashPassword, officeCalendar, text, username, type Actor } from './guard';
import { standingAccounts } from './ledger';
import { postMovements, recordSave, spec } from './records';
import { dayOffset, today } from '../shared/values';
import { officeMonth } from '../shared/months';

/**
 * The categories the office files a bill under — its own twenty-four, in its own order.
 *
 * They replaced the ten this programme shipped with. The order is the office's: the works first,
 * then the site's own daily needs, then the plants and the materials, and the two categories that
 * take a scanned sheet («معاشات», «کرایه وسایط») among them.
 */
export const DEFAULT_CATEGORIES = [
  'پروژه',
  'دفتر',
  'آشپزخانه',
  'ابزار کار',
  'پرزه جات',
  'معاشات',
  'کرایه وسایط',
  'ترمیمات و حفظ و مراقبت',
  'تیل',
  'تیل پرچون',
  'کرش پلانت',
  'کانکریت پلانت',
  'اسفالت پلانت',
  'لابراتوار',
  'مواد ساختمانی',
  'آب ساحه',
  'کمیشن صرافی',
  'کاریگر روز مزد',
  'سیم تاو',
  'قالب کار',
  'شرکت مرکز',
  'اضافه خرچه',
  'متفرقه',
  'رئسای پروژه',
];

export async function markInstallation(sql: Sql, mode: 'demo' | 'office', samples = false) {
  const [state] = await sql.query(
    'SELECT instance_id,mode,demo_samples FROM app_installation WHERE singleton',
  );
  if (state) {
    if (state.mode !== mode)
      throw new Error('This database belongs to the other mode (office/demo). Nothing was replaced.');
    return state;
  }
  const [existing] = await sql.query('SELECT 1 FROM users LIMIT 1');
  if (mode === 'demo' && existing)
    throw new Error(
      'An unmarked database with users cannot be opened as demo. Preserve it separately before creating a new demo.',
    );
  const [saved] = await sql.query(
    'INSERT INTO app_installation(mode,demo_samples) VALUES($1,$2) RETURNING instance_id,mode,demo_samples',
    [mode, samples],
  );
  return saved;
}
async function addAdmin(sql: Sql, name: string, login: unknown, password: unknown) {
  const hash = await hashPassword(password);
  const [user] = await sql.query(
    'INSERT INTO users(username,password_hash,name,role) VALUES($1,$2,$3,$4) RETURNING id',
    [username(login), hash, name, 'super_admin'],
  );
  return user.id as number;
}
export async function createFirstAdmin(
  db: Database,
  input: { name?: unknown; username?: unknown; password?: unknown },
) {
  const name = text(input.name);
  if (!name) return fail(400, 'نام مدیر را وارد کنید.');
  return db.transaction(async (sql) => {
    // Only the local licensed desktop connects to this setup route. The transaction prevents two first users.
    const [state] = await sql.query('SELECT mode FROM app_installation WHERE singleton FOR UPDATE');
    if (state?.mode !== 'office' || (await sql.query('SELECT 1 FROM users LIMIT 1')).length)
      fail(409, 'حساب نخست قبلاً ایجاد شده است.');
    await addAdmin(sql, name, input.username, input.password);
    return { ok: true };
  });
}
export async function initialize(
  db: Database,
  demo: boolean,
  { localSetup = false }: { localSetup?: boolean } = {},
) {
  await db.transaction(async (sql) => {
    if (db.engine === 'postgres') await sql.query('SELECT pg_advisory_xact_lock(728431904)');
    const state = await markInstallation(sql, demo ? 'demo' : 'office', demo);
    if ((await sql.query('SELECT 1 FROM users LIMIT 1')).length) {
      if (
        !(
          await sql.query(
            "SELECT id FROM users WHERE active AND archived_at IS NULL AND role='super_admin' LIMIT 1",
          )
        ).length
      )
        throw new Error('No active administrator; contact the database operator.');
      return;
    }
    if (demo) return seedDemo(sql, Boolean(state.demo_samples));
    if (localSetup) return;
    if (!process.env.ADMIN_USER)
      throw new Error('First start requires ADMIN_USER and ADMIN_PASSWORD (at least 12 characters).');
    await addAdmin(sql, 'مدیر سیستم', process.env.ADMIN_USER, process.env.ADMIN_PASSWORD);
  });
}
export async function seedDemo(sql: Sql, samples: boolean) {
  const user = { id: await addAdmin(sql, 'احمد رحیمی', 'demo', randomBytes(30).toString('hex')) };
  if (!samples) return;
  await fillSamples(sql, user.id);
}
/**
 * The sample ledger every section of the app can be tried against: two active projects with
 * receipts, expenses in both approval states, an exchange-rate receipt, accounts of every kind,
 * machines and logbook rows, contracts with rental lines, settlements, revenue, advances, payroll and
 * wages. Shared by the demo launcher, the maintenance tool and the temporary data screen in
 * Settings, so "fill with samples" and "start the demo" produce the same office.
 */
/**
 * A month's wage, saved the way the payroll page saves one.
 *
 * The sample office has to have wages on its people's cards and three months of payroll to page; a
 * hand-written `INSERT` would leave those slips out of the ledger, and every account card would
 * disagree with the payroll list. This goes through `recordSave`, which is the same door the form
 * uses, so the demonstration books balance the way a real office's would.
 */
/**
 * A wage's days, held inside its month.
 *
 * A Jalali month is 29 or 30 days, so a flat 26 written in a sample is a typo the payroll check
 * catches; the days are clamped to the month the office's own calendar gives.
 */
async function clampedDays(sql: Sql, month: string, wanted: number) {
  const { days } = officeMonth(month, await officeCalendar(sql));
  return Math.max(1, Math.min(wanted, days));
}
async function saveWage(
  sql: Sql,
  user: Actor,
  project: number,
  wage: {
    name: string;
    type: 'employee' | 'machine';
    kind: 'S' | 'M';
    month: string;
    basis: 'daily' | 'hourly' | 'fixed';
    rate: number;
    days?: number;
    hours?: number;
  },
) {
  const calendar = await officeCalendar(sql);
  // One wage for one party in one month: the first pass pays the worker this month, so the volume
  // pass finds that slip and leaves it alone rather than failing on the unique key.
  const [paid] = await sql.query(
    `SELECT p.id FROM payroll p JOIN kahta k ON k.id=p.party_account
      WHERE p.project_id=$1 AND p.party_type=$2 AND p.pay_month=$3 AND k.name=$4`,
    [project, wage.type, wage.month, wage.name],
  );
  if (paid) return;
  await recordSave(
    { transaction: (fn: (s: Sql) => Promise<unknown>) => fn(sql) } as unknown as Database,
    user,
    'payroll',
    spec('payroll'),
    String(project),
    null,
    {
      data: {
        party_type: wage.type,
        party_name: wage.name,
        pay_month: wage.month,
        basis: wage.basis,
        rate: String(Math.round(wage.rate * 100)),
        days: String(wage.days ? await clampedDays(sql, wage.month, wage.days) : 0),
        hours: String(wage.hours ?? 0),
      },
    },
    undefined,
    calendar,
  );
}

export async function fillSamples(sql: Sql, actor: number) {
  // The samples post through the same routine a save uses, so the demo office's balances are the
  // balances of its documents — including the sarafi's account and the receipt's currency equivalent,
  // which a hand-written ledger row used to lose.
  const [account] = await sql.query<Actor>(
    'SELECT id,username,name,role,email,phone FROM users WHERE id=$1',
    [actor],
  );
  const user: Actor = { ...account, role: account.role };
  const day = today(),
    offset = (n: number) => dayOffset(day, n);
  await sql.query("UPDATE company SET name='شرکت ساختمانی بنیاد',address='کابل، افغانستان' WHERE id=1");
  const [sarafi] = await sql.query(
    "INSERT INTO sarafi(name,contact) VALUES('صرافی اعتبار','دفتر مرکزی') RETURNING id",
  );
  const projects = await sql.query(
    `INSERT INTO projects(name,code,location,status,sarafi_id,start_date) VALUES
      ('مجتمع مسکونی آفتاب','PR-104','کابل، افغانستان','active',$1,$2),('سرک حلقوی شمال','PR-102','پروان، افغانستان','active',$1,$3),('بازسازی مکتب امید','PR-101','کابل، افغانستان','completed',$1,$4) RETURNING id`,
    [sarafi.id, offset(-250), offset(-180), offset(-330)],
  );
  const pid = projects[0].id;
  // Every project opens its book with the three desks, its own account and the broker's — exactly as
  // the paper ledger opens; money that belongs to nobody in particular lands in a desk.
  for (const project of projects) await standingAccounts(sql, user.id, project.id);
  // `S1` (the worker's account) is made below with the wage that is paid to it; a second row with
  // that code would be a duplicate of the same person in the same project.
  const [k1, k2] = await sql.query(
    `INSERT INTO kahta(project_id,kind,code,name,phone) VALUES
      ($1,'C','C1','گروه عمرانی سپهر',NULL),($1,'V','V1','شرکت مصالح کوهستان',NULL) RETURNING id`,
    [pid],
  );
  const [cu] = await sql.query(
    "INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'U','U1','شرکت توسعهٔ آفتاب') RETURNING id",
    [pid],
  );
  // A machine is an account like every other party: `M1` holds its rent and its fuel.
  const [mach] = await sql.query(
    `WITH a AS (INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'M','M1','بیل مکانیکی CAT 320D') RETURNING id)
      INSERT INTO machinery(project_id,name,machine_type,serial_no,ownership,owner,rental_type,daily_rate,status,account_id,created_by)
      SELECT $1,'بیل مکانیکی CAT 320D','بیل مکانیکی','KBL-2048','rented','گروه سپهر','daily',1650000,'active',id,$2 FROM a RETURNING id`,
    [pid, user.id],
  );
  const [machAcc] = await sql.query('SELECT account_id AS id FROM machinery WHERE id=$1', [mach.id]);
  const [contract] = await sql.query(
    `INSERT INTO contracts(project_id,title,doc_no,party_type,account_id,entry_date,amount,status,created_by) VALUES($1,'خاک‌برداری و تسطیح ساحه','CT-001','kahta',$2,$3,68000000,'active',$4) RETURNING id`,
    [pid, k1.id, offset(-92), user.id],
  );
  // A buyer's contract names its side in words and points at that side's account, which is what the
  // ledger needs; there is no buyer page to hold the name any more.
  await sql.query(
    "INSERT INTO contracts(project_id,title,doc_no,party_type,party_name,account_id,entry_date,amount,status,created_by) VALUES($1,'اعمار فاز اول پروژه','CT-002','customer','شرکت توسعهٔ آفتاب',$2,$3,1200000000,'active',$4)",
    [pid, cu.id, offset(-178), user.id],
  );
  await sql.query(
    `INSERT INTO contract_machines(project_id,contract_id,machine_id,start_date,end_date,units,rental_type,rate,total) VALUES($1,$2,$3,$4,$5,6,'daily',1650000,9900000)`,
    [pid, contract.id, mach.id, offset(-6), offset(-1)],
  );
  // A worker is an account in «حساب‌ها» — there is no personnel file to hold a name any more — and
  // the wage paid to them is a document of that book.
  const [emp] = await sql.query(
    `INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'S','S1','فرید احمدی') RETURNING id`,
    [pid],
  );
  if (process.env.SEED_DEBUG) console.log('step:first wage');
  await saveWage(sql, user, pid, {
    name: 'فرید احمدی',
    type: 'employee',
    kind: 'S',
    month: lastMonths(1)[0]!,
    basis: 'daily',
    rate: 120000,
    days: 24,
  });
  for (const [i, project] of projects.entries()) {
    for (let j = 0; j < 6; j++) {
      const date = offset(-(j * 29 + 2 + i));
      const amounts = [73500000, 48750000, 92500000, 61250000, 82800000, 55000000];
      const value = String(Math.round(amounts[j] * (i === 0 ? 1 : i === 1 ? 0.71 : 0.29)));
      const [posted] = await sql.query(
        `INSERT INTO receipts(project_id,doc_no,entry_date,sender,receiver,description,amount,currency,transfer_no,created_by,sarafi_id,account_id)
          VALUES($1,$2,$3,'صرافی اعتبار','دفتر مالی پروژه',$4,$5,'AFN',$6,$7,(SELECT id FROM sarafi WHERE name='صرافی اعتبار' LIMIT 1),
            (SELECT id FROM kahta WHERE project_id=$1 AND kind='P' AND code='P1' LIMIT 1)) RETURNING *`,
        [
          project.id,
          String(106 - j),
          date,
          j === 0 ? 'حوالهٔ قسط اجرای پروژه' : 'دریافت وجه مرحله‌ای',
          value,
          `HV-${3810 + j + i * 10}`,
          user.id,
        ],
      );
      await postMovements(sql, user, 'receipts', posted, project.id);
      const expense = String(Math.round(Number(value) * [0.64, 0.51, 0.72, 0.65, 0.58, 0.59][j]));
      const [postedExpense] = await sql.query(
        `INSERT INTO expenses(project_id,doc_no,entry_date,payer,description,account_id,category_id,amount,currency,approval_status,reviewed_by,reviewed_at,created_by,pay_side)
          VALUES($1,$2,$3,'دفتر ساحه',$4,$5,$6,$7,'AFN','approved',$8,now(),$8,'site') RETURNING *`,
        [
          project.id,
          String(220 - j),
          offset(-(j * 29 + 1 + i)),
          [
            'خرید مواد ساختمانی',
            'تادیهٔ اجرت کارگران',
            'هزینهٔ حمل و نقل',
            'مصرف تیل ماشین‌آلات',
            'کرایهٔ لودر پروژه',
            'مصارف اداری',
          ][j],
          i ? null : k2.id,
          [1, 2, 3, 4, 7, 5][j],
          expense,
          user.id,
        ],
      );
      await postMovements(sql, user, 'expenses', postedExpense, project.id);
    }
    for (const n of [0, 1])
      await sql.query(
        `INSERT INTO expenses(project_id,doc_no,entry_date,description,category_id,amount,currency,created_by) VALUES($1,$2,$3,$4,$5,$6,'AFN',$7)`,
        [
          project.id,
          String(221 + n),
          offset(-n),
          n ? 'پرداخت تیل ماشین‌آلات' : 'خرید تجهیزات ساحه',
          n ? 4 : 1,
          n ? 2390000 : 6750000,
          user.id,
        ],
      );
  }
  const [usdReceipt] = await sql.query(
    `INSERT INTO receipts(project_id,doc_no,entry_date,sender,receiver,amount,currency,exchange_rate,equivalent_amount,equivalent_currency,description,created_by)
      VALUES($1,'107',$2,'دفتر مرکزی','محاسب ساحه',1450000,'USD',700000,101500000,'AFN','وجه ارزی قرارداد',$3) RETURNING *`,
    [pid, offset(-5), user.id],
  );
  await postMovements(sql, user, 'receipts', usdReceipt, pid);
  for (const advance of await sql.query(
    `INSERT INTO advances(project_id,account_id,entry_date,source,amount,currency,created_by,notes) VALUES($1,$2,$3,'site',350000,'AFN',$4,'پیش‌پرداخت معاش'),($1,$5,$3,'center',19000000,'AFN',$4,'تخصیص بودجه خرید مواد') RETURNING *`,
    [pid, emp.id, offset(-2), user.id, k2.id],
  ))
    await postMovements(sql, user, 'advances', advance, pid);
  const [delivered] = await sql.query(
    `INSERT INTO revenue(project_id,doc_no,entry_date,amount,currency,submitter,receiver,description,created_by,sarafi_id)
      VALUES($1,'1',$2,7100000,'AFN','دفتر ساحه','صرافی اعتبار','تسلیمی عواید پروژه',$3,
        (SELECT id FROM sarafi WHERE name='صرافی اعتبار' LIMIT 1)) RETURNING *`,
    [pid, offset(-3), user.id],
  );
  await postMovements(sql, user, 'revenue', delivered, pid);
  await sql.query(
    `INSERT INTO settlements(project_id,contract_id,entry_date,kind,description,quantity,unit,unit_price,amount,currency,created_by) VALUES
      ($1,$2,$3,'work','خاک‌برداری مرحلهٔ اول',25000,'متر مکعب',96000,24000000,'AFN',$5),($1,$2,$4,'payment','تادیهٔ قسط اول',NULL,NULL,NULL,13500000,'AFN',$5)`,
    [pid, contract.id, offset(-9), offset(-4), user.id],
  );
  // The machine's own account is paid for its work: six rented days of the contract above, so the
  // machine account shows what it earned instead of standing empty.
  const [rent] = await sql.query(
    `INSERT INTO expenses(project_id,doc_no,entry_date,payer,description,account_id,category_id,amount,currency,approval_status,reviewed_by,reviewed_at,created_by,pay_side)
      VALUES($1,'223',$2,'دفتر ساحه','کرایهٔ بیل مکانیکی — ۶ روز',$3,3,9900000,'AFN','approved',$4,now(),$4,'site') RETURNING *`,
    [pid, offset(-1), machAcc.id, user.id],
  );
  await postMovements(sql, user, 'expenses', rent, pid);
  await sql.query(
    `INSERT INTO machine_logs(project_id,machine_id,entry_date,driver,destination,time_out,time_in,km_out,km_in,hours,fuel_added,fuel_used,created_by) VALUES
      ($1,$2,$3,'عبدالله صالحی','ساحهٔ شمالی','07:00','15:30',125000,125900,750,12000,7500,$4)`,
    [pid, mach.id, offset(-1), user.id],
  );

  // Every account made above is tied to its record, so a later save of that machine or contractor
  // reuses the same account instead of opening a second one. A worker has no record behind the
  // account any more — the account *is* the worker.
  for (const [table, type, code] of [
    ['machinery', 'machine', 'M1'],
    ['contracts', 'contract', 'C1'],
  ] as const)
    await sql.query(
      `UPDATE kahta k SET owner_type=$1, owner_id=r.id
         FROM ${table} r JOIN kahta a ON a.id=r.account_id
        WHERE k.project_id=$2 AND k.code=$3 AND k.owner_type IS NULL
          AND r.project_id=$2`,
      [type, pid, code],
    );
  await fillMoreSamples(sql, user, {
    pid,
    sarafi: sarafi.id,
    staff: emp.id,
    k2: k2.id,
    k1: k1.id,
    cu: cu.id,
    mach: mach.id,
    machAcc: machAcc.id,
    contract: contract.id,
    emp: emp.id,
    offset,
  });
  for (const [i, p] of projects.entries())
    for (const [key, value] of [
      ['receipts', i ? 106 : 107],
      ['expenses', i ? 222 : 223],
      ['kahta:S', 1],
      ['kahta:C', 1],
      ['kahta:V', 1],
      ['kahta:U', 1],
      // Only project one has a machine and a sarafi account; keeping the counter at 0 there would
      // break the `value > 0` check, so the pair is skipped instead.
      ...(i
        ? []
        : ([
            ['kahta:M', 1],
            ['kahta:X', 1],
          ] as [string, number][])),
      ['revenue', 1],
    ])
      // A document saved above may already have opened an account of this kind and moved the counter
      // to where that account lives; the sample's own numbering must not step it back or collide.
      await sql.query(
        `INSERT INTO counters(project_id,namespace,value) VALUES($1,$2,$3)
         ON CONFLICT (project_id,namespace) DO UPDATE SET value=GREATEST(counters.value,excluded.value)`,
        [p.id, key, value],
      );
}

/**
 * The rest of the sample office, added after the first, hand-written rows so that each list is worth
 * paging through and the two sections the first pass left empty are filled.
 *
 * Why a second pass rather than more lines above: the first pass is a *story* — one contract, one
 * machine, one worker, each row explaining the next — and it is deliberately short so a reader can
 * see how the pieces connect. That is not enough to test a list: with 25 rows to a page, a section
 * of six never shows a second page, never shows the «۱–۲۵ از ۶۲» counter, and never exercises the
 * cursor. So this pass is *volume with plausible variety*: more workers, more vouchers, months of
 * exchange and wages across three months. Everything here goes through the same routines a
 * save uses, so balances remain the balances of the documents.
 *
 * It writes nothing a reset cannot remove: every row lands in a table `clearData` empties.
 */
async function fillMoreSamples(
  sql: Sql,
  user: Actor,
  ctx: {
    pid: number;
    sarafi: number;
    staff: number;
    k2: number;
    k1: number;
    cu: number;
    mach: number;
    machAcc: number;
    contract: number;
    emp: number;
    offset: (n: number) => string;
  },
) {
  const { offset } = ctx;
  // ---- Workers: enough of them that the accounts book and the payroll list both page.
  const people = [
    ['نصرالله کریمی', 'مسئول انبار', 'لوجستیک', 'permanent', 85, 2600000],
    ['زهرا نوری', 'مهندس سایت', 'اجرایی', 'permanent', 140, 4100000],
    ['عبدالبصیر شریفی', 'راننده لودر', 'ماشینری', 'contract', 62, 3100000],
    ['سمیرا اکبری', 'کارشناس تدارکات', 'اداری', 'permanent', 210, 2900000],
    ['گلاحمد نظری', 'استاد کار', 'اجرایی', 'permanent', 300, 2400000],
    ['نجیبه رضایی', 'حسابدار', 'مالی', 'contract', 48, 3300000],
    ['رحمتالله زاهدی', 'نگهبان ساحه', 'اداری', 'permanent', 175, 1800000],
    ['بشیر احمد ساپی', 'کارگر ماهر', 'اجرایی', 'daily_wage', 25, 1600000],
    ['محمد یاسین تره‌کی', 'آب‌رسان', 'ساحه', 'contract', 118, 1900000],
    ['فرشته صدیقی', 'دفتردار', 'اداری', 'permanent', 95, 2500000],
    ['عبدالرحیم یاور', 'مسئول تیل', 'لوجستیک', 'permanent', 132, 2200000],
    ['حبیب‌الله منصوری', 'بنا', 'ساحه', 'daily_wage', 41, 1700000],
    ['لیلما رسولی', 'کارشناس منابع بشری', 'اداری', 'permanent', 260, 3500000],
    ['سید اولاد حیدری', 'راننده', 'ماشینری', 'contract', 88, 2000000],
    ['عبدالغفار لعلزاد', 'آهن‌گر', 'ساحه', 'daily_wage', 33, 1750000],
    ['مژگان اسحاق‌زاده', 'کارشناس مالی', 'مالی', 'permanent', 145, 3100000],
    ['شاه ولی گفتنی', 'نگهبان', 'اداری', 'daily_wage', 12, 1500000],
    ['احمد شکیب نیازی', 'نقاش', 'ساحه', 'contract', 70, 2100000],
    ['رقیه احمدی', 'مسئول انبار ساحه', 'لوجستیک', 'permanent', 110, 2350000],
    ['ولایت حسین خاوری', 'عمله', 'ساحه', 'daily_wage', 18, 1450000],
    ['ثریا بامیک', 'کارمند اداری', 'اداری', 'contract', 52, 1950000],
    ['عبدالمتین صافی', 'مسئول کیفیت', 'اجرایی', 'permanent', 230, 3800000],
    ['نادیه سلطانی', 'ترجمان', 'اداری', 'contract', 36, 1850000],
    ['راز محمد شریفی', 'راننده تانکر آب', 'ماشینری', 'contract', 76, 2050000],
    ['عبدالحکیم راشد', 'برقکار', 'ساحه', 'daily_wage', 22, 1650000],
    ['حفیظه ایوبی', 'اپراتور کمپیوتر', 'اداری', 'permanent', 158, 2400000],
    ['محمد آصف کاویانی', 'سرپرست کارگران', 'ساحه', 'permanent', 205, 2650000],
    ['نجم‌الدین فرملی', 'کارگر ساده', 'ساحه', 'daily_wage', 9, 1400000],
  ] as const;
  // Every worker is an account of the project: `S…`, kind «پرسونل», and the wage paid to them posts
  // into it. The list is long enough that the accounts book has to page and search.
  const workers: { id: number; name: string }[] = [{ id: ctx.emp, name: 'فرید احمدی' }];
  // The first worker's account is made above, before the wage pass; their personnel details are made
  // here with the others so «کارمندان» reads as one file rather than as an exception.
  const [first] = await sql.query<{ id: number }>(
    `INSERT INTO employees(project_id,account_id,name,father_name,position,department,identity_no,
       employment,hire_date,salary,phone,status,notes)
     VALUES($1,$2,'فرید احمدی','محمد احمدی','مهندس ساحه','اجرایی','1401-0012-3456','permanent',$3,6200000,'0700111222','active','نمونهٔ آغاز داده') RETURNING id`,
    [ctx.pid, ctx.emp, offset(-420)],
  );
  await sql.query("UPDATE kahta SET owner_type='employee',owner_id=$1 WHERE id=$2", [first.id, ctx.emp]);
  for (const [i, [name, position, department, type, ago]] of people.entries()) {
    const [row] = await sql.query<{ id: number }>(
      `INSERT INTO kahta(project_id,kind,code,name,phone,notes)
       VALUES($1,'S',$2,$3,$4,$5) RETURNING id`,
      [
        ctx.pid,
        `S${100 + i}`,
        name,
        `07${String(700000000 + i * 12345).slice(0, 8)}`,
        `${position} · ${department} · ${type === 'daily_wage' ? 'روزمزد' : type === 'contract' ? 'قراردادی' : 'دایمی'} · استخدام ${offset(-ago)}`,
      ],
    );
    workers.push({ id: row.id, name });
    // The account is the worker; this is the file the office keeps about them. The monthly wage is
    // the figure the office signed the contract at, and the payslip of the month decides the money.
    const [person] = await sql.query<{ id: number }>(
      `INSERT INTO employees(project_id,account_id,name,father_name,position,department,identity_no,
         employment,hire_date,salary,phone,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active') RETURNING id`,
      [
        ctx.pid,
        row.id,
        name,
        '—',
        position,
        department,
        `1400-${String(1000 + i).slice(-4)}-${String(2000 + i * 7).slice(-4)}`,
        type,
        offset(-ago),
        String(people[i]![5]),
        `07${String(700000000 + i * 12345).slice(0, 8)}`,
      ],
    );
    // The account now belongs to this file, which is what lets the accounts page send a reader back
    // here to edit the party instead of opening a generic box.
    await sql.query("UPDATE kahta SET owner_type='employee',owner_id=$1 WHERE id=$2", [person.id, row.id]);
  }
  // A worker who has left: the account stays, archived, and the wage of the month they left is
  // still there to read.
  const [left] = await sql.query<{ id: number }>(
    `INSERT INTO kahta(project_id,kind,code,name,notes,archived_at)
     VALUES($1,'S','S199','عزیزالله امینی','کارگر · ختم کار '||$2::text,$3::timestamptz) RETURNING id`,
    [ctx.pid, offset(-38), `${offset(-38)}T00:00:00Z`],
  );
  workers.push({ id: left.id, name: 'عزیزالله امینی' });

  // ---- Customers, suppliers and contracts, so those lists have more than one row each.
  const others = await sql.query<{ id: number }>(
    `INSERT INTO kahta(project_id,kind,code,name) VALUES
      ($1,'U','U2','شرکت انکشافی نور'),($1,'U','U3','موسسهٔ خیریهٔ امید'),
      ($1,'V','V2','تصدی سمنت غوری'),($1,'V','V3','شرکت تیل و روغن پامیر'),
      ($1,'C','C2','شرکت مهندسی آریا'),($1,'C','C3','گروه ساختمانی البرز')
     RETURNING id`,
    [ctx.pid],
  );
  const [, , v2, v3, c2, c3] = others;
  // A section of three names cannot page, and a reader who is shown a pager on a list of three
  // concludes the pager is broken. These are ordinary offices and shops this kind of project deals
  // with; each gets the same account the first pass gives its own customer, so the row is complete
  // rather than a name with nowhere for the money to live.
  const buyers: [string, string, string][] = [
    ['company', 'شرکت لوجستیک پامیر', 'کرایهٔ لاری'],
    ['company', 'تصدی ساختمانی هندوکش', 'قرارداد فرعی'],
    ['individual', 'حاجی نصیر احمد', 'خرید شن و ماسه'],
    ['company', 'شرکت مواد ساختمانی کابل', 'سمنت و میلگرد'],
    ['individual', 'ملک عبدالرحمان', 'کرایهٔ زمین'],
    ['company', 'شرکت ترمیم سرک‌ها', 'قیر و قیرپاشی'],
    ['individual', 'سیدال خان', 'کارگر روزمزد'],
    ['company', 'شرکت برش سنگ هرات', 'سنگ تراش'],
    ['individual', 'محمد یوسف نظری', 'حمل و نقل'],
    ['company', 'شرکت تجهیزات برقی سهار', 'کابل و تابلو'],
    ['individual', 'استاد رحیم نجار', 'در و پنجره'],
    ['company', 'شرکت آهن‌فروشی بلخ', 'میلگرد و تیرآهن'],
    ['individual', 'حاجی گل احمد', 'کرایهٔ ماشین'],
    ['company', 'شرکت نقاشی و ترمیم زرمینه', 'رنگ و تینر'],
    ['individual', 'عبدالقدیر شیشه‌بر', 'شیشهٔ پنجره'],
    ['company', 'شرکت لوله‌فروشی کابل', 'لوله و اتصالات'],
    ['individual', 'ملا شیر احمد', 'کارگر بنایی'],
    ['company', 'شرکت سرامیک هرات', 'کاشی و سرامیک'],
    ['individual', 'نجیب‌الله برقی', 'تأسیسات برقی'],
    ['company', 'شرکت شن و ماسهٔ لوگر', 'شن و ماسه'],
    ['individual', 'سید داود', 'حمل مصالح'],
    ['company', 'شرکت چوب‌فروشی پکتیا', 'تخته و تیر'],
    ['individual', 'استاد کریم جوشکار', 'کارهای فلزی'],
    ['company', 'شرکت پلاستیک‌سازی جلال‌آباد', 'لولهٔ پلاستیک'],
    ['individual', 'حاجی محمد اکبر', 'خرید سنگ'],
    ['company', 'شرکت ترانسپورت سالنگ', 'کرایهٔ موتر'],
    ['individual', 'عبدالواحد', 'مصالح متفرقه'],
    ['company', 'شرکت سمنت غوری', 'سمنت'],
  ];
  for (const [i, [, name]] of buyers.entries()) {
    const [row] = await sql.query<{ id: number }>(
      "INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'U',$2,$3) RETURNING id",
      [ctx.pid, `U${20 + i}`, name],
    );
    if (!row) throw new Error('طرف قرارداد نمونه ساخته نشد.');
  }
  await sql.query(
    `INSERT INTO contracts(project_id,title,doc_no,party_type,account_id,entry_date,amount,status,created_by) VALUES
      ($1,'تأمین سمنت — فاز دوم','CT-003','kahta',$2,$3,42000000,'active',$4),
      ($1,'کرایهٔ ماشینآلات خاکبرداری','CT-004','kahta',$5,$3,18500000,'completed',$4),
      ($1,'اعمار دیوار حفاظتی','CT-005','kahta',$6,$7,96000000,'active',$4),
      ($1,'تأمین تیل ماشینآلات','CT-006','kahta',$8,$7,12300000,'active',$4)`,
    [ctx.pid, v2.id, offset(-120), user.id, c2.id, c3.id, offset(-200), v3.id],
  );

  // ---- More contracts: a section of six is a list nobody can page, and a contract list is one of
  //      the two things this office opens first. Each names an account that already exists.
  for (const [i, [title, amount, status, account]] of (
    [
      ['تأمین میلگرد — فاز اول', 52000000, 'active', v2],
      ['کرایهٔ بیل مکانیکی', 14300000, 'completed', c2],
      ['اعمار کانال آبیاری', 74500000, 'active', c3],
      ['تأمین تیل دیزل', 9800000, 'completed', v3],
      ['نقاشی و ترمیم دفتر', 6700000, 'active', v2],
      ['حمل مصالح به ساحه', 21500000, 'active', c3],
      ['تأمین سمنت — فاز سوم', 39400000, 'active', v3],
      ['کرایهٔ لاری زنجیری', 11200000, 'completed', c2],
      ['اعمار اتاق نگهبانی', 8600000, 'active', v2],
      ['تأمین آب و برق ساحه', 15900000, 'active', c3],
      ['خاک‌برداری ساحهٔ شرقی', 47600000, 'completed', c2],
      ['تأمین تیر و تخته', 7300000, 'active', v3],
      ['کارهای فلزی دروازه', 12400000, 'active', c3],
      ['تأمین رنگ و تینر', 5400000, 'completed', v2],
      ['اعمار حوض آب', 10100000, 'active', v3],
      ['تأمین لولهٔ پی‌وی‌سی', 6900000, 'active', v2],
      ['کرایهٔ پمپ کانکریت', 18700000, 'completed', c3],
      ['اعمار دیوار سنگی', 44300000, 'active', c2],
      ['تأمین آهن‌آلات دروازه', 12800000, 'active', v3],
      ['کارهای سفیدکاری', 9100000, 'completed', c3],
      ['تأمین کاشی و سرامیک', 16400000, 'active', v2],
      ['اعمار تصفیهٔ آب', 33200000, 'active', c2],
    ] as const
  ).entries())
    await sql.query(
      `INSERT INTO contracts(project_id,title,doc_no,party_type,account_id,entry_date,amount,status,created_by)
       VALUES($1,$2,$3,'kahta',$4,$5,$6,$7,$8)`,
      [
        ctx.pid,
        title,
        `CT-${String(101 + i)}`,
        account.id,
        offset(-(150 + i * 9)),
        String(amount),
        status,
        user.id,
      ],
    );

  // ---- Exchange: the one section that had no rows at all. A sarafi buying dollars is the ordinary
  //      transaction in this office, and without a sample nobody could see what the screen is for.
  for (const [i, [from, to, rate, amount]] of (
    [
      ['AFN', 'USD', 68, 34000000],
      ['USD', 'AFN', 70, 4200000],
      ['AFN', 'USD', 69, 15500000],
      ['AFN', 'USD', 71, 28400000],
      ['USD', 'AFN', 72, 190000],
    ] as const
  ).entries()) {
    const fromAmount = BigInt(amount),
      per = BigInt(rate);
    // The rate is afghani per dollar, a plain number: 68 means 68 AFN for one USD. Buying dollars
    // divides, selling multiplies — the same two directions the form offers.
    const toAmount =
      from === 'AFN'
        ? // Rounded down to the nearest whole unit: half a cent is not a banknote.
          fromAmount / per
        : fromAmount * per;
    const [row] = await sql.query(
      `INSERT INTO exchange(project_id,sarafi_id,account_id,entry_date,from_amount,from_currency,to_amount,to_currency,rate,notes,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        ctx.pid,
        ctx.sarafi,
        ctx.k2,
        offset(-(i * 11 + 4)),
        String(fromAmount),
        from,
        String(toAmount),
        to,
        String(per),
        to === 'USD' ? 'خرید دالر برای تادیهٔ قرارداد' : 'تبدیل دالر به افغانی',
        user.id,
      ],
    );
    await postMovements(sql, user, 'exchange', row, ctx.pid);
  }

  // ---- The wages of the last three months, one slip per worker per month, so the accounts book has
  //      a wage on every person's card and the payroll list pages. Each slip is saved through the
  //      same routine a typed one is, so the ledger agrees with the list.
  for (const month of lastMonths(3))
    for (const [i, worker] of workers.entries())
      await saveWage(sql, user, ctx.pid, {
        name: worker.name,
        type: 'employee',
        kind: 'S',
        month,
        basis: 'daily',
        rate: 60000 + (i % 7) * 12000,
        days: 22 + (i % 5),
      });

  // The sheet a wage is reckoned from is a photograph, so the samples carry one: a one-pixel PNG is
  // enough for the card to have a name to show and a download to open, and every sample sheet points
  // at it rather than at twelve copies of the same bytes.
  const [sheetFile] = await sql.query<{ id: string }>(
    `INSERT INTO files(id,name,mime,bytes)
     VALUES(gen_random_uuid(),'حاضری-نمونه.png','image/png',
       decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/aB2sAAAAASUVORK5CYII=','base64'))
     RETURNING id`,
  );
  // ---- «حاضری و کارکرد»: one sheet per worker per month, the way the office really files a wage —
  //      a photograph of the site's attendance, plus the days and hours counted off it. The wage above
  //      is the slip; this is the paper behind it, and the payroll card reads the sheet.
  for (const month of lastMonths(3))
    for (const [i, worker] of workers.slice(0, 6).entries())
      await sql.query(
        `INSERT INTO timesheets(project_id,party_type,account_id,party_name,period,total_days,total_hours,rate,currency,file_id,notes,created_by)
         VALUES($1,'employee',$2,$3,$4,$5,$6,$7,'AFN',$8,$9,$10)`,
        [
          ctx.pid,
          worker.id,
          worker.name,
          month,
          String((22 + (i % 5)) * 100),
          String(176 * 100),
          String(60000 + (i % 7) * 12000),
          sheetFile!.id,
          `حاضری ${month} — از دفتر ساحه`,
          user.id,
        ],
      );
  // Machines keep the same sheet, from the logbook: the days a loader worked and the hours on the
  // clock. A hire is reckoned from it, so the sample has one of those too.
  const machineAccounts = await sql.query<{ id: number; name: string }>(
    "SELECT id,name FROM kahta WHERE project_id=$1 AND kind='M' ORDER BY id LIMIT 3",
    [ctx.pid],
  );
  for (const month of lastMonths(2))
    for (const [i, machine] of machineAccounts.entries()) {
      await sql.query(
        `INSERT INTO timesheets(project_id,party_type,account_id,party_name,period,total_days,total_hours,rate,currency,file_id,notes,created_by)
         VALUES($1,'machine',$2,$3,$4,$5,$6,'0','AFN',$7,$8,$9)`,
        [
          ctx.pid,
          machine.id,
          machine.name,
          month,
          String((18 + (i % 6)) * 100),
          String((140 + i * 9) * 100),
          sheetFile!.id,
          `لاگ‌بوک ${month}`,
          user.id,
        ],
      );
    }

  // ---- اجراأت و جمع: the shop that sells on credit and is paid weeks later. Every row goes through
  //      `postMovements`, so the party's own statement and the project's mirror both agree with the
  //      list; the last three parties are left with a balance so the «owed» figure is not always zero.
  const creditParties = [
    ['سمنت فروشی نور', 5],
    ['تیل و روغن پامیر', 8],
    ['سیم‌گل فروشی کابل', 2],
    ['کاریگر سنگ‌تراشی', 1],
    ['تأمین‌کنندهٔ میلگرد', 4],
  ] as const;
  const creditAccounts = new Map<string, number>();
  for (const [i, [party]] of creditParties.entries()) {
    const [opened] = await sql.query<{ id: number }>(
      `INSERT INTO kahta(project_id,kind,code,name)
       SELECT $1,$4::text,'C'||(200+$2),$3::text
       WHERE NOT EXISTS (SELECT 1 FROM kahta WHERE project_id=$1 AND name=$3::text)
       RETURNING id`,
      [ctx.pid, i, party, 'C'],
    );
    // `sql.query` answers with the array of rows itself (not a `{ rows }` wrapper, as pg does).
    creditAccounts.set(
      party,
      opened?.id ??
        (
          await sql.query<{ id: number }>('SELECT id FROM kahta WHERE project_id=$1 AND name=$2', [
            ctx.pid,
            party,
          ])
        )[0]!.id,
    );
  }
  // Sixteen credits over the last few months, twelve payments against them. Enough to page, and
  // enough that the aged balances differ: the first three parties are paid in full, one half, one not
  // at all, so the «owed» figure on the screen is not always zero.
  for (let i = 0; i < 20; i++) {
    const [party, cat] = creditParties[i % creditParties.length]!;
    const accountId = creditAccounts.get(party)!;
    const amount = 3800000 + i * 745000;
    const [creditRow] = await sql.query(
      `INSERT INTO credits(project_id,doc_no,entry_date,account_id,party_name,side,kind,category_id,description,quantity,unit,unit_price,amount,currency,created_by)
       VALUES($1,$2,$3,$4,$5,'site','credit',$6,$7,40,'بوری',$8,$9,'AFN',$10) RETURNING *`,
      [
        ctx.pid,
        String(700 + i * 2),
        offset(-(i * 9 + 6)),
        accountId,
        party,
        cat,
        `خرید ${party} — قرض`,
        String(Math.round(amount / 40)),
        String(amount),
        user.id,
      ],
    );
    await postMovements(sql, user, 'credits', creditRow, ctx.pid);
    if (i < 14) {
      const paid = i % 4 === 3 ? 0 : i % 3 === 0 ? amount : Math.round(amount / 2);
      if (!paid) continue;
      const [payment] = await sql.query(
        `INSERT INTO credits(project_id,doc_no,entry_date,account_id,party_name,side,kind,amount,currency,description,created_by)
         VALUES($1,$2,$3,$4,$5,'site','payment',$6,'AFN',$7,$8) RETURNING *`,
        [
          ctx.pid,
          String(701 + i * 2),
          offset(-(i * 3 + 1)),
          accountId,
          party,
          String(paid),
          `تادیه به ${party}`,
          user.id,
        ],
      );
      await postMovements(sql, user, 'credits', payment, ctx.pid);
    }
  }

  // ---- Advances and revenue, enough of each to page. Both go through `postMovements`, so the money
  //      lands in the ledger exactly as a typed voucher would; a hand-written row here would leave the
  //      account cards and the reports disagreeing with the list.
  for (const [i, [amount, source, note, account]] of (
    [
      [480000, 'site', 'پیش‌پرداخت معاش کارگران', ctx.staff],
      [1250000, 'site', 'خرید ابزار دستی', ctx.k2],
      [3400000, 'center', 'تخصیص بودجهٔ سمنت', ctx.k2],
      [760000, 'site', 'کرایهٔ پیک', ctx.k1],
      [5200000, 'center', 'بودجهٔ تیل ماشین‌آلات', ctx.k2],
      [910000, 'site', 'پیش‌پرداخت مزد روزمزد', ctx.staff],
      [6400000, 'center', 'خرید میلگرد', ctx.k2],
      [1850000, 'site', 'مصارف متفرقهٔ ساحه', ctx.k1],
      [2750000, 'center', 'بودجهٔ کرایهٔ ماشین', ctx.k2],
      [1100000, 'site', 'پیش‌پرداخت نگهبان', ctx.staff],
      [8300000, 'center', 'تخصیص بودجهٔ قرارداد', ctx.k2],
      [640000, 'site', 'کرایهٔ وسایل دفتر', ctx.k1],
      [3900000, 'center', 'خرید تیر و تخته', ctx.k2],
      [1450000, 'site', 'پیش‌پرداخت راننده', ctx.staff],
      [4700000, 'center', 'بودجهٔ لوله و پمپ', ctx.k2],
      [980000, 'site', 'مصارف روشنایی ساحه', ctx.k1],
      [2950000, 'center', 'بودجهٔ پترول', ctx.k2],
      [560000, 'site', 'پیش‌پرداخت کارگر', ctx.staff],
      [3100000, 'center', 'بودجهٔ خرید سمنت', ctx.k2],
      [720000, 'site', 'کرایهٔ موتر باربری', ctx.k1],
      [2400000, 'center', 'تخصیص بودجهٔ دیوار حفاظتی', ctx.k2],
      [1350000, 'site', 'پیش‌پرداخت معاش ماه آینده', ctx.staff],
      [4900000, 'center', 'بودجهٔ تجهیزات ساحه', ctx.k2],
      [880000, 'site', 'مصارف پذیرایی جلسه', ctx.k1],
      [5200000, 'center', 'تخصیص بودجهٔ فاز دوم', ctx.k2],
    ] as const
  ).entries()) {
    const [advanceRow] = await sql.query(
      `INSERT INTO advances(project_id,account_id,entry_date,source,amount,currency,created_by,notes)
       VALUES($1,$2,$3,$4,$5,'AFN',$6,$7) RETURNING *`,
      [ctx.pid, account, offset(-(i * 6 + 8)), source, String(amount), user.id, note],
    );
    await postMovements(sql, user, 'advances', advanceRow, ctx.pid);
  }
  const deliveries: [number, string, string][] = [
    [7100000, 'دفتر ساحه', 'تسلیمی عواید پروژه'],
    [4300000, 'دفتر مرکزی', 'عواید کرایهٔ ماشین'],
    [9800000, 'دفتر ساحه', 'تسلیمی مرحلهٔ اول'],
    [2650000, 'دفتر ساحه', 'عواید فروش مصالح'],
    [5400000, 'دفتر مرکزی', 'عواید قرارداد فرعی'],
    [1200000, 'دفتر ساحه', 'عواید خدمات مشوره‌ای'],
    [7800000, 'دفتر مرکزی', 'تسلیمی مرحلهٔ دوم'],
    [3300000, 'دفتر ساحه', 'عواید حمل و نقل'],
    [6100000, 'دفتر ساحه', 'عواید اجارهٔ وسایل'],
    [4500000, 'دفتر مرکزی', 'تسلیمی نهایی'],
    [1900000, 'دفتر ساحه', 'عواید سنگ تراشی'],
    [8700000, 'دفتر مرکزی', 'عواید قرارداد جدید'],
    [2500000, 'دفتر ساحه', 'عواید خاکبرداری'],
    [5100000, 'دفتر ساحه', 'تسلیمی مرحلهٔ سوم'],
    [3700000, 'دفتر مرکزی', 'عواید مشوره‌دهی'],
    [6900000, 'دفتر ساحه', 'عواید تأمین مصالح'],
    [2100000, 'دفتر ساحه', 'عواید کرایهٔ لاری'],
    [9400000, 'دفتر مرکزی', 'تسلیمی پروژهٔ مکتب'],
    [1500000, 'دفتر ساحه', 'عواید کارهای متفرقه'],
    [5800000, 'دفتر مرکزی', 'عواید قرارداد سرک'],
  ];
  for (const [i, [amount, submitter, description]] of deliveries.entries()) {
    const [row] = await sql.query(
      `INSERT INTO revenue(project_id,doc_no,entry_date,amount,currency,submitter,receiver,description,created_by,sarafi_id)
       VALUES($1,$2,$3,$4,'AFN',$5,'صرافی اعتبار',$6,$7,
         (SELECT s.id FROM sarafi s WHERE s.name='صرافی اعتبار' LIMIT 1)) RETURNING *`,
      [ctx.pid, String(20 + i), offset(-(i * 5 + 3)), String(amount), submitter, description, user.id],
    );
    await postMovements(sql, user, 'revenue', row, ctx.pid);
  }

  // ---- More vouchers, so receipts and expenses each page. Small amounts, ordinary descriptions.
  for (let i = 0; i < 26; i++) {
    const date = offset(-(i * 3 + 1));
    const amount = 1200000 + ((i * 731) % 40) * 190000;
    const [receipt] = await sql.query(
      `INSERT INTO receipts(project_id,doc_no,entry_date,sender,receiver,description,amount,currency,created_by,account_id)
       VALUES($1,$2,$3,'دفتر مرکزی','خزانهٔ پروژه',$4,$5,'AFN',$6,$7) RETURNING *`,
      [
        ctx.pid,
        String(400 + i),
        date,
        ['دریافت وجه مرحلهٔ دوم', 'تسلیمی نقدی ساحه', 'وصول مطالبات قرارداد', 'دریافت پیشپرداخت'][i % 4],
        String(amount),
        user.id,
        ctx.k2,
      ],
    );
    await postMovements(sql, user, 'receipts', receipt, ctx.pid);
    const [expense] = await sql.query(
      `INSERT INTO expenses(project_id,doc_no,entry_date,payer,description,account_id,category_id,amount,currency,approval_status,reviewed_by,reviewed_at,created_by,pay_side)
       VALUES($1,$2,$3,'دفتر ساحه',$4,$5,$6,$7,'AFN',$8,$9,now(),$9,'site') RETURNING *`,
      [
        ctx.pid,
        String(500 + i),
        date,
        ['خرید مواد', 'کرایهٔ وسایل', 'تیل ماشینآلات', 'اجرت کارگران روزمزد', 'مصارف دفتری'][i % 5],
        ctx.k2,
        [1, 2, 4, 3, 5][i % 5],
        String(Math.round(amount * 0.62)),
        // Two rows are left waiting for review on purpose: the approval screen needs something to act on.
        i % 9 === 0 ? 'pending' : 'approved',
        user.id,
      ],
    );
    await postMovements(sql, user, 'expenses', expense, ctx.pid);
  }
  // ---- The activity log: what the audit screen and the undo list read. The first pass writes almost
  //      nothing here, so «سابقهٔ فعالیت» was three rows and the undo tab was empty even though the
  //      sample office had just been filled with dozens of documents.
  const logged = await sql.query<{ id: number; doc_no: string; amount: string }>(
    `SELECT id, doc_no, amount FROM receipts WHERE project_id=$1 ORDER BY id DESC LIMIT 12`,
    [ctx.pid],
  );
  for (const [i, row] of logged.entries())
    await sql.query(
      `INSERT INTO activity(actor_id,project_id,action,entity,record_id,before_data,after_data,created_at)
       VALUES($1,$2,$3,'receipts',$4,$5,$6,$7)`,
      [
        user.id,
        ctx.pid,
        i % 5 === 4 ? 'archive' : i % 3 === 0 ? 'update' : 'create',
        row.id,
        i % 3 === 0 ? JSON.stringify({ amount: String(Number(row.amount) - 500000) }) : null,
        JSON.stringify({ doc_no: row.doc_no, amount: row.amount }),
        offset(-(i + 1)),
      ],
    );
  for (const [i, month] of lastMonths(3).entries())
    await sql.query(
      `INSERT INTO activity(actor_id,project_id,action,entity,after_data,created_at)
       VALUES($1,$2,'create','payroll',$3,$4)`,
      [user.id, ctx.pid, JSON.stringify({ pay_month: month }), offset(-(i * 30 + 2))],
    );

  // Counter behind those vouchers, so a new document does not collide with a sample one.
  for (const [namespace, value] of [
    ['receipts', 500],
    ['expenses', 600],
  ] as [string, number][])
    await sql.query(
      `INSERT INTO counters(project_id,namespace,value) VALUES($1,$2,$3)
       ON CONFLICT (project_id,namespace) DO UPDATE SET value=GREATEST(counters.value,excluded.value)`,
      [ctx.pid, namespace, value],
    );

  // ---- A fleet, not a single machine. The list offers a status and an ownership filter beside its
  //      pager; with two rows neither could be tried, and «در حال تعمیر» never appeared at all.
  const fleet: [string, string, string, string, string, number, string][] = [
    ['لودر کوماتسو WA320', 'لودر', 'KBL-3311', 'owned', 'daily', 2100000, 'active'],
    ['بیل مکانیکی CAT 320', 'بیل مکانیکی', 'KBL-4480', 'owned', 'daily', 3400000, 'active'],
    ['دامپتر بنز 2624', 'دامپتر', 'KBL-1902', 'owned', 'daily', 2800000, 'active'],
    ['میکسر بتون چینی', 'میکسر', 'KBL-7751', 'rented', 'monthly', 4600000, 'active'],
    ['غلتک راهسازی بمگ', 'غلتک', 'KBL-2288', 'rented', 'daily', 3100000, 'active'],
    ['جنسراتور کاتربیلر', 'جنسراتور', 'KBL-9903', 'owned', 'daily', 1450000, 'maintenance'],
    ['تیرکمپرسی هوو', 'تیرکمپرسی', 'KBL-5512', 'owned', 'daily', 2600000, 'active'],
    ['کمپریسر هوایی', 'کمپریسر', 'KBL-3345', 'rented', 'monthly', 1900000, 'active'],
    ['پمپ آب دیزل', 'پمپ آب', 'KBL-6611', 'owned', 'daily', 700000, 'maintenance'],
    ['فورکلیفت تویوتا', 'فورکلیفت', 'KBL-8820', 'rented', 'daily', 1750000, 'inactive'],
    ['بولدوزر کوماتسو D65', 'بولدوزر', 'KBL-1177', 'owned', 'daily', 5200000, 'active'],
    ['تریلی حمل ماشین', 'تریلی', 'KBL-2043', 'owned', 'daily', 1600000, 'active'],
    ['بتون‌ریز ساحه', 'بتون‌ریز', 'KBL-3388', 'rented', 'monthly', 3900000, 'active'],
    ['کمپرسی ده‌چرخ', 'کمپرسی', 'KBL-4419', 'owned', 'daily', 2950000, 'active'],
    ['ماشین جوشکاری', 'جوشکاری', 'KBL-5527', 'owned', 'daily', 850000, 'active'],
    ['پیکان باربری دفتر', 'موتر باربری', 'KBL-7723', 'rented', 'daily', 1100000, 'active'],
    ['دریل هوایی ساحه', 'دریل', 'KBL-8134', 'owned', 'daily', 640000, 'maintenance'],
    ['سنگ‌شکن کوچک', 'سنگ‌شکن', 'KBL-9910', 'owned', 'daily', 4100000, 'active'],
    ['میکسر دستی سمنت', 'میکسر دستی', 'KBL-1206', 'rented', 'daily', 520000, 'active'],
    ['تریلی تانکر آب', 'تانکر آب', 'KBL-3154', 'owned', 'daily', 1850000, 'active'],
    ['جرثقیل سیار', 'جرثقیل', 'KBL-6602', 'rented', 'monthly', 6800000, 'active'],
    ['موتر پیکاپ ساحه', 'پیکاپ', 'KBL-7833', 'owned', 'daily', 950000, 'inactive'],
    ['پمپ کانکریت', 'پمپ کانکریت', 'KBL-8471', 'rented', 'daily', 3300000, 'active'],
    ['رولر کوچک پیاده‌رو', 'رولر', 'KBL-9028', 'owned', 'daily', 1250000, 'active'],
    ['موتر آتش‌نشانی ساحه', 'موتر خدمات', 'KBL-2260', 'owned', 'daily', 2100000, 'active'],
    ['ژنراتور کوچک کارگاه', 'ژنراتور', 'KBL-3727', 'rented', 'daily', 480000, 'active'],
    ['کمپرسی سه‌چرخ', 'کمپرسی', 'KBL-4831', 'owned', 'daily', 870000, 'maintenance'],
  ];
  let loader: { id: number } | undefined;
  const machines: { id: number; name: string }[] = [];
  for (const [i, [name, type, serial, ownership, rental, rate, status]] of fleet.entries()) {
    const [row] = await sql.query<{ id: number }>(
      `WITH a AS (INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'M',$2,$3) RETURNING id)
       INSERT INTO machinery(project_id,name,machine_type,serial_no,ownership,owner,rental_type,daily_rate,status,account_id,created_by)
       SELECT $1,$3,$4,$5,$6,'دفتر مرکزی',$7,$8,$9,id,$10 FROM a RETURNING id`,
      [ctx.pid, `M${20 + i}`, name, type, serial, ownership, rental, String(rate), status, user.id],
    );
    if (!row) throw new Error('ماشین نمونه ساخته نشد.');
    if (i === 1) loader = row;
    machines.push({ ...row, name });
  }
  // ---- A machine is paid too: the machines on hire earn a wage of their own, counted in days and in
  //      hours (a machine can run two shifts), and it posts into the machine's account beside its hire
  //      settlements.
  for (const month of lastMonths(2))
    for (const [i, machine] of machines.entries())
      await saveWage(sql, user, ctx.pid, {
        name: machine.name,
        type: 'machine',
        kind: 'M',
        month,
        basis: i % 2 === 0 ? 'hourly' : 'daily',
        rate: i % 2 === 0 ? 9000 : 210000,
        days: 26,
        hours: 180 + (i % 4) * 12,
      });

  loader ??= { id: 0 };
  for (let i = 0; i < 34; i++) {
    const km = 100000 + i * 210;
    await sql.query(
      `INSERT INTO machine_logs(project_id,machine_id,entry_date,driver,destination,time_out,time_in,km_out,km_in,hours,fuel_added,fuel_used,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        ctx.pid,
        loader.id,
        offset(-(i * 2 + 1)),
        ['عبدالبصیر شریفی', 'نصرالله کریمی'][i % 2],
        ['ساحهٔ شمالی', 'معدن شن و ماسه', 'دپوی مرکزی'][i % 3],
        '07:00',
        '16:00',
        String(km),
        String(km + 180 + (i % 5) * 40),
        String(480 + (i % 4) * 30),
        String(15000 + (i % 3) * 2500),
        String(11000 + (i % 4) * 900),
        user.id,
      ],
    );
  }

  // ---- Revenue and settlements, so those two lists are not one row on a page of twenty-five.
  for (let i = 0; i < 6; i++) {
    const [row] = await sql.query(
      `INSERT INTO revenue(project_id,doc_no,entry_date,amount,currency,submitter,receiver,description,created_by,sarafi_id)
       VALUES($1,$2,$3,$4,'AFN','دفتر ساحه','صرافی اعتبار',$5,$6,$7) RETURNING *`,
      [
        ctx.pid,
        String(10 + i),
        offset(-(i * 9 + 2)),
        String(3200000 + i * 1450000),
        'تسلیمی عواید مرحلهٔ بعد',
        user.id,
        ctx.sarafi,
      ],
    );
    await postMovements(sql, user, 'revenue', row, ctx.pid);
  }
  await sql.query(
    `INSERT INTO settlements(project_id,contract_id,entry_date,kind,description,quantity,unit,unit_price,amount,currency,created_by) VALUES
      ($1,$2,$3,'work','تسطیح و آمادهسازی ساحه',18000,'متر مربع',72000,1296000000,'AFN',$5),
      ($1,$2,$4,'payment','تادیهٔ قسط دوم قرارداد',NULL,NULL,NULL,42000000,'AFN',$5)`,
    [ctx.pid, ctx.contract, offset(-30), offset(-12), user.id],
  );
}

/** The Jalali months' Gregorian labels for the last `count` months, newest first, as `YYYY-MM`. */
function lastMonths(count: number): string[] {
  const out: string[] = [];
  const d = new Date(`${today()}T00:00:00Z`);
  for (let i = 0; i < count; i++) {
    const at = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(`${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

/**
 * Every table a sample ledger writes to. Users, their settings and their sign-in sessions stay: the
 * screen is used by the person who is already working, and being thrown back to the login page in the
 * middle of a reset would look like a crash.
 */
const SAMPLE_TABLES = [
  // A row here points at the activity entry that recorded it, so it goes first. It was listed after
  // `activity`, and clearing the demo wrote no undo rows until it did — the order only matters when
  // the table is not empty, which is exactly when a reset is run.
  'deleted_records',
  'activity',
  // «کارمندان» points at a project and at the party's account, so it is emptied before both.
  'employees',
  // The ledger points at the accounts, so it is emptied before them.
  'exchange',
  'credits',
  'timesheets',
  'ledger',
  'counters',
  'create_requests',
  'payroll',
  'machine_logs',
  'settlements',
  'contract_machines',
  'contracts',
  'revenue',
  'advances',
  'expenses',
  'receipts',
  'machinery',
  'kahta',
  'user_projects',
  'projects',
  'sarafi',
  'files',
];

/**
 * Temporary tool for the build phase: wipe the sample/trial data of every section but keep the
 * office's skeleton — the company card, the category list, the people who sign in, their settings
 * and the licence — then optionally write a fresh sample ledger. The caller wraps this in one
 * transaction and takes a backup first.
 */
export async function clearData(
  sql: Sql,
  {
    samples = false,
    categories = true,
    company = false,
  }: { samples?: boolean; categories?: boolean; company?: boolean } = {},
) {
  // The company logo is one of the files, so it is detached before the file store is emptied.
  await sql.query('UPDATE company SET file_id=NULL');
  // PostgreSQL has no multi-table DELETE without a join, so each table is emptied on its own.
  for (const table of SAMPLE_TABLES) await sql.query(`DELETE FROM ${table}`);
  // The samples address categories 1..7 by number, so the list is rebuilt first and keeps its ids.
  if (categories) {
    await sql.query('DELETE FROM categories');
    await sql.query(
      `INSERT INTO categories(id,name) SELECT n, name FROM unnest($1::text[]) WITH ORDINALITY AS t(name,n)`,
      [DEFAULT_CATEGORIES],
    );
    await sql.query(
      "SELECT setval(pg_get_serial_sequence('categories','id'), (SELECT max(id) FROM categories))",
    );
  }
  // Clearing the samples leaves the office's own card alone; zeroing the app is the one action that
  // puts the company details back to a blank form.
  if (company) await sql.query("UPDATE company SET name='شرکت ساختمانی',address=NULL,phone=NULL");
  if (samples)
    await fillSamples(
      sql,
      (await sql.query<{ id: number }>('SELECT id FROM users ORDER BY id LIMIT 1'))[0].id,
    );
}
