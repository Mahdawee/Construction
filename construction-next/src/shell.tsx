import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  CircleHelp,
  Gauge,
  LogOut,
  MapPin,
  Menu,
  Minus,
  Plus,
  RotateCw,
  Settings,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import { roles } from '../shared/catalog';
import { api, message, query, scopeValue, useRemote, type Scope, type Session } from './api';
import { Brand, ErrorBox, FormField, initials, OnwardArrow, PasswordField, Select } from './ui';
import { useI18n } from './i18n';
import { canOpen, icons, pages, railFor, sectionOf, titles } from './nav';
import { useLicenseStatus } from './activation';
import { usePrefs } from './prefs';
import { LicenseBanner } from './license-banner';
import {
  arrive,
  canGoBack as stepsCanGoBack,
  canGoForward as stepsCanGoForward,
  readSteps,
  type NavSteps,
} from './steps';
import { stepZoom, WHEEL_PER_STEP, ZOOM_DEFAULT, ZOOM_STEPS, zoomPercent } from './zoom';
import type { Key } from './i18n/messages';

// The rail is *derived*, not written twice: `src/nav.ts` holds every page, who may open it and where
// it sits, and both this file and the router read that one list. A page a role may not open is never
// drawn, and typing its address does not render it either — before this, the rail hid the
// housekeeping pages from a project manager while `/m/company` still opened a card that said
// «دسترسی ندارید», and the supervisor of the site was shown money pages nobody had opened for him.
const groups = railFor;

const NAV_STEPS = 'bonyaad_nav_steps';
function storedSteps(): NavSteps {
  try {
    return readSteps(JSON.parse(sessionStorage.getItem(NAV_STEPS) || 'null'));
  } catch {
    /* A private window may refuse storage; the list then lives for this visit only. */
    return readSteps(null);
  }
}
function saveSteps(steps: NavSteps) {
  try {
    sessionStorage.setItem(NAV_STEPS, JSON.stringify(steps));
  } catch {
    /* See above: the arrows still work, only the memory across a reload is lost. */
  }
}

