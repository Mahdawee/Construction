export type Currency = 'AFN' | 'USD';
/**
 * The interface settings a person may store. They are kept in the database as well as the window,
 * so a new browser profile or a recycled port never throws the office's language and calendar away.
 */
export const PREF_KEYS = [
  'lang',
  'theme',
  'accent',
  'clock',
  'timezone',
  'dates',
  'digits',
  'fontSize',
  'density',
  'startPage',
  'licenseBanner',
  'navHints',
] as const;

/**
 * The three levels of access this programme has: the super admin, the project manager, and «ناظر» —
 * the owner or the chairman, who reads everything and signs nothing.
 *
 * «محاسب» was a fourth role and has been removed from the office's own list: no user held it, and a
 * role nobody is in is a fourth answer to every question — a column in the user form, a line in the
 * manual, a branch in every check — with no one to serve. The books are the project manager's, and
 * the reading is the supervisor's.
 */
export type Role = 'super_admin' | 'project_manager' | 'viewer';
export const roles: [Role, string][] = [
  ['super_admin', 'سوپر ادمین'],
  ['project_manager', 'مدیر پروژه'],
  ['viewer', 'ناظر'],
];
/** Who may file a document. The supervisor reads only; the two managers post. */
export const canWrite = (r: Role) => r !== 'viewer';
export const canArchive = (r: Role) => r === 'super_admin' || r === 'project_manager';
export const currencies: [Currency, string][] = [
  ['AFN', 'افغانی'],
  ['USD', 'دالر'],
];
export const approval = [
  ['pending', 'در انتظار تأیید'],
  ['approved', 'تأییدشده'],
  ['rejected', 'ردشده'],
  ['recheck', 'نیازمند بازبینی'],
] as const;
export const sources = [
  ['site', 'ساحه'],
  ['center', 'مرکز'],
  ['internal', 'منابع داخلی'],
] as const;
export const accountKinds = [
  ['S', 'پرسونل'],
  ['M', 'ماشینری'],
  ['P', 'بخش داخلی'],
  ['C', 'قراردادی'],
  ['V', 'فروشنده'],
  ['U', 'مشتری'],
  ['X', 'صرافی'],
  ['H', 'واسطهٔ کرایه'],
] as const;
export const marks = [
  ['present', 'حاضر'],
  ['absent', 'غایب'],
  ['leave', 'مرخصی'],
  ['holiday', 'رخصتی'],
] as const;

export type ValueOption = readonly [string, string];
export type FieldType =
  | 'text'
  | 'area'
  | 'date'
  | 'month'
  | 'time'
  | 'money'
  | 'decimal'
  | 'rate'
  | 'int'
  | 'bool'
  | 'option'
  | 'ref';
export interface Field {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: readonly ValueOption[];
  ref?: string;
  refFilter?: string;
  initial?: string | boolean;
  wide?: boolean;
  /**
   * A field the form no longer shows.
   *
   * The office asked for one explanation box per form instead of two («شرح / تفصیل» and «ملاحظات»),
   * and documents already saved carry text in the column that is being retired. Deleting the column
   * would delete that text; hiding it without saying so would hide it silently. A retired field is
   * still part of the module — the record's detail sheet, the search and the audit log still read it
   * — but the form does not offer it and a save never writes over it.
   */
  retired?: boolean;
  /**
   * Another column of the same row that the one form box writes as well.
   *
   * The kept box writes both columns, so what the office types there is found by the searches and the
   * printed sheets that read the old one. Emptying the box empties both.
   */
  mirror?: string;
}
export interface Module {
  table: string;
  title: string;
  singular: string;
  hint: string;
  fields: Field[];
  columns: string[];
  search: string[];
  /**
   * `admin` — the super admin's alone: the users and the activity log, which are not sections but
   * routes.
   * `desk` — the office's own two desks: the company card, the project list, the expense categories
   * and the exchange houses. Not scoped to one project, because they *are* the list of projects or
   * a workspace-wide card; a project manager needs them to run a site, so both managing roles get
   * them and «ناظر» does not.
   */
  scope?: 'admin' | 'desk';
  date?: string;
  status?: string;
  counter?: 'doc_no' | 'code';
  attach?: boolean;
  print?: boolean;
  /**
   * A page that only *reads* its rows.
   *
   * «حساب‌ها» is the book of every party the project deals with, and not one of those rows is written
   * by hand any more: the document that names a party makes its account (a contract, an advance, a
   * wage), and the account page is where the balance that resulted is read. Offering «ثبت جدید» on
   * that page invited a second, hand-typed party beside the one the documents already use — two
   * accounts for one worker, each with half a balance. So the section is read-only: no new, no edit,
   * no import, no archive; the statements, the search, the balances and the exports stay.
   */
  readOnly?: boolean;
  /**
   * A page whose rows are *people*, and whose account is made for them: «کارمندان».
   *
   * The form asks for the personnel details the office actually keeps — the name, the father's name,
   * the identity paper, the post, the department, the employment, the hire date, the monthly wage and
   * how to reach them — and saving it opens (or adopts) the `S…` account of that person in «حساب‌ها»,
   * so the wage and the advance land in one place. The account itself is never typed by hand.
   */
  party?: boolean;
  /**
   * A book of parties is narrowed by *kind*, not by status: the office asks for the staff, or the
   * currency houses, and the kind is a column of the row. The listing draws a kind control when this
   * is set, and the filter is the module's own column.
   */
  listKinds?: boolean;
}
const text = (key: string, label: string, required = false): Field => ({
  key,
  label,
  type: 'text',
  required,
});
const area = (key: string, label: string): Field => ({ key, label, type: 'area', wide: true });
const date = (key: string, label: string, required = false): Field => ({
  key,
  label,
  type: 'date',
  required,
});
const num = (
  key: string,
  label: string,
  type: 'money' | 'decimal' | 'rate' | 'int' = 'money',
  required = false,
): Field => ({ key, label, type, required });
const pick = (
  key: string,
  label: string,
  options: readonly ValueOption[],
  initial?: string,
  required = true,
): Field => ({ key, label, type: 'option', options, initial, required });
const ref = (key: string, label: string, name: string, required = false, refFilter?: string): Field => ({
  key,
  label,
  type: 'ref',
  ref: name,
  required,
  refFilter,
});
const enabled = (label = 'فعال'): Field => ({ key: 'active', type: 'bool', label, initial: true });
const cash = pick('currency', 'واحد پولی', currencies, 'AFN');
/**
 * What a party already owed or held when it was registered.
 *
 * It is one pair of boxes on the party's own form, not a separate document: the office registers a
 * worker, a machine, a contractor or a sarafi *with* the balance they start at, and edits it later
 * from the same form. `server/records.ts` posts it as the first row of the party's account, so every
 * statement opens with it and the balance that follows includes it.
 */
