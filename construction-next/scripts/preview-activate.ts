import { readFile } from 'node:fs/promises';
import { previewBundle } from './bundle-build';

/**
 * Preview helper: start the staged bundle, hand a licence file to the same endpoint the
 * installed app uses, and stop it again. This exists only for `desktop:preview --activate-with`;
 * the installer and the app never read a licence file from the file system themselves.
 */
export async function previewActivate(staging: string, data: string, licenceFile: string) {
  const file = await readFile(licenceFile, 'utf8');
  const app = await previewBundle(staging, { data, quiet: true });
  try {
    const answer = await fetch(`${app.url}/api/license/import`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-bonyaad-request': '1',
        cookie: `bonyaad_desktop=${app.token}`,
        // The bundle trusts only its own origin; this request is the same one the native window makes.
        origin: app.url,
      },
      body: JSON.stringify({ file }),
    });
    const body = (await answer.json()) as { active?: boolean; reason?: string; error?: string };
    if (!answer.ok || !body.active)
      throw new Error(
        `The licence file was refused: ${body.error ?? body.reason ?? answer.status}. ` +
          'Check that it was issued for this machine key and that the bundle uses the same publisher key.',
      );
  } finally {
    await app.close();
  }
}
