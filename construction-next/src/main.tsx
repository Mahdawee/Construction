import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import '@fontsource-variable/vazirmatn';
import '@fontsource-variable/inter';
import './style.css';
import { api, message, type Scope, type Session } from './api';
import { Brand, Empty, ErrorBox, Loading } from './ui';
import { Shell, Login } from './shell';
import { Dashboard } from './dashboard';
import { LicenseBoundary, FirstAdmin } from './activation';
import { PreferencesProvider, usePrefs } from './prefs';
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
  project: Scope;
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
  const { prefs, restored } = usePrefs();
  const { pathname } = useLocation();
  const fallback = (
    <main className="page">
      <Loading label={t('common.loading')} />
    </main>
  );
  const [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState(''),
    // The header's one project control: a project, every project the reader can see, or nothing yet.
    // It is remembered between visits, so the office opens on the site it was working in yesterday.
    [project, setCurrent] = useState<Scope>(null);
  const setProject = (p: Scope) => {
    setCurrent(p);
    if (p === null) localStorage.removeItem('bonyaad_project');
    else localStorage.setItem('bonyaad_project', String(p));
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
      const stored = localStorage.getItem('bonyaad_project');
      // A remembered choice survives a reload, including the deliberate "every project" one. A
      // remembered project the reader can no longer open (archived, or taken off their list) falls
      // back to the stand-in project the demo runs on, then to any active one.
      const preference = old ?? (stored === 'all' ? 'all' : stored ? Number(stored) : null);
      if (preference === 'all') return data.projects.length ? 'all' : null;
      const active =
        (data.demo ? data.projects.find((p) => p.code === 'PR-104') : null) ??
        data.projects.find((p) => p.status === 'active');
      return data.projects.some((p) => p.id === preference)
        ? preference
        : (active?.id ?? data.projects[0]?.id ?? null);
    });
    return;
  }, []);
  // «صفحهٔ شروع» is a setting of the workspace, not a decoration: it was stored in the office's
  // preferences, translated in three languages, saved to the database — and never read, so both of its
  // answers opened wherever the browser happened to be. It is read once, after the prefs have been
  // restored, and only when the visit opened the site itself (no page of it): «همیشه داشبورد» sends
  // that visit to the dashboard, and «آخرین صفحه» leaves the address alone. A link to a page is a
  // request for that page, so it is never redirected.
  const landed = useRef(false);
  const go = useNavigate();
  useEffect(() => {
    if (landed.current || !restored) return;
    landed.current = true;
    if (prefs.startPage === 'dashboard' && (pathname === '/' || pathname === ''))
      go('/', { replace: true });
  }, [prefs.startPage, restored, go, pathname]);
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
          <Route
            path="/"
            element={
              <Dashboard
                project={project}
                setProject={setProject}
                projects={session.projects}
                role={session.user.role}
              />
            }
          />
          {/* A saved bookmark to the sign-in or setup page, opened by someone already signed in,
              used to fall through to "page not found". It belongs on the workspace instead. */}
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/setup" element={<Navigate to="/" replace />} />
          <Route
            path="/m/:kind"
            element={<RecordRoute project={project} session={session} reload={() => reload()} />}
          />
          <Route path="/attendance" element={<Attendance project={project} session={session} />} />
          <Route
            path="/reports"
            element={<Reports key={String(project)} project={project} session={session} />}
          />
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
