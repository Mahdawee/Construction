import { randomBytes } from 'node:crypto';
import type { Database, Sql } from './db';
import { fail, hashPassword, text, username, type Actor } from './guard';
import { postMovements } from './records';
import { generatePayroll } from './reports';
import { dayOffset, today } from '../shared/values';

export const DEFAULT_CATEGORIES = [
  'مواد ساختمانی',
  'اجرت کارگر',
  'حمل و نقل',
  'تیل و روغنیات',
  'مصارف اداری',
  'تعمیرات',
  'کرایهٔ ماشین‌آلات',
  'معاشات پرسونل',
  'مصارف صرافی و بانکی',
  'متفرقه',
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
 * attendance. Shared by the demo launcher, the maintenance tool and the temporary data screen in
 * Settings, so "fill with samples" and "start the demo" produce the same office.
 */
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
  // The project's own house accounts (مرکز، ساحه، اداری) exist from the start, exactly as the paper
  // ledger opens with them; money that belongs to nobody in particular lands here.
  for (const project of projects)
    for (const part of [
      ['P1', 'دفتر مرکزی'],
      ['P2', 'دفتر ساحه'],
      ['P3', 'مصارف اداری'],
    ])
      await sql.query(
        'INSERT INTO kahta(project_id,kind,code,name) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [project.id, 'P', part[0], part[1]],
      );
  const [staff, k1, k2] = await sql.query(
    `INSERT INTO kahta(project_id,kind,code,name,phone) VALUES
      ($1,'S','S1','فرید احمدی','0700 000 001'),($1,'C','C1','گروه عمرانی سپهر',NULL),($1,'V','V1','شرکت مصالح کوهستان',NULL) RETURNING id`,
    [pid],
  );
  const [cu] = await sql.query(
    `WITH a AS (INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'U','U1','شرکت توسعهٔ آفتاب') RETURNING id)
      INSERT INTO customers(project_id,kind,name,contact,account_id,created_by) SELECT $1,'company','شرکت توسعهٔ آفتاب','دفتر پروژه',id,$2 FROM a RETURNING id`,
    [pid, user.id],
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
  await sql.query(
    "INSERT INTO contracts(project_id,title,doc_no,party_type,customer_id,entry_date,amount,status,created_by) VALUES($1,'اعمار فاز اول پروژه','CT-002','customer',$2,$3,1200000000,'active',$4)",
    [pid, cu.id, offset(-178), user.id],
  );
  await sql.query(
    `INSERT INTO contract_machines(project_id,contract_id,machine_id,start_date,end_date,units,rental_type,rate,total) VALUES($1,$2,$3,$4,$5,6,'daily',1650000,9900000)`,
    [pid, contract.id, mach.id, offset(-6), offset(-1)],
  );
  const [emp] = await sql.query(
    "INSERT INTO employees(project_id,name,position,department,employment_type,hire_date,salary,status,account_id,created_by) VALUES($1,'فرید احمدی','سرپرست ساحه','اجرایی','permanent',$2,2800000,'active',$3,$4) RETURNING id",
    [pid, offset(-92), staff.id, user.id],
  );
  await sql.query(
    "INSERT INTO employees(project_id,name,position,department,employment_type,hire_date,salary,status,created_by) VALUES($1,'مریم حسینی','محاسب پروژه','مالی','contract',$2,3200000,'active',$3)",
    [pid, offset(-80), user.id],
  );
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
    [pid, staff.id, offset(-2), user.id, k2.id],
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
  await sql.query(
    "INSERT INTO attendance(project_id,employee_id,entry_date,status,updated_by) VALUES($1,$2,$3,'present',$4),($1,$2,$5,'present',$4)",
    [pid, emp.id, offset(0), user.id, offset(-1)],
  );
  await sql.query(
    "INSERT INTO leaves(project_id,employee_id,start_date,end_date,days,kind,status,reason,created_by) VALUES($1,$2,$3,$3,1,'annual','pending','مرخصی شخصی',$4)",
    [pid, emp.id, offset(4), user.id],
  );
  // Every account made above is tied to its record, so a later save of that machine, worker, buyer
  // or contractor reuses the same account instead of opening a second one.
  for (const [table, type, code] of [
    ['machinery', 'machine', 'M1'],
    ['employees', 'employee', 'S1'],
    ['customers', 'customer', 'U1'],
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
    staff: staff.id,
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
 * exchange and payroll, attendance across a month. Everything here goes through the same routines a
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
  // ---- Workers: enough of them that the roster, the attendance grid and a payslip list all page.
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
  const workers: number[] = [ctx.emp];
  for (const [name, position, department, type, ago, salary] of people) {
    const [row] = await sql.query<{ id: number }>(
      `INSERT INTO employees(project_id,name,position,department,employment_type,hire_date,salary,status,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,'active',$8) RETURNING id`,
      [ctx.pid, name, position, department, type, offset(-ago), salary, user.id],
    );
    workers.push(row.id);
  }
  // A worker who has left: the payroll of the month they left must still hold their last slip, and
  // the roster must show the row without offering them a new one.
  await sql.query(
    `INSERT INTO employees(project_id,name,position,department,employment_type,hire_date,termination_date,salary,status,created_by)
     VALUES($1,'عزیزالله امینی','کارگر','اجرایی','daily_wage',$2,$3,1500000,'terminated',$4)`,
    [ctx.pid, offset(-260), offset(-38), user.id],
  );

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
  await sql.query(
    `INSERT INTO customers(project_id,kind,name,contact,created_by) VALUES
      ($1,'company','شرکت انکشافی نور','دفتر مرکزی',$2),
      ($1,'individual','موسسهٔ خیریهٔ امید','کابل',$2)`,
    [ctx.pid, user.id],
  );
  await sql.query(
    `INSERT INTO contracts(project_id,title,doc_no,party_type,account_id,entry_date,amount,status,created_by) VALUES
      ($1,'تأمین سمنت — فاز دوم','CT-003','kahta',$2,$3,42000000,'active',$4),
      ($1,'کرایهٔ ماشینآلات خاکبرداری','CT-004','kahta',$5,$3,18500000,'completed',$4),
      ($1,'اعمار دیوار حفاظتی','CT-005','kahta',$6,$7,96000000,'active',$4),
      ($1,'تأمین تیل ماشینآلات','CT-006','kahta',$8,$7,12300000,'active',$4)`,
    [ctx.pid, v2.id, offset(-120), user.id, c2.id, c3.id, offset(-200), v3.id],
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

  // ---- A month of attendance, so the grid is not two marks in an otherwise empty page.
  for (const worker of workers)
    for (let d = 1; d <= 24; d++) {
      // A plausible month: mostly present, Fridays off, the odd absence and a few half days.
      const date = offset(-d);
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      // The four marks the grid offers: a Friday off, the odd absence and the odd leave.
      const status =
        weekday === 5 ? 'holiday' : d % 11 === 0 ? 'absent' : d % 17 === 0 ? 'leave' : 'present';
      await sql.query(
        `INSERT INTO attendance(project_id,employee_id,entry_date,status,updated_by) VALUES($1,$2,$3,$4,$5)
         ON CONFLICT DO NOTHING`,
        [ctx.pid, worker, date, status, user.id],
      );
    }

  // ---- Payroll for the last three months. It is built by the same routine the «تولید معاش» button
  //      calls, so the slips agree with the attendance above rather than being invented numbers.
  for (const month of lastMonths(3))
    await generatePayroll(
      {
        transaction: (fn: (s: Sql) => Promise<unknown>) => fn(sql),
      } as unknown as Database,
      user,
      { project: String(ctx.pid) },
      { month },
    );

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
       VALUES($1,$2,'generate','payroll',$3,$4)`,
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

  // ---- A second machine with its own logbook, so that list is not a single row either.
  const [loader] = await sql.query<{ id: number }>(
    `WITH a AS (INSERT INTO kahta(project_id,kind,code,name) VALUES($1,'M','M2','لودر کوماتسو WA320') RETURNING id)
     INSERT INTO machinery(project_id,name,machine_type,serial_no,ownership,owner,rental_type,daily_rate,status,account_id,created_by)
     SELECT $1,'لودر کوماتسو WA320','لودر','KBL-3311','owned','دفتر مرکزی','daily',2100000,'active',id,$2 FROM a RETURNING id`,
    [ctx.pid, user.id],
  );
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

  // ---- Leaves, in every state the screen can show, so the approve/reject path has an example.
  for (const [i, status] of (['pending', 'approved', 'rejected'] as const).entries())
    await sql.query(
      `INSERT INTO leaves(project_id,employee_id,start_date,end_date,days,kind,status,reason,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        ctx.pid,
        workers[i],
        offset(-(i * 6 + 3)),
        offset(-(i * 6 + 2)),
        2,
        (['annual', 'sick', 'unpaid'] as const)[i],
        status,
        (['مسافرت خانوادگی', 'مریضی', 'کار شخصی'] as const)[i],
        user.id,
      ],
    );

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
  'activity',
  // The ledger points at the accounts, so it is emptied before them.
  'exchange',
  'ledger',
  'counters',
  'create_requests',
  'attendance',
  'machine_attendance',
  'deleted_records',
  'leaves',
  'payroll',
  'machine_logs',
  'settlements',
  'contract_machines',
  'contracts',
  'revenue',
  'advances',
  'expenses',
  'receipts',
  'customers',
  'machinery',
  'employees',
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
