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
  bytes: number;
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
  for (const [dir, meta] of seen) {
    // Same relative place as in the source tree; node resolves parents on its own.
    const target = join(dest, relative(sourceRoot, dir));
    await copyTree(dir, target);
    bytes += await folderSize(dir);
    void meta;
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

/** Copies a package without its own `node_modules`; those are queued separately when needed. */
async function copyTree(from: string, to: string) {
  const { readdir } = await import('node:fs/promises');
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) await copyTree(source, target);
    else if (entry.isFile()) await copyFile(source, target);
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
        (report.skipped.length ? `; skipped for this host: ${report.skipped.join(', ')}` : '') +
        (report.missing.length ? `; MISSING: ${report.missing.join(', ')}` : ''),
    );
    if (report.missing.length) process.exitCode = 1;
  }
}
