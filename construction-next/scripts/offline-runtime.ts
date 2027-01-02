import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

// Builds the `node_modules` of the installed app without npm and without a network: only the
// packages the standalone server really imports, at their resolved versions, are copied out of an
// existing `node_modules`. Everything else (vite, react, playwright, typescript, …) stays out.

/** The runtime imports of server/standalone.ts plus `tsx`, which node --import loads by name. */
export const RUNTIME_ROOTS = [
  'tsx',
  'fastify',
  '@fastify/cookie',
  '@fastify/rate-limit',
  '@fastify/static',
  '@electric-sql/pglite',
  'pg',
  'exceljs',
];

async function packageJson(dir: string) {
  try {
    return JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Resolves `name` the way `requestedBy` would, so nested copies and platform binaries follow. */
function resolvePackage(requestedBy: string, name: string): string | null {
  let dir = requestedBy;
  for (;;) {
    const root = basename(dir) === 'node_modules' ? dir : join(dir, 'node_modules');
    const candidate = join(root, ...name.split('/'));
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    const next = dirname(dir);
    if (next === dir) return null;
    dir = next;
  }
}

/** Skips packages built for another OS/CPU (esbuild, lightningcss, …) before copying them. */
function matchesThisHost(manifest: { os?: string[]; cpu?: string[] }) {
  const ok = (wanted: string[] | undefined, actual: string) => !wanted?.length || wanted.includes(actual);
  return ok(manifest.os, process.platform) && ok(manifest.cpu, process.arch);
}

export interface RuntimeClosure {
  packages: { name: string; version: string; reason: string[] }[];
  /** A required package that could not be found: the bundle cannot work without it. */
  missing: string[];
  /** Platform binaries for other OS/CPU or dev-only type packages; expected to be absent. */
  skipped: string[];
  /** Bytes copied after pruning (the real size of the staged `node_modules`). */
  bytes: number;
  /** Bytes left out of the staged copy: source maps, typings, tests, browser bundles. */
  prunedBytes: number;
}

/**
 * Files and folders inside a package that a Node runtime never reads.
 *
 * The installer carried 104 MB of `node_modules` when a third of that was source maps, TypeScript
 * declarations, test suites and `exceljs`'s browser bundle — none of which Node loads. Pruning is
 * described as path rules over the package-relative POSIX path so the bundle stays readable and
 * testable: every dropped item is something the runtime genuinely cannot reach.
 */
const ROOT_ONLY_DIRS = new Set([
  'test',
  'tests',
  '__tests__',
  'docs',
  'doc',
  'example',
  'examples',
  '.github',
  '.vscode',
  'benchmark',
  'benchmarks',
  'coverage',
]);

/** Per-package folders that only a browser or another runtime uses. */
const UNUSED_DIRS: Record<string, string[]> = {
  // exceljs' `lib/` is the Node implementation; `dist/` is the bundled browser build (~21 MB).
  exceljs: ['dist'],
  // PGlite ships browser/worker entry points and a Node-Postgres wire server; the server only
  // creates a local PGlite through `@electric-sql/pglite` (import → dist/index.js + ./fs/nodefs.js).
  '@electric-sql/pglite': ['dist/node-postgres', 'dist/live', 'dist/worker'],
};

/**
 * Why a path inside a package is not copied, or null when it must be kept.
 *
 * `relative` is POSIX-style and package-relative. Root-level test/docs folders are only matched at
 * the top: `exceljs/lib/doc` is the workbook implementation, not documentation.
 */
export function prunedReason(relativePath: string, packageName = ''): string | null {
  const segments = relativePath.split('/');
  const file = segments[segments.length - 1];
  const top = segments[0];
  if (segments.length > 1 && ROOT_ONLY_DIRS.has(top)) return `root folder ${top}`;
  const unused = UNUSED_DIRS[packageName];
  if (unused?.some((dir) => relativePath === dir || relativePath.startsWith(`${dir}/`)))
    return `unused folder ${unused.find((dir) => relativePath === dir || relativePath.startsWith(`${dir}/`))}`;
  if (file.endsWith('.map')) return 'source map';
  if (/\.d\.(?:ts|cts|mts)$/.test(file)) return 'type declarations';
  if (/\.(?:ts|tsx|mts)$/.test(file)) return 'TypeScript source';
  if (/\.(?:md|markdown)$/i.test(file)) return 'documentation';
  // PGlite contrib extensions are packed tarballs; the server registers only pg_trgm.
  if (
    packageName === '@electric-sql/pglite' &&
    /^dist\/[^/]+\.tar\.gz$/.test(relativePath) &&
    file !== 'pg_trgm.tar.gz'
  )
    return 'unused Postgres extension';
  // esbuild's own CLI copy duplicates the platform binary (identical bytes, kept in @esbuild/*):
  // tsx loads esbuild through its JavaScript API, which resolves @esbuild/<platform>/bin/esbuild.
  if (packageName === 'esbuild' && relativePath === 'bin/esbuild') return 'duplicate esbuild binary';
  return null;
}

/**
 * Copies the runtime dependency closure from `source` (a normal node_modules folder) to `dest`.
 * Optional dependencies are included only when they are installed for this platform, so esbuild's
 * platform binaries follow the machine that produced the folder.
 */
export async function copyRuntimeModules(source: string, dest: string): Promise<RuntimeClosure> {
  const sourceRoot = resolve(source);
  const queue: { name: string; from: string; reason: string[] }[] = RUNTIME_ROOTS.map((name) => ({
    name,
    from: sourceRoot,
    reason: ['runtime'],
  }));
  // Keyed by the real directory so nested copies (a package's own node_modules) keep their place.
  const seen = new Map<string, { name: string; version: string; reason: Set<string> }>();
  const missing: string[] = [];
  const skipped = new Set<string>();
  while (queue.length) {
    const { name, from, reason } = queue.shift()!;
    const dir = resolvePackage(from, name);
    if (!dir) {
      if (reason.includes('optional')) skipped.add(name);
      else missing.push(name);
      continue;
    }
    if (seen.has(dir)) {
      reason.forEach((r) => seen.get(dir)!.reason.add(r));
      continue;
    }
    const manifest = await packageJson(dir);
    if (!manifest?.version) {
      missing.push(name);
      continue;
    }
    if (!matchesThisHost(manifest)) {
      skipped.add(name);
      continue;
    }
    seen.set(dir, { name, version: manifest.version, reason: new Set(reason) });
    for (const dependency of Object.keys(manifest.dependencies ?? {}))
      queue.push({ name: dependency, from: dir, reason: [`${name}@${manifest.version}`] });
    // esbuild ships its binary as an optional dependency; only the installed one resolves here.
    for (const optional of Object.keys(manifest.optionalDependencies ?? {}))
      queue.push({ name: optional, from: dir, reason: ['optional'] });
  }
  let bytes = 0;
  let prunedBytes = 0;
  for (const [dir, meta] of seen) {
    // Same relative place as in the source tree; node resolves parents on its own.
    const target = join(dest, relative(sourceRoot, dir));
    const tally = { copied: 0, pruned: 0 };
    await copyTree(dir, target, meta.name, tally);
    bytes += tally.copied;
    prunedBytes += tally.pruned;
  }
  return {
    packages: [...seen.values()].map((meta) => ({
      name: meta.name,
      version: meta.version,
      reason: [...meta.reason],
    })),
    missing,
    skipped: [...skipped].sort(),
    bytes,
    prunedBytes,
  };
}

async function folderSize(dir: string) {
  const { readdir } = await import('node:fs/promises');
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) total += await folderSize(path);
    else if (entry.isFile()) total += (await stat(path)).size;
  }
  return total;
}

