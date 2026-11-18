import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  Archive,
  Check,
  ChevronLeft,
  ClipboardCheck,
  Download,
  Eye,
  FilePlus2,
  FileText,
  Filter,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  canArchive,
  canWrite,
  fieldFor,
  modules,
  type Field,
  type Module,
  type Role,
} from '../shared/catalog';
import { formatFixed, parseFixed, roundDiv, today } from '../shared/values';
import { api, message, query, useDebounce, useRemote, type PageRows, type Row, type Session } from './api';
import {
  Cell,
  Dialog,
  Empty,
  ErrorBox,
  Loading,
  Lookup,
  Money,
  NoProject,
  PageTitle,
  Pager,
  SearchBox,
  dateNode,
} from './ui';
import { Dates } from './dashboard';

type FormValue = string | boolean;
function toInput(f: Field, v: unknown) {
  if (v == null) return '';
  if (f.type === 'bool') return Boolean(v);
  if (['money', 'decimal', 'rate'].includes(f.type))
    return formatFixed(v, f.type === 'rate' ? 4 : 2).replace('−', '-');
  return f.type === 'time' ? String(v).slice(0, 5) : String(v);
}
function defaultForm(m: Module, row: Row | null, prefill: Row) {
  return Object.fromEntries(
    m.fields.map((f) => [
      f.key,
      row
        ? toInput(f, row[f.key])
        : prefill[f.key] != null
          ? String(prefill[f.key])
          : (f.initial ??
            (f.type === 'date' &&
            ['entry_date', 'start_date', 'hire_date', 'end_date'].includes(f.key) &&
            (f.required || f.key === 'entry_date')
              ? today()
              : f.type === 'bool'
                ? false
                : '')),
    ]),
  );
}
async function attachment(file: File) {
  const base64 = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  return { name: file.name, base64 };
}
function FieldInput({
  f,
  v,
  row,
  project,
  change,
  auto,
}: {
  f: Field;
  v: FormValue;
  row: Row | null;
  project: number | null;
  change: (v: FormValue) => void;
  auto?: boolean;
}) {
  if (f.type === 'ref')
    return (
      <Lookup
        target={f.ref!}
        filter={f.refFilter}
        project={project}
        value={String(v || '')}
        label={f.label}
        required={f.required}
        initial={row?.[f.key + '_label']}
        onChange={change}
      />
    );
  if (f.type === 'option')
    return (
      <select
        aria-label={f.label}
        required={f.required}
        value={String(v || '')}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">انتخاب کنید</option>
        {f.options?.map(([value, l]) => (
          <option key={value} value={value}>
            {l}
          </option>
        ))}
      </select>
    );
  if (f.type === 'bool')
    return (
      <div className="check-line">
        <input
          aria-label={f.label}
          type="checkbox"
          checked={Boolean(v)}
          onChange={(e) => change(e.target.checked)}
        />{' '}
        {f.label}
      </div>
    );
  if (f.type === 'area')
    return (
      <textarea
        aria-label={f.label}
        rows={3}
        maxLength={4000}
        value={String(v || '')}
        onChange={(e) => change(e.target.value)}
      />
    );
  const inputType = ['date', 'time', 'month'].includes(f.type) ? f.type : 'text';
  const num = ['money', 'decimal', 'rate', 'int'].includes(f.type);
  return (
    <input
      aria-label={f.label}
      type={inputType}
      dir={num || inputType !== 'text' || f.key.endsWith('_no') ? 'ltr' : undefined}
      inputMode={num ? (f.type === 'int' ? 'numeric' : 'decimal') : undefined}
      placeholder={auto ? 'خودکار در زمان ثبت' : num ? '۰' : undefined}
      maxLength={num ? 28 : 180}
      required={f.required}
      value={String(v ?? '')}
      onChange={(e) => change(e.target.value)}
    />
  );
}
function RecordEditor({
  kind,
  row,
  project,
  projectName,
  prefill,
  onClose,
  onSaved,
}: {
  kind: string;
  row: Row | null;
  project: number | null;
  projectName?: string;
  prefill: Row;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [requestId] = useState(() => globalThis.crypto?.randomUUID?.());
  const m = modules[kind];
  const [data, set] = useState<Record<string, FormValue>>(() => defaultForm(m, row, prefill));
  const [file, setFile] = useState<File | null>(null),
    [removeFile, setRemove] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [machines, setMachines] = useState<Row[]>(row?.machines ?? []);
  const valueChange = (key: string, v: FormValue) => set((d) => ({ ...d, [key]: v }));
  const show = (key: string) =>
    kind !== 'contracts' ||
    (key === 'customer_id'
      ? data.party_type === 'customer'
      : key === 'account_id'
        ? data.party_type === 'kahta'
        : true);
  let suggested = '';
  try {
    if (kind === 'receipts' && data.amount && data.exchange_rate)
      suggested = formatFixed(
        roundDiv(parseFixed(data.amount) * parseFixed(data.exchange_rate, 4), 10000n),
      );
    if (kind === 'settlements' && data.kind === 'work' && data.quantity && data.unit_price)
      suggested = formatFixed(roundDiv(parseFixed(data.quantity) * parseFixed(data.unit_price), 100n));
  } catch {
    /* The server validates incomplete input. */
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (file && file.size > (kind === 'company' ? 2 : 8) * 1024 * 1024)
        throw new Error('حجم فایل از حد مجاز بیشتر است.');
      const envelope = {
        data,
        requestId: row ? undefined : requestId,
        version: row?.version,
        attachment: file ? await attachment(file) : undefined,
        removeAttachment: removeFile,
        machines: kind === 'contracts' ? machines : undefined,
      };
      await api(
        `/api/data/${kind}${row ? '/' + row.id : ''}` + query({ project }),
        row ? 'PATCH' : 'POST',
        envelope,
      );
      onSaved();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={row ? `ویرایش ${m.singular}` : `ثبت ${m.singular}`}
      hint={projectName ? `پروژه: ${projectName} — ${m.hint}` : m.hint}
      onClose={onClose}
      wide
    >
      <form onSubmit={submit}>
        <div className="dialog-body">
          {error && <ErrorBox text={error} />}
          <div className="form-grid">
            {m.fields
              .filter((f) => show(f.key))
              .map((f) => (
                <label className={f.wide ? 'span2' : ''} key={f.key}>
                  <span>
                    {f.label}
                    {f.required && <b className="required"> *</b>}
                  </span>
                  <FieldInput
                    f={f}
                    v={data[f.key]}
                    row={row}
                    project={project}
                    change={(v) => valueChange(f.key, v)}
                    auto={m.counter === f.key && !row}
                  />
                  {suggested &&
                    ((kind === 'receipts' && f.key === 'equivalent_amount') ||
                      (kind === 'settlements' && f.key === 'amount')) && (
                      <small className="help">
                        پیشنهاد محاسبه: <bdi>{suggested}</bdi> · اگر خالی بماند خودکار محاسبه می‌شود.{' '}
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => valueChange(f.key, suggested)}
                        >
                          درج مبلغ
                        </button>
                      </small>
                    )}
                </label>
              ))}
            {kind === 'contracts' && data.party_type === 'kahta' && !data.account_id && (
              <label className="span2">
                یا نام طرف جدید
                <input
                  value={String(data.new_party ?? '')}
                  onChange={(e) => valueChange('new_party', e.target.value)}
                  placeholder="برای ایجاد کهاتهٔ قراردادی"
                />
              </label>
            )}
          </div>
          {kind === 'contracts' && (
            <div className="embedded-panel">
              <div className="section-head">
                <h3>ماشین‌آلات قرارداد</h3>
                <button
                  type="button"
                  className="btn compact"
                  onClick={() =>
                    setMachines((m) => [...m, { machine_id: '', start_date: '', end_date: '' }])
                  }
                >
                  <Plus size={16} /> افزودن ماشین
                </button>
              </div>
              {!machines.length && (
                <p className="help">
                  در صورت نیاز، ماشین و تاریخ استفاده را اضافه کنید. نرخ به‌صورت خودکار ثبت و محاسبه می‌شود.
                </p>
              )}
              {machines.map((line, i) => (
                <div className="machine-line" key={i}>
                  <Lookup
                    target="machinery"
                    project={project}
                    value={String(line.machine_id ?? '')}
                    initial={line.machine_label}
                    label="ماشین"
                    required
                    onChange={(v) =>
                      setMachines((m) => m.map((r, k) => (k === i ? { ...r, machine_id: v } : r)))
                    }
                  />
                  <label>
                    شروع
                    <input
                      type="date"
                      value={line.start_date ?? ''}
                      onChange={(e) =>
                        setMachines((m) =>
                          m.map((r, k) => (k === i ? { ...r, start_date: e.target.value } : r)),
                        )
                      }
                    />
                  </label>
                  <label>
                    ختم
                    <input
                      type="date"
                      value={line.end_date ?? ''}
                      onChange={(e) =>
                        setMachines((m) =>
                          m.map((r, k) => (k === i ? { ...r, end_date: e.target.value } : r)),
                        )
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="برداشتن ماشین"
                    onClick={() => setMachines((m) => m.filter((_, k) => i !== k))}
                  >
                    <X size={17} />
                  </button>
                  {line.total != null && (
                    <small>
                      محاسبهٔ ثبت‌شده: <Money value={line.total} currency={line.currency} />
                    </small>
                  )}
                </div>
              ))}
            </div>
          )}
          {m.attach && (
            <div className="embedded-panel">
              <div className="panel-title">
                <Paperclip size={18} />
                <h3>{kind === 'company' ? 'لوگوی شرکت' : 'ضمیمهٔ سند'}</h3>
              </div>
              <input
                type="file"
                aria-label="انتخاب فایل"
                accept={
                  kind === 'company' ? '.png,.jpg,.jpeg,.gif' : '.pdf,.png,.jpg,.jpeg,.gif,.doc,.docx'
                }
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <small className="help">حداکثر {kind === 'company' ? '۲' : '۸'} مگابایت</small>
              {row?.attachment_name && (
                <label className="check-line">
                  <input
                    type="checkbox"
                    checked={removeFile}
                    onChange={(e) => setRemove(e.target.checked)}
                  />{' '}
                  برداشتن فایل فعلی: {row.attachment_name}
                </label>
              )}
            </div>
          )}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            انصراف
          </button>
          <button className="btn primary" disabled={busy}>
            <Check size={17} />
            {busy ? 'در حال ذخیره…' : 'ذخیرهٔ رکورد'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export function DocumentHeading({
  title,
  company,
  project,
}: {
  title: string;
  company: Session['company'];
  project?: string;
}) {
  return (
    <div className="document-head">
      <div>
        {company?.logo && (
          <img className="print-logo" src={`/api/file/company/1?v=${company.version}`} alt="لوگو" />
        )}
        <span>{company?.name || 'بنیاد'}</span>
        <h2>{title}</h2>
        {project && <small>پروژه: {project}</small>}
      </div>
      <div>
        <span>تاریخ چاپ</span>
        <strong>{dateNode(today())}</strong>
        {company?.phone && <small>{company.phone}</small>}
      </div>
    </div>
  );
}
export function Signatures({ names }: { names: string[] }) {
  return (
    <div className="signatures">
      {names.map((n) => (
        <span key={n}>{n}</span>
      ))}
    </div>
  );
}
function RecordView({
  kind,
  row,
  onClose,
  session,
  project,
}: {
  kind: string;
  row: Row;
  onClose: () => void;
  session: Session;
  project: number | null;
}) {
  const m = modules[kind],
    keys = [...new Set([...m.columns, ...m.fields.map((f) => f.key)])];
  return (
    <Dialog
      title={m.singular}
      hint={row.doc_no ? `نمبر سند: ${row.doc_no}` : undefined}
      onClose={onClose}
      wide
    >
      <div className="dialog-body">
        <div className={m.print ? 'print-sheet' : 'document'}>
          <DocumentHeading
            title={m.singular}
            company={session.company}
            project={session.projects.find((p) => p.id === project)?.name}
          />
          <dl className="detail-grid">
            {keys
              .filter((k) => row[k] != null && row[k] !== '')
              .map((k) => (
                <div key={k}>
                  <dt>{fieldFor(m, k).label}</dt>
                  <dd>
                    <Cell module={m} name={k} row={row} />
                  </dd>
                </div>
              ))}
          </dl>
          {kind === 'expenses' && row.reviewed_at && (
            <p className="help">
              بررسی‌کننده: {row.reviewer_label ?? '—'} · {dateNode(row.reviewed_at)}
            </p>
          )}
          {row.approval_note && <p className="help">یادداشت بررسی: {row.approval_note}</p>}
          {row.machines?.length > 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>ماشین</th>
                    <th>شروع</th>
                    <th>ختم</th>
                    <th>واحدهای کرایه</th>
                    <th>جمع کرایه</th>
                  </tr>
                </thead>
                <tbody>
                  {row.machines.map((r: Row) => (
                    <tr key={r.machine_id}>
                      <td>{r.machine_label}</td>
                      <td>{dateNode(r.start_date)}</td>
                      <td>{dateNode(r.end_date)}</td>
                      <td>{r.units ?? '—'}</td>
                      <td>
                        <Money value={r.total} currency={r.currency} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {m.print && (
            <Signatures
              names={
                kind === 'payroll'
                  ? ['ترتیب‌کننده', 'مسئول مالی', 'دریافت‌کننده']
                  : ['ترتیب‌کننده', 'تأییدکننده', 'دریافت‌کننده']
              }
            />
          )}
        </div>
      </div>
      <div className="dialog-foot no-print">
        {row.attachment_name && (
          <a className="btn" href={`/api/file/${kind}/${row.id}` + query({ project })} download>
            <Paperclip size={17} /> {row.attachment_name}
          </a>
        )}
        {kind === 'contracts' && row.party_type === 'kahta' && (
          <>
            <Link className="btn" to={`/m/settlements?contract=${row.id}`} onClick={onClose}>
              کارکرد و تادیه
            </Link>
            <Link className="btn primary" to={`/reports?tab=ledger&contract=${row.id}`} onClick={onClose}>
              صورت‌حساب
            </Link>
          </>
        )}
        {kind === 'machinery' && (
          <>
            <Link className="btn" to={`/m/logbook?machine=${row.id}`} onClick={onClose}>
              لاگ‌بوک
            </Link>
            <Link className="btn primary" to={`/reports?tab=fuel&machine=${row.id}`} onClick={onClose}>
              راپور تیل
            </Link>
          </>
        )}
        {kind === 'customers' && row.account_id && (
          <Link className="btn" to={`/m/advances?account=${row.account_id}`} onClick={onClose}>
            پیش‌پرداخت‌های مشتری
          </Link>
        )}
        {m.print && (
          <button className="btn primary" onClick={() => window.print()}>
            <Printer size={17} /> چاپ / PDF
          </button>
        )}
      </div>
    </Dialog>
  );
}
function ReviewDialog({
  row,
  project,
  onClose,
  onSaved,
}: {
  row: Row;
  project: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [state, set] = useState('approved'),
    [note, setNote] = useState(row.approval_note ?? ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <Dialog title="بررسی مصرف" hint={`بل ${row.doc_no}`} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            await api(`/api/expenses/${row.id}/review` + query({ project }), 'POST', {
              status: state,
              note,
              version: row.version,
            });
            onSaved();
          } catch (e) {
            setError(message(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="dialog-body stack">
          {error && <ErrorBox text={error} />}
          <Money value={row.amount} currency={row.currency} />
          <label>
            نتیجهٔ بررسی
            <select value={state} onChange={(e) => set(e.target.value)}>
              <option value="approved">تأیید مصرف</option>
              <option value="rejected">رد مصرف</option>
              <option value="recheck">ارجاع برای بازبینی</option>
            </select>
          </label>
          <label>
            یادداشت
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          </label>
        </div>
        <div className="dialog-foot">
          <button className="btn primary" disabled={busy}>
            <Check size={16} /> ثبت نتیجه
          </button>
        </div>
      </form>
    </Dialog>
  );
}
function ArchiveDialog({
  row,
  kind,
  project,
  onClose,
  onSaved,
}: {
  row: Row;
  kind: string;
  project: number | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <Dialog
      title="بایگانی رکورد"
      hint={
        kind === 'projects'
          ? 'تمام اسناد این پروژه از فهرست‌ها و راپورها خارج می‌شوند. سوابق حذف نمی‌شوند.'
          : 'این رکورد از فهرست فعال و محاسبات مربوط خارج می‌شود؛ سابقهٔ آن باقی می‌ماند.'
      }
      onClose={onClose}
    >
      <div className="dialog-body">
        {error && <ErrorBox text={error} />}
        <p>{row.name ?? row.title ?? row.doc_no ?? row.description ?? 'این رکورد'} را بایگانی می‌کنید؟</p>
      </div>
      <div className="dialog-foot">
        <button className="btn" onClick={onClose}>
          انصراف
        </button>
        <button
          className="btn danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await api(`/api/data/${kind}/${row.id}` + query({ project }), 'DELETE', {
                version: row.version,
              });
              onSaved();
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Archive size={17} /> بایگانی
        </button>
      </div>
    </Dialog>
  );
}
function AccountDialog({
  row,
  project,
  role,
  onClose,
}: {
  row: Row;
  project: number | null;
  role: Role;
  onClose: () => void;
}) {
  const r = useRemote<Row>(`/api/kahta/${row.id}/summary` + query({ project }));
  const get = (c: string, k: string) =>
    BigInt(r.data?.sums.find((x: Row) => x.currency === c && x.kind === k)?.total ?? 0);
  return (
    <Dialog title={`${row.code} · ${row.name}`} hint="بیلانس و آخرین گردش‌های کهاته" onClose={onClose} wide>
      <div className="dialog-body stack">
        {r.loading ? (
          <Loading />
        ) : r.error ? (
          <ErrorBox text={r.error} />
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>واحد پولی</th>
                    <th>دریافتی</th>
                    <th>مصرف تأییدشده</th>
                    <th>ماندهٔ کهاته</th>
                  </tr>
                </thead>
                <tbody>
                  {['AFN', 'USD'].map((c) => (
                    <tr key={c}>
                      <td>{c}</td>
                      <td>
                        <Money value={get(c, 'advance')} />
                      </td>
                      <td>
                        <Money value={get(c, 'expense')} />
                      </td>
                      <td>
                        <strong>
                          <Money value={get(c, 'advance') - get(c, 'expense')} />
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>تاریخ</th>
                    <th>گردش</th>
                    <th>تفصیل</th>
                    <th>مبلغ</th>
                    <th>وضعیت</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data?.history.map((m: Row) => (
                    <tr key={m.kind + ':' + m.id}>
                      <td>{dateNode(m.entry_date)}</td>
                      <td>{m.kind === 'advance' ? 'پیش‌پرداخت' : 'مصرف'}</td>
                      <td>{m.description ?? '—'}</td>
                      <td>
                        <Money value={m.amount} currency={m.currency} />
                      </td>
                      <td>
                        <Cell
                          module={modules.expenses}
                          name="approval_status"
                          row={{ approval_status: m.status }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!r.data?.history.length && <Empty description="گردشی برای این کهاته وجود ندارد." />}
          </>
        )}
      </div>
      <div className="dialog-foot">
        <Link className="btn" to={`/m/advances?account=${row.id}`} onClick={onClose}>
          همهٔ پیش‌پرداخت‌ها <ChevronLeft size={15} />
        </Link>
        <Link className="btn" to={`/m/expenses?account=${row.id}`} onClick={onClose}>
          همهٔ مصارف
        </Link>
        {canWrite(role) && (
          <>
            <Link className="btn" to={`/m/expenses?account=${row.id}&new=1`} onClick={onClose}>
              ثبت مصرف
            </Link>
            <Link className="btn primary" to={`/m/advances?account=${row.id}&new=1`} onClick={onClose}>
              <Plus size={16} /> پیش‌پرداخت جدید
            </Link>
          </>
        )}
      </div>
    </Dialog>
  );
}

export function Records({
  kind,
  project,
  session,
  onReload,
}: {
  kind: string;
  project: number | null;
  session: Session;
  onReload: () => Promise<void>;
}) {
  const m = Object.hasOwn(modules, kind) ? modules[kind] : undefined,
    role = session.user!.role;
  const [params, setParams] = useSearchParams();
  const url = useLocation();
  const [filter, setFilter] = useState(params.get('status') ?? ''),
    [find, setFind] = useState(''),
    [dates, setDates] = useState({ from: '', to: '' }),
    [dateFilter, setDateFilter] = useState(false),
    [month, setMonth] = useState(kind === 'payroll' ? today().slice(0, 7) : ''),
    [category, setCategory] = useState(''),
    [cursor, setCursor] = useState<(string | number | null)[]>([null]);
  const [rev, setRev] = useState(0),
    [flash, setFlash] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<{ action: string; row: Row | null } | null>(null);
  const currentProject = session.projects.find((p) => p.id === project);
  const q = useDebounce(find),
    account = params.get('account'),
    contract = params.get('contract'),
    machine = params.get('machine'),
    allowed = m && (m.scope ? role === 'super_admin' : Boolean(project));
  useEffect(() => {
    setFilter(params.get('status') ?? '');
  }, [url.search]);
  useEffect(() => {
    setCursor([null]);
  }, [q, filter, dates.from, dates.to, month, project, account, contract, machine, category]);
  useEffect(() => {
    if (
      params.get('new') === '1' &&
      m &&
      allowed &&
      canWrite(role) &&
      !['payroll', 'company'].includes(kind)
    )
      setModal({ action: 'edit', row: null });
  }, [url.search, allowed, kind, role]);
  useEffect(() => {
    if (flash) {
      const t = setTimeout(() => setFlash(''), 5000);
      return () => clearTimeout(t);
    }
  }, [flash]);
  const filters = {
    project: m?.scope ? null : project,
    q,
    status: filter,
    ...dates,
    month: ['payroll', 'logbook'].includes(kind) ? month : null,
    account,
    contract,
    machine,
    category,
  };
  const res = useRemote<PageRows>(
    allowed ? `/api/data/${kind}` + query({ ...filters, before: cursor.at(-1) }) : null,
    rev,
  );
  const titles: Record<string, string> = {
    receipts: 'جمع رسیدات',
    expenses: 'جمع مصارف تأییدشده (بدون فیلتر وضعیت)',
    advances: 'جمع پیش‌پرداخت‌ها',
    revenue: 'جمع عواید تسلیم‌شده',
    payroll: 'جمع خالص معاش',
  };
  const stats = useRemote<Row[]>(
    allowed && Object.hasOwn(titles, kind) ? `/api/totals/${kind}` + query(filters) : null,
    rev,
  );
  if (!m)
    return (
      <main className="page">
        <Empty title="بخش یافت نشد" description="از منوی اصلی بخش مورد نظر را باز کنید." />
      </main>
    );
  if (!allowed)
    return (
      <main className="page">
        <PageTitle title={m.title} detail={m.hint} />
        {m.scope ? <ErrorBox text="دسترسی برای این بخش ندارید." /> : <NoProject />}
      </main>
    );
  const close = () => {
    setModal(null);
    if (params.has('new')) {
      const updated = new URLSearchParams(params);
      updated.delete('new');
      setParams(updated, { replace: true });
    }
  };
  const saved = () => {
    close();
    setRev((v) => v + 1);
    setFlash('تغییرات ذخیره شد.');
    if (['company', 'projects'].includes(kind)) void onReload().catch((e) => setError(message(e)));
  };
  const rowAction = async (action: string, row: Row) => {
    setError('');
    if (['archive', 'review', 'account'].includes(action)) {
      setModal({ action, row });
      return;
    }
    setBusy(true);
    try {
      const fresh = await api(`/api/data/${kind}/${row.id}` + query({ project }));
      setModal({ action, row: fresh });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  async function payroll() {
    setBusy(true);
    setError('');
    try {
      const r = await api('/api/payroll/generate' + query({ project }), 'POST', { month });
      setRev((v) => v + 1);
      setFlash(`معاش ${r.saved.toLocaleString('fa-AF')} کارمند به‌روز شد.`);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const add = canWrite(role) && kind !== 'company' && kind !== 'payroll';
  const statuses = m.status ? fieldFor(m, m.status).options : null;
  return (
    <main className="page">
      <PageTitle
        overline={m.scope ? 'مدیریت سیستم' : (currentProject?.name ?? 'پروژهٔ جاری')}
        title={m.title}
        detail={m.hint}
        actions={
          <>
            <a className="btn" href={`/api/export/${kind}` + query(filters)} download>
              <Download size={17} /> خروجی اکسل
            </a>
            {add && (
              <button className="btn primary" onClick={() => setModal({ action: 'edit', row: null })}>
                <Plus size={18} /> {m.singular} جدید
              </button>
            )}
            {kind === 'payroll' && canWrite(role) && (
              <button className="btn primary" onClick={() => void payroll()} disabled={busy || !month}>
                <RefreshCw size={17} /> تولید معاش ماه
              </button>
            )}
          </>
        }
      />
      {flash && (
        <div role="status" className="feedback success">
          <Check size={18} />
          {flash}
        </div>
      )}
      {error && <ErrorBox text={error} />}
      <section className="panel listing">
        <div className="tool-row">
          <SearchBox value={find} onChange={setFind} />
          <div className="row-actions">
            {statuses && (
              <select
                aria-label="فیلتر وضعیت"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  const p = new URLSearchParams(params);
                  if (e.target.value) p.set('status', e.target.value);
                  else p.delete('status');
                  setParams(p, { replace: true });
                }}
              >
                <option value="">همهٔ وضعیت‌ها</option>
                {statuses.map(([s, label]) => (
                  <option key={s} value={s}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            {m.date && (
              <button
                className={'btn ' + (dateFilter ? 'active-btn' : '')}
                onClick={() => setDateFilter((v) => !v)}
              >
                <Filter size={16} /> {kind === 'expenses' ? 'تاریخ و کتگوری' : 'تاریخ'}
              </button>
            )}
            {(kind === 'payroll' || kind === 'logbook') && (
              <input
                type="month"
                aria-label={kind === 'payroll' ? 'ماه معاش' : 'ماه لاگ‌بوک'}
                placeholder="YYYY-MM"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            )}
            {kind === 'settlements' && (
              <Link className="btn" to="/reports?tab=ledger">
                <FileText size={16} /> صورت‌حساب
              </Link>
            )}
            {kind === 'logbook' && (
              <Link className="btn" to="/reports?tab=fuel">
                <FileText size={16} /> راپور تیل
              </Link>
            )}
            {(account || contract || machine) && (
              <Link className="btn" to={`/m/${kind}`}>
                برداشتن فیلتر ارتباطی
              </Link>
            )}
          </div>
        </div>
        {dateFilter && (
          <div className="list-dates">
            <Dates from={dates.from} to={dates.to} onChange={(from, to) => setDates({ from, to })} />
            {kind === 'expenses' && (
              <Lookup
                target="categories"
                project={project}
                label="کتگوری مصرف"
                value={category}
                onChange={setCategory}
              />
            )}
            <button
              className="btn compact"
              onClick={() => {
                setDates({ from: '', to: '' });
                setCategory('');
              }}
            >
              پاک کردن فیلترها
            </button>
          </div>
        )}
        {stats.data && (
          <div className="list-totals">
            <span>{titles[kind]}</span>
            {['AFN', 'USD'].map((c) => (
              <strong key={c}>
                <Money value={stats.data?.find((r) => r.currency === c)?.total ?? 0} currency={c} />
              </strong>
            ))}
          </div>
        )}
        {res.loading ? (
          <Loading />
        ) : res.error ? (
          <ErrorBox text={res.error} onRetry={() => setRev((n) => n + 1)} />
        ) : !res.data?.rows.length ? (
          <Empty
            action={
              add ? (
                <button className="btn primary" onClick={() => setModal({ action: 'edit', row: null })}>
                  <FilePlus2 size={17} /> ثبت {m.singular}
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    {m.columns.map((k) => (
                      <th key={k}>{fieldFor(m, k).label}</th>
                    ))}
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {res.data.rows.map((row) => (
                    <tr key={row.id}>
                      {m.columns.map((k, i) => (
                        <td className={i === 0 ? 'leading-cell' : ''} key={k}>
                          <Cell module={m} name={k} row={row} />
                        </td>
                      ))}
                      <td>
                        <div className="row-actions small-actions">
                          <button
                            className="icon-btn"
                            aria-label="مشاهده"
                            title={m.print ? 'مشاهده و چاپ' : 'مشاهده'}
                            disabled={busy}
                            onClick={() => void rowAction(kind === 'kahta' ? 'account' : 'view', row)}
                          >
                            {m.print ? <Printer size={16} /> : <Eye size={16} />}
                          </button>
                          {canWrite(role) && (
                            <button
                              className="icon-btn"
                              aria-label="ویرایش"
                              title="ویرایش"
                              disabled={busy}
                              onClick={() => void rowAction('edit', row)}
                            >
                              <Pencil size={16} />
                            </button>
                          )}
                          {kind === 'expenses' && role === 'super_admin' && (
                            <button
                              className="icon-btn"
                              aria-label="بررسی مصرف"
                              title="تأیید / رد"
                              onClick={() => void rowAction('review', row)}
                            >
                              <ClipboardCheck size={16} />
                            </button>
                          )}
                          {canArchive(role) && kind !== 'company' && (
                            <button
                              className="icon-btn"
                              aria-label="بایگانی"
                              title="بایگانی"
                              onClick={() => void rowAction('archive', row)}
                            >
                              <Archive size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager
              page={cursor.length - 1}
              hasMore={!!res.data.next}
              count={res.data.rows.length}
              previous={() => setCursor((a) => a.slice(0, -1))}
              next={() => setCursor((a) => [...a, res.data!.next])}
            />
          </>
        )}
      </section>
      {modal?.action === 'edit' && (
        <RecordEditor
          kind={kind}
          row={modal.row}
          project={project}
          projectName={m.scope ? undefined : currentProject?.name}
          prefill={{ account_id: account, contract_id: contract, machine_id: machine }}
          onClose={close}
          onSaved={saved}
        />
      )}
      {modal?.action === 'view' && modal.row && (
        <RecordView
          kind={kind}
          row={modal.row}
          onClose={close}
          project={m.scope ? null : project}
          session={session}
        />
      )}
      {modal?.action === 'review' && modal.row && (
        <ReviewDialog project={project} row={modal.row} onClose={close} onSaved={saved} />
      )}
      {modal?.action === 'archive' && modal.row && (
        <ArchiveDialog project={project} kind={kind} row={modal.row} onClose={close} onSaved={saved} />
      )}
      {modal?.action === 'account' && modal.row && (
        <AccountDialog project={project} row={modal.row} role={role} onClose={close} />
      )}
    </main>
  );
}
