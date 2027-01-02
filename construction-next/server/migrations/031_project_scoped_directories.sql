-- «کتگوری‌های مصرف» و «حساب‌های تمویل‌کننده‌گان» از این پس مالِ هر پروژه‌اند، و بنرِ داشبورد.
--
-- 1. کتگوری مصرف: هر پروژه فهرست کتگوری‌های خودش را دارد.
--
--    تا امروز کتگوری‌ها یک فهرستِ سراسری برای همهٔ پروژه‌ها بود و نامِ کتگوری در کل سیستم باید
--    بی‌همتا می‌بود؛ دو پروژه نمی‌توانستند کتگوری هم‌نام داشته باشند و راپورِ یک پروژه نام‌هایی را
--    می‌دید که فقط پروژهٔ دیگر ساخته بود. این مهاجرت ستونِ `project_id` را می‌افزاید، نامِ
--    یکتایِ سراسری را برمی‌دارد و یکتایی را برای هر پروژه جدا می‌کند.
--
--    کتگوری‌هایی که سندها به آن‌ها اشاره دارند دست‌نخورده نمی‌مانند: هر کتگوری برای نخستین پروژه‌ای
--    که از آن استفاده کرده همان ردیف را نگه می‌دارد و برای هر پروژهٔ دیگر یک کپیِ جدا با همان نام
--    ساخته می‌شود و سندهای همان پروژه به کپیِ خودش اشاره می‌کنند. پس هیچ سندی بی‌کتگوری نمی‌شود و
--    هیچ پروژه‌ای کتگوریِ پروژهٔ دیگر را در فهرست خود نمی‌بیند.
ALTER TABLE categories ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id);
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_name_key;

-- پروژه‌ای که ردیفِ اصلی به آن می‌رسد: نخستین پروژه‌ای که از این کتگوری استفاده کرده است.
CREATE TEMP TABLE categories_claims ON COMMIT DROP AS
SELECT cat, MIN(project_id) AS owner
  FROM (
    SELECT category_id AS cat, project_id FROM expenses WHERE category_id IS NOT NULL
    UNION
    SELECT category_id AS cat, project_id FROM credits WHERE category_id IS NOT NULL
  ) used
 GROUP BY cat;

UPDATE categories c
   SET project_id = cl.owner
  FROM categories_claims cl
 WHERE c.id = cl.cat;

-- برای هر پروژهٔ دیگر یک کپی از همان کتگوری، با شناسه‌ای تازه از شمارندهٔ خودِ جدول.
CREATE TEMP TABLE categories_clone ON COMMIT DROP AS
SELECT used.cat AS old_id,
       used.project_id,
       nextval(pg_get_serial_sequence('categories', 'id')) AS new_id
  FROM (
    SELECT DISTINCT category_id AS cat, project_id FROM expenses WHERE category_id IS NOT NULL
    UNION
    SELECT DISTINCT category_id AS cat, project_id FROM credits WHERE category_id IS NOT NULL
  ) used
 WHERE used.project_id IS DISTINCT FROM (
         SELECT owner FROM categories_claims c WHERE c.cat = used.cat
       );

INSERT INTO categories(id, name, project_id, version, created_at, updated_at, archived_at)
SELECT cl.new_id, c.name, cl.project_id, c.version, c.created_at, c.updated_at, c.archived_at
  FROM categories_clone cl
  JOIN categories c ON c.id = cl.old_id;

UPDATE expenses e
   SET category_id = cl.new_id
  FROM categories_clone cl
 WHERE e.category_id = cl.old_id AND e.project_id = cl.project_id;

UPDATE credits cr
   SET category_id = cl.new_id
  FROM categories_clone cl
 WHERE cr.category_id = cl.old_id AND cr.project_id = cl.project_id;

-- کتگوری‌هایی که هیچ سندی به آن‌ها اشاره نکرده (فهرستِ پیش‌فرضِ نصب) در هر پروژه یک نسخه می‌گیرند تا
-- هر پروژه همان فهرستی را داشته باشد که تا امروز در فرمِ مصرف می‌دید. ردیف‌های بی‌پروژه پس از آن
-- حذف می‌شوند: «بی‌پروژه» دیگر معنایی ندارد.
INSERT INTO categories(name, project_id)
SELECT c.name, p.id
  FROM categories c
 CROSS JOIN projects p
 WHERE c.project_id IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM categories x
      WHERE x.project_id = p.id AND lower(x.name) = lower(c.name) AND x.archived_at IS NULL
   );

