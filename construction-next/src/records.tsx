import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Archive,
  Check,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Filter,
  Info,
  Layers,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  accountKinds,
  canArchive,
  canWrite,
  fieldFor,
  modules,
  type Field,
  type Module,
  type Role,
} from '../shared/catalog';
import { currentMonthKey, type Calendar } from '../shared/months';
import { digits, formatFixed, formatWhole, parseFixed, roundDiv, today } from '../shared/values';
import { SCAN_MAX_BYTES, SCANS_PER_BILL, SCANS_PER_BILL_BYTES } from '../shared/scans';
import {
  api,
  message,
  query,
  readPageSize,
  scopeValue,
  writePageSize,
  useDebounce,
  useRemote,
  type PageRows,
  type Row,
  type Scope,
  type Session,
} from './api';
import {
  Badge,
  Cell,
  Dialog,
  Empty,
  ErrorBox,
  Loading,
  Lookup,
  Money,
  NoProject,
  PageTitle,
  FormField,
  Pager,
  SearchBox,
  Select,
  TableSkeleton,
  DateNode,
  Dates,
} from './ui';
import { fileSize, useDownload } from './download';
import { DatePicker } from './datepicker';
import { useI18n } from './i18n';

/** Sections that accept a filled sheet; the rest are documents, not lists. */
const importable = (kind: string) =>
  !['company', 'projects', 'sarafi', 'categories', 'contracts'].includes(kind);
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
/**
 * A photographed bill, made small enough to keep.
 *
 * The office files a bill with its photographs and the supplier's invoice, and a modern phone photo
 * is 4–8 MB. A year of those would turn the backup into a problem, so a picture is redrawn onto a
 * canvas at a readable size for a sheet of paper — 1800px on its long edge, falling further if the
 * file is still heavy — and re-encoded as a JPEG before it is sent. A PDF, a small picture, or a
 * browser that cannot draw the file is sent as it arrived, and the server's own ceiling refuses what
 * is still too large with a sentence rather than a crash.
 */
