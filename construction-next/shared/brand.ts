/**
 * The product's own name, in one place.
 *
 * Every surface that says «بنیاد» reads it from here or from a placeholder that this file fills:
 * the browser tab, the installed window, the home-screen label, the licence and maintenance tools,
 * the sign-in screen and the printed documents. Changing the name for good means changing
 * `BRAND.name` and running `npm run brand` (which rewrites the files that are written in HTML and
 * therefore cannot import this module); changing it for one office means typing another name in
 * «مشخصات شرکت», which stores it on the company row and overrides this default everywhere the
 * interface can reach.
 *
 * The three forms are separate on purpose. A brand is not a transliteration of itself: an office
 * that calls the product «آریا» in Dari still needs a Latin form (`Arya`) for the tab of an English
 * reader, and Pashto may write it differently again.
 */
export const BRAND = {
  name: { fa: 'بنیاد', ps: 'بنیاد', en: 'Bonyaad' },
  tagline: {
    fa: 'مدیریت مالی پروژه‌های ساختمانی',
    ps: 'د ساختماني پروژو مالي مدیریت',
    en: 'Construction project finance',
  },
} as const;

export type BrandLang = keyof typeof BRAND.name;

/** The longest name the company card accepts: a header, a tab and a printed head must all hold it. */
export const MAX_APP_NAME = 60;

/**
 * A name as the office typed it: trimmed, inner whitespace collapsed, control characters and
 * line breaks dropped. `null` means «use the built-in name», which is what an empty field is.
 *
 * Markup is *not* cleaned here on purpose. A name reaches a tab, a printed head and the home-screen
 * label, so a name that carries `<` or a quote is a mistake to be reported, not to be quietly half-
 * erased — `appNameProblem` names it, and a save refuses it.
 */
export function cleanAppName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

/**
 * What is wrong with a name the office typed, or `null` when it is usable.
 *
 * The same rules the permanent-rename script applies, so a name the form accepts can never be one the
 * build tool refuses: a name is a name and not markup (`< > " ' \``), it is one line, and it fits
 * the header, the tab and the printed head that were shaped around the built-in word. An over-long
 * name is refused rather than silently shortened — a name the office did not type is worse than a save
 * that says no.
 */
export function appNameProblem(value: unknown): 'type' | 'markup' | 'length' | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return 'type';
  // A pasted line break or a stray tab is whitespace, and `cleanAppName` collapses it: the office is
  // not asked to re-type a name because it came from a document. The five characters below are markup,
  // not whitespace, and those are refused.
  if (/[<>"'`]/.test(value)) return 'markup';
  const cleaned = cleanAppName(value);
  if (!cleaned) return null;
  return [...cleaned].length > MAX_APP_NAME ? 'length' : null;
}

/** The name to show: the office's own choice when it has one, otherwise the built-in name. */
export const appName = (lang: string, chosen?: string | null): string =>
  cleanAppName(chosen) ?? BRAND.name[(lang === 'ps' ? 'ps' : lang === 'en' ? 'en' : 'fa') as BrandLang];
