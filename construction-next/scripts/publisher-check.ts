import { existsSync } from 'node:fs';
import { fingerprint, publicKeysFromPem } from '../server/license/crypto';
import { REPO_PUBLISHER_FILE, readPublisherFile } from '../publisher-pem';

// Small operator check: are publisher keys present, are they public-only, and which fingerprints
// must the licence tool show? A publisher.pem may list several trusted keys.
try {
  const pem = await readPublisherFile(REPO_PUBLISHER_FILE);
  const keys = publicKeysFromPem(pem);
  console.log(`publisher.pem: ${existsSync(REPO_PUBLISHER_FILE) ? 'present' : 'missing'}`);
  console.log(`keys: ${keys.length} (${[...new Set(keys.map((k) => k.asymmetricKeyType))].join(', ')})`);
  for (const key of keys) console.log(`fingerprint: ${fingerprint(key)}`);
  console.log('Compare these fingerprints with «اثر انگشت ناشر» in the licence tool.');
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
