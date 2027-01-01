import { Fragment, useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import { accountKinds, currencies, modules } from '../shared/catalog';
import { formatWhole } from '../shared/values';
import {
  message,
  query,
  readPageSize,
  scopeValue,
  useRemote,
  writePageSize,
  type Row,
  type Scope,
  type Session,
} from './api';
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
  Pager,
  Select,
  dateNode,
  Dates,
} from './ui';

/**
 * The pager's own state for a report that is read page by page.
 *
 * The cursor is the last line of the page just read (`next` from the server); going back is a slice
 * of the cursors already in hand and going forward reads one page per arrival, because the token
 * for the page after this one is only known once this page has answered. Every narrowing — a new
 * sort, a new size, a new date window — starts the walk again from the first page, so a cursor
 * taken under the old request never pages into rows the new filter did not choose.
 */
function useReportPager(reset: unknown[]) {
  const [cursor, setCursor] = useState<(string | number | null)[]>([null]),
    [size, setSize] = useState<number>(readPageSize),
    [target, setTarget] = useState<number | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    setCursor([null]);
    setTarget(null);
  }, [...reset, size]);
  const changeSize = (next: number) => {
    setSize(next);
    writePageSize(next);
  };
  return { cursor, setCursor, size, changeSize, target, setTarget };
}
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
                  {r.quantity == null ? '—' : formatWhole(r.quantity, 2, true)} {r.unit ?? ''}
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
    credit: t('nav.credits'),
    opening: t('ops.openingRow'),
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
  // The header's «روزنامچه» shortcut opens this page, so the day book's own state travels with that
  // navigation: the two days it carries, its currency and the account it is read for.
  const [params] = useSearchParams();
  const [from, setFrom] = useState(params.get('from') ?? ''),
    [to, setTo] = useState(params.get('to') ?? ''),
    [account, setAccount] = useState(params.get('account') ?? ''),
    [currency, setCurrency] = useState(params.get('currency') === 'USD' ? 'USD' : 'AFN'),
    // A day of its own: the office asked to read «today's movements, or any chosen day», and a
    // day is one click that fills the window rather than two dates typed into it.
    [day, setDay] = useState('');
  const merged = project === 'all' || project === null;
  const pager = useReportPager([project, from, to, account, currency]);
  const r = useRemote<Row>(
    !merged && project
      ? '/api/reports/cashbook' +
          query({
            project: scopeValue(project),
            from: from || null,
            to: to || null,
            account: account || null,
            currency,
            before: pager.cursor.at(-1),
            limit: pager.size,
          })
      : null,
    0,
    true,
  );
  useEffect(() => {
    if (pager.target === null) return;
    const at = pager.cursor.length - 1;
    if (at === pager.target) return pager.setTarget(null);
    if (at > pager.target) {
      pager.setCursor((a) => a.slice(0, pager.target! + 1));
      return pager.setTarget(null);
    }
    if (!r.data || r.data.next == null) return pager.setTarget(null);
    pager.setCursor((a) => [...a, r.data!.next as string]);
  }, [pager.target, pager.cursor.length, r.data]);
  const jumpTo = (wanted: number, direction: 'back' | 'forward') => {
    if (direction === 'back') {
      pager.setCursor((a) => a.slice(0, wanted + 1));
      pager.setTarget(null);
      return;
    }
    pager.setTarget(wanted);
  };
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
                  to={
                    '/reports?tab=cashbook' +
                    query({ from: from || null, to: to || null, account: account || null, currency })
                  }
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
          <DatePicker
            label={t('ops.oneDay')}
            value={day}
            onChange={(v: string) => {
              setDay(v);
              // A chosen day *is* the window: the two poles become that day, and clearing it puts
              // the window back to whatever it was before.
              setFrom(v);
              setTo(v);
            }}
          />
          <Dates
            from={from}
            to={to}
            onChange={(a, b) => {
              setFrom(a);
              setTo(b);
              if (a !== b) setDay('');
            }}
          />
          <button
            className="btn"
            onClick={() => {
              const today = new Date().toISOString().slice(0, 10);
              setDay(today);
              setFrom(today);
              setTo(today);
            }}
          >
            <CalendarDays size={16} /> {t('ops.today')}
          </button>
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
      {!merged && r.data && (
        <div className="panel listing">
          <Pager
            page={pager.cursor.length - 1}
            count={((r.data.days ?? []) as Row[]).reduce(
              (sum, d) => sum + ((d.rows ?? []) as Row[]).length,
              0,
            )}
            total={typeof r.data.total === 'number' ? r.data.total : undefined}
            size={pager.size}
            onSize={pager.changeSize}
            busy={r.loading}
            onFirst={() => pager.setCursor([null])}
            hasMore={!!r.data.next}
            previous={() => pager.setCursor((a) => a.slice(0, -1))}
            next={() => pager.setCursor((a) => [...a, r.data!.next ?? null])}
            onGoTo={jumpTo}
          />
        </div>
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
  // The currency desk and the machine logbook are retired, so the report no longer offers their tabs:
  // what is left is the project's own sheet, the day book and a contract's statement.
  const tab = ['ledger', 'cashbook'].includes(params.get('tab') ?? '') ? params.get('tab')! : 'finance';
  const [contract, setContract] = useState(params.get('contract') ?? ''),
    // A link that names a period («روزنامچه» → «راپورها» carries the two days it was read over) opens
    // on that period instead of an empty box; the same for the day book's own page below.
    [from, setFrom] = useState(params.get('from') ?? ''),
    [to, setTo] = useState(params.get('to') ?? ''),
    [cashAccount, setCashAccount] = useState(params.get('account') ?? ''),
    [cashCurrency, setCashCurrency] = useState(params.get('currency') === 'USD' ? 'USD' : 'AFN'),
    [sort, setSort] = useState(params.get('sort') === 'date_desc' ? 'date_desc' : 'date_asc');
  // The statement and the day book page like every other list: the cursor stack, the reader's page
  // size and the forward walk live here, and every narrowing starts the walk again.
  const pager = useReportPager([tab, contract, from, to, cashAccount, cashCurrency, sort, project]);
  // A contract belongs to one project, so changing the header's picker drops it. A change of *tab*
  // does not: the link from a contract's card opens this page with `?tab=ledger&contract=<id>` in
  // one navigation, and clearing the contract on the first render threw that choice away before the
  // statement could be asked for — the page opened on «یک قرارداد انتخاب کنید» instead.
  const contractReady = useRef(false);
  useEffect(() => {
    if (!contractReady.current) {
      contractReady.current = true;
      return;
    }
    setContract('');
  }, [project]);
  // The report follows the header's picker. With one project it is that project's sheet; with
  // «همهٔ پروژه‌ها» it is the whole company — every figure summed and the paper naming the scope
  // instead of one site — so the report a reader opens is never a single project's numbers under a
  // title that says otherwise.
  const merged = project === 'all' || project === null;
  const filters = {
    project: scopeValue(project),
    contract: tab === 'ledger' ? contract : null,
    from: tab === 'finance' || tab === 'cashbook' ? from : null,
    to: tab === 'finance' || tab === 'cashbook' ? to : null,
    account: tab === 'cashbook' && cashAccount ? cashAccount : null,
    currency: tab === 'cashbook' ? cashCurrency : null,
  };
  // The file is the whole report, not the page on screen: the cursor and the size belong to the
  // reader's screen. The sheet's own order goes with the export, so the file and the page agree.
  const exportQuery = query({ ...filters, sort: tab === 'ledger' || tab === 'cashbook' ? sort : null });
  const pageQuery = query({
    ...filters,
    sort: tab === 'ledger' || tab === 'cashbook' ? sort : null,
    before: pager.cursor.at(-1),
    limit: pager.size,
  });
  // Every saved file says so, and a failed export says why instead of writing an error page.
  const saveReport = async () => {
    setFileError('');
    setSavedFile(null);
    try {
      setSavedFile(await download.run('report', `/api/report-export/${tab}` + exportQuery));
    } catch (e) {
      setFileError(message(e));
    }
  };
  const path = `/api/reports/${tab}`;
  // A contract statement and a machine's logbook are one contract's and one machine's: they need a
  // single project, and in the merged view the picker above the sheet asks for one.
  const ready = (merged || !!project) && (tab === 'finance' || tab === 'cashbook' || !!contract);
  const r = useRemote<Row>(ready ? path + pageQuery : null, 0, tab !== 'finance');
  // One page read per arrival on a forward jump: the next page's cursor is only known once this
  // page has answered, so the target is kept and the effect below walks to it.
  useEffect(() => {
    if (pager.target === null) return;
    const at = pager.cursor.length - 1;
    if (at === pager.target) return pager.setTarget(null);
    if (at > pager.target) {
      pager.setCursor((a) => a.slice(0, pager.target! + 1));
      return pager.setTarget(null);
    }
    if (!r.data || r.data.next == null) return pager.setTarget(null);
    pager.setCursor((a) => [...a, r.data!.next as string]);
  }, [pager.target, pager.cursor.length, r.data]);
  const jumpTo = (wanted: number, direction: 'back' | 'forward') => {
    if (direction === 'back') {
      pager.setCursor((a) => a.slice(0, wanted + 1));
      pager.setTarget(null);
      return;
    }
    pager.setTarget(wanted);
  };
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
                  <Select
                    label={t('records.sort')}
                    value={sort}
                    onChange={setSort}
                    align="end"
                    options={[
                      ['date_asc', t('records.sortDateAsc')],
                      ['date_desc', t('records.sortDateDesc')],
                    ]}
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
                    target="contracts"
                    project={typeof project === 'number' ? project : null}
                    label={t('ops.contract')}
                    value={contract}
                    onChange={setContract}
                  />
                  <Select
                    label={t('records.sort')}
                    value={sort}
                    onChange={setSort}
                    align="end"
                    options={[
                      ['date_asc', t('records.sortDateAsc')],
                      ['date_desc', t('records.sortDateDesc')],
                      ['amount_asc', t('records.sortAmountAsc')],
                      ['amount_desc', t('records.sortAmountDesc')],
                    ]}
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
                {(from || to) && (
                  <p className="help">
                    <CalendarDays size={15} /> {t('ops.range')} {dateNode(from)} — {dateNode(to)}
                  </p>
                )}
                {r.data.truncated && <p className="help">{t('ops.rowsLimit')}</p>}
                {tab === 'finance' ? (
                  <Finance data={r.data as Overview} />
                ) : tab === 'ledger' ? (
                  <Ledger data={r.data} />
                ) : (
                  <CashBook data={r.data} />
                )}
              </article>
            )
          )}
          {ready && r.data && (tab === 'ledger' || tab === 'cashbook') && (
            <div className="panel listing">
              <Pager
                page={pager.cursor.length - 1}
                count={
                  tab === 'ledger'
                    ? ((r.data.rows ?? []) as Row[]).length
                    : ((r.data.days ?? []) as Row[]).reduce(
                        (sum, d) => sum + ((d.rows ?? []) as Row[]).length,
                        0,
                      )
                }
                total={typeof r.data.total === 'number' ? r.data.total : undefined}
                size={pager.size}
                onSize={pager.changeSize}
                busy={r.loading}
                onFirst={() => pager.setCursor([null])}
                hasMore={!!r.data.next}
                previous={() => pager.setCursor((a) => a.slice(0, -1))}
                next={() => pager.setCursor((a) => [...a, r.data!.next ?? null])}
                onGoTo={jumpTo}
              />
            </div>
          )}
        </>
      )}
    </main>
  );
}
