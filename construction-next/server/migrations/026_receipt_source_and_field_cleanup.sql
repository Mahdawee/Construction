-- منبعِ رسید (تمویل‌کننده یا عواید) و پاک‌سازیِ فیلدهایی که دفتر دیگر نمی‌خواهد.
--
-- این مهاجرت دو کارِ جدا می‌کند و هر دو با «هیچ رقمِ ثبت‌شده بازنویسی نمی‌شود» پیش می‌روند:
--
--   ۱. هر رسید حالا یک **منبع** دارد، چون دفتر دو منبعِ پول به پروژه دارد:
--      • «تمویل‌کننده» — پولی که تمویل‌کننده (صرافی، بانک، شریک) برای پروژه می‌دهد؛ این رسید به
--        حسابِ همان تمویل‌کننده وصل است (`sarafi_id`) و بیلانسِ او را حرکت می‌دهد.
--      • «عواید» — پولی که خودِ پروژه به‌دست می‌آورد: پرداختِ دولت/قراردادی در برابرِ بل عواید
--        (انوایس)، یا عوایدِ داخلی مثل فروشِ بیلر، ریگ و تیلِ باقی‌مانده.
--      این دو در گزارشِ مالی و در فهرست‌ها از هم جدا خوانده می‌شوند.
--
--      برای دادهٔ پیشین: هر رسیدی که `sarafi_id` دارد «تمویل‌کننده» است (پستِ حسابِ تمویل‌کننده
--      همان است که بود)، و هر رسیدی که هیچ تمویل‌کننده‌ای نمی‌نامد «عواید» است — چون هیچ
--      تمویل‌کننده‌ای هم برایش ثبت نشده و بیلانسِ هیچ تمویل‌کننده‌ای را نمی‌باید حرکت بدهد.
--      پس هیچ ردیفی از دفترِ موجود جابه‌جا نمی‌شود.
--
--   ۲. فیلدهایی که دفتر حذف کرد: کدِ پروژه، آدرس کارمند، «نوعیت کرایه/روزانه/وضعیت» ماشین‌ری،
--      و «فروشنده» (نوعیت `V` حساب و `kind='vendor'` در فهرستِ حساب‌های تمویل‌کننده).
--      ستون‌هایی که رقم و تاریخِ اسنادِ کهنه در آن‌ها است باقی می‌مانند (فقط دیگر از فورم خوانده
--      نمی‌شوند) تا سندِ کهنه هنوز خوانده شود؛ تنها چیزی که برمی‌خیزد، قیدهای NOT NULL و CHECK
--      است تا ذخیرهٔ تازه‌ای که آن فیلد را نمی‌فرستد شکسته نشود.
--
--   ۳. فیشِ معاش: یک طرف (یک حساب) در یک ماه بیش از یک فیشِ زنده ندارد — هرچند نوعیتِ فیش
--      (کارمند، ماشین‌ری، موتر کرایه‌ای) عوض شود. و موترِ کرایه‌ای دیگر ساعتی نیست؛ مثلِ کارمند
--      به نسبتِ روزهای حاضر پرداخت می‌شود.

-- ── ۱. منبعِ رسید ────────────────────────────────────────────────────────────────────────────────
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS source_kind TEXT;
UPDATE receipts
   SET source_kind = CASE WHEN sarafi_id IS NULL THEN 'revenue' ELSE 'funder' END
 WHERE source_kind IS NULL;
ALTER TABLE receipts ALTER COLUMN source_kind SET DEFAULT 'funder';
ALTER TABLE receipts ALTER COLUMN source_kind SET NOT NULL;
ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_source_kind_check;
ALTER TABLE receipts ADD CONSTRAINT receipts_source_kind_check
    CHECK (source_kind IN ('funder', 'revenue'));

COMMENT ON COLUMN receipts.source_kind IS
  'Where the money came from: funder (a funding account, linked through sarafi_id) or revenue (the project''s own income: an invoice payment or an internal sale).';

