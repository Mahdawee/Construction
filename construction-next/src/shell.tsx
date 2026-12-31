import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  ChevronDown,
  CircleHelp,
  Gauge,
  LogOut,
  MapPin,
  Menu,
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
import { adminExtra, railFor, sectionOf, subPageUrls, titles } from './nav';
import { useLicenseStatus } from './activation';
import { usePrefs } from './prefs';
import { LicenseBanner } from './license-banner';

// The rail is *derived*, not written twice: `src/nav.ts` holds every page, who may open it and where
// it sits, and both this file and the router read that one list. A page a role may not open is never
// drawn, and typing its address does not render it either — before this, the rail hid the
// housekeeping pages from a project manager while `/m/company` still opened a card that said
// «دسترسی ندارید», and the supervisor of the site was shown money pages nobody had opened for him.
const groups = railFor;
/**
 * The folders a first visit starts with shut.
 *
 * The rail is a working menu, not a site map: what a reader opens every hour is a line, what they
 * open every week is a folder. The manager's first six and the six lines of the general rail are
 * lines; «ثبت» and the four areas under the manager's seven are folders, and so are the general
 * rail's own areas. They start folded so the rail opens at a glance, and `railFor` has already
 * dropped the folders that would be empty, so nothing opens onto nothing. The folder holding the
 * page in view opens by itself (see the arrival effect), so a reload never hides where you are.
 */
const FOLDED_AT_START = ['work', 'money', 'site', 'people', 'admin', 'reach', 'register'];

/**
 * The steps a visit has taken inside the workspace, so the top bar can offer **back**, **forward**
 * and **reload** the way a browser does.
 *
 * React Router gives every history entry its own `key` and hands the same key back when the arrow is
 * pressed, so a small list of keys says exactly where the reader stands: how many pages lie behind
 * them (the back arrow is live) and whether they stepped back over a page they can return to (the
 * forward arrow is live). Only one tab's list is kept, in `sessionStorage`, because a new tab starts
 * with its own history; a window that refuses storage simply has a list for this visit.
 */
