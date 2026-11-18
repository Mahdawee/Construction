import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes, useParams } from 'react-router-dom';
import '@fontsource-variable/vazirmatn';
import '@fontsource-variable/inter';
import './style.css';
import { api, message, type Session } from './api';
import { Brand, Empty, ErrorBox, Loading } from './ui';
import { Shell, Login } from './shell';
import { Dashboard } from './dashboard';
import { Records } from './records';
import { Attendance, Reports } from './operations';
import { Audit, Profile, Users } from './admin';
import { LicenseBoundary, FirstAdmin } from './activation';
import { PreferencesProvider } from './prefs';
import { AppSettings } from './settings';
import { useI18n } from './i18n';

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
      <Routes>
        <Route path="/" element={<Dashboard project={project} role={session.user.role} />} />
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
