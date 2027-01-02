-- «تصفیه‌حساب»: حسابِ طرف واقعاً تسویه شود، و منبعِ پرداخت انتخاب شود.
--
-- تا امروز برگهٔ تصفیه یک ردیف می‌نوشت: حسابِ طرف بدهکار و حسابِ پروژه بستانکار (به اندازهٔ «پول
-- قابل پرداخت»). نتیجه این بود که بیلانس حسابِ طرف صفر نمی‌شد: طرف تا آن روز اگر ۱۵٬۰۰۰ گرفته بود و
-- طلبش ۸۲٬۰۰۰ بود، برگه ۶۷٬۰۰۰ بدهکارش می‌کرد و بیلانس حسابش ۸۲٬۰۰۰− می‌ماند — عددی که «تسویه شد»
-- را نمی‌رساند.
--
-- حالا هر برگه **دو سند** می‌نویسد و بیلانس حسابِ طرف عیناً صفر می‌شود (برای ماشین‌ری به اندازهٔ
-- باقی‌داریِ روغنیات):
--
--   ۱. **کارکرد دوره (بستانکار)**: حسابِ طرف به اندازهٔ «جملهٔ پول» بستانکار و حسابِ پروژه `PR` به
--      همان اندازه بدهکار می‌شود — همان قاعده‌ای که «اجراأت و جمع» داشت (`credit` قرضِ پروژه به طرف
--      را بالا می‌برد). این پول برای حسابِ تمویل‌کننده حرکتی ندارد.
--   ۲. **رسیدِ تسویه (بدهکار)**: یک **سندِ رسیدِ واقعی** به مبلغِ «پول قابل پرداخت» برای همان حسابِ
--      طرف ثبت می‌شود. با قاعدهٔ یکسانِ برنامه («پولی که از حسابی بیرون می‌رود آن حساب را مثبت
--      می‌کند»):
--        • «پرداخت از حساب تمویل‌کننده» (پیش‌فرض) — حسابِ تمویل‌کننده بستانکار می‌شود و رسید در
--          فهرستِ رسیدات با همان تمویل‌کننده و شرحِ روشن می‌نشیند؛
--        • «پرداخت از حساب پروژه» — حسابِ پروژه `PR` بستانکار می‌شود و نشانیِ حسابی (`sarafi_id`)
--          نمی‌گیرد.
--      اگر «پول قابل پرداخت» صفر یا منفی باشد، رسیدی ساخته نمی‌شود؛ پولِ مازاد در حسابِ طرف می‌ماند.
--
-- این مهاجرت فقط ستون‌های برگه را اضافه می‌کند و هیچ رقمِ ثبت‌شده‌ای را بازنویسی نمی‌کند. برگه‌های
-- پیشین هم همان‌گونه که نوشته شده‌اند می‌مانند (بیلانس‌شان قبلاً یک بار نوشته شده و با «ترمیمِ دفتر»
-- از روی همان ردیفِ کهنه برمی‌گردد)؛ فقط ذخیرهٔ دوبارهٔ هر برگه آن را به قاعدهٔ تازه می‌آورد.

-- ── ۱. منبعِ پرداختِ برگه ────────────────────────────────────────────────────────────────────────
-- `funder` — پول از حسابِ تمویل‌کننده بیرون رفته؛ `project` — از حسابِ خودِ پروژه.
-- پیش‌فرض `funder` است: همان حالتِ عادیِ دفتر.
ALTER TABLE settlement_sheets ADD COLUMN IF NOT EXISTS payment_source TEXT NOT NULL DEFAULT 'funder';
ALTER TABLE settlement_sheets DROP CONSTRAINT IF EXISTS settlement_sheets_payment_source_check;
ALTER TABLE settlement_sheets ADD CONSTRAINT settlement_sheets_payment_source_check
    CHECK (payment_source IN ('funder', 'project'));

-- تمویل‌کننده‌ای که پول از حسابِ او رفته (sarafi.id همان پروژه). در حالتِ `project` خالی است.
ALTER TABLE settlement_sheets ADD COLUMN IF NOT EXISTS funder_id INTEGER REFERENCES sarafi(id);

-- سندی که برگه نوشت: رسیدِ تسویه‌ای که در فهرستِ رسیدات نشسته، و طرفِ دیگرِ بستانکارِ کارکرد.
ALTER TABLE settlement_sheets ADD COLUMN IF NOT EXISTS payment_receipt INTEGER REFERENCES receipts(id) ON DELETE SET NULL;

-- کدام قاعدهٔ حساب‌داری برگه را نوشته است: `1` همان جفتِ تنها (طرف بدهکار / پروژه بستانکار) که تا
-- امروز بود، و `2` قاعدهٔ تازه (بستانکارِ کارکرد + رسیدِ تسویه). برگه‌های کهنه `1` می‌مانند تا
-- «ترمیمِ دفتر» همان چیزی را بازنویسد که در دفترِ دفتردار بود؛ هر بار که برگه دوباره ذخیره شود `2`
-- می‌شود.
ALTER TABLE settlement_sheets ADD COLUMN IF NOT EXISTS posting_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settlement_sheets DROP CONSTRAINT IF EXISTS settlement_sheets_posting_version_check;
ALTER TABLE settlement_sheets ADD CONSTRAINT settlement_sheets_posting_version_check
    CHECK (posting_version IN (1, 2));

COMMENT ON COLUMN settlement_sheets.payment_source IS
  'Where the payable amount of the settlement was paid from: funder (a funding account, the default) or project (the project''s own account).';
COMMENT ON COLUMN settlement_sheets.funder_id IS
  'The funding account (sarafi.id of the same project) that paid the settlement''s receipt; NULL when the project''s own account paid.';
COMMENT ON COLUMN settlement_sheets.posting_version IS
  'Which posting rule wrote the sheet: 1 = the original single pair (party debit / project credit), 2 = the period''s work as a credit plus a real settlement receipt. Legacy rows stay at 1 so a ledger repair reproduces what was written; re-saving a sheet brings it to 2.';
COMMENT ON COLUMN settlement_sheets.payment_receipt IS
  'The real receipt document the sheet created for the payable amount (it sits in «رسیدات پول» and on the party''s statement); NULL when nothing was payable.';

-- ── ۲. سندِ رسیدِ تسویه ──────────────────────────────────────────────────────────────────────────
-- رسیدِ تسویه از خودِ برگه ساخته می‌شود (نه از فورمِ رسید) و با ستونِ `settlement_id` به آن گره
-- می‌خورد: ویرایش یا بایگانیِ برگه همان رسید را بازنویسی یا بایگانی می‌کند، نه رسیدِ دوم.
-- این ستون برای مالکیتِ سند است، نه یک کلیدِ یکتا — پس دو برگهٔ کهنه هر کدام رسیدِ خودشان را دارند.
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS settlement_id INTEGER REFERENCES settlement_sheets(id) ON DELETE SET NULL;

COMMENT ON COLUMN receipts.settlement_id IS
  'The settlement sheet this receipt was created for (the payable amount of a «تصفیه‌حساب»). A settlement receipt is maintained by its sheet: re-saving the sheet rewrites it and archiving the sheet archives it.';
