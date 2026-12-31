import { type Currency } from './catalog';

export interface FlowTotal {
  project_id: number;
  kind: string;
  currency: Currency;
  total: string;
}
export const financeLines = [
  // The two sources of a receipt, named separately: money a funder paid for the project, and money
  // the project earned itself (a bill/انوایس payment or an internal sale). Their sum is the line
  // below, so the sheet adds up exactly as it reads.
  ['receipt_funder', 'رسیدات از تمویل‌کنندگان'],
  ['receipt_revenue', 'رسیدات از عواید'],
  ['receipt', 'پول حصول‌شده (رسیدات)'],
  ['expense', 'مصارف تأییدشده'],
  ['balance', 'پول باقیماندهٔ پروژه'],
  ['advance_center', 'پرداخت به کهاته از مرکز'],
  ['advance_site', 'پرداخت به کهاته از ساحه'],
  ['advance_internal', 'پرداخت به کهاته از منابع داخلی'],
  ['advance', 'مجموع پیش‌پرداخت‌ها'],
  ['equivalent', 'مبالغ معادل ثبت‌شده در رسید'],
  ['revenue', 'پول تسلیم‌شده به تمویل‌کننده'],
  // Goods taken on credit and wages reckoned from a sheet: cost the project owes, not money it paid.
  // Both sit above the balance and neither is subtracted from it — the cash never moved.
  ['credit', 'اجراأت (قرضِ طرف‌ها)'],
  ['opening', 'بیلانس اولیه (بدهی ثبت‌شده)'],
  ['sarafi', 'بیلانس تمویل‌کننده‌گان'],
] as const;
export function financeReader(rows: FlowTotal[]) {
  const values = new Map<string, bigint>();
  const add = (key: string, n: bigint) => values.set(key, (values.get(key) ?? 0n) + n);
  for (const { project_id, kind, currency, total } of rows) {
    const n = BigInt(total);
    add(`${project_id}:${kind}:${currency}`, n);
    add(`all:${kind}:${currency}`, n);
  }
  return (kind: string, currency: Currency, project?: number) => {
    const sum = (k: string) => values.get(`${project ?? 'all'}:${k}:${currency}`) ?? 0n;
    if (kind === 'balance') return sum('receipt') - sum('expense');
    // Read from the funders' own accounts, never from two document totals: a currency deal moves money
    // on both sides, and only the ledger knows the whole picture.
    if (kind === 'sarafi') return sum('sarafi_balance');
    if (kind === 'advance') return sum('advance_site') + sum('advance_center') + sum('advance_internal');
    return sum(kind);
  };
}
