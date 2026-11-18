import { useEffect, useState } from 'react';
import { Archive, Check, Eye, LockKeyhole, Pencil, Plus, Save, UserRound } from 'lucide-react';
import { modules, roles } from '../shared/catalog';
import { api, message, query, useDebounce, useRemote, type PageRows, type Row, type Session } from './api';
import { Badge, Dialog, Empty, ErrorBox, Loading, PageTitle, Pager, SearchBox, dateNode } from './ui';

function UserForm({
  session,
  row,
  onClose,
  onSave,
}: {
  session: Session;
  row: Row | null;
  onClose: () => void;
  onSave: () => void;
}) {
  const [data, set] = useState<Row>(
      row ?? { name: '', username: '', role: 'viewer', active: true, projects: [] },
    ),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [find, setFind] = useState('');
  const value = (k: string, v: unknown) => set((d) => ({ ...d, [k]: v }));
  const self = row?.id === session.user?.id;
  return (
    <Dialog
      title={row ? 'ویرایش کاربر' : 'کاربر جدید'}
      hint="نقش و پروژه‌های قابل دسترسی را مشخص کنید."
      onClose={onClose}
      wide
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await api(`/api/users${row ? '/' + row.id : ''}`, row ? 'PATCH' : 'POST', data);
            onSave();
          } catch (e) {
            setError(message(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="dialog-body stack">
          {error && <ErrorBox text={error} />}
          <div className="form-grid">
            <label>
              نام کامل
              <input required value={data.name ?? ''} onChange={(e) => value('name', e.target.value)} />
            </label>
            <label>
              نام کاربری
              <input
                required
                minLength={3}
                dir="ltr"
                value={data.username ?? ''}
                onChange={(e) => value('username', e.target.value)}
                disabled={Boolean(self && session.demo)}
              />
            </label>
            <label>
              ایمیل
              <input
                dir="ltr"
                type="email"
                value={data.email ?? ''}
                onChange={(e) => value('email', e.target.value)}
              />
            </label>
            <label>
              شماره تماس
              <input dir="ltr" value={data.phone ?? ''} onChange={(e) => value('phone', e.target.value)} />
            </label>
            <label>
              نقش
              <select value={data.role} onChange={(e) => value('role', e.target.value)} disabled={self}>
                {roles.map(([r, l]) => (
                  <option key={r} value={r}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              رمز عبور {row ? '(برای تغییر)' : ''}
              <input
                type="password"
                dir="ltr"
                autoComplete="new-password"
                minLength={12}
                required={!row}
                value={data.password ?? ''}
                onChange={(e) => value('password', e.target.value)}
              />
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={data.active}
                onChange={(e) => value('active', e.target.checked)}
                disabled={self}
              />{' '}
              حساب فعال
            </label>
          </div>
          {data.role !== 'super_admin' && (
            <div className="embedded-panel">
              <h3>اختصاص پروژه‌ها</h3>
              <SearchBox label="جست‌وجوی نام پروژه" value={find} onChange={setFind} />
              <div className="check-list">
                {session.projects
                  .filter((p) => p.name.includes(find))
                  .map((p) => (
                    <label className="check-line" key={p.id}>
                      <input
                        type="checkbox"
                        checked={data.projects.includes(p.id)}
                        onChange={(e) =>
                          value(
                            'projects',
                            e.target.checked
                              ? [...data.projects, p.id]
                              : data.projects.filter((id: number) => id !== p.id),
                          )
                        }
                      />
                      {p.name}
                    </label>
                  ))}
                {!session.projects.length && <small>هنوز پروژه‌ای ایجاد نشده است.</small>}
              </div>
            </div>
          )}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            انصراف
          </button>
          <button className="btn primary" disabled={busy}>
            <Save size={17} /> ذخیرهٔ کاربر
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export function Users({ session, onReload }: { session: Session; onReload: () => Promise<void> }) {
  const [find, setFind] = useState(''),
    [cursor, setCursor] = useState<(number | string | null)[]>([null]),
    [rev, setRev] = useState(0),
    [edit, setEdit] = useState<Row | null | undefined>(),
    [archive, setArchive] = useState<Row | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const needle = useDebounce(find),
    admin = session.user?.role === 'super_admin';
  useEffect(() => setCursor([null]), [needle]);
  const r = useRemote<PageRows>(
    admin ? '/api/users' + query({ q: needle, before: cursor.at(-1) }) : null,
    rev,
  );
  if (!admin)
    return (
      <main className="page">
        <ErrorBox text="دسترسی مدیریت کاربران ندارید." />
      </main>
    );
  return (
    <main className="page">
      <PageTitle
        overline="مدیریت سیستم"
        title="کاربران"
        detail="ایجاد حساب، مدیریت نقش‌ها و تعیین دسترسی به پروژه‌های شرکت."
        actions={
          <button className="btn primary" onClick={() => setEdit(null)}>
            <Plus size={18} /> کاربر جدید
          </button>
        }
      />
      {error && !archive && <ErrorBox text={error} />}
      <div className="panel listing">
        <div className="tool-row">
          <SearchBox value={find} onChange={setFind} />
        </div>
        {r.loading ? (
          <Loading />
        ) : r.error ? (
          <ErrorBox text={r.error} />
        ) : r.data?.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>نام</th>
                    <th>نام کاربری</th>
                    <th>نقش</th>
                    <th>پروژه‌های مجاز</th>
                    <th>وضعیت</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.rows.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.name}</strong>
                      </td>
                      <td>
                        <bdi>{u.username}</bdi>
                      </td>
                      <td>{roles.find(([k]) => k === u.role)?.[1]}</td>
                      <td>
                        {u.role === 'super_admin' ? 'همه' : u.projects.length.toLocaleString('fa-AF')}
                      </td>
                      <td>
                        <Badge value={u.active} label={u.active ? 'فعال' : 'غیرفعال'} />
                      </td>
                      <td>
                        <div className="row-actions">
                          <button className="icon-btn" aria-label="ویرایش کاربر" onClick={() => setEdit(u)}>
                            <Pencil size={16} />
                          </button>
                          {u.id !== session.user?.id && (
                            <button
                              className="icon-btn"
                              aria-label="بایگانی کاربر"
                              onClick={() => {
                                setError('');
                                setArchive(u);
                              }}
                            >
                              <Archive size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager
              page={cursor.length - 1}
              hasMore={!!r.data.next}
              count={r.data.rows.length}
              previous={() => setCursor((a) => a.slice(0, -1))}
              next={() => setCursor((a) => [...a, r.data!.next])}
            />
          </>
        ) : (
          <Empty />
        )}
      </div>
      {edit !== undefined && (
        <UserForm
          session={session}
          row={edit}
          onClose={() => setEdit(undefined)}
          onSave={() => {
            setEdit(undefined);
            setRev((v) => v + 1);
            void onReload().catch((e) => setError(message(e)));
          }}
        />
      )}
      {archive && (
        <Dialog
          title="بایگانی کاربر"
          hint="دسترسی و نشست‌های فعلی کاربر لغو می‌شوند؛ سوابق فعالیت باقی می‌مانند."
          onClose={() => setArchive(null)}
        >
          <div className="dialog-body">
            {error && <ErrorBox text={error} />}
            <p>{archive.name} را بایگانی می‌کنید؟</p>
          </div>
          <div className="dialog-foot">
            <button
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api(`/api/users/${archive.id}`, 'DELETE', { version: archive.version });
                  setArchive(null);
                  setRev((v) => v + 1);
                } catch (e) {
                  setError(message(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              بایگانی کاربر
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
export function Audit({ session }: { session: Session }) {
  const [find, setFind] = useState(''),
    [cursor, setCursor] = useState<(number | string | null)[]>([null]),
    [modal, setModal] = useState<Row | null>(null);
  const needle = useDebounce(find),
    allowed = session.user?.role === 'super_admin';
  useEffect(() => setCursor([null]), [needle]);
  const r = useRemote<PageRows>(
    allowed ? '/api/audit' + query({ q: needle, before: cursor.at(-1) }) : null,
  );
  if (!allowed)
    return (
      <main className="page">
        <ErrorBox text="دسترسی مشاهدهٔ فعالیت‌ها ندارید." />
      </main>
    );
  return (
    <main className="page">
      <PageTitle
        overline="مدیریت سیستم"
        title="ثبت فعالیت‌ها"
        detail="سابقهٔ تغییر سند، تأیید، حضور و عملیات کاربران."
      />
      <div className="panel listing">
        <div className="tool-row">
          <SearchBox value={find} onChange={setFind} label="نام کاربر یا نام ماژول…" />
        </div>
        {r.loading ? (
          <Loading />
        ) : r.error ? (
          <ErrorBox text={r.error} />
        ) : r.data?.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>زمان</th>
                    <th>کاربر</th>
                    <th>عملیات</th>
                    <th>بخش</th>
                    <th>شناسهٔ رکورد</th>
                    <th>جزئیات</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.rows.map((a) => (
                    <tr key={a.id}>
                      <td>
                        {dateNode(a.created_at)}{' '}
                        <bdi>
                          {new Date(a.created_at).toLocaleTimeString('fa-AF', {
                            timeZone: 'Asia/Kabul',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </bdi>
                      </td>
                      <td>{a.actor || '—'}</td>
                      <td>
                        <Badge value="audit" label={a.action_label} />
                      </td>
                      <td>{modules[a.entity]?.title ?? a.entity}</td>
                      <td className="number">{a.record_id ?? '—'}</td>
                      <td>
                        <button className="icon-btn" aria-label="جزئیات تغییر" onClick={() => setModal(a)}>
                          <Eye size={17} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager
              page={cursor.length - 1}
              count={r.data.rows.length}
              hasMore={!!r.data.next}
              previous={() => setCursor((a) => a.slice(0, -1))}
              next={() => setCursor((a) => [...a, r.data!.next])}
            />
          </>
        ) : (
          <Empty />
        )}
      </div>
      {modal && (
        <Dialog title="جزئیات فعالیت" onClose={() => setModal(null)} wide>
          <div className="dialog-body form-grid">
            {[
              ['پیش از تغییر', modal.before_data],
              ['پس از تغییر', modal.after_data],
            ].map(([name, value]) => (
              <div key={name}>
                <h3>{name}</h3>
                <pre dir="ltr">{JSON.stringify(value, null, 2)}</pre>
              </div>
            ))}
          </div>
        </Dialog>
      )}
    </main>
  );
}
export function Profile({ session, onReload }: { session: Session; onReload: () => Promise<void> }) {
  const user = session.user!;
  const [d, set] = useState<Row>({ name: user.name, email: user.email, phone: user.phone }),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false);
  const update = (key: string, v: string) => set((d) => ({ ...d, [key]: v }));
  return (
    <main className="page">
      <PageTitle
        overline="حساب کاربری"
        title="مشخصات من"
        detail="اطلاعات شخصی و رمز عبور حساب خود را مدیریت کنید."
      />
      <section className="panel pad profile-panel">
        <div className="panel-title">
          <span className="panel-icon">
            <UserRound size={20} />
          </span>
          <div>
            <h3>{user.name}</h3>
            <p>
              {roles.find(([k]) => k === user.role)?.[1]} · <bdi>{user.username}</bdi>
            </p>
          </div>
        </div>
        {error && <ErrorBox text={error} />}
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            setSaved(false);
            setBusy(true);
            try {
              const result = await api('/api/profile', 'PATCH', d);
              set({ ...result.user, password: '', currentPassword: '' });
              setSaved(true);
              if (result.passwordChanged) sessionStorage.setItem('bonyaad_demo_exit', '1');
              await onReload();
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="form-grid">
            <label>
              نام کامل
              <input required value={d.name ?? ''} onChange={(e) => update('name', e.target.value)} />
            </label>
            <label>
              ایمیل
              <input
                type="email"
                dir="ltr"
                value={d.email ?? ''}
                onChange={(e) => update('email', e.target.value)}
              />
            </label>
            <label>
              شماره تماس
              <input dir="ltr" value={d.phone ?? ''} onChange={(e) => update('phone', e.target.value)} />
            </label>
          </div>
          <div className="embedded-panel">
            <div className="panel-title">
              <LockKeyhole size={18} /> تغییر رمز عبور
            </div>
            <div className="form-grid">
              <label>
                رمز فعلی
                <input
                  dir="ltr"
                  autoComplete="current-password"
                  type="password"
                  required={!!d.password}
                  value={d.currentPassword ?? ''}
                  onChange={(e) => update('currentPassword', e.target.value)}
                />
              </label>
              <label>
                رمز جدید
                <input
                  dir="ltr"
                  autoComplete="new-password"
                  type="password"
                  minLength={12}
                  value={d.password ?? ''}
                  onChange={(e) => update('password', e.target.value)}
                />
              </label>
            </div>
          </div>
          <div className="row-actions">
            <button className="btn primary" disabled={busy}>
              <Save size={17} /> ذخیرهٔ مشخصات
            </button>
            {saved && (
              <div className="good">
                <Check size={18} /> ذخیره شد
              </div>
            )}
          </div>
        </form>
      </section>
    </main>
  );
}