DELETE FROM categories WHERE project_id IS NULL;

ALTER TABLE categories ALTER COLUMN project_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS categories_project_name
    ON categories (project_id, lower(name)) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS categories_browse
    ON categories (project_id, id DESC) WHERE archived_at IS NULL;

COMMENT ON COLUMN categories.project_id IS
  'The project that owns this expense category. Each project keeps its own list; two projects may share a name.';

-- 2. حساب تمویل‌کننده: هر پروژه با تمویل‌کننده‌گان خودش معامله می‌کند.
--
--    همان کاری که با کتگوری شد: ستونِ `project_id` افزوده می‌شود، ردیفی که رسیدها/عواید/حواله‌ها/
--    معامله‌ها/حساب‌های کهاته به آن اشاره دارند برای نخستین پروژه‌ای که از آن استفاده کرده می‌ماند و
--    برای بقیهٔ پروژه‌ها کپی می‌شود. ردیف‌های بی‌استفاده (که هیچ سندی و هیچ حسابی به آن‌ها اشاره ندارد)
--    در هر پروژه یک نسخه می‌گیرند تا نصب تازه هم فهرست خالی نبینند و سپس حذف می‌شوند.
ALTER TABLE sarafi ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id);

CREATE TEMP TABLE sarafi_claims ON COMMIT DROP AS
SELECT s AS id, MIN(project_id) AS owner
  FROM (
    SELECT sarafi_id AS s, project_id FROM receipts WHERE sarafi_id IS NOT NULL
    UNION
    SELECT sarafi_id AS s, project_id FROM revenue WHERE sarafi_id IS NOT NULL
    UNION
    SELECT sarafi_id AS s, project_id FROM exchange WHERE sarafi_id IS NOT NULL
    UNION
    SELECT owner_id AS s, project_id FROM kahta WHERE owner_type = 'sarafi' AND owner_id IS NOT NULL
    UNION
    SELECT sarafi_id AS s, id AS project_id FROM projects WHERE sarafi_id IS NOT NULL
  ) used
 GROUP BY s;

UPDATE sarafi f
   SET project_id = cl.owner
  FROM sarafi_claims cl
 WHERE f.id = cl.id;

CREATE TEMP TABLE sarafi_clone ON COMMIT DROP AS
SELECT used.s AS old_id,
       used.project_id,
       nextval(pg_get_serial_sequence('sarafi', 'id')) AS new_id
  FROM (
    SELECT DISTINCT sarafi_id AS s, project_id FROM receipts WHERE sarafi_id IS NOT NULL
    UNION
    SELECT DISTINCT sarafi_id AS s, project_id FROM revenue WHERE sarafi_id IS NOT NULL
    UNION
    SELECT DISTINCT sarafi_id AS s, project_id FROM exchange WHERE sarafi_id IS NOT NULL
    UNION
    SELECT DISTINCT owner_id AS s, project_id FROM kahta
     WHERE owner_type = 'sarafi' AND owner_id IS NOT NULL
    UNION
    SELECT DISTINCT sarafi_id AS s, id AS project_id FROM projects WHERE sarafi_id IS NOT NULL
  ) used
 WHERE used.project_id IS DISTINCT FROM (
         SELECT owner FROM sarafi_claims c WHERE c.id = used.s
       );

INSERT INTO sarafi(id, name, contact, phone, notes, kind, code, active,
                   address, identity_no, email, opening_afn, opening_usd, opening_side,
                   commission_rate, project_id, version, created_at, updated_at, archived_at)
SELECT cl.new_id, s.name, s.contact, s.phone, s.notes, s.kind, s.code, s.active,
       s.address, s.identity_no, s.email, s.opening_afn, s.opening_usd, s.opening_side,
       s.commission_rate, cl.project_id, s.version, s.created_at, s.updated_at, s.archived_at
  FROM sarafi_clone cl
  JOIN sarafi s ON s.id = cl.old_id;

UPDATE receipts r
   SET sarafi_id = cl.new_id
  FROM sarafi_clone cl
 WHERE r.sarafi_id = cl.old_id AND r.project_id = cl.project_id;

UPDATE revenue r
   SET sarafi_id = cl.new_id
  FROM sarafi_clone cl
 WHERE r.sarafi_id = cl.old_id AND r.project_id = cl.project_id;

UPDATE exchange x
   SET sarafi_id = cl.new_id
  FROM sarafi_clone cl
 WHERE x.sarafi_id = cl.old_id AND x.project_id = cl.project_id;