-- نوعیتِ عوایدِ یک رسیدِ عواید: بل عواید (انوایس) یا عواید داخلی (فروشِ بیلر/ریگ/تیل و مانندِ آن).
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS revenue_kind TEXT;
UPDATE receipts SET revenue_kind = 'invoice' WHERE source_kind = 'revenue' AND revenue_kind IS NULL;
ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_revenue_kind_check;
ALTER TABLE receipts ADD CONSTRAINT receipts_revenue_kind_check
    CHECK (revenue_kind IS NULL OR revenue_kind IN ('invoice', 'internal'));

-- نمبرِ بل عواید (انوایس) که پول در برابرِ آن رسیده است — برای رسیدِ عوایدِ قراردادی/دولتی.
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS invoice_no TEXT;

COMMENT ON COLUMN receipts.revenue_kind IS
  'For a revenue receipt: invoice (a payment against a revenue bill / انوایس) or internal (a sale of the project''s own material).';
COMMENT ON COLUMN receipts.invoice_no IS
  'The revenue bill (انوایس) number a revenue receipt was paid against. Optional.';
COMMENT ON COLUMN receipts.sarafi_id IS
  'The funding account a funder receipt came from. Required when source_kind = ''funder''; on a revenue receipt it only says through whose account the money passed and never moves that funder''s balance.';

-- یک رسید یا رسیدِ تمویل‌کننده است و حسابِ تمویل‌کننده را نام می‌برد، یا رسیدِ عواید است و نوعیتش را.
ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_source_consistent;
ALTER TABLE receipts ADD CONSTRAINT receipts_source_consistent CHECK (
    (source_kind = 'funder' AND sarafi_id IS NOT NULL)
    OR (source_kind = 'revenue' AND revenue_kind IS NOT NULL)
);

-- ── ۲. یک طرف، یک ماه، یک فیش ───────────────────────────────────────────────────────────────────
-- شاخصِ `025` فقط (پروژه، نوعیت، حساب، ماه) را یکتا می‌کرد، پس یک موترِ کرایه‌ای می‌توانست در
-- همان ماه هم فیشِ «ماشین‌ری» و هم فیشِ «موتر کرایه‌ای» داشته باشد — دو بار پول برای یک کرایه.
-- شاخصِ تازه نوعیت را از کلید برمی‌دارد. اگر پایگاهِ داده از پیش دو فیشِ زنده برای یک طرف در
-- یک ماه دارد، شاخصِ تازه ساخته نمی‌شود (مهاجرت نباید شکست بخورد) و نگهبانِ سرور همان را ۴۰۹
-- می‌گوید تا دفتر خودش یکی را بایگانی کند.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM payroll
     WHERE archived_at IS NULL AND party_account IS NOT NULL
     GROUP BY project_id, party_account, pay_month
    HAVING COUNT(*) > 1
  ) THEN
    DROP INDEX IF EXISTS payroll_live_month;
    CREATE UNIQUE INDEX IF NOT EXISTS payroll_live_party_month
        ON payroll (project_id, party_account, pay_month)
        WHERE archived_at IS NULL AND party_account IS NOT NULL;
  END IF;
END
$$;

COMMENT ON COLUMN payroll.party_type IS
  'Who the slip pays: employee (a worker''s wage by the days present), machine (a machinery hire by the hours run), or rented_vehicle (a rented truck''s hire, paid per day like an employee from its machinery card''s monthly rate).';

-- ── ۳. ماشین‌ری: نام اختیاری، و حذفِ نوعیت کرایه/نرخ روزانه/وضعیت از کارت ─────────────────────────
-- نامِ ماشین‌ری اختیاری شد (ماشین با نوعش هم شناخته می‌شود؛ برچسب همیشه «نوع · نام» است و اگر یکی
-- خالی باشد همان یکی خوانده می‌شود). «نوعیت کرایه» (روزانه/ماهانه)، «نرخ روزانه» و «وضعیت» از فورم
-- برداشته شدند؛ کرایهٔ ماشین‌ری یک رقمِ ماهانه است (۲۳) و قرارداد کرایهٔ روزمزد خودش را جدا می‌نویسد.
ALTER TABLE machinery ALTER COLUMN name DROP NOT NULL;
ALTER TABLE machinery ALTER COLUMN rental_type DROP NOT NULL;
ALTER TABLE machinery DROP CONSTRAINT IF EXISTS machinery_rental_type_check;
ALTER TABLE machinery ALTER COLUMN status DROP NOT NULL;
ALTER TABLE machinery ALTER COLUMN status SET DEFAULT 'active';
ALTER TABLE machinery DROP CONSTRAINT IF EXISTS machinery_status_check;