export const SCAN_EDGE = 1800;
export const SCAN_TARGET_BYTES = 2.4 * 1024 * 1024;
async function scanPayload(file: File) {
  const plain = await attachment(file);
  const drawable = /^image\/(png|jpeg)$/i.test(file.type) || /\.(png|jpe?g)$/i.test(file.name);
  if (!drawable || file.size <= SCAN_TARGET_BYTES || typeof document === 'undefined') return plain;
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('draw'));
        el.src = url;
      });
      let edge = SCAN_EDGE;
      let dataUrl = '';
      for (let pass = 0; pass < 4; pass++) {
        const scale = Math.min(1, edge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale)),
          h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return plain;
        // A transparent PNG would turn black on a JPEG, so the sheet behind it is white.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        dataUrl = canvas.toDataURL('image/jpeg', pass < 2 ? 0.82 : 0.68);
        const bytes = Math.floor((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75);
        if (bytes <= SCAN_TARGET_BYTES) break;
        edge = Math.round(edge * 0.78);
      }
      const base = (file.name || 'scan').replace(/\.[^.]+$/, '');
      return { name: `${base}.jpg`, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return plain;
  }
}
type KeptScan = { id: number; name: string; mime: string; size_bytes: number; file_id: string };
type FreshScan = { key: string; name: string; base64: string; size: number };
function FieldInput({
  f,
  v,
  row,
  project,
  change,
  auto,
  nextHint,
  quickAccount,
}: {
  f: Field;
  v: FormValue;
  row: Row | null;
  project: number | null;
  change: (v: FormValue) => void;
  auto?: boolean;
  /** The number this save would receive, shown as a placeholder while the field is empty. */
  nextHint?: string;
  /** Let the account picker open a plain account on the spot (the receipt's «گیرنده»). */
  quickAccount?: boolean;
}) {
  const { t, tt } = useI18n();
  if (f.type === 'ref')
    return (
      <Lookup
        target={f.ref!}
        filter={f.refFilter}
        project={project}
        value={String(v || '')}
        label={tt(f.label)}
        required={f.required}
        initial={row?.[f.key + '_label']}
        onChange={change}
        quickAccount={quickAccount}
      />
    );
  if (f.type === 'option')
    return (
      <Select
        label={tt(f.label)}
        value={String(v || '')}
        onChange={change}
        // The catalogue is authored in Dari, so an option's label is translated like every other
        // label. The list's own status filter already did this; the form did not, so an English or
        // Pashto reader chose from a dropdown that was still in Dari («حقیقی»، «حقوقی»، «افغانی»).
        options={[
          // An empty option is a choice ("none"), not a search box — the field is a select.
          ['', f.required ? t('common.choose') : '—'],
          ...(f.options ?? []).map(([value, l]): [string, string] => [value, tt(l)]),
        ]}
      />
    );
  // A checkbox is its own caption: the words sit beside the box and belong to it, so this field
  // asks the form for no caption band above it. It used to get one, and the name was printed twice —
  // once in bold above the box and once again beside it.
  if (f.type === 'bool')
    return (
      <label className="check-line">
        <input type="checkbox" checked={Boolean(v)} onChange={(e) => change(e.target.checked)} />
        {tt(f.label)}
        {f.required && (
          <b className="field-mark" aria-hidden="true">
            {' *'}
          </b>
        )}
      </label>
    );
  if (f.type === 'area')
    return (
      <textarea
        aria-label={tt(f.label)}
        rows={3}
        maxLength={4000}
        value={String(v || '')}
        onChange={(e) => change(e.target.value)}
      />
    );
  if (f.type === 'date' || f.type === 'month')
    return (
      <DatePicker
        label={tt(f.label)}
        mode={f.type}
        required={f.required}
        value={String(v ?? '')}
        onChange={change}
      />
    );
  const inputType = ['date', 'time', 'month'].includes(f.type) ? f.type : 'text';
  const num = ['money', 'decimal', 'rate', 'int'].includes(f.type);
  // A box the server works out — the figure the slip was reckoned at, and what it came to — is shown,
  // not asked for: the office reads the wage the file carries and the money the month came to, and a
  // box it could type in would be a second place for the same figure to live.
  if (f.derived)
    return (
      <input
        aria-label={tt(f.label)}
        dir="ltr"
        readOnly
        className="derived"
        placeholder={t('records.auto')}
        value={String(v ?? '')}
      />
    );
  return (
    <input
      aria-label={tt(f.label)}
      type={inputType}
      dir={num || inputType !== 'text' || f.key.endsWith('_no') ? 'ltr' : undefined}
      inputMode={num ? (f.type === 'int' ? 'numeric' : 'decimal') : undefined}
      placeholder={nextHint ? nextHint : auto ? t('records.auto') : num ? '0' : undefined}
      maxLength={num ? 28 : 180}
      required={f.required}
      value={String(v ?? '')}
      // A money field holds a number. Anything that is not a digit, a thousands separator, a decimal
      // point or a sign is refused as it is typed, so a stray letter cannot reach the save button and
      // come back as a server error. Persian and Arabic digits are folded to Latin as they are typed.
      onBeforeInput={
        num
          ? (e) => {
              const data = (e as unknown as InputEvent).data;
              if (!data) return;
              const plain = digits(data);
              const allowed = f.type === 'int' ? /^[0-9,٬٬]*$/ : /^[0-9.,٬٫\-+]*$/;
              if (!allowed.test(plain)) e.preventDefault();
            }
          : undefined
      }
      onChange={(e) => change(num ? digits(e.target.value) : e.target.value)}
    />
  );
}
function RecordEditor({
  kind,
  row,
  project,
  projectName,
  prefill,
  calendar,
  onClose,
  onSaved,
}: {
  kind: string;
  row: Row | null;
  project: number | null;
  projectName?: string;
  prefill: Row;
  // The office calendar, so the wage's month can be compared with the month the office is in — the
  // server accepts a future month, and the form only warns beside the box before the save is sent.
  calendar: Calendar;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, tt } = useI18n();
  const [requestId] = useState(() => globalThis.crypto?.randomUUID?.());
  const m = modules[kind];
  const [data, set] = useState<Record<string, FormValue>>(() => defaultForm(m, row, prefill));
  // A wage is normally written for a month the office has reached, but a future month is accepted:
  // the form warns on the month box itself, so a typing slip is seen before the save is even sent.
  const futureMonth =
    kind === 'payroll' && !!data.pay_month && String(data.pay_month) > currentMonthKey(calendar);
  const [file, setFile] = useState<File | null>(null),
    [removeFile, setRemove] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  // A purchase bill's papers. Kept scans are the ones the bill already carries and the office left in
  // the list; fresh ones are read in this visit and sent as base64. A kept scan removed from the list
  // is dropped with its bytes when the bill is saved (`saveScans` in `server/scans.ts`).
  const scansAllowed = kind === 'expenses';
  const [keptScans, setKeptScans] = useState<KeptScan[]>(() =>
    (row?.scans ?? []).map((x: Row) => ({
      id: Number(x.id),
      name: String(x.name ?? ''),
      mime: String(x.mime ?? ''),
      size_bytes: Number(x.size_bytes ?? 0),
      file_id: String(x.file_id ?? ''),
    })),
  );
  const [newScans, setNewScans] = useState<FreshScan[]>([]);
  const [scanBusy, setScanBusy] = useState(false);
  // What the number will be if this form is saved now (`107`, `C4`). Shown in the empty field, and
  // re-read whenever the choice that decides it changes — the account kind picks the series, the
  // project picks the counter. A new form never invents a number: the server hands it over.
  const [auto, setAuto] = useState({ field: '', value: '' });
  const counterKind = kind === 'kahta' ? String(data.kind ?? '') : '';
  useEffect(() => {
    if (row) return;
    let live = true;
    const t = setTimeout(
      () => {
        api<{ field: string; value: string } | null>(
          `/api/next/${kind}` + query({ project, kind: counterKind || undefined }),
          'GET',
        )
          .then((r) => live && setAuto(r ?? { field: '', value: '' }))
          .catch(() => {});
      },
      kind === 'kahta' ? 120 : 0,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [kind, project, counterKind, row]);
  /**
   * One answer, written to two columns.
   *
   * «شرح / تفصیل» is now the only explanation box on the form. Four sections also have a `notes`
   * column, and the printed sheets, the searches and every document saved before this change read
   * it — so the box writes both: what the office types is saved in `description` *and* in `notes`,
   * and emptying the box empties both. The `notes` field itself is retired from the form, so the
   * value is never drawn twice and a save never overwrites a column nobody was shown.
   */
  const mirrorOf = (key: string) => m.fields.find((f) => f.key === key)?.mirror;
  const valueChange = (key: string, v: FormValue) => {
    const mirror = mirrorOf(key);
    set((d) => (mirror ? { ...d, [key]: v, [mirror]: v } : { ...d, [key]: v }));
  };
  /**
   * The boxes this form actually draws, in order.
   *
   * Three rules narrow the module's list. A **retired** field is not offered: the office asked for one
   * box and the second is written from the first. A field with a **`when`** is drawn only while the
   * sibling it names holds one of those values — the wage form asks a worker for his days and a
   * machine for its hours, never both. And a key that appears **twice** (the wage form's «کارمند» and
   * «ماشین», both writing `party_id`) keeps only the definition whose condition holds, so the form
   * shows one party box and the save reads one answer.
   */
  const visible: Field[] = [];
  for (const f of m.fields) {
    if (f.retired) continue;
    if (f.when && !f.when.is.includes(String(data[f.when.key] ?? ''))) continue;
    // One box per key: a key that appears twice («کارمند» and «ماشین», both writing `party_id`) keeps
    // only the definition that is on screen, so the save reads the party the office actually chose.
    const seen = visible.find((x) => x.key === f.key);
    if (seen) visible.splice(visible.indexOf(seen), 1);
    visible.push(f);
  }
  let suggested = '';
  try {
    // The same reckoning the server does (both in stored hundredths), then written the way every
    // figure on the screen is written: in whole units. The suggestion is what the box will hold if
    // the office accepts it, so the two must be the same kind of number.
    if (kind === 'receipts' && data.amount && data.exchange_rate)
      suggested = formatWhole(
        roundDiv(parseFixed(data.amount) * parseFixed(data.exchange_rate, 4), 10000n),
        2,
      );
    if (kind === 'settlements' && data.kind === 'work' && data.quantity && data.unit_price)
      suggested = formatWhole(roundDiv(parseFixed(data.quantity) * parseFixed(data.unit_price), 100n), 2);
  } catch {
    /* The server validates incomplete input. */
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (file && file.size > (kind === 'company' ? 2 : 8) * 1024 * 1024)
        throw new Error(t('records.fileTooLarge'));
      const envelope = {
        data,
        requestId: row ? undefined : requestId,
        version: row?.version,
        attachment: file ? await attachment(file) : undefined,
        removeAttachment: removeFile,
        scans: scansAllowed
          ? [
              ...keptScans.map((x) => ({ id: x.id, name: x.name })),
              ...newScans.map((x) => ({ name: x.name, base64: x.base64 })),
            ]
          : undefined,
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
      title={`${row ? t('records.edit') : t('records.new')} ${tt(m.singular)}`}
      hint={projectName ? `${t('records.project')}: ${projectName} — ${tt(m.hint)}` : tt(m.hint)}
      onClose={onClose}
      wide
    >
      <form onSubmit={submit}>
        <div className="dialog-body">
          {error && <ErrorBox text={error} />}
          <div className="form-grid">
            {visible.map((f) => {
              // A date picker is a labelled field of its own, so a wrapping caption would nest two
              // labels and the caption would be read (and drawn) twice; a checkbox carries its own
              // words beside the box and needs no band above it. Everything else takes the shared
              // caption.
              const own = f.type === 'date' || f.type === 'month' || f.type === 'bool';
              const showSuggestion =
                suggested &&
                ((kind === 'receipts' && f.key === 'equivalent_amount') ||
                  (kind === 'settlements' && f.key === 'amount'));
              // Two ways to name a party on a wage slip — pick the account, or type the name and let
              // the slip open it — so the field says which one wins and what happens if it is left
              // empty.
              const partyHint = kind === 'payroll' && f.key === 'party_name';
              // A checkbox is placed as itself: a caption band above a checkbox would print the
              // field's name twice, once in bold and once beside the box.
              if (f.type === 'bool')
                return (
                  <FieldInput
                    key={f.key}
                    f={f}
                    v={data[f.key]}
                    row={row}
                    project={project}
                    change={(v) => valueChange(f.key, v)}
                    auto={m.counter === f.key && !row}
                    quickAccount={f.key === 'account_id' || f.key === 'payee_account'}
                  />
                );
              return (
                <FormField
                  key={f.key}
                  // A date field draws its own caption over its own box; every other field takes
                  // the shared one, so a row of mixed controls has one caption band.
                  label={own ? undefined : tt(f.label)}
                  required={f.required}
                  wide={f.wide}
                  hint={
                    kind === 'payroll' && f.key === 'pay_month' && futureMonth ? (
                      t('records.futureMonth')
                    ) : partyHint ? (
                      t('records.partyAccountHint')
                    ) : showSuggestion ? (
                      <>
                        {t('records.suggestion')} <bdi>{suggested}</bdi> · {t('records.suggestionHint')}{' '}
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => valueChange(f.key, suggested)}
                        >
                          {t('records.useAmount')}
                        </button>
                      </>
                    ) : undefined
                  }
                >
                  <FieldInput
                    f={f}
                    v={data[f.key]}
                    row={row}
                    project={project}
                    change={(v) => valueChange(f.key, v)}
                    auto={m.counter === f.key && !row}
                    nextHint={
                      auto.field === f.key && auto.value
                        ? t('records.nextNumber').replace('{n}', auto.value)
                        : undefined
                    }
                    quickAccount={f.key === 'account_id' || f.key === 'payee_account'}
                  />
                </FormField>
              );
            })}
          </div>
          {m.attach && (
            <div className="embedded-panel">
              <div className="panel-title">
                <Paperclip size={18} />
                <h3>{kind === 'company' ? t('records.companyLogo') : t('records.attachment')}</h3>
              </div>
              <input
                type="file"
                aria-label={t('records.chooseFile')}
                accept={
                  kind === 'company' ? '.png,.jpg,.jpeg,.gif' : '.pdf,.png,.jpg,.jpeg,.gif,.doc,.docx'
                }
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <small className="help">
                {t('records.maxSize').replace('{n}', kind === 'company' ? '2' : '8')}
              </small>
              {row?.attachment_name && (
                <label className="check-line">
                  <input
                    type="checkbox"
                    checked={removeFile}
                    onChange={(e) => setRemove(e.target.checked)}
                  />{' '}
                  {t('records.detach')} {row.attachment_name}
                </label>
              )}
            </div>
          )}
          {scansAllowed && (
            <div className="embedded-panel scan-panel">
              <div className="panel-title">
                <Paperclip size={18} />
                <h3>{t('records.scans')}</h3>
              </div>
              <p className="help">{t('records.scansHint')}</p>
              <div className="scan-add">
                <label className="btn">
                  <Plus size={17} /> {t('records.scansAdd')}
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,.png,.jpg,.jpeg,application/pdf,.pdf"
                    aria-label={t('records.scansAdd')}
                    disabled={scanBusy}
                    onChange={(e) => {
                      const picked = [...(e.target.files ?? [])];
                      e.currentTarget.value = '';
                      if (!picked.length) return;
                      setScanBusy(true);
                      void (async () => {
                        try {
                          const room = SCANS_PER_BILL - keptScans.length - newScans.length;
                          // What the bill already weighs: the scans it kept plus those added in this
                          // visit. The server refuses a set over the ceiling; reading it here says
                          // which file was left out before the office fills the rest of the form.
                          let weight =
                            keptScans.reduce((sum, x) => sum + x.size_bytes, 0) +
                            newScans.reduce((sum, x) => sum + x.size, 0);
                          const accepted: FreshScan[] = [];
                          let tooHeavy = false,
                            tooLarge = false;
                          for (const [i, f] of picked.slice(0, Math.max(0, room)).entries()) {
                            if (!/\.(png|jpe?g|pdf)$/i.test(f.name)) continue;
                            const sent = await scanPayload(f);
                            const size = Math.floor(sent.base64.length * 0.75);
                            if (size > SCAN_MAX_BYTES) {
                              tooLarge = true;
                              continue;
                            }
                            if (weight + size > SCANS_PER_BILL_BYTES) {
                              tooHeavy = true;
                              continue;
                            }
                            weight += size;
                            accepted.push({
                              key: `${Date.now()}-${i}-${f.name}`,
                              name: sent.name,
                              base64: sent.base64,
                              size,
                            });
                          }
                          setNewScans((old) => [...old, ...accepted]);
                          setError(
                            picked.length > room
                              ? t('records.scansTooMany')
                              : tooLarge
                                ? t('records.scanTooLarge')
                                : tooHeavy
                                  ? t('records.scansTooHeavy')
                                  : '',
                          );
                        } finally {
                          setScanBusy(false);
                        }
                      })();
                    }}
                  />
                </label>
                <small className="help">
                  {t('records.scansLimit')
                    .replace('{n}', String(SCANS_PER_BILL))
                    .replace('{mb}', String(Math.round(SCANS_PER_BILL_BYTES / (1024 * 1024))))}
                </small>
              </div>
              {keptScans.length + newScans.length > 0 && (
                <ul className="scan-list">
                  {keptScans.map((x) => (
                    <li key={'k' + x.id}>
                      <FileText size={16} />
                      <span className="scan-name">{x.name}</span>
                      <small>{fileSize(x.size_bytes, t('common.kb'), t('common.mb'))}</small>
                      {row && (
                        <a
                          className="btn compact"
                          href={`/api/scans/${x.id}/file` + query({ project, expense: row.id })}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t('records.view')}
                        </a>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={t('records.scanRemove')}
                        title={t('records.scanRemove')}
                        onClick={() => setKeptScans((old) => old.filter((y) => y.id !== x.id))}
                      >
                        <X size={16} />
                      </button>
                    </li>
                  ))}
                  {newScans.map((x) => (
                    <li key={x.key}>
                      <FileText size={16} />
                      <span className="scan-name">{x.name}</span>
                      <small>{fileSize(x.size, t('common.kb'), t('common.mb'))}</small>
                      <Badge value="ok" label={t('records.scanNew')} />
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={t('records.scanRemove')}
                        title={t('records.scanRemove')}
                        onClick={() => setNewScans((old) => old.filter((y) => y.key !== x.key))}
                      >
                        <X size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!keptScans.length && !newScans.length && (
                <small className="muted">{t('records.scansNone')}</small>
              )}
            </div>
          )}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy}>
            <Check size={17} />
            {busy ? t('common.saving') : t('records.saveRecord')}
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
  const { t } = useI18n();
  return (
    <div className="document-head">
      <div>
        {company?.logo && (
          <img
            className="print-logo"
            src={`/api/file/company/1?v=${company.version}`}
            alt={t('app.name')}
          />
        )}
        <span>{company?.name || t('app.name')}</span>
        <h2>{title}</h2>
        {project && (
          <small>
            {t('records.project')}: {project}
          </small>
        )}
      </div>
      <div>
        <span>{t('records.printDate')}</span>
        <strong>{<DateNode date={today()} />}</strong>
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
  const { t, tt } = useI18n();
  const m = modules[kind],
    // A retired field is not drawn on the document: the box that replaced it holds the same text, and
    // the sheet used to print «شرح / تفصیل» and «ملاحظات» one under the other with the same sentence
    // in both — the two boxes the office asked to be made one.
    keys = [...new Set([...m.columns, ...m.fields.filter((f) => !f.retired).map((f) => f.key)])];
  return (
    <Dialog
      title={tt(m.singular)}
      hint={row.doc_no ? `${t('records.docNo')}: ${row.doc_no}` : undefined}
      onClose={onClose}
      wide
    >
      <div className="dialog-body">
        <div className="print-sheet">
          <DocumentHeading
            title={tt(m.singular)}
            company={session.company}
            project={session.projects.find((p) => p.id === project)?.name}
          />
          <dl className="detail-grid">
            {keys
              .filter((k) => row[k] != null && row[k] !== '')
              .map((k) => (
                <div key={k}>
                  <dt>{tt(fieldFor(m, k).label)}</dt>
                  <dd>
                    <Cell module={m} name={k} row={row} />
                  </dd>
                </div>
              ))}
          </dl>
          {kind === 'expenses' && row.reviewed_at && (
            <p className="help">
              {t('records.reviewer')}: {row.reviewer_label ?? '—'} · <DateNode date={row.reviewed_at} />
            </p>
          )}
          {row.approval_note && (
            <p className="help">
              {t('records.reviewNote')}: {row.approval_note}
            </p>
          )}
          {row.machines?.length > 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('records.machine')}</th>
                    <th>{tt('شروع')}</th>
                    <th>{tt('ختم')}</th>
                    <th>{tt('واحدهای کرایه')}</th>
                    <th>{t('records.hireBasis')}</th>
                    <th>{tt('جمع کرایه')}</th>
                  </tr>
                </thead>
                <tbody>
                  {row.machines.map((r: Row) => (
                    <tr key={r.machine_id}>
                      <td>{r.machine_label}</td>
                      <td>
                        <DateNode date={r.start_date} />
                      </td>
                      <td>
                        <DateNode date={r.end_date} />
                      </td>
                      <td>{r.units ?? '—'}</td>
                      {/* A hire is counted on its own window — the days the contract names, or the
                          months the office's calendar gives — so the reader of a printed contract
                          never has to guess what «۶» counts. There is one reckoning now, so the cell
                          says it once instead of choosing between two words that were the same. */}
                      <td>{t('records.hireCalendar')}</td>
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
                  ? [t('sign.issuer'), t('sign.finance'), t('sign.receiver')]
                  : [t('sign.issuer'), t('sign.approver'), t('sign.receiver')]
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
        {/* The papers filed with a bill: each one opens in the browser's own viewer — a photograph
            inline, a PDF in the PDF viewer — so the office checks the sheet behind the number
            without downloading it first. */}
        {kind === 'expenses' &&
          (row.scans ?? []).map((x: Row) => (
            <a
              key={'scan' + String(x.id)}
              className="btn"
              href={`/api/scans/${x.id}/file` + query({ project, expense: row.id })}
              target="_blank"
              rel="noreferrer"
              title={String(x.name ?? '')}
            >
              <Paperclip size={17} /> {String(x.name ?? t('records.scans'))}
            </a>
          ))}
        {kind === 'contracts' && row.party_type === 'kahta' && (
          <>
            <Link className="btn primary" to={`/reports?tab=ledger&contract=${row.id}`} onClick={onClose}>
              {t('records.statement')}
            </Link>
          </>
        )}
        {kind === 'machinery' && (
          <Link className="btn" to={`/m/accounts/${row.account_id}`} onClick={onClose}>
            {t('records.statement')}
          </Link>
        )}
        {kind === 'employees' && row.account_id && (
          <Link className="btn" to={`/m/accounts/${row.account_id}`} onClick={onClose}>
            {t('records.statement')}
          </Link>
        )}
        {/* The payroll slips are set aside for now; a party's money is settled on «تصفیه‌حساب», and
            the statement link above is the way to its card. */}
        {(kind === 'employees' || kind === 'machinery') && (
          <Link
            className="btn primary"
            to={`/m/settlement?party=${row.id}&partyType=${kind === 'machinery' ? 'machine' : 'employee'}`}
            onClick={onClose}
          >
            {t('nav.settlement')}
          </Link>
        )}
        {/* Almost every document leaves the office on paper: the view of every section prints, and
            the sections that are real documents (a receipt, an expense, a payslip) also carry the
            signature lines. */}
        <button className="btn primary" onClick={() => window.print()}>
          <Printer size={17} /> {t('records.printPdf')}
        </button>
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
  const { t } = useI18n();
  // The dialog opens on the state the bill is actually in. It started on «تأیید» for every bill, so a
  // reviewer opening a bill that was already approved had only to press the confirm button to move
  // it — and a bill they had rejected could be approved by a second press of the same button without
  // ever choosing to. A bill waiting for review has no state yet, and then approval is the answer.
  const [state, set] = useState(
      ['approved', 'rejected', 'recheck'].includes(String(row.approval_status))
        ? String(row.approval_status)
        : 'approved',
    ),
    [note, setNote] = useState(row.approval_note ?? ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <Dialog
      title={t('records.review')}
      hint={row.doc_no ? `${t('records.bill')} ${row.doc_no}` : undefined}
      onClose={onClose}
    >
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
          <FormField label={t('records.reviewResult')} required>
            <Select
              label={t('records.reviewResult')}
              value={state}
              onChange={set}
              options={[
                ['approved', t('records.approve')],
                ['rejected', t('records.reject')],
                ['recheck', t('records.recheck')],
              ]}
            />
          </FormField>
          <FormField label={t('records.note')}>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          </FormField>
        </div>
        <div className="dialog-foot">
          <button className="btn primary" disabled={busy}>
            <Check size={16} /> {t('records.submitResult')}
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
  const { t } = useI18n();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <Dialog
      title={t('records.archiveTitle')}
      hint={kind === 'projects' ? t('records.archiveProject') : t('records.archiveRecord')}
      onClose={onClose}
    >
      <div className="dialog-body">
        {error && <ErrorBox text={error} />}
        <p>
          {t('records.archiveAsk').replace(
            '{name}',
            String(row.name ?? row.title ?? row.doc_no ?? row.description ?? ''),
          )}
        </p>
      </div>
      <div className="dialog-foot">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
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
          <Archive size={17} /> {t('records.archive')}
        </button>
      </div>
    </Dialog>
  );
}
function AccountDialog({
  row,
  project,
  role,
  session,
  onClose,
}: {
  row: Row;
  project: number | null;
  role: Role;
  session: Session;
  onClose: () => void;
}) {
  const { t, tt } = useI18n();
  const download = useDownload();
  const [rev, setRev] = useState(0);
  // The movement list is paged like every other list. It used to be one fixed request of 500 rows,
  // so an account with a longer history showed its newest 500 and simply stopped — while the balance
  // figures above it counted the whole account, and nothing said the list was cut.
  const [cursor, setCursor] = useState<(string | number | null)[]>([null]),
    [size, setSize] = useState<number>(readPageSize);
  useEffect(() => setCursor([null]), [size, row.id]);
  const r = useRemote<Row & { next?: string | null; total?: number }>(
    `/api/accounts/ledger` + query({ project, account: row.id, before: cursor.at(-1), limit: size }),
    rev,
  );
  // A jump by number needs the cursors, so the target lives here and one page is read per arrival —
  // the same rule the record listings follow.
  const [targetPage, setTargetPage] = useState<number | null>(null);
  const jumpTo = (wanted: number, direction: 'back' | 'forward') => {
    if (direction === 'back') {
      setCursor((a) => a.slice(0, wanted + 1));
      setTargetPage(null);
      return;
    }
    setTargetPage(wanted);
  };
  useEffect(() => {
    if (targetPage === null) return;
    const at = cursor.length - 1;
    if (at >= targetPage) {
      if (at > targetPage) setCursor((a) => a.slice(0, targetPage + 1));
      return setTargetPage(null);
    }
    if (r.loading || !r.data) return;
    if (!r.data.next) return setTargetPage(null);
    setCursor((a) => [...a, r.data!.next ?? null]);
  }, [targetPage, cursor.length, r.data, r.loading]);
  const [rebuilding, setRebuilding] = useState(false),
    [note, setNote] = useState('');
  // A repair recomputes the balance from the documents; it never edits a document.
  async function rebuild() {
    setRebuilding(true);
    try {
      await api('/api/accounts/rebuild' + query({ project, account: row.id }), 'POST', {});
      setNote(t('records.rebuilt'));
      setRev((v) => v + 1);
    } catch (e) {
      setNote(message(e));
    } finally {
      setRebuilding(false);
    }
  }
  const sourceLabel: Record<string, string> = {
    receipt: tt('رسید پول'),
    expense: tt('مصرف'),
    advance: tt('پیش‌پرداخت'),
    revenue: tt('عاید تسلیم‌شده'),
    payroll: tt('معاش'),
    credit: tt('اجرا / جمع'),
    settlement: tt('تصفیه‌حساب'),
    opening: tt('بیلانس اولیه'),
  };
  return (
    <Dialog title={`${row.code} · ${row.name}`} hint={t('records.kahtaHint')} onClose={onClose} wide>
      {/* The account card prints, and this wrapper is what makes that work. The print rule shows the
          `.print-sheet` of a page and hides everything else — the listing underneath included. A head
          that was merely `.print-only` left the dialog's sheet outside the rule, so the card printed on
          top of the full list of every kahta in the office. */}
      <div className="dialog-body stack print-sheet">
        {/* The page an office hands a contractor or files beside a balance sheet: it was the one screen
            with money on it and no way out onto paper. */}
        <div className="print-only">
          <DocumentHeading
            title={t('records.kahtaCard')}
            company={session.company}
            project={session.projects.find((p) => p.id === project)?.name}
          />
        </div>
        {r.loading ? (
          <Loading />
        ) : r.error ? (
          <ErrorBox text={r.error} />
        ) : (
          <>
            {/* The three figures the paper balance sheet starts with, one row per currency. */}
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{tt('واحد پولی')}</th>
                    <th>{tt('آمد (بدهکار)')}</th>
                    <th>{tt('رفت (بستانکار)')}</th>
                    <th>{tt('بیلانس (خارج + / داخل −)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(r.data?.totals ?? []).map((x: Row) => (
                    <tr key={x.currency}>
                      <td>{x.currency}</td>
                      <td>
                        <Money value={x.debit} currency={x.currency} />
                      </td>
                      <td>
                        <Money value={x.credit} currency={x.currency} />
                      </td>
                      <td>
                        <strong className={BigInt(x.balance) < 0n ? 'negative' : ''}>
                          <Money value={x.balance} currency={x.currency} />
                        </strong>
                      </td>
                    </tr>
                  ))}
                  {!r.data?.totals.length && (
                    <tr>
                      <td colSpan={4}>
                        <span className="muted">{t('records.noMovement')}</span>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{tt('تاریخ')}</th>
                    <th>{tt('گردش')}</th>
                    <th>{tt('سند')}</th>
                    <th>{tt('تفصیل')}</th>
                    <th>{tt('آمد')}</th>
                    <th>{tt('رفت')}</th>
                    <th>{tt('بیلانس تا این تاریخ (خارج + / داخل −)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(r.data?.rows ?? []).map((m: Row) => (
                    <tr key={m.id}>
                      <td>
                        <DateNode date={m.entry_date} />
                      </td>
                      <td>{sourceLabel[m.source] ?? m.source}</td>
                      <td dir="ltr">{m.doc_no ?? '—'}</td>
                      <td>{m.description ?? '—'}</td>
                      <td>{BigInt(m.debit) > 0n && <Money value={m.debit} currency={m.currency} />}</td>
                      <td>{BigInt(m.credit) > 0n && <Money value={m.credit} currency={m.currency} />}</td>
                      <td>
                        <strong className={BigInt(m.running) < 0n ? 'negative' : ''}>
                          <Money value={m.running} currency={m.currency} />
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!r.data?.rows.length && <Empty description={t('records.noMovement')} />}
            {!!r.data?.rows.length && (
              <Pager
                page={cursor.length - 1}
                count={r.data.rows.length}
                total={r.data.total}
                size={size}
                onSize={(next) => {
                  setSize(next);
                  writePageSize(next);
                }}
                busy={r.loading}
                onFirst={() => setCursor([null])}
                hasMore={!!r.data.next}
                previous={() => setCursor((a) => a.slice(0, -1))}
                next={() => setCursor((a) => [...a, r.data!.next ?? null])}
                onGoTo={jumpTo}
              />
            )}
            {note && <p className="muted">{note}</p>}
          </>
        )}
      </div>
      <div className="dialog-foot no-print">
        <button className="btn primary" onClick={() => window.print()}>
          <Printer size={17} /> {t('records.printPdf')}
        </button>
        {/* The statement as a file: the same rows and totals the sheet prints, for the office that
            files a month rather than a photograph of it. */}
        <button
          className="btn"
          disabled={download.busy === 'account'}
          onClick={() =>
            void download.run('account', '/api/report-export/account' + query({ project, account: row.id }))
          }
        >
          <Download size={17} />{' '}
          {download.busy === 'account' ? t('common.preparing') : t('records.downloadSheet')}
        </button>
        {/* The card is the sheet; the statement page is the screen it is read on — a whole width, with
            the currency, the kind of document, a date window, a search and the order of the rows. */}
        <Link className="btn" to={`/m/accounts/${row.id}`} onClick={onClose}>
          <FileText size={16} /> {t('records.statementPage')}
        </Link>
        <Link className="btn" to={`/m/expenses?account=${row.id}`} onClick={onClose}>
          {tt('مصارف')}
        </Link>
        <Link className="btn" to={`/m/advances?account=${row.id}`} onClick={onClose}>
          {tt('پیش‌پرداخت‌ها')}
        </Link>
        <Link className="btn" to={`/m/receipts?account=${row.id}`} onClick={onClose}>
          {tt('رسیدات پول')}
        </Link>
        {canArchive(role) && (
          <button className="btn" disabled={rebuilding} onClick={() => void rebuild()}>
            <RefreshCw size={16} /> {t('records.rebuild')}
          </button>
        )}
        {canWrite(role) && (
          <>
            <Link className="btn" to={`/m/expenses?account=${row.id}&new=1`} onClick={onClose}>
              {tt('مصرف')}
            </Link>
            <Link className="btn primary" to={`/m/advances?account=${row.id}&new=1`} onClick={onClose}>
              <Plus size={16} /> {tt('پیش‌پرداخت')}
            </Link>
          </>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Where an account's own kind is edited.
 *
 * A party's details live on the document that made it — a worker on the employee file, a machine on
 * the machine, a contract on the contract, a currency house on its own record — so the account page
 * sends the reader *there* instead of opening a generic box that would carry none of those columns.
 * `null` means the party was added by hand in the book itself and has no other file: the account
 * form is then its own form.
 */
const editorPages: Record<string, string> = {
  employee: '/m/employees',
  machine: '/m/machinery',
  contract: '/m/contracts',
  sarafi: '/m/sarafi',
};
function whereEdited(row: Row) {
  // The employee file is found by the account itself (`employee_id` on the row), because an account
  // adopted from an earlier advance may not have been stamped yet; every other kind is found by the
  // record that owns the account.
  if (row.employee_id) return `${editorPages.employee}?edit=${row.employee_id}`;
  const page = editorPages[String(row.owner_type)];
  if (!page || !row.owner_id) return null;
  return `${page}?edit=${row.owner_id}`;
}

/**
 * The card of one funder: who it is, how to reach it, and — the part the office actually needs —
 * the account it holds in every project with its standing balance in both currencies, summed into
 * one figure at the top. Editing is one button away and reuses the normal record form, so there is
 * only one place a funder is typed.
 *
 * The card prints: it is the sheet the office hands a funder or files beside its own papers, so it
 * carries a document heading and a signature line, and the print rule shows only this sheet.
 */
function SarafiDialog({
  row,
  project,
  session,
  onClose,
  onEdit,
}: {
  row: Row;
  project: number | null;
  session: Session;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { t, tt } = useI18n();
  const i18n = useI18n();
  const [refresh, setRefresh] = useState(0);
  const r = useRemote<Row>(`/api/data/sarafi/${row.id}`, refresh);
  const [copied, setCopied] = useState('');
  // A currency deal with this funder is written right here on its card: one currency handed over, the
  // other taken, and the same standing balance below moves with it. The deal stays a document of its
  // own (`kind='exchange'`), saved through the same form every section uses, so there is no second
  // place a deal is typed and no sidebar entry for it.
  // Which account's project the deal belongs to: a funder's card may be open in merged scope.
  const [deal, setDeal] = useState<number | null>(null);
  const calendar = session.company?.calendar ?? 'gregorian';
  const accounts: Row[] = r.data?.accounts ?? [];
  // The funder's own standing balance across every project: the sum the row carries in the list,
  // read here from the card's own accounts so the figure and the breakdown below cannot disagree.
  const totalAfn = accounts.reduce((sum: bigint, a: Row) => sum + BigInt(a.afn ?? 0), 0n);
  const totalUsd = accounts.reduce((sum: bigint, a: Row) => sum + BigInt(a.usd ?? 0), 0n);
  const details: [string, unknown][] = [
    [tt('کد'), row.code],
    [tt('شخص رابط'), row.contact],
    [tt('شماره تماس'), row.phone],
    [tt('آدرس'), row.address],
    [tt('نمبر جواز / تذکره'), row.identity_no],
    [tt('ایمیل'), row.email],
    // A rate is not money: it is a figure with its own scale (stored ×10,000), and the card prints it
    // the way the list and the form print it — the raw stored integer (`25000`) it printed before was
    // neither the rate the office typed nor a figure it could read.
    [
      tt('کمیشن (فیصد × ۱۰۰)'),
      row.commission_rate == null || row.commission_rate === ''
        ? ''
        : formatFixed(row.commission_rate, 4, true),
    ],
    [tt('ملاحظات'), row.notes],
  ];
  return (
    <Dialog title={row.name} hint={tt('حساب تمویل‌کننده')} onClose={onClose} wide>
      {/* The print wrapper: the print rule shows the `.print-sheet` of a page and hides the listing
          underneath it, so the statement prints alone on its page rather than over a list of funders. */}
      <div className="dialog-body stack print-sheet">
        <div className="print-only">
          <DocumentHeading title={t('records.funderStatement')} company={session.company} />
        </div>
        <dl className="fact-grid">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={value ? '' : 'muted'}>{value ? String(value) : '—'}</dd>
            </div>
          ))}
          <div>
            <dt>{tt('فعال')}</dt>
            <dd>
              <Badge value={row.active ? 'ok' : 'off'} label={row.active ? tt('فعال') : tt('غیرفعال')} />
            </dd>
          </div>
        </dl>
        <div className="funder-total">
          <div>
            <span>{tt('بیلانس تمویل‌کننده‌گان')} · AFN</span>
            <strong className={totalAfn < 0n ? 'negative' : ''}>
              <Money value={totalAfn.toString()} currency="AFN" />
            </strong>
          </div>
          <div>
            <span>{tt('بیلانس تمویل‌کننده‌گان')} · USD</span>
            <strong className={totalUsd < 0n ? 'negative' : ''}>
              <Money value={totalUsd.toString()} currency="USD" />
            </strong>
          </div>
        </div>
        <h3 className="section-head">{t('records.funderAccounts')}</h3>
        {r.loading ? (
          <Loading />
        ) : r.error ? (
          <ErrorBox text={r.error} />
        ) : accounts.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{tt('پروژه')}</th>
                  <th>{tt('حساب کهاته')}</th>
                  <th>{tt('بیلانس (AFN)')}</th>
                  <th>{tt('بیلانس (USD)')}</th>
                  <th className="no-print">{tt('عملیات')}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td>{a.project_label ?? '—'}</td>
                    <td className="leading-cell">
                      {a.code} · {row.name}
                    </td>
                    <td>
                      <Money value={a.afn} currency="AFN" />
                    </td>
                    <td>
                      <Money value={a.usd} currency="USD" />
                    </td>
                    <td className="no-print">
                      <div className="row-actions small-actions">
                        <Link className="btn compact" to={`/m/accounts/${a.id}`} onClick={onClose}>
                          {t('records.statement')}
                        </Link>
                        <Link className="btn compact" to={`/m/receipts?account=${a.id}`} onClick={onClose}>
                          {t('nav.receipts')}
                        </Link>
                        {canWrite(session.user!.role) && a.project_id ? (
                          <button
                            type="button"
                            className="btn compact"
                            onClick={() => setDeal(Number(a.project_id))}
                            title={t('nav.exchange')}
                          >
                            {t('nav.exchange')}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={t('records.sarafiNoAccount')} description={t('records.sarafiNoAccountHint')} />
        )}
        <Signatures names={[t('sign.issuer'), t('sign.approver')]} />
        {deal && canWrite(session.user!.role) ? (
          <RecordEditor
            kind="exchange"
            row={null}
            project={deal}
            calendar={calendar}
            prefill={{ sarafi_id: row.id }}
            onClose={() => setDeal(null)}
            onSaved={() => {
              setDeal(null);
              setRefresh((n) => n + 1);
            }}
          />
        ) : null}
        <div className="dialog-foot no-print">
          {copied && <span className="good">{copied}</span>}
          <button
            type="button"
            className="btn"
            onClick={() => {
              const text = [row.code, row.name, row.contact, row.phone].filter(Boolean).join(' · ');
              void navigator.clipboard
                ?.writeText(text)
                .then(() => setCopied(t('records.copied')))
                .catch(() => setCopied(''));
            }}
          >
            <Copy size={16} /> {t('records.copyContact')}
          </button>
          <button type="button" className="btn" onClick={() => window.print()}>
            <Printer size={16} /> {t('records.printPdf')}
          </button>
          {project ? null : <span className="muted">{i18n.n(accounts.length)}</span>}
          <button
            type="button"
            className="btn primary"
            onClick={onEdit}
            disabled={!canWrite(session.user!.role)}
          >
            <Pencil size={16} /> {t('records.edit')}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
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
  project: Scope;
  session: Session;
  onReload: () => Promise<void>;
}) {
  const i18n = useI18n();
  const { t, tt } = i18n;
  const m = Object.hasOwn(modules, kind) ? modules[kind] : undefined,
    role = session.user!.role,
    // The office's calendar (a company-wide fact, not this reader's display setting) decides which
    // stored month a payroll list opens on and how a month's days are counted.
    officeCalendar = session.company?.calendar ?? 'gregorian';
  const [params, setParams] = useSearchParams();
  const url = useLocation();
  const go = useNavigate();
  const [filter, setFilter] = useState(params.get('status') ?? ''),
    // The book of parties is narrowed by kind («کارمندان»، «ماشین‌ری»، «صرافی»), which is a column of
    // the row rather than a status. Kept beside the status so the two clear together.
    [kindFilter, setKindFilter] = useState(params.get('kind') ?? ''),
    // The order the reader asked for. Server-side, like every other list in the book: a page of 25
    // sorted in the browser would only sort the 25 already on screen and pass it off as the list.
    [sort, setSort] = useState(params.get('sort') ?? 'date_desc'),
    [find, setFind] = useState(''),
    [dates, setDates] = useState({ from: '', to: '' }),
    [dateFilter, setDateFilter] = useState(false),
    [month, setMonth] = useState(kind === 'payroll' ? currentMonthKey(officeCalendar) : ''),
    [category, setCategory] = useState(''),
    [cursor, setCursor] = useState<(string | number | null)[]>([null]),
    // The rows per page is the reader's choice and is remembered across lists, so a bookkeeper who
    // likes a hundred rows on screen does not have to set it again on every section.
    [size, setSize] = useState<number>(readPageSize);
  const [rev, setRev] = useState(0),
    [flash, setFlash] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [saved_file, setSavedFile] = useState<{ name: string; bytes: number } | null>(null);
  const download = useDownload();
  // `project` rides with the dialog: the project this particular action belongs to, which is the
  // row's own project in a merged list and the header's pick otherwise.
  const [modal, setModal] = useState<{ action: string; row: Row | null; project?: number | null } | null>(
    null,
  );
  const q = useDebounce(find),
    account = params.get('account'),
    contract = params.get('contract'),
    machine = params.get('machine'),
    // A link from another page names the row it wants open — the account a receipt was paid into, the
    // employee a wage is being recorded for. It is read here once, so every entry point opens the same
    // form instead of each writing its own copy of it.
    editId = params.get('edit'),
    payee = params.get('payee'),
    receiver = params.get('receiver'),
    party = params.get('party'),
    // Which kind of party the link names — a worker's file opens a worker's wage, a machine's (or a
    // rented vehicle's) a hire.
    partyType = ['employee', 'machine', 'rented_vehicle'].includes(params.get('partyType') ?? '')
      ? params.get('partyType')
      : '',
    // The list reads exactly what the header's picker says — one project, or every project the
    // reader may open. There is no second scope switch on the page that could disagree with it.
    everyone = !m?.scope && project === 'all',
    // A page this role may not open is not a page at all (`src/nav.ts`): it never reaches this
    // screen, and if a bookmarked `/m/kahta` does, `m` is undefined and the reader gets the
    // «چنین صفحه‌ای نیست» answer below instead of a list built from a section that no longer exists.
    allowed = m && (m.scope ? role === 'super_admin' : project !== null),
    // A document belongs to one project. Every form here — a new record, a review, an archive, an
    // account card, an import — acts inside one project, and while the reader is in the merged view
    // there is no honest answer to «which one». Rather than quietly filing it under whichever
    // project the header showed last, the page asks for a project first.
    picked = typeof project === 'number' ? project : null,
    // A document lives in one project: while the merged view is on, the forms that file a new
    // document ask for a project instead of being handed an empty one.
    // Anything the reader narrowed by: a search, a status, a date window, a month, a category, or a
    // link that opened this list for one account, contract or machine. Used only to tell «the office
    // has no such documents» from «nothing here matches what you asked for» — two different screens.
    filtered = Boolean(
      q ||
      filter ||
      kindFilter ||
      dates.from ||
      dates.to ||
      month ||
      category ||
      account ||
      contract ||
      machine,
    ),
    needsProject = !m?.scope && picked === null,
    // A row opened from the merged list carries its own project; an action on it belongs there.
    rowProject = (row: Row) => (everyone ? Number(row.project_id) : (picked ?? Number(row.project_id))),
    // The title of a merged list names the merged scope; a single-project list names its project,
    // so the heading never leaves the reader guessing which figures are on screen.
    heading = m?.scope
      ? t('nav.workspace')
      : picked !== null
        ? (session.projects.find((p) => p.id === picked)?.name ?? '')
        : t('records.allProjects');
  // Navigating between two sections (a kahta card links to its expenses, then to its advances)
  // changes the route but keeps the component mounted for a moment: the status filter, the search
  // and the dates of the section that was left must not be carried into the next one, or a reader
  // clicks «مصارف» and lands on the previous page's filtered list of a different section.
  useEffect(() => {
    setFilter(params.get('status') ?? '');
    setKindFilter(params.get('kind') ?? '');
    setSort(params.get('sort') ?? 'date_desc');
    setFind('');
    setDates({ from: '', to: '' });
    setDateFilter(false);
    setCategory('');
    setMonth(kind === 'payroll' ? currentMonthKey(officeCalendar) : '');
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setFilter(params.get('status') ?? '');
    setKindFilter(params.get('kind') ?? '');
    setSort(params.get('sort') ?? 'date_desc');
  }, [url.search]);
  useEffect(() => {
    setCursor([null]);
  }, [
    q,
    filter,
    kindFilter,
    sort,
    dates.from,
    dates.to,
    month,
    project,
    everyone,
    account,
    contract,
    machine,
    category,
    size,
  ]);
  // A new page size re-reads the list from its first page: keeping the old cursor would show the
  // rows that happen to follow a boundary the reader never sees.
  const changeSize = (next: number) => {
    setSize(next);
    writePageSize(next);
  };
  // «پاک کردن صافی‌ها» puts the list back to the section itself: the boxes, the status, the dates and
  // the month go, and the address loses the parts that carried them so a reload lands on the same
  // honest list rather than the filter the reader just cleared.
  const clearFilters = () => {
    setFind('');
    setFilter('');
    setKindFilter('');
    setDates({ from: '', to: '' });
    setCategory('');
    setSort('date_desc');
    setMonth(kind === 'payroll' ? currentMonthKey(officeCalendar) : '');
    const next = new URLSearchParams(params);
    for (const key of [
      'status',
      'kind',
      'account',
      'contract',
      'machine',
      'from',
      'to',
      'category',
      'sort',
    ])
      next.delete(key);
    setParams(next, { replace: true });
  };
  // `?edit=<id>` opens that row's form. It is how «کارمندان» is reached from the accounts book —
  // the account says which employee file it belongs to — and how an account of any other kind is
  // edited in the form of that kind rather than in a generic box.
  const handledEdit = useRef<string | null>(null);
  useEffect(() => {
    if (!editId || !m || !allowed || !canWrite(role) || m.readOnly) return;
    if (handledEdit.current === `${kind}:${editId}`) return;
    handledEdit.current = `${kind}:${editId}`;
    let live = true;
    const owner = typeof picked === 'number' ? picked : null;
    api<Row>(`/api/data/${kind}/${editId}` + query({ project: owner ?? scopeValue(project) }))
      .then((row) => {
        if (live) setModal({ action: 'edit', row, project: owner });
      })
      .catch((e) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [editId, kind, allowed, role, picked, project, m]);
  useEffect(() => {
    if (
      params.get('new') === '1' &&
      m &&
      allowed &&
      picked !== null &&
      canWrite(role) &&
      // A wage opens on «new» only when a party sent the reader there — otherwise the month's wage
      // list is a list, and a form standing open over it on every visit is a form saved by accident.
      (party ? true : !['payroll', 'company'].includes(kind)) &&
      !m.readOnly
    )
      setModal({ action: 'edit', row: null, project: picked });
  }, [url.search, allowed, kind, role, picked, m, party]);
  useEffect(() => {
    if (flash) {
      const t = setTimeout(() => setFlash(''), 5000);
      return () => clearTimeout(t);
    }
  }, [flash]);
  const filters = {
    project: m?.scope ? null : scopeValue(project),
    q,
    status: filter,
    kind: m?.listKinds ? kindFilter : null,
    ...dates,
    month: kind === 'payroll' ? month : null,
    account,
    contract,
    machine,
    category,
    sort,
  };
  const titles: Record<string, string> = {
    receipts: t('records.totalReceipts'),
    expenses: t('records.totalExpenses'),
    advances: t('records.totalAdvances'),
    revenue: t('records.totalRevenue'),
    payroll: t('records.totalPayroll'),
  };
  const totalled = Object.hasOwn(titles, kind);
  // The totals travel with the page, so a listing costs one request instead of two and both
  // halves always describe the same filter and the same save.
  const res = useRemote<PageRows & { totals?: Row[] | null }>(
    allowed
      ? `/api/data/${kind}` +
          query({ ...filters, before: cursor.at(-1), limit: size, totals: totalled ? 1 : null })
      : null,
    rev,
  );
  // The page just read can lose its last row to an archive, a review or a delete. The listing then
  // reloads an empty page whose cursor points at a row that no longer exists, and «قبلی» is the only
  // way out — which looks like the list itself lost its rows. When a page comes back empty and it is
  // not the first page, the list steps back one page.
  useEffect(() => {
    if (!res.data || res.loading || res.data.rows.length || cursor.length <= 1) return;
    setCursor((a) => (a.length > 1 ? a.slice(0, -1) : a));
  }, [res.data, res.loading, cursor.length]);
  // Moving to a page by number. Backwards is a slice of cursors already used; forwards has to read
  // each page to learn the next cursor, so the target is remembered and one page is opened per
  // arrival — never a loop of calls against a cursor that has not been read yet.
  const [target, setTarget] = useState<number | null>(null);
  const goTo = (wanted: number, direction: 'back' | 'forward') => {
    if (direction === 'back') {
      setCursor((a) => a.slice(0, wanted + 1));
      setTarget(null);
      return;
    }
    setTarget(wanted);
  };
  useEffect(() => {
    if (target === null) return;
    const at = cursor.length - 1;
    if (at === target) return setTarget(null);
    if (at > target) {
      setCursor((a) => a.slice(0, target + 1));
      return setTarget(null);
    }
    if (res.loading || !res.data) return;
    const after = res.data.next;
    // The end arrived before the wanted page: the filter is shorter than the count said (a document
    // was archived in another window). Stopping here is honest — the pager will re-read the total and
    // show the pages that really exist instead of an empty page numbered seven.
    if (!after) return setTarget(null);
    setCursor((a) => [...a, after as string | number]);
  }, [target, cursor.length, res.data, res.loading]);
  const stats = { data: totalled ? (res.data?.totals ?? null) : null };
  if (!m)
    return (
      <main className="page">
        <Empty title={t('common.notFound')} description={t('common.noneHint')} />
      </main>
    );
  if (!allowed)
    return (
      <main className="page">
        {m.scope ? (
          <Empty title={t('common.notFound')} description={t('common.notFoundHint')} />
        ) : (
          <>
            <PageTitle title={tt(m.title)} detail={tt(m.hint)} />
            <NoProject />
          </>
        )}
      </main>
    );
  const close = () => {
    setModal(null);
    if (params.has('new') || params.has('edit') || params.has('party')) {
      const updated = new URLSearchParams(params);
      updated.delete('new');
      updated.delete('edit');
      updated.delete('party');
      setParams(updated, { replace: true });
    }
  };
  const saved = () => {
    close();
    setRev((v) => v + 1);
    setFlash(t('common.saved'));
    if (['company', 'projects'].includes(kind)) void onReload().catch((e) => setError(message(e)));
    // The company card carries the office's own name for the product, so the tab, the header and the
    // printed head must follow a save at once instead of on the next hard refresh.
    if (kind === 'company') window.dispatchEvent(new Event('bonyaad:brand-changed'));
  };

  // Which project a dialog is about. A row read from the merged list belongs to its own project, so
  // every action on it — review, archive, the account card — asks the server about that project and
  // not about whichever one the header happens to show. Acting in the wrong project used to answer
  // «رکورد یافت نشد» and look like a missing document.
  const ownsRow = (row: Row): number | null => rowProject(row);
  const rowAction = async (action: string, row: Row) => {
    setError('');
    const owner = ownsRow(row);
    if (['archive', 'review', 'account', 'sarafi'].includes(action)) {
      setModal({ action, row, project: owner ?? picked });
      return;
    }
    setBusy(true);
    try {
      const fresh = await api(`/api/data/${kind}/${row.id}` + query({ project: owner ?? picked }));
      setModal({ action, row: fresh, project: owner ?? picked });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  // The file is read in the browser and posted as base64; the server opens it, checks every row the
  // same way a typed record is checked, and saves the whole sheet in one transaction.
  async function importSheet(file: File) {
    setBusy(true);
    setError('');
    setFlash('');
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error(t('records.fileTooLarge'));
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(new Error(t('records.importFailed')));
        reader.readAsDataURL(file);
      });
      const r = await api<{ imported: number }>('/api/import/' + kind, 'POST', {
        file: base64,
        project,
      });
      setSavedFile(null);
      setFlash(t('records.imported').replace('{n}', i18n.n(r.imported)));
      setRev((v) => v + 1);
    } catch (e) {
      setError(t('records.importOf').replace('{name}', file.name) + ' ' + message(e));
    } finally {
      setBusy(false);
    }
  }
  // Every file this screen saves says so afterwards: which name, how big, and — for an import — what
  // came of it. A button that quietly writes something in the downloads folder is not an answer.
  async function save(url: string, key: string) {
    setError('');
    setFlash('');
    setSavedFile(null);
    try {
      const file = await download.run(key, url);
      setSavedFile(file);
    } catch (e) {
      setError(message(e));
    }
  }
  // Filing a document needs a project: in the merged view the button is disabled and says why,
  // instead of opening a form that would have to guess where the document belongs.
  // «حساب‌ها» takes no hand-written row: the party is made by the document that names it, and the
  // page is where the balance is read (see `readOnly` in the catalogue).
  const add = canWrite(role) && !m.readOnly && kind !== 'company' && !needsProject;
  const statuses = m.status ? fieldFor(m, m.status).options : null;
  return (
    <main className="page">
      <PageTitle
        overline={heading}
        title={tt(m.title)}
        detail={tt(m.hint)}
        actions={
          <>
            <button
              className="btn"
              disabled={download.busy === 'xlsx'}
              onClick={() => void save(`/api/export/${kind}` + query(filters), 'xlsx')}
            >
              <Download size={17} /> {download.busy === 'xlsx' ? t('common.preparing') : t('common.export')}
            </button>
            <button
              className="btn"
              disabled={download.busy === 'csv'}
              onClick={() => void save(`/api/export-csv/${kind}` + query(filters), 'csv')}
            >
              <FileSpreadsheet size={17} /> {t('records.csv')}
            </button>
            {importable(kind) && !m.readOnly && (
              <button
                className="btn"
                title={t('records.templateHint')}
                disabled={download.busy === 'template'}
                onClick={() => void save(`/api/import-template/${kind}`, 'template')}
              >
                <FileSpreadsheet size={17} /> {t('records.template')}
              </button>
            )}
            {canWrite(role) && !m.readOnly && importable(kind) && (
              // A file picker dressed as a button. It carried a `disabled` class that no rule ever
              // drew, so with no project chosen it looked exactly like a live button, opened the
              // system dialog and then refused the file. `aria-disabled` and the pointer are what make
              // it read as unavailable, and the title says why.
              <label
                className={`btn import-btn${needsProject ? ' disabled' : ''}`}
                aria-disabled={needsProject || undefined}
                title={needsProject ? t('records.needsProject') : t('records.importHint')}
              >
                <Upload size={17} /> {t('records.import')}
                <input
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  hidden
                  disabled={needsProject}
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    e.target.value = '';
                    if (chosen) void importSheet(chosen);
                  }}
                />
              </label>
            )}
            {add && (
              <button
                className="btn primary"
                disabled={needsProject}
                title={needsProject ? t('records.needsProject') : undefined}
                onClick={() => setModal({ action: 'edit', row: null, project: picked })}
              >
                <Plus size={18} /> {tt(m.singular)} {t('records.newBadge')}
              </button>
            )}
          </>
        }
      />
      {everyone && !m.scope && (
        <div className="scope-note" role="status">
          <Layers size={16} />
          <span>{t('records.mergedNote')}</span>
        </div>
      )}
      {saved_file && (
        <div role="status" className="feedback success">
          <Check size={18} />
          <span>
            {t('records.fileSaved')
              .replace('{name}', saved_file.name)
              .replace('{size}', fileSize(saved_file.bytes, t('common.kb'), t('common.mb')))}
          </span>
          <button type="button" className="btn compact" onClick={() => setSavedFile(null)}>
            {t('common.hide')}
          </button>
        </div>
      )}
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
            <Select
              label={t('records.sort')}
              value={sort}
              onChange={(next) => {
                setSort(next);
                const p = new URLSearchParams(params);
                if (next && next !== 'date_desc') p.set('sort', next);
                else p.delete('sort');
                setParams(p, { replace: true });
              }}
              options={[
                ['date_desc', t('records.sortDateDesc')],
                ['date_asc', t('records.sortDateAsc')],
                ['amount_desc', t('records.sortAmountDesc')],
                ['amount_asc', t('records.sortAmountAsc')],
                ['name_asc', t('records.sortNameAsc')],
                ['name_desc', t('records.sortNameDesc')],
              ]}
            />
            {statuses && (
              <Select
                label={t('records.statusFilter')}
                value={filter}
                onChange={(next) => {
                  setFilter(next);
                  const p = new URLSearchParams(params);
                  if (next) p.set('status', next);
                  else p.delete('status');
                  setParams(p, { replace: true });
                }}
                options={[
                  ['', t('records.allStatuses')],
                  ...statuses.map(([s, label]): [string, string] => [s, tt(label)]),
                ]}
              />
            )}
            {m.listKinds && (
              <Select
                label={t('records.kindFilter')}
                value={kindFilter}
                onChange={(next) => {
                  setKindFilter(next);
                  const p = new URLSearchParams(params);
                  if (next) p.set('kind', next);
                  else p.delete('kind');
                  setParams(p, { replace: true });
                }}
                options={[
                  ['', t('records.allKinds')],
                  ...accountKinds.map(([k, label]): [string, string] => [k, tt(label)]),
                ]}
              />
            )}
            {m.date && (
              <button
                className={'btn ' + (dateFilter ? 'active-btn' : '')}
                onClick={() => setDateFilter((v) => !v)}
              >
                <Filter size={16} />{' '}
                {kind === 'expenses' ? t('records.dateAndCategory') : t('records.dateFilter')}
              </button>
            )}
            {kind === 'payroll' && (
              <DatePicker
                mode="month"
                label={t('records.payrollMonth')}
                value={month}
                onChange={setMonth}
              />
            )}
            {kind === 'settlements' && (
              <Link className="btn" to="/reports?tab=ledger">
                <FileText size={16} /> {t('records.statement')}
              </Link>
            )}

            {(account || contract || machine) && (
              <Link className="btn" to={`/m/${kind}`}>
                {t('records.clearLink')}
              </Link>
            )}
          </div>
          {/* The rule the money follows, said on the screen that spends it: the slip's own days and
              its rate are the whole of the arithmetic, and it posts into the party's account. It is
              new to the office, which used to infer it from a wage that came out short. It sits
              under the toolbar rather than inside it, so the month picker keeps the line it belongs
              on. */}
          {kind === 'payroll' && (
            <p className="help payroll-rule">
              <Info size={15} /> {t('records.payrollRule')}
            </p>
          )}
        </div>
        {dateFilter && (
          <div className="list-dates">
            <Dates from={dates.from} to={dates.to} onChange={(from, to) => setDates({ from, to })} />
            {kind === 'expenses' && (
              // A category is office-wide, so the picker needs no project — and the filter must work
              // in the merged list too, where there is no single project to hand it.
              <Lookup
                target="categories"
                project={picked}
                label={tt('کتگوری مصرف')}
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
              {t('records.clearFilters')}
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
        {/* The head is drawn even before the first page arrives, and the body under it is filled
            with rows of the right height. The page used to swap a spinner for the whole table, so
            opening a list on a slow line moved everything below it twice: once when the table
            appeared, once when the rows did. */}
        {res.loading && !res.data ? (
          <TableSkeleton
            rows={6}
            cells={m.columns.length + (everyone ? 2 : 1)}
            head={
              <thead>
                <tr>
                  {everyone && <th>{t('records.project')}</th>}
                  {m.columns.map((k) => (
                    <th key={k}>{tt(fieldFor(m, k).label)}</th>
                  ))}
                  <th>{tt('عملیات')}</th>
                </tr>
              </thead>
            }
          />
        ) : res.error ? (
          <ErrorBox text={res.error} onRetry={() => setRev((n) => n + 1)} />
        ) : !res.data?.rows.length ? (
          // An empty list is two different facts, and the screen used to tell only one of them. With
          // no filter in force the office has no documents of this kind yet, and «new» is the answer.
          // With a filter in force the documents exist and the words in the boxes match none of them —
          // a fresh «new» button there is the beginning of a duplicate, so the screen offers to clear
          // the filter instead and says that the section is not empty.
          filtered ? (
            <Empty
              title={t('records.noMatch')}
              description={t('records.noMatchHint')}
              action={
                <button className="btn" onClick={clearFilters}>
                  {t('records.clearFilters')}
                </button>
              }
            />
          ) : (
            <Empty
              title={kind === 'payroll' ? t('records.payrollEmpty') : undefined}
              description={kind === 'payroll' ? t('records.payrollEmptyHint') : undefined}
              action={
                add ? (
                  <button
                    className="btn primary"
                    onClick={() => setModal({ action: 'edit', row: null, project: picked })}
                  >
                    <FilePlus2 size={17} /> {tt(m.singular)}
                  </button>
                ) : undefined
              }
            />
          )
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    {everyone && <th>{t('records.project')}</th>}
                    {m.columns.map((k) => (
                      <th key={k}>{tt(fieldFor(m, k).label)}</th>
                    ))}
                    {/* A book of parties is read for one thing before any other: what each of them
                        stands at, in each currency. The list carried the code, the name and the kind
                        and left the balance to the card, so a bookkeeper had to open every row to
                        find the one they were looking for. */}
                    {(m.readOnly || m.balance) && <th>{tt('بیلانس')}</th>}
                    <th>{tt('عملیات')}</th>
                  </tr>
                </thead>
                <tbody>
                  {res.data.rows.map((row) => (
                    <tr key={row.id}>
                      {everyone && (
                        <td className="leading-cell">
                          {session.projects.find((p) => p.id === row.project_id)?.name ?? '—'}
                        </td>
                      )}
                      {m.columns.map((k, i) => (
                        <td className={i === 0 ? 'leading-cell' : ''} key={k}>
                          <Cell module={m} name={k} row={row} />
                        </td>
                      ))}
                      {(m.readOnly || m.balance) && (
                        <td>
                          <div className="balance-pair">
                            <Money value={row.afn} currency="AFN" />
                            <Money value={row.usd} currency="USD" />
                          </div>
                        </td>
                      )}
                      <td>
                        <div className="row-actions small-actions">
                          {kind === 'expenses' && Number(row.scan_count) > 0 && (
                            <span
                              className="scan-count"
                              title={t('records.scans')}
                              aria-label={`${t('records.scans')}: ${i18n.n(Number(row.scan_count))}`}
                            >
                              <Paperclip size={14} />
                              {i18n.n(Number(row.scan_count))}
                            </span>
                          )}
                          <button
                            className="icon-btn"
                            aria-label={t('records.view')}
                            title={m.print ? t('records.viewPrint') : t('records.view')}
                            disabled={busy}
                            onClick={() =>
                              // The accounts page opens a full statement (`/m/accounts/:id`); a
                              // sarafi opens its own card, and every other section its document.
                              kind === 'accounts' || kind === 'kahta'
                                ? void rowAction('account', row)
                                : void rowAction(kind === 'sarafi' ? 'sarafi' : 'view', row)
                            }
                          >
                            {m.print ? <Printer size={16} /> : <Eye size={16} />}
                          </button>
                          {/* The statement has a page of its own, so the row links to it instead of
                              squeezing a paged, filtered history into a dialog. */}
                          {kind === 'accounts' && (
                            <button
                              className="icon-btn"
                              aria-label={t('records.statement')}
                              title={t('records.statement')}
                              onClick={() => go(`/m/accounts/${row.id}`)}
                            >
                              <FileText size={16} />
                            </button>
                          )}
                          {/* A worker's file opens the same statement, because the person and the
                              account are one party: the balance, the advances and the months paid. */}
                          {m.party && row.account_id != null && (
                            <button
                              className="icon-btn"
                              aria-label={t('records.statement')}
                              title={t('records.statement')}
                              onClick={() => go(`/m/accounts/${row.account_id}`)}
                            >
                              <FileText size={16} />
                            </button>
                          )}
                          {/* An account is edited through the form of its own kind — a worker in
                              «کارمندان», a machine on the machine, a party in the account form —
                              never through a generic edit box: each carries the details of its own
                              kind, and a second generic form would be a place they are not. */}
                          {canWrite(role) && !m.readOnly && (
                            <button
                              className="icon-btn"
                              aria-label={t('records.edit')}
                              title={t('records.edit')}
                              disabled={busy}
                              onClick={() => void rowAction('edit', row)}
                            >
                              <Pencil size={16} />
                            </button>
                          )}
                          {canWrite(role) && m.readOnly && (
                            <button
                              className="icon-btn"
                              aria-label={t('records.editKind')}
                              title={t('records.editKind')}
                              disabled={busy}
                              onClick={() => {
                                const own = whereEdited(row);
                                if (own) go(own);
                                // A party the office added by hand has no other file, so its own
                                // account form *is* its form.
                                else void rowAction('edit', row);
                              }}
                            >
                              <Pencil size={16} />
                            </button>
                          )}
                          {kind === 'expenses' && role === 'super_admin' && (
                            <button
                              className="icon-btn"
                              aria-label={t('records.review')}
                              title={t('records.review')}
                              onClick={() => void rowAction('review', row)}
                            >
                              <ClipboardCheck size={16} />
                            </button>
                          )}
                          {canArchive(role) && !m.readOnly && kind !== 'company' && (
                            <button
                              className="icon-btn"
                              aria-label={t('records.archive')}
                              title={t('records.archive')}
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
              total={res.data.total}
              size={size}
              onSize={changeSize}
              busy={res.loading}
              onFirst={() => setCursor([null])}
              previous={() => setCursor((a) => a.slice(0, -1))}
              next={() => setCursor((a) => [...a, res.data!.next])}
              onGoTo={goTo}
            />
          </>
        )}
      </section>
      {modal?.action === 'edit' && (
        <RecordEditor
          kind={kind}
          row={modal.row}
          project={modal.project ?? picked}
          projectName={
            m.scope ? undefined : session.projects.find((p) => p.id === (modal.project ?? picked))?.name
          }
          calendar={officeCalendar}
          prefill={{
            account_id: account,
            contract_id: contract,
            machine_id: machine,
            // «مصرف» on a receipt opens the bill with the receipt's own receiver, currency and
            // payee account named: the money leaves the account the receipt filled.
            ...(payee ? { payee_account: payee } : {}),
            ...(receiver ? { receiver } : {}),
            // «معاش برای این کارمند»: the wage form arrives with the party already picked — the file
            // row the link was on — so recording a month's wage from the employee's own page is one
            // save and no retyping of a name the page already knows.
            ...(party ? { party_id: party } : {}),
            ...(partyType ? { party_type: partyType } : {}),
            // A wage opened from the month's list is for the month the list is showing: the office
            // already chose it, and making it choose again is the one box most likely to be left on
            // the wrong month.
            ...(kind === 'payroll' ? { pay_month: month || currentMonthKey(officeCalendar) } : {}),
          }}
          onClose={close}
          onSaved={saved}
        />
      )}
      {modal?.action === 'view' && modal.row && (
        <RecordView
          kind={kind}
          row={modal.row}
          onClose={close}
          project={m.scope ? null : (modal.project ?? picked)}
          session={session}
        />
      )}
      {modal?.action === 'review' && modal.row && (
        <ReviewDialog project={modal.project ?? picked} row={modal.row} onClose={close} onSaved={saved} />
      )}
      {modal?.action === 'archive' && modal.row && (
        <ArchiveDialog
          project={modal.project ?? picked}
          kind={kind}
          row={modal.row}
          onClose={close}
          onSaved={saved}
        />
      )}
      {modal?.action === 'account' && modal.row && (
        <AccountDialog
          project={modal.project ?? picked}
          row={modal.row}
          role={role}
          session={session}
          onClose={close}
        />
      )}
      {modal?.action === 'sarafi' && modal.row && (
        <SarafiDialog
          row={modal.row}
          project={modal.project ?? picked}
          session={session}
          onClose={close}
          onEdit={() => setModal({ action: 'edit', row: modal.row, project: modal.project })}
        />
      )}
    </main>
  );
}

/**
 * The statement of one account, on its own page.
 *
 * The card (`AccountDialog`) is the sheet the office prints and hands over; this is the screen it
 * *reads*: one account, a whole width, with the four things a bookkeeper actually narrows by — the
 * currency, the kind of document, a date window and a search over the description and the document
 * number — and the order of the rows. Both read the same request (`/api/accounts/ledger`), so the
 * figures on the screen and the figures on the paper cannot disagree.
 *
 * Its own address (`/m/accounts/:id`) is deliberate: a statement is the thing an office is asked for
 * a month later, and a page that can only be reached by opening a card inside a list cannot be sent
 * to anybody.
 */
export function AccountStatement({ project }: { project: Scope }) {
  const { t, tt } = useI18n();
  const { id: rawId } = useParams();
  const accountId = Number(rawId);
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const download = useDownload();
  const picked = typeof project === 'number' ? project : null;
  // The filters live in the address, so a narrowed statement is a link the office can keep: the
  // question «which dollars came in last month» has one page, not one page per reader.
  const read = (key: string, fallback = '') => params.get(key) ?? fallback;
  const set = (key: string, next: string) => {
    const copy = new URLSearchParams(params);
    if (next) copy.set(key, next);
    else copy.delete(key);
    setParams(copy, { replace: true });
  };
  const currency = read('currency'),
    source = read('source'),
    from = read('from'),
    to = read('to'),
    sort = read('sort', 'date_desc'),
    [find, setFind] = useState(read('q'));
  const q = useDebounce(find);
  useEffect(() => {
    if (q === read('q')) return;
    set('q', q);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const [cursor, setCursor] = useState<(string | number | null)[]>([null]),
    [size, setSize] = useState<number>(readPageSize);
  // Every narrowing starts the walk again: a cursor from the unfiltered list would page into rows the
  // new filter never chose.
  useEffect(() => setCursor([null]), [currency, source, from, to, sort, q, size, accountId]);
  // A jump forward is one page read per arrival: the cursor of the next page is only known once
  // this one has answered. Going back is a slice of the cursors already in hand. The statement's
  // pager offers ±5 / ±10 like every other list, so it needs the same walk.
  const [targetPage, setTargetPage] = useState<number | null>(null);
  const jumpTo = (wanted: number, direction: 'back' | 'forward') => {
    if (direction === 'back') {
      setCursor((a) => a.slice(0, wanted + 1));
      setTargetPage(null);
      return;
    }
    setTargetPage(wanted);
  };
  // The address names the account, and a hand-typed `/m/accounts/abc` is not one: the page says so
  // without asking the server for `account=NaN` first.
  const valid = Number.isInteger(accountId) && accountId > 0;
  const r = useRemote<Row & { next?: string | null; total?: number }>(
    picked === null || !valid
      ? null
      : `/api/accounts/ledger` +
          query({
            project: picked,
            account: accountId,
            before: cursor.at(-1),
            limit: size,
            currency,
            source,
            from,
            to,
            sort,
            q,
          }),
    0,
  );
  useEffect(() => {
    if (targetPage === null) return;
    const at = cursor.length - 1;
    if (at === targetPage) return setTargetPage(null);
    if (at > targetPage) {
      setCursor((a) => a.slice(0, targetPage + 1));
      return setTargetPage(null);
    }
    if (r.loading || !r.data) return;
    if (!r.data.next) return setTargetPage(null);
    setCursor((a) => [...a, r.data!.next ?? null]);
  }, [targetPage, cursor.length, r.data, r.loading]);
  const detail = (r.data?.detail ?? {}) as Row;
  const sourceLabel: Record<string, string> = {
    receipt: tt('رسید پول'),
    expense: tt('مصرف'),
    advance: tt('پیش‌پرداخت'),
    revenue: tt('عاید تسلیم‌شده'),
    payroll: tt('معاش'),
    credit: tt('اجرا / جمع'),
    settlement: tt('تصفیه‌حساب'),
    opening: tt('بیلانس اولیه'),
  };
  const kindsOf = (row: Row) => {
    const own = accountKinds.find(([k]) => k === row.kind);
    return own ? tt(own[1]) : String(row.kind ?? '');
  };
  if (picked === null)
    return (
      <main className="page">
        <PageTitle title={tt('استتمنت حساب')} detail={tt('حساب‌ها')} />
        <NoProject />
      </main>
    );
  if (!valid)
    return (
      <main className="page">
        <Empty title={t('common.notFound')} description={t('common.notFoundHint')} />
      </main>
    );
  return (
    <main className="page">
      <PageTitle
        overline={tt('حساب‌ها')}
        title={detail.code ? `${detail.code} · ${detail.name}` : tt('استتمنت حساب')}
        detail={
          detail.kind
            ? `${kindsOf(detail)}${detail.phone ? ' · ' + detail.phone : ''}`
            : t('records.kahtaHint')
        }
        actions={
          <>
            <button className="btn" onClick={() => nav('/m/accounts')}>
              {tt('بازگشت به حساب‌ها')}
            </button>
            {/* The statement is the paper the office hands over: it prints, in the same window the
                reader has narrowed it to. */}
            <button className="btn" onClick={() => window.print()}>
              <Printer size={17} /> {t('records.printPdf')}
            </button>
            <button
              className="btn"
              disabled={download.busy === 'account'}
              // The sheet is the statement as it is on screen: the same currency, kind, search and
              // date window. An export that ignored the filter was a second, wider statement than the
              // one the reader had narrowed to.
              onClick={() =>
                void download.run(
                  'account',
                  '/api/report-export/account' +
                    query({ project: picked, account: accountId, currency, source, from, to, q }),
                )
              }
            >
              <Download size={17} />{' '}
              {download.busy === 'account' ? t('common.preparing') : t('records.downloadSheet')}
            </button>
          </>
        }
      />
      {/* The balance sheet: one row per currency, so an office holding both afghanis and dollars
          reads each of them on its own line rather than as one added-up figure that means nothing. */}
      {r.loading ? (
        <Loading />
      ) : r.error ? (
        <ErrorBox text={r.error} onRetry={() => setCursor([null])} />
      ) : (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{tt('واحد پولی')}</th>
                  <th>{tt('آمد (بدهکار)')}</th>
                  <th>{tt('رفت (بستانکار)')}</th>
                  <th>{tt('بیلانس (خارج + / داخل −)')}</th>
                </tr>
              </thead>
              <tbody>
                {(r.data?.totals ?? []).map((x: Row) => (
                  <tr key={x.currency}>
                    <td>{x.currency}</td>
                    <td>
                      <Money value={x.debit} currency={x.currency} />
                    </td>
                    <td>
                      <Money value={x.credit} currency={x.currency} />
                    </td>
                    <td>
                      <strong className={BigInt(x.balance) < 0n ? 'negative' : ''}>
                        <Money value={x.balance} currency={x.currency} />
                      </strong>
                    </td>
                  </tr>
                ))}
                {!r.data?.totals.length && (
                  <tr>
                    <td colSpan={4}>
                      <span className="muted">{t('records.noMovement')}</span>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="tool-row">
            <SearchBox value={find} onChange={setFind} label={t('records.statementSearch')} />
            <div className="row-actions">
              <Select
                label={t('records.currency')}
                value={currency}
                onChange={(next) => set('currency', next)}
                options={[
                  ['', t('records.allCurrencies')],
                  ['AFN', tt('افغانی')],
                  ['USD', tt('دالری')],
                ]}
              />
              <Select
                label={t('records.source')}
                value={source}
                onChange={(next) => set('source', next)}
                options={[
                  ['', t('records.allSources')],
                  ...Object.entries(sourceLabel).map(([k, v]): [string, string] => [k, v]),
                ]}
              />
              <Select
                label={t('records.sort')}
                value={sort}
                onChange={(next) => set('sort', next)}
                options={[
                  ['date_desc', t('records.sortDateDesc')],
                  ['date_asc', t('records.sortDateAsc')],
                  ['amount_desc', t('records.sortAmountDesc')],
                  ['amount_asc', t('records.sortAmountAsc')],
                ]}
              />
              <DatePicker label={tt('از تاریخ')} value={from} onChange={(v) => set('from', v)} />
              <DatePicker label={tt('تا تاریخ')} value={to} onChange={(v) => set('to', v)} />
              {(currency || source || from || to || q || sort !== 'date_desc') && (
                <button
                  className="btn"
                  onClick={() => {
                    setFind('');
                    setParams(new URLSearchParams(), { replace: true });
                  }}
                >
                  <X size={16} /> {t('records.clearFilters')}
                </button>
              )}
            </div>
          </div>
          <section className="panel listing">
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{tt('تاریخ')}</th>
                    <th>{tt('گردش')}</th>
                    <th>{tt('سند')}</th>
                    <th>{tt('تفصیل')}</th>
                    <th>{tt('واحد پولی')}</th>
                    <th>{tt('آمد')}</th>
                    <th>{tt('رفت')}</th>
                    <th>{tt('بیلانس تا این تاریخ (خارج + / داخل −)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(r.data?.rows ?? []).map((m: Row) => (
                    <tr key={m.id}>
                      <td>
                        <DateNode date={m.entry_date} />
                      </td>
                      <td>{sourceLabel[m.source] ?? m.source}</td>
                      <td dir="ltr">{m.doc_no ?? '—'}</td>
                      <td>{m.description ?? '—'}</td>
                      <td>{m.currency}</td>
                      <td>{BigInt(m.debit) > 0n && <Money value={m.debit} currency={m.currency} />}</td>
                      <td>{BigInt(m.credit) > 0n && <Money value={m.credit} currency={m.currency} />}</td>
                      <td>
                        <strong className={BigInt(m.running) < 0n ? 'negative' : ''}>
                          <Money value={m.running} currency={m.currency} />
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!r.data?.rows.length && (
              <Empty
                description={
                  currency || source || from || to || q ? t('records.noMatchHint') : t('records.noMovement')
                }
              />
            )}
            {!!r.data?.rows.length && (
              <Pager
                page={cursor.length - 1}
                count={r.data.rows.length}
                total={r.data.total}
                size={size}
                onSize={(next) => {
                  setSize(next);
                  writePageSize(next);
                }}
                busy={r.loading}
                onFirst={() => setCursor([null])}
                hasMore={!!r.data.next}
                previous={() => setCursor((a) => a.slice(0, -1))}
                next={() => setCursor((a) => [...a, r.data!.next ?? null])}
                onGoTo={jumpTo}
              />
            )}
          </section>
        </>
      )}
    </main>
  );
}
