import { useEffect, useState } from 'react';
import { Check, Landmark, Pencil, Plus, Trash2 } from 'lucide-react';
import { canWrite } from '../shared/catalog';
import { formatRate, inverseRateText, parseRate } from '../shared/rates';
import { digits, formatFixed } from '../shared/values';
import { api, message, query, useRemote, type Row, type Scope, type Session } from './api';
import { useI18n } from './i18n';
import { DatePicker } from './datepicker';
import {
  DateNode,
  Dialog,
  Empty,
  ErrorBox,
  FormField,
  Loading,
  Lookup,
  NoProject,
  PageTitle,
  Select,
} from './ui';

/**
 * «نرخ روز» — the daily dollar rate a funder, or the office itself, declares.
 *
 * The page is a short ledger of one number per day. A supervisor (ناظر) bound to a funder records
 * *that* funder's rate — the one figure the office was missing: the rate the money really came at —
 * and a manager records any funder's rate or the project's own general figure. Nothing on this page
 * moves money: the rate a document was written at is still the one saved on that document, and the
 * receipts form reads today's rate from here only as a suggestion beside its own box.
 */
export function RatesPage({ project, session }: { project: Scope; session: Session }) {
  const { t, tt } = useI18n();
  const picked = typeof project === 'number' ? project : null;
  const writer = canWrite(session.user?.role ?? 'viewer');

  const [funderId, setFunderId] = useState('');
  const [funderLabel, setFunderLabel] = useState('');
  // The form: the day, the figure and a note. `editing` is the row being corrected, if any.
  const [editing, setEditing] = useState<Row | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [onDate, setOnDate] = useState('');
  const [rate, setRate] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [rev, setRev] = useState(0);
  const [removing, setRemoving] = useState<Row | null>(null);

  const list = useRemote<{
    today: string;
    bound_funder: number | null;
    can_write: boolean;
    rates: Row[];
    current: Row | null;
  }>(
    picked !== null ? '/api/rates' + query({ project: picked, sarafi_id: funderId || undefined }) : null,
    rev,
  );

  // A supervisor bound to one funder is shown that funder's own book without choosing it: the
  // page opens on their rate rather than on an empty selection that says nothing.
  useEffect(() => {
    const bound = list.data?.bound_funder;
    if (!writer && bound != null && !funderId) setFunderId(String(bound));
  }, [list.data, writer, funderId]);

  const mayWrite = Boolean(list.data?.can_write);
  const current = list.data?.current ?? null;
  const today = list.data?.today ?? '';
  const rows = list.data?.rates ?? [];

  const reset = () => {
    setEditing(null);
    setOnDate('');
    setRate('');
    setNote('');
    setError('');
  };
  const openNew = () => {
    reset();
    setOnDate(today);
    setFormOpen(true);
  };
  const openEdit = (row: Row) => {
    setEditing(row);
    setOnDate(String(row.rate_date ?? '').slice(0, 10));
    setRate(formatRate(BigInt(String(row.rate_value ?? 0))) || String(row.rate ?? ''));
    setNote(String(row.note ?? ''));
    setError('');
    setFormOpen(true);
  };
  const closeForm = () => {
    setFormOpen(false);
    reset();
  };

  const save = async () => {
    if (picked === null) return;
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const body = {
        data: {
          rate_date: onDate || today,
          rate,
          note,
          sarafi_id: funderId || undefined,
        },
        version: editing ? editing.version : undefined,
      };
      await api<Row>(editing ? `/api/rates/${editing.id}` : '/api/rates', editing ? 'PATCH' : 'POST', body);
      setSaved(t('rates.saved'));
      setFormOpen(false);
      reset();
      setRev((v) => v + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (row: Row) => {
    if (picked === null) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/rates/${row.id}` + query({ project: picked }), 'DELETE');
      setRemoving(null);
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
        <PageTitle title={t('rates.title')} detail={t('rates.hint')} />
        <NoProject />
      </main>
    );

  const parsed = parseRate(rate);

  return (
    <main className="page">
      <PageTitle
        overline={t('nav.group.money')}
        title={t('rates.title')}
        detail={t('rates.hint')}
        actions={
          mayWrite ? (
            <button className="btn primary" type="button" onClick={openNew}>
              <Plus size={18} /> {t('rates.add')}
            </button>
          ) : undefined
        }
      />

      <div className="page-stack">
        {error && <ErrorBox text={error} />}
        {saved && (
          <p className="feedback success" role="status">
            <Check size={16} /> {saved}
          </p>
        )}

        {/* The rate that stands today: the one figure the whole page answers. */}
        <section className="panel pad rate-today">
          <div className="section-head">
            <div>
              <h2>{t('rates.today')}</h2>
              <p>{current ? t('rates.todayFrom').replace('{date}', current.rate_date) : t('rates.none')}</p>
            </div>
            <div className="row-actions">
              {writer && (
                <Lookup
                  target="sarafi"
                  project={picked}
                  label={t('rates.funder')}
                  value={funderId}
                  initial={funderLabel}
                  onChange={(v) => {
                    setFunderId(v);
                    setFunderLabel('');
                  }}
                />
              )}
            </div>
          </div>
          {current ? (
            <dl className="detail-grid">
              <div>
                <dt>{t('rates.oneDollar')}</dt>
                <dd>
                  <strong className="rate-figure" dir="ltr">
                    {current.rate}
                  </strong>{' '}
                  {tt('افغانی')}
                </dd>
              </div>
              <div>
                <dt>{t('rates.inverse')}</dt>
                <dd dir="ltr">
                  1 {tt('افغانی')} = {inverseRateText(BigInt(String(current.rate_value ?? 0)))} $
                </dd>
              </div>
              <div>
                <dt>{t('rates.date')}</dt>
                <dd>
                  <DateNode date={current.rate_date} />
                </dd>
              </div>
              <div>
                <dt>{t('rates.source')}</dt>
                <dd>{current.source === 'funder' ? t('rates.fromFunder') : t('rates.fromGeneral')}</dd>
              </div>
            </dl>
          ) : (
            <Empty description={t('rates.noneHint')} />
          )}
        </section>

        {formOpen && mayWrite && (
          <section className="panel pad">
            <div className="section-head">
              <div>
                <h2>{editing ? t('rates.edit') : t('rates.add')}</h2>
                <p>{t('rates.formHint')}</p>
              </div>
              <button className="btn compact" type="button" onClick={closeForm}>
                {t('common.close')}
              </button>
            </div>
            <div className="form-grid">
              <FormField>
                <DatePicker label={t('rates.date')} required value={onDate} onChange={setOnDate} />
              </FormField>
              <FormField label={t('rates.rate')} required hint={t('rates.rateHint')}>
                <input
                  dir="ltr"
                  inputMode="decimal"
                  aria-label={t('rates.rate')}
                  value={rate}
                  onChange={(e) => setRate(digits(e.target.value))}
                  placeholder="70.5000"
                />
              </FormField>
              {writer && (
                <FormField label={t('rates.funder')} hint={t('rates.funderHint')}>
                  <Select
                    label={t('rates.funder')}
                    value={funderId}
                    onChange={setFunderId}
                    options={[
                      ['', t('rates.general')],
                      ...(funderId
                        ? ([[funderId, funderLabel || `#${funderId}`]] as [string, string][])
                        : []),
                    ]}
                  />
                </FormField>
              )}
              <FormField label={t('rates.note')} wide>
                <input
                  aria-label={t('rates.note')}
                  value={note}
                  maxLength={400}
                  onChange={(e) => setNote(e.target.value)}
                />
              </FormField>
            </div>
            {parsed !== null && (
              <p className="help">
                {t('rates.preview')} 1 $ = <bdi>{formatFixed(parsed, 4)}</bdi> {tt('افغانی')}
              </p>
            )}
            <div className="settle-actions">
              <button
                className="btn primary"
                type="button"
                onClick={() => void save()}
                disabled={busy || parsed === null || !onDate}
              >
                <Check size={17} /> {busy ? t('common.saving') : t('rates.save')}
              </button>
              <button className="btn" type="button" onClick={closeForm}>
                {t('common.cancel')}
              </button>
            </div>
          </section>
        )}

        <section className="panel listing">
          <div className="tool-row">
            <div className="row-actions">
              <Landmark size={17} />
              <strong>{funderId ? funderLabel || `#${funderId}` : t('rates.general')}</strong>
            </div>
          </div>
          {list.loading && !list.data ? (
            <Loading />
          ) : list.error ? (
            <ErrorBox text={list.error} onRetry={() => setRev((v) => v + 1)} />
          ) : !rows.length ? (
            <Empty description={t('rates.noneHint')} />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('rates.date')}</th>
                    <th>{t('rates.rate')}</th>
                    <th>{t('rates.inverse')}</th>
                    <th>{t('rates.note')}</th>
                    <th>{t('rates.by')}</th>
                    {mayWrite && <th>{tt('عملیات')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={String(r.id)}>
                      <td>
                        <DateNode date={r.rate_date} />
                      </td>
                      <td dir="ltr">
                        <strong>{String(r.rate ?? '')}</strong>
                      </td>
                      <td dir="ltr">{inverseRateText(BigInt(String(r.rate_value ?? 0)))} $</td>
                      <td>{String(r.note ?? '—')}</td>
                      <td>{String(r.created_by_name ?? '—')}</td>
                      {mayWrite && (
                        <td>
                          <div className="row-actions">
                            <button
                              className="icon-btn"
                              type="button"
                              aria-label={t('rates.edit')}
                              title={t('rates.edit')}
                              onClick={() => openEdit(r)}
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              className="icon-btn danger"
                              type="button"
                              aria-label={t('rates.remove')}
                              title={t('rates.remove')}
                              onClick={() => setRemoving(r)}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {removing && (
        <Dialog title={t('rates.remove')} hint={t('rates.removeConfirm')} onClose={() => setRemoving(null)}>
          <div className="dialog-body">
            <p>
              <DateNode date={removing.rate_date} /> — <bdi dir="ltr">{String(removing.rate ?? '')}</bdi>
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
              <Trash2 size={16} /> {t('rates.remove')}
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
