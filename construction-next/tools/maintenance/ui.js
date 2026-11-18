import { byId, element, fa, notify, request } from './client.js';
import { mountPrefs } from './kit.js';
import { ts } from './i18n.js';

mountPrefs(byId('prefs'));

let busy = false;
const actions = byId('operation'),
  path = byId('target-path');
const inspect = byId('inspect'),
  execute = byId('execute'),
  servicePath = byId('service-path'),
  serviceControls = ['check-service', 'stop-service', 'stop-force', 'release-locks', 'reset-license'].map(
    byId,
  );
const visibleCounts = {
  users: 'کاربر',
  projects: 'پروژه',
  receipts: 'رسید',
  expenses: 'مصرف',
  files: 'ضمیمه',
  activity: 'فعالیت',
};
const descriptions = {
  'create-demo':
    'دموی تازه در مسیر ثابت با دادهٔ ساختگی و حساب آزمایشی ساخته می‌شود. اگر پوشهٔ دمو وجود داشته باشد، رد می‌شود؛ برای ساخت دوباره «نصب دوبارهٔ دادهٔ نمونه» را بزنید.',
  'reset-office':
    'همهٔ رکوردهای دفتر، کاربران، ضمیمه‌ها، تنظیمات شرکت و تاریخچه پس از پشتیبان و بازیابی آزمایشی پاک می‌شوند. فقط ساختار و تنظیمات پایه می‌ماند.',
  'install-demo':
    'این کار فقط دیتابیس ثابت دمو را از نو با دادهٔ ساختگی می‌سازد. تغییرات قبلی دمو پاک می‌شوند؛ اگر دمو موجود باشد، نخست پشتیبان تأیید می‌شود.',
  'remove-demo':
    'همهٔ داده‌ها و تغییرات دمو حذف می‌شوند. حساب ورود آزمایشی و تنظیمات پایه می‌مانند تا دمو دوباره خودکار نمونه‌گذاری نشود.',
};
function showResult(output) {
  const counts = output.current.counts;
  byId('result-count').textContent =
    `پس از عملیات: ${fa.format(BigInt(counts.projects))} پروژه، ${fa.format(BigInt(counts.users))} کاربر، ${fa.format(BigInt(counts.files))} ضمیمه.`;
  byId('result-backup').hidden = !output.backup;
  if (output.backup) {
    byId('archive').textContent = output.backup.path;
    byId('sha').textContent = output.backup.sha256;
  }
  byId('result').hidden = false;
}
async function locate() {
  const state = await request(`databases?office=${encodeURIComponent(path.value.trim())}`);
  const describe = (entry) =>
    entry.summary
      ? `${entry.summary.name} · ${fa.format(BigInt(entry.summary.counts.projects))} پروژه · ${fa.format(BigInt(entry.summary.counts.users))} کاربر${entry.summary.samples ? ' · با نمونه' : ''}`
      : entry.note || 'دیتابیس شناسایی‌شده نیست';
  byId('office-db').textContent = state.office.path;
  byId('office-label').textContent = state.installed
    ? 'دیتابیس برنامهٔ نصب‌شده (پیش‌فرض)'
    : state.source === 'custom'
      ? 'دیتابیس سفارشی'
      : 'دیتابیس توسعه (start:embedded)';
  byId('office-state').textContent = state.office.exists
    ? `موجود — ${describe(state.office)}`
    : describe(state.office);
  byId('office-license').textContent = state.licenseDir
    ? `پوشهٔ وضعیت مجوز: ${state.licenseDir}`
    : 'پوشهٔ مجوز: برای این مسیر پیدا نشد.';
  byId('demo-db').textContent = state.demo.path;
  byId('demo-state').textContent = state.demo.exists
    ? `موجود — ${describe(state.demo)}`
    : describe(state.demo);
}
function clear() {
  byId('preview').hidden = true;
  byId('placeholder').hidden = false;
  byId('execute-form').reset();
}
function update() {
  clear();
  const office = actions.value === 'reset-office';
  byId('path-field').hidden = !office;
  path.required = office;
  byId('local-tip').hidden = !office || !byId('local-tip').textContent;
  inspect.disabled = busy || !actions.value;
  inspect.textContent = actions.value === 'create-demo' ? 'ساخت دمو از صفر' : 'بررسی هدف';
}
async function run(fn, label) {
  if (busy) return;
  busy = true;
  for (const el of [actions, path, inspect, execute, byId('code'), byId('reviewed')]) el.disabled = true;
  servicePath.disabled = true;
  notify(label, 'progress');
  try {
    await fn();
  } catch (e) {
    notify(e.message || 'عملیات انجام نشد.', 'error');
  } finally {
    busy = false;
    for (const el of [actions, path, execute, byId('code'), byId('reviewed')]) el.disabled = false;
    for (const el of serviceControls) el.disabled = false;
    servicePath.disabled = false;
    inspect.disabled = !actions.value;
  }
}
actions.addEventListener('change', update);
path.addEventListener('input', () => {
  clear();
  servicePath.value = path.value;
});
byId('inspect-form').addEventListener('submit', (e) => {
  e.preventDefault();
  clear();
  byId('result').hidden = true;
  void run(async () => {
    if (actions.value === 'create-demo') {
      if (!window.confirm('دموی تازه با دادهٔ ساختگی در مسیر ثابت ساخته شود؟')) return;
      const made = await request('create-demo', 'POST', {});
      notify(ts('دمو ساخته و ثبت شد. با npm run preview:demo باز می‌شود.'));
      showResult(made);
      await locate();
      return;
    }
    const state = await request('inspect', 'POST', { operation: actions.value, path: path.value });
    byId('resolved').textContent = state.path;
    byId('company').textContent = state.current?.name || 'دیتابیس دمو هنوز ساخته نشده است.';
    byId('counts').replaceChildren(
      ...Object.entries(visibleCounts).map(([key, label]) => {
        const item = element('div');
        item.append(
          element('dt', label),
          element('dd', fa.format(BigInt(state.current?.counts[key] || 0))),
        );
        return item;
      }),
    );
    byId('warning').textContent = descriptions[state.operation];
    byId('confirmation').textContent = state.code;
    byId('preview').hidden = false;
    byId('placeholder').hidden = true;
    notify(ts('هدف تأیید اولیه شد. پیش‌نمایش تا پنج دقیقه معتبر است.'));
  }, 'در حال بررسی مسیر و دیتابیس…');
});
byId('execute-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const payload = { code: byId('code').value, reviewed: byId('reviewed').checked };
  if (payload.code !== byId('confirmation').textContent) {
    notify(ts('عبارت تأیید دقیقاً مطابق نوشته نیست.'), 'error');
    return;
  }
  void run(async () => {
    try {
      const output = await request('execute', 'POST', payload);
      showResult(output);
      notify(ts('عملیات موفق شد. حالا می‌توانید بنیاد را روی همان مسیر باز کنید.'));
    } finally {
      clear();
      await locate();
    }
  }, 'در حال پشتیبان‌گیری، بازیابی آزمایشی و اجرای عملیات… این پنجره را نبندید.');
});
update();
void request('status')
  .then((state) => {
    byId('demo-path').textContent = state.demoPath;
    byId('backup-dir').textContent = state.backupDir;
    byId('publisher-file').textContent = state.publisher?.fingerprint
      ? `${state.publisher.file} · ${state.publisher.fingerprint}`
      : `${state.publisher?.file ?? 'publisher.pem'} · موجود نیست`;
    if (state.localPath)
      byId('local-tip').textContent = state.installed?.found
        ? `برنامهٔ نصب‌شده پیدا شد: ${state.localPath} — همین مسیر به‌طور پیش‌فرض استفاده می‌شود.`
        : state.installed?.path
          ? `برنامهٔ نصب‌شده در ${state.installed.path} هنوز دیتابیس ندارد؛ یک بار بنیاد را باز کنید یا مسیر را دستی بدهید.`
          : `مسیر معمول نصب محلی: ${state.localPath}`;
    path.value = state.localPath || path.value;
    servicePath.value = path.value;
    update();
    return locate().catch((e) => notify(e.message, 'error'));
  })
  .catch((e) => notify(e.message, 'error'));