/**
 * Copies a package without its own `node_modules`; those are queued separately when needed.
 * Paths that {@link prunedReason} names are skipped and only counted, so the report says how much
 * the pruning saved without reading the bytes twice.
 */
async function copyTree(
  from: string,
  to: string,
  packageName: string,
  tally: { copied: number; pruned: number },
  prefix = '',
) {
  const { readdir } = await import('node:fs/promises');
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      const reason = prunedReason(`${relativePath}/`, packageName);
      if (reason) tally.pruned += await folderSize(source);
      else await copyTree(source, target, packageName, tally, relativePath);
    } else if (entry.isFile()) {
      const size = (await stat(source)).size;
      if (prunedReason(relativePath, packageName)) tally.pruned += size;
      else {
        await copyFile(source, target);
        tally.copied += size;
      }
    }
    // Symlinks (rare inside packages) are skipped: Windows installs must not depend on them.
  }
}

/** `node_modules` a launcher can use for `node --import tsx`: tsx must resolve at the top level. */
export async function assertRuntimeModules(dest: string) {
  const required = RUNTIME_ROOTS.map((name) => join(dest, ...name.split('/'), 'package.json'));
  return required.filter((path) => !existsSync(path));
}

export const relativeTo = (root: string, path: string) => relative(root, path).split(sep).join('/');

if (process.argv[1]?.endsWith('offline-runtime.ts')) {
  const [source, dest] = process.argv.slice(2);
  if (!source || !dest) {
    console.error('Usage: npx tsx scripts/offline-runtime.ts SOURCE_NODE_MODULES DEST_NODE_MODULES');
    process.exitCode = 2;
  } else {
    await rm(dest, { recursive: true, force: true });
    await mkdir(dest, { recursive: true });
    const report = await copyRuntimeModules(source, dest);
    await writeFile(
      join(resolve(dest, '..'), 'runtime-modules.json'),
      JSON.stringify({ generatedAt: new Date().toISOString(), ...report }, null, 2),
    );
    console.log(
      `${report.packages.length} packages, ${(report.bytes / 1e6).toFixed(1)} MB` +
        (report.prunedBytes ? ` (${(report.prunedBytes / 1e6).toFixed(1)} MB pruned)` : '') +
        (report.skipped.length ? `; skipped for this host: ${report.skipped.join(', ')}` : '') +
        (report.missing.length ? `; MISSING: ${report.missing.join(', ')}` : ''),
    );
    if (report.missing.length) process.exitCode = 1;
  }
}
