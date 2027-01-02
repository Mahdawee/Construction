import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { readFile } from 'node:fs/promises';
import { Authority, AuthorityError } from '../../server/license/authority';
import { authorityDir } from './server';
import { isEntrypoint, portNumber } from '../local';

export async function buildIssuer(authority: Authority) {
  const app = Fastify({ logger: false, bodyLimit: 4096, requestTimeout: 10_000, trustProxy: 'loopback' });
  await app.register(rateLimit, { global: true, max: 120, timeWindow: '1 minute' });
  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
  });
  app.post('/v1/lease', async (req, reply) => {
    try {
      const token = await authority.renew(req.body);
      return token ? { token } : reply.code(401).send({ error: 'Renewal refused' });
    } catch (e) {
      return reply.code(e instanceof AuthorityError ? 400 : 503).send({ error: 'Renewal unavailable' });
    }
  });
  return app;
}
if (isEntrypoint(import.meta.url)) {
  const secret = process.env.BONYAAD_ISSUER_PASSPHRASE_FILE;
  if (!secret)
    throw new Error('Set BONYAAD_ISSUER_PASSPHRASE_FILE to a protected file outside the repository.');
  const authority = await Authority.unlock(
    authorityDir(),
    (await readFile(secret, 'utf8')).replace(/\r?\n$/, ''),
  );
  const app = await buildIssuer(authority),
    port = portNumber(process.env.BONYAAD_ISSUER_PORT, 4192);
  await app.listen({ host: '127.0.0.1', port });
  console.log(
    `Issuer ready on 127.0.0.1:${port}; publish only POST /v1/lease through the HTTPS reverse proxy.`,
  );
  const close = () =>
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
}
