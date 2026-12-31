import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Printer, Trash2 } from 'lucide-react';
import { canWrite, currencies } from '../shared/catalog';
import { digits, formatFixed } from '../shared/values';
import { api, message, query, useRemote, type Row, type Scope, type Session } from './api';
import { useI18n } from './i18n';
import { DatePicker } from './datepicker';
import { DocumentHeading, Signatures } from './records';
import {
  Empty,
  ErrorBox,
  FormField,
  Loading,
  Lookup,
  Money,
  NoProject,
  PageTitle,
  Select,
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
const SOURCE_LABEL: Record<string, string> = {
  receipt: 'رسید پول',
  expense: 'مصرف',
  advance: 'پیش‌پرداخت',
  revenue: 'عاید تسلیم‌شده',
  payroll: 'معاش',
  credit: 'اجرا / جمع',
  opening: 'بیلانس اولیه',
};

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
  const [notes, setNotes] = useState('');
  const [entered, setEntered] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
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
    setNotes(String(row.notes ?? ''));
    setEntered(
      Object.fromEntries(
        ((row.rows as Row[]) ?? []).map((r) => [String(r.period ?? ''), formatFixed(r.units ?? 0, 2)]),
      ),
    );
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
    picked !== null && partyId
      ? '/api/settlement-sheets/preview' +
          query({
            project: picked,
            party_type: partyType,
            party_id: partyId,
            start_date: startDate || undefined,
            monthly_rate: rate || undefined,
            end_date: endDate || undefined,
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
  const oilStored = partyType === 'machine' ? parseAmount(oil) : 0n;
  const payable = totalDue - receivedField - receivedCenter - oilStored;
  const shownCurrency = String(p?.currency ?? currency);

  // A chosen party arrives named from the server, so the picker shows its own row without a second
  // lookup.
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

  const list = useRemote<{ rows: Row[] }>(
    picked !== null ? '/api/settlement-sheets' + query({ project: picked, q: search || undefined }) : null,
    rev,
  );

  const reset = () => {
    setSheetId(null);
    setPartyId('');
    setPartyLabel('');
    setStartDate('');
    setRate('');
    setEndDate('');
    setOil('');
    setCurrency('AFN');
    setNotes('');
    setEntered({});
    setSaved('');
    setError('');
    if (params.has('sheet')) {
      const next = new URLSearchParams(params);
      next.delete('sheet');
      setParams(next, { replace: true });
    }
  };
  const open = (row: Row) => {
    setSaved('');
    setError('');
    setSheetId(Number(row.id));
    const next = new URLSearchParams(params);
    next.set('sheet', String(row.id));
    setParams(next, { replace: true });
  };

  const remove = async (row: Row) => {
    if (picked === null) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/settlement-sheets/${row.id}` + query({ project: picked }), 'DELETE');
      if (sheetId === Number(row.id)) reset();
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
          notes,
          rows: JSON.parse(rowsParam),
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

  return (
    <main className="page">
      <div className="no-print">
        <PageTitle
          overline={t('nav.settlement')}
          title={t('settle.title')}
          detail={t('settle.hint')}
          actions={
            <>
              {canEdit && (
                <button className="btn" type="button" onClick={reset}>
                  {t('settle.new')}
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
              the oil remainder of a machine and the notes. */}
        {canEdit && (
          <section className="panel pad no-print">
            <div className="form-grid">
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
              <FormField label={t('settle.startDate')} required hint={t('settle.startHint')}>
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
              <FormField label={t('settle.endDate')} required>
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
              <FormField label={t('settle.notes')} wide>
                <input
                  aria-label={t('settle.notes')}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </FormField>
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
          </section>
        )}

        {p && (
          <article className="panel document print-sheet report-sheet">
            <DocumentHeading
              title={`${t('settle.title')} — ${partyName}`}
              company={session.company}
              project={current?.name}
            />
            <dl className="detail-grid">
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
                        <td>{tt(SOURCE_LABEL[String(r.source)] ?? String(r.source))}</td>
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
              <div>
                <dt>{t('settle.payable')}</dt>
                <dd>
                  <strong className={payable < 0n ? 'negative' : ''}>
                    <Money value={payable.toString()} currency={shownCurrency} />
                  </strong>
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

        {canEdit && (
          <div className="no-print">
            <button
              className="btn primary"
              type="button"
              onClick={() => void save()}
              disabled={busy || !partyId || !startDate || !endDate}
            >
              <Check size={17} /> {busy ? t('common.saving') : t('settle.save')}
            </button>
          </div>
        )}

        {/* The saved sheets of this project, so a settled party is found again. */}
        <section className="panel pad no-print">
          <h3 className="section-title">{t('settle.sheets')}</h3>
          <input
            type="search"
            aria-label={t('common.search')}
            placeholder={t('common.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {list.loading && <Loading />}
          {list.error && <ErrorBox text={list.error} />}
          {list.data && !list.data.rows.length ? (
            <Empty description={t('settle.noSheets')} />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('settle.party')}</th>
                    <th>{t('settle.partyType')}</th>
                    <th>{t('settle.endDate')}</th>
                    <th>{t('settle.totalDue')}</th>
                    <th>{t('settle.payable')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {(list.data?.rows ?? []).map((r: Row) => (
                    <tr key={String(r.id)}>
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
                            <button
                              className="icon-btn"
                              type="button"
                              aria-label={t('settle.delete')}
                              title={t('settle.delete')}
                              disabled={busy}
                              onClick={() => void remove(r)}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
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