export function Shell({
  session,
  project,
  setProject,
  reload,
  children,
}: {
  session: Session;
  project: Scope;
  setProject: (p: Scope) => void;
  reload: () => Promise<void>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false),
    [narrow, setNarrow] = useState(() => localStorage.getItem('bonyaad_nav') === 'small'),
    [menu, setMenu] = useState(''),
    [err, setErr] = useState('');
  // The rail is one flat list of pages with a single sub-caption for the settings — there is no
  // folder to fold except that caption. Only the settings caption remembers being closed; the main
  // list is always open, so the rail reads at a glance without a click.
  const [folded, setFolded] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bonyaad_nav_folded') === 'closed';
    } catch {
      return false;
    }
  });
  const toggleFold = () =>
    setFolded((old) => {
      const next = !old;
      try {
        localStorage.setItem('bonyaad_nav_folded', next ? 'closed' : 'open');
      } catch {
        /* A private window may refuse storage; folding still works for this visit. */
      }
      return next;
    });
  const { prefs, update } = usePrefs();
  const { pathname, search, key: locationKey } = useLocation(),
    nav = useNavigate(),
    menus = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState(storedSteps);
  useEffect(() => {
    setSteps((prev) => {
      const { next, changed } = arrive(prev, locationKey, pathname);
      if (changed) saveSteps(next);
      return next;
    });
  }, [locationKey, pathname]);
  const canGoBack = stepsCanGoBack(steps);
  const canGoForward = stepsCanGoForward(steps);
  // The zoom: a ladder step from either button, one rung per wheel notch, and the percentage itself
  // returns to ۱۰۰٪. Ctrl+wheel is listened for on the window, not a box, so it works anywhere the
  // reader happens to be pointing — including over the rail and over a dialog.
  const zoom = prefs.zoom;
  const zoomBy = (direction: 1 | -1) => update({ zoom: stepZoom(prefs.zoom, direction) });
  useEffect(() => {
    let acc = 0;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.deltaY === 0) return;
      // `preventDefault` is only honoured on a listener registered with `passive: false`; without it
      // the browser's own page zoom runs on top of this one.
      e.preventDefault();
      acc += e.deltaY;
      if (Math.abs(acc) < WHEEL_PER_STEP) return;
      // A wheel notch is one rung. Sign: down (positive) is farther/smaller, like every browser.
      zoomBy(acc < 0 ? 1 : -1);
      acc = 0;
    };
    window.addEventListener('wheel', wheel, { passive: false });
    return () => window.removeEventListener('wheel', wheel);
  });
  // The section a page belongs to, and — when the page is more than its address — the address of
  // that section. A statement (`/m/accounts/4`) is read inside the accounts book: it lights that line
  // and wears its name, instead of landing on «فضای کاری» with nothing highlighted.
  const section = sectionOf(pathname);
  useEffect(() => {
    setOpen(false);
    setMenu('');
    window.scrollTo(0, 0);
  }, [pathname, search]);
  useEffect(() => {
    const handle = (e: PointerEvent) => {
      if (!menus.current?.contains(e.target as Node)) setMenu('');
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu('');
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handle);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', handle);
      document.removeEventListener('keydown', key);
    };
  }, []);
  const i18n = useI18n();
  const { t, tt } = i18n;
  const todayLabel = i18n.date(new Date());
  // The licence badge reads the state the boundary already polls and keeps current (it refreshes
  // on focus and on expiry). Asking the gate a second time from here was the same question twice.
  const { status: license } = useLicenseStatus();
  // The bell's dot means «a bill is waiting for a review», so it is drawn from a count, never from
  // the fact that the bell exists. The count follows the header's scope — the same variables the
  // link below carries — and is re-read on every move through the workspace, so a bill reviewed on
  // the expenses page does not leave the dot lit behind it.
  // `waitingAt` counts the moves through the workspace: `useRemote` re-reads whenever it changes, so
  // the dot is right after a review, an archive or a new bill without the header polling on a timer.
  const [waitingAt, setWaitingAt] = useState(0);
  const firstVisit = useRef(true);
  useEffect(() => {
    if (firstVisit.current) {
      firstVisit.current = false;
      return;
    }
    setWaitingAt((n) => n + 1);
  }, [pathname, search]);
  const waiting = useRemote<{ pending: number }>(
    `/api/pending-reviews${query({ project: scopeValue(project) })}`,
    waitingAt,
  );
  const pendingCount = waiting.data?.pending ?? 0;
  const user = session.user!,
    rail = groups(user.role),
    // `all` (or no project at all) is the merged view: the reader is looking at the whole company,
    // and the picker says so instead of naming a site whose figures are not the ones on screen.
    merged = project === 'all' || project === null;
  // The rail is one flat list with one branch under it: every page of the «admin» group — the
  // settings, the profile, the licence, the company card, the projects, the categories, the currency
  // houses, the users and the activity log — sits under the single «تنظیمات برنامه» caption, and
  // everything else sits above it with no caption at all. The admin pages are read from `pages`
  // (one list, `canOpen` filtered for the role) rather than assembled from two rails, so the branch
  // says exactly what the router will open and never repeats a page.
  const adminOrder = ['/settings', '/profile', '/license'];
  const adminEntries = pages
    .filter((p) => p.group === 'admin' && !p.url.includes('/:') && canOpen(p.url, user.role))
    .sort((a, b) => (adminOrder.indexOf(a.url) + 1 || 99) - (adminOrder.indexOf(b.url) + 1 || 99))
    .map(
      (p) =>
        [p.url, p.url, titles[p.url]!, icons[p.url] ?? Settings] as [string, string, Key, typeof Settings],
    );
  const railEntries = rail.flatMap((g) => g.entries);
  const mainEntries = railEntries.filter(([url]) => !adminEntries.some(([x]) => x === url));
  const holdsAdmin = adminEntries.some(([url]) => url === section);
  const active = railEntries.find((x) => x[0] === section);
  const page = t(active ? active[2] : (titles[section] ?? 'nav.workspace'));
  // One tab, one name: «رسیدات پول — بنیاد» rather than a tab that keeps saying whatever the page
  // was called when the window opened. It follows the office's own name as well, so a renamed
  // installation says its name here before anything else on screen is read.
  useEffect(() => {
    document.title = `${page} — ${t('app.name')}`;
  }, [page, t]);
  const logout = async () => {
    setErr('');
    try {
      await api('/api/logout', 'POST');
      sessionStorage.setItem('bonyaad_demo_exit', '1');
      await reload();
      nav('/');
    } catch (e) {
      setErr(message(e));
    }
  };
  return (
    <div className={`shell ${narrow ? 'min-nav' : ''}`}>
      {/* The rail is thirty-odd links deep, and every page repeats it: a keyboard reader had to tab
          through all of it to reach the page they had already opened. This is the first thing in
          the tab order and it is invisible until it takes focus. It focuses the page's own <main>
          rather than pointing at an id, because each screen owns its own main. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          const main = document.querySelector('main');
          if (!main) return;
          e.preventDefault();
          main.setAttribute('tabindex', '-1');
          main.focus();
        }}
      >
        {t('common.skipToContent')}
      </a>
      {open && <button className="shade" onClick={() => setOpen(false)} aria-label={t('top.closeNav')} />}
      <aside className={`sidebar ${open ? 'visible' : ''}`}>
        <div className="sidebar-top">
          <Link to="/" aria-label={t('nav.dashboard')}>
            <Brand tiny={narrow} />
          </Link>
          <button
            className="icon-btn mobile-close"
            aria-label={t('top.closeNav')}
            onClick={() => setOpen(false)}
          >
            <X size={19} />
          </button>
        </div>
        <nav className="side-nav" aria-label={t('nav.workspace')}>
          {/* One flat list: every page the role may open is a line of its own, in the map's own order.
              The old rail hid the day's pages behind five folder captions, so a reader had to open a
              caption before the menu would say what was in it. Only the settings keep a caption — the
              housekeeping pages are not daily work, and one quiet branch keeps them out of the way
              without hiding the pages themselves. */}
          {mainEntries.map(([url, , labelKey, Icon]) => (
            <NavLink
              key={url}
              // A statement under `/m/accounts` keeps that line marked as the section it is read in;
              // exact matching would leave the rail with nothing highlighted.
              end={url === '/'}
              to={url}
              title={t(labelKey)}
              onClick={() => setOpen(false)}
              className={({ isActive }) => (isActive ? 'nav-link top selected' : 'nav-link top')}
            >
              <Icon size={17} />
              <span>{t(labelKey)}</span>
            </NavLink>
          ))}
          {adminEntries.length > 0 && (
            <div className={`nav-group ${folded ? 'folded' : ''}`}>
              <button
                type="button"
                className={'nav-caption' + (holdsAdmin ? ' holds-page' : '')}
                aria-expanded={!folded}
                aria-controls="nav-app-settings"
                title={t('nav.appSettings')}
                onClick={toggleFold}
              >
                <Settings size={15} />
                <span>{t('nav.appSettings')}</span>
                <ChevronDown className="nav-caret" size={15} />
              </button>
              <div className="nav-items" id="nav-app-settings" hidden={folded}>
                {adminEntries.map(([url, , labelKey, Icon]) => (
                  <NavLink
                    key={url}
                    to={url}
                    title={t(labelKey)}
                    onClick={() => setOpen(false)}
                    className={({ isActive }) => (isActive ? 'nav-link top selected' : 'nav-link top')}
                  >
                    <Icon size={17} />
                    <span>{t(labelKey)}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          )}
        </nav>
        <div className="sidebar-foot">
          <div className="side-foot-icon">
            <ShieldCheck size={17} />
          </div>
          <div>
            <strong>{session.demo ? t('top.demoWorkspace') : t('top.privateWorkspace')}</strong>
            <small>{t('top.version')}</small>
          </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="topbar" ref={menus}>
          <div className="breadcrumb">
            <button
              className="icon-btn desktop-menu"
              aria-label={t('top.toggleNav')}
              onClick={() =>
                setNarrow((p) => {
                  localStorage.setItem('bonyaad_nav', p ? 'full' : 'small');
                  return !p;
                })
              }
            >
              <Menu size={20} />
            </button>
            <button
              className="icon-btn mobile-menu"
              aria-label={t('top.openNav')}
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <Menu size={20} />
            </button>
            <span>{t('nav.workspace')}</span>
            <span className="crumb-slash">/</span>
            <strong>{page}</strong>
          </div>
          <div className="topbar-steps">
            {/* Back, forward and reload, where every browser puts them: between the menu and the
                page's place in the workspace. A reader moving between a party's file and its
                settlement no longer has to aim for the browser's own small arrows over the app. */}
            <div className="nav-steps" role="group" aria-label={t('top.historyNav')}>
              <button
                type="button"
                className="nav-step"
                aria-label={t('top.back')}
                title={t('top.back')}
                disabled={!canGoBack}
                onClick={() => nav(-1)}
              >
                <ArrowLeft size={17} />
              </button>
              <button
                type="button"
                className="nav-step"
                aria-label={t('top.forward')}
                title={t('top.forward')}
                disabled={!canGoForward}
                onClick={() => nav(1)}
              >
                <ArrowRight size={17} />
              </button>
              <span className="nav-step-sep" aria-hidden="true" />
              <button
                type="button"
                className="nav-step"
                aria-label={t('top.reload')}
                title={t('top.reload')}
                onClick={() => window.location.reload()}
              >
                <RotateCw size={16} />
              </button>
            </div>
            {/* The interface zoom: the same pair of buttons a browser keeps for zoom, with the
                current size between them. The percentage is the reset — one press returns to ۱۰۰٪,
                the way Ctrl+0 does in a browser. */}
            <div className="nav-steps zoom-steps" role="group" aria-label={t('top.zoom')}>
              <button
                type="button"
                className="nav-step"
                aria-label={t('top.zoomOut')}
                title={`${t('top.zoomOut')} (Ctrl+-)`}
                disabled={zoom <= ZOOM_STEPS[0]}
                onClick={() => zoomBy(-1)}
              >
                <Minus size={17} />
              </button>
              <button
                type="button"
                className="zoom-reset"
                aria-label={t('top.zoomReset')}
                title={t('top.zoomReset')}
                onClick={() => update({ zoom: ZOOM_DEFAULT })}
              >
                {t('top.zoomPercent').replace('{n}', i18n.n(zoomPercent(zoom)))}
              </button>
              <button
                type="button"
                className="nav-step"
                aria-label={t('top.zoomIn')}
                title={`${t('top.zoomIn')} (Ctrl++)`}
                disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
                onClick={() => zoomBy(1)}
              >
                <Plus size={17} />
              </button>
            </div>
          </div>
          <div className="top-actions">
            {/* One project control for the whole workspace. «همهٔ پروژه‌ها» is a reading scope —
                the figures are the sum of every project the reader may open and each row keeps its
                own project — while a single project is what every form, receipt and report works on.
                The chosen name says which of the two answers is in force: «همهٔ پروژه‌ها» is itself
                the merged reading, so no second line under the picker is needed to repeat it. */}
            <div className={`project-picker${merged ? ' merged' : ''}`} title={t('top.scopeHint')}>
              <MapPin size={16} />
              <Select
                label={t('top.projectScope')}
                value={project === null ? '' : String(project)}
                onChange={(v) => setProject(v === 'all' ? 'all' : v ? Number(v) : null)}
                align="end"
                options={[
                  ...(session.projects.length === 0
                    ? ([['', t('top.noProject')]] as [string, string][])
                    : []),
                  ...(session.projects.length > 1
                    ? ([['all', t('top.allProjects')]] as [string, string][])
                    : []),
                  ...session.projects.map((p): [string, string] => [String(p.id), p.name]),
                ]}
              />
            </div>
            <button
              className="icon-btn bell"
              aria-label={t('top.notifications')}
              aria-expanded={menu === 'bell'}
              onClick={() => setMenu((v) => (v === 'bell' ? '' : 'bell'))}
            >
              <Bell size={19} />
              {/* The dot is a fact, not decoration: it appears only while the queue is non-empty,
                  and the same number is read out to a screen reader. */}
              {pendingCount > 0 && (
                <>
                  <i />
                  <span className="visually-hidden">
                    {t('top.pendingCount').replace('{n}', String(pendingCount))}
                  </span>
                </>
              )}
            </button>
            <button
              className="user-button"
              aria-label={t('top.account')}
              aria-expanded={menu === 'user'}
              onClick={() => setMenu((v) => (v === 'user' ? '' : 'user'))}
            >
              <span className="avatar">{initials(user.name)}</span>
              <span className="user-meta">
                <strong>{user.name}</strong>
                <small>{tt(roles.find(([r]) => r === user.role)?.[1] ?? user.role)}</small>
              </span>
              <ChevronDown className="user-chevron" size={14} />
            </button>
            {menu === 'user' && (
              <div className="top-pop">
                <div className="pop-note">
                  {t('top.myProfile')} · {user.username}
                </div>
                <Link to="/profile">
                  <UserRound size={17} /> {t('top.myProfile')}
                </Link>
                <Link to="/settings">
                  <Settings size={17} /> {t('nav.appSettings')}
                </Link>
                {!session.demo && (
                  <Link to="/license">
                    <ShieldCheck size={17} /> {t('top.license')}
                  </Link>
                )}
                <button onClick={logout}>
                  <LogOut size={17} /> {t('top.signOut')}
                </button>
                {err && <ErrorBox text={err} />}
              </div>
            )}
            {menu === 'bell' && (
              <div className="top-pop notify">
                <div className="pop-note">{t('top.followUp')}</div>
                {/* The bell follows the header's scope. The link carries that scope with it: the
                    records page reads its project from the header, and a reader who opens this
                    link in a tab of its own used to land on whichever project the store remembered
                    — a list that is not the set the tile counted. */}
                <Link
                  to={`/m/expenses?status=pending&project=${project === 'all' ? 'all' : (project ?? '')}`}
                >
                  <Bell size={16} /> {t('top.pendingReviews')} <OnwardArrow size={15} />
                </Link>
                <span className="pop-note">
                  {todayLabel} <small className="date-alt">{i18n.otherDate(new Date())}</small>
                </span>
              </div>
            )}
          </div>
        </header>
        {prefs.licenseBanner && <LicenseBanner status={license} />}
        {children}
        <footer className="footer">
          <span>{t('footer.rights')}</span>
          <Link to="/settings">
            <CircleHelp size={15} /> {t('footer.account')}
          </Link>
        </footer>
      </div>
    </div>
  );
}
export function Login({ demo, reload }: { demo: boolean; reload: () => Promise<void> }) {
  const { t } = useI18n();
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    // A password typed with Caps Lock on is the commonest reason a correct password is refused, and
    // the field shows dots: the reader cannot see why. The hint appears while the key is on.
    [caps, setCaps] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function sign(asDemo: boolean) {
    setBusy(true);
    setError('');
    try {
      await api(asDemo ? '/api/demo' : '/api/login', 'POST', asDemo ? undefined : { username, password });
      sessionStorage.removeItem('bonyaad_demo_exit');
      await reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-layout">
      <section className="login-art">
        <Brand />
        <div className="login-mission">
          <span>{t('login.hero')}</span>
          <h1>{t('login.headline')}</h1>
          <p>{t('login.lead')}</p>
        </div>
      </section>
      <section className="login-side">
        <div className="login-form">
          <div className="login-mobile-brand">
            <Brand />
          </div>
          <div className="login-icon">
            <Gauge size={26} />
          </div>
          <h2>{t('login.title')}</h2>
          <p>{t('login.subtitle')}</p>
          {error && <ErrorBox text={error} />}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sign(false);
            }}
          >
            {/* The placeholder is an example of the shape the field wants, not the field's name: a
                bare «username» in Latin letters inside a Dari card said nothing to a reader who was
                not sure whether to type a name, an e-mail or a number. The password field had no
                placeholder at all, so it read as the one field on the card with nothing to say. */}
            <FormField label={t('login.username')} required labelFor="login-user">
              <input
                id="login-user"
                dir="ltr"
                autoComplete="username"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                inputMode="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t('login.usernamePlaceholder')}
              />
            </FormField>
            <FormField label={t('login.password')} required>
              {/* The field carries its own `aria-label` and its own reveal button, so the caption
                  names it on screen and the control names itself to a screen reader. */}
              <PasswordField
                value={password}
                onChange={setPassword}
                label={t('login.password')}
                placeholder={t('login.passwordPlaceholder')}
                required
                onCaps={setCaps}
              />
            </FormField>
            {/* A short reminder about why the password the reader knows is being refused. It sits
                under both fields rather than inside the password field, so showing it cannot move
                the field the caret is in. */}
            {caps && (
              <div className="password-caps" role="status">
                <span aria-hidden="true">⇪</span> {t('common.capsLock')}
              </div>
            )}
            <button className="btn primary login-submit" disabled={busy}>
              {busy ? t('login.busy') : t('login.submit')} <OnwardArrow />
            </button>
          </form>
          {!demo && (
            <Link className="text-btn license-login-link" to="/license">
              {t('nav.license')}
            </Link>
          )}
          {demo && (
            <button className="btn demo-login" onClick={() => void sign(true)} disabled={busy}>
              {t('login.demo')}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
