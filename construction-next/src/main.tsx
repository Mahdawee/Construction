import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes, useParams } from 'react-router-dom';
import '@fontsource-variable/vazirmatn';
import '@fontsource-variable/inter';
import './style.css';
import { api, message, type Session } from './api';
import { Brand, Empty, ErrorBox, Loading } from './ui';
import { Shell, Login } from './shell';
import { Dashboard } from './dashboard';
import { LicenseBoundary, FirstAdmin } from './activation';
import { PreferencesProvider } from './prefs';
import { useI18n } from './i18n';

// The dashboard is the first screen almost every visit needs, so it ships with the shell. The
// record forms, the reports, the settings and the user manager are big and rarely opened together,
// so each one arrives as its own chunk the first time a page asks for it: a cold start no longer
// downloads code for screens the office is not looking at.
const Records = lazy(() => import('./records').then((m) => ({ default: m.Records })));
const Attendance = lazy(() => import('./operations').then((m) => ({ default: m.Attendance })));
const Reports = lazy(() => import('./operations').then((m) => ({ default: m.Reports })));
const Users = lazy(() => import('./admin').then((m) => ({ default: m.Users })));
const Audit = lazy(() => import('./admin').then((m) => ({ default: m.Audit })));
const Profile = lazy(() => import('./admin').then((m) => ({ default: m.Profile })));
const AppSettings = lazy(() => import('./settings').then((m) => ({ default: m.AppSettings })));

function RecordRoute({
  project,
  session,
  reload,
}: {
  project: number | null;
  session: Session;
  reload: () => Promise<void>;
}) {
  const { kind } = useParams();
  return (
    <Records
      key={`${kind}:${project}`}
      kind={kind ?? ''}
      project={project}
      session={session}
      onReload={reload}
    />
  );
}
function App() {
  const { t } = useI18n();
  const fallback = (
    <main className="page">
      <Loading label={t('common.loading')} />
    </main>
  );
  const [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState(''),
    [project, setCurrent] = useState<number | null>(null);
  const setProject = (p: number | null) => {
    setCurrent(p);
    if (p) localStorage.setItem('bonyaad_project', String(p));
  };
  const reload = useCallback(async (auto = false) => {
    let data = await api<Session>('/api/session');
    if (auto && data.demo && !data.user && !sessionStorage.getItem('bonyaad_demo_exit')) {
      try {
        await api('/api/demo', 'POST');
        data = await api<Session>('/api/session');
      } catch {
        /* The manual demo button remains available. */
      }
    }
    setSession(data);
    setError('');
    setCurrent((old) => {
      const preference = old ?? Number(localStorage.getItem('bonyaad_project'));
      const active =
        (data.demo ? data.projects.find((p) => p.code === 'PR-104') : null) ??
        data.projects.find((p) => p.status === 'active');
      return data.projects.some((p) => p.id === preference)
        ? preference
        : (active?.id ?? data.projects[0]?.id ?? null);
    });
    return;
  }, []);
  useEffect(() => {
    void reload(true).catch((e) => setError(message(e)));
    const expired = () => {
      sessionStorage.setItem('bonyaad_demo_exit', '1');
      void reload().catch((e) => setError(message(e)));
    };
    window.addEventListener('bonyaad:session-expired', expired);
    return () => window.removeEventListener('bonyaad:session-expired', expired);
  }, [reload]);
  if (!session)
    return (
      <main className="startup">
        <Brand />
        {error ? (
          <ErrorBox text={error} onRetry={() => void reload(true).catch((e) => setError(message(e)))} />
        ) : (
          <Loading label={t('common.startup')} />
        )}
      </main>
    );
  if (session.setupRequired) return <FirstAdmin reload={() => reload()} />;
  if (!session.user) return <Login demo={session.demo} reload={() => reload()} />;
  return (
    <Shell session={session} project={project} setProject={setProject} reload={() => reload()}>
      <Suspense fallback={fallback}>
        <Routes>
          <Route path="/" element={<Dashboard project={project} role={session.user.role} />} />
          {/* A saved bookmark to the sign-in or setup page, opened by someone already signed in,
              used to fall through to "page not found". It belongs on the workspace instead. */}
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/setup" element={<Navigate to="/" replace />} />
          <Route
            path="/m/:kind"
            element={<RecordRoute project={project} session={session} reload={() => reload()} />}
          />
          <Route path="/attendance" element={<Attendance project={project} session={session} />} />
          <Route path="/reports" element={<Reports key={project} project={project} session={session} />} />
          <Route path="/users" element={<Users session={session} onReload={() => reload()} />} />
          <Route path="/audit" element={<Audit session={session} />} />
          <Route path="/profile" element={<Profile session={session} onReload={() => reload()} />} />
          <Route path="/settings" element={<AppSettings session={session} />} />
          <Route
            path="*"
            element={
              <main className="page">
                <Empty
                  title={t('common.notFound')}
                  description={t('common.notFoundHint')}
                  action={
                    <Link className="btn primary" to="/">
                      {t('common.dashboard')}
                    </Link>
                  }
                />
              </main>
            }
          />
        </Routes>
      </Suspense>
    </Shell>
  );
}
createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <BrowserRouter>
      <LicenseBoundary>
        <App />
      </LicenseBoundary>
    </BrowserRouter>
  </PreferencesProvider>,
);
