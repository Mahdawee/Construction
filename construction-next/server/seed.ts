import { randomBytes } from 'node:crypto';
import type { Database, Sql } from './db';
import { fail, hashPassword, text, username } from './guard';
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
  const user = { id: actor };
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
      await sql.query(
        `INSERT INTO receipts(project_id,doc_no,entry_date,sender,receiver,description,amount,currency,transfer_no,created_by,sarafi_id,account_id)
          VALUES($1,$2,$3,'صرافی اعتبار','دفتر مالی پروژه',$4,$5,'AFN',$6,$7,(SELECT id FROM sarafi WHERE name='صرافی اعتبار' LIMIT 1),
            (SELECT id FROM kahta WHERE project_id=$1 AND kind='P' AND code='P1' LIMIT 1))`,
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
      const expense = String(Math.round(Number(value) * [0.64, 0.51, 0.72, 0.65, 0.58, 0.59][j]));
      await sql.query(
        `INSERT INTO expenses(project_id,doc_no,entry_date,payer,description,account_id,category_id,amount,currency,approval_status,reviewed_by,reviewed_at,created_by,pay_side)
          VALUES($1,$2,$3,'دفتر ساحه',$4,$5,$6,$7,'AFN','approved',$8,now(),$8,'site')`,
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
  await sql.query(
    `INSERT INTO receipts(project_id,doc_no,entry_date,sender,receiver,amount,currency,exchange_rate,equivalent_amount,equivalent_currency,description,created_by)
      VALUES($1,'107',$2,'دفتر مرکزی','محاسب ساحه',1450000,'USD',700000,101500000,'AFN','وجه ارزی قرارداد',$3)`,
    [pid, offset(-5), user.id],
  );
  await sql.query(
    `INSERT INTO advances(project_id,account_id,entry_date,source,amount,currency,created_by,notes) VALUES($1,$2,$3,'site',350000,'AFN',$4,'پیش‌پرداخت معاش'),($1,$5,$3,'center',19000000,'AFN',$4,'تخصیص بودجه خرید مواد')`,
    [pid, staff.id, offset(-2), user.id, k2.id],
  );
  await sql.query(
    `INSERT INTO revenue(project_id,doc_no,entry_date,amount,currency,submitter,receiver,description,created_by,sarafi_id)
      VALUES($1,'1',$2,7100000,'AFN','دفتر ساحه','صرافی اعتبار','تسلیمی عواید پروژه',$3,
        (SELECT id FROM sarafi WHERE name='صرافی اعتبار' LIMIT 1))`,
    [pid, offset(-3), user.id],
  );
  // A sarafi is a party with a balance: the money handed over is a credit in its account, so the
  // sample office also shows what the sarafi still holds.
  await sql.query(
    `WITH acc AS (
       INSERT INTO kahta(project_id,kind,code,name,owner_type,owner_id)
       SELECT $1,'X','X1',s.name,'sarafi',s.id FROM sarafi s WHERE s.name='صرافی اعتبار'
       ON CONFLICT DO NOTHING RETURNING id
     ), found AS (SELECT id FROM acc UNION ALL
       SELECT k.id FROM kahta k JOIN sarafi s ON s.id=k.owner_id
       WHERE k.project_id=$1 AND k.owner_type='sarafi' AND s.name='صرافی اعتبار' LIMIT 1)
     INSERT INTO ledger(project_id,account_id,entry_date,source,source_id,doc_no,description,debit,credit,currency,approval_status,direction,created_by)
     SELECT $1,found.id,$2,'revenue',(SELECT id FROM revenue WHERE project_id=$1 AND doc_no='1'),'1','تسلیمی عواید پروژه',0,7100000,'AFN','approved','out',$3 FROM found`,
    [pid, offset(-3), user.id],
  );
  await sql.query(
    `INSERT INTO settlements(project_id,contract_id,entry_date,kind,description,quantity,unit,unit_price,amount,currency,created_by) VALUES
      ($1,$2,$3,'work','خاک‌برداری مرحلهٔ اول',25000,'متر مکعب',96000,24000000,'AFN',$5),($1,$2,$4,'payment','تادیهٔ قسط اول',NULL,NULL,NULL,13500000,'AFN',$5)`,
    [pid, contract.id, offset(-9), offset(-4), user.id],
  );
  // The machine's own account is paid for its work: six rented days of the contract above, so the
  // machine account shows what it earned instead of standing empty.
  await sql.query(
    `INSERT INTO expenses(project_id,doc_no,entry_date,payer,description,account_id,category_id,amount,currency,approval_status,reviewed_by,reviewed_at,created_by,pay_side)
      VALUES($1,'223',$2,'دفتر ساحه','کرایهٔ بیل مکانیکی — ۶ روز',$3,3,9900000,'AFN','approved',$4,now(),$4,'site')`,
    [pid, offset(-1), machAcc.id, user.id],
  );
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
  // The sample ledger reads exactly like a real one: every document above is also one dated row in
  // its account, so the balances of the sample office are the balances of its documents.
  await sql.query(
    `INSERT INTO ledger(project_id,account_id,entry_date,source,source_id,doc_no,description,debit,credit,currency,approval_status,direction,created_by)
     SELECT r.project_id,r.account_id,r.entry_date,'receipt',r.id,r.doc_no,r.description,r.amount,0,r.currency,'approved','in',r.created_by
     FROM receipts r WHERE r.project_id=ANY($1::integer[]) AND r.account_id IS NOT NULL ON CONFLICT DO NOTHING`,
    [projects.map((p: any) => p.id)],
  );
  await sql.query(
    `INSERT INTO ledger(project_id,account_id,entry_date,source,source_id,doc_no,description,debit,credit,currency,approval_status,direction,created_by)
     SELECT e.project_id,e.account_id,e.entry_date,'expense',e.id,e.doc_no,e.description,0,e.amount,e.currency,e.approval_status,'out',e.created_by
     FROM expenses e WHERE e.project_id=ANY($1::integer[]) AND e.account_id IS NOT NULL ON CONFLICT DO NOTHING`,
    [projects.map((p: any) => p.id)],
  );
  await sql.query(
    `INSERT INTO ledger(project_id,account_id,entry_date,source,source_id,description,debit,credit,currency,approval_status,direction,created_by)
     SELECT a.project_id,a.account_id,a.entry_date,'advance',a.id,a.notes,a.amount,0,a.currency,'approved','in',a.created_by
     FROM advances a WHERE a.project_id=ANY($1::integer[]) ON CONFLICT DO NOTHING`,
    [projects.map((p: any) => p.id)],
  );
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
      await sql.query('INSERT INTO counters(project_id,namespace,value) VALUES($1,$2,$3)', [
        p.id,
        key,
        value,
      ]);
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
