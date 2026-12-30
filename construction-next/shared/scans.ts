/**
 * What a purchase bill may carry, in one place so the form and the server agree.
 *
 * The browser reads these to say «حداکثر ۸ سند» before a photograph is picked and to refuse a set
 * that would not fit; the server enforces them in `server/scans.ts`. The separate ceiling per bill
 * and per scan is the reason the office can keep a photographed invoice or two without a year of
 * bills turning the backup into a problem.
 */

/** One scan's ceiling: a downscaled photograph or an invoice PDF. */
export const SCAN_MAX_BYTES = 3 * 1024 * 1024;
/** All the scans of one bill together. */
export const SCANS_PER_BILL_BYTES = 10 * 1024 * 1024;
/** How many scans one bill may carry. */
export const SCANS_PER_BILL = 8;
