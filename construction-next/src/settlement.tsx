import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Filter, FileText, Paperclip, Pencil, Plus, Printer, Trash2, X } from 'lucide-react';
import { canWrite, currencies } from '../shared/catalog';
import { SCAN_MAX_BYTES, SCANS_PER_BILL, SCANS_PER_BILL_BYTES } from '../shared/scans';
import { digits, formatFixed } from '../shared/values';
import {
  api,
  message,
  query,
  readPageSize,
  useDebounce,
  useRemote,
  writePageSize,
  type Row,
  type Scope,
  type Session,
} from './api';
import { useI18n } from './i18n';
import { movementLabel } from './movements';
import { DatePicker } from './datepicker';
import { DocumentHeading, Signatures, scanPayload } from './records';
import { fileSize } from './download';
import {
  Badge,
  Dates,
  Dialog,
  Empty,
  ErrorBox,
  FormField,
  Loading,
  Lookup,
  Money,
  NoProject,
  PageTitle,
  Pager,
  SearchBox,
  Select,
  TableSkeleton,
  dateNode,
  monthNode,
} from './ui';

/**
 * «تصفیه‌حساب» — the settlement of one party, the way the office's own two Excel sheets keep it.
 *
 * The form is the paper: the party (a worker, a machine or a contract), the day its contract started
 * (read from the party's own file — never typed here), the end date the office chooses, one row per
 * office month holding the days or hours the reader worked, and the money computed from the party's
 * monthly wage/hire (or the contract's amount). What the party already received from the site and
 * from the centre is filled by the server out of the recorded documents, with every receipt listed,
 * and what is left to pay posts to the party's account with the source `settlement`.
 *
 * A machine also carries «باقی‌داری روغنیات و تیل» — the fuel and oil it still owes — which enters
 * the payable figure.
 */

const PARTY_TYPES = ['employee', 'machine', 'contract'] as const;
type PartyType = (typeof PARTY_TYPES)[number];

/** The picker each party type reads its rows from. */
const PARTY_TARGET: Record<PartyType, string> = {
  employee: 'employees',
  machine: 'machinery',
  contract: 'contracts',
};

/** The sentence a ledger movement is named by, for the «رسیدات ثبت‌شده» list. */
/** Money text in stored hundredths, forgiving of a half-typed figure. */
function parseAmount(text: string): bigint {
  const clean = digits(String(text ?? ''))
    .trim()
    .replace(/[٬,]/g, '')
    .replace(/٫/g, '.');
  if (!clean) return 0n;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!m) return 0n;
  return BigInt(m[1]) * 100n + BigInt((m[2] ?? '').padEnd(2, '0') || '0');
}

