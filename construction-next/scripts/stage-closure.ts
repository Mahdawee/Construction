import { readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

// The installed app runs `server/standalone.ts` with tsx, so every file it imports must be inside
// the staged `standalone/` folder. A hand-written list silently broke the installer once
// (publisher-pem.ts was missing and the window never opened), so the list is computed instead.

/** Runtime assets that are not reached through an `import` statement. */
export const STAGE_EXTRAS = ['dist', 'server/migrations'];

/**
 * The Android app's embedded setup page (`tauri.android.conf.json` names this folder as
 * `frontendDist`). The window stays on it until the clerk has entered the office's server address;
 * because `tauri build` embeds the whole folder, the page and every asset it links (`style`,
 * `script src`, `img`, and the Vazirmatn font) must be in it — a missing font would be a silent
 * fallback, a missing file a broken setup screen.
 */
export const ANDROID_PAGE = 'src-tauri/mobile-static';

function referencedAssets(html: string): string[] {
  const found = new Set<string>();
  for (const match of html.matchAll(/(?:src|href)="([^"#?:]+)"/g)) found.add(match[1]);
  // `url('vazirmatn-arabic.woff2')` inside the style block: the same folder's font, relative to the
  // page, is what Tauri serves it from.
  for (const match of html.matchAll(/url\(\s*['"]?([^'")#?:]+)['"]?\s*\)/g)) found.add(match[1]);
  return [...found].filter((name) => !/^[a-z]+:/i.test(name) && !name.startsWith('/'));
}

/** The setup page plus every file it references, as repo-relative POSIX paths. */
export async function mobilePageFiles(root: string): Promise<string[]> {
  const base = resolve(root);
  const page = 'index.html';
  const html = await readFile(join(base, ANDROID_PAGE, page), 'utf8');
  const files = [page, ...referencedAssets(html)];
  return files.sort().map((file) => `${ANDROID_PAGE}/${file}`);
}

const extensions = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '/index.ts', '/index.tsx'];

async function isFile(path: string) {
  try {
    await readFile(path);
    return true;
  } catch {
    return false;
  }
}

function specifiers(text: string) {
  const found: string[] = [];
  for (const match of text.matchAll(/(?:from\s*|import\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g))
    found.push(match[1]);
  return found;
}

const toPosix = (path: string) => path.split(sep).join('/');

/**
 * Every module reachable from `entry` plus the runtime extras, as repo-relative POSIX paths.
 * Throws on a relative import that cannot be resolved, so a broken bundle fails the build.
 */
export async function stageClosure(root: string, entry = 'server/standalone.ts') {
  const base = resolve(root);
  const seen = new Map<string, string>();
  const queue = [toPosix(entry)];
  const unresolved: { file: string; specifier: string }[] = [];
  while (queue.length) {
    const current = queue.pop()!;
    if (seen.has(current)) continue;
    seen.set(current, await readFile(join(base, current), 'utf8'));
    for (const specifier of specifiers(seen.get(current)!)) {
      const target = relative(base, resolve(base, dirname(current), specifier));
      let found: string | undefined;
      for (const extension of extensions) {
        if (await isFile(join(base, target + extension))) {
          found = toPosix(target + extension);
          break;
        }
      }
      if (!found) unresolved.push({ file: current, specifier });
      else if (!seen.has(found)) queue.push(found);
    }
  }
  if (unresolved.length)
    throw new Error(
      'Unresolved local imports in the desktop bundle: ' +
        unresolved.map((u) => `${u.file} → ${u.specifier}`).join('; '),
    );
  return [...new Set([...STAGE_EXTRAS, ...seen.keys()])].sort();
}
