// The activity log stores stable machine keys (`create`, `login_failed`, `auth`, …). Keeping their
// wording here — shared by the server and the interface — means the log reads correctly in every
// language and the server can also search the words the reader actually sees.

export const AUDIT_ACTIONS = {
  create: { fa: 'ایجاد', ps: 'جوړول', en: 'Create' },
  update: { fa: 'ویرایش', ps: 'سمون', en: 'Update' },
  archive: { fa: 'بایگانی', ps: 'بایګاني', en: 'Archive' },
  login: { fa: 'ورود', ps: 'ننوتل', en: 'Sign in' },
  logout: { fa: 'خروج', ps: 'وتل', en: 'Sign out' },
  login_failed: { fa: 'ورود ناموفق', ps: 'ناکامه ننوتل', en: 'Failed sign-in' },
  review: { fa: 'بررسی مصرف', ps: 'د لګښت کتنه', en: 'Expense review' },
  upsert: { fa: 'ثبت حاضری', ps: 'حاضري ثبت', en: 'Attendance saved' },
  generate: { fa: 'تولید معاش', ps: 'معاش جوړول', en: 'Payroll run' },
  data_reset: { fa: 'پاک‌سازی داده‌های نمونه', ps: 'د نمونې معلومات پاکول', en: 'Sample data reset' },
} as const;

export type AuditAction = keyof typeof AUDIT_ACTIONS;
export type AuditLang = 'fa' | 'ps' | 'en';

/** Entities that are not catalogue modules (the log writes them for sessions and accounts). */
export const AUDIT_ENTITIES = {
  auth: { fa: 'ورود و خروج', ps: 'ننوتل او وتل', en: 'Sessions' },
  users: { fa: 'کاربران', ps: 'کاروونکي', en: 'Users' },
  installation: { fa: 'داده‌های نصب', ps: 'د نصب معلومات', en: 'Installation data' },
} as const;

export type AuditEntity = keyof typeof AUDIT_ENTITIES;

const isKey = <T extends object>(table: T, key: unknown): key is keyof T =>
  typeof key === 'string' && Object.hasOwn(table, key);

export const auditActionLabel = (action: unknown, lang: AuditLang) =>
  isKey(AUDIT_ACTIONS, action) ? AUDIT_ACTIONS[action][lang] : null;

export const auditEntityLabel = (entity: unknown, lang: AuditLang) =>
  isKey(AUDIT_ENTITIES, entity) ? AUDIT_ENTITIES[entity][lang] : null;
