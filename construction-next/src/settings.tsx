import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  AlertCircle,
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
  SunMedium,
  Moon,
  Monitor,
  Landmark,
  Users,
  Building2,
  FolderKanban,
  History,
  Wrench,
  Type,
  Database,
  Paperclip,
  FlaskConical,
  Trash2,
  Download,
} from 'lucide-react';
import { usePrefs } from './prefs';
import { toJalali } from './i18n/jalali';
import { useI18n, type Key } from './i18n';
import { ACCENTS, LANGS, THEMES, TIMEZONES, type Lang, type Preferences } from './i18n/preferences';
import { Dialog, Empty, ErrorBox, FormField, Loading, PageTitle, PasswordField, Select } from './ui';
import { api, message, useRemote, type Row, type Session } from './api';
import { fileSize } from './download';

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
            <FormField label={t('dataLab.password')} required>
              <PasswordField
                autoComplete="current-password"
                label={t('dataLab.password')}
                required
                placeholder={t('dataLab.confirmHint')}
                value={password}
                onChange={setPassword}
              />
            </FormField>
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
  // The papers filed with the bills are the one part of the backup that grows with every photograph,
  // so its standing weight is read beside the backups themselves. It is the same figure the upload
  // rule enforces (`server/scans.ts`), so what the card says and what the form refuses are one story.
  const scans = useRemote<{
    count: number;
    bytes: string;
    largest: number;
    bills: number;
    perBill: number;
    maxFile: number;
    maxFiles: number;
  }>(session.user?.role === 'super_admin' ? '/api/scans/summary' : null, rev);
  if (session.user?.role !== 'super_admin') return null;
  // The same reader the download lines use, so a size is written the same way on both pages and in
  // whole units everywhere.
  const size = (bytes: number) => fileSize(bytes, t('common.kb'), t('common.mb'));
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

          {/* The weight of the bill documents: how many, how heavy, and the two ceilings the form obeys.
          A quiet footer row under the backup list rather than a card of its own — it answers the
          question «what is actually inside these backups» without competing with the list. */}
          {scans.data && (
            <div className="scan-weight">
              <Paperclip size={16} />
              <div>
                <strong>{t('backup.scans')}</strong>
                <small>
                  {scans.data.count === 0
                    ? t('backup.scansNone')
                    : `${t('backup.scansCount')
                        .replace('{count}', n(scans.data.count))
                        .replace('{bills}', n(scans.data.bills))} — ${t('backup.scansWeight')
                        .replace('{size}', size(Number(scans.data.bytes)))
                        .replace('{largest}', size(scans.data.largest))}`}
                </small>
                <small className="muted">
                  {t('backup.scansLimit')
                    .replace('{max}', size(scans.data.maxFile))
                    .replace('{per}', size(scans.data.perBill))}
                </small>
              </div>
            </div>
          )}
          <p className="muted scan-hint">{t('backup.scansHint')}</p>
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
            <FormField label={t('dataLab.password')} required>
              <PasswordField
                autoComplete="current-password"
                label={t('dataLab.password')}
                required
                value={password}
                onChange={setPassword}
              />
            </FormField>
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

/** A small drawing of what a theme looks like, so the choice is made by eye and not by name. */
function ThemePreview({ id }: { id: string }) {
  return (
    <span className={`theme-preview ${id}`} aria-hidden="true">
      <i className="tp-side" />
      <i className="tp-bar" />
      <i className="tp-line" />
      <i className="tp-line short" />
      <i className="tp-pill" />
    </span>
  );
}

