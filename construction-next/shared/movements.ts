/**
 * The kind of document a ledger line came from, in the words the office reads.
 *
 * One table for the whole product: the screens read it through the vocabulary (`tt`), the server
 * prints it in an exported sheet, and the two can no longer drift apart. It used to be written out
 * in five places and no copy was complete.
 */
export const MOVEMENT_LABEL: Record<string, string> = {
  receipt: 'رسید پول',
  expense: 'مصرف',
  advance: 'پیش‌پرداخت',
  revenue: 'عاید تسلیم‌شده',
  payroll: 'معاش',
  exchange: 'تبدیل ارز با تمویل‌کننده',
  credit: 'اجرا / جمع',
  settlement: 'تصفیه‌حساب',
  opening: 'بیلانس اولیه',
};