const NAV_STEPS = 'bonyaad_nav_steps';
const MAX_STEPS = 80;
function readSteps(): { keys: string[]; at: number } {
  try {
    const raw = JSON.parse(sessionStorage.getItem(NAV_STEPS) || 'null');
    if (raw && Array.isArray(raw.keys) && typeof raw.at === 'number') return raw;
  } catch {
    /* A private window may refuse storage; the list then lives for this visit only. */
  }
  return { keys: [], at: -1 };
}
function writeSteps(steps: { keys: string[]; at: number }) {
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
  // A rail group is a folder: it remembers being closed, except that the group holding the page in
  // front of the reader is always open, so collapsing never hides where they are.
  const [folded, setFolded] = useState<Record<string, boolean>>(() => {
    // A first visit opens the rail quiet: the seven things a site manager does every day are lines of
    // their own and are always open, so the folders under them (and the five areas of the general
    // rail) start shut and unfold when asked. That is the difference between a menu that is eighteen
    // lines to scroll and one that is read at a glance. A stored choice always wins, and the effect
    // below opens the folder holding the page in view.
    const first = Object.fromEntries(FOLDED_AT_START.map((id) => [id, true]));
    try {
      const saved = JSON.parse(localStorage.getItem('bonyaad_nav_folded') ?? '{}');
      return saved && typeof saved === 'object' ? { ...first, ...saved } : first;
    } catch {
      return first;
    }
  });
  // A reader arriving for the first time (no stored fold) still has to see the folder they are
  // standing in: the page is in the rail, but behind a shut caption. It is opened once, on mount,
  // and only when there was nothing stored to respect.
  const storedFold = useRef<boolean>(false);
  useEffect(() => {
    try {
      storedFold.current = localStorage.getItem('bonyaad_nav_folded') != null;
    } catch {
      storedFold.current = false;
    }
  }, []);
  const toggleGroup = (id: string) =>
    setFolded((old) => {
      const next = { ...old, [id]: !old[id] };
      try {
        localStorage.setItem('bonyaad_nav_folded', JSON.stringify(next));
      } catch {
        /* A private window may refuse storage; folding still works for this visit. */
      }
      return next;
    });
  const prefs = usePrefs().prefs;
  const { pathname, search, key: locationKey } = useLocation(),
    nav = useNavigate(),
    menus = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState(readSteps);
  useEffect(() => {
    setSteps((prev) => {
      const at = prev.keys.indexOf(locationKey);
      // A key already in the list is a step back or forward to a page already seen: the list is cut
      // at that point, and the pages the reader stepped over stay reachable by the forward arrow.
      if (at >= 0) {
        if (at === prev.keys.length - 1) return prev;
        const next = { keys: prev.keys.slice(0, at + 1), at };
        writeSteps(next);
        return next;
      }
      // A new page: whatever lay ahead of the reader is gone, exactly as a browser forgets it.
      const keys = [...prev.keys.slice(0, prev.at + 1), locationKey];
      const over = Math.max(0, keys.length - MAX_STEPS);
      const next = { keys: keys.slice(over), at: keys.length - 1 - over };
      writeSteps(next);
      return next;
    });
  }, [locationKey]);
  const canGoBack = steps.at > 0;
  const canGoForward = steps.at >= 0 && steps.at < steps.keys.length - 1;
  // The section a page belongs to, and — when the page is more than its address — the address of
  // that section. A statement (`/m/accounts/4`) is read inside the accounts book: it lights that line
  // and wears its name, instead of landing on «فضای کاری» with nothing highlighted.
  const section = sectionOf(pathname);
  // Moving to a page from somewhere else opens the group that holds it, so a link never lands on a
  // page whose section is shut. The first render is skipped: a reload must not undo a fold the
  // reader made, and a folded group still marks its caption when the page inside it is the one in
  // view (see `holdsPage` below), so nothing is ever hidden without a sign.
  const arrived = useRef(pathname);
  useEffect(() => {
    if (arrived.current === pathname && storedFold.current) return;
    arrived.current = pathname;
    const group = rail.find((g) => g.entries.some(([u]) => u === section));
    if (!group) return;
    setFolded((old) => {
      if (old[group.id] !== true) return old;
      const next = { ...old, [group.id]: false };
      try {
        localStorage.setItem('bonyaad_nav_folded', JSON.stringify(next));
      } catch {
        /* A private window may refuse storage; opening still works for this visit. */
      }
      return next;
    });
  }, [pathname]);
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
    // The housekeeping pages — company, sarafi, categories, projects, users, activity log — are the
    // administrator's: they are the only role the server lets read them.
    isAdmin = user.role === 'super_admin',
    rail = groups(user.role),
    // `all` (or no project at all) is the merged view: the reader is looking at the whole company,
    // and the picker says so instead of naming a site whose figures are not the ones on screen.
    merged = project === 'all' || project === null;
  const active = rail.flatMap((g) => g.entries).find((x) => x[0] === section);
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
        <div className="workspace">
          <div className="org-icon">
            {session.company?.logo ? (
              <img src={`/api/file/company/1?v=${session.company.version}`} alt="" />
            ) : (
              <Building2 size={18} />
            )}
          </div>
          <div>
            <b>{session.company?.name ?? t('nav.company')}</b>
            <small>{t('nav.workspace')}</small>
          </div>
        </div>
        <nav className={`side-nav ${prefs.navHints ? '' : 'terse'}`} aria-label={t('nav.workspace')}>
          {rail.map((g) => {
            // The housekeeping pages are drawn under the Settings group's own heading, and only a
            // page this role may open ever reaches here — `railFor` has already filtered.
            const entries = g.entries;
            // One line per page: the administrator's five housekeeping pages are drawn after the
            // area's own lines, and a page the area already lists is not listed again. The count on
            // the caption said eleven for a folder of nine, which is how the duplication showed.
            const extra =
              g.id === 'admin' && isAdmin
                ? adminExtra.filter(([u]) => !entries.some(([x]) => x === u))
                : [];
            // A folder holding one page is that page: the manager's «رسیدات» is a line, not a
            // caption that opens onto a single line. The GroupIcon is the entry's own icon, so the
            // rail still says what kind of page it is.
            if (entries.length === 1 && extra.length === 0) {
              const [url, , labelKey, Icon] = entries[0]!;
              return (
                <NavLink
                  key={g.id}
                  end={url === '/'}
                  to={url}
                  title={t(labelKey)}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) => (isActive ? 'nav-link top selected' : 'nav-link top')}
                >
                  <Icon size={17} />
                  <span>{t(labelKey)}</span>
                </NavLink>
              );
            }
            // The group that contains the page in view is never folded away, whichever kind of
            // entry it is: the page must keep a visible mark in the rail.
            // The group holding the page in view, kept as a mark so a folded group still says where
            // the reader is. It no longer pins the group open: folding used to be ignored for
            // exactly that group, so the one section you wanted out of the way could not be shut.
            const holdsPage =
              entries.some(([u]) => u === section) ||
              (g.id === 'admin' && extra.some(([u]) => u === section));
            const isFolded = folded[g.id] === true;
            const GroupIcon = g.icon;
            const count = entries.length + extra.length;
            return (
              <div className={`nav-group ${isFolded ? 'folded' : ''}`} key={g.id}>
                <button
                  type="button"
                  className={'nav-caption' + (holdsPage ? ' holds-page' : '')}
                  aria-expanded={!isFolded}
                  aria-controls={`nav-${g.id}`}
                  title={t(g.label)}
                  onClick={() => toggleGroup(g.id)}
                >
                  <GroupIcon size={15} />
                  <span>{t(g.label)}</span>
                  {prefs.navHints && <small>{t('nav.count').replace('{n}', String(count))}</small>}
                  <ChevronDown className="nav-caret" size={15} />
                </button>
                <div className="nav-items" id={`nav-${g.id}`} hidden={isFolded}>
                  {entries.map(([url, , labelKey, Icon]) => (
                    <NavLink
                      key={url}
                      // A statement under `/m/accounts` keeps that line marked as the section it
                      // is read in; exact matching would leave the rail with nothing highlighted.
                      end={url === '/'}
                      to={url}
                      title={t(labelKey)}
                      // The drawer is the page list on a phone. Tapping the page already open changes
                      // nothing in the address, so nothing else closed it and the reader was left
                      // staring at the menu they had finished with.
                      onClick={() => setOpen(false)}
                      className={({ isActive }) =>
                        isActive
                          ? 'nav-link selected'
                          : url === '/settings' && subPageUrls.includes(pathname)
                            ? // The settings page is not open, one of its pages is: it reads as the
                              // area you are inside rather than as a second current page.
                              'nav-link holds'
                            : 'nav-link'
                      }
                    >
                      <Icon size={17} />
                      <span>{t(labelKey)}</span>
                    </NavLink>
                  ))}
                  {extra.map(([url, , labelKey, Icon]) => (
                    <NavLink
                      key={url}
                      to={url}
                      title={t(labelKey)}
                      onClick={() => setOpen(false)}
                      className={({ isActive }) => (isActive ? 'nav-link sub selected' : 'nav-link sub')}
                    >
                      <Icon size={16} />
                      <span>{t(labelKey)}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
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