const opening = (): Field[] => [
  num('opening_afn', 'بیلانس اولیه (افغانی)'),
  num('opening_usd', 'بیلانس اولیه (دالر)'),
];
// One explanation box per form.
//
// Reza's reading is right: «شرح / تفصیل» and «ملاحظات» are asked of the reader as one question, and the
// office filled one and left the other — the same document explained twice, or not at all. Every form
// now offers **«شرح / تفصیل»** only. Its column stays the primary one (`description`, which the ledger
// lines of receipts and expenses are written from and the settlement statement prints), and where the
// module also had a `notes` column the box writes both: the text is still found by the searches and
// the print sheets that read `notes`, and a document already saved with only a note keeps its text
// (it is shown on the record's detail sheet, and the next save carries it into the box).
//
// The second column is not dropped from the database: nothing that was written is lost, and a printed
// document from before this change still prints what it printed then.
const desc = area('description', 'شرح / تفصیل');
/**
 * The one explanation box of a section whose column is called `notes`.
 *
 * The label is «شرح / تفصیل» everywhere, so the office reads the same question on every form. The
 * column keeps its own name in the database — nothing that was written is renamed — and the detail
 * sheet, the printed document and the exported sheet carry it under the one label.
 */
const notes = area('notes', 'شرح / تفصیل');
/**
 * The retired «ملاحظات» of a module whose one box is «شرح / تفصیل» and whose other column is `notes`.
 *
 * It keeps its own label because it is still its own column — the export leaves it out (see
 * `fieldsForExport`) so a sheet has one explanation column, not two with the same words in them.
 */
const mirrored = (): Field => ({ ...area('notes', 'ملاحظات'), retired: true });

const entry = date('entry_date', 'تاریخ', true);
const doc = text('doc_no', 'نمبر سند');
const amount = num('amount', 'مبلغ', 'money', true);
const rental = [
  ['daily', 'روزانه'],
  ['monthly', 'ماهانه'],
] as const;
const house = ref('account_id', 'حساب (دخل مرکزی / ساحوی / داخلی)', 'accounts');
const file = true;