export function SettlementPage({ project, session }: { project: Scope; session: Session }) {
  const { t, tt, n } = useI18n();
  const [params, setParams] = useSearchParams();
  const picked = typeof project === 'number' ? project : null;
  const canEdit = canWrite(session.user?.role ?? 'viewer');

  const [sheetId, setSheetId] = useState<number | null>(
    /^\d+$/.test(params.get('sheet') ?? '') ? Number(params.get('sheet')) : null,
  );
  // The form is opened by its own button («ایجاد یک تصفیه جدید»), and by «ویرایش» on a row: it used
  // to stand open over the list on every visit, so the page was a form first and a register second.
  const [formOpen, setFormOpen] = useState(() => params.get('new') === '1' || params.has('sheet'));
  const [partyType, setPartyType] = useState<PartyType>(() => {
    const from = params.get('partyType');
    return from === 'machine' || from === 'contract' ? from : 'employee';
  });
  const [partyId, setPartyId] = useState(() =>
    /^\d+$/.test(params.get('party') ?? '') ? String(params.get('party')) : '',
  );
  const [partyLabel, setPartyLabel] = useState('');
  const [startDate, setStartDate] = useState('');
  const [rate, setRate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [oil, setOil] = useState('');
  const [currency, setCurrency] = useState('AFN');
  // «پرداخت از»: the account the payable amount leaves — a funder's account by default (the
  // project's own funder unless another is picked), or the project's own account.
  const [paymentSource, setPaymentSource] = useState<'funder' | 'project'>('funder');
  const [funderId, setFunderId] = useState('');
  const [funderLabel, setFunderLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [entered, setEntered] = useState<Record<string, string>>({});
  // The signed scan of the printed sheet: the paper comes back from the three signatories as a photo
  // or a PDF, and it is filed against the sheet itself. The same limits as a bill's scans hold it.
  type KeptScan = { id: number; name: string; size_bytes: number };
  type FreshScan = { key: string; name: string; base64: string; size: number };
  const [keptScans, setKeptScans] = useState<KeptScan[]>([]);
  const [newScans, setNewScans] = useState<FreshScan[]>([]);
  const [scanBusy, setScanBusy] = useState(false);
  const [search, setSearch] = useState('');
  const q = useDebounce(search);
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState('date_desc');
  const [dates, setDates] = useState({ from: '', to: '' });
  const [dateFilter, setDateFilter] = useState(false);
  const [cursor, setCursor] = useState<(string | number | null)[]>([null]);
  const [targetPage, setTargetPage] = useState<number | null>(null);
  const [size, setSize] = useState<number>(readPageSize);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [rev, setRev] = useState(0);

  // The saved sheet being corrected: its fields fill the form, and its own rows are the starting
  // point of the per-month boxes.
  const detail = useRemote<Row>(
    picked !== null && sheetId !== null
      ? `/api/settlement-sheets/${sheetId}` + query({ project: picked })
      : null,
    rev,
  );
  useEffect(() => {
    const row = detail.data;
    if (!row) return;
    setPartyType(String(row.party_type) as PartyType);
    setPartyId(String(row.party_id));
    setPartyLabel(String(row.party_name ?? ''));
    setStartDate(String(row.start_date ?? '').slice(0, 10));
    setRate(formatFixed(row.monthly_rate ?? 0, 2));
    setEndDate(String(row.end_date ?? '').slice(0, 10));
    setOil(formatFixed(row.oil_remainder ?? 0, 2));
    setCurrency(String(row.currency ?? 'AFN'));
    setPaymentSource(String(row.payment_source ?? 'funder') === 'project' ? 'project' : 'funder');
    setFunderId(row.funder_id ? String(row.funder_id) : '');
    setNotes(String(row.notes ?? ''));
    setEntered(
      Object.fromEntries(
        ((row.rows as Row[]) ?? []).map((r) => [String(r.period ?? ''), formatFixed(r.units ?? 0, 2)]),
      ),
    );
    setKeptScans(
      ((row.scans as Row[]) ?? []).map((x) => ({
        id: Number(x.id),
        name: String(x.name ?? ''),
        size_bytes: Number(x.size_bytes ?? 0),
      })),
    );
    setNewScans([]);
  }, [detail.data]);

  // The month rows the reader typed, as the preview and the save read them.
  const rowsParam = useMemo(
    () =>
      JSON.stringify(
        Object.entries(entered)
          .filter(([, units]) => String(units ?? '').trim() !== '')
          .map(([period, units]) => ({ period, units: String(units).trim() })),
      ),
    [entered],
  );

  // `keepPrevious`: the preview is re-asked for every digit typed into a month cell, and the table
  // must stay on screen while the answer travels. Without it the month rows disappeared between one
  // keystroke and the next, the caret went with them, and a day or an hour could not be typed at all.
  const preview = useRemote<Row>(
    picked !== null && formOpen && partyId
      ? '/api/settlement-sheets/preview' +
          query({
            project: picked,
            party_type: partyType,
            party_id: partyId,
            start_date: startDate || undefined,
            monthly_rate: rate || undefined,
            end_date: endDate || undefined,
            currency,
            rows: rowsParam,
          })
      : null,
    0,
    true,
  );
  const p = preview.data;
  const months = (p?.months ?? []) as Row[];
  const receivedRows = (p?.received_rows ?? []) as Row[];
  const totalDue = BigInt(String(p?.total_due ?? 0));
  const receivedField = BigInt(String(p?.received_field ?? 0));
  const receivedCenter = BigInt(String(p?.received_center ?? 0));
  // Money of the other currency the party also took: it is never added into this sheet's payable,
  // but the office must be able to see it, so the sheet says it in its own line.
  const other = (p?.received_other ?? null) as { currency?: string; count?: number } | null;
  const otherCount = Number(other?.count ?? 0);
  const otherCurrency = String(other?.currency ?? '');
  const oilStored = partyType === 'machine' ? parseAmount(oil) : 0n;
  const payable = totalDue - receivedField - receivedCenter - oilStored;
  const shownCurrency = String(p?.currency ?? currency);

  // A chosen party arrives named from the server, so the picker shows its own row without a second
  // lookup.
  // A new sheet starts on the project's own funder — the one it opens with (`projects.sarafi_id`,
  // shaped in the preview as `funder`). A saved sheet keeps the funder it was saved with.
  useEffect(() => {
    const house = (p?.funder as Row | null | undefined) ?? null;
    if (!house || funderId) return;
    setFunderId(String(house.id));
    setFunderLabel(String(house.label ?? house.name ?? ''));
  }, [p, funderId]);
  useEffect(() => {
    const party = (p?.party as Row | undefined) ?? {};
    if (party.name) setPartyLabel(String(party.name));
    // The party's file fills the two boxes the reader may still overwrite: the day its contract
    // started and the wage or hire it was agreed at. Typing over either one leaves it as typed.
    if (party.start) setStartDate((current) => current || String(party.start).slice(0, 10));
    if (party.rate != null) setRate((current) => current || formatFixed(party.rate, 2));
  }, [p]);
  // A saved sheet's own currency is what its money was reckoned in.
  useEffect(() => {
    const own = String((p?.party as Row | undefined)?.currency ?? '');
    if (own && sheetId === null) setCurrency(own);
  }, [p, sheetId]);

  // Every narrowing starts the walk again: a cursor from the unfiltered register would page into
  // rows the new filter never chose.
  useEffect(() => {
    setCursor([null]);
    setTargetPage(null);
  }, [q, kind, sort, dates.from, dates.to, size]);
  // A size chosen in one list is the reader's choice in the next one too.
  const changeSize = (next: number) => {
    setSize(next);
    writePageSize(next);
  };

  const list = useRemote<{ rows: Row[]; next?: string | number | null; total?: number }>(
    picked !== null
      ? '/api/settlement-sheets' +
          query({
            project: picked,
            q: q || undefined,
            kind: kind || undefined,
            sort,
            from: dates.from || undefined,
            to: dates.to || undefined,
            before: cursor.at(-1),
            limit: size,
          })
      : null,
    rev,
  );
  // One page per arrival when the pager walks forward: the cursor of the next page is only known
  // once this page has answered.
  useEffect(() => {
    if (targetPage === null) return;
    const at = cursor.length - 1;
    if (at === targetPage) return setTargetPage(null);
    if (at > targetPage) {
      setCursor((a) => a.slice(0, targetPage + 1));
      return setTargetPage(null);
    }
    if (list.loading || !list.data) return;
    const after = list.data.next;
    if (!after) return setTargetPage(null);
    setCursor((a) => [...a, after]);
  }, [targetPage, cursor.length, list.data, list.loading]);
  const goTo = (wanted: number, direction: 'back' | 'forward') => {
    if (direction === 'back') {
      setCursor((a) => a.slice(0, wanted + 1));
      setTargetPage(null);
      return;
    }
    setTargetPage(wanted);
  };

  const clearFilters = () => {
    setSearch('');
    setKind('');
    setSort('date_desc');
    setDates({ from: '', to: '' });
  };
  const filtered = Boolean(search || kind || dates.from || dates.to);

  const reset = () => {
    setSheetId(null);
    setPartyId('');
    setPartyLabel('');
    setStartDate('');
    setRate('');
    setEndDate('');
    setOil('');
    setCurrency('AFN');
    setPaymentSource('funder');
    setFunderId('');
    setFunderLabel('');
    setNotes('');
    setEntered({});
    setKeptScans([]);
    setNewScans([]);
    setSaved('');
    setError('');
    if (params.has('sheet')) {
      const next = new URLSearchParams(params);
      next.delete('sheet');
      setParams(next, { replace: true });
    }
  };
  const openNew = () => {
    reset();
    setFormOpen(true);
  };
  const open = (row: Row) => {
    setSaved('');
    setError('');
    setSheetId(Number(row.id));
    setFormOpen(true);
    const next = new URLSearchParams(params);
    next.set('sheet', String(row.id));
    setParams(next, { replace: true });
  };
  const closeForm = () => {
    setFormOpen(false);
    reset();
  };

  const remove = async (row: Row) => {
    if (picked === null) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/settlement-sheets/${row.id}` + query({ project: picked }), 'DELETE');
      if (sheetId === Number(row.id)) reset();
      setRemoving(null);
      setRev((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (picked === null) return;
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const body = {
        data: {
          party_type: partyType,
          party_id: partyId,
          start_date: startDate || undefined,
          monthly_rate: rate || undefined,
          end_date: endDate,
          oil_remainder: partyType === 'machine' ? oil || '0' : '0',
          currency,
          payment_source: paymentSource,
          funder_id: paymentSource === 'funder' && funderId ? funderId : undefined,
          notes,
          rows: JSON.parse(rowsParam),
          scans: [
            ...keptScans.map((x) => ({ id: x.id, name: x.name })),
            ...newScans.map((x) => ({ name: x.name, base64: x.base64 })),
          ],
        },
      };
      const savedRow = await api<Row>(
        sheetId === null
          ? `/api/settlement-sheets` + query({ project: picked })
          : `/api/settlement-sheets/${sheetId}` + query({ project: picked }),
        sheetId === null ? 'POST' : 'PATCH',
        body,
      );
      setSheetId(Number(savedRow.id));
      setSaved(t('settle.saved'));
      setRev((v) => v + 1);
      // The scans the server kept come back with the sheet; the fresh ones are now saved ones.
      setNewScans([]);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  if (picked === null)
    return (
      <main className="page">
        <PageTitle title={t('settle.title')} detail={t('settle.hint')} />
        <NoProject />
      </main>
    );

  const current = session.projects.find((x) => x.id === picked);
  const unit = partyType === 'machine' ? t('settle.hoursWorked') : t('settle.daysWorked');
  const partyName = String(p?.party?.name ?? partyLabel);
  const sheetCode = detail.data?.code ? String(detail.data.code) : '';

  return (
    <main className="page">
      <div className="no-print">
        <PageTitle
          overline={t('nav.settlement')}
          title={t('settle.title')}
          detail={t('settle.hint')}
          actions={
            <>
              {canEdit && !formOpen && (
                <button className="btn primary" type="button" onClick={openNew}>
                  <Plus size={18} /> {t('settle.create')}
                </button>
              )}
              <button className="btn" type="button" onClick={() => window.print()}>
                <Printer size={17} /> {t('settle.print')}
              </button>
            </>
          }
        />
      </div>

      <div className="page-stack">
        {error && (
          <div className="no-print">
            <ErrorBox text={error} />
          </div>
        )}
        {saved && (
          <p className="feedback success no-print" role="status">
            <Check size={16} /> {saved}
          </p>
        )}

        {/* The form: the party, the two days, the typed wage/hire, the month rows of days or hours,
              the oil remainder of a machine and the notes. Opened by its button, closed by «بستن». */}
        {canEdit && formOpen && (
          <section className="panel pad no-print settle-form">
            <div className="section-head">
              <div>
                <h2>{sheetId === null ? t('settle.create') : t('settle.edit')}</h2>
                <p>
                  {sheetId === null ? t('settle.monthsHint') : `${t('settle.code')}: ${sheetCode || '—'}`}
                </p>
              </div>
              <button className="btn compact" type="button" onClick={closeForm}>
                {t('common.close')}
              </button>
            </div>
            <div className="form-grid">
              <FormField label={t('settle.code')}>
                {/* The number is the server's: it is minted on the first save (like a receipt's
                    `doc_no`) and never typed. A new sheet says what will happen instead of
                    offering an empty box that looks like it must be filled. */}
                <input
                  dir="ltr"
                  readOnly
                  aria-label={t('settle.code')}
                  value={sheetCode}
                  placeholder={t('records.auto')}
                />
              </FormField>
              <FormField label={t('settle.partyType')} required>
                <Select
                  label={t('settle.partyType')}
                  value={partyType}
                  onChange={(v) => {
                    setPartyType(v as PartyType);
                    setPartyId('');
                    setPartyLabel('');
                    setStartDate('');
                    setRate('');
                    setEntered({});
                  }}
                  options={[
                    ['employee', t('settle.employee')],
                    ['machine', t('settle.machine')],
                    ['contract', t('settle.contract')],
                  ]}
                />
              </FormField>
              <FormField label={t('settle.party')} required>
                <Lookup
                  target={PARTY_TARGET[partyType]}
                  project={picked}
                  label={t('settle.party')}
                  value={partyId}
                  initial={partyLabel}
                  required
                  onChange={(v) => {
                    setPartyId(v);
                    setEntered({});
                    // A different party brings its own contract day and agreed wage/hire.
                    setStartDate('');
                    setRate('');
                  }}
                />
              </FormField>
              {/* The date picker draws its own caption, so the field band is passed no label: the
                  caption used to be rendered twice, once above the band and once over the field. */}
              <FormField hint={t('settle.startHint')}>
                <DatePicker
                  label={t('settle.startDate')}
                  required
                  value={startDate}
                  onChange={setStartDate}
                />
              </FormField>
              <FormField
                label={partyType === 'contract' ? t('settle.contractAmount') : t('settle.monthlyRate')}
                required
                hint={t('settle.rateHint')}
              >
                <input
                  dir="ltr"
                  inputMode="decimal"
                  aria-label={
                    partyType === 'contract' ? t('settle.contractAmount') : t('settle.monthlyRate')
                  }
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </FormField>
              <FormField>
                <DatePicker label={t('settle.endDate')} required value={endDate} onChange={setEndDate} />
              </FormField>
              {partyType === 'machine' && (
                <FormField label={t('settle.oil')}>
                  <input
                    dir="ltr"
                    inputMode="decimal"
                    aria-label={t('settle.oil')}
                    value={oil}
                    onChange={(e) => setOil(e.target.value)}
                  />
                </FormField>
              )}
              <FormField label={tt('واحد پولی')}>
                <Select
                  label={tt('واحد پولی')}
                  value={currency}
                  onChange={setCurrency}
                  options={currencies.map(([c, name]) => [c, tt(name)] as [string, string])}
                />
              </FormField>
              {/* «پرداخت از»: the account that pays the settlement's receipt. A funder's account by
                  default — the project's own funder when none is picked — or the project's own. */}
              <FormField label={t('settle.payment')} hint={t('settle.paymentHint')}>
                <Select
                  label={t('settle.payment')}
                  value={paymentSource}
                  onChange={(v) => setPaymentSource(v === 'project' ? 'project' : 'funder')}
                  options={[
                    ['funder', t('settle.paymentFunder')],
                    ['project', t('settle.paymentProject')],
                  ]}
                />
              </FormField>
              {paymentSource === 'funder' && (
                <FormField label={t('settle.funder')}>
                  <Lookup
                    target="sarafi"
                    project={picked}
                    label={t('settle.funder')}
                    value={funderId}
                    initial={funderLabel}
                    onChange={(v) => {
                      setFunderId(v);
                      setFunderLabel('');
                    }}
                  />
                </FormField>
              )}
              <FormField label={t('settle.notes')} wide>
                <input
                  aria-label={t('settle.notes')}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </FormField>
            </div>
            {/* The signed sheet's scan: printed, signed by the three people on the paper, and
                photographed or scanned back in. It is filed against the sheet itself. */}
            <div className="embedded-panel scan-panel">
              <div className="panel-title">
                <Paperclip size={18} />
                <h3>{t('settle.scans')}</h3>
              </div>
              <p className="help">{t('settle.scansHint')}</p>
              <div className="scan-add">
                <label className="btn">
                  <Plus size={17} /> {t('settle.scansAdd')}
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,.png,.jpg,.jpeg,application/pdf,.pdf"
                    aria-label={t('settle.scansAdd')}
                    disabled={scanBusy}
                    onChange={(e) => {
                      const picked = [...(e.target.files ?? [])];
                      e.currentTarget.value = '';
                      if (!picked.length) return;
                      setScanBusy(true);
                      void (async () => {
                        try {
                          const room = SCANS_PER_BILL - keptScans.length - newScans.length;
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
                      {picked !== null && sheetId !== null && (
                        <a
                          className="btn compact"
                          href={
                            `/api/settlement-scans/${x.id}/file` +
                            query({ project: picked, sheet: sheetId })
                          }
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
                <small className="muted">{t('settle.scansNone')}</small>
              )}
            </div>
            {!partyId && <p className="help">{t('settle.pickParty')}</p>}
            {partyId && !endDate && <p className="help">{t('settle.pickEnd')}</p>}
            {preview.loading && !p && <Loading />}
            {preview.error && <ErrorBox text={preview.error} />}
            {partyId && partyType !== 'contract' && (
              <>
                <p className="help">{t('settle.monthsHint')}</p>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('settle.month')}</th>
                        <th>{unit}</th>
                        <th>{t('settle.amount')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {months.map((m) => (
                        <tr key={String(m.period)}>
                          <td>{monthNode(m.period)}</td>
                          <td>
                            <input
                              dir="ltr"
                              inputMode="decimal"
                              aria-label={`${unit} — ${String(m.period)}`}
                              value={entered[String(m.period)] ?? ''}
                              onChange={(e) =>
                                setEntered((old) => ({ ...old, [String(m.period)]: e.target.value }))
                              }
                            />
                          </td>
                          <td>
                            <Money value={m.amount ?? '0'} currency={shownCurrency} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <div className="settle-actions">
              <button
                className="btn primary"
                type="button"
                onClick={() => void save()}
                disabled={busy || !partyId || !startDate || !endDate}
              >
                <Check size={17} /> {busy ? t('common.saving') : t('settle.save')}
              </button>
              <button className="btn" type="button" onClick={closeForm}>
                {t('common.cancel')}
              </button>
            </div>
          </section>
        )}

        {p && formOpen && (
          <article className="panel document print-sheet report-sheet">
            <DocumentHeading
              title={`${t('settle.title')}${sheetCode ? ` № ${sheetCode}` : ''} — ${partyName}`}
              company={session.company}
              project={current?.name}
            />
            <dl className="detail-grid">
              <div>
                <dt>{t('settle.code')}</dt>
                <dd dir="ltr">{sheetCode || '—'}</dd>
              </div>
              <div>
                <dt>{t('settle.partyType')}</dt>
                <dd>{partyTypeName(partyType)}</dd>
              </div>
              <div>
                <dt>{t('settle.startDate')}</dt>
                <dd>{dateNode(p.start_date)}</dd>
              </div>
              <div>
                <dt>{t('settle.endDate')}</dt>
                <dd>{dateNode(p.end_date)}</dd>
              </div>
              <div>
                <dt>{t('settle.totalDays')}</dt>
                <dd>{n(Number(p.total_days ?? 0))}</dd>
              </div>
              <div>
                <dt>{partyType === 'contract' ? t('settle.contractAmount') : t('settle.monthlyRate')}</dt>
                <dd>
                  <Money value={p.monthly_rate} currency={shownCurrency} />
                </dd>
              </div>
              <div>
                <dt>{tt('واحد پولی')}</dt>
                <dd>{tt(shownCurrency === 'USD' ? 'دالر' : 'افغانی')}</dd>
              </div>
            </dl>

            {partyType !== 'contract' && (
              <>
                <h3>{t('settle.month')}</h3>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('settle.month')}</th>
                        <th>{unit}</th>
                        <th>{t('settle.amount')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {months.map((m) => (
                        <tr key={String(m.period)}>
                          <td>{monthNode(m.period)}</td>
                          <td>{String(m.units ?? '').trim() || '—'}</td>
                          <td>
                            <Money value={m.amount ?? '0'} currency={shownCurrency} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {/* What the party already took, read off the recorded documents — every receipt listed. */}
            <h3>{t('settle.receipts')}</h3>
            <p className="help">{t('settle.receiptsHint')}</p>
            {!receivedRows.length ? (
              <p className="help">{t('settle.noneReceived')}</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{tt('تاریخ')}</th>
                      <th>{tt('گردش')}</th>
                      <th>{tt('تفصیل')}</th>
                      <th>{tt('منبع')}</th>
                      <th>{tt('مبلغ')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {receivedRows.map((r) => (
                      <tr key={String(r.id)}>
                        <td>{dateNode(r.entry_date)}</td>
                        <td>{movementLabel(r.source, tt)}</td>
                        <td>{String(r.description ?? '—')}</td>
                        <td>{tt(r.side === 'center' ? 'مرکز' : 'ساحه')}</td>
                        <td>
                          <Money value={r.amount} currency={String(r.currency ?? 'AFN')} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <dl className="detail-grid">
              <div>
                <dt>{t('settle.totalDue')}</dt>
                <dd>
                  <Money value={totalDue.toString()} currency={shownCurrency} />
                </dd>
              </div>
              <div>
                <dt>{t('settle.receivedField')}</dt>
                <dd>
                  <Money value={receivedField.toString()} currency={shownCurrency} />
                </dd>
              </div>
              <div>
                <dt>{t('settle.receivedCenter')}</dt>
                <dd>
                  <Money value={receivedCenter.toString()} currency={shownCurrency} />
                </dd>
              </div>
              {partyType === 'machine' && (
                <div>
                  <dt>{t('settle.oil')}</dt>
                  <dd>
                    <Money value={oilStored.toString()} currency={shownCurrency} />
                  </dd>
                </div>
              )}
              {otherCount > 0 && (
                <div>
                  <dt>{t('settle.otherCurrency')}</dt>
                  <dd>
                    {n(otherCount)} {tt('گردش')} — {tt(otherCurrency === 'USD' ? 'دالر' : 'افغانی')}
                  </dd>
                </div>
              )}
              <div>
                <dt>{t('settle.payable')}</dt>
                <dd>
                  <strong className={payable < 0n ? 'negative' : ''}>
                    <Money value={payable.toString()} currency={shownCurrency} />
                  </strong>
                </dd>
              </div>
              <div>
                <dt>{t('settle.payment')}</dt>
                <dd>
                  {paymentSource === 'project'
                    ? t('settle.paymentProject')
                    : funderLabel || t('settle.paymentFunder')}
                </dd>
              </div>
            </dl>

            <Signatures
              names={[
                t('settle.signParty'),
                t('settle.signAdmin'),
                t('settle.signFinance'),
                t('settle.signProject'),
              ]}
            />
          </article>
        )}

        {/* The saved sheets of this project: one register, searched, narrowed and paged like every
            other list in the book. */}
        <section className="panel listing">
          <div className="tool-row">
            <SearchBox value={search} onChange={setSearch} label={t('settle.codeSearch')} />
            <div className="row-actions">
              <Select
                label={t('settle.kindFilter')}
                value={kind}
                onChange={setKind}
                options={[
                  ['', t('settle.allKinds')],
                  ['employee', t('settle.employee')],
                  ['machine', t('settle.machine')],
                  ['contract', t('settle.contract')],
                ]}
              />
              <Select
                label={t('records.sort')}
                value={sort}
                onChange={setSort}
                options={[
                  ['date_desc', t('records.sortDateDesc')],
                  ['date_asc', t('records.sortDateAsc')],
                  ['amount_desc', t('records.sortAmountDesc')],
                  ['amount_asc', t('records.sortAmountAsc')],
                  ['name_asc', t('records.sortNameAsc')],
                  ['name_desc', t('records.sortNameDesc')],
                ]}
              />
              <button
                className={'btn ' + (dateFilter ? 'active-btn' : '')}
                type="button"
                onClick={() => setDateFilter((v) => !v)}
              >
                <Filter size={16} /> {t('records.dateFilter')}
              </button>
              {/* The list prints as it stands: the same rows the screen shows, on paper. */}
              <button className="btn" type="button" onClick={() => window.print()}>
                <Printer size={16} /> {t('common.print')}
              </button>
            </div>
          </div>
          {dateFilter && (
            <div className="list-dates">
              <Dates from={dates.from} to={dates.to} onChange={(from, to) => setDates({ from, to })} />
              <button className="btn compact" type="button" onClick={() => setDates({ from: '', to: '' })}>
                {t('records.clearFilters')}
              </button>
            </div>
          )}
          {list.loading && !list.data ? (
            <TableSkeleton
              rows={5}
              cells={8}
              head={
                <thead>
                  <tr>
                    <th>{t('settle.code')}</th>
                    <th>{t('settle.party')}</th>
                    <th>{t('settle.partyType')}</th>
                    <th>{t('settle.endDate')}</th>
                    <th>{t('settle.totalDue')}</th>
                    <th>{t('settle.payable')}</th>
                    <th>{tt('عملیات')}</th>
                  </tr>
                </thead>
              }
            />
          ) : list.error ? (
            <ErrorBox text={list.error} onRetry={() => setRev((v) => v + 1)} />
          ) : !list.data?.rows.length ? (
            filtered ? (
              <Empty
                title={t('records.noMatch')}
                description={t('records.noMatchHint')}
                action={
                  <button className="btn" type="button" onClick={clearFilters}>
                    {t('records.clearFilters')}
                  </button>
                }
              />
            ) : (
              <Empty
                description={t('settle.noSheets')}
                action={
                  canEdit ? (
                    <button className="btn primary" type="button" onClick={openNew}>
                      <Plus size={18} /> {t('settle.create')}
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
                      <th>{t('settle.code')}</th>
                      <th>{t('settle.party')}</th>
                      <th>{t('settle.partyType')}</th>
                      <th>{t('settle.endDate')}</th>
                      <th>{t('settle.totalDue')}</th>
                      <th>{t('settle.payable')}</th>
                      <th>{tt('عملیات')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.data.rows.map((r: Row) => (
                      <tr key={String(r.id)} className={sheetId === Number(r.id) ? 'selected' : undefined}>
                        <td dir="ltr">
                          <strong>{String(r.code ?? '—')}</strong>
                        </td>
                        <td>{String(r.party_name ?? '')}</td>
                        <td>{partyTypeName(String(r.party_type ?? ''))}</td>
                        <td>{dateNode(r.end_date)}</td>
                        <td>
                          <Money value={r.total_due} currency={String(r.currency ?? 'AFN')} />
                        </td>
                        <td>
                          <Money value={r.payable} currency={String(r.currency ?? 'AFN')} />
                        </td>
                        <td>
                          <div className="row-actions">
                            <button className="btn compact" type="button" onClick={() => open(r)}>
                              {t('settle.open')}
                            </button>
                            {canEdit && (
                              <>
                                <button
                                  className="icon-btn"
                                  type="button"
                                  aria-label={t('settle.edit')}
                                  title={t('settle.edit')}
                                  onClick={() => open(r)}
                                >
                                  <Pencil size={16} />
                                </button>
                                <button
                                  className="icon-btn danger"
                                  type="button"
                                  aria-label={t('settle.remove')}
                                  title={t('settle.remove')}
                                  disabled={busy}
                                  onClick={() => {
                                    setError('');
                                    setRemoving(r);
                                  }}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </>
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
                count={list.data.rows.length}
                total={list.data.total}
                size={size}
                onSize={changeSize}
                busy={list.loading}
                onFirst={() => setCursor([null])}
                hasMore={!!list.data.next}
                previous={() => setCursor((a) => a.slice(0, -1))}
                next={() => setCursor((a) => [...a, list.data!.next ?? null])}
                onGoTo={goTo}
              />
            </>
          )}
        </section>
      </div>

      {removing && (
        <Dialog
          title={t('settle.remove')}
          hint={t('settle.removeConfirm')}
          onClose={() => setRemoving(null)}
        >
          <div className="dialog-body">
            <p>
              <strong dir="ltr">{String(removing.code ?? '')}</strong> — {String(removing.party_name ?? '')}
            </p>
          </div>
          <div className="dialog-foot">
            <button className="btn" type="button" onClick={() => setRemoving(null)}>
              {t('common.cancel')}
            </button>
            <button
              className="btn danger"
              type="button"
              disabled={busy}
              onClick={() => void remove(removing)}
            >
              <Trash2 size={16} /> {t('settle.remove')}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );

  function partyTypeName(type: string): string {
    return type === 'machine'
      ? t('settle.machine')
      : type === 'contract'
        ? t('settle.contract')
        : t('settle.employee');
  }
}
