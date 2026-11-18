let token = sessionStorage.getItem('bonyaad-tool-token');
if (/^#[A-Za-z0-9_-]{43}$/.test(location.hash)) {
  token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  sessionStorage.setItem('bonyaad-tool-token', token);
}
export const byId = (id) => document.getElementById(id);
export const fa = new Intl.NumberFormat('fa-AF');
export async function request(path, method = 'GET', data, download = false) {
  if (!token)
    throw new Error('این صفحه را با میانبر ابزار باز کنید؛ لینک نشست در پنجرهٔ اجرا نوشته شده است.');
  const res = await fetch(`/tool/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      'x-bonyaad-tool': token,
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok) {
    const values = await res.json().catch(() => ({}));
    const error = new Error(values.error || 'پاسخ ابزار معتبر نیست.');
    error.status = res.status;
    throw error;
  }
  if (!download) return res.json();
  const name = /filename="([^"\r\n]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1];
  const url = URL.createObjectURL(await res.blob());
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name || 'bonyaad-file';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export function notify(text = '', kind = 'ok') {
  const node = byId('notice');
  node.textContent = text;
  node.className = `message ${kind}`;
  node.hidden = !text;
}
export function element(tag, text, css) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (css) el.className = css;
  return el;
}
export function button(label, action, className = '') {
  const el = element('button', label, className);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}
