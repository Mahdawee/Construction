import type { Sql } from './db';

/**
 * The two lists a project keeps for itself: its expense categories and its funding accounts
 * (تمویل‌کننده‌گان).
 *
 * Both used to be one workspace-wide list shared by every project. They are the project's own now:
 * a bill is filed under a category of its own project, a receipt names a funder of its own project,
 * and a report of one project never prints a name another project invented. A fresh project opens
 * with the office's default list and one funder so it can record a bill and a receipt straight away
 * — and the office may then rename, add or archive any of them.
 */

/**
 * The categories the office files a bill under — its own twenty-four, in its own order.
 *
 * The order is the office's: the works first, then the site's own daily needs, then the plants and
 * the materials, and the categories the office files a scanned sheet under among them.
 * («معاشات» and «کرایه وسایط» keep their names: a category is the office's own word, not a section.)
 */
export const DEFAULT_CATEGORIES = [
  'پروژه',
  'دفتر',
  'آشپزخانه',
  'ابزار کار',
  'پرزه جات',
  'معاشات',
  'کرایه وسایط',
  'ترمیمات و حفظ و مراقبت',
  'تیل',
  'تیل پرچون',
  'کرش پلانت',
  'کانکریت پلانت',
  'اسفالت پلانت',
  'لابراتوار',
  'مواد ساختمانی',
  'آب ساحه',
  'کمیشن تمویل‌کننده',
  'کاریگر روز مزد',
  'سیم تاو',
  'قالب کار',
  'شرکت مرکز',
  'اضافه خرچه',
  'متفرقه',
  'رئسای پروژه',
];

/** The default funder of a project — the house its receipts are paid through. */
export const DEFAULT_FUNDER = 'صرافی اعتبار';

/**
 * Write the default category list for one project and answer the ids it was given, in order.
 *
 * `names` replaces the list (the scenario office uses its own shorter set); the default is the
 * office's twenty-four. Names already present for the project are left alone, so calling it twice
 * never doubles a list.
 */
export async function seedProjectCategories(
  sql: Sql,
  project: number,
  names: readonly string[] = DEFAULT_CATEGORIES,
): Promise<number[]> {
  await sql.query(
    `INSERT INTO categories(project_id, name)
     SELECT $1, name FROM unnest($2::text[]) WITH ORDINALITY AS t(name, n)
      WHERE NOT EXISTS (
        SELECT 1 FROM categories c
         WHERE c.project_id = $1 AND lower(c.name) = lower(t.name) AND c.archived_at IS NULL
      )
      ORDER BY n`,
    [project, [...names]],
  );
  const rows = await sql.query<{ id: number }>(
    'SELECT id FROM categories WHERE project_id=$1 ORDER BY id',
    [project],
  );
  return rows.map((r) => Number(r.id));
}

/**
 * The default funder of a fresh project, with the project's own `T…` code from its counter.
 *
 * A project whose funder is already named is not given a second one.
 */
export async function seedProjectFunder(sql: Sql, project: number, name = DEFAULT_FUNDER): Promise<number> {
  const [found] = await sql.query<{ id: number }>(
    'SELECT id FROM sarafi WHERE project_id=$1 AND archived_at IS NULL ORDER BY id LIMIT 1',
    [project],
  );
  if (found) return Number(found.id);
  const [seq] = await sql.query<{ value: string }>(
    `INSERT INTO counters(project_id, namespace, value) VALUES($1, 'sarafi', 1)
     ON CONFLICT (project_id, namespace) DO UPDATE SET value = counters.value + 1
     RETURNING value`,
    [project],
  );
  const [row] = await sql.query<{ id: number }>(
    `INSERT INTO sarafi(project_id, name, contact, code, active) VALUES($1, $2, 'دفتر مرکزی', $3, true) RETURNING id`,
    [project, name, `T${seq?.value ?? '1'}`],
  );
  return Number(row.id);
}
