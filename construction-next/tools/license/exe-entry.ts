/**
 * @deprecated The standalone manager is now the C# WPF app in `tools/license-wpf`.
 * This SEA entry is retained only for older local browser-desk bundles.
 *
 * The entry point of the legacy standalone licence manager (`Bonyaad-License-Manager.exe`).
 *
 * A SEA carries its files as assets, not as paths on disk: this module reads them once into
 * `globalThis.__BONYAAD_SEA_ASSETS__` (the shape `toolApp` serves them by) and then starts the very
 * same desk the checkout runs — no second licence tool, no second set of routes.
 *
 * Data is portable beside the exe: `Bonyaad-License-Data` is created next to the executable on first
 * run, so the signing key, the register and the archive travel with the one file. Started from a
 * checkout (`tools/license/server.ts`) this module is never loaded, and the desk keeps using
 * `~/.bonyaad-authority` and the repository's `publisher.pem`.
 */
import { dirname, join } from 'node:path';
import { launchToken, launchTool, portNumber } from '../local';

interface SeaModule {
  getAssetKeys?(): string[];
  getAsset?(key: string, encoding?: string): string;
  getRawAsset?(key: string): ArrayBuffer;
}

/** Where the portable data folder lives: beside the exe, not in the user's home. */
export function portableDir(execPath: string): string {
  return join(dirname(execPath), 'Bonyaad-License-Data');
}

function seaAssets(): Record<string, string | ArrayBuffer> {
  const runtime = require('node:sea') as SeaModule;
  const packed: Record<string, string | ArrayBuffer> = {};
  for (const key of runtime.getAssetKeys?.() ?? [])
    packed[key] = key === 'font' ? runtime.getRawAsset!(key) : runtime.getAsset!(key, 'utf8');
  return packed;
}

async function main() {
  // The assets are served by `toolApp` from this map instead of from disk: a SEA has no folder next
  // to it to read the page, its script or the font from.
  (globalThis as { __BONYAAD_SEA_ASSETS__?: Record<string, string | ArrayBuffer> }).__BONYAAD_SEA_ASSETS__ =
    seaAssets();
  const dir = portableDir(process.execPath);
  // The environment is set before the desk module is loaded, because `publisher-pem.ts` reads its
  // path once at load: the exe's publisher key sits in its own portable folder.
  process.env.BONYAAD_AUTHORITY_DIR ??= dir;
  process.env.BONYAAD_PUBLISHER_FILE ??= join(dir, 'publisher.pem');
  const { buildLicenseTool } = await import('./server');
  const port = portNumber(process.env.BONYAAD_LICENSE_TOOL_PORT, 4191),
    token = launchToken();
  await launchTool(buildLicenseTool(dir, token, port), port, token);
}

// A SEA is the only thing that loads this file in the packaged exe, so reaching this line at all
// means the operator started the exe; importing it from a test never happens.
void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
