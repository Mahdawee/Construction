import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The installed Windows app has three failures that are invisible to a compiler and to the test
// suite: the taskbar icon, the second launch, and the port the window's settings are keyed to.
// Each one was fixed once in Rust or TypeScript; these tests read the source that carries the fix
// so none of them can quietly come back:
//
//  1. The window icon. `tauri-build` embeds `icons/icon.ico` as resource 32512. `LoadImageW` only
//     returns *this programme's* icon when it is given this process's module handle — a NULL
//     instance asks for the predefined system icon `IDI_APPLICATION`, which is why the taskbar
//     showed the generic blank icon while the shortcut showed the mark. And the taskbar reads
//     `ICON_BIG`, which Tauri's own set-icon call never sets.
//  2. The second launch. The local installer keeps one database folder; a second copy cannot open
//     it. A named Windows mutex answers before the database is touched and says «از قبل باز است»
//     instead of letting the clerk see a crash report.
//  3. The port. The interface stores language, calendar, theme and density in localStorage, which
//     is scoped to the origin (scheme + host + port). Falling back to a random port when the
//     preferred one is taken makes every launch look like a fresh machine.

const root = fileURLToPath(new URL('../', import.meta.url));
const text = (relative: string) => readFile(join(root, relative), 'utf8');

test('the window gets this executable’s own icon at both taskbar sizes', async () => {
  const rust = await text('src-tauri/src/lib.rs');
  // The icon lives in the executable's own resources, so the module handle must be the running
  // process's — never NULL, which is the predefined stock Windows icon.
  assert.match(rust, /fn set_icon\(/, 'the window icon setter is gone');
  assert.match(
    rust,
    /GetModuleHandleW\(\s*std::ptr::null\(\)\s*\)/,
    'the icon loader must ask for this process’s own module (GetModuleHandleW(NULL))',
  );
  assert.match(
    rust,
    /LoadImageW\(\s*module\s*,/,
    'LoadImageW must be given the module handle, not NULL (NULL loads the stock IDI_APPLICATION)',
  );
  assert.ok(
    !/LoadImageW\(\s*std::ptr::null_mut\(\)\s*,\s*name\s*,\s*IMAGE_ICON/.test(rust),
    'LoadImageW with a NULL instance loads the predefined system icon, not the app’s mark',
  );
  // 32512 is the resource id `tauri-build` writes (`WINDOWS_APP_ICON_RESOURCE_ID`).
  assert.match(rust, /32512/, 'the icon resource id must be the one tauri-build writes');
  // Both slots: the taskbar/Alt-Tab big one and the title-bar small one.
  assert.match(rust, /ICON_BIG/);
  assert.match(rust, /ICON_SMALL/);
  assert.match(rust, /WM_SETICON/);
  // `tauri.conf.json` names the .ico the resource compiler reads.
  const config = JSON.parse(await text('src-tauri/tauri.conf.json')) as {
    bundle: { icon: string[] };
  };
  assert.ok(
    config.bundle.icon.some((i) => i.endsWith('.ico')),
    'the bundle needs the .ico that tauri-build compiles into the executable',
  );
});

test('a second launch says «already open» instead of failing on the database lock', async () => {
  const rust = await text('src-tauri/src/lib.rs');
  const launcher = await text('src-tauri/src/standalone.rs');
  assert.match(rust, /standalone::already_running\(\)/, 'the launch path must check the instance');
  assert.match(
    launcher,
    /CreateMutexW/,
    'the single-instance guard must use a Windows mutex (not a hand-written file lock)',
  );
  assert.match(launcher, /ERROR_ALREADY_EXISTS/, 'the guard must read GetLastError for 183');
  assert.match(launcher, /Local\\\\Bonyaad/, 'the mutex must be per session, not global');
  // The message the clerk sees names the app and says what to do.
  assert.match(rust, /از قبل باز است/, 'the already-open note must be in Persian');
  // The node server keeps a Persian sentence too when the port is taken.
  const server = await text('server/standalone.ts');
  assert.match(server, /پورت \$\{preferred\} در دسترس نیست/, 'a busy port must explain itself');
});

test('the launch never silently moves to a different port', async () => {
  const server = await text('server/standalone.ts');
  assert.match(server, /PREFERRED_PORT/, 'the stable port must stay');
  // The old fallback (`port: 0`) gave every such launch a new origin and emptied localStorage.
  assert.ok(
    !/app\.listen\(\{\s*host:\s*'127\.0\.0\.1',\s*port:\s*0\s*\}\)/.test(server),
    'a random fallback port makes the app look like a brand-new machine',
  );
  assert.match(server, /EADDRINUSE/, 'the busy-port branch must be handled explicitly');
});

test('the database lock speaks Persian and names its holder', async () => {
  const db = await text('server/db.ts');
  assert.match(db, /دفتر برنامه باز است/, 'the lock message must be readable to the office');
  assert.match(db, /PID \$\{cleared\.owner\.pid\}/, 'the lock message must name the holding process');
  assert.match(
    db,
    /Embedded database is locked/,
    'the English sentence stays for the log and for `backend-error.log`',
  );
});

test('releasing an already-released lock is a no-op, not ENOENT', async () => {
  const { mkdtemp, stat } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { privateLock } = await import('../server/private-files');
  const dir = await mkdtemp(join(tmpdir(), 'bonyaad-unlock-'));
  const path = join(dir, 'runtime.lock');
  const release = await privateLock(path, { recoverStale: true });
  await release();
  // The lock file is gone; the second shutdown path (`gate.close()` after `app.close()`) must not
  // turn a clear «پورت … در دسترس نیست» or «دفتر برنامه باز است» into `ENOENT: unlink …`.
  await assert.doesNotReject(release(), 'releasing an already-released lock must not throw');
  await assert.rejects(stat(path), 'the lock file really is gone');
});