byId('locate').addEventListener('click', () => void run(() => locate(), 'در حال بررسی دو دیتابیس…'));

// The office path is entered once; the service panel falls back to it instead of asking again.
const officePath = () => servicePath.value.trim() || path.value.trim();
const serviceState = async () => {
  const office = officePath();
  if (!office) {
    byId('service-state').textContent = 'مسیر دیتابیس دفتر را وارد کنید.';
    return notify(ts('اول مسیر دیتابیس دفتر را وارد کنید.'), 'error');
  }
  const state = await request(`service?office=${encodeURIComponent(office)}`);
  const line = (entry, label) =>
    !entry
      ? `${label}: قفل فعالی نیست (سرویس بسته است).`
      : entry.owner.alive
        ? `${label}: باز است — PID ${entry.owner.pid}`
        : `${label}: قفل باقی‌مانده از PID ${entry.owner.pid ?? '؟'} که دیگر اجرا نمی‌شود.`;
  byId('service-state').textContent = [
    state.installed ? 'برنامهٔ نصب‌شده (LOCALAPPDATA)' : 'دیتابیس انتخاب‌شده',
    line(state.office, 'دیتابیس'),
    ...(state.license === null ? [] : [line(state.license, 'مجوز')]),
  ].join('\n');
  byId('service-pid').textContent = state.licenseDir ? `پوشهٔ وضعیت مجوز: ${state.licenseDir}` : '';
};
byId('check-service').addEventListener(
  'click',
  () =>
    void run(async () => {
      await serviceState();
      notify(ts('وضعیت خوانده شد.'));
    }, 'در حال بررسی قفل‌ها…'),
);
const stopService = (force) =>
  void run(async () => {
    const office = officePath();
    if (!office) throw new Error('اول مسیر دیتابیس دفتر را وارد کنید.');
    if (
      !window.confirm(
        force
          ? 'سرویس محلی به‌زور متوقف شود؟ فقط وقتی پنجرهٔ بنیاد بسته نشده و پاسخ نمی‌دهد این کار را بکنید.'
          : 'سرویس محلی بنیاد متوقف شود؟ پنجرهٔ باز برنامه بسته می‌شود. هیچ داده‌ای پاک نمی‌شود.',
      )
    )
      return;
    const result = await request('stop-service', 'POST', { path: office, force });
    notify(result.message, result.stopped || result.supported === false ? 'ok' : 'error');
    await serviceState();
  }, 'در حال توقف سرویس محلی…');
