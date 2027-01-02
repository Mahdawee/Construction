-- «ساحه / مرکز» روی رسیدِ پول.
--
-- دفتر پولِ هر طرف را در تصفیه‌حساب به دو نیم می‌خواند: آن‌چه از ساحه رسیده و آن‌چه از مرکز. برای
-- مصرف (`expenses.pay_side`)، پیش‌پرداخت (`advances.source`) و اجراآت (`credits.side`) این نیم از
-- پیش ستون داشت؛ رسید هیچ ستونی نداشت و همهٔ رسیدها بی‌صدا «ساحه» شمرده می‌شدند. این مهاجرت همان
-- ستون را به رسید می‌دهد تا منشی خودش بگوید پول کجا رسیده است.
--
-- رقمِ ثبت‌شده‌ای بازنویسی نمی‌شود: پیش‌فرض `site` همان چیزی است که پیش از این خوانده می‌شد.

ALTER TABLE receipts ADD COLUMN IF NOT EXISTS side TEXT;
UPDATE receipts SET side = 'site' WHERE side IS NULL;
ALTER TABLE receipts ALTER COLUMN side SET DEFAULT 'site';
ALTER TABLE receipts ALTER COLUMN side SET NOT NULL;
ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_side_check;
ALTER TABLE receipts ADD CONSTRAINT receipts_side_check CHECK (side IN ('site', 'center'));

COMMENT ON COLUMN receipts.side IS
  'Where the money was received: site (ساحه) or center (مرکز). The settlement sheet splits what a party took into these two halves.';
