import { useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Eye,
  LockKeyhole,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Save,
  UserRound,
} from 'lucide-react';
import { modules, roles } from '../shared/catalog';
import {
  api,
  message,
  query,
  readPageSize,
  useDebounce,
  useRemote,
  writePageSize,
  type PageRows,
  type Row,
  type Session,
} from './api';
import {
  Badge,
  Dialog,
  Empty,
  ErrorBox,
  FormField,
  PageTitle,
  Pager,
  Lookup,
  PasswordField,
  SearchBox,
  Select,
  TableSkeleton,
} from './ui';
import { useI18n, type Key, type Lang, type Translate } from './i18n';
import { auditActionLabel, auditEntityLabel, type AuditEntity } from '../shared/audit';
import { passwordMaxLength, passwordMinLength } from '../shared/values';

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
    [busy, setBusy] = useState(false);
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
            <FormField label={t('admin.fullName')} required labelFor="user-name">
              <input
                id="user-name"
                required
                value={data.name ?? ''}
                placeholder={t('admin.namePlaceholder')}
                onChange={(e) => value('name', e.target.value)}
              />
            </FormField>
            <FormField label={t('admin.username')} required labelFor="user-username">
              {/* The rule the server keeps, said while typing: three Latin letters, digits, dot,
                  dash or underscore. Without it a name with a space was only refused after a save. */}
              <input
                id="user-username"
                required
                minLength={3}
                maxLength={60}
                dir="ltr"
                pattern="[A-Za-z0-9_.\-]{3,60}"
                title={t('admin.usernameRule')}
                placeholder={t('admin.usernamePlaceholder')}
                value={data.username ?? ''}
                onChange={(e) => value('username', e.target.value)}
                disabled={Boolean(self && session.demo)}
              />
            </FormField>
            <FormField label={t('admin.email')} labelFor="user-email">
              <input
                id="user-email"
                dir="ltr"
                type="email"
                placeholder={t('admin.emailPlaceholder')}
                value={data.email ?? ''}
                onChange={(e) => value('email', e.target.value)}
              />
            </FormField>
            <FormField label={t('admin.phone')} labelFor="user-phone">
              <input
                id="user-phone"
                dir="ltr"
                inputMode="tel"
                placeholder={t('admin.phonePlaceholder')}
                value={data.phone ?? ''}
                onChange={(e) => value('phone', e.target.value)}
              />
            </FormField>
            <FormField label={t('admin.role')}>
              <Select
                label={t('admin.role')}
                value={data.role}
                onChange={(v) => value('role', v)}
                disabled={self}
                options={roles.map(([r, l]): [string, string] => [r, l])}
              />
            </FormField>
            {/* The password is the only required field in a new user, and the only optional one when
                editing — so the mark belongs on the caption and the hint, not inside the words. */}
            <FormField
              label={row ? `${t('admin.password')} ${t('admin.passwordKeep')}` : t('admin.password')}
              required={!row}
              hint={t('admin.passwordRule')}
            >
              <PasswordField
                autoComplete="new-password"
                label={t('admin.password')}
                minLength={passwordMinLength}
                maxLength={passwordMaxLength}
                required={!row}
                title={t('admin.passwordRule')}
                value={data.password ?? ''}
                onChange={(next) => value('password', next)}
              />
            </FormField>
            {/* A «ناظر» bound to one funder is that funder's rate keeper: «نرخ روز» is the one page
                he writes on, and only his funder's rate. Left empty, his seat is read-only. */}
            {data.role === 'viewer' && (
              <FormField label={t('admin.funderBinding')} hint={t('admin.funderBindingHint')}>
                <Lookup
                  target="sarafi"
                  project={null}
                  label={t('admin.funderBinding')}
                  value={String(data.sarafi_id ?? '')}
                  initial={String(row?.sarafi_name ?? '')}
                  onChange={(v) => value('sarafi_id', v)}
                />
              </FormField>
            )}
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
              {/* No search box here: the office has few enough projects to read the whole list, and a
                  second search field inside a form was one more thing to fill in. */}
              <div className="check-list">
                {session.projects.map((p) => (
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
    [sort, setSort] = useState('date_desc'),
    [cursor, setCursor] = useState<(number | string | null)[]>([null]),
    [rev, setRev] = useState(0),
    [edit, setEdit] = useState<Row | null | undefined>(),
    [archive, setArchive] = useState<Row | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [size, setSize] = useState<number>(readPageSize);
  const needle = useDebounce(find),
    admin = session.user?.role === 'super_admin';
  // A new search, a new order or a new page size starts from the first page: a cursor taken under
  // the old request points into a list that no longer exists.
  useEffect(() => setCursor([null]), [needle, sort, size]);
  const r = useRemote<PageRows>(
    admin ? '/api/users' + query({ q: needle, sort, before: cursor.at(-1), limit: size }) : null,
    rev,
  );
  const changeSize = (next: number) => {
    setSize(next);
    writePageSize(next);
  };
  // A jump forward is one page read per arrival — the next page's cursor is only known once this
  // page has answered — so the target page is remembered and an effect walks to it.
  const [jumpTo, setJumpTo] = useState<number | null>(null);
  useEffect(() => {
    if (jumpTo === null) return;
    const at = cursor.length - 1;
    if (at === jumpTo) return setJumpTo(null);
    if (at > jumpTo) {
      setCursor((a) => a.slice(0, jumpTo + 1));
      return setJumpTo(null);
    }
    if (r.loading || !r.data) return;
    if (!r.data.next) return setJumpTo(null);
    setCursor((a) => [...a, r.data!.next as number | string]);
  }, [jumpTo, cursor.length, r.data, r.loading]);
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
          <div className="row-actions">
            <Select
              label={t('records.sort')}
              value={sort}
              onChange={setSort}
              options={[
                ['date_desc', t('admin.sortNewest')],
                ['date_asc', t('admin.sortOldest')],
                ['name_asc', t('records.sortNameAsc')],
                ['name_desc', t('records.sortNameDesc')],
                ['login_asc', t('admin.sortLoginAsc')],
                ['login_desc', t('admin.sortLoginDesc')],
              ]}
            />
            <button className="btn" type="button" onClick={() => window.print()}>
              <Printer size={16} /> {t('common.print')}
            </button>
          </div>
        </div>
        {r.loading && !r.data ? (
          <TableSkeleton
            rows={5}
            cells={6}
            head={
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
            }
          />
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
              total={r.data.total}
              size={size}
              onSize={changeSize}
              busy={r.loading}
              onFirst={() => setCursor([null])}
              previous={() => setCursor((a) => a.slice(0, -1))}
              next={() => setCursor((a) => [...a, r.data!.next as number | string])}
              onGoTo={(wanted, direction) => {
                if (direction === 'back') return setCursor((a) => a.slice(0, wanted + 1));
                setJumpTo(wanted);
              }}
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
/**
 * The activity log, read like a history instead of a dump of JSON.
 *
 * Every line says who did what, where and when; opening one shows only the fields that changed, with
 * the value before and after. A line that can be put back carries a «بازگرداندن» button: a deletion is
 * restored from the copy the server kept, and an edit is walked back to the values it replaced. A line
 * whose row has moved on since is shown as no longer reversible rather than pretending it can be
 * applied.
 */
const hidden = new Set(['password_hash', 'bytes', 'token_hash', 'version']);
const diffOf = (before: Row | null, after: Row | null) => {
  const a = before ?? {},
    b = after ?? {};
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !hidden.has(k));
  return keys
    .filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null))
    .map((k) => ({ key: k, before: a[k] ?? null, after: b[k] ?? null }));
};
/**
 * A column name written the way the module names it on its form («نام حساب», not `name`). The
 * catalogue's own label is used, so the log, the table and the form all say the same word.
 */
const fieldOf = (entity: string, key: string) =>
  Object.hasOwn(modules, entity) ? modules[entity].fields.find((f) => f.key === key) : undefined;
const fieldLabel = (tt: (dari: string) => string, entity: string, key: string) => {
  const field = fieldOf(entity, key);
  return field ? tt(field.label) : tt(key);
};
/**
 * A stored value written the way the form writes it: `company` reads «حقوقی», a choice is its own
 * label, a date is the office's calendar and a yes/no is «بله»/«نه». A log that showed raw codes
 * would be readable only to a programmer.
 */
const fieldValue = (
  i18n: { date: (v: string) => string; t: (k: Key) => string; tt: (dari: string) => string },
  entity: string,
  key: string,
  v: unknown,
) => {
  if (v == null || v === '') return '—';
  const field = fieldOf(entity, key);
  if (field?.options) {
    const option = field.options.find(([code]) => code === String(v));
    // The label comes from the Dari catalogue, so it is translated like every other one: a Pashto
    // reader's change list used to read «حقیقی ← حقوقی» inside an otherwise Pashto page.
    if (option) return i18n.tt(option[1]);
  }
  if (field?.type === 'date' || field?.type === 'month') return i18n.date(String(v));
  if (typeof v === 'boolean') return v ? i18n.t('common.yes') : i18n.t('common.no');
  return readable(v);
};
/** Fields that only say *when* something was written, not *what* — noise in a change list. */
const STAMP = new Set(['updated_at', 'created_at', 'archived_at']);

/**
 * The words a record is known by. A customer, a worker and a document each carry their own label, so
 * the undo list can name what it is about to put back instead of only its number.
 */
const LABELS = ['name', 'title', 'doc_no', 'code', 'number', 'label', 'plate_no'];
const labelOf = (row: Row | null) => {
  if (!row) return '';
  const key = LABELS.find((k) => typeof row[k] === 'string' && row[k]);
  return key ? String(row[key]) : '';
};
/** The fields an undo would put back: where the stored values and the current row disagree. */
const changedFrom = (entry: Row) =>
  entry.values && entry.current
    ? Object.keys(entry.values).filter(
        (k) =>
          !hidden.has(k) &&
          !STAMP.has(k) &&
          JSON.stringify(entry.values[k] ?? null) !== JSON.stringify(entry.current[k] ?? null),
      )
    : [];
const readable = (v: unknown) =>
  v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
export function Audit({ session }: { session: Session }) {
  const i18n = useI18n();
  const { t, tt, lang, dateTime, n } = i18n;
  const [find, setFind] = useState(''),
    [sort, setSort] = useState('date_desc'),
    [cursor, setCursor] = useState<(number | string | null)[]>([null]),
    [modal, setModal] = useState<Row | null>(null),
    [rev, setRev] = useState(0);
  const [only, setOnly] = useState('');
  const [undoing, setUndoing] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  // The activity log, its reversible view and the user list all page the same way: one size the
  // reader chose, one cursor stack, and a «قبلی/بعدی» that can always step back.
  const [size, setSize] = useState<number>(readPageSize);
  const needle = useDebounce(find),
    allowed = session.user?.role === 'super_admin';
  useEffect(() => setCursor([null]), [needle, only, sort, size]);
  const changeSize = (next: number) => {
    setSize(next);
    writePageSize(next);
  };
  const r = useRemote<PageRows>(
    allowed ? '/api/audit' + query({ q: needle, sort, before: cursor.at(-1), limit: size }) : null,
    rev,
  );
  // The reversible view used to be a fixed list of sixty entries with no pager at all: once a line
  // was older than the last sixty changes it could not be reached from this screen. It walks the
  // same cursor as the log now.
  const undoable = useRemote<{ rows: Row[]; next: unknown; total?: number }>(
    allowed && only === 'undo' ? '/api/undo' + query({ limit: size, before: cursor.at(-1) }) : null,
    rev,
  );
  const apply = async (entry: Row) => {
    setBusy(true);
    setError('');
    try {
      await api(`/api/undo/${entry.activity_id}`, 'POST');
      setFlash(t('audit.restored'));
      setUndoing(null);
      setRev((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  if (!allowed)
    return (
      <main className="page">
        <ErrorBox text={t('admin.noAuditAccess')} />
      </main>
    );
  const rows = only === 'undo' ? (undoable.data?.rows ?? []) : (r.data?.rows ?? []);
  const loading = only === 'undo' ? undoable.loading : r.loading;
  // A jump forward needs one page read per arrival — the token for the next page is not known until
  // the current one has answered — so the target page is kept and the effect below walks to it.
  const [targetPage, setTargetPage] = useState<number | null>(null);
  const token = only === 'undo' ? undoable.data?.next : r.data?.next;
  useEffect(() => {
    if (targetPage === null) return;
    const at = cursor.length - 1;
    if (at >= targetPage) {
      if (at > targetPage) setCursor((a) => a.slice(0, targetPage + 1));
      return setTargetPage(null);
    }
    if (loading) return;
    if (!token) return setTargetPage(null);
    setCursor((a) => [...a, token as number | string]);
  }, [targetPage, cursor.length, token, loading]);
  const failure = only === 'undo' ? undoable.error : r.error;
  return (
    <main className="page audit-page">
      <PageTitle overline={t('admin.system')} title={t('admin.audit')} detail={t('admin.auditHint')} />
      <div className="panel listing">
        <div className="tool-row">
          <div className="segments">
            <button className={only === '' ? 'on' : ''} onClick={() => setOnly('')}>
              {t('audit.all')}
            </button>
            <button className={only === 'undo' ? 'on' : ''} onClick={() => setOnly('undo')}>
              {t('audit.reversible')}
            </button>
          </div>
          {only === '' && <SearchBox value={find} onChange={setFind} label={t('admin.searchUserModule')} />}
          {only === '' && (
            <Select
              label={t('records.sort')}
              value={sort}
              onChange={setSort}
              options={[
                ['date_desc', t('admin.sortNewest')],
                ['date_asc', t('admin.sortOldest')],
                ['actor_asc', t('admin.sortActorAsc')],
                ['actor_desc', t('admin.sortActorDesc')],
              ]}
            />
          )}
          {/* The log prints as it stands: the same rows the screen shows, on paper. */}
          <button className="btn" type="button" onClick={() => window.print()}>
            <Printer size={16} /> {t('common.print')}
          </button>
        </div>
        {flash && (
          <div role="status" className="feedback success">
            <Check size={18} />
            {flash}
          </div>
        )}
        {error && <ErrorBox text={error} onRetry={() => setError('')} />}
        {/* Same rule as the record lists: the seven column headers are known before the first page
            of the log is, so they are drawn at once and only the body waits. */}
        {loading && !rows.length ? (
          <TableSkeleton
            rows={7}
            cells={7}
            className="audit-table"
            head={
              <thead>
                <tr>
                  <th>{t('admin.time')}</th>
                  <th>{t('admin.user')}</th>
                  <th>{t('admin.actions')}</th>
                  <th>{t('admin.section')}</th>
                  <th>{t('audit.record')}</th>
                  <th>{t('audit.summary')}</th>
                  <th>{only === 'undo' ? t('audit.undo') : t('admin.details')}</th>
                </tr>
              </thead>
            }
          />
        ) : failure ? (
          <ErrorBox text={failure} />
        ) : rows.length ? (
          <>
            <div className="table-scroll">
              <table className="audit-table">
                <thead>
                  <tr>
                    {/* In the undo tab the last column is the action itself, so it is not called
                        «جزئیات» there. */}
                    <th>{t('admin.time')}</th>
                    <th>{t('admin.user')}</th>
                    <th>{t('admin.actions')}</th>
                    <th>{t('admin.section')}</th>
                    <th>{t('audit.record')}</th>
                    <th>{t('audit.summary')}</th>
                    <th>{only === 'undo' ? t('audit.undo') : t('admin.details')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) =>
                    only === 'undo' ? (
                      <tr key={`u-${a.activity_id}`}>
                        <td>{dateTime(a.created_at)}</td>
                        <td>{a.actor || '—'}</td>
                        <td>
                          <Badge
                            value="audit"
                            label={
                              a.kind === 'deleted' ? t('audit.action.archive') : t('audit.action.update')
                            }
                          />
                        </td>
                        <td>{auditEntity(t, tt, lang, a.entity)}</td>
                        <td className="number">{a.record_id ?? '—'}</td>
                        <td className="audit-summary">
                          <b>{a.kind === 'deleted' ? t('audit.wasDeleted') : t('audit.wasEdited')}</b>
                          {/* What would come back, in words: the record's own label, and for an
                              edit the columns that would be put back. */}
                          {labelOf(a.values) && <> — {labelOf(a.values)}</>}
                          {a.kind === 'edited' && changedFrom(a).length ? (
                            <small>
                              {' · '}
                              {changedFrom(a)
                                .slice(0, 3)
                                .map((k) => fieldLabel(tt, a.entity, k))
                                .join('، ')}
                            </small>
                          ) : null}
                          {a.stale && <span className="badge warn"> {t('audit.stale')}</span>}
                        </td>
                        <td>
                          <button
                            className="btn compact"
                            disabled={busy || a.stale}
                            onClick={() => setUndoing(a)}
                          >
                            <RotateCcw size={15} /> {t('audit.undo')}
                          </button>
                        </td>
                      </tr>
                    ) : (
                      <tr key={a.id}>
                        <td>{dateTime(a.created_at)}</td>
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
                        <td className="audit-summary">
                          {diffOf(a.before_data, a.after_data)
                            .slice(0, 2)
                            .map((d) =>
                              d.after == null
                                ? `${fieldLabel(tt, a.entity, d.key)}: —`
                                : `${fieldLabel(tt, a.entity, d.key)}: ${fieldValue(i18n, a.entity, d.key, d.after)}`,
                            )
                            .join('، ') || '—'}
                        </td>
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
                    ),
                  )}
                </tbody>
              </table>
            </div>
            <Pager
              page={cursor.length - 1}
              count={rows.length}
              total={only === 'undo' ? undoable.data?.total : r.data?.total}
              size={size}
              onSize={changeSize}
              busy={loading}
              onFirst={() => setCursor([null])}
              hasMore={!!(only === 'undo' ? undoable.data?.next : r.data?.next)}
              previous={() => setCursor((a) => a.slice(0, -1))}
              next={() => {
                const token = only === 'undo' ? undoable.data?.next : r.data?.next;
                setCursor((a) => [...a, (token ?? null) as number | string | null]);
              }}
              // The log walks the same cursor as every other list, so a jump backwards is a slice of
              // the cursors already used; going forward reads one page per arrival, because the token
              // for the page after this one is not known until this page has answered.
              onGoTo={(target, direction) => {
                if (direction === 'back') return setCursor((a) => a.slice(0, target + 1));
                setTargetPage(target);
              }}
            />
          </>
        ) : (
          <Empty title={t('audit.empty')} description={t('audit.emptyHint')} />
        )}
      </div>
      {modal && (
        <Dialog title={t('admin.activityDetails')} onClose={() => setModal(null)} wide>
          <div className="dialog-body audit-detail">
            <dl className="audit-facts">
              <div>
                <dt>{t('admin.time')}</dt>
                <dd>{dateTime(modal.created_at)}</dd>
              </div>
              <div>
                <dt>{t('admin.user')}</dt>
                <dd>{modal.actor || '—'}</dd>
              </div>
              <div>
                <dt>{t('admin.actions')}</dt>
                <dd>
                  {auditActionLabel(modal.action, lang)
                    ? t(`audit.action.${modal.action}` as Key)
                    : modal.action_label}
                </dd>
              </div>
              <div>
                <dt>{t('admin.section')}</dt>
                <dd>{auditEntity(t, tt, lang, modal.entity)}</dd>
              </div>
              <div>
                <dt>{t('audit.record')}</dt>
                <dd className="number">{modal.record_id ?? '—'}</dd>
              </div>
            </dl>
            {(() => {
              const changes = diffOf(modal.before_data, modal.after_data);
              // A sign-in or an export keeps no row values, so it gets no «field» table at all; an
              // edit that touched nothing gets a sentence instead of an empty box.
              if (!changes.length && modal.action !== 'update') return null;
              return changes.length ? (
                <table className="audit-diff">
                  <thead>
                    <tr>
                      <th>{t('audit.field')}</th>
                      <th>{t('admin.before')}</th>
                      <th>{t('admin.after')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changes.map((d) => (
                      <tr key={d.key}>
                        <td>{fieldLabel(tt, modal.entity, d.key)}</td>
                        <td className="before">{fieldValue(i18n, modal.entity, d.key, d.before)}</td>
                        <td className="after">{fieldValue(i18n, modal.entity, d.key, d.after)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="muted">{t('audit.noFieldChange')}</p>
              );
            })()}
          </div>
        </Dialog>
      )}
      {undoing && (
        <Dialog title={t('audit.undoTitle')} hint={t('audit.undoHint')} onClose={() => setUndoing(null)}>
          <div className="dialog-body">
            <p>
              {t('audit.undoAsk')
                .replace('{section}', String(auditEntity(t, tt, lang, undoing.entity)))
                .replace('{id}', n(Number(undoing.record_id ?? 0)))}
            </p>
            {undoing.values && (
              <dl className="audit-facts">
                {Object.entries(undoing.values)
                  .filter(([k]) => !hidden.has(k) && !STAMP.has(k))
                  .slice(0, 6)
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>{fieldLabel(tt, undoing.entity, k)}</dt>
                      <dd>{fieldValue(i18n, undoing.entity, k, v)}</dd>
                    </div>
                  ))}
              </dl>
            )}
            <div className="dialog-foot">
              <button className="btn primary" disabled={busy} onClick={() => void apply(undoing)}>
                {busy ? t('common.saving') : t('audit.undo')}
              </button>
              <button className="btn" onClick={() => setUndoing(null)}>
                {t('common.cancel')}
              </button>
            </div>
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
            <FormField label={t('admin.fullName')} required labelFor="profile-name">
              <input
                id="profile-name"
                required
                value={d.name ?? ''}
                onChange={(e) => update('name', e.target.value)}
              />
            </FormField>
            <FormField label={t('admin.email')} labelFor="profile-email">
              <input
                id="profile-email"
                type="email"
                dir="ltr"
                placeholder={t('admin.emailPlaceholder')}
                value={d.email ?? ''}
                onChange={(e) => update('email', e.target.value)}
              />
            </FormField>
            <FormField label={t('admin.phone')} labelFor="profile-phone">
              <input
                id="profile-phone"
                dir="ltr"
                inputMode="tel"
                placeholder={t('admin.phonePlaceholder')}
                value={d.phone ?? ''}
                onChange={(e) => update('phone', e.target.value)}
              />
            </FormField>
          </div>
          <div className="embedded-panel">
            <div className="panel-title">
              <LockKeyhole size={18} /> {t('admin.changePassword')}
            </div>
            <div className="form-grid">
              <FormField label={t('admin.currentPassword')} required={!!d.password}>
                <PasswordField
                  autoComplete="current-password"
                  label={t('admin.currentPassword')}
                  maxLength={passwordMaxLength}
                  required={!!d.password}
                  value={d.currentPassword ?? ''}
                  onChange={(next) => update('currentPassword', next)}
                />
              </FormField>
              <FormField
                label={t('admin.newPassword')}
                required={!!d.currentPassword}
                hint={t('admin.passwordRule')}
              >
                <PasswordField
                  autoComplete="new-password"
                  label={t('admin.newPassword')}
                  minLength={passwordMinLength}
                  maxLength={passwordMaxLength}
                  title={t('admin.passwordRule')}
                  value={d.password ?? ''}
                  onChange={(next) => update('password', next)}
                />
              </FormField>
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
