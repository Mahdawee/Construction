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
  'zoom',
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
  ['U', 'مشتری'],
  ['X', 'تمویل‌کننده'],
  ['H', 'واسطهٔ کرایه'],
] as const;
export const marks = [
  ['present', 'حاضر'],
  ['absent', 'غایب'],
  ['leave', 'رخصتی'],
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
   * A retired column nothing writes: no live box mirrors it.
   *
   * «ملاحظات» was replaced by «شرح / تفصیل», so the one live box writes both columns and a mirror
   * field names the second one. The boxes retired after that — the receipt's source, revenue kind,
   * invoice number and side, the bill's «پرداخت از», the revenue's delivery and customer account —
   * were asked by the office to be *taken off the form*, and no box stands in their place. Their
   * columns keep the value a row already holds (the default fills a new row), and a save never
   * writes over them. `frozen` says exactly that, so the mirror contract stays strict where it still
   * applies.
   */
  frozen?: boolean;
  /**
   * Show this box only while another box of the same form holds one of these values.
   *
   * The wage form asks two different questions — a worker is paid by the month, a machine by the
   * hours it ran — so it draws the worker's boxes for a worker and the machine's for a machine
   * instead of asking everything of everybody and leaving half of it blank.
   */
  when?: { key: string; is: readonly string[] };
  /**
   * A box whose value the server works out, not a column of the row.
   *
   * The wage form picks the *file* of the party it pays — a row of «کارمندان» or of «ماشینری» — and
   * the server turns that into the party's account, its name and the money. The picker's value is a
   * row somewhere else, so it is read by the save and never written as a column of the slip.
   */
  derived?: boolean;
  /**
   * A figure that may be written below zero.
   *
   * Every other money box is an amount — a wage, a price, a quantity — and a minus in front of it is
   * a mistake the save refuses. The opening balance is not an amount but a *side*, so its sign is the
   * answer: + the party owes, − the office owes. It is the one box the check below lets through.
   */
  signed?: boolean;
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
   * the identity paper, the post, the hire date, the monthly wage and how to reach them — and saving
   * it opens (or adopts) the `S…` account of that person in «حساب‌ها»,
   * so the wage and the advance land in one place. The account itself is never typed by hand.
   */
  party?: boolean;
  /**
   * A book of parties is narrowed by *kind*, not by status: the office asks for the staff, or the
   * currency houses, and the kind is a column of the row. The listing draws a kind control when this
   * is set, and the filter is the module's own column.
   */
  listKinds?: boolean;
  /**
   * A section whose listing shows a balance per row in both currencies.
   *
   * «حساب‌ها» reads it from the account itself (`readOnly`); a funder's list reads the balance the
   * funder holds across every project, so the bookkeeper sees who is owed and who holds money
   * before opening a single card.
   */
  balance?: boolean;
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
const ref = (
  key: string,
  label: string,
  name: string,
  required = false,
  refFilter?: string,
  when?: Field['when'],
): Field => ({ key, label, type: 'ref', ref: name, required, refFilter, when });
const enabled = (label = 'فعال'): Field => ({ key: 'active', type: 'bool', label, initial: true });
/** «this box belongs to a worker» — read against the row's own `party_type`. */
const byType = (...is: string[]): Field['when'] => ({ key: 'party_type', is });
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
/**
 * The balance a party starts at, as one signed figure.
 *
 * The office's own reading, under its one sign rule: money leaving the account is positive and
 * money arriving is negative. The worker whose account it is either paid the office (`+`, money out
 * of his account) or the office paid him (`−`, money into his account), and the same for a machine,
 * a contractor or a sarafi house. One box, a sign, and the account opens with exactly that row —
 * «۰» is «nothing either way».
 */
const openingSide = (): Field[] => [
  { ...num('opening_side', 'بیلانس اولیه (خارج + / داخل −)'), signed: true },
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
const house = ref('account_id', 'حساب (دخل مرکزی / ساحوی / داخلی)', 'accounts');
const file = true;

// SQL table and column identifiers are selected only from this checked-in catalog.
export const modules: Record<string, Module> = {
  // A receipt is money that came *in*, and the office has two sources for it:
  //   • «تمویل‌کننده» — a funder (صرافی، بانک، شریک) paid it; the receipt links to that funder's
  //     account (`sarafi_id`) and moves the funder's balance.
  //   • «عواید» — the project earned it: a government or contractor payment against a revenue bill
  //     (انوایس), or an internal sale (leftover بیلر / ریگ / تیل). It never touches a funder's balance.
  // The source is its own box, and the boxes of the other side appear only for their source.
  receipts: {
    table: 'receipts',
    title: 'رسیدات پول',
    singular: 'رسید پول',
    hint: 'ثبت پول رسیده از یک تمویل‌کننده: حساب تمویل‌کننده جمع می‌شود و پول در حسابی که برگزیده می‌شود می‌نشیند (پیش‌فرض حساب پروژه).',
    date: 'entry_date',
    counter: 'doc_no',
    print: true,
    fields: [
      doc,
      date('entry_date', 'تاریخ حصول', true),
      // «عواید» as a receipt source is hidden for now: every receipt is money a funder put in. The
      // three columns of the other source (`source_kind`, `revenue_kind`, `invoice_no`) stay in the
      // catalogue as retired fields — their labels stay translated, a receipt saved earlier keeps
      // its words, and the form never offers the choice.
      {
        ...pick(
          'source_kind',
          'منبع رسید',
          [
            ['funder', 'تمویل‌کننده'],
            ['revenue', 'عواید'],
          ],
          'funder',
          false,
        ),
        retired: true,
        frozen: true,
      },
      {
        ...pick(
          'revenue_kind',
          'نوعیت عواید',
          [
            ['invoice', 'بل عواید (کارکرد)'],
            ['internal', 'فروش داخلی'],
          ],
          'invoice',
          false,
        ),
        retired: true,
        frozen: true,
      },
      { ...text('invoice_no', 'نمبر بل عواید'), retired: true, frozen: true },
      date('reported_on', 'تاریخ گزارش واتساپ'),
      text('sender', 'فرستنده / پرداخت‌کننده', true),
      // «گیرنده» is the account that receives the money (picked from the book, or created on the
      // spot) or, when nothing is picked, the free-typed name the paper carries. The old fixed
      // «حساب (دخل مرکزی / ساحوی / داخلی)» box is gone: picking an account replaces it, and leaving
      // it empty lands the money in the project's own account.
      // «گیرنده»: pick an account of the project (the picker offers a quick new account), or type a
      // free name and leave the account empty — then the money simply enters the project's own
      // account. Either way the receipt's own currency and amount stay what was received and spent.
      text('receiver', 'گیرنده', false),
      ref('account_id', 'حساب گیرنده', 'accounts'),
      // «از مرکز یا ساحه» is retired from the receipt form for now; the column keeps its reading
      // (`site`) and the settlement sheet still splits money by it.
      {
        ...pick(
          'side',
          'از مرکز یا ساحه',
          [
            ['site', 'ساحه'],
            ['center', 'مرکز'],
          ],
          'site',
          false,
        ),
        retired: true,
        frozen: true,
      },
      // Every receipt comes from a funder now: the funder's account is the box that says whose
      // balance the money moved. Left empty, the receipt only enters the accounting book (a paper
      // whose funder is not registered yet).
      ref('sarafi_id', 'حساب تمویل‌کننده', 'sarafi'),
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
    search: ['doc_no', 'sender', 'receiver', 'transfer_no', 'description', 'invoice_no'],
  },
  expenses: {
    table: 'expenses',
    title: 'مصارف',
    singular: 'مصرف',
    hint: 'هر بل با کتگوری، گیرنده و حساب پروژه‌ای که آن را پرداخت ثبت می‌شود؛ اسناد و عکس بل هم به آن ضمیمه می‌شود.',
    date: 'entry_date',
    status: 'approval_status',
    counter: 'doc_no',
    print: true,
    fields: [
      doc,
      entry,
      // This form asks both questions the paper bill asks: what it was for, and anything else the
      // reader needs. Elsewhere the two boxes were merged; here the office asked for both.
      area('description', 'تفصیل'),
      // Who paid it out: a plain typed name — the person on the site who handed the money over.
      // The account picker that used to sit below it is gone; see `account_id` retired below.
      text('payer', 'پرداخت‌کننده', true),
      // Who received it — a shop, a driver, a labourer — or nothing, and then a party of the book
      // (`payee_account`) is the receiver and the bill settles into that party's account.
      text('receiver', 'گیرنده / حساب'),
      ref('payee_account', 'حساب گیرنده (طرف حساب‌ها)', 'accounts'),
      text('via', 'بدست / از طریق'),
      text('bill_no', 'نمبر بل'),
      // «پرداخت از» is gone: a bill is paid out of the project's own account (its desk, or the
      // project account itself) and never out of a funder's. The funder's balance moves only by a
      // receipt from it, money returned to it, or a currency deal made with it.
      // Which drawer of the project's own book paid, when the office knows it — «دفتر مرکزی»،
      // «دفتر ساحه». Left empty, the project's own account pays the bill.
      // «حساب پرداخت‌کننده (اختیاری)» is retired from the bill: the money always leaves the project's
      // own account (its desk or the project account itself), and the box was a picker that opened
      // the whole book for a choice the office makes nowhere — the server still reads an account an
      // older row carries.
      { ...ref('account_id', 'حساب پرداخت‌کننده (اختیاری)', 'accounts'), retired: true, frozen: true },
      ref('category_id', 'کتگوری', 'categories', true),
      amount,
      cash,
      // «نرخ تبدیل»، «واحد پولی معادل» and «مبلغ معادل» are retired from the bill: every deal is in
      // afghanis or dollars, and the bill's own currency is the one its amount is in. A receipt keeps
      // its own equivalent boxes — they are a different paper. The columns stay (an old bill keeps
      // the figures it was saved with) and the labels stay translated.
      { ...num('exchange_rate', 'نرخ تبدیل', 'rate'), retired: true, frozen: true },
      {
        ...pick('equivalent_currency', 'واحد پولی معادل', currencies, undefined, false),
        retired: true,
        frozen: true,
      },
      { ...num('equivalent_amount', 'مبلغ معادل'), retired: true, frozen: true },
      // A wage and a hire are not billed from this form any more: they are written on «معاشات و کرایه
      // ماشین‌ها», where the party is picked from the file and the money is computed from the month.
      // The two boxes that said which month a bill belonged to are therefore gone with the section
      // they were added for, and so is the slip's own copy of the scan.
      // One explanation box: the bill's scan papers live in the «اسناد و عکس‌های بل» panel below
      // (`scans`), not in a second single-file attachment — `attach` is off for this section.
      area('notes', 'ملاحظات'),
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
    hint: 'بل عواید و فروش داخلی (تریلر، جغل، رگ، کرش)؛ پول آن به حساب تمویل‌کننده تحویل یا نقد دریافت می‌شود.',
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
      // «حساب مشتری / خریدار» and «طرز تسلیمی» are retired from this form for now: the income is
      // delivered to the funder named below, and the buyer's account is not asked for. The columns
      // stay (a row saved earlier keeps its answers) and the labels stay translated.
      { ...ref('customer_account', 'حساب مشتری / خریدار', 'accounts'), retired: true, frozen: true },
      text('submitter', 'تسلیم‌دهنده', true),
      text('receiver', 'تسلیم‌گیرنده', true),
      ref('sarafi_id', 'حساب تمویل‌کننده (تحویل‌شده به)', 'sarafi'),
      {
        ...pick(
          'delivery',
          'طرز تسلیمی',
          [
            ['sarafi', 'تحویل به تمویل‌کننده'],
            ['cash', 'نقد'],
            ['credit', 'قرض (بعداً)'],
          ],
          'sarafi',
        ),
        retired: true,
        frozen: true,
      },
      text('location', 'موقعیت'),
      amount,
      cash,
      num('equivalent_amount', 'مبلغ معادل'),
      pick('equivalent_currency', 'واحد پولی معادل', currencies, undefined, false),
      area('description', 'تفصیل'),
      area('notes', 'ملاحظات'),
    ],
    columns: ['doc_no', 'entry_date', 'kind', 'title', 'amount', 'currency'],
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
  // «حاضری و کارکرد» is gone.
  //
  // The office asked for the page to be deleted, not hidden: the wage is «from such a month, for these
  // days present» and the hire is «for these hours», both typed on «معاشات و کرایه ماشین‌ها», and a
  // second page that counted the same days was a second answer to one question. The `timesheets`
  // table stays in the schema (`022_office_rebuild.sql`) because a bill saved before this may still
  // name a sheet; nothing in the interface opens, lists, imports or reports one.
  // A currency deal with a sarafi: the office hands over one currency and receives the other. Both
  // sides move money, so the deal is posted twice — a credit in the account and a debit of the money
  // received — and the rate is kept as it was agreed that day.
  exchange: {
    table: 'exchange',
    title: 'تبدیل ارز با تمویل‌کننده',
    singular: 'معاملهٔ تمویل‌کننده',
    hint: 'دادن یک ارز و گرفتن ارز دیگر با حساب تمویل‌کننده؛ بیلانس آن از همین معامله‌ها به‌دست می‌آید.',
    date: 'entry_date',
    fields: [
      entry,
      ref('sarafi_id', 'حساب تمویل‌کننده', 'sarafi', true),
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
    date: 'start_date',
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
      // «نوع طرف قرارداد», «تاریخ عقد», «تاریخ ختم» and «شرح و تفصیل» are gone from the form:
      // the contract is its side's name, its start date and its amount. The end date is chosen at
      // settlement time (see «تصفیه‌حساب»), and the type lives on only for the rows already saved
      // (the server keeps the stored kind a contract was written with).
      text('party_name', 'نام طرف قرارداد', true),
      date('start_date', 'تاریخ شروع', true),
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
      // «شرح کار» and «شرایط پرداخت» are one box: the office wrote the same sentence in one and left
      // the other empty. It still writes `scope` (the column the contract's statement and search
      // read).
      area('scope', 'شرح کار و شرایط پرداخت'),
      ...openingSide(),
    ],
    columns: ['doc_no', 'title', 'party_name', 'start_date', 'amount', 'status'],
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
  // «ماشینری»: the register of the project's machinery. One monthly hire is the only price on the
  // card — «نوعیت کرایه» (روزانه/ماهانه), «نرخ روزانه» and «وضعیت» were three boxes that gave a second
  // answer to a question the office answered once. Every part of the card is optional except the
  // ownership: a machine is known by its type and its name, and its label is always «نوع · نام»,
  // whichever of the two is written.
  machinery: {
    table: 'machinery',
    title: 'ماشینری',
    singular: 'ماشینری',
    hint: 'ثبت مالکیت، اطلاعات ماشینری و کرایهٔ ماهانه؛ هر ماشینری حساب کهاتهٔ خود را دارد.',
    attach: file,
    fields: [
      text('name', 'نام ماشینری'),
      text('machine_type', 'نوع ماشینری'),
      text('serial_no', 'پلیت / سریال'),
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
      // The hire the office agreed for a month, and how many months it was agreed for. The wage form
      // reads the two and reckons the machine's hours against 252 hours of a month — a contract of
      // 120,000 for a month pays 476 afghanis an hour, and a machine that ran 180 hours is owed 85,714.
      num('monthly_rate', 'کرایهٔ ماهانه'),
      // «مدت (ماه)» is gone from the card: the hire is settled month by month on «تصفیه‌حساب», so a
      // fixed term typed once on the card was a second answer to a question the settlement asks.
      // The column keeps its default for old rows (see `server/records.ts`).
      { ...num('hire_months', 'مدت (ماه)', 'int'), retired: true, frozen: true },
      // The day the hire contract started. The end date is not on the card: it is chosen when the
      // machine is settled (see «تصفیه‌حساب»), exactly as a worker's hire date starts his contract.
      date('contract_start_date', 'تاریخ شروع قرارداد'),
      cash,
      // What the machine already owed or held when it was registered, as a side of the account.
      ...openingSide(),
      notes,
    ],
    columns: ['machine_type', 'name', 'serial_no', 'ownership', 'monthly_rate'],
    search: ['name', 'machine_type', 'serial_no', 'model'],
  },
  logbook: {
    table: 'machine_logs',
    title: 'لاگ‌بوک ماشینری',
    singular: 'ثبت لاگ‌بوک',
    hint: 'ثبت سفر، مسافت، ساعت کار و تیل افزوده و مصرف‌شده.',
    date: 'entry_date',
    fields: [
      ref('machine_id', 'ماشینری', 'machinery', true),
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
    hint: 'حساب هر طرف پروژه — کارمند، ماشینری، قراردادی، تمویل‌کننده، واسطه — با بیلانس و همهٔ رفت‌وآمدها.',
    // The book is read, never typed: a party's account is opened by the document that names it (see
    // `accounts` in the catalogue's `readOnly`), and this page is where its balance is explained.
    print: true,
    status: 'active',
    // The book is still the one place a party's balance is read. It used to refuse a hand-typed row
    // outright; the receipt form now opens an account on the spot («گیرنده» with no account picked
    // opens one and picks it), and the same party is managed here — so the page lists and edits its
    // rows like any other section and keeps the balance column (`balance`).
    balance: true,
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
    hint: 'معلومات کارمند — نام، سمت، تذکره، تاریخ استخدام و معاش ماهانه؛ حساب پرسونل او خودکار ساخته می‌شود.',
    date: 'hire_date',
    party: true,
    status: 'status',
    print: true,
    fields: [
      text('name', 'نام کامل', true),
      text('father_name', 'نام پدر'),
      text('position', 'سمت'),
      text('identity_no', 'نمبر تذکره'),
      date('hire_date', 'تاریخ استخدام', true),
      // The wage the office agreed with him, by the month. The monthly slip reads it and pays the
      // share of the days he was present — see `wageOf` in `shared/payroll.ts`.
      num('salary', 'معاش ماهانه'),
      text('phone', 'شماره تماس'),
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
      // Three boxes of the old form are gone: «بخش», «نوع استخدام» and «اجرت روزانه». The office does
      // not file a worker by department, and a person's wage is one figure — the monthly one the
      // slip pays — not a second daily rate that nothing read.
      ...openingSide(),
      notes,
    ],
    columns: ['name', 'position', 'hire_date', 'salary', 'status'],
    search: ['name', 'father_name', 'position', 'identity_no', 'phone'],
  },
  // «تصفیه‌حساب»: one party's settlement, the way the office's two Excel sheets keep it — the
  // contract's start date, the end date chosen at settlement, the monthly wage/rent (or the
  // contract's amount), the days or hours worked each month (typed by the reader, the money computed
  // by the app), what was received from the site and from the centre (filled from the ledger), the
  // oil/fuel remainder a machine owes, and what is left to pay (which posts to the party's account
  // with the source `settlement`).
  //
  // The `settlement_sheets` table is a document of its own, not one of the generic list sections:
  // its month rows live in `settlement_rows`, so the record save for it is a dedicated function
  // (`saveSettlement` in `server/settlements.ts`), reached through `/api/settlement-sheets`.
  settlement_sheets: {
    table: 'settlement_sheets',
    title: 'تصفیه‌حساب',
    singular: 'تصفیه‌حساب',
    hint: 'تصفیهٔ حساب یک طرف: تاریخ شروع قرارداد، تاریخ ختم، معاش/کرایهٔ ماهانه یا مبلغ قرارداد، روزها یا ساعت‌های کارکرد هر ماه، رسیدات از ساحه و مرکز، باقی‌داری روغنیات و پول قابل پرداخت.',
    print: true,
    date: 'end_date',
    status: 'party_type',
    fields: [
      pick(
        'party_type',
        'نوعیت طرف',
        [
          ['employee', 'کارمند'],
          ['machine', 'ماشینری'],
          ['contract', 'قراردادی'],
        ],
        'employee',
      ),
      { ...ref('party_id', 'کارمند', 'employees', true, undefined, byType('employee')), derived: true },
      { ...ref('party_id', 'ماشینری', 'machinery', true, undefined, byType('machine')), derived: true },
      { ...ref('party_id', 'قرارداد', 'contracts', true, undefined, byType('contract')), derived: true },
      date('start_date', 'تاریخ شروع قرارداد', true),
      date('end_date', 'تاریخ ختم (تصفیه)', true),
      { ...num('total_days', 'تعداد روزها تا تصفیه', 'int'), derived: true },
      num('monthly_rate', 'معاش / کرایهٔ ماهانه', 'money'),
      { ...num('total_due', 'جملهٔ پول'), derived: true },
      { ...num('received_field', 'رسیدات از ساحه'), derived: true },
      { ...num('received_center', 'رسیدات از مرکز'), derived: true },
      { ...num('oil_remainder', 'باقی‌داری روغنیات و تیل'), when: byType('machine') },
      { ...num('payable', 'پول قابل پرداخت'), derived: true },
      cash,
      notes,
    ],
    columns: [
      'party_type',
      'party_name',
      'start_date',
      'end_date',
      'total_days',
      'total_due',
      'received_field',
      'received_center',
      'payable',
    ],
    search: ['party_name', 'notes'],
  },
  // «معاشات و کرایه ماشینری»: one sheet, three parties, one month.
  //
  // A worker is paid his month: the wage the office agreed with him in his file, for the days he was
  // present. A rented vehicle («موتر های کرایه‌ای») is paid the same way — per day present, from the
  // monthly hire on its machinery card, never by the hour. A machine is paid the hours it ran: the
  // hire the office agreed in the machine's card, divided over the month's standard 252 hours
  // (21 days × 12 hours) and multiplied by the hours it ran.
  // All three are one row of one table, all post into the party's own account, and all are read on
  // this one page — which is why the page has one name and the form has one «نوعیت» that swaps the boxes.
  payroll: {
    table: 'payroll',
    title: 'معاشات و کرایه ماشینری',
    singular: 'فیش معاش / کرایه',
    hint: 'معاش یک کارمند یا کرایهٔ یک موتر کرایه‌ای برای روزهای حاضر، یا کرایهٔ یک ماشینری برای ساعات کارکرد، در یک ماه — از حساب پروژه به حساب طرف.',
    print: true,
    date: 'pay_month',
    fields: [
      pick(
        'party_type',
        'نوعیت',
        [
          ['employee', 'کارمند'],
          ['machine', 'ماشینری'],
          ['rented_vehicle', 'موتر های کرایه‌ای'],
        ],
        'employee',
      ),
      // The party is chosen from the list the section already holds — «کارمندان» for a worker, the
      // machinery of «ماشینری» for a machine or a rented truck — so the form can never invent a party
      // the file does not have, and the wage lands on the account that file opened.
      { ...ref('party_id', 'کارمند', 'employees', true, undefined, byType('employee')), derived: true },
      { ...ref('party_id', 'ماشینری', 'machinery', true, undefined, byType('machine')), derived: true },
      // A rented vehicle is a machinery row too — a truck the office hired — and its hire is paid per
      // day present like a worker's wage.
      {
        ...ref('party_id', 'موتر کرایه‌ای', 'machinery', true, undefined, byType('rented_vehicle')),
        derived: true,
      },
      { key: 'pay_month', label: 'ماه', type: 'month', required: true },
      // One figure per kind, and it is the only one the office types: how many days the worker (or the
      // rented vehicle) was present, or how many hours the machine ran. The wage and the hire are
      // already on their own files — asking for them again here would be a second place for one
      // figure to live.
      { ...num('days', 'روزهای حاضر', 'decimal'), when: byType('employee', 'rented_vehicle') },
      { ...num('hours', 'ساعات کارکرد', 'decimal'), when: byType('machine') },
      // What the slip came to. It is computed on save — a reader cannot type it — and it is what the
      // two accounts move by.
      { ...num('gross', 'مبلغ'), derived: true },
      { key: 'note', label: 'شرح / تفصیل', type: 'area', wide: true },
    ],
    columns: ['pay_month', 'party_name', 'party_type', 'days', 'hours', 'net'],
    search: ['party_name', 'note'],
  },
  projects: {
    table: 'projects',
    title: 'پروژه‌ها',
    singular: 'پروژه',
    hint: 'پروژه‌های شرکت و حساب تمویل‌کننده، موقعیت و وضعیت آن‌ها.',
    // A manager opens the project he works in and names new ones; the list is the workspace's, not
    // one project's, so it is a desk page rather than a project page.
    scope: 'desk',
    status: 'status',
    fields: [
      text('name', 'نام پروژه', true),
      text('location', 'موقعیت'),
      // «حساب تمویل‌کننده» is retired from the project form: a project may deal with more than one
      // funder, and the funder is chosen on each document (receipt, revenue, exchange) instead of
      // being fixed once for the whole project. The column keeps what a saved row already names.
      { ...ref('sarafi_id', 'حساب تمویل‌کننده', 'sarafi'), retired: true, frozen: true },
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
    columns: ['name', 'location', 'status'],
    search: ['name', 'location'],
  },
  categories: {
    table: 'categories',
    title: 'کتگوری‌های مصرف',
    singular: 'کتگوری مصرف',
    hint: 'گروه‌بندی مصارف این پروژه برای راپورگیری؛ هر پروژه فهرست کتگوری‌های خودش را دارد.',
    // Every project keeps its own list: a bill is filed under a category of its own project, and a
    // report of one project never names a category another project invented.
    fields: [text('name', 'نام کتگوری', true)],
    columns: ['name'],
    search: ['name'],
  },
  sarafi: {
    table: 'sarafi',
    title: 'حساب‌های تمویل‌کننده‌گان',
    singular: 'حساب تمویل‌کننده',
    hint: 'هر تمویل‌کننده — صرافی، بانک، شرکت یا شخص — که این پروژه با آن معامله می‌کند، با کد، نام، مشخصات و بیلانس حساب خودش؛ بیلانس نشان می‌دهد چقدر پول نزد او است.',
    // A project deals with its own funders: the list is the project's, the code is numbered per
    // project, and the balance is the balance of this project's account for that funder.
    counter: 'code',
    // A sarafi is a party the office keeps money with, so the record carries everything the office
    // needs to reach it and the account it posts to — nothing is hidden behind another screen.
    fields: [
      text('code', 'کد'),
      text('name', 'نام تمویل‌کننده', true),
      text('contact', 'شخص رابط'),
      text('phone', 'شماره تماس'),
      text('address', 'آدرس'),
      text('identity_no', 'نمبر تذکره / جواز'),
      text('email', 'ایمیل'),
      // «کمیشن (فیصد × ۱۰۰)» از فورم تمویل‌کننده حذف شد: دفتر گفت نیازی به آن ندارد و کسی آن را پر نمی‌کرد.
      // ستونش در جدول می‌ماند تا اسنادِ قبلی مبلغِ ثبت‌شده‌شان را از دست ندهند، ولی هیچ فورمی آن را
      // نمی‌خواند و هیچ ذخیره‌ای بر آن نمی‌نویسد.
      { ...num('commission_rate', 'کمیشن (فیصد × ۱۰۰)', 'rate'), retired: true, frozen: true },
      enabled(),
      ...opening(),
      notes,
    ],
    // The funder is found by its own code, its name, and the details the office typed about it: the
    // person to call, a phone, the licence or address and a note. A clerk with a paper in hand
    // searches by whatever is written on the paper.
    columns: ['code', 'name', 'contact', 'phone', 'active'],
    search: ['code', 'name', 'contact', 'phone', 'identity_no', 'address', 'email', 'notes'],
    /** The listing carries each funder's own standing balance in both currencies. */
    balance: true,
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
      ['sarafi', 'دخل تمویل‌کننده'],
    ],
    'project',
  ),
  title: text('title', 'عنوان'),
  invoice_no: text('invoice_no', 'نمبر بل عواید'),
  delivery: pick(
    'delivery',
    'طرز تسلیمی',
    [
      ['sarafi', 'تحویل به تمویل‌کننده'],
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
  sarafi_id: ref('sarafi_id', 'حساب تمویل‌کننده', 'sarafi'),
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
  pay_month: { key: 'pay_month', label: 'ماه', type: 'month' },
  opening_side: { ...num('opening_side', 'بیلانس اولیه (خارج + / داخل −)'), signed: true },
  days: num('days', 'تعداد روز', 'int'),
  gross: num('gross', 'ناخالص'),
  net: num('net', 'خالص قابل پرداخت'),
};
export const fieldFor = (m: Module, key: string) =>
  m.fields.find((f) => f.key === key) ?? extraFields[key] ?? text(key, key);