// SQL table and column identifiers are selected only from this checked-in catalog.
export const modules: Record<string, Module> = {
  receipts: {
    table: 'receipts',
    title: 'رسیدات پول',
    singular: 'رسید پول',
    hint: 'ثبت وصول پول به پروژه، حواله و مبلغ معادل ارز.',
    date: 'entry_date',
    counter: 'doc_no',
    print: true,
    fields: [
      doc,
      date('entry_date', 'تاریخ حصول', true),
      date('reported_on', 'تاریخ گزارش واتساپ'),
      text('sender', 'فرستنده (صرافی / منبع)', true),
      text('receiver', 'گیرنده', true),
      house,
      ref('sarafi_id', 'شرکت صرافی', 'sarafi'),
      text('transfer_no', 'نمبر حواله'),
      text('province', 'محل اخذ / ولایت'),
      text('purpose', 'هدف مصرف'),
      amount,
      cash,
      num('exchange_rate', 'نرخ تبدیل', 'rate'),
      pick('equivalent_currency', 'واحد پولی معادل', currencies, undefined, false),
      num('equivalent_amount', 'مبلغ معادل'),
      { ...desc, mirror: 'notes' },
      mirrored(),
    ],
    columns: ['doc_no', 'entry_date', 'account_id', 'sender', 'receiver', 'amount', 'equivalent_amount'],
    search: ['doc_no', 'sender', 'receiver', 'transfer_no', 'description'],
  },
  expenses: {
    table: 'expenses',
    title: 'مصارف',
    singular: 'مصرف',
    hint: 'هر بل با کتگوری، گیرنده و اینکه از دخل پروژه یا دخل صرافی پرداخت شده ثبت می‌شود.',
    date: 'entry_date',
    status: 'approval_status',
    counter: 'doc_no',
    print: true,
    attach: true,
    fields: [
      doc,
      entry,
      // This form asks both questions the paper bill asks: what it was for, and anything else the
      // reader needs. Elsewhere the two boxes were merged; here the office asked for both.
      area('description', 'تفصیل'),
      // Who paid it out: the person on the site who handed the money over.
      text('payer', 'مصرف‌کننده / پرداخت‌کننده', true),
      // Who received it — a shop, a driver, a labourer — or nothing, and then a party of the book
      // (`payee_account`) is the receiver and the bill settles into that party's account.
      text('receiver', 'گیرنده / حساب'),
      ref('payee_account', 'حساب گیرنده (طرف حساب‌ها)', 'accounts'),
      text('via', 'بدست / از طریق'),
      text('bill_no', 'نمبر بل'),
      // Which income the bill was paid from. The project's own account or the sarafi's — the two
      // places the office holds money, and the two it reads a balance from.
      pick(
        'income_side',
        'پرداخت از',
        [
          ['project', 'دخل پروژه'],
          ['sarafi', 'دخل صرافی'],
        ],
        'project',
      ),
      // Which drawer of that income paid, when the office knows it — «دفتر مرکزی»، «دفتر ساحه»، a
      // vendor's account. Left empty, the project's own account pays the bill.
      ref('account_id', 'حساب پرداخت‌کننده (اختیاری)', 'accounts'),
      ref('category_id', 'کتگوری', 'categories', true),
      amount,
      cash,
      // A bill paid in another currency, or paid in one and reckoned in the other: the rate and the
      // second amount are on the same paper, exactly as a receipt carries them.
      num('exchange_rate', 'نرخ تبدیل', 'rate'),
      pick('equivalent_currency', 'واحد پولی معادل', currencies, undefined, false),
      num('equivalent_amount', 'مبلغ معادل'),
      // The month a wage or a hire belongs to, and the attendance sheet it was counted from. They are
      // asked on every bill and *required* for «معاشات» and «کرایه وسایط» (the server says so).
      { key: 'pay_month', label: 'ماه کارکرد (برای معاشات و کرایه)', type: 'month' },
      ref('timesheet_id', 'سند حاضری / کارکرد', 'timesheets'),
      area('notes', 'ملاحظات'),
      // One scan per bill: the paper receipt, or the timesheet a wage was computed from.
    ],
    columns: [
      'doc_no',
      'entry_date',
      'description',
      'payer',
      'receiver',
      'category_id',
      'amount',
      'approval_status',
    ],
    search: ['doc_no', 'description', 'payer', 'receiver', 'bill_no', 'via'],
  },
  advances: {
    table: 'advances',
    title: 'پیش‌پرداخت‌ها',
    singular: 'پیش‌پرداخت',
    hint: 'ثبت پولی که مدیر پروژه به یک شخص یا بخش زیر دستش می‌دهد (پیش‌پرداخت).',
    date: 'entry_date',
    status: 'source',
    fields: [
      entry,
      text('payee', 'دریافت‌کننده (شخص یا بخش)', true),
      // Who is being paid decides which book the money lands in: a worker's advance is the wage paid
      // early (personnel), a hire broker's is a hire (the broker's own `H…` series), a supplier's is a
      // purchase. It was one series for everybody, so a broker and a worker could not be told apart.
      pick(
        'party_kind',
        'نوعیت دریافت‌کننده',
        [
          ['S', 'کارمند'],
          ['H', 'واسطهٔ کرایه'],
          ['V', 'فروشنده'],
          ['U', 'مشتری'],
          ['C', 'قراردادی'],
        ],
        'S',
      ),
      pick('source', 'منبع', sources, 'site'),
      amount,
      cash,
      notes,
    ],
    columns: ['entry_date', 'payee', 'party_kind', 'source', 'amount', 'notes'],
    search: ['payee', 'notes'],
  },
  // «عواید»: what the project earned. Most of it is an invoice for the works; some of it is the
  // office selling something of its own — a trailer, a load of jighal, a rig, crush. Either way the
  // money is delivered to the sarafi, or taken in cash, or left as credit on the party's account.
  revenue: {
    table: 'revenue',
    title: 'عواید',
    singular: 'عاید',
    hint: 'بل عواید و فروش داخلی (تریلر، جغل، رگ، کرش)؛ پول آن به صرافی تحویل یا نقد دریافت می‌شود.',
    date: 'entry_date',
    counter: 'doc_no',
    print: true,
    fields: [
      doc,
      entry,
      pick(
        'kind',
        'نوعیت عاید',
        [
          ['invoice', 'بل عواید (کارکرد)'],
          ['internal', 'فروش داخلی'],
        ],
        'invoice',
      ),
      text('title', 'عنوان'),
      text('source_description', 'از درک'),
      text('invoice_no', 'نمبر بل عواید'),
      // The party who owes the money. Picking an account settles the income into that party's book;
      // typing no account leaves it a name on the paper, which is how a walk-in buyer is recorded.
      ref('customer_account', 'حساب مشتری / خریدار', 'accounts'),
      text('submitter', 'تسلیم‌دهنده', true),
      text('receiver', 'تسلیم‌گیرنده', true),
      ref('sarafi_id', 'شرکت صرافی (تحویل‌شده به)', 'sarafi'),
      pick(
        'delivery',
        'طرز تسلیمی',
        [
          ['sarafi', 'تحویل به صرافی'],
          ['cash', 'نقد'],
          ['credit', 'قرض (بعداً)'],
        ],
        'sarafi',
      ),
      text('location', 'موقعیت'),
      amount,
      cash,
      num('equivalent_amount', 'مبلغ معادل'),
      pick('equivalent_currency', 'واحد پولی معادل', currencies, undefined, false),
      area('description', 'تفصیل'),
      area('notes', 'ملاحظات'),
    ],
    columns: ['doc_no', 'entry_date', 'kind', 'title', 'customer_account', 'amount', 'delivery'],
    search: ['doc_no', 'title', 'invoice_no', 'submitter', 'receiver', 'description'],
  },
  // «اجراأت / جمع» — what a supplier or a party has done on credit, and the money paid against it.
  //
  // The office buys fuel, cement and rebar on credit and pays weeks later; sometimes a party works
  // and is paid in stages. The bill that arrives is an expense, but the *debt* is this book: a
  // `credit` line raises what the project owes that party, a `payment` line lowers it, and the
  // party's own account carries the same two movements.
  credits: {
    table: 'credits',
    title: 'اجراأت و جمع',
    singular: 'اجرا / جمع',
    hint: 'کارکرد و قرضِ یک طرف (تیل، سمنت، سیم‌گل، کار) و پولی که بعداً به او پرداخت می‌شود.',
    date: 'entry_date',
    counter: 'doc_no',
    print: true,
    fields: [
      doc,
      entry,
      text('party_name', 'نام طرف (فروشنده / قراردادی)', true),
      pick(
        'side',
        'از مرکز یا ساحه',
        [
          ['center', 'مرکز'],
          ['site', 'ساحه'],
        ],
        'site',
      ),
      pick(
        'kind',
        'نوعیت سند',
        [
          ['credit', 'اجرا / جمع (قرض)'],
          ['payment', 'تادیه (پول داده‌شده)'],
        ],
        'credit',
      ),
      ref('category_id', 'کتگوری', 'categories'),
      area('description', 'تفصیل'),
      num('quantity', 'مقدار', 'decimal'),
      text('unit', 'واحد'),
      num('unit_price', 'فی واحد'),
      // Empty here, and the server fills it from «quantity × unit price» — the same arithmetic a
      // contract's work line uses, so a credit for 40 bags at 380 is written as it is on the paper.
      { ...amount, required: false },
      cash,
      area('notes', 'ملاحظات'),
    ],
    columns: ['doc_no', 'entry_date', 'party_name', 'kind', 'side', 'amount', 'currency'],
    search: ['doc_no', 'party_name', 'description', 'notes'],
  },
  // The scanned attendance sheet or logbook of one party in one month, with the days and hours the
  // office counted from it. It is what a wage («معاشات») and a hire («کرایه وسایط») are computed from
  // — see `server/records.ts`, which reads the total from here when a wage names no days of its own.
  timesheets: {
    table: 'timesheets',
    title: 'حاضری و کارکرد',
    singular: 'حاضری / کارکرد',
    hint: 'بارگذاری عکس حاضری یا لاگ‌بوک و ثبت روزها و ساعت‌های کارکرد همان ماه برای یک کارمند یا ماشین.',
    date: 'period',
    attach: true,
    print: true,
    fields: [
      pick(
        'party_type',
        'نوعیت طرف',
        [
          ['employee', 'کارمند'],
          ['machine', 'ماشین'],
        ],
        'employee',
      ),
      text('party_name', 'نام طرف', true),
      { key: 'period', label: 'ماه کارکرد', type: 'month', required: true },
      num('total_days', 'مجموع روزهای حاضر', 'decimal'),
      num('total_hours', 'مجموع ساعت‌های کارکرد', 'decimal'),
      num('rate', 'نرخ روز / ساعت'),
      cash,
      area('notes', 'ملاحظات'),
    ],
    columns: ['period', 'party_name', 'party_type', 'total_days', 'total_hours', 'rate'],
    search: ['party_name', 'notes'],
  },
  // A currency deal with a sarafi: the office hands over one currency and receives the other. Both
  // sides move money, so the deal is posted twice — a credit in the account and a debit of the money
  // received — and the rate is kept as it was agreed that day.
  exchange: {
    table: 'exchange',
    title: 'تبدیل ارز با صرافی',
    singular: 'معاملهٔ صرافی',
    hint: 'دادن یک ارز و گرفتن ارز دیگر با صرافی؛ بیلانس صرافی از همین معامله‌ها به‌دست می‌آید.',
    date: 'entry_date',
    fields: [
      entry,
      ref('sarafi_id', 'شرکت صرافی', 'sarafi', true),
      ref('account_id', 'حساب (منبع پول)', 'accounts', true),
      num('from_amount', 'مبلغ داده‌شده', 'money', true),
      pick('from_currency', 'واحد پولی داده‌شده', currencies, 'AFN'),
      num('to_amount', 'مبلغ گرفته‌شده', 'money', true),
      pick('to_currency', 'واحد پولی گرفته‌شده', currencies, 'USD'),
      num('rate', 'نرخ تبدیل', 'rate'),
      notes,
    ],
    columns: [
      'entry_date',
      'sarafi_id',
      'account_id',
      'from_amount',
      'from_currency',
      'to_amount',
      'to_currency',
    ],
    search: ['notes'],
  },
  contracts: {
    table: 'contracts',
    title: 'قراردادها',
    singular: 'قرارداد',
    hint: 'قراردادی که با یک شخص، شرکت یا اداره بسته می‌شود: طرف قرارداد، مبلغ و شرایط پرداخت.',
    date: 'entry_date',
    status: 'status',
    counter: 'doc_no',
    attach: file,
    fields: [
      doc,
      text('title', 'عنوان قرارداد', true),
      // A contract has one side: whoever it was signed with. «مشتری» and «کهاته» were two kinds of
      // party, and the page that held each kind is gone — so a contract now names its side in words,
      // and the kind only says which book the money moves in (the contractor's work and payments, or
      // the buyer's receipts).
      pick(
        'party_type',
        'نوع طرف قرارداد',
        [
          ['customer', 'خریدار / کارفرما'],
          ['kahta', 'قراردادی / فروشنده'],
        ],
        'kahta',
      ),
      text('party_name', 'نام طرف قرارداد', true),
      date('entry_date', 'تاریخ عقد', true),
      date('start_date', 'تاریخ شروع', true),
      date('end_date', 'تاریخ ختم'),
      num('amount', 'مبلغ قرارداد', 'money', true),
      cash,
      pick(
        'status',
        'وضعیت',
        [
          ['pending', 'در انتظار'],
          ['active', 'فعال'],
          ['completed', 'تکمیل‌شده'],
          ['terminated', 'فسخ‌شده'],
        ],
        'active',
      ),
      area('scope', 'شرح کار'),
      area('payment_terms', 'شرایط پرداخت'),
      ...opening(),
      notes,
    ],
    columns: ['doc_no', 'title', 'party_name', 'entry_date', 'amount', 'status'],
    search: ['doc_no', 'title', 'scope'],
  },
  settlements: {
    table: 'settlements',
    title: 'ثبت اجراآت و تادیه',
    singular: 'اجرا / تادیه',
    hint: 'کارکرد و پولی که به قراردادی‌ها و اشخاص پروژه داده می‌شود؛ جمع و باقی (credit) هر قرارداد در همین صفحه.',
    date: 'entry_date',
    status: 'kind',
    fields: [
      ref('contract_id', 'قرارداد', 'contracts', true, 'contractor'),
      entry,
      pick(
        'kind',
        'نوع سند',
        [
          ['work', 'اجرا (کارکرد)'],
          ['payment', 'تادیه (پول داده‌شده)'],
        ],
        'work',
      ),
      num('quantity', 'مقدار', 'decimal'),
      text('unit', 'واحد کار'),
      num('unit_price', 'فی واحد'),
      { ...amount, required: false },
      cash,
      { ...desc, mirror: 'notes' },
      mirrored(),
    ],
    columns: ['entry_date', 'contract_id', 'kind', 'description', 'quantity', 'amount'],
    search: ['description', 'notes'],
  },
  machinery: {
    table: 'machinery',
    title: 'ماشین‌آلات',
    singular: 'ماشین',
    hint: 'ثبت مالکیت، اطلاعات ماشین و نرخ کرایهٔ روزانه یا ماهانه؛ هر ماشین حساب کهاتهٔ خود را دارد.',
    status: 'status',
    attach: file,
    fields: [
      text('name', 'نام ماشین', true),
      text('machine_type', 'نوع ماشین', true),
      text('serial_no', 'پلیت / سریال', true),
      text('model', 'مودل'),
      pick(
        'ownership',
        'مالکیت',
        [
          ['owned', 'ملکیت شرکت'],
          ['rented', 'کرایی'],
        ],
        'owned',
      ),
      text('owner', 'مالک / کرایه‌دهنده'),
      pick('rental_type', 'نوعیت کرایه', rental, 'daily'),
      num('daily_rate', 'نرخ روزانه'),
      num('monthly_rate', 'نرخ ماهانه'),
      num('contract_total', 'مبلغ کل قرارداد / کرایه'),
      cash,
      pick(
        'status',
        'وضعیت',
        [
          ['active', 'فعال'],
          ['maintenance', 'تعمیراتی'],
          ['inactive', 'غیرفعال'],
        ],
        'active',
      ),
      // What the machine already owed or held when it was registered — the office asked for this on
      // the party's own form, in both currencies, and for it to stay editable.
      ...opening(),
      notes,
    ],
    columns: ['name', 'machine_type', 'serial_no', 'ownership', 'rental_type', 'daily_rate', 'status'],
    search: ['name', 'machine_type', 'serial_no', 'model'],
  },
  logbook: {
    table: 'machine_logs',
    title: 'لاگ‌بوک ماشین‌آلات',
    singular: 'ثبت لاگ‌بوک',
    hint: 'ثبت سفر، مسافت، ساعت کار و تیل افزوده و مصرف‌شده.',
    date: 'entry_date',
    fields: [
      ref('machine_id', 'ماشین', 'machinery', true),
      entry,
      text('driver', 'نام دریور'),
      text('destination', 'مقصد / هدف'),
      { key: 'time_out', label: 'ساعت خروج', type: 'time' },
      { key: 'time_in', label: 'ساعت ورود', type: 'time' },
      num('km_out', 'کیلومتر خروج', 'decimal'),
      num('km_in', 'کیلومتر ورود', 'decimal'),
      num('hours', 'ساعت کار', 'decimal'),
      num('fuel_added', 'تیل افزوده (لیتر)', 'decimal'),
      num('fuel_used', 'تیل مصرف (لیتر)', 'decimal'),
      notes,
    ],
    columns: ['entry_date', 'machine_id', 'driver', 'destination', 'hours', 'fuel_added', 'fuel_used'],
    search: ['driver', 'destination', 'notes'],
  },
  // «حساب‌ها»: one page for every party the project keeps a balance with — the workers it pays, the
  // machines it hires, the contractors and suppliers it signs with, the sarafi it deals through, the
  // broker it rents an odd hand from, and the project itself. A party is no longer a *record in a
  // personnel file* that also happens to own an account; the account is the record, and the document
  // that names the party makes it (see `server/ledger.ts`: `partyAccount`).
  accounts: {
    table: 'kahta',
    title: 'حساب‌ها',
    singular: 'حساب',
    hint: 'حساب هر طرف پروژه — کارمند، ماشین‌ری، قراردادی، صرافی، واسطه — با بیلانس و همهٔ رفت‌وآمدها.',
    // The book is read, never typed: a party's account is opened by the document that names it (see
    // `accounts` in the catalogue's `readOnly`), and this page is where its balance is explained.
    print: true,
    status: 'active',
    readOnly: true,
    // What the book can be narrowed by is the party's own kind: the office reads «کارمندان» of the
    // project or «صرافی»‌ها of it, not the whole book of sixty-eight. It is a filter of the rows, the
    // same one every listing has, so nothing about the page is special.
    listKinds: true,
    fields: [
      { key: 'code', label: 'کد حساب', type: 'text' },
      text('name', 'نام حساب', true),
      pick('kind', 'نوعیت حساب', accountKinds, 'P'),
      text('phone', 'شماره تماس'),
      ...opening(),
      notes,
    ],
    columns: ['code', 'name', 'kind', 'phone'],
    search: ['code', 'name', 'phone', 'notes'],
  },
  // کارمندان: the people the project pays. A worker is not a separate book from the accounts — the
  // account is the worker — so this page is the *personnel details* of a party whose account is `S…`.
  // Saving it makes or adopts that account, and the wage, the advance and the statement all read it.
  employees: {
    table: 'employees',
    title: 'کارمندان',
    singular: 'کارمند',
    hint: 'معلومات کارمند — سمت، بخش، نوع استخدام، تاریخ استخدام و معاش ماهانه؛ حساب پرسونل او خودکار ساخته می‌شود.',
    date: 'hire_date',
    party: true,
    status: 'status',
    print: true,
    fields: [
      text('name', 'نام کامل', true),
      text('father_name', 'نام پدر'),
      text('position', 'سمت'),
      text('department', 'بخش'),
      text('identity_no', 'نمبر تذکره'),
      pick(
        'employment',
        'نوع استخدام',
        [
          ['permanent', 'دایمی'],
          ['contract', 'قراردادی'],
          ['daily_wage', 'روزمزد'],
        ],
        'permanent',
      ),
      date('hire_date', 'تاریخ استخدام', true),
      num('salary', 'معاش ماهانه'),
      num('daily_wage', 'اجرت روزانه'),
      text('phone', 'شماره تماس'),
      text('address', 'آدرس'),
      pick(
        'status',
        'وضعیت',
        [
          ['active', 'فعال'],
          ['inactive', 'غیرفعال'],
          ['terminated', 'خاتمه‌یافته'],
        ],
        'active',
      ),
      ...opening(),
      notes,
    ],
    columns: ['name', 'position', 'department', 'employment', 'hire_date', 'salary', 'status'],
    search: ['name', 'father_name', 'position', 'department', 'identity_no', 'phone'],
  },
  // معاش: a wage paid to a party of the project. It is a document of the accounts book, not a
  // separate personnel page: the party is the account, the month is the period, and the slip posts
  // into that account the way a receipt posts into the desk it names. A worker is paid in days, a
  // machine in days *and* hours (a machine can run two shifts), and the money leaves the project's
  // own account for theirs.
  payroll: {
    table: 'payroll',
    title: 'معاشات',
    singular: 'فیش معاش',
    hint: 'پرداخت معاش ماهانه به کارمند (روز) یا ماشین‌ری (روز و ساعت)؛ با ثبت آن در حساب طرف.',
    print: true,
    date: 'pay_month',
    fields: [
      pick(
        'party_type',
        'نوعیت طرف',
        [
          ['employee', 'کارمند'],
          ['machine', 'ماشین‌ری'],
        ],
        'employee',
      ),
      // The party is an account in «حساب‌ها», and the picker searches that book rather than asking the
      // office to retype a name that is already in it. A party with no account yet is given one by
      // this very document (`partyAccount` on the server), so an empty picker still works.
      ref('party_account', 'حساب طرف', 'accounts'),
      text('party_name', 'نام طرف (کارمند یا ماشین)'),
      { key: 'pay_month', label: 'ماه معاش', type: 'month', required: true },
      num('days', 'روزهای کارکرد', 'decimal'),
      num('hours', 'ساعت‌های کارکرد', 'decimal'),
      pick(
        'basis',
        'اساس محاسبه',
        [
          ['daily', 'روزانه'],
          ['hourly', 'ساعتی'],
          ['fixed', 'مبلغ ثابت'],
        ],
        'daily',
      ),
      num('rate', 'نرخ روز / ساعت'),
      num('base', 'مبلغ پایه (ثابت)'),
      num('deductions', 'کسر'),
      num('tax', 'مالیه'),
      num('additions', 'اضافه'),
      num('topup', 'توپ‌اپ'),
      num('gross', 'مجموع'),
      num('net', 'قابل پرداخت'),
      area('note', 'شرح / تفصیل'),
    ],
    columns: ['pay_month', 'party_name', 'party_type', 'days', 'hours', 'gross', 'net'],
    search: ['party_name', 'note'],
  },
  projects: {
    table: 'projects',
    title: 'پروژه‌ها',
    singular: 'پروژه',
    hint: 'پروژه‌های شرکت و صرافی، موقعیت و وضعیت آن‌ها.',
    // A manager opens the project he works in and names new ones; the list is the workspace's, not
    // one project's, so it is a desk page rather than a project page.
    scope: 'desk',
    status: 'status',
    fields: [
      text('name', 'نام پروژه', true),
      text('code', 'کد پروژه'),
      text('location', 'موقعیت'),
      ref('sarafi_id', 'شرکت صرافی', 'sarafi'),
      date('start_date', 'تاریخ آغاز'),
      date('end_date', 'تاریخ ختم'),
      pick(
        'status',
        'وضعیت',
        [
          ['active', 'فعال'],
          ['completed', 'تکمیل‌شده'],
          ['suspended', 'تعلیق‌شده'],
        ],
        'active',
      ),
      desc,
    ],
    columns: ['name', 'code', 'location', 'sarafi_id', 'status'],
    search: ['name', 'code', 'location'],
  },
  categories: {
    table: 'categories',
    title: 'کتگوری‌های مصرف',
    singular: 'کتگوری مصرف',
    hint: 'گروه‌بندی مصارف برای راپورگیری.',
    // A bill cannot be filed without a category, so the manager who files bills keeps the list.
    scope: 'desk',
    fields: [text('name', 'نام کتگوری', true)],
    columns: ['name'],
    search: ['name'],
  },
  sarafi: {
    table: 'sarafi',
    title: 'شرکت‌های صرافی',
    singular: 'شرکت صرافی',
    hint: 'نام، مشخصات و حساب هر صرافی یا فروشنده؛ بیلانس حساب نشان می‌دهد چقدر پول نزد او است.',
    // «تأمین‌کننده» is a line of the project manager's register: whoever signs with a house records
    // it, and the manager does sign. A page he is shown and then refused for would be the menu lying.
    scope: 'desk',
    counter: 'code',
    // A sarafi is a party the office keeps money with, so the record carries everything the office
    // needs to reach it and the account it posts to — nothing is hidden behind another screen.
    fields: [
      pick(
        'kind',
        'نوع',
        [
          ['sarafi', 'صرافی'],
          ['vendor', 'فروشنده'],
        ],
        'sarafi',
      ),
      text('code', 'کد'),
      text('name', 'نام صرافی / فروشنده', true),
      text('contact', 'شخص رابط'),
      text('phone', 'شماره تماس'),
      text('address', 'آدرس'),
      text('identity_no', 'نمبر تذکره / جواز'),
      text('email', 'ایمیل'),
      // The commission the house takes on a transfer, and the balance the office already held with
      // it. Both are typed once here and read on every receipt that names the house.
      num('commission_rate', 'کمیشن (فیصد × ۱۰۰)', 'rate'),
      enabled(),
      ...opening(),
      notes,
    ],
    columns: ['code', 'name', 'contact', 'phone', 'active'],
    search: ['name', 'contact', 'phone', 'identity_no', 'code'],
  },
  company: {
    table: 'company',
    title: 'مشخصات شرکت',
    singular: 'شرکت',
    hint: 'نام، آدرس، لوگو و تقویمِ ماه — مشترک در راپورها، کرایه‌ها و اسناد چاپی.',
    // The card is printed on every document the manager hands out, so he may correct it. The users
    // and the activity log are what remain the super admin's own.
    scope: 'desk',
    attach: file,
    fields: [
      text('name', 'نام شرکت', true),
      text('phone', 'شماره تماس'),
      text('address', 'آدرس'),
      // The calendar that decides the *days* of a month. It is the company's, not the reader's: a
      // display setting that changed what a month means to the money would let two clerks bill the
      // same month differently. The stored key of a month never changes with it.
      pick('calendar', 'تقویم ماه', [
        ['gregorian', 'میلادی'],
        ['jalali', 'هجری شمسی'],
      ]),
      // The office's own name for the product. Separate from «نام شرکت», which is the office's legal
      // name on a receipt: this one only fills the places that name the *programme* — the tab, the
      // sign-in screen, the licence face, the printed document head, the home-screen label.
      text('app_name', 'نام برنامه (اختیاری · حداکثر ۶۰ حرف · پیش‌فرض: بنیاد)'),
    ],
    columns: ['name', 'phone', 'address'],
    search: ['name'],
  },
};
export const extraFields: Record<string, Field> = {
  account_id: house,
  opening_afn: num('opening_afn', 'بیلانس اولیه (افغانی)'),
  opening_usd: num('opening_usd', 'بیلانس اولیه (دالر)'),
  receiver: text('receiver', 'گیرنده / حساب'),
  income_side: pick(
    'income_side',
    'پرداخت از',
    [
      ['project', 'دخل پروژه'],
      ['sarafi', 'دخل صرافی'],
    ],
    'project',
  ),
  title: text('title', 'عنوان'),
  invoice_no: text('invoice_no', 'نمبر بل عواید'),
  delivery: pick(
    'delivery',
    'طرز تسلیمی',
    [
      ['sarafi', 'تحویل به صرافی'],
      ['cash', 'نقد'],
      ['credit', 'قرض (بعداً)'],
    ],
    'sarafi',
  ),
  contract_total: num('contract_total', 'مبلغ کل قرارداد / کرایه'),
  daily_wage: num('daily_wage', 'اجرت روزانه'),
  commission_rate: num('commission_rate', 'کمیشن (فیصد × ۱۰۰)', 'rate'),
  file_id: { key: 'file_id', label: 'فایل ضمیمه', type: 'text' },
  party_name: text('party_name', 'نام طرف قرارداد'),
  party_name_text: text('party_name', 'نام طرف'),
  period: { key: 'period', label: 'ماه', type: 'month' },
  total_days: num('total_days', 'مجموع روزهای حاضر', 'decimal'),
  total_hours: num('total_hours', 'مجموع ساعت‌های کارکرد', 'decimal'),
  rate: num('rate', 'نرخ'),
  payee: text('payee', 'دریافت‌کننده (شخص یا بخش)'),
  account_code: text('account_code', 'کود حساب (صفحهٔ حساب)'),
  sarafi_id: ref('sarafi_id', 'شرکت صرافی', 'sarafi'),
  pay_side: pick(
    'pay_side',
    'پرداخت از',
    [
      ['center', 'دخل مرکزی'],
      ['site', 'ساحوی'],
      ['internal', 'منابع داخلی'],
    ],
    'site',
  ),
  party_label: text('party_label', 'طرف قرارداد'),
  reviewer_label: text('reviewer_label', 'بررسی‌کننده'),
  adv_afn: num('adv_afn', 'دریافتی (AFN)'),
  adv_usd: num('adv_usd', 'دریافتی (USD)'),
  exp_afn: num('exp_afn', 'مصرف تأییدشده (AFN)'),
  exp_usd: num('exp_usd', 'مصرف تأییدشده (USD)'),
  balance_afn: num('balance_afn', 'مانده (AFN)'),
  balance_usd: num('balance_usd', 'مانده (USD)'),
  approval_status: pick('approval_status', 'وضعیت تأیید', approval),
  pay_month: { key: 'pay_month', label: 'ماه معاش', type: 'month' },
  days: num('days', 'تعداد روز', 'int'),
  gross: num('gross', 'ناخالص'),
  net: num('net', 'خالص قابل پرداخت'),
};
export const fieldFor = (m: Module, key: string) =>
  m.fields.find((f) => f.key === key) ?? extraFields[key] ?? text(key, key);
