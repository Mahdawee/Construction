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
import '@fontsource-variable/noto-sans-arabic';
import '@fontsource-variable/noto-naskh-arabic';
import '@fontsource-variable/cairo';
import './style.css';
import { api, message, type Scope, type Session } from './api';
import { Brand, Empty, ErrorBoundary, ErrorBox, Loading } from './ui';
import { Shell, Login } from './shell';
import { Dashboard } from './dashboard';
import { LicenseBoundary, FirstAdmin } from './activation';
import { PreferencesProvider, usePrefs } from './prefs';
import { BrandProvider } from './brand';
import { useI18n } from './i18n';
import { canOpen, homeFor } from './nav';

// The dashboard is the first screen almost every visit needs, so it ships with the shell. The
// record forms, the reports, the settings and the user manager are big and rarely opened together,
// so each one arrives as its own chunk the first time a page asks for it: a cold start no longer
// downloads code for screens the office is not looking at.
const Records = lazy(() => import('./records').then((m) => ({ default: m.Records })));
const AccountStatement = lazy(() => import('./records').then((m) => ({ default: m.AccountStatement })));
const Reports = lazy(() => import('./operations').then((m) => ({ default: m.Reports })));
const CashBookPage = lazy(() => import('./operations').then((m) => ({ default: m.CashBookPage })));
const Users = lazy(() => import('./admin').then((m) => ({ default: m.Users })));
const Audit = lazy(() => import('./admin').then((m) => ({ default: m.Audit })));
const Profile = lazy(() => import('./admin').then((m) => ({ default: m.Profile })));
const AppSettings = lazy(() => import('./settings').then((m) => ({ default: m.AppSettings })));
const SettlementPage = lazy(() => import('./settlement').then((m) => ({ default: m.SettlementPage })));
const RatesPage = lazy(() => import('./rates').then((m) => ({ default: m.RatesPage })));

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
/**
 * The page a visit closed in, for «صفحهٔ شروع = آخرین صفحه».
 *
 * It used to write nothing at all: the setting was stored, translated and read — and both of its
 * answers opened wherever the browser happened to be. Only a page of the workspace is remembered
 * (never the licence screen, the sign-in or a setup form), so restoring the last page cannot drop a
 * reader into a screen that no longer applies to them.
 *
 * The dashboard is the one page that is erased rather than written. It is where every visit starts,
 * so it used to be skipped — and a skipped page left the previous one behind: opening the wage list,
 * returning to the dashboard and reloading the site reopened the wage list, a screen the reader had
 * already left. Erasing the note on the dashboard means «آخرین صفحه» is the page the visit really
 * closed in.
 */
const LAST_PAGE = 'bonyaad_last_page';
const SKIP_PAGES = ['/license', '/login', '/setup'];
/**
 * A page this role may not open does not exist for it.
 *
 * The rail already hides those pages, but an address can arrive from a bookmark, a link somebody
 * sent, or the browser's own back button. Rendering the route and letting the page say «دسترسی
 * ندارید» is how a project manager used to reach the company card, the user list and the activity
 * log: a screen that existed only to refuse them. The guard answers the same way the router answers
 * any address that is not a page — «چنین صفحه‌ای نیست» — so there is nothing to click through to.
 */
function Guarded({
  role,
  children,
}: {
  role: Session['user'] extends null ? never : NonNullable<Session['user']>['role'];
  children: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const { t } = useI18n();
  // The workspace's front door is the dashboard for the roles that read it. The project manager has
  // no dashboard — the office asked for that — so `/` is a redirect to the first page he records at,
  // never a «یافت نشد» card. `homeFor` reads that address from his own rail.
  if (pathname === '/') {
    const home = homeFor(role);
    if (home !== '/') return <Navigate to={home} replace />;
  }
  if (canOpen(pathname, role)) return <>{children}</>;
  return (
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
  );
}
function rememberPage(path: string) {
  if (!path || SKIP_PAGES.some((p) => path.startsWith(p))) return;
  try {
    if (path === '/') sessionStorage.removeItem(LAST_PAGE);
    else sessionStorage.setItem(LAST_PAGE, path);
  } catch {
    /* A private window may refuse storage; the dashboard is still one click away. */
  }
}
function readLastPage(): string {
  try {
    const saved = sessionStorage.getItem(LAST_PAGE) ?? '';
    return saved.startsWith('/') && !SKIP_PAGES.some((p) => saved.startsWith(p)) ? saved : '';
  } catch {
    return '';
  }
}

// The offline notice. Registered once, from the entry point, and only in a served production build:
// the installed window has its own server beside it and never loses it, and a development page must
// not claim a cache. It used to be registered from the licence screen, which is also drawn when an
// activation page is due — so a locked installation cached the notice before the app had ever run.
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });

