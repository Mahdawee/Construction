import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpenCheck, CalendarDays, Check, Download, FileText, Printer, Save, Truck } from 'lucide-react';
import { accountKinds, canWrite, marks, modules } from '../shared/catalog';
import { formatFixed, today } from '../shared/values';
import { api, message, query, useRemote, type PageRows, type Row, type Session } from './api';
import { Dates, type Overview } from './dashboard';
import { useI18n } from './i18n';
import { DatePicker } from './datepicker';
import { financeLines, financeReader } from '../shared/finance';
import { DocumentHeading, Signatures } from './records';
import {
  Badge,
  Cell,
  Empty,
  ErrorBox,
  Loading,
  Lookup,
  Money,
  NoProject,
  PageTitle,
  Pager,
  dateNode,
} from './ui';

export function Attendance({ project, session }: { project: number | null; session: Session }) {
  const i18n = useI18n();
  const { t, tt } = i18n;
  const [mode, setMode] = useState('day'),
    [date, setDate] = useState(today()),
    [month, setMonth] = useState(today().slice(0, 7)),
    [cursor, setCursor] = useState<(number | string | null)[]>([null]),
    [rev, setRev] = useState(0);
  const [edits, setEdits] = useState<Record<number, { status: string; notes: string }>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [flash, setFlash] = useState('');
  const editable = canWrite(session.user!.role);
  useEffect(() => {
    setCursor([null]);
    setEdits({});
    setError('');
    setFlash('');
  }, [mode, date, month, project]);
  const r = useRemote<PageRows>(
    project && (mode === 'day' ? date : month)
      ? '/api/attendance' + query({ project, date, mode, month, after: cursor.at(-1) })
      : null,
    rev,
  );
  const change = (person: Row, patch: Partial<{ status: string; notes: string }>) =>
    setEdits((old) => ({
      ...old,
      [person.id]: {
        ...(old[person.id] ?? { status: person.status ?? '', notes: person.notes ?? '' }),
        ...patch,
      },
    }));
  const dirty = Object.values(edits).some((v) => v.status);
  const save = async () => {
    setBusy(true);
    setError('');
    setFlash('');
    try {
      const data = await api('/api/attendance' + query({ project }), 'POST', {
        date,
        rows: Object.entries(edits)
          .filter(([, x]) => x.status)
          .map(([id, v]) => ({
            id,
            ...v,
            version: r.data?.rows.find((x) => String(x.id) === id)?.version ?? null,
          })),
      });
      setEdits({});
      setRev((v) => v + 1);
      setFlash(t('ops.attendanceSaved').replace('{n}', i18n.n(data.saved)));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="page">
      <PageTitle
        overline={t('ops.hr')}
        title={t('ops.attendanceTitle')}
        detail={t('ops.attendanceHint')}
        actions={
          editable && mode === 'day' && project ? (
            <button className="btn primary" disabled={busy || !dirty} onClick={() => void save()}>
              <Save size={18} /> {t('ops.saveAttendance')}
            </button>
          ) : null
        }
      />
      {!project ? (
        <NoProject />
      ) : (
        <>
          {error && (
            <ErrorBox
              text={error}
              onRetry={() => {
                setEdits({});
                setError('');
                setRev((v) => v + 1);
              }}
            />
          )}
          {flash && (
            <div role="status" className="feedback success">
              <Check size={18} />
              {flash}
            </div>
          )}
          <section className="panel listing">
            <div className="tool-row">
              <div className="segments">
                <button className={mode === 'day' ? 'on' : ''} onClick={() => setMode('day')}>
                  {t('ops.daily')}
                </button>
                <button className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>
                  {t('ops.monthly')}
                </button>
              </div>
              <div className="row-actions">
                {mode === 'day' ? (
                  <>
                    <DatePicker label={t('ops.attendanceDate')} value={date} onChange={setDate} />
                    {editable && r.data?.rows.length ? (
                      <button
                        className="btn compact"
                        onClick={() => {
                          for (const person of r.data!.rows) change(person, { status: 'present' });
                        }}
                      >
                        {t('ops.allPresent')}
                      </button>
                    ) : null}
                  </>
                ) : (
                  <DatePicker
                    mode="month"
                    label={t('ops.attendanceMonth')}
                    value={month}
                    onChange={setMonth}
                  />
                )}
              </div>
            </div>
            {r.loading ? (
              <Loading />
            ) : r.error ? (
              <ErrorBox text={r.error} />
            ) : !r.data?.rows.length ? (
              <Empty
                title={t('ops.noEmployee')}
                description={t('ops.noEmployeeHint')}
                action={
                  <Link className="btn" to="/m/employees">
                    {t('ops.employee')}
                  </Link>
                }
              />
            ) : (
              <>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('ops.employee')}</th>
                        <th>{t('ops.position')}</th>
                        {mode === 'day' ? (
                          <>
                            <th>{t('ops.status')}</th>
                            <th>{t('ops.note')}</th>
                          </>
                        ) : (
                          <>
                            <th>{t('ops.present')}</th>
                            <th>{t('ops.absent')}</th>
                            <th>{t('ops.leave')}</th>
                            <th>{t('ops.holiday')}</th>
                            <th>{t('ops.recordedDays')}</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {r.data.rows.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <b>{p.name}</b>
                          </td>
                          <td>{p.position || '—'}</td>
                          {mode === 'day' ? (
                            <>
                              <td>
                                {editable ? (
                                  <select
                                    aria-label={`${t('ops.status')} ${p.name}`}
                                    value={edits[p.id]?.status ?? p.status ?? ''}
                                    onChange={(e) => change(p, { status: e.target.value })}
                                  >
                                    <option value="" disabled={Boolean(p.status)}>
                                      {t('ops.notRecorded')}
                                    </option>
                                    {marks.map(([key, label]) => (
                                      <option key={key} value={key}>
                                        {tt(label)}
                                      </option>
                                    ))}
                                  </select>
                                ) : p.status ? (
                                  <Badge
                                    value={p.status}
                                    label={marks.find(([s]) => s === p.status)?.[1]}
                                  />
                                ) : (
                                  <>{t('ops.notRecorded')}</>
                                )}
                              </td>
                              <td>
                                {editable ? (
                                  <input
                                    aria-label={`${t('ops.note')} ${p.name}`}
                                    maxLength={500}
                                    value={edits[p.id]?.notes ?? p.notes ?? ''}
                                    onChange={(e) => change(p, { notes: e.target.value })}
                                  />
                                ) : (
                                  p.notes || '—'
                                )}
                              </td>
                            </>
                          ) : (
                            ['present', 'absent', 'leave', 'holiday', 'marked'].map((k) => (
                              <td className="number" key={k}>
                                {p[k]}
                              </td>
                            ))
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager
                  page={cursor.length - 1}
                  hasMore={!!r.data.next}
                  count={r.data.rows.length}
                  previous={() => {
                    setEdits({});
                    setCursor((a) => a.slice(0, -1));
                  }}
                  next={() => {
                    setEdits({});
                    setCursor((a) => [...a, r.data!.next]);
                  }}
                />
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
function Finance({ data }: { data: Overview }) {
  const { t, tt } = useI18n();
  const read = financeReader(data.totals);
  const byCategory = new Map<string, Map<string, string>>();
  for (const r of data.categories) {
    if (!byCategory.has(r.name)) byCategory.set(r.name, new Map());
    byCategory.get(r.name)!.set(r.currency, r.total);
  }
  return (
    <div className="report-tables">
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('ops.statementLine')}</th>
              <th>{t('ops.afn')}</th>
              <th>{t('ops.usd')}</th>
            </tr>
          </thead>
          <tbody>
            {financeLines.map(([key, label]) => (
              <tr key={key} className={['balance', 'sarafi'].includes(key) ? 'total-row' : ''}>
                <td>{tt(label)}</td>
                <td>
                  <Money currency="AFN" value={read(key, 'AFN')} />
                </td>
                <td>
                  <Money currency="USD" value={read(key, 'USD')} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="finance-breakdown">
        <div>
          <h3>{t('ops.advanceByType')}</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('ops.accountType')}</th>
                  <th>{t('ops.afn')}</th>
                  <th>{t('ops.usd')}</th>
                </tr>
              </thead>
              <tbody>
                {accountKinds.map(([k, l]) => (
                  <tr key={k}>
                    <td>{tt(l)}</td>
                    {['AFN', 'USD'].map((c) => (
                      <td key={c}>
                        <Money
                          value={data.byAccountType
                            .filter((r) => r.kind === k && r.currency === c)
                            .reduce((s, b) => s + BigInt(b.total), 0n)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h3>{t('ops.expensesByCategory')}</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('ops.category')}</th>
                  <th>{t('ops.afn')}</th>
                  <th>{t('ops.usd')}</th>
                </tr>
              </thead>
              <tbody>
                {[...byCategory].map(([name, values]) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td>
                      <Money value={values.get('AFN') ?? 0} />
                    </td>
                    <td>
                      <Money value={values.get('USD') ?? 0} />
                    </td>
                  </tr>
                ))}
                {!byCategory.size && (
                  <tr>
                    <td colSpan={3}>{t('ops.noExpenseInRange')}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
function Ledger({ data }: { data: Row }) {
  const { t } = useI18n();
  return (
    <div className="report-tables">
      <h3>
        {data.detail.doc_no} · {data.detail.title}
      </h3>
      {data.detail.party && (
        <p className="help">
          {t('ops.party')} {data.detail.party}
        </p>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('ops.currency')}</th>
              <th>{t('ops.opening')}</th>
              <th>{t('ops.workThisRange')}</th>
              <th>{t('ops.paidThisRange')}</th>
              <th>{t('ops.closing')}</th>
            </tr>
          </thead>
          <tbody>
            {data.totals.map((r: Row) => (
              <tr key={r.currency}>
                <td>{r.currency}</td>
                {['opening', 'work', 'payment', 'closing'].map((k) => (
                  <td key={k}>
                    <Money value={r[k]} currency={r.currency} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('ops.date')}</th>
              <th>{t('ops.type')}</th>
              <th>{t('ops.detail')}</th>
              <th>{t('ops.qty')}</th>
              <th>{t('ops.unitPrice')}</th>
              <th>{t('ops.amount')}</th>
              <th>{t('ops.balance')}</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r: Row) => (
              <tr key={r.id}>
                <td>{dateNode(r.entry_date)}</td>
                <td>
                  <Cell module={modules.settlements} name="kind" row={r} />
                </td>
                <td>{r.description || '—'}</td>
                <td>
                  {r.quantity == null ? '—' : formatFixed(r.quantity, 2, true)} {r.unit ?? ''}
                </td>
                <td>
                  <Money value={r.unit_price} currency={r.currency} />
                </td>
                <td>
                  <Money value={r.amount} currency={r.currency} />
                </td>
                <td>
                  <Money value={r.balance} currency={r.currency} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Signatures names={[t('sign.issuer'), t('sign.accountant'), t('sign.manager'), t('sign.party')]} />
    </div>
  );
}
function Fuel({ data }: { data: Row }) {
  const { t } = useI18n();
  const row = data.totals;
  return (
    <div className="report-tables">
      <h3>
        {data.detail.name} · <bdi>{data.detail.serial_no}</bdi>
      </h3>
      <div className="ministats">
        {[
          ['trips', t('ops.trips'), row.trips],
          ['added', t('ops.fuelAdded'), formatFixed(row.added, 2, true)],
          ['used', t('ops.fuelUsed'), formatFixed(row.used, 2, true)],
          ['balance', t('ops.fuelBalance'), formatFixed(BigInt(row.added) - BigInt(row.used), 2, true)],
          ['hours', t('ops.workHours'), formatFixed(row.hours, 2, true)],
          ['distance', t('ops.km'), formatFixed(row.distance, 2, true)],
        ].map(([key, t, v]) => (
          <div key={key}>
            <small>{t}</small>
            <strong className="number">{v}</strong>
          </div>
        ))}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {modules.logbook.columns
                .filter((k) => k !== 'machine_id')
                .map((k, i) => (
                  <th key={k}>
                    {
                      [
                        t('ops.date'),
                        t('ops.driver'),
                        t('ops.destination'),
                        t('ops.workHours'),
                        t('ops.fuelAdded'),
                        t('ops.fuelUsed'),
                      ][i]
                    }
                  </th>
                ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r: Row) => (
              <tr key={r.id}>
                {modules.logbook.columns
                  .filter((k) => k !== 'machine_id')
                  .map((k) => (
                    <td key={k}>
                      <Cell module={modules.logbook} name={k} row={r} />
                    </td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Signatures names={[t('sign.issuer'), t('sign.machinery'), t('sign.manager')]} />
    </div>
  );
}
export function Reports({ project, session }: { project: number | null; session: Session }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = ['ledger', 'fuel'].includes(params.get('tab') ?? '') ? params.get('tab')! : 'finance';
  const [contract, setContract] = useState(params.get('contract') ?? ''),
    [machine, setMachine] = useState(params.get('machine') ?? ''),
    [month, setMonth] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const filters = {
    project,
    contract: tab === 'ledger' ? contract : null,
    machine: tab === 'fuel' ? machine : null,
    month: tab === 'finance' ? null : month,
    from: tab === 'finance' ? from : null,
    to: tab === 'finance' ? to : null,
  };
  const qs = query(filters),
    path = `/api/reports/${tab}`;
  const ready = !!project && (tab === 'finance' || (tab === 'ledger' ? !!contract : !!machine));
  const r = useRemote<Row>(ready ? path + qs : null);
  const current = session.projects.find((p) => p.id === project);
  const title =
    tab === 'finance'
      ? t('ops.reportFinance')
      : tab === 'ledger'
        ? t('ops.reportLedger')
        : t('ops.reportMachinery'); // د و تیل';
  return (
    <main className="page">
      <div className="no-print">
        <PageTitle
          overline={t('ops.reporting')}
          title={t('ops.reportsTitle')}
          detail={t('ops.reportsHint')}
          actions={
            r.data ? (
              <>
                <a className="btn" href={`/api/report-export/${tab}` + qs} download>
                  <Download size={17} /> {t('ops.exportExcel')}
                </a>
                <button className="btn primary" onClick={() => window.print()}>
                  <Printer size={17} /> {t('ops.printPdf')}
                </button>
              </>
            ) : null
          }
        />
      </div>
      {!project ? (
        <NoProject />
      ) : (
        <>
          <div className="panel report-tools no-print">
            <div className="segments">
              <button
                className={tab === 'finance' ? 'on' : ''}
                onClick={() => setParams({ tab: 'finance' })}
              >
                <FileText size={17} /> {t('ops.financeTab')}
              </button>
              <button className={tab === 'ledger' ? 'on' : ''} onClick={() => setParams({ tab: 'ledger' })}>
                <BookOpenCheck size={17} /> {t('ops.ledgerTab')}
              </button>
              <button className={tab === 'fuel' ? 'on' : ''} onClick={() => setParams({ tab: 'fuel' })}>
                <Truck size={17} /> {t('ops.machineryTab')}
              </button>
            </div>
            <div className="report-controls">
              {tab === 'finance' ? (
                <Dates
                  from={from}
                  to={to}
                  onChange={(a, b) => {
                    setFrom(a);
                    setTo(b);
                  }}
                />
              ) : (
                <>
                  <Lookup
                    target={tab === 'ledger' ? 'contracts' : 'machinery'}
                    filter={tab === 'ledger' ? 'contractor' : undefined}
                    project={project}
                    label={tab === 'ledger' ? t('ops.contract') : t('ops.machine')}
                    value={tab === 'ledger' ? contract : machine}
                    onChange={tab === 'ledger' ? setContract : setMachine}
                  />
                  <DatePicker
                    mode="month"
                    label={t('ops.optionalMonth')}
                    value={month}
                    onChange={setMonth}
                  />
                </>
              )}
            </div>
          </div>
          {!ready ? (
            <div className="panel">
              <Empty title={t('ops.pickSubject')} description={t('ops.pickSubjectHint')} />
            </div>
          ) : r.loading ? (
            <Loading />
          ) : r.error ? (
            <ErrorBox text={r.error} />
          ) : (
            r.data && (
              <article className="panel document print-sheet report-sheet">
                <DocumentHeading title={title} company={session.company} project={current?.name} />
                {tab === 'finance' && current?.sarafi && (
                  <p className="help">
                    {t('ops.sarafiParty')} {current.sarafi}
                  </p>
                )}
                {(tab === 'finance' ? from || to : month) && (
                  <p className="help">
                    <CalendarDays size={15} /> {t('ops.range')}{' '}
                    {tab !== 'finance' && month ? (
                      <bdi>{month}</bdi>
                    ) : (
                      <>
                        {dateNode(from)} — {dateNode(to)}
                      </>
                    )}
                  </p>
                )}
                {r.data.truncated && <p className="help">{t('ops.rowsLimit')}</p>}
                {tab === 'finance' ? (
                  <Finance data={r.data as Overview} />
                ) : tab === 'ledger' ? (
                  <Ledger data={r.data} />
                ) : (
                  <Fuel data={r.data} />
                )}
              </article>
            )
          )}
        </>
      )}
    </main>
  );
}