COMMENT ON COLUMN machinery.name IS
  'The machinery''s own name. Optional: a machine with only a type is known by its type, and its label is «type · name» with whichever is filled.';
COMMENT ON COLUMN machinery.rental_type IS
  'Retired from the form: the machinery card carries one monthly hire. Old rows keep their value; a contract line keeps its own rental_type.';
COMMENT ON COLUMN machinery.daily_rate IS
  'Retired from the form: the daily rate was a second price for the same hire. Old rows keep their value.';
COMMENT ON COLUMN machinery.status IS
  'Retired from the form: an inactive machine is archived like every other record. Old rows keep their value.';

-- ── ۴. کدِ پروژه برداشته شد؛ آدرسِ کارمند فقط از فورم برداشته شد ───────────────────────────────────
-- کدِ پروژه یک برچسبِ ساخته‌شده بود و به هیچ سند و حسابی وصل نبود؛ ستونش می‌رود.
ALTER TABLE projects DROP COLUMN IF EXISTS code;
COMMENT ON COLUMN employees.address IS
  'Retired from the form. Kept so an address already typed is not lost.';

-- ── ۵. «فروشنده» (V) برداشته شد ──────────────────────────────────────────────────────────────────
-- فهرستِ حساب‌های تمویل‌کننده دیگر «فروشنده» ندارد (فقط تمویل‌کننده است)، و نوعیتِ حسابِ `V` هم
-- از کتابِ حساب‌ها برداشته شد. حساب‌های فروشندهٔ کهنه به «قراردادی» (`C`) می‌روند تا هم حساب و هم
-- تاریخِ دفترشان سر جای خود بماند.
UPDATE kahta SET kind = 'C' WHERE kind = 'V';
ALTER TABLE kahta DROP CONSTRAINT IF EXISTS kahta_kind_check;
ALTER TABLE kahta ADD CONSTRAINT kahta_kind_check
    CHECK (kind IN ('S', 'M', 'P', 'C', 'U', 'X', 'H'));
COMMENT ON COLUMN kahta.kind IS
  'S staff, M machinery, P internal desk, C contractor/supplier, U customer, X funder (تمویل‌کننده), H hire broker. The vendor kind (V) is retired: a supplier is a contractor account.';

UPDATE advances SET party_kind = 'C' WHERE party_kind = 'V';
ALTER TABLE advances DROP CONSTRAINT IF EXISTS advances_party_kind_check;
ALTER TABLE advances ADD CONSTRAINT advances_party_kind_check
    CHECK (party_kind IN ('S', 'M', 'P', 'C', 'U', 'X', 'H'));

UPDATE expenses SET payee_kind = 'C' WHERE payee_kind = 'V';
ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_payee_kind_check;
ALTER TABLE expenses ADD CONSTRAINT expenses_payee_kind_check
    CHECK (payee_kind IN ('S', 'M', 'P', 'C', 'U', 'X', 'H'));
ALTER TABLE expenses ALTER COLUMN payee_kind SET DEFAULT 'C';

UPDATE sarafi SET kind = 'sarafi' WHERE kind IS DISTINCT FROM 'sarafi';
ALTER TABLE sarafi DROP CONSTRAINT IF EXISTS sarafi_kind_check;
ALTER TABLE sarafi ADD CONSTRAINT sarafi_kind_check CHECK (kind = 'sarafi');
COMMENT ON COLUMN sarafi.kind IS
  'Always sarafi (تمویل‌کننده). The vendor kind is retired: suppliers are contractor accounts in kahta.';
