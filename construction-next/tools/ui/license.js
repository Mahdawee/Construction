import { byId, button, element, fa, notify, request } from './client.js';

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
function loadForm(data, focus = false) {
  edit = data;
  form.reset();
  byId('editor-title').textContent = data ? 'ویرایش مجوز' : 'مجوز تازه';
  byId('label').value = data?.label || '';
  byId('machine').value = data?.machineKey || '';
  byId('valid').value = dateInput(data?.validThrough ?? now() + 30 * 86400);
  byId('online').checked = !!data?.online;
  byId('revoked').checked = !!data?.revoked;
  byId('revoked-field').hidden = !data;
  if (focus) byId('label').focus();
}
function display() {
  const term = byId('search').value.trim().toLowerCase();
  const filtered = records.filter(
    (x) => x.label.toLowerCase().includes(term) || x.machineKey.toLowerCase().includes(term),
  );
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
        const prefix = element('code', r.machineKey.slice(0, 14) + '…');
        prefix.dir = 'ltr';
        prefix.title = r.machineKey;
        customer.append(element('strong', r.label), prefix);
        const available = !r.revoked && r.validThrough > now();
        status.append(
          element(
            'span',
            r.revoked ? 'لغو' : available ? 'معتبر' : 'پایان‌یافته',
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
              notify('فایل امضاشده دریافت شد. آن را فقط به مسئول همان نصب بفرستید.');
            }),
          'primary-soft',
        );
        downloadButton.disabled = !available;
        const rowActions = element('div', undefined, 'actions slim');
        rowActions.append(editButton, downloadButton);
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
  byId('repeat-block').hidden = configured;
  byId('repeat').required = !configured;
  byId('passphrase').autocomplete = configured ? 'current-password' : 'new-password';
  byId('unlock-title').textContent = configured ? 'دفتر قفل است' : 'ساخت دفتر امضا';
  byId('unlock-action').textContent = configured ? 'باز کردن دفتر' : 'ایجاد دفتر امضا';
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
      notify('فقط کلید عمومی برای نصب مشتری دریافت شد.');
    }),
);
byId('publisher-pem').addEventListener(
  'click',
  () =>
    void run(async () => {
      await request('publisher', 'GET', undefined, true);
      notify(
        'فایل publisher.pem دریافت شد. آن را در construction-next/publisher.pem بگذارید تا ساخت نصب‌کننده بدون متغیر محیطی کار کند.',
      );
    }),
);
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
    notify(
      revoked
        ? 'لغو در دفتر ثبت شد. نصب قطع از شبکه تا پایان فایل قبلی می‌تواند فعال بماند.'
        : 'مجوز ذخیره شد. از ردیف مجوز، «فایل مجوز» را دریافت کنید.',
    );
  });
});
loadForm(undefined);
void run(status);
