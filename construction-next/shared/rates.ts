/**
 * «نرخ روز»: the arithmetic of a dollar rate, shared by the form and the server.
 *
 * The book keeps rates as whole ten-thousandths (`70.5000` AFN per dollar is `705000`), the same
 * scale the receipt's own `exchange_rate` column has kept since the first round. Two readings are
 * made from that one number:
 *
 *   * **dollars → afghanis**: afn = usd × rate. Both are money, kept in hundredths, so the product
 *     is dollars in hundredths × rate in ten-thousandths = ten-millionths, and dividing by 100 000
 *     (10⁵) gives afghanis in hundredths, rounded half away from zero — the rounding `roundDiv`
 *     already does everywhere in the book.
 *   * **afghanis → dollars**: usd = afn / rate. Ten-millionths over ten-thousandths gives dollars
 *     in hundredths again, rounded with the same rule.
 *
 * The two are round-trips of each other to the cent. `doubleEntry` is the helper the receipt and
 * exchange forms call while the reader types: whichever box was touched, the other is written from
 * the rate without a second rule.
 */
import { formatFixed, parseFixed, roundDiv } from './values';

/** The rate's own scale: four decimal places, ten-thousandths. */
export const RATE_PLACES = 4;
/** A rate is a dollar price in afghanis; nothing below 1 and nothing above 1 000 000 is real. */
export const RATE_MIN = 1n * 10n ** BigInt(RATE_PLACES);
export const RATE_MAX = 1_000_000n * 10n ** BigInt(RATE_PLACES);

/** A parsed rate, or null when the text is not a positive four-place figure in a sane range. */
export function parseRate(text: unknown): bigint | null {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  try {
    const n = parseFixed(raw, RATE_PLACES);
    return n >= RATE_MIN && n <= RATE_MAX ? n : null;
  } catch {
    return null;
  }
}

/** The rate as text the form boxes hold (up to four places, trailing zeros trimmed). */
export const formatRate = (rate: bigint | number | string | null | undefined) =>
  rate == null || rate === '' ? '' : formatFixed(BigInt(String(rate)), RATE_PLACES);

/**
 * Dollars in hundredths → afghanis in hundredths.
 *
 * `usd` is money at scale 100 (a 15.50 dollar receipt is 1550); the rate is at scale 10 000, so
 * their product is at scale 1 000 000 and is divided back down to 100 by 10 000.
 */
export function dollarsToAfn(usd: bigint, rate: bigint): bigint {
  return roundDiv(usd * rate, 10n ** 4n);
}

/**
 * Afghanis in hundredths → dollars in hundredths.
 *
 * `afn × 10 000 ÷ rate` is dollars at scale 100: the ten-millionths over the rate's ten-thousandths
 * is a hundredth. A rate of zero has no answer, so it returns 0 instead of dividing.
 */
export function afnToDollars(afn: bigint, rate: bigint): bigint {
  return rate > 0n ? roundDiv(afn * 10n ** 4n, rate) : 0n;
}

/** The inverse reading of one rate, for the «برعکس» line: 1 AFN = $0.0142. */
export const inverseRateText = (rate: bigint) =>
  rate > 0n ? formatFixed(roundDiv(10n ** 4n * 10n ** 4n, rate), 4) : '';

/**
 * Which side the reader typed in, and the pair of boxes that follow from it.
 *
 * The receipt form has always carried a single `amount` and `currency` plus an optional
 * `equivalent_amount` in the other currency. The reader may type into either box — the money box
 * (what the receipt is written in) or the equivalent — and the other one is the rate's answer:
 *
 *   * both AFN → typed AFN, USD = AFN ÷ rate;
 *   * both USD → typed USD, AFN = USD × rate.
 *
 * The third case (one box in a currency with no opposite chosen yet) has no rate to read and is
 * left alone, so a half-filled form never invents a number.
 */
export interface TwoWayInput {
  /** The money the receipt (or the deal) is written in. */
  amount: string;
  currency: 'AFN' | 'USD';
  /** The equivalent box and its currency (the other of the two). */
  equivalentAmount: string;
  equivalentCurrency: string;
  /** Which box the reader just typed into: the money box or the equivalent box. */
  touched: 'amount' | 'equivalent';
  /** The rate as text, in the book's own direction (AFN per USD). */
  rate: string;
}

export interface TwoWayResult {
  /** The receipt's own box: the typed text when it was touched, the answer otherwise. */
  amount: string;
  /** The equivalent box: the typed text when it was touched, the answer otherwise. */
  equivalentAmount: string;
}

/**
 * The answer to «what does the other box say?».
 *
 * The typed box is returned as the reader wrote it (the caller keeps cursor focus and formatting);
 * only the *other* box is computed, and only when every input it needs is present.
 */
export function twoWay(input: TwoWayInput): TwoWayResult {
  const { amount, currency, equivalentAmount, equivalentCurrency, touched, rate } = input;
  const unchanged: TwoWayResult = { amount, equivalentAmount };
  const r = parseRate(rate);
  const other: 'AFN' | 'USD' = currency === 'AFN' ? 'USD' : 'AFN';
  if (!r || equivalentCurrency !== other) return unchanged;
  // An emptied box empties its partner: a stale figure left behind the reader's back would be
  // saved as the answer to a box that was cleared.
  if (touched === 'amount' && String(amount ?? '').trim() === '') return { amount, equivalentAmount: '' };
  if (touched === 'equivalent' && String(equivalentAmount ?? '').trim() === '')
    return { amount: '', equivalentAmount };
  try {
    if (touched === 'amount') {
      const typed = parseFixed(amount, 2);
      if (typed <= 0n) return unchanged;
      const answer = currency === 'AFN' ? afnToDollars(typed, r) : dollarsToAfn(typed, r);
      return { amount, equivalentAmount: formatFixed(answer, 2) };
    }
    const typedEquivalent = parseFixed(equivalentAmount, 2);
    if (typedEquivalent <= 0n) return unchanged;
    // The equivalent box is in the *other* currency: convert that back into the receipt's own.
    const own = other === 'AFN' ? afnToDollars(typedEquivalent, r) : dollarsToAfn(typedEquivalent, r);
    return { amount: formatFixed(own, 2), equivalentAmount };
  } catch {
    return unchanged;
  }
}

/** A stored rate's display text and its value, the pair a client row needs. */
export function rateRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    rate_date: String(row.rate_date ?? '').slice(0, 10),
    rate: BigInt(String(row.rate ?? 0)),
    text: formatRate(BigInt(String(row.rate ?? 0))),
  };
}

/** The rate read out of a stored column: a whole integer at scale 10 000. */
export const rateOfColumn = (value: unknown) => {
  const text = String(value ?? '0').trim();
  return /^-?\d+$/.test(text) ? BigInt(text) : 0n;
};
