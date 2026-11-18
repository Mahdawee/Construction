import { useCallback, useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react';
import {
  ArrowRight,
  ClipboardCopy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserRound,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import type { LicenseStatus } from '../shared/licensing';
import { api, message } from './api';
import { Brand, ErrorBox, Loading } from './ui';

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
const kabuli = new Intl.DateTimeFormat('fa-AF-u-ca-persian', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kabul',
});
const dates = (seconds: number) => kabuli.format(new Date(seconds * 1000)) + ' (کابل)';
const reasons: Record<LicenseStatus['reason'], string> = {
  demo: 'فضای آزمایشی',
  active: 'مجوز فعال است',
  missing: 'فعال‌سازی بنیاد',
  expired: 'مهلت مجوز تمام شد',
  revoked: 'مجوز لغو شده است',
  clock: 'ساعت دستگاه را بررسی کنید',
  integrity: 'وضعیت محلی مجوز معتبر نیست',
};
const guidance: Partial<Record<LicenseStatus['reason'], string>> = {
  missing: 'تا دریافت مجوز امضاشده ورود و اطلاعات کاری در دسترس نیست.',
  expired: 'سقف هر نوبت اعتبار ۲۴ ساعت است. تمدید آنلاین را بررسی کنید یا فایل تازه بگیرید.',
  revoked: 'صادرکننده مجوز این نصب را لغو کرده است. با کارفرما تماس بگیرید.',
  clock: 'ساعت، تاریخ و همگام‌سازی دستگاه یا سرور را بررسی کنید. سپس وضعیت را تازه کنید.',
  integrity:
    'فایل‌های وضعیت را دستکاری یا حذف نکنید. از مسئول نصب بخواهید وضعیت را با صادرکننده بررسی کند.',
};

export function LicenseBoundary({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<LicenseStatus | null>(null),
    [error, setError] = useState('');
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
    if (status?.mode !== 'licensed' || !status.active || !status.remainingSeconds) return;
    const timer = setTimeout(() => {
      setStatus(null);
      void refresh();
    }, status.remainingSeconds * 1000);
    return () => clearTimeout(timer);
  }, [status, refresh]);
  useEffect(() => {
    if (import.meta.env.PROD && status && !status.desktop && 'serviceWorker' in navigator)
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, [status?.desktop, status?.mode]);
  if (!status)
    return (
      <main className="startup">
        <Brand />
        {error ? (
          <ErrorBox text={error} onRetry={() => void refresh()} />
        ) : (
          <Loading label="در حال بررسی مجوز نصب…" />
        )}
      </main>
    );
  // A local installation must activate before the first admin exists, so /license cannot be
  // skipped by navigating away; the standalone demo simply shows the activation card.
  if (status.mode === 'licensed' && status.desktop && !status.active)
    return <Activation status={status} refresh={refresh} />;
  if (status.mode === 'licensed' && (!status.active || location.pathname === '/license'))
    return <Activation status={status} refresh={refresh} />;
  return children;
}
function Activation({ status, refresh }: { status: LicenseStatus; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [note, setNote] = useState('');
  const keyInput = useRef<HTMLInputElement>(null),
    [file, setFile] = useState<File | null>(null);
  const run = async (fn: () => Promise<LicenseStatus>, importing = false) => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      const result = await fn();
      setNote(
        result.active
          ? importing
            ? 'فایل مجوز پذیرفته شد.'
            : 'مجوز فعلی معتبر است.'
          : 'مجوز معتبر تازه دریافت نشد. تاریخ، اتصال یا فایل مجوز را بررسی کنید.',
      );
      if (importing) setFile(null);
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!status.machineKey) return;
    try {
      await navigator.clipboard.writeText(status.machineKey);
      setNote('Machine Key کاپی شد.');
    } catch {
      keyInput.current?.focus();
      keyInput.current?.select();
      setNote('کلید انتخاب شد؛ Ctrl+C را بزنید.');
    }
  };
  return (
    <main className="license-layout">
      <aside className="license-rail">
        <Brand />
        <div>
          <div className="license-rail-mark">
            <KeyRound size={26} />
          </div>
          <h1>مجوز نصب</h1>
          <p>دسترسی به دفتر مالی تنها با مجوز معتبر همین نصب باز می‌شود.</p>
        </div>
        <small>بنیاد · حفاظت از فضای کاری</small>
      </aside>
      <section className="license-card panel" aria-labelledby="license-heading">
        <span className={`license-pill ${status.active ? 'ok' : 'wait'}`}>
          {status.active ? <ShieldCheck size={16} /> : <KeyRound size={16} />}{' '}
          {status.active ? 'فعال' : 'قفل'}
        </span>
        <h2 id="license-heading">{reasons[status.reason]}</h2>
        <p>
          {status.mode === 'demo'
            ? 'این یک فضای نمایشی است. برای دیدن جریان واقعی مجوز، برنامه را با گزینهٔ مجوز اجرا کنید.'
            : (guidance[status.reason] ?? 'مدت اعتبار این نوبت و روش تمدید را در پایین بررسی کنید.')}
        </p>
        <div className="license-info">
          <label htmlFor="machine-key">
            کلید دستگاه / <span dir="ltr">Machine Key</span>
          </label>
          <div className="license-copy">
            <input id="machine-key" ref={keyInput} dir="ltr" readOnly value={status.machineKey ?? ''} />
            <button type="button" className="btn" onClick={() => void copy()} aria-label="کاپی کلید دستگاه">
              <ClipboardCopy size={17} /> کاپی
            </button>
          </div>
          <small>
            {status.desktop
              ? 'این کلید را برای کارفرما بفرستید. کلید به‌تنهایی مجوز نیست.'
              : 'این کلید مربوط به میزبان نصب است، نه کمپیوتر مراجعه‌کننده. مسئول سرور باید مجوز را وارد کند.'}
          </small>
          {status.fingerprint && (
            <small>
              اثر انگشت ناشر: <code dir="ltr">{status.fingerprint}</code>
            </small>
          )}
        </div>
        <dl className="license-times">
          <div>
            <dt>اعتبار فعلی تا</dt>
            <dd>{status.expiresAt ? dates(status.expiresAt) : '—'}</dd>
          </div>
          <div>
            <dt>روش تمدید</dt>
            <dd>{status.renewal === 'automatic' ? 'آنلاین با فایل پشتیبان' : 'فایل تازه از کارفرما'}</dd>
          </div>
        </dl>
        {status.canImport && (
          <form
            className="license-import"
            onSubmit={(e) => {
              e.preventDefault();
              if (file)
                void run(async () => {
                  if (file.size > 12_000) throw new Error('حجم فایل مجوز نامعتبر است.');
                  return api<LicenseStatus>('/api/license/import', 'POST', { file: await file.text() });
                }, true);
            }}
          >
            <label htmlFor="activation-file">فایل فعال‌سازی امضاشده</label>
            <input
              id="activation-file"
              type="file"
              accept=".bonyaad-license,.json"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              disabled={busy}
            />
            <button className="btn primary" disabled={!file || busy}>
              <Upload size={17} /> وارد کردن فایل
            </button>
          </form>
        )}
        {error && <ErrorBox text={error} />}
        {note && (
          <small className="license-note" role="status">
            {note}
          </small>
        )}
        <div className="row-actions">
          {status.renewal === 'automatic' ? (
            <button
              className="btn"
              disabled={busy}
              onClick={() => void run(() => api<LicenseStatus>('/api/license/renew', 'POST'))}
            >
              <RefreshCw size={16} /> بررسی تمدید آنلاین
            </button>
          ) : (
            <button className="btn" disabled={busy} onClick={() => void refresh()}>
              <RefreshCw size={16} /> بررسی دوباره
            </button>
          )}
          {status.active && (
            <Link className="btn" to="/">
              <ArrowRight size={17} /> بازگشت به برنامه
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
export function FirstAdmin({ reload }: { reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const data = new FormData(e.currentTarget);
    try {
      if (data.get('password') !== data.get('repeat')) throw new Error('تکرار رمز عبور یکسان نیست.');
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
          <h1>آماده‌سازی دفتر</h1>
          <p>این نصب فعال است. برای شروع، حساب مسئول بنیاد را بسازید.</p>
        </div>
        <small>به‌جای حساب مشترک برای هر کاربر حساب جدا بسازید.</small>
      </aside>
      <section className="license-card panel">
        <h2>ایجاد مدیر نخست</h2>
        <p>این مرحله فقط در نصب محلی خالی و بعد از فعال‌سازی نمایش داده می‌شود.</p>
        <form className="license-setup" onSubmit={(e) => void submit(e)}>
          <label>
            نام مدیر
            <input name="name" autoComplete="name" maxLength={180} required />
          </label>
          <label>
            نام کاربری
            <input
              name="username"
              dir="ltr"
              autoComplete="username"
              pattern="[a-zA-Z0-9_.\-]{3,60}"
              required
            />
          </label>
          <label>
            رمز عبور
            <input
              name="password"
              dir="ltr"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={160}
              required
            />
          </label>
          <label>
            تکرار رمز عبور
            <input
              name="repeat"
              dir="ltr"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={160}
              required
            />
          </label>
          {error && <ErrorBox text={error} />}
          <button className="btn primary" disabled={busy}>
            ساخت حساب مدیر
          </button>
        </form>
        <Link className="text-btn" to="/license">
          وضعیت مجوز دستگاه
        </Link>
      </section>
    </main>
  );
}
