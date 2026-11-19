import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  Check,
  Clock3,
  Globe2,
  Languages,
  LayoutGrid,
  Palette,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Moon,
  Monitor,
  Users,
  Building2,
  FolderKanban,
  History,
  Wrench,
  Type,
  Database,
  FlaskConical,
  Trash2,
  Download,
} from 'lucide-react';
import { usePrefs } from './prefs';
import { useI18n, type Key } from './i18n';
import { ACCENTS, LANGS, TIMEZONES, type Lang, type Preferences } from './i18n/preferences';
import { Dialog, Empty, ErrorBox, Loading, PageTitle } from './ui';
import { api, message, useRemote, type Row, type Session } from './api';

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string; icon?: React.ReactNode }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={value === o.value}
          className={value === o.value ? 'selected' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Temporary build-phase screen: fill every section with a sample ledger, clear the samples again, or
 * empty the whole installation. It exists so the app can be shown and tested before it is finished;
 * it disappears together with the server block it calls (`/api/data-lab/*`).
 */
function DataLab({ session }: { session: Session }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<'' | 'fill' | 'clear' | 'reset'>('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  if (session.user?.role !== 'super_admin') return null;
  const act = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ backup: string; samples: boolean }>(`/api/data-lab/${open}`, 'POST', {
        confirm: 'DATALAB',
        password,
      });
      setDone(t('dataLab.done').replace('{file}', r.backup));
      setOpen('');
      setPassword('');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const label =
    open === 'fill' ? t('dataLab.fill') : open === 'clear' ? t('dataLab.clear') : t('dataLab.reset');
  return (
    <section className="panel settings-card wide danger-card">
      <header>
        <FlaskConical size={18} />
        <h2>{t('dataLab.title')}</h2>
        <span className="badge temp">{t('dataLab.temp')}</span>
      </header>
      <p className="muted">{t('dataLab.hint')}</p>
      <div className="datalab-actions">
        <button className="btn" type="button" onClick={() => setOpen('fill')}>
          <Download size={16} /> {t('dataLab.fill')}
        </button>
        <button className="btn" type="button" onClick={() => setOpen('clear')}>
          <Trash2 size={16} /> {t('dataLab.clear')}
        </button>
        <button className="btn danger" type="button" onClick={() => setOpen('reset')}>
          <Database size={16} /> {t('dataLab.reset')}
        </button>
      </div>
      <small className="muted">{t('dataLab.keep')}</small>
      {done && (
        <div role="status" className="feedback success">
          <Check size={18} />
          <span>{done}</span>
          {/* The screen keeps its cached lists, so the reload is a button the reader presses once
              they have read which backup was written. */}
          <button type="button" className="btn compact" onClick={() => window.location.reload()}>
            {t('common.refresh')}
          </button>
        </div>
      )}
      {open && (
        <Dialog title={label} hint={t('dataLab.confirmHint')} onClose={() => setOpen('')}>
          <form
            className="dialog-body"
            onSubmit={(e) => {
              e.preventDefault();
              void act();
            }}
          >
            <label>
              {t('dataLab.password')}
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {error && <small className="field-error">{error}</small>}
            <div className="dialog-foot">
              <button
                className={'btn ' + (open === 'fill' ? 'primary' : 'danger')}
                disabled={busy || !password}
              >
                {busy ? t('common.saving') : label}
              </button>
              <button type="button" className="btn" onClick={() => setOpen('')}>
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}

/** A copy the server made, as the list shows it. */
interface BackupFile {
  name: string;
  size: number;
  created_at: string;
  kind: string;
  label: string | null;
  usable: boolean;
}

/**
 * Backups of this installation.
 *
 * A single-machine office keeps its whole database in one folder, so a backup is that folder in one
 * verified archive and a restore puts the folder back. Both directions report what happened: the name
 * and size of the copy that was written, and — before anything is replaced — what the archive holds
 * and which company it belongs to.
 *
 * A restore cannot swap the folder under a running process, so it is *queued*: the archive is checked,
 * a safety copy of the current data is written, and the swap happens as the program starts again. The
 * button says exactly that, and the copy that was replaced is kept beside the new one.
 */
function Backups({ session }: { session: Session }) {
  const { t, dateTime, n } = useI18n();
  const [rev, setRev] = useState(0);
  const [all, setAll] = useState(false);
  const r = useRemote<{
    available: boolean;
    directory: string | null;
    installation: string | null;
    files: BackupFile[];
    last: { archive: string | null; restored_at: string | null; kept: string | null } | null;
    pending: { archive: string | null; requested_at: string | null } | null;
  }>(session.user?.role === 'super_admin' ? `/api/backups${all ? '?all=1' : ''}` : null, rev);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState<BackupFile | null>(null);
  const [restoring, setRestoring] = useState<BackupFile | null>(null);
  const [inspected, setInspected] = useState<Row | null>(null);
  const [password, setPassword] = useState('');
  const [queued, setQueued] = useState<{ safety: string } | null>(null);
  if (session.user?.role !== 'super_admin') return null;
  const size = (bytes: number) =>
    bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} ${t('common.mb')}`
      : `${Math.max(1, Math.round(bytes / 1024))} ${t('common.kb')}`;
  const backupNow = async () => {
    setBusy(true);
    setError('');
    try {
      const file = await api<BackupFile>('/api/backups', 'POST', { kind: 'manual' });
      setMade(file);
      setRev((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const inspect = async (file: BackupFile) => {
    setBusy(true);
    setError('');
    setPassword('');
    try {
      const detail = await api<Row>('/api/backups/inspect', 'POST', { name: file.name });
      setInspected(detail);
      setRestoring(file);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const restore = async () => {
    if (!restoring) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ safety: string }>('/api/backups/restore', 'POST', {
        name: restoring.name,
        confirm: 'RESTORE',
        password,
      });
      setQueued(result);
      setRestoring(null);
      setInspected(null);
      setPassword('');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel settings-card wide backup-card">
      <header>
        <Database size={18} />
        <h2>{t('backup.title')}</h2>
        {r.data?.installation && <span className="badge">{r.data.installation}</span>}
      </header>
      <p className="muted">{t('backup.hint')}</p>
      {error && <ErrorBox text={error} />}
      {made && (
        <div role="status" className="feedback success">
          <Check size={18} />
          <span>{t('backup.made').replace('{name}', made.name).replace('{size}', size(made.size))}</span>
        </div>
      )}
      {/* A queued restore waits for the next start, so this notice is read from the server and stays
          after a reload; the safety copy name is only known in the answer that queued it. */}
      {(queued || r.data?.pending) && (
        <div role="status" className="feedback success">
          <Check size={18} />
          <span>
            {queued
              ? t('backup.queued').replace('{name}', queued.safety)
              : t('backup.queuedPending').replace('{name}', r.data?.pending?.archive ?? '—')}
          </span>
        </div>
      )}
      {/* A queued restore only takes effect when the app starts again, so the panel also reports the
          last restore that really happened — otherwise the office cannot tell if it worked. */}
      {!queued && r.data?.last?.restored_at && (
        <div role="status" className="feedback success">
          <Check size={18} />
          <span>
            {t('backup.lastRestore')
              .replace('{name}', r.data.last.archive ?? '—')
              .replace('{when}', dateTime(r.data.last.restored_at))}
          </span>
        </div>
      )}
      {!r.loading && !r.error && r.data && !r.data.available ? (
        <p className="muted">{t('backup.onlyLocal')}</p>
      ) : (
        <>
          <div className="backup-actions">
            <button className="btn primary" disabled={busy} onClick={() => void backupNow()}>
              <Database size={16} /> {busy ? t('common.saving') : t('backup.now')}
            </button>
            {/* Automatic copies taken before a sample reset are many and rarely restored; they are
                one toggle away rather than mixed into the list. */}
            <label className="check-line">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              {t('backup.showAll')}
            </label>
            {r.data?.directory && (
              <small className="muted" dir="ltr">
                {r.data.directory}
              </small>
            )}
          </div>
          {r.loading ? (
            <Loading />
          ) : r.error ? (
            <ErrorBox text={r.error} />
          ) : !r.data?.files.length ? (
            <Empty title={t('backup.none')} description={t('backup.noneHint')} />
          ) : (
            <div className="table-scroll">
              <table className="backup-table">
                <thead>
                  <tr>
                    <th>{t('backup.file')}</th>
                    <th>{t('backup.when')}</th>
                    <th>{t('backup.reason')}</th>
                    <th>{t('backup.size')}</th>
                    <th>{t('backup.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data.files.map((file) => (
                    <tr key={file.name}>
                      <td>
                        <bdi dir="ltr">{file.name}</bdi>
                        {file.label && <small className="muted"> {file.label}</small>}
                      </td>
                      <td>{dateTime(file.created_at)}</td>
                      <td>
                        <span className="badge">{t(`backup.kind.${file.kind}` as Key)}</span>
                      </td>
                      <td className="number">{size(file.size)}</td>
                      <td>
                        <button
                          className="btn compact"
                          disabled={busy || !file.usable}
                          onClick={() => void inspect(file)}
                        >
                          <RotateCcw size={15} /> {t('backup.restore')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <small className="muted">
            {t(all ? 'backup.countAll' : 'backup.count').replace('{n}', n(r.data?.files.length ?? 0))}
          </small>
        </>
      )}
      {restoring && (
        <Dialog
          title={t('backup.restoreTitle')}
          hint={t('backup.restoreHint')}
          onClose={() => setRestoring(null)}
        >
          <form
            className="dialog-body"
            onSubmit={(e) => {
              e.preventDefault();
              void restore();
            }}
          >
            <dl className="backup-inspect">
              <div>
                <dt>{t('backup.inFile')}</dt>
                <dd dir="ltr">{restoring.name}</dd>
              </div>
              <div>
                <dt>{t('backup.inCompany')}</dt>
                <dd>{inspected?.company ?? '—'}</dd>
              </div>
              <div>
                <dt>{t('backup.inProjects')}</dt>
                <dd className="number">{n(Number(inspected?.projects ?? 0))}</dd>
              </div>
            </dl>
            <p className="muted">{t('backup.restoreWarn')}</p>
            {/* The dialog is the confirmation, so the word is shown rather than typed; the password
                is what actually authorises the restore. */}
            <label>
              {t('dataLab.password')}
              <input
                type="password"
                autoComplete="current-password"
                required
                placeholder={t('dataLab.confirmHint')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <div className="dialog-foot">
              <span className="muted">{t('backup.confirmWord').replace('{word}', 'RESTORE')}</span>
              <button className="btn danger" disabled={busy || !password}>
                {busy ? t('common.saving') : t('backup.restoreConfirm')}
              </button>
              <button type="button" className="btn" onClick={() => setRestoring(null)}>
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}

export function AppSettings({ session }: { session: Session }) {
  const { prefs, update, reset, i18n } = usePrefs();
  const { t, n, date, dateTime, otherDate, monthName } = i18n;
  const [saved, setSaved] = useState(false);
  const change = (patch: Partial<Preferences>) => {
    update(patch);
    setSaved(true);
    setTimeout(() => setSaved(false), 1600);
  };
  const sample = new Date();
  return (
    <main className="page settings-page">
      <PageTitle
        overline={t('nav.settings')}
        title={t('settings.title')}
        detail={t('settings.subtitle')}
        actions={
          <>
            {saved && (
              <span className="save-flag">
                <Check size={15} /> {t('settings.saved')}
              </span>
            )}
            <button
              className="btn"
              onClick={() => (reset(), setSaved(true), setTimeout(() => setSaved(false), 1600))}
            >
              <RotateCcw size={16} /> {t('settings.reset')}
            </button>
          </>
        }
      />

      <div className="settings-grid" id="settings-cards">
        <section className="panel settings-card">
          <header>
            <Palette size={18} />
            <h2>{t('settings.appearance')}</h2>
          </header>
          <div className="setting">
            <span>{t('settings.theme')}</span>
            <Segmented
              label={t('settings.theme')}
              value={prefs.theme}
              onChange={(theme) => change({ theme })}
              options={[
                { value: 'light', label: t('settings.theme.light'), icon: <Sun size={15} /> },
                { value: 'dark', label: t('settings.theme.dark'), icon: <Moon size={15} /> },
                { value: 'system', label: t('settings.theme.system'), icon: <Monitor size={15} /> },
              ]}
            />
          </div>
          <div className="setting">
            <span>{t('settings.accent')}</span>
            <div className="swatches">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`swatch ${a.id} ${prefs.accent === a.id ? 'selected' : ''}`}
                  aria-label={a.label}
                  aria-pressed={prefs.accent === a.id}
                  title={a.label}
                  onClick={() => change({ accent: a.id })}
                >
                  {prefs.accent === a.id && <Check size={14} />}
                </button>
              ))}
            </div>
          </div>
          <div className="setting">
            <span>
              <Type size={15} /> {t('settings.fontSize')}
            </span>
            <Segmented
              label={t('settings.fontSize')}
              value={prefs.fontSize}
              onChange={(fontSize) => change({ fontSize })}
              options={[
                { value: 13, label: t('settings.fontSize.small') },
                { value: 14, label: t('settings.fontSize.normal') },
                { value: 16, label: t('settings.fontSize.large') },
              ]}
            />
          </div>
          <div className="setting">
            <span>{t('settings.density')}</span>
            <Segmented
              label={t('settings.density')}
              value={prefs.density}
              onChange={(density) => change({ density })}
              options={[
                { value: 'comfortable', label: t('settings.density.comfortable') },
                { value: 'compact', label: t('settings.density.compact') },
              ]}
            />
          </div>
        </section>

        <section className="panel settings-card">
          <header>
            <Languages size={18} />
            <h2>{t('settings.language')}</h2>
          </header>
          <p className="muted">{t('settings.languageHint')}</p>
          <div className="lang-grid">
            {LANGS.map((l) => (
              <button
                key={l.id}
                type="button"
                className={`lang-card ${prefs.lang === l.id ? 'selected' : ''}`}
                aria-pressed={prefs.lang === l.id}
                onClick={() => change({ lang: l.id as Lang })}
              >
                <strong>{l.native}</strong>
                <small>{l.dir === 'rtl' ? t('settings.direction.rtl') : t('settings.direction.ltr')}</small>
                {prefs.lang === l.id && <Check size={15} />}
              </button>
            ))}
          </div>
          <div className="setting">
            <span>
              <Globe2 size={15} /> {t('settings.digits')}
            </span>
            <Segmented
              label={t('settings.digits')}
              value={prefs.digits}
              onChange={(digits) => change({ digits })}
              options={[
                { value: 'native', label: t('settings.digits.native') },
                { value: 'latin', label: t('settings.digits.latin') },
              ]}
            />
            {prefs.lang === 'en' && <small className="muted">{t('settings.digits.englishHint')}</small>}
          </div>
        </section>

        <section className="panel settings-card">
          <header>
            <CalendarClock size={18} />
            <h2>{t('settings.datetime')}</h2>
          </header>
          <div className="setting">
            <span>{t('settings.calendar')}</span>
            <Segmented
              label={t('settings.calendar')}
              value={prefs.dates}
              onChange={(dates) => change({ dates })}
              options={[
                { value: 'jalali', label: t('settings.calendar.jalali') },
                { value: 'gregorian', label: t('settings.calendar.gregorian') },
              ]}
            />
          </div>
          <div className="setting">
            <span>
              <Globe2 size={15} /> {t('settings.timezone')}
            </span>
            <select
              value={prefs.timezone}
              aria-label={t('settings.timezone')}
              onChange={(e) => change({ timezone: e.target.value })}
            >
              {TIMEZONES.map((z) => (
                <option key={z} value={z}>
                  {z.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>
          <div className="setting">
            <span>
              <Clock3 size={15} /> {t('settings.clock')}
            </span>
            <Segmented
              label={t('settings.clock')}
              value={prefs.clock}
              onChange={(clock) => change({ clock })}
              options={[
                { value: 24 as const, label: t('settings.clock.24') },
                { value: 12 as const, label: t('settings.clock.12') },
              ]}
            />
          </div>
          <div className="live-sample">
            <small>{t('settings.previewHint')}</small>
            <strong>
              {date(sample)} <small className="date-alt">{otherDate(sample)}</small>
            </strong>
            <span>{dateTime(sample)}</span>
            <span>
              {monthName(i18n.prefs.dates === 'jalali' ? 8 : 11)} ·{' '}
              {i18n.prefs.dates === 'jalali' ? `${n(1404)} · ` : ''}
              {n(1250000)}
            </span>
          </div>
        </section>

        <section className="panel settings-card">
          <header>
            <SlidersHorizontal size={18} />
            <h2>{t('settings.logic')}</h2>
          </header>
          <div className="setting">
            <span>{t('settings.startPage')}</span>
            <Segmented
              label={t('settings.startPage')}
              value={prefs.startPage}
              onChange={(startPage) => change({ startPage })}
              options={[
                { value: 'remember', label: t('settings.startPage.remember') },
                { value: 'dashboard', label: t('settings.startPage.dashboard') },
              ]}
            />
          </div>
          <div className="setting">
            <span>{t('settings.notifyLicense')}</span>
            <button
              type="button"
              className={`switch ${prefs.licenseBanner ? 'on' : ''}`}
              role="switch"
              aria-checked={prefs.licenseBanner}
              aria-label={t('settings.notifyLicense')}
              onClick={() => change({ licenseBanner: !prefs.licenseBanner })}
            >
              <i />
            </button>
          </div>
          <div className="setting">
            <span>{t('settings.docs')}</span>
            <div className="row-actions">
              <Link className="btn compact" to="/license">
                <ShieldCheck size={15} /> {t('nav.license')}
              </Link>
              <a className="btn compact" href="bonyaad://tools/data">
                <Wrench size={15} /> {t('settings.dataTool')}
              </a>
            </div>
          </div>
          <small className="muted">{t('settings.docsHint')}</small>
        </section>

        <section className="panel settings-card wide">
          <header>
            <LayoutGrid size={18} />
            <h2>{t('nav.settings')}</h2>
          </header>
          <div className="settings-links">
            <Link to="/settings">
              <SlidersHorizontal size={18} />
              <span>
                <strong>{t('nav.appSettings')}</strong>
                <small>{t('settings.subtitle')}</small>
              </span>
            </Link>
            {session.user?.role === 'super_admin' && (
              <>
                <Link to="/m/company">
                  <Building2 size={18} />
                  <span>
                    <strong>{t('nav.company')}</strong>
                    <small>{t('nav.companySettings')}</small>
                  </span>
                </Link>
                <Link to="/m/categories">
                  <SlidersHorizontal size={18} />
                  <span>
                    <strong>{t('nav.categories')}</strong>
                    <small>{t('nav.ledger')}</small>
                  </span>
                </Link>
                <Link to="/m/projects">
                  <FolderKanban size={18} />
                  <span>
                    <strong>{t('nav.projects')}</strong>
                    <small>{t('nav.accessSettings')}</small>
                  </span>
                </Link>
                <Link to="/users">
                  <Users size={18} />
                  <span>
                    <strong>{t('nav.users')}</strong>
                    <small>{t('nav.accessSettings')}</small>
                  </span>
                </Link>
                <Link to="/audit">
                  <History size={18} />
                  <span>
                    <strong>{t('nav.audit')}</strong>
                    <small>{t('nav.activities')}</small>
                  </span>
                </Link>
              </>
            )}
            <Link to="/license">
              <ShieldCheck size={18} />
              <span>
                <strong>{t('nav.license')}</strong>
                <small>{t('license.title')}</small>
              </span>
            </Link>
          </div>
          <small className="muted">{t('settings.docsHint')}</small>
        </section>
        <Backups session={session} />
        <DataLab session={session} />
      </div>
    </main>
  );
}
