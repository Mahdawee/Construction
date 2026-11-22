-- Which calendar priced each payslip.
--
-- Attendance is not re-filed by a calendar switch and needs no data migration: a mark is a *day*, and
-- the month a day belongs to is derived from it every time the grid asks. Switching the office calendar
-- therefore changes which month a day is *shown* under, and never rewrites a mark.
--
-- A payslip is the opposite: it is a document filed under a month *key* (`pay_month`), and the number
-- in it was computed from that month's days (`present_days`, `paid_days`, `gross`). Read under another
-- calendar, `2026-11` means a different span of days — so a slip made under one calendar would appear
-- to belong to a month whose days it never counted. The honest record is to stamp each slip with the
-- calendar that priced it and to say so on the page, instead of re-reading old money through new rules
-- or silently re-dating a settled document.
--
-- Slips written before this column existed were priced on the Gregorian month, which is exactly what
-- the default says.

ALTER TABLE payroll
  ADD COLUMN priced_calendar TEXT NOT NULL DEFAULT 'gregorian'
  CHECK (priced_calendar IN ('jalali', 'gregorian'));
