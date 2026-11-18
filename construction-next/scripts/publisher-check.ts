import { existsSync } from 'node:fs';
import { fingerprint, publicKeyFromPem } from '../server/license/crypto';
import { REPO_PUBLISHER_FILE, readPublisherFile } from '../publisher-pem';

// Small operator check: is a publisher key present, is it public-only, and which fingerprint
// must the licence tool show?
try {
  const pem = await readPublisherFile(REPO_PUBLISHER_FILE);
  const fingerprintValue = fingerprint(publicKeyFromPem(pem));
  console.log(`publisher.pem: ${existsSync(REPO_PUBLISHER_FILE) ? 'present' : 'missing'}`);
  console.log(`key type: ${publicKeyFromPem(pem).asymmetricKeyType}`);
  console.log(`fingerprint: ${fingerprintValue}`);
  console.log('Compare this fingerprint with «اثر انگشت ناشر» in the licence tool.');
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