byId('stop-service').addEventListener('click', () => stopService(false));
byId('stop-force').addEventListener('click', () => stopService(true));
byId('release-locks').addEventListener(
  'click',
  () =>
    void run(async () => {
      const office = officePath();
      if (!office) throw new Error('اول مسیر دیتابیس دفتر را وارد کنید.');
      const result = await request('release-locks', 'POST', { path: office });
      notify(
        result.cleared.length
          ? `قفل(های) باقی‌مانده آزاد شد: ${result.cleared.join(' , ')}`
          : result.kept.length
            ? `قفل مال پروسهٔ در حال اجراست و آزاد نشد: ${result.kept.join(' , ')}`
            : 'قفل باقی‌مانده‌ای پیدا نشد.',
        result.kept.length ? 'error' : 'ok',
      );
      await serviceState();
    }, 'در حال بررسی قفل‌ها…'),
);

byId('reset-license').addEventListener(
  'click',
  () =>
    void run(async () => {
      const office = officePath();
      if (!office) throw new Error('اول مسیر دیتابیس دفتر را وارد کنید.');
      if (
        !window.confirm(
          'وضعیت مجوز بایگانی و بازنشانی شود؟ بعد از آن باید فایل مجوز را دوباره وارد کنید. دادهٔ دفتر پاک نمی‌شود.',
        )
      )
        return;
      const result = await request('reset-license', 'POST', { path: office, confirm: true });
      notify(result.message, 'ok');
    }, 'در حال بایگانی وضعیت مجوز…'),
);
