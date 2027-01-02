import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from 'react';
import {
  BadgeCheck,
  ClipboardCopy,
  ClipboardPaste,
  FileCheck2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Upload,
  UserRound,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import type { LicenseStatus } from '../shared/licensing';
import { passwordMaxLength, passwordMinLength } from '../shared/values';
import { api, message } from './api';
import { BackArrow, Brand, ErrorBox, FormField, Loading, PasswordField } from './ui';
import { useI18n } from './i18n';
import type { Key } from './i18n/messages';

const desktopToken = /^#desktop=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];
if (desktopToken) history.replaceState(history.state, '', location.pathname + location.search);
let pendingDesktopToken = desktopToken,
  connecting: Promise<void> | undefined;
function connect() {
  if (!pendingDesktopToken) return Promise.resolve();
  connecting ??= api(
    '/api/desktop/connect',
    'POST',
    { token: pendingDesktopToken },
    AbortSignal.timeout(8000),
  )
    .then(() => {
      pendingDesktopToken = undefined;
    })
    .finally(() => {
      connecting = undefined;
    });
  return connecting;
}
const reasons: Record<LicenseStatus['reason'], Key> = {
  demo: 'license.state.demo',
  active: 'license.state.active',
  trial: 'license.state.trial',
  missing: 'license.state.missing',
  expired: 'license.state.expired',
  revoked: 'license.state.revoked',
  clock: 'license.state.clock',
  integrity: 'license.state.integrity',
};
const guidance: Partial<Record<LicenseStatus['reason'], Key>> = {
  missing: 'license.guide.missing',
  expired: 'license.guide.expired',
  revoked: 'license.guide.revoked',
  clock: 'license.guide.clock',
  integrity: 'license.guide.integrity',
  demo: 'license.guide.demo',
};

/** Where the licence gate is asked for the current state; shared by the banner and the page. */
export const licenseUrl = '/api/license/status';

/**
 * The licence state, read once and shared. The boundary already holds it, so the shell badge and the
 * warning banner read this instead of asking the gate a second time: two polls of the same endpoint
 * every twelve seconds was the app talking to itself.
 */
const LicenseContext = createContext<{ status: LicenseStatus | null; refresh: () => Promise<void> }>({
  status: null,
  refresh: async () => {},
});
export const useLicenseStatus = () => useContext(LicenseContext);

export function LicenseBoundary({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<LicenseStatus | null>(null),
    [error, setError] = useState('');
  const { t } = useI18n();
  const current = useRef(0);
  const location = useLocation();
  const refresh = useCallback(async () => {
    const id = ++current.current;
    try {
      await connect();
      const v = await api<LicenseStatus>(
        '/api/license/status',
        'GET',
        undefined,
        AbortSignal.timeout(8000),
      );
      if (current.current === id) {
        setStatus(v);
        setError('');
      }
    } catch (e) {
      if (current.current === id) {
        setStatus(null);
        setError(message(e));
      }
    }
  }, []);
  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 12_000);
    const lock = () => {
      setStatus(null);
      void refresh();
    };
    const visible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('bonyaad:license-locked', lock);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      ++current.current;
      clearInterval(id);
      window.removeEventListener('bonyaad:license-locked', lock);
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);
  useEffect(() => {
    if (status?.mode !== 'licensed' || !status.active) return;
    const until = status.reason === 'trial' ? status.trial?.remainingSeconds : status.remainingSeconds;
    if (!until) return;
    const timer = setTimeout(() => {
      setStatus(null);
      void refresh();
    }, until * 1000);
    return () => clearTimeout(timer);
  }, [status, refresh]);
  if (!status)
    return (
      <main className="startup">
        <Brand />
        {error ? (
          <ErrorBox text={error} onRetry={() => void refresh()} />
        ) : (
          <Loading label={t('license.checking')} />
        )}
      </main>
    );
  // A local installation must activate (or start the trial) before the first admin exists, so
  // `/license` cannot be skipped by navigating away; the standalone demo shows the same page.
  if (status.mode === 'licensed' && status.desktop && !status.active)
    return <Activation status={status} refresh={refresh} />;
  // `/license` is also reachable from Settings, so it opens the same page in demo runs instead
  // of falling through to "page not found".
  if (location.pathname === '/license' || (status.mode === 'licensed' && !status.active))
    return <Activation status={status} refresh={refresh} />;
  return (
    <LicenseProvider status={status} refresh={refresh}>
      {children}
    </LicenseProvider>
  );
}
function LicenseProvider({
  status,
  refresh,
  children,
}: {
  status: LicenseStatus;
  refresh: () => Promise<void>;
  children: ReactNode;
}) {
  // A new object every poll would re-render every consumer; the value only changes when the state
  // itself does.
  const value = useMemo(() => ({ status, refresh }), [status, refresh]);
  return <LicenseContext.Provider value={value}>{children}</LicenseContext.Provider>;
}

