import { byId, button, element, fa, notify, request } from './client.js';
import { mountPrefs } from './kit.js';
import { ts } from './i18n.js';

const kabuli = new Intl.DateTimeFormat('fa-AF-u-ca-persian', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kabul',
});
const dateInput = (s) => new Date((s + 4.5 * 3600) * 1000).toISOString().slice(0, 19);
const now = () => Math.floor(Date.now() / 1000);
let records = [],
  edit,
  configured,
  busy = false;
const form = byId('license-form');
mountPrefs(byId('prefs'));

/** Puts the signed licence in the handover box: text to copy, plus the file to download. */
function showHandover(text, meta) {
  byId('license-text').value = text;
  byId('handover-meta').textContent = meta;
  byId('handover').hidden = false;
  byId('copy-warning').hidden = true;
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify(ts('متن مجوز کاپی شد؛ آن را برای مسئول همان نصب بفرستید.'));
  } catch {
    const box = byId('license-text');
    box.focus();
    box.select();
    byId('copy-warning').hidden = false;
    notify(ts('کاپی خودکار ممکن نشد؛ متن انتخاب شد، با Ctrl+C کاپی کنید.'), 'error');
  }
}
function downloadTextFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = element('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
function loadForm(data, focus = false) {
  edit = data;
  display();
  form.reset();
  byId('editor-title').textContent = ts(data ? 'ویرایش مجوز' : 'مجوز تازه');
  byId('label').value = data?.label || '';
  byId('machine').value = data?.machineKey || '';
  byId('valid').value = dateInput(data?.validThrough ?? now() + 30 * 86400);
  byId('online').checked = !!data?.online;
  byId('revoked').checked = !!data?.revoked;
  byId('revoked-field').hidden = !data;
  if (focus) byId('label').focus();
}
/** Twenty-nine days from now: a lease ending inside this window is «نزدیک به پایان». */
const SOON = 30 * 86400;
function summarize(list) {
  const at = now();
  let valid = 0,
    soon = 0,
    revoked = 0;
  for (const r of list) {
    if (r.revoked) revoked += 1;
    else if (r.validThrough <= at) continue;
    else {
      valid += 1;
      if (r.validThrough - at <= SOON) soon += 1;
    }
  }
  byId('stat-total').textContent = fa.format(list.length);
  byId('stat-valid').textContent = fa.format(valid);
  byId('stat-soon').textContent = fa.format(soon);
  byId('stat-revoked').textContent = fa.format(revoked);
}
function display() {
  const term = byId('search').value.trim().toLowerCase();
  const filtered = records.filter(
    (x) => x.label.toLowerCase().includes(term) || x.machineKey.toLowerCase().includes(term),
  );
  summarize(records);
  byId('count').textContent = fa.format(filtered.length);
  byId('empty').hidden = !!filtered.length;
  byId('empty').textContent = term ? 'مجوزی مطابق جست‌وجو نیست.' : 'هنوز مجوزی ثبت نشده است.';
  byId('rows').replaceChildren(
    ...filtered
      .slice()
      .reverse()
      .map((r) => {
        const tr = element('tr'),
          customer = element('td'),
          status = element('td'),
          actions = element('td');
        if (edit && edit.id === r.id) tr.className = 'selected';
        const prefix = element('code', r.machineKey.slice(0, 14) + '…');
        prefix.dir = 'ltr';
        prefix.title = r.machineKey;
        customer.append(element('strong', r.label), prefix);
        const available = !r.revoked && r.validThrough > now();
        status.append(
          element(
            'span',
            ts(r.revoked ? 'لغو' : available ? 'معتبر' : 'پایان‌یافته'),
            `pill ${available ? 'active' : 'inactive'}`,
          ),
        );
        status.append(element('small', r.online ? 'آنلاین' : 'دستی'));
        const editButton = button('ویرایش', () => loadForm(r, true));
        editButton.setAttribute('aria-label', `ویرایش ${r.label}`);
        const downloadButton = button(
          'فایل مجوز',
          () =>
            void run(async () => {
              await request(`licenses/${r.id}/export`, 'POST', undefined, true);
              notify(ts('فایل امضاشده دریافت شد. آن را فقط به مسئول همان نصب بفرستید.'));
            }),
          'primary-soft',
        );
        downloadButton.disabled = !available;
        const textButton = button(
          'متن مجوز',
          () =>
            void run(async () => {
              const result = await request(`licenses/${r.id}/text`, 'POST', {});
              showHandover(
                result.text,
                `${result.label} · ${kabuli.format(new Date(result.validThrough * 1000))}`,
              );
              await copyText(result.text);
            }),
          'primary',
        );
        textButton.disabled = !available;
        const testButton = button(
          'آزمون',
          () =>
            void run(async () => {
              const result = await request(`licenses/${r.id}/test`, 'POST', {});
              notify(`امضا تأیید شد؛ اعتبار تا ${new Date(result.expiresAt * 1000).toISOString()}.`);
            }),
        );
        testButton.disabled = !available;
        const rowActions = element('div', undefined, 'actions slim');
        rowActions.append(editButton, textButton, downloadButton, testButton);
        actions.append(rowActions);
        tr.append(customer, element('td', kabuli.format(new Date(r.validThrough * 1000))), status, actions);
        return tr;
      }),
  );
}
async function refresh() {
  records = (await request('licenses')).records;
  if (edit) loadForm(records.find((x) => x.id === edit.id));
  display();
}
async function status() {
  const state = await request('status');
  configured = state.configured;
  byId('unlock-panel').hidden = state.unlocked;
  byId('workspace').hidden = !state.unlocked;
  byId('fingerprint').textContent = state.fingerprint || '';
  byId('dir-line').textContent = state.dir || '';
  byId('published-fp').textContent = state.publishedFingerprint || 'publisher.pem موجود نیست';
  byId('published-file').textContent = state.publisherFile || '';
  byId('publisher-warning').hidden =
    !state.unlocked || !state.publishedFingerprint || state.publishedFingerprint === state.fingerprint;
  byId('archive-summary').textContent = state.configured ? 'آرشیو شامل کلید رمزشده و دفتر مجوزهاست.' : '—';
  byId('repeat-block').hidden = configured;
  byId('repeat').required = !configured;
  byId('passphrase').autocomplete = configured ? 'current-password' : 'new-password';
  byId('unlock-title').textContent = ts(configured ? 'دفتر قفل است' : 'ساخت دفتر امضا');
  byId('unlock-action').textContent = ts(configured ? 'باز کردن دفتر' : 'ایجاد دفتر امضا');
  byId('unlock-hint').textContent = configured
    ? 'عبارت محافظ دفتر را وارد کنید.'
    : 'یک عبارت منحصربه‌فرد حداقل ۱۶ کاراکتری وارد کنید. این عبارت قابل بازیابی نیست.';
  if (state.unlocked) await refresh();
  else {
    records = [];
    loadForm(undefined);
    display();
  }
}
async function run(fn) {
  if (busy) return;
  busy = true;
  notify();
  try {
    await fn();
  } catch (e) {
    if (e.status === 423) await status().catch(() => {});
    notify(e.message || 'عملیات انجام نشد.', 'error');
  } finally {
    busy = false;
  }
}
byId('unlock-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void run(async () => {
    const pass = byId('passphrase'),
      repeat = byId('repeat');
    if (!configured && pass.value !== repeat.value) throw new Error('تکرار عبارت محافظ یکسان نیست.');
    try {
      await request('unlock', 'POST', { passphrase: pass.value, create: !configured });
    } finally {
      pass.value = '';
      repeat.value = '';
    }
    loadForm(undefined);
    await status();
  });
});
byId('lock').addEventListener(
  'click',
  () =>
    void run(async () => {
      await request('lock', 'POST');
      await status();
    }),
);
byId('public-key').addEventListener(
  'click',
  () =>
    void run(async () => {
      await request('public-key', 'GET', undefined, true);
      notify(ts('کلید عمومی (public.pem) دریافت شد؛ راز نیست و می‌توانید آن را با مشتری هم بفرستید.'));
    }),
);
byId('write-publisher').addEventListener(
  'click',
  () =>
    void run(async () => {
      let saved;
      try {
        saved = await request('publisher', 'POST', {});
      } catch (e) {
        if (e.status !== 409) throw e;
        if (!window.confirm(`${e.message}\n\npublisher.pem عوض شود؟`)) {
          notify(ts('publisher.pem تغییر نکرد.'), 'error');
          return;
        }
        saved = await request('publisher', 'POST', { replace: true });
      }
      notify(`publisher.pem در مخزن نوشته شد (${saved.fingerprint}).`);
      await status();
    }),
);
byId('test-publisher').addEventListener(
  'click',
  () =>
    void run(async () => {
      const rows = (await request('licenses')).records;
      const candidate = rows.find((r) => !r.revoked && r.validThrough > now());
      if (!candidate) throw new Error('برای آزمون، نخست یک مجوز معتبر ثبت کنید.');
      const result = await request(`licenses/${candidate.id}/test`, 'POST', {});
      notify(
        result.ok
          ? `آزمون موفق: امضای فایل با کلید ${result.verifiedAgainst} این نصب تأیید شد.`
          : `امضا سالم است، ولی ${result.note}`,
        result.ok ? 'ok' : 'error',
      );
    }),
);
byId('export-key').addEventListener(
  'click',
  () =>
    void run(async () => {
      await request('key/archive', 'GET', undefined, true);
      notify(ts('آرشیو کلید دریافت شد. آن و عبارت محافظ را جدا و در جای امن نگه دارید.'));
    }),
);
byId('choose-key').addEventListener('click', () => byId('key-file').click());
byId('key-file').addEventListener(
  'change',
  () =>
    void run(async () => {
      const file = byId('key-file').files?.[0];
      if (!file) return;
      const text = await file.text();
      const info = await request('key/inspect', 'POST', { text });
      byId('import-form').dataset.text = text;
      byId('import-fingerprint').textContent = info.fingerprint;
      byId('import-meta').textContent =
        `صادرشده ${info.exportedAt} · مجوزها ${info.counts.licenses} (${info.counts.active} معتبر، ${info.counts.revoked} لغو)`;
      byId('replace-field').hidden = !info.replacesExisting;
      byId('import-warning').hidden = !info.replacesExisting;
      byId('import-replace').checked = false;
      byId('import-form').hidden = false;
      byId('import-confirm').value = '';
      byId('import-pass').value = '';
    }),
);
byId('import-cancel').addEventListener('click', () => {
  byId('import-form').hidden = true;
  byId('key-file').value = '';
});
byId('import-form').addEventListener('submit', (event) => {
  event.preventDefault();
  void run(async () => {
    const result = await request('key/import', 'POST', {
      text: byId('import-form').dataset.text,
      fingerprint: byId('import-confirm').value.trim(),
      passphrase: byId('import-pass').value,
      replace: byId('import-replace').checked,
    });
    byId('import-form').hidden = true;
    byId('import-pass').value = '';
    byId('key-file').value = '';
    notify(`کلید بازیابی شد (${result.fingerprint})؛ ${fa.format(result.records)} مجوز در دفتر است.`);
    await status();
  });
});
byId('self-test').addEventListener('click', () => byId('test-publisher').click());
byId('refresh').addEventListener('click', () => void run(refresh));
byId('new').addEventListener('click', () => loadForm(undefined, true));
byId('search').addEventListener('input', display);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void run(async () => {
    const machineKey = byId('machine').value.trim().toUpperCase();
    if (!/^BNY1-[0-9A-F]{64}$/.test(machineKey))
      throw new Error('Machine Key را کامل و بدون تغییر از مشتری کاپی کنید.');
    const revoked = byId('revoked').checked;
    if (
      edit &&
      (revoked !== edit.revoked || machineKey !== edit.machineKey) &&
      !window.confirm('این تغییر بر دسترسی این مجوز اثر دارد. ذخیره شود؟')
    )
      return;
    const input = {
      label: byId('label').value,
      machineKey,
      revoked,
      online: byId('online').checked,
      validThrough: Math.floor(Date.parse(byId('valid').value + '+04:30') / 1000),
      revision: edit?.revision,
    };
    const saved = await request(edit ? `licenses/${edit.id}` : 'licenses', edit ? 'PATCH' : 'POST', input);
    edit = saved;
    await refresh();
    if (!revoked) {
      const result = await request(`licenses/${saved.id}/text`, 'POST', {});
      showHandover(result.text, `${result.label} · ${kabuli.format(new Date(result.validThrough * 1000))}`);
    } else {
      byId('handover').hidden = true;
    }
    notify(
      revoked
        ? 'لغو در دفتر ثبت شد. نصب قطع از شبکه تا پایان فایل قبلی می‌تواند فعال بماند.'
        : 'مجوز ذخیره شد؛ متن و فایل آن پایین فرم آماده است.',
    );
  });
});
// Quick renewals: the office's everyday leases are 30 days, 90 days and a year, so the three chips
// fill the date box instead of making the operator count months by hand.
for (const [id, days] of [
  ['extend-30', 30],
  ['extend-90', 90],
  ['extend-year', 365],
]) {
  byId(id).addEventListener('click', () => {
    byId('valid').value = dateInput(now() + days * 86400);
  });
}
byId('copy-text').addEventListener('click', () => void copyText(byId('license-text').value));
byId('download-text').addEventListener('click', () =>
  downloadTextFile(
    `bonyaad-${(edit?.id ?? 'license').replace(/[^\w-]/g, '')}.json`,
    byId('license-text').value,
  ),
);
byId('download-file').addEventListener('click', () => {
  if (!edit) return;
  void run(async () => {
    await request(`licenses/${edit.id}/export`, 'POST', undefined, true);
    notify(ts('فایل امضاشده دریافت شد. آن را فقط به مسئول همان نصب بفرستید.'));
  });
});
loadForm(undefined);
void run(status);