function App() {
  const { t } = useI18n();
  const { prefs, restored, onSession } = usePrefs();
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
  // The tab of the screens that come before the workspace — the licence face, the sign-in screen,
  // the first-admin form, the start-up screen — names the product and nothing else. The shell gives
  // every page of the workspace its own title; without this, signing out left the tab saying
  // «داشبورد — …» over a sign-in form.
  useEffect(() => {
    if (!session?.user) document.title = t('app.name');
  }, [session, t]);
  const setProject = useCallback((p: Scope) => {
    setCurrent(p);
    if (p === null) localStorage.removeItem('bonyaad_project');
    else localStorage.setItem('bonyaad_project', String(p));
  }, []);
  // A link can name the scope it wants. Without reading it, opening such a link in a fresh tab
  // landed on whichever project the store remembered — a list that was not the one the link meant.
  // It is read on the first render only: after that the header's picker is the one place that
  // decides, and the address keeps carrying the scope the reader arrived with.
  const firstSearch = useRef(useLocation().search);
  useEffect(() => {
    const asked = new URLSearchParams(firstSearch.current).get('project');
    if (asked == null || asked === '') return;
    if (asked === 'all') setProject('all');
    else if (/^\d+$/.test(asked)) setProject(Number(asked));
  }, [setProject]);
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
      // The reader's choice is the latest thing they said, so it is read from the current state
      // first and from the store only when there is none. Reading the store first meant a reload
      // always jumped back to yesterday's project while the header showed the one in memory, and
      // every request carried the project the reader had not chosen.
      let preference: Scope = old;
      if (preference === null) {
        const stored = localStorage.getItem('bonyaad_project');
        preference = stored === 'all' ? 'all' : stored ? Number(stored) : null;
      }
      // «همهٔ پروژه‌ها» is only an answer when there is more than one project to merge; with a single
      // project the merged view and that project are the same figures, and a write would ask for a
      // project it cannot name. A remembered project the reader can no longer open (archived, or
      // taken off their list) falls back to the stand-in project the demo runs on, then to any
      // active one.
      if (preference === 'all') return data.projects.length > 1 ? 'all' : (data.projects[0]?.id ?? null);
      const active =
        (data.demo ? data.projects.find((p) => p.name === 'مجتمع مسکونی آفتاب') : null) ??
        data.projects.find((p) => p.status === 'active');
      return data.projects.some((p) => p.id === preference)
        ? preference
        : (active?.id ?? data.projects[0]?.id ?? null);
    });
    return;
  }, []);
  // «صفحهٔ شروع» is a setting of the workspace, not a decoration: it was stored in the office's
  // preferences, translated in three languages, saved to the database — and never read. Both of its
  // answers opened wherever the browser happened to be, and «آخرین صفحه» did not even remember a
  // page. It is read once, after the prefs have been restored, and only for a visit that opened the
  // site itself: a link to a page is a request for that page, so it is never moved.
  const landed = useRef(false);
  const go = useNavigate();
  // The page in the address is remembered on every move, so «آخرین صفحه» is the page the reader had
  // in front of them when they left.
  // The interface settings live with the office, not with this browser, and the store can only be read
  // once somebody is signed in. Until then the provider keeps the local copy and writes nothing.
  useEffect(() => {
    onSession(Boolean(session?.user));
  }, [session?.user, onSession]);
  useEffect(() => {
    if (restored) rememberPage(pathname);
  }, [pathname, restored]);
  useEffect(() => {
    if (landed.current || !restored) return;
    landed.current = true;
    if (pathname !== '/' && pathname !== '') return;
    const last = prefs.startPage === 'remember' ? readLastPage() : '';
    if (last && last !== '/') go(last, { replace: true });
  }, [prefs.startPage, restored, pathname, go]);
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
      <Guarded role={session.user.role}>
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
                  session={session}
                  reload={reload}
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
            {/* The statement of one account: read at the size of a page, printed, and sent on. It
                is a page of the accounts book, so it sits under that address and under its
                audience (see `pages` in `nav.ts`). */}
            <Route
              path="/m/accounts/:id"
              element={<AccountStatement key={String(project)} project={project} />}
            />
            {/* «تصفیه‌حساب»: a party's settlement sheet, read and written on its own page — the form,
                the computed figures and the printed document (see `src/settlement.tsx`). */}
            <Route
              path="/m/settlement"
              element={<SettlementPage key={String(project)} project={project} session={session} />}
            />
            {/* «نرخ روز»: the daily dollar rate book, read and written on its own page. */}
            <Route
              path="/rates"
              element={<RatesPage key={String(project)} project={project} session={session} />}
            />
            <Route
              path="/reports"
              element={<Reports key={String(project)} project={project} session={session} />}
            />
            {/* The day book as its own page: the manager's rail lists it beside the reports, and a
                line in a menu has to land on a page, not on a tab behind another one. */}
            <Route
              path="/cashbook"
              element={<CashBookPage key={String(project)} project={project} session={session} />}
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
      </Guarded>
    </Shell>
  );
}
createRoot(document.getElementById('root')!).render(
  // The boundary sits outside every provider and every screen: whatever throws, the reader gets a
  // sentence and a reload button instead of the white page that started this.
  <ErrorBoundary>
    <BrandProvider>
      <PreferencesProvider>
        <BrowserRouter>
          <LicenseBoundary>
            <App />
          </LicenseBoundary>
        </BrowserRouter>
      </PreferencesProvider>
    </BrandProvider>
  </ErrorBoundary>,
);
