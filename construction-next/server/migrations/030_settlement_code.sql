-- «کد یا نمبر تصفیه‌حساب» — یک شمارهٔ خودکار برای هر برگهٔ تصفیه.
--
-- تا امروز برگه‌های تصفیه فقط با نامِ طرف پیدا می‌شدند. هر چه برگه بیشتر شود، دو طرف با یک نام یا
-- دو تصفیه از یک شخص از هم قابلِ تشخیص نیستند، و منشی برای «تصفیهٔ شمارهٔ ۱۲» باید همهٔ فهرست را
-- بگردد. این مهاجرت ستونِ `code` را به جدول می‌افزاید؛ شماره را سرور در همان تراکنشِ ثبت از
-- شمارندهٔ همان پروژه می‌گیرد (مثلِ `doc_no` بقیهٔ اسناد)، پس در فهرست و جست‌وجو هم می‌آید.
--
-- برگه‌های کهنه هم شماره می‌گیرند: هر پروژه از ۱ شروع می‌کند و به ترتیبِ شناسه می‌شمارد تا هیچ
-- برگه‌ای بی‌شماره نماند — و شمارندهٔ هر پروژه بالای آخرین شمارهٔ همان پروژه شروع می‌کند.
-- هیچ رقم یا نامی بازنویسی نمی‌شود.

ALTER TABLE settlement_sheets ADD COLUMN IF NOT EXISTS code VARCHAR(40);

-- شماره‌گذاریِ برگه‌های پیشین، هر پروژه به ترتیبِ id خودش.
WITH numbered AS (
    SELECT id, project_id,
           ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY id) AS n
      FROM settlement_sheets
     WHERE code IS NULL
)
UPDATE settlement_sheets s
   SET code = n.n::text
  FROM numbered n
 WHERE s.id = n.id;

-- شمارنده‌ها بالای آخرین شمارهٔ هر پروژه: برگهٔ بعدی همان جا ادامه می‌دهد.
INSERT INTO counters(project_id, namespace, value)
SELECT project_id, 'settlement_sheets', MAX(CAST(code AS BIGINT))
  FROM settlement_sheets
 WHERE code ~ '^[0-9]{1,15}$'
 GROUP BY project_id
ON CONFLICT (project_id, namespace)
DO UPDATE SET value = GREATEST(counters.value, EXCLUDED.value);

CREATE UNIQUE INDEX IF NOT EXISTS settlement_sheets_code
    ON settlement_sheets (project_id, code) WHERE code IS NOT NULL AND archived_at IS NULL;

CREATE INDEX IF NOT EXISTS settlement_sheets_code_search
    ON settlement_sheets (project_id, code) WHERE archived_at IS NULL;

COMMENT ON COLUMN settlement_sheets.code IS
  'Auto number of the settlement sheet, «کد یا نمبر تصفیه‌حساب», minted from the project''s own counter (namespace `settlement_sheets`) on insert. Shown in the list, searched by the list''s search box and printed with the sheet.';
