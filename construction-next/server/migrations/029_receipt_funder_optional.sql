-- رسید همیشه از تمویل‌کننده است، اما نامِ حسابِ تمویل‌کننده اختیاری می‌شود.
--
-- پیش از این هر رسید یک «منبع» داشت: یا `funder` (که حسابِ تمویل‌کننده را می‌بایست نام ببرد) یا
-- `revenue` (که نوعیتِ عواید را می‌بایست داشته باشد). قید `receipts_source_consistent` همین دو را
-- به هم گره زده بود.
--
-- دفتر آن دو منبع را در فورم به یکی رسانید: «عواید» از فورمِ رسید برداشته شد و هر رسید پولِ
-- تمویل‌کننده است. اما نامِ حسابِ تمویل‌کننده در فورم لازم نیست — رسیدی که تمویل‌کننده‌اش هنوز در
-- فهرست ثبت نشده فقط در حسابِ گیرنده می‌نشیند و هیچ بیلانسِ تمویل‌کننده‌ای را حرکت نمی‌دهد.
-- پس قید تازه فقط نوعیتِ منبع را می‌سنجد، و ردیف‌های کهنهٔ `revenue` (که نوعیتِ عوایدشان را دارند)
-- دست‌نخورده می‌مانند.
--
-- هیچ رقمی بازنویسی نمی‌شود و هیچ ردیفی جابه‌جا نمی‌گردد.

ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_source_consistent;
ALTER TABLE receipts ADD CONSTRAINT receipts_source_consistent CHECK (
    source_kind = 'funder'
    OR (source_kind = 'revenue' AND revenue_kind IS NOT NULL)
);

COMMENT ON COLUMN receipts.sarafi_id IS
  'The funding account a funder receipt came from. Optional: a receipt whose funder is not registered yet only enters the receiver''s account. A revenue receipt saved earlier under the retired source keeps whatever it named and never moves a funder''s balance.';
