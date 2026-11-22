-- The hire of a machine on a contract follows the machine's own attendance.
--
-- A daily-rate machine is hired for the days the office marked it *working*; a machine that sat idle,
-- was in repair or was on holiday is not hired for that day, which is how a hire is settled everywhere:
-- «روزهای کارکرد»، not «روزهای تقویم». The contract used to bill the whole calendar range between the
-- start and end dates and the attendance grid had no say at all — the one screen that recorded whether
-- the machine worked was the one screen the money ignored.
--
-- Every line now keeps its reckoning, so the number in the contract, the number on its statement and
-- the number in the export can never disagree, and an older line whose money was built on the calendar
-- range still says so (`calendar`) instead of being silently re-priced.

ALTER TABLE contract_machines
  ADD COLUMN work_days INTEGER CHECK (work_days >= 0),
  ADD COLUMN idle_days INTEGER CHECK (idle_days >= 0),
  ADD COLUMN basis TEXT NOT NULL DEFAULT 'calendar' CHECK (basis IN ('attendance', 'calendar'));

-- Nothing is rewritten here. A line saved before this migration was billed on the calendar range, and
-- `basis='calendar'` says exactly that; the next save of the contract records the days from the
-- attendance grid. Re-pricing old contracts inside a migration would change money the office has
-- already seen and settled.