UPDATE kahta k
   SET owner_id = cl.new_id
  FROM sarafi_clone cl
 WHERE k.owner_type = 'sarafi' AND k.owner_id = cl.old_id AND k.project_id = cl.project_id;

-- «حساب تمویل‌کننده» از فورم پروژه ها بازنشسته شده بود ولی ستونش مانده؛ به نسخهٔ همان پروژهاش
-- اشاره می‌کند تا هیچ پروژه‌ای نامِ تمویل‌کنندهٔ پروژهٔ دیگر را نشان ندهد.
UPDATE projects p
   SET sarafi_id = cl.new_id
  FROM sarafi_clone cl
 WHERE p.sarafi_id = cl.old_id AND p.id = cl.project_id;

-- تمویل‌کننده‌هایی که هیچ سندی به آن‌ها نرسیده: هر پروژه یک نسخه می‌گیرد (با همان کد، چون کد فقط
-- درون یک پروژه یکتاست).
INSERT INTO sarafi(name, contact, phone, notes, kind, code, active,
                   address, identity_no, email, opening_afn, opening_usd, opening_side,
                   commission_rate, project_id)
SELECT s.name, s.contact, s.phone, s.notes, s.kind, s.code, s.active,
       s.address, s.identity_no, s.email, s.opening_afn, s.opening_usd, s.opening_side,
       s.commission_rate, p.id
  FROM sarafi s
 CROSS JOIN projects p
 WHERE s.project_id IS NULL;

DELETE FROM sarafi WHERE project_id IS NULL;

ALTER TABLE sarafi ALTER COLUMN project_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS sarafi_project_code
    ON sarafi (project_id, code) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS sarafi_browse
    ON sarafi (project_id, id DESC) WHERE archived_at IS NULL;

-- کدِ تمویل‌کننده دیگر در یک شمارندهٔ سراسری نیست: هر پروژه شمارندهٔ خودش را دارد (namespace
-- `sarafi`)، مثلِ `doc_no` بقیهٔ اسناد. شمارندهٔ هر پروژه بالای آخرین شمارهٔ همان پروژه می‌نشیند.
INSERT INTO counters(project_id, namespace, value)
SELECT project_id, 'sarafi', MAX(substring(code FROM '^[A-Za-z]?([0-9]+)$')::bigint)
  FROM sarafi
 WHERE code ~ '^[A-Za-z]?[0-9]+$'
 GROUP BY project_id
ON CONFLICT (project_id, namespace)
DO UPDATE SET value = GREATEST(counters.value, EXCLUDED.value);

COMMENT ON COLUMN sarafi.project_id IS
  'The project this funding account belongs to. Each project deals with its own funders; receipts, revenue and exchange point at the funder of their own project.';

-- 3. بنرِ داشبورد: تصویری که سرصفحهٔ داشبورد نشان می‌دهد و مدیر کل از داخل برنامه عوض می‌کند.
--
--    در همان جدولِ `company` کنارِ لوگو می‌نشیند و بایت‌هایش در `files` می‌ماند، پس پشتیبان همان
--    پوشهٔ داده همه‌چیز را با خود می‌برد و هیچ فایلی بیرون از آن نمی‌ماند.
ALTER TABLE company ADD COLUMN IF NOT EXISTS banner_id UUID REFERENCES files (id);

COMMENT ON COLUMN company.banner_id IS
  'The dashboard header banner image, uploaded from the company card and served at /api/company/banner.';

-- 4. نام شرکتِ پیش‌فرض: هر نصب تازه با نام دفترِ خودش افتتاح می‌شود.
--
--    فقط ردیفی که هنوز نامِ پیش‌فرضِ قدیمی را دارد عوض می‌شود؛ نامی که دفتر خودش گذاشته دست نمی‌خورد.
UPDATE company
   SET name = 'شرکت خدماتی و لوژستیکی سرک‌سازی و ساختمانی هارون خپلواک'
 WHERE id = 1
   AND name IN ('شرکت ساختمانی', 'شرکت ساختمانی بنیاد');

-- 5. کمیشن تمویل‌کننده از فورم تمویل‌کننده‌گان حذف شد؛ ستونش می‌ماند تا مبلغِ ثبت‌شدهٔ اسنادِ قبلی
--    از دست نرود، ولی هیچ فورمی آن را نمی‌خواند و هیچ ذخیره‌ای آن را بازنویسی نمی‌کند.
COMMENT ON COLUMN sarafi.commission_rate IS
  'Retired from the funder form: kept for rows saved earlier, never written by a save.';
