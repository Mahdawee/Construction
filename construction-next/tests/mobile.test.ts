import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ANDROID_PAGE, mobilePageFiles } from '../scripts/stage-closure';

// The APK no longer carries a server address (`CONSTRUCTION_URL`). Instead it ships a small local
// page: on first launch the clerk enters the office's HTTPS address and the app remembers it. These
// tests hold the pieces of that path that can be checked without an Android toolchain:
//
// - the page exists and every asset it links is in the folder Tauri embeds,
// - `tauri.android.conf.json` names that folder as `frontendDist` (so the APK builds with no URL),
// - the Android workflow no longer refuses a run without `CONSTRUCTION_URL`,
// - the Rust shell exposes the two commands the page calls and keeps the navigation pinned.

const root = fileURLToPath(new URL('../', import.meta.url));
const text = async (relative: string) => readFile(join(root, relative), 'utf8');

test('the Android setup page and every asset it links exist where the app embeds them', async () => {
  const files = await mobilePageFiles(root);
  assert.ok(files.includes(`${ANDROID_PAGE}/index.html`));
  // The font is the one asset the page loads from its own folder; a missing woff2 would silently
  // fall back to Tahoma on the phone.
  assert.ok(
    files.some((file) => file.endsWith('.woff2')),
    `the setup page should link its bundled font: ${files.join(', ')}`,
  );
  for (const file of files) {
    assert.ok(existsSync(join(root, file)), `${file} is linked by the setup page but missing`);
    assert.ok(statSync(join(root, file)).size > 0, `${file} is empty`);
  }
});

test('the Android config names the bundled setup page, so the APK builds without a server URL', async () => {
  const config = JSON.parse(await text('src-tauri/tauri.android.conf.json')) as {
    build: { frontendDist: string };
    app: { windows: { label: string; url: string; create?: boolean }[] };
  };
  assert.equal(config.build.frontendDist, 'mobile-static');
  // The Rust window builder reads the one window's label («main») and url; both must line up with
  // `tauri.conf.json`, or the shell would look for a window that was never configured.
  const base = JSON.parse(await text('src-tauri/tauri.conf.json')) as {
    app: { windows: { label: string; url: string; create?: boolean }[] };
  };
  assert.equal(config.app.windows[0].label, base.app.windows[0].label);
  assert.equal(config.app.windows[0].url, base.app.windows[0].url);
  // A platform file's `windows` array REPLACES the base array (json_patch merge), so `create:false`
  // must be repeated here: without it Tauri would build its own window before the shell's window
  // builder claims the activity's webview.
  assert.equal(
    config.app.windows[0].create,
    false,
    'tauri.android.conf.json must keep create:false, like tauri.conf.json',
  );
  assert.equal(base.app.windows[0].create, false);
});

test('the setup page calls only the two Rust commands the shell registers', async () => {
  const page = await text(`${ANDROID_PAGE}/index.html`);
  const rust = await text('src-tauri/src/lib.rs');
  const commands = [...page.matchAll(/invoke\('([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(
    [...new Set(commands)].sort(),
    ['current_server_url', 'save_server_url'],
    'the page must call exactly the commands the shell registers',
  );
  for (const command of commands) {
    assert.match(rust, new RegExp(`fn ${command}\\b`), `${command} is missing from lib.rs`);
    assert.match(
      rust,
      new RegExp(`generate_handler!\\[[^\\]]*\\b${command}\\b`),
      `${command} is not registered in generate_handler!`,
    );
  }
  // No plugin command and no capability: the page talks to the shell's own commands only.
  assert.ok(!/plugin:/.test(page), 'the setup page must not call plugin commands');
});

test('the Android workflow builds with no CONSTRUCTION_URL and no server_url input', async () => {
  const workflow = await text('../.github/workflows/android.yml');
  assert.ok(!/server_url:\s*$/m.test(workflow), 'the server_url dispatch input should be gone');
  assert.ok(
    !/CONSTRUCTION_URL:\s*\$\{\{/.test(workflow),
    'the build must not read CONSTRUCTION_URL from a variable or secret any more',
  );
  assert.ok(!/"frontendDist":"\${{/.test(workflow), 'the build must not override frontendDist');
  assert.ok(
    /npx tauri android init --ci --skip-targets-install\s*$/m.test(workflow),
    'android init should run with no --config',
  );
  assert.ok(
    /npx tauri android build --apk --split-per-abi --target aarch64 --target x86_64 --ci\s*$/m.test(
      workflow,
    ),
    'android build should run with no --config',
  );
});

test('the phone keeps navigation pinned and only accepts an HTTPS root address', async () => {
  const module = await text('src-tauri/src/mobile_setup.rs');
  // The pin allows the setup page's origin and the saved server, nothing else.
  assert.match(module, /fn allows\(/);
  assert.match(module, /base\.origin\(\) == next\.origin\(\)/);
  // Validation: https only, root path only, no credentials, no query/fragment, a dotted host.
  assert.match(module, /url\.scheme\(\) != "https"/);
  assert.match(module, /url\.path\(\) != "\/"/);
  assert.match(module, /username\(\)/);
  assert.match(module, /url\.query\(\)/);
  assert.match(module, /host\.contains\('\.'\)/);
  // The saved address outlives the process: it is written to a file, not held in memory.
  assert.match(module, /fn store\(/);
  assert.match(module, /std::fs::write\(/);
  // The shell opens on the saved server, or on the bundled page when there is none.
  const shell = await text('src-tauri/src/lib.rs');
  assert.match(shell, /mobile_setup::start\(app\.handle\(\)\)/);
  assert.match(shell, /on_navigation\(move \|next\| mobile_setup::allows\(&phone_pin, next\)\)/);
});

test('the Android Gradle project can find the Tauri CLI as an npm script', async () => {
  // Tauri's generated Gradle project (buildSrc/.../BuildTask.kt) invokes the CLI for the Rust build
  // as `npm run -- tauri android android-studio-script ...`. Without a `tauri` script in
  // package.json that step dies with `npm error Missing script: "tauri"` after the whole Gradle
  // project has been generated and configured.
  const pkg = JSON.parse(await text('package.json')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts.tauri, 'tauri');
});
