import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Building2,
  CalendarCheck,
  ChartNoAxesCombined,
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  ClipboardList,
  Coins,
  Construction,
  FileSignature,
  FileText,
  FolderKanban,
  Gauge,
  HandCoins,
  History,
  LayoutGrid,
  LogOut,
  MapPin,
  Menu,
  Receipt,
  Settings,
  ShieldCheck,
  Truck,
  UserRound,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { roles } from '../shared/catalog';
import { dateLabel, today } from '../shared/values';
import { api, message, type Session } from './api';
import { Brand, ErrorBox } from './ui';

type NavItem = [string, string, LucideIcon];
const groups: { label: string; entries: NavItem[]; admin?: boolean }[] = [
  {
    label: 'فضای کاری',
    entries: [
      ['/', 'داشبورد', LayoutGrid],
      ['/reports', 'راپورها', ChartNoAxesCombined],
    ],
  },
  {
    label: 'دفتر مالی',
    entries: [
      ['/m/receipts', 'رسیدات پول', Wallet],
      ['/m/expenses', 'مصارف', Receipt],
      ['/m/kahta', 'کهاته‌ها', BookOpen],
      ['/m/advances', 'پیش‌پرداخت‌ها', HandCoins],
      ['/m/revenue', 'عواید صرافی', Coins],
    ],
  },
  {
    label: 'عملیات پروژه',
    entries: [
      ['/m/customers', 'مشتریان', Users],
      ['/m/contracts', 'قراردادها', FileSignature],
      ['/m/settlements', 'تسویهٔ قراردادی‌ها', ClipboardCheck],
      ['/m/machinery', 'ماشین‌آلات', Truck],
      ['/m/logbook', 'لاگ‌بوک', Construction],
    ],
  },
  {
    label: 'منابع بشری',
    entries: [
      ['/m/employees', 'کارمندان', Users],
      ['/attendance', 'حاضری روزانه', CalendarCheck],
      ['/m/leaves', 'مرخصی‌ها', ClipboardList],
      ['/m/payroll', 'معاشات', FileText],
    ],
  },
  {
    label: 'مدیریت و تنظیمات',
    admin: true,
    entries: [
      ['/m/projects', 'پروژه‌ها', FolderKanban],
      ['/users', 'کاربران', Users],
      ['/m/company', 'مشخصات شرکت', Building2],
      ['/m/categories', 'کتگوری‌های مصرف', Settings],
      ['/m/sarafi', 'شرکت‌های صرافی', Coins],
      ['/audit', 'ثبت فعالیت‌ها', History],
    ],
  },
];
export function Shell({
  session,
  project,
  setProject,
  reload,
  children,
}: {
  session: Session;
  project: number | null;
  setProject: (p: number | null) => void;
  reload: () => Promise<void>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false),
    [narrow, setNarrow] = useState(() => localStorage.getItem('bonyaad_nav') === 'small'),
    [menu, setMenu] = useState(''),
    [err, setErr] = useState('');
  const { pathname, search } = useLocation(),
    nav = useNavigate(),
    menus = useRef<HTMLDivElement>(null);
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
  const user = session.user!,
    current = session.projects.find((x) => x.id === project),
    page =
      groups.flatMap((g) => g.entries).find((x) => x[0] === pathname)?.[1] ??
      (pathname === '/profile' ? 'حساب من' : 'فضای کاری');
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
      {open && <button className="shade" onClick={() => setOpen(false)} aria-label="بستن منو" />}
      <aside className={`sidebar ${open ? 'visible' : ''}`}>
        <div className="sidebar-top">
          <Link to="/" aria-label="بنیاد، داشبورد">
            <Brand tiny={narrow} />
          </Link>
          <button className="icon-btn mobile-close" aria-label="بستن منو" onClick={() => setOpen(false)}>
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
            <b>{session.company?.name ?? 'شرکت ساختمانی'}</b>
            <small>فضای کاری شرکت</small>
          </div>
        </div>
        <nav className="side-nav" aria-label="منوی اصلی">
          {groups
            .filter((g) => !g.admin || user.role === 'super_admin')
            .map((g) => (
              <div className="nav-group" key={g.label}>
                <div className="nav-caption">{g.label}</div>
                {g.entries.map(([url, label, Icon]) => (
                  <NavLink
                    key={url}
                    end={url === '/'}
                    to={url}
                    title={label}
                    className={({ isActive }) => (isActive ? 'nav-link selected' : 'nav-link')}
                  >
                    <Icon size={18} />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            ))}
        </nav>
        <div className="sidebar-foot">
          <div className="side-foot-icon">
            <ShieldCheck size={17} />
          </div>
          <div>
            <strong>{session.demo ? 'محیط آزمایشی' : 'فضای کاری خصوصی'}</strong>
            <small>{session.demo ? 'داده‌های نمونه · نسخهٔ ۰٫۱' : 'نسخهٔ ۰٫۱ · بنیاد'}</small>
          </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="topbar" ref={menus}>
          <div className="breadcrumb">
            <button
              className="icon-btn desktop-menu"
              aria-label="کوچک یا بزرگ کردن منو"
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
              aria-label="باز کردن منو"
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <Menu size={20} />
            </button>
            <span>فضای کاری</span>
            <span className="crumb-slash">/</span>
            <strong>{page}</strong>
          </div>
          <div className="top-actions">
            <label className="project-picker" title={current?.name}>
              <MapPin size={16} />
              <select
                aria-label="پروژهٔ جاری"
                value={project ?? ''}
                onChange={(e) => setProject(e.target.value ? Number(e.target.value) : null)}
              >
                {session.projects.length === 0 && <option value="">بدون پروژه</option>}
                {session.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
            <button
              className="icon-btn bell"
              aria-label="اطلاع‌ها"
              aria-expanded={menu === 'bell'}
              onClick={() => setMenu((v) => (v === 'bell' ? '' : 'bell'))}
            >
              <Bell size={19} />
              <i />
            </button>
            <button
              className="user-button"
              aria-label="منوی حساب"
              aria-expanded={menu === 'user'}
              onClick={() => setMenu((v) => (v === 'user' ? '' : 'user'))}
            >
              <span className="avatar">{user.name.trim().slice(0, 1)}</span>
              <span className="user-meta">
                <strong>{user.name}</strong>
                <small>{roles.find(([r]) => r === user.role)?.[1]}</small>
              </span>
              <ChevronDown className="user-chevron" size={14} />
            </button>
            {menu === 'user' && (
              <div className="top-pop">
                <div className="pop-note">حساب کاربری · {user.username}</div>
                <Link to="/profile">
                  <UserRound size={17} /> مشخصات من
                </Link>
                {!session.demo && (
                  <Link to="/license">
                    <ShieldCheck size={17} /> مجوز دستگاه
                  </Link>
                )}
                <button onClick={logout}>
                  <LogOut size={17} /> خروج
                </button>
                {err && <ErrorBox text={err} />}
              </div>
            )}
            {menu === 'bell' && (
              <div className="top-pop notify">
                <div className="pop-note">پیگیری کارها</div>
                <Link to="/m/expenses?status=pending">
                  <Bell size={16} /> مصارف در انتظار تأیید <ArrowLeft size={15} />
                </Link>
                <span className="pop-note">{dateLabel(today())}</span>
              </div>
            )}
          </div>
        </header>
        {children}
        <footer className="footer">
          <span>بنیاد · دفتر مالی پروژه‌های ساختمانی</span>
          <Link to="/profile">
            <CircleHelp size={15} /> حساب و تنظیمات
          </Link>
        </footer>
      </div>
    </div>
  );
}
export function Login({ demo, reload }: { demo: boolean; reload: () => Promise<void> }) {
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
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
          <span>دفتر مالی پروژه‌های ساختمانی</span>
          <h1>
            هر پروژه،
            <br />
            حساب روشن.
          </h1>
          <p>رسیدات، مصارف و مدیریت کارگاه در یک فضای کاری منظم.</p>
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
          <h2>ورود به بنیاد</h2>
          <p>برای دسترسی به فضای کاری شرکت وارد شوید.</p>
          {error && <ErrorBox text={error} />}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sign(false);
            }}
          >
            <label>
              نام کاربری
              <input
                dir="ltr"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username"
              />
            </label>
            <label>
              رمز عبور
              <input
                dir="ltr"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button className="btn primary" disabled={busy}>
              {busy ? 'لطفاً منتظر بمانید…' : 'ورود به فضای کاری'} <ArrowLeft size={17} />
            </button>
          </form>
          {!demo && (
            <Link className="text-btn license-login-link" to="/license">
              وضعیت مجوز دستگاه
            </Link>
          )}
          {demo && (
            <button className="btn demo-login" onClick={() => void sign(true)} disabled={busy}>
              ورود با داده‌های آزمایشی
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