function Activation({ status, refresh }: { status: LicenseStatus; refresh: () => Promise<void> }) {
  const i18n = useI18n();
  const { t, n, dateTime } = i18n;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [note, setNote] = useState(''),
    [tab, setTab] = useState<'file' | 'paste'>('file'),
    [text, setText] = useState('');
  const keyInput = useRef<HTMLInputElement>(null),
    [file, setFile] = useState<File | null>(null);
  const trial = status.trial,
    trialDays = trial?.remainingSeconds ? Math.ceil(trial.remainingSeconds / 86_400) : 0;
  const canTrial = status.desktop && !trial?.used && status.reason === 'missing';
  const run = async (fn: () => Promise<LicenseStatus>, importing = false) => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      const result = await fn();
      setNote(t(result.active ? 'license.currentOk' : 'license.rejected'));
      if (importing && result.active) setNote(t('license.accepted'));
      if (importing) {
        setFile(null);
        setText('');
      }
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const submitFile = async (): Promise<LicenseStatus> => {
    if (!file) throw new Error(t('license.emptyText'));
    if (file.size > 12_000) throw new Error(t('license.fileTooBig'));
    return api<LicenseStatus>('/api/license/import', 'POST', { file: await file.text() });
  };
  const copy = async () => {
    if (!status.machineKey) return;
    try {
      await navigator.clipboard.writeText(status.machineKey);
      setNote(t('license.keyCopied'));
    } catch {
      keyInput.current?.focus();
      keyInput.current?.select();
      setNote(t('license.keySelected'));
    }
  };
  return (
    <main className="license-layout">
      <aside className="license-rail">
        <Brand />
        <div>
          <div className="license-rail-mark">
            {status.reason === 'trial' ? <Sparkles size={26} /> : <KeyRound size={26} />}
          </div>
          <h1>{t('license.title')}</h1>
          <p>{t('license.rail')}</p>
        </div>
        <small>{t('license.railFoot')}</small>
      </aside>
      <section className="license-card panel" aria-labelledby="license-heading">
        <span className={`license-pill ${status.active ? 'ok' : 'wait'}`}>
          {status.active ? <ShieldCheck size={16} /> : <KeyRound size={16} />}{' '}
          {status.active ? t('license.open') : t('license.locked')}
        </span>
        <h2 id="license-heading">{t(reasons[status.reason])}</h2>
        <p>{guidance[status.reason] ? t(guidance[status.reason]!) : t('license.guide.missing')}</p>

        {status.reason === 'trial' && trial?.endsAt && (
          <div className="trial-strip">
            <Sparkles size={18} />
            <div>
              <strong>{t('trial.active')}</strong>
              <small>
                {n(trialDays)} {t('trial.remaining')} · {t('trial.endsOn')} {dateTime(trial.endsAt)}
              </small>
            </div>
            <span className="trial-days">
              {n(trialDays)}
              <small>{t('common.days')}</small>
            </span>
          </div>
        )}

        <div className="license-info">
          <FormField
            label={t('license.machineKey')}
            labelFor="machine-key"
            hint={status.desktop ? t('license.keyHint.desktop') : t('license.keyHint.server')}
          >
            <div className="license-copy">
              <input id="machine-key" ref={keyInput} dir="ltr" readOnly value={status.machineKey ?? ''} />
              <button
                type="button"
                className="btn"
                onClick={() => void copy()}
                aria-label={t('license.copyKey')}
              >
                <ClipboardCopy size={17} /> {t('common.copy')}
              </button>
            </div>
          </FormField>
          {status.fingerprint && (
            <small className="license-fingerprint">
              {t('license.fingerprint')}: <code dir="ltr">{status.fingerprint}</code>
            </small>
          )}
        </div>

        <dl className="license-times">
          <div>
            <dt>{t('license.validUntil')}</dt>
            <dd>{status.expiresAt ? dateTime(status.expiresAt) : '—'}</dd>
          </div>
          <div>
            <dt>{t('license.renewalMethod')}</dt>
            <dd>
              {status.renewal === 'automatic' ? t('license.renewal.auto') : t('license.renewal.manual')}
            </dd>
          </div>
        </dl>

        {status.canImport && (
          <div className="license-import">
            <div className="segmented" role="tablist" aria-label={t('license.import')}>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'file'}
                className={tab === 'file' ? 'selected' : ''}
                onClick={() => setTab('file')}
              >
                <Upload size={15} /> {t('license.tab.file')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'paste'}
                className={tab === 'paste' ? 'selected' : ''}
                onClick={() => setTab('paste')}
              >
                <ClipboardPaste size={15} /> {t('license.tab.paste')}
              </button>
            </div>
            {tab === 'file' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(() => submitFile(), true);
                }}
              >
                <label className="file-drop" htmlFor="activation-file">
                  <Upload size={22} />
                  <span>{file ? file.name : t('license.noFile')}</span>
                  <small>{t('license.uploadFile')} · .bonyaad-license / .json</small>
                  <input
                    id="activation-file"
                    type="file"
                    accept=".bonyaad-license,.json,application/json,text/plain"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    disabled={busy}
                  />
                </label>
                <button className="btn primary" disabled={!file || busy}>
                  <FileCheck2 size={17} /> {t('license.upload')}
                </button>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    if (!text.trim()) throw new Error(t('license.emptyText'));
                    return api<LicenseStatus>('/api/license/import', 'POST', { file: text });
                  }, true);
                }}
              >
                <FormField
                  label={t('license.paste')}
                  labelFor="activation-text"
                  hint={t('license.pasteHint', { format: 'bonyaad-activation-v1' })}
                >
                  <textarea
                    id="activation-text"
                    dir="ltr"
                    rows={5}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={t('license.pastePlaceholder')}
                    disabled={busy}
                  />
                </FormField>
                <button className="btn primary" disabled={!text.trim() || busy}>
                  <FileCheck2 size={17} /> {t('license.pasteSubmit')}
                </button>
              </form>
            )}
          </div>
        )}

        {canTrial && (
          <div className="trial-offer">
            <div>
              <strong>
                <Sparkles size={16} /> {t('trial.start')}
              </strong>
              <small>{t('trial.startHint')}</small>
            </div>
            <button
              type="button"
              className="btn gold"
              disabled={busy}
              onClick={() => void run(() => api<LicenseStatus>('/api/license/trial', 'POST'))}
            >
              {busy ? t('trial.starting') : t('trial.start')}
            </button>
          </div>
        )}
        {trial?.used && !trial.active && status.reason !== 'active' && (
          <div className="trial-offer ended">
            <div>
              <strong>{t('trial.ended')}</strong>
              <small>{t('license.guide.trialEnded')}</small>
            </div>
            <a
              className="btn"
              href="#howto"
              onClick={(e) => (
                e.currentTarget.closest('.license-card')?.scrollTo({ top: 9999 }),
                undefined
              )}
            >
              <ShoppingCart size={16} /> {t('trial.buy')}
            </a>
          </div>
        )}

        {error && <ErrorBox text={error} />}
        {note && (
          <small className="license-note" role="status">
            {note}
          </small>
        )}

        <div className="howto" id="howto">
          <h3>{t('trial.howtoTitle')}</h3>
          <ol>
            <li>{t('trial.howto1')}</li>
            <li>{t('trial.howto2')}</li>
            <li>{t('trial.howto3')}</li>
            <li>{t('trial.howto4')}</li>
          </ol>
          <small>
            <BadgeCheck size={14} /> {t('trial.device')}
          </small>
        </div>

        <div className="row-actions">
          {status.renewal === 'automatic' ? (
            <button
              className="btn"
              disabled={busy}
              onClick={() => void run(() => api<LicenseStatus>('/api/license/renew', 'POST'))}
            >
              <RefreshCw size={16} /> {t('license.checkRenewal')}
            </button>
          ) : (
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const fresh = await api<LicenseStatus>('/api/license/status');
                  await refresh();
                  return fresh;
                })
              }
            >
              <RefreshCw size={16} /> {t('license.checkAgain')}
            </button>
          )}
          {status.active && (
            <Link className="btn" to="/">
              <BackArrow /> {t('license.backToApp')}
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}

export function FirstAdmin({ reload }: { reload: () => Promise<void> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(e.currentTarget);
    try {
      if (data.get('password') !== data.get('repeat')) throw new Error(t('firstAdmin.mismatch'));
      await api('/api/setup', 'POST', {
        name: data.get('name'),
        username: data.get('username'),
        password: data.get('password'),
      });
      await reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="license-layout">
      <aside className="license-rail">
        <Brand />
        <div>
          <div className="license-rail-mark">
            <UserRound size={26} />
          </div>
          <h1>{t('firstAdmin.ready')}</h1>
          <p>{t('firstAdmin.rail')}</p>
        </div>
        <small>{t('firstAdmin.railFoot')}</small>
      </aside>
      <section className="license-card panel">
        <h2>{t('firstAdmin.title')}</h2>
        <p>{t('firstAdmin.hint')}</p>
        <form className="license-setup" onSubmit={(e) => void submit(e)}>
          <FormField label={t('firstAdmin.name')} required labelFor="first-name">
            <input
              id="first-name"
              name="name"
              autoComplete="name"
              maxLength={180}
              required
              placeholder={t('firstAdmin.namePlaceholder')}
            />
          </FormField>
          <FormField label={t('firstAdmin.username')} required labelFor="first-username">
            <input
              id="first-username"
              name="username"
              dir="ltr"
              autoComplete="username"
              pattern="[a-zA-Z0-9_.\-]{3,60}"
              required
              placeholder={t('firstAdmin.usernamePlaceholder')}
            />
          </FormField>
          <FormField label={t('firstAdmin.password')} required>
            <PasswordField
              name="password"
              label={t('firstAdmin.password')}
              placeholder={t('firstAdmin.passwordPlaceholder')}
              autoComplete="new-password"
              minLength={passwordMinLength}
              maxLength={passwordMaxLength}
              required
            />
          </FormField>
          <FormField label={t('firstAdmin.repeat')} required>
            <PasswordField
              name="repeat"
              label={t('firstAdmin.repeat')}
              placeholder={t('firstAdmin.repeatPlaceholder')}
              autoComplete="new-password"
              minLength={passwordMinLength}
              maxLength={passwordMaxLength}
              required
            />
          </FormField>
          {error && <ErrorBox text={error} />}
          <button className="btn primary" disabled={busy}>
            {t('firstAdmin.submit')}
          </button>
        </form>
        <Link className="text-btn" to="/license">
          {t('firstAdmin.licenseLink')}
        </Link>
      </section>
    </main>
  );
}
