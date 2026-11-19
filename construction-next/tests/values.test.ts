import assert from 'node:assert/strict';
import test from 'node:test';
import { financeReader } from '../shared/finance';
import {
  dateLabel,
  formatFixed,
  inclusiveDays,
  isDate,
  monthRange,
  parseFixed,
  roundDiv,
  today,
} from '../shared/values';

test('fixed-point amounts, Persian/Arabic digits, and symmetric rounding', () => {
  assert.equal(parseFixed('۱۲٬۳۴۵٫۶۷'), 1234567n);
  assert.equal(parseFixed('١٢.٣٤'), 1234n);
  assert.equal(parseFixed('.۰۱۳۵', 4), 135n);
  assert.equal(parseFixed('9999999999999999.99'), 999999999999999999n);
  assert.equal(formatFixed(-999999999999999999n, 2, true), '−9,999,999,999,999,999.99');
  assert.equal(roundDiv(105n, 10n), 11n);
  assert.equal(roundDiv(-105n, 10n), -11n);
  for (const value of ['1,2.30', '0.001', '12345678901234567', '1e8', 'NaN', '-'])
    assert.throws(() => parseFixed(value));
});

test('date-only validation, Kabul date display, and inclusive rental/leave spans', () => {
  assert.equal(isDate('2024-02-29'), true);
  assert.equal(isDate('2025-02-29'), false);
  assert.equal(isDate('2026-11-31'), false);
  assert.equal(monthRange('2024-02').days, 29);
  assert.equal(monthRange('2026-11').end, '2026-11-30');
  assert.equal(inclusiveDays('2024-02-28', '2024-03-01'), 3);
  assert.throws(() => inclusiveDays('2024-03-01', '2024-02-28'));
  assert.match(dateLabel('2026-11-18'), /عقرب/);
  assert.equal(isDate(today()), true);
});

test('financial equations keep equivalent currency, cash balance, and advances separate', () => {
  const read = financeReader([
    { project_id: 1, kind: 'receipt', currency: 'AFN', total: '1200000' },
    { project_id: 1, kind: 'expense', currency: 'AFN', total: '30050' },
    { project_id: 1, kind: 'advance_site', currency: 'AFN', total: '100000' },
    // The sarafi line is read from the sarafi's own account in the ledger, not from two totals.
    { project_id: 1, kind: 'sarafi_balance', currency: 'USD', total: '10500' },
    { project_id: 2, kind: 'receipt', currency: 'AFN', total: '1500' },
  ]);
  assert.equal(read('balance', 'AFN', 1), 1169950n);
  assert.equal(read('balance', 'AFN'), 1171450n);
  assert.equal(read('balance', 'USD'), 0n);
  assert.equal(read('advance', 'AFN', 1), 100000n);
  assert.equal(read('sarafi', 'USD', 1), 10500n);
});