/** One settings area: a heading, an explanation and its controls, in a card the rail can jump to. */
function SettingsSection({
  id,
  icon,
  title,
  hint,
  children,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section className="panel settings-card" id={`set-${id}`}>
      <header>
        {icon}
        <div>
          <h2>{title}</h2>
          <p>{hint}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

/** The Jalali year of a moment, as the office's calendar counts it. */
const jalaliYear = (d: Date) => toJalali(d).year;

const THEME_ICONS = {
  sun: Sun,
  moon: Moon,
  monitor: Monitor,
  'sun-medium': SunMedium,
} as const;

export function AppSettings({ session }: { session: Session }) {
  const { prefs, update, reset, i18n, saveError } = usePrefs();
  const { t, n, date, dateTime, otherDate, monthName } = i18n;
  const [saved, setSaved] = useState(false);
  const change = (patch: Partial<Preferences>) => {
    update(patch);
    setSaved(true);
    setTimeout(() => setSaved(false), 1600);
  };
  const sample = new Date();
  // The sections are listed once and used twice: as the rail on the side and as the cards below,
  // so a new section cannot end up in one place and be missing from the other.
  const isAdmin = session.user?.role === 'super_admin';
  const sections: { id: string; label: string; icon: React.ReactNode }[] = [
    { id: 'look', label: t('settings.appearance'), icon: <Palette size={17} /> },
    { id: 'language', label: t('settings.language'), icon: <Languages size={17} /> },
    { id: 'time', label: t('settings.datetime'), icon: <CalendarClock size={17} /> },
    { id: 'behaviour', label: t('settings.logic'), icon: <SlidersHorizontal size={17} /> },
    // The page list, the backups and the sample-data screen are the administrator's. The rail only
    // offers what this reader can open, so a bookkeeper is never sent to a section that would answer
    // «دسترسی ندارید»; their own account is one click away in the header menu.
    ...(isAdmin
      ? [
          { id: 'pages', label: t('settings.pagesTitle'), icon: <LayoutGrid size={17} /> },
          { id: 'data', label: t('settings.dataTitle'), icon: <Database size={17} /> },
        ]
      : []),
  ];
  const jump = (id: string) => {
    const target = document.getElementById(`set-${id}`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target?.querySelector<HTMLElement>('h2')?.focus?.();
  };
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
      {/* The settings are written to the office as they change; a write that failed used to say
          nothing, so the screen and the next window could disagree with no word between them. */}
      {saveError && (
        <div className="feedback warn" role="alert">
          <AlertCircle size={18} />
          {t('settings.saveFailed')}
        </div>
      )}

      <div className="settings-layout">
        <nav className="settings-rail" aria-label={t('settings.title')}>
          {sections.map((s) => (
            <button key={s.id} type="button" onClick={() => jump(s.id)}>
              {s.icon}
              <span>{s.label}</span>
            </button>
          ))}
        </nav>

        <div className="settings-grid" id="settings-cards">
          <div className="settings-flow">
            <SettingsSection
              id="look"
              icon={<Palette size={18} />}
              title={t('settings.appearance')}
              hint={t('settings.appearanceHint')}
            >
              {/* The theme is chosen by looking at it: each option draws the canvas, the rail and a
                few lines in its own colours under the name. */}
              <div className="theme-grid" role="group" aria-label={t('settings.theme')}>
                {THEMES.map((th) => {
                  const Icon = THEME_ICONS[th.icon];
                  const on = prefs.theme === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      aria-pressed={on}
                      className={`theme-card ${on ? 'selected' : ''}`}
                      onClick={() => change({ theme: th.id })}
                    >
                      <ThemePreview id={th.id} />
                      <span className="theme-meta">
                        <strong>
                          <Icon size={14} /> {t(th.label as Key)}
                        </strong>
                        <small>{t(th.hint as Key)}</small>
                      </span>
                      {on && <Check className="theme-check" size={15} />}
                    </button>
                  );
                })}
              </div>
              <div className="setting inline">
                <span>
                  <Palette size={15} /> {t('settings.accent')}
                </span>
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
              <div className="setting-row">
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
              </div>
            </SettingsSection>

            <SettingsSection
              id="language"
              icon={<Languages size={18} />}
              title={t('settings.language')}
              hint={t('settings.languageHint')}
            >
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
                    <small>
                      {l.dir === 'rtl' ? t('settings.direction.rtl') : t('settings.direction.ltr')}
                    </small>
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
            </SettingsSection>

            <SettingsSection
              id="time"
              icon={<CalendarClock size={18} />}
              title={t('settings.datetime')}
              hint={t('settings.datetimeHint')}
            >
              {/* The calendar has two jobs, and they were being done by one switch. How a date is
                  *written* is the reader's choice; which *days* a month contains decides money, so it
                  is the company's and is set in «مشخصات شرکت». Two clerks with different display
                  preferences must still bill, mark and pay the same month the same way. */}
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
                <small className="setting-note">{t('settings.calendarOffice')}</small>
              </div>
              <div className="setting-row">
                <div className="setting">
                  <span>
                    <Globe2 size={15} /> {t('settings.timezone')}
                  </span>
                  <Select
                    label={t('settings.timezone')}
                    value={prefs.timezone}
                    onChange={(v) => change({ timezone: v })}
                    align="end"
                    options={TIMEZONES.map((z): [string, string] => [z, z.replace('_', ' ')])}
                  />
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
              </div>
              <div className="live-sample">
                <small>{t('settings.previewHint')}</small>
                <strong>
                  {date(sample)} <small className="date-alt">{otherDate(sample)}</small>
                </strong>
                <span>{dateTime(sample)}</span>
                {/* The year in the sample is the office's own year, read from the same clock as the
                    date above it. It was written as a literal ۱۴۰۴, so a Jalali office in ۱۴۰۵ read a
                    year that was not the one its documents carried. */}
                <span>
                  {monthName(i18n.prefs.dates === 'jalali' ? 8 : 11)} ·{' '}
                  {i18n.prefs.dates === 'jalali' ? `${n(jalaliYear(sample))} · ` : ''}
                  {n(1250000)}
                </span>
              </div>
            </SettingsSection>

            <SettingsSection
              id="behaviour"
              icon={<SlidersHorizontal size={18} />}
              title={t('settings.logic')}
              hint={t('settings.logicHint')}
            >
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
              <div className="setting switch-row">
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
              <div className="setting switch-row">
                <span>{t('settings.navHints')}</span>
                <button
                  type="button"
                  className={`switch ${prefs.navHints ? 'on' : ''}`}
                  role="switch"
                  aria-checked={prefs.navHints}
                  aria-label={t('settings.navHints')}
                  onClick={() => change({ navHints: !prefs.navHints })}
                >
                  <i />
                </button>
              </div>
              <small className="muted">{t('settings.navHintsHint')}</small>
            </SettingsSection>

            {isAdmin && (
              <SettingsSection
                id="pages"
                icon={<LayoutGrid size={18} />}
                title={t('settings.pagesTitle')}
                hint={t('settings.pagesHint')}
              >
                <div className="settings-links">
                  <Link to="/m/company">
                    <Building2 size={18} />
                    <span>
                      <strong>{t('nav.company')}</strong>
                      <small>{t('nav.companySettings')}</small>
                    </span>
                  </Link>
                  <Link to="/m/sarafi">
                    <Landmark size={18} />
                    <span>
                      <strong>{t('nav.sarafi')}</strong>
                      <small>{t('settings.sarafiHint')}</small>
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
                  <Link to="/license">
                    <ShieldCheck size={18} />
                    <span>
                      <strong>{t('nav.license')}</strong>
                      <small>{t('license.title')}</small>
                    </span>
                  </Link>
                  <a href="bonyaad://tools/data">
                    <Wrench size={18} />
                    <span>
                      <strong>{t('settings.dataTool')}</strong>
                      <small>{t('settings.docsHint')}</small>
                    </span>
                  </a>
                </div>
              </SettingsSection>
            )}
          </div>
          {isAdmin && (
            <section className="settings-section wide" id="set-data">
              <h2 className="settings-band">
                <Database size={17} /> {t('settings.dataTitle')}
                <small>{t('settings.dataHint')}</small>
              </h2>
              <div className="settings-grid inner">
                <Backups session={session} />
                <DataLab session={session} />
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
