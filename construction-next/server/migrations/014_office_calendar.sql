-- Which calendar decides the *days* of a month.
--
-- A month has always been stored as a Gregorian `YYYY-MM` key, and the month field stores the
-- Gregorian month that holds the office's own 1st — «میزان» is filed as `2026-09`. That part is a key
-- and does not change. What was wrong is that the *days* under that key were also read from the
-- Gregorian calendar: in a Jalali office «قوس ۱۴۰۵» (22 Nov – 21 Dec) was shown, marked and billed as
-- 1–30 November, so three weeks of one month were paid as another.
--
-- The calendar that decides days is therefore an office fact, not a reader's display choice: two
-- clerks with different settings must never bill the same month differently. It lives here, on the
-- single company row, and the Settings screen changes it for the whole office.
--
-- It defaults to `gregorian` on purpose. Every figure already stored — every payslip's month, every
-- mark, every report — was built on the Gregorian reading, and a migration that quietly re-read them
-- under another calendar would move money the office has already seen and settled. An office that
-- wants its own months says so, once, in Settings.

ALTER TABLE company
  ADD COLUMN calendar TEXT NOT NULL DEFAULT 'gregorian' CHECK (calendar IN ('jalali', 'gregorian'));

COMMENT ON COLUMN company.calendar IS
  'The calendar that decides the days of a month: jalali (the office month) or gregorian. A stored month key is always the Gregorian month holding the office 1st.';
