import { useEffect, useState } from 'react';
import { Archive, Check, Eye, LockKeyhole, Pencil, Plus, Save, UserRound } from 'lucide-react';
import { modules, roles } from '../shared/catalog';
import { api, message, query, useDebounce, useRemote, type PageRows, type Row, type Session } from './api';
import { Badge, Dialog, Empty, ErrorBox, Loading, PageTitle, Pager, SearchBox, dateNode } from './ui';
import { useI18n, type Key, type Lang, type Translate } from './i18n';
import { auditActionLabel, auditEntityLabel, type AuditEntity } from '../shared/audit';

// The activity log stores stable machine keys (`create`, `login_failed`, `auth`, …); the wording
// comes from the shared table and the server's Dari label is only a fallback for a key this build
// does not know yet.
function auditEntity(t: Translate, tt: (dari: string) => string, lang: Lang, entity: unknown) {
  const special = auditEntityLabel(entity, lang);
  if (special) return t(`audit.entity.${entity as AuditEntity}` as Key);
  const name = typeof entity === 'string' ? entity : '';
  const title = Object.hasOwn(modules, name) ? modules[name].title : '';
  return title ? tt(title) : name || '—';
}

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
  const { t } = useI18n();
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
      title={row ? t('admin.editUser') : t('admin.newUser')}
      hint={t('admin.roleHint')}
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
              {t('admin.fullName')}
              <input required value={data.name ?? ''} onChange={(e) => value('name', e.target.value)} />
            </label>
            <label>
              {t('admin.username')}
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
              {t('admin.email')}
              <input
                dir="ltr"
                type="email"
                value={data.email ?? ''}
                onChange={(e) => value('email', e.target.value)}
              />
            </label>
            <label>
              {t('admin.phone')}
              <input dir="ltr" value={data.phone ?? ''} onChange={(e) => value('phone', e.target.value)} />
            </label>
            <label>
              {t('admin.role')}
              <select value={data.role} onChange={(e) => value('role', e.target.value)} disabled={self}>
                {roles.map(([r, l]) => (
                  <option key={r} value={r}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('admin.password')} {row ? t('admin.passwordKeep') : ''}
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
              {t('admin.activeAccount')}
            </label>
          </div>
          {data.role !== 'super_admin' && (
            <div className="embedded-panel">
              <h3>{t('admin.assignProjects')}</h3>
              <SearchBox label={t('admin.searchProject')} value={find} onChange={setFind} />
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
                {!session.projects.length && <small>{t('admin.noProjects')}</small>}
              </div>
            </div>
          )}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancelWord')}
          </button>
          <button className="btn primary" disabled={busy}>
            <Save size={17} /> {t('admin.saveUser')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export function Users({ session, onReload }: { session: Session; onReload: () => Promise<void> }) {
  const i18n = useI18n();
  const { t } = i18n;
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
        <ErrorBox text={t('admin.noUserAccess')} />
      </main>
    );
  return (
    <main className="page">
      <PageTitle
        overline={t('admin.system')}
        title={t('admin.users')}
        detail={t('admin.usersHint')}
        actions={
          <button className="btn primary" onClick={() => setEdit(null)}>
            <Plus size={18} /> {t('admin.newUser')}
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
                    <th>{t('admin.name')}</th>
                    <th>{t('admin.username')}</th>
                    <th>{t('admin.role')}</th>
                    <th>{t('admin.projectsCount')}</th>
                    <th>{t('admin.status')}</th>
                    <th>{t('admin.actions')}</th>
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
                      <td>{u.role === 'super_admin' ? t('admin.all') : i18n.n(u.projects.length)}</td>
                      <td>
                        <Badge
                          value={u.active}
                          label={u.active ? t('common.active') : t('common.inactive')}
                        />
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            className="icon-btn"
                            aria-label={t('admin.editUserAria')}
                            onClick={() => setEdit(u)}
                          >
                            <Pencil size={16} />
                          </button>
                          {u.id !== session.user?.id && (
                            <button
                              className="icon-btn"
                              aria-label={t('admin.archiveUserAria')}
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
          title={t('admin.archiveUser')}
          hint={t('admin.archiveHint')}
          onClose={() => setArchive(null)}
        >
          <div className="dialog-body">
            {error && <ErrorBox text={error} />}
            <p>{t('admin.archiveAsk').replace('{name}', archive.name)}</p>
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
              {t('admin.archiveUser')}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
export function Audit({ session }: { session: Session }) {
  const i18n = useI18n();
  const { t, tt, lang } = i18n;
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
        <ErrorBox text={t('admin.noAuditAccess')} />
      </main>
    );
  return (
    <main className="page">
      <PageTitle overline={t('admin.system')} title={t('admin.audit')} detail={t('admin.auditHint')} />
      <div className="panel listing">
        <div className="tool-row">
          <SearchBox value={find} onChange={setFind} label={t('admin.searchUserModule')} />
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
                    <th>{t('admin.time')}</th>
                    <th>{t('admin.user')}</th>
                    <th>{t('admin.actions')}</th>
                    <th>{t('admin.section')}</th>
                    <th>{t('admin.recordId')}</th>
                    <th>{t('admin.details')}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.rows.map((a) => (
                    <tr key={a.id}>
                      <td>
                        {dateNode(a.created_at)} <bdi className="date-time">{i18n.time(a.created_at)}</bdi>
                      </td>
                      <td>{a.actor || '—'}</td>
                      <td>
                        <Badge
                          value="audit"
                          label={
                            auditActionLabel(a.action, lang)
                              ? t(`audit.action.${a.action}` as Key)
                              : a.action_label
                          }
                        />
                      </td>
                      <td>{auditEntity(t, tt, lang, a.entity)}</td>
                      <td className="number">{a.record_id ?? '—'}</td>
                      <td>
                        <button
                          className="icon-btn"
                          aria-label={t('admin.changeDetails')}
                          onClick={() => setModal(a)}
                        >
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
        <Dialog title={t('admin.activityDetails')} onClose={() => setModal(null)} wide>
          <div className="dialog-body form-grid">
            {[
              [t('admin.before'), modal.before_data],
              [t('admin.after'), modal.after_data],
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
  const { t } = useI18n();
  const user = session.user!;
  const [d, set] = useState<Row>({ name: user.name, email: user.email, phone: user.phone }),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false);
  const update = (key: string, v: string) => set((d) => ({ ...d, [key]: v }));
  return (
    <main className="page">
      <PageTitle
        overline={t('admin.account')}
        title={t('admin.myProfile')}
        detail={t('admin.profileHint')}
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
              {t('admin.fullName')}
              <input required value={d.name ?? ''} onChange={(e) => update('name', e.target.value)} />
            </label>
            <label>
              {t('admin.email')}
              <input
                type="email"
                dir="ltr"
                value={d.email ?? ''}
                onChange={(e) => update('email', e.target.value)}
              />
            </label>
            <label>
              {t('admin.phone')}
              <input dir="ltr" value={d.phone ?? ''} onChange={(e) => update('phone', e.target.value)} />
            </label>
          </div>
          <div className="embedded-panel">
            <div className="panel-title">
              <LockKeyhole size={18} /> {t('admin.changePassword')}
            </div>
            <div className="form-grid">
              <label>
                {t('admin.currentPassword')}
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
                {t('admin.newPassword')}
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
              <Save size={17} /> {t('admin.saveProfile')}
            </button>
            {saved && (
              <div className="good">
                <Check size={18} /> {t('common.saved')}
              </div>
            )}
          </div>
        </form>
      </section>
    </main>
  );
}
