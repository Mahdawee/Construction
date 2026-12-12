import { Fragment, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpenCheck,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  Download,
  FileText,
  NotebookPen,
  Printer,
  Truck,
} from 'lucide-react';
import { accountKinds, currencies, fieldFor, modules } from '../shared/catalog';
import { formatFixed } from '../shared/values';
import { message, query, scopeValue, useRemote, type Row, type Scope, type Session } from './api';
import type { FlowTotal } from '../shared/finance';
import { type Overview } from './dashboard';
import { useI18n } from './i18n';
import { DatePicker } from './datepicker';
import { financeLines, financeReader } from '../shared/finance';
import { DocumentHeading, Signatures } from './records';
import { fileSize, useDownload } from './download';
import {
  Cell,
  Empty,
  ErrorBox,
  Loading,
  Lookup,
  Money,
  NoProject,
  PageTitle,
  Select,
  dateNode,
  monthNode,
  Dates,
} from './ui';

function Finance({ data }: { data: Overview }) {
  const { t, tt } = useI18n();
  const read = financeReader(data.totals as FlowTotal[]);
  // One project is one book. More than one is the merged sheet, and then the figures above are the
  // sum of the projects — which is right only because no document may name another project's account
  // (the schema enforces it with a composite key), so no riyal is counted in two books. The table
  // below spells the same figures out project by project, so the sum can be checked line by line.
  const merged = data.projects.length > 1;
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
            {/* The column heads name the currency, exactly as the two breakdown tables below do;
                stamping the code on every figure made the printed sheet hard to read. */}
            {financeLines.map(([key, label]) => (
              <tr key={key} className={['balance', 'sarafi'].includes(key) ? 'total-row' : ''}>
                <td>{tt(label)}</td>
                <td>
                  <Money value={read(key, 'AFN')} />
                </td>
                <td>
                  <Money value={read(key, 'USD')} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {merged && (
        <div className="table-scroll">
          <h3>{t('ops.everyProject')}</h3>
          <p className="help">{t('ops.everyProjectHint')}</p>
          <table>
            <thead>
              <tr>
                <th>{t('dashboard.colProject')}</th>
                {/* Both currencies, like the statement above: a project that bills in dollars only
                    used to read as a row of zeros beside a total that was all AFN. */}
                <th>
                  {t('dashboard.receipts')} · {t('ops.afn')}
                </th>
                <th>
                  {t('dashboard.receipts')} · {t('ops.usd')}
                </th>
                <th>
                  {t('dashboard.expenses')} · {t('ops.afn')}
                </th>
                <th>
                  {t('dashboard.expenses')} · {t('ops.usd')}
                </th>
                <th>
                  {t('dashboard.balance')} · {t('ops.afn')}
                </th>
                <th>
                  {t('dashboard.balance')} · {t('ops.usd')}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.projects.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>
                    <Money value={read('receipt', 'AFN', p.id)} />
                  </td>
                  <td>
                    <Money value={read('receipt', 'USD', p.id)} />
                  </td>
                  <td>
                    <Money value={read('expense', 'AFN', p.id)} />
                  </td>
                  <td>
                    <Money value={read('expense', 'USD', p.id)} />
                  </td>
                  <td>
                    <Money value={read('balance', 'AFN', p.id)} />
                  </td>
                  <td>
                    <Money value={read('balance', 'USD', p.id)} />
                  </td>
                </tr>
              ))}
              <tr className="total-row">
                <td>{t('ops.allProjectsSheet')}</td>
                <td>
                  <Money value={read('receipt', 'AFN')} />
                </td>
                <td>
                  <Money value={read('receipt', 'USD')} />
                </td>
                <td>
                  <Money value={read('expense', 'AFN')} />
                </td>
                <td>
                  <Money value={read('expense', 'USD')} />
                </td>
                <td>
                  <Money value={read('balance', 'AFN')} />
                </td>
                <td>
                  <Money value={read('balance', 'USD')} />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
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
                    {/* The category name is the office's own word and stays as it is written; the one
                        name the server invents — a bill saved without a category — is a label, and it
                        is translated like the rest of the sheet. */}
                    <td>{tt(name)}</td>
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
      {data.settlements === false && <p className="help">{t('ops.buyerContract')}</p>}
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
                {/* The row already names its currency, so the column of figures repeats the code
                    only in the header line above — four «AFN» in one row is noise on paper. */}
                <td>{r.currency}</td>
                {['opening', 'work', 'payment', 'closing'].map((k) => (
                  <td key={k}>
                    <Money value={r[k]} />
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
                {/* A line saved before the two boxes were merged can carry its text in `notes`
                    only, and the statement has always printed `description`: those lines read as
                    empty. The one box writes both columns now, so either holds the whole text — and
                    a document from before is printed as it was written. */}
                <td>{r.description || r.notes || '—'}</td>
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
/**
 * The day book, printed as the office keeps it: one block per day, the day's lines inside it, and the
 * day's total on the line that closes it.
 *
 * The running balance is repeated on every line before the day's total, because that is what makes a
 * day book useful at a glance — the reader follows the money down the page and can stop anywhere. The
 * closing figure of a day is the opening figure of the next, so the page adds up on its own.
 */
function CashBook({ data }: { data: Row }) {
  const { t } = useI18n();
  const days = (data.days ?? []) as Row[];
  const sourceLabel: Record<string, string> = {
    receipt: t('nav.receipts'),
    expense: t('nav.expenses'),
    advance: t('nav.advances'),
    revenue: t('nav.revenue'),
    exchange: t('nav.exchange'),
  };
  return (
    <div className="report-tables">
      <p className="help">{t('ops.cashbookHint')}</p>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('ops.date')}</th>
              <th>{t('ops.account')}</th>
              <th>{t('ops.type')}</th>
              <th>{t('ops.detail')}</th>
              <th>{t('ops.in')}</th>
              <th>{t('ops.out')}</th>
              <th>{t('ops.balance')}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="total">
              <td colSpan={6}>{t('ops.openingBalance')}</td>
              <td>
                <Money value={data.opening} currency={data.currency as string} />
              </td>
            </tr>
            {!days.length && (
              <tr>
                <td colSpan={7}>{t('ops.cashbookEmpty')}</td>
              </tr>
            )}
            {days.map((day) => (
              <Fragment key={day.date as string}>
                {(day.rows as Row[]).map((line) => (
                  <tr key={line.id}>
                    <td>{dateNode(line.entry_date)}</td>
                    <td>{line.account}</td>
                    <td>{sourceLabel[line.source as string] ?? line.source}</td>
                    {/* A movement names its paper: the document number is what a reader looks up. */}
                    <td>{[line.doc_no, line.description].filter(Boolean).join(' · ') || '—'}</td>
                    <td>
                      <Money value={line.debit} currency={data.currency as string} />
                    </td>
                    <td>
                      <Money value={line.credit} currency={data.currency as string} />
                    </td>
                    <td>
                      <Money value={line.balance} currency={data.currency as string} />
                    </td>
                  </tr>
                ))}
                <tr className="total">
                  <td>{dateNode(day.date)}</td>
                  <td colSpan={3}>{t('ops.dayTotal')}</td>
                  <td>
                    <Money value={day.debit} currency={data.currency as string} />
                  </td>
                  <td>
                    <Money value={day.credit} currency={data.currency as string} />
                  </td>
                  <td>
                    <Money value={day.balance} currency={data.currency as string} />
                  </td>
                </tr>
              </Fragment>
            ))}
            <tr className="total">
              <td colSpan={4}>{t('ops.closingBalance')}</td>
              <td>
                <Money value={data.debit} currency={data.currency as string} />
              </td>
              <td>
                <Money value={data.credit} currency={data.currency as string} />
              </td>
              <td>
                <Money value={data.closing} currency={data.currency as string} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <Signatures names={[t('sign.accountant'), t('sign.manager')]} />
    </div>
  );
}
function Fuel({ data }: { data: Row }) {
  const { t, tt } = useI18n();
  const row = data.totals;
  return (
    <div className="report-tables">
      <h3>
        {data.detail.name} · <bdi>{data.detail.serial_no}</bdi>
      </h3>
      <div className="ministats">
        {[
          ['trips', t('ops.trips'), row.trips],
          // The days the machine worked and the days it stood idle come from its logbook: a day with
          // a trip is a worked day, and every other day of the window is an idle one.
          ['worked', t('ops.workedDays'), row.worked_days ?? 0],
          ['idle', t('ops.idleDays'), row.idle_days ?? 0],
          ['added', t('ops.fuelAdded'), formatFixed(row.added, 2, true)],
          ['used', t('ops.fuelUsed'), formatFixed(row.used, 2, true)],
          ['balance', t('ops.fuelBalance'), formatFixed(BigInt(row.added) - BigInt(row.used), 2, true)],
          [
            'per-day',
            t('ops.usedPerDay'),
            row.used_per_day == null ? '—' : formatFixed(row.used_per_day, 2, true),
          ],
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
              {/* The headings are read from each column's own field, not from a hand-kept list beside
                  it: the list had six entries for five columns (the machine column is dropped, and
                  `driver` is not in the record's columns at all), so «ساعت کار» sat over the driver's
                  names and the last heading was missing — every column after the first was labelled
                  with its neighbour's title. */}
              {modules.logbook.columns
                .filter((k) => k !== 'machine_id')
                .map((k) => (
                  <th key={k}>{tt(fieldFor(modules.logbook, k).label)}</th>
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
/**
 * The day book on its own address, for the rail line that promises one.
 *
 * It is the same report the Reports page shows in its «روزنامچه» tab, and deliberately so: one
 * question — «what did the drawer hold, day by day» — with one answer, reachable from two places.
 * The page keeps its own period, account and currency so a reader who came here to close the cash
 * box does not have to reopen a report and find the tab first.
 */
export function CashBookPage({ project, session }: { project: Scope; session: Session }) {
  const { t, tt } = useI18n();
  const [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [account, setAccount] = useState(''),
    [currency, setCurrency] = useState('AFN');
  const merged = project === 'all' || project === null;
  const r = useRemote<Row>(
    !merged && project
      ? '/api/reports/cashbook' +
          query({
            project: scopeValue(project),
            from: from || null,
            to: to || null,
            account: account || null,
            currency,
          })
      : null,
  );
  const current = session.projects.find((p) => p.id === project);
  return (
    <main className="page">
      <div className="no-print">
        <PageTitle
          overline={t('ops.reporting')}
          title={t('ops.reportCashbook')}
          detail={t('ops.cashbookHint')}
          actions={
            r.data ? (
              <>
                <Link
                  className="btn"
                  to={`/reports?tab=cashbook${from || to ? `&from=${from}&to=${to}` : ''}`}
                >
                  <ChartNoAxesCombined size={17} /> {t('nav.reports')}
                </Link>
                <button className="btn primary" onClick={() => window.print()}>
                  <Printer size={17} /> {t('ops.printPdf')}
                </button>
              </>
            ) : null
          }
        />
      </div>
      <div className="panel report-tools no-print">
        <div className="report-controls">
          <Dates
            from={from}
            to={to}
            onChange={(a, b) => {
              setFrom(a);
              setTo(b);
            }}
          />
          <Lookup
            target="accounts"
            project={typeof project === 'number' ? project : null}
            label={t('ops.account')}
            value={account}
            onChange={setAccount}
          />
          <Select
            label={t('ops.currency')}
            value={currency}
            onChange={setCurrency}
            options={currencies.map(([code, name]) => [code, tt(name)] as [string, string])}
          />
        </div>
      </div>
      {merged ? (
        <NoProject merged />
      ) : r.loading ? (
        <Loading />
      ) : r.error ? (
        <ErrorBox text={r.error} />
      ) : (
        r.data && (
          <article className="panel document print-sheet report-sheet">
            <DocumentHeading
              title={t('ops.reportCashbook')}
              company={session.company}
              project={current?.name}
            />
            {(from || to) && (
              <p className="help">
                <CalendarDays size={15} /> {t('ops.range')} {dateNode(from)} — {dateNode(to)}
              </p>
            )}
            {r.data.truncated && <p className="help">{t('ops.rowsLimit')}</p>}
            <CashBook data={r.data} />
          </article>
        )
      )}
    </main>
  );
}

export function Reports({ project, session }: { project: Scope; session: Session }) {
  const { t, tt } = useI18n();
  const [params, setParams] = useSearchParams();
  const download = useDownload();
  const [saved_file, setSavedFile] = useState<{ name: string; bytes: number } | null>(null);
  const [fileError, setFileError] = useState('');
  const tab = ['ledger', 'fuel', 'cashbook'].includes(params.get('tab') ?? '')
    ? params.get('tab')!
    : 'finance';
  const [contract, setContract] = useState(params.get('contract') ?? ''),
    [machine, setMachine] = useState(params.get('machine') ?? ''),
    [month, setMonth] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [cashAccount, setCashAccount] = useState(''),
    [cashCurrency, setCashCurrency] = useState('AFN');
  // Switching from a contract statement to a machine's logbook (or back) used to keep the other tab's
  // choice in state: the sheet then asked the server for a machine in a contract's slot, and the
  // report that appeared was the previous subject's until the reader picked again. A contract and a
  // machine also belong to one project, so changing the header's picker has to drop them.
  useEffect(() => setContract(''), [tab, project]);
  useEffect(() => setMachine(''), [tab, project]);
  // The report follows the header's picker. With one project it is that project's sheet; with
  // «همهٔ پروژه‌ها» it is the whole company — every figure summed and the paper naming the scope
  // instead of one site — so the report a reader opens is never a single project's numbers under a
  // title that says otherwise.
  const merged = project === 'all' || project === null;
  const filters = {
    project: scopeValue(project),
    contract: tab === 'ledger' ? contract : null,
    machine: tab === 'fuel' ? machine : null,
    month: tab === 'finance' ? null : month,
    from: tab === 'finance' || tab === 'cashbook' ? from : null,
    to: tab === 'finance' || tab === 'cashbook' ? to : null,
    account: tab === 'cashbook' && cashAccount ? cashAccount : null,
    currency: tab === 'cashbook' ? cashCurrency : null,
  };
  // Every saved file says so, and a failed export says why instead of writing an error page.
  const saveReport = async () => {
    setFileError('');
    setSavedFile(null);
    try {
      setSavedFile(await download.run('report', `/api/report-export/${tab}` + qs));
    } catch (e) {
      setFileError(message(e));
    }
  };
  const qs = query(filters),
    path = `/api/reports/${tab}`;
  // A contract statement and a machine's logbook are one contract's and one machine's: they need a
  // single project, and in the merged view the picker above the sheet asks for one.
  const ready =
    (merged || !!project) &&
    (tab === 'finance' || tab === 'cashbook' || (tab === 'ledger' ? !!contract : !!machine));
  const r = useRemote<Row>(ready ? path + qs : null);
  const current = session.projects.find((p) => p.id === project);
  const title =
    tab === 'finance'
      ? t('ops.reportFinance')
      : tab === 'ledger'
        ? t('ops.reportLedger')
        : tab === 'cashbook'
          ? t('ops.reportCashbook')
          : t('ops.reportMachinery');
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
                <button
                  className="btn"
                  disabled={download.busy === 'report'}
                  onClick={() => void saveReport()}
                >
                  <Download size={17} />{' '}
                  {download.busy === 'report' ? t('common.preparing') : t('ops.exportExcel')}
                </button>
                <button className="btn primary" onClick={() => window.print()}>
                  <Printer size={17} /> {t('ops.printPdf')}
                </button>
              </>
            ) : null
          }
        />
      </div>
      {saved_file && (
        <div role="status" className="feedback success no-print">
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
      {fileError && (
        <div className="no-print">
          <ErrorBox text={fileError} />
        </div>
      )}
      {!merged && !project ? (
        <NoProject />
      ) : merged && tab !== 'finance' ? (
        // A contract statement and a machine's logbook are one contract's and one machine's books.
        // They cannot be summed into a company-wide sheet, so the merged view points at the picker
        // instead of quietly reporting one site.
        <NoProject merged />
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
              <button
                className={tab === 'cashbook' ? 'on' : ''}
                onClick={() => setParams({ tab: 'cashbook' })}
              >
                <NotebookPen size={17} /> {t('ops.cashbookTab')}
              </button>
              <button className={tab === 'ledger' ? 'on' : ''} onClick={() => setParams({ tab: 'ledger' })}>
                <BookOpenCheck size={17} /> {t('ops.ledgerTab')}
              </button>
              <button className={tab === 'fuel' ? 'on' : ''} onClick={() => setParams({ tab: 'fuel' })}>
                <Truck size={17} /> {t('ops.machineryTab')}
              </button>
            </div>
            <div className="report-controls">
              {tab === 'cashbook' ? (
                <>
                  <Dates
                    from={from}
                    to={to}
                    onChange={(a, b) => {
                      setFrom(a);
                      setTo(b);
                    }}
                  />
                  <Lookup
                    target="accounts"
                    project={typeof project === 'number' ? project : null}
                    label={t('ops.account')}
                    value={cashAccount}
                    onChange={setCashAccount}
                  />
                  <Select
                    label={t('ops.currency')}
                    value={cashCurrency}
                    onChange={setCashCurrency}
                    options={currencies.map(([code, name]) => [code, tt(name)] as [string, string])}
                  />
                </>
              ) : tab === 'finance' ? (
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
                  {/* Both kinds of contract have a statement: the contractor's book of work and
                      payments, and the buyer's contract, whose money is the project's receipts. */}
                  <Lookup
                    target={tab === 'ledger' ? 'contracts' : 'machinery'}
                    project={typeof project === 'number' ? project : null}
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
                <DocumentHeading
                  title={title}
                  company={session.company}
                  project={merged ? t('ops.allProjectsSheet') : current?.name}
                />
                {tab === 'finance' && current?.sarafi && (
                  <p className="help">
                    {t('ops.sarafiParty')} {current.sarafi}
                  </p>
                )}
                {(tab === 'finance' || tab === 'cashbook' ? from || to : month) && (
                  <p className="help">
                    <CalendarDays size={15} /> {t('ops.range')}{' '}
                    {tab !== 'finance' && tab !== 'cashbook' && month ? (
                      monthNode(month)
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
                ) : tab === 'cashbook' ? (
                  <CashBook data={r.data} />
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
