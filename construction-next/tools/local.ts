import Fastify, { type FastifyInstance } from 'fastify';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hostname } from 'node:os';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';

export class ToolError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
export const launchToken = () => randomBytes(32).toString('base64url');

export function toolApp(token: string, port: number, view: 'license' | 'handover') {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid tool token.');
  const app = Fastify({ logger: false, bodyLimit: 24 * 1024, requestTimeout: 10_000 });
  app.addHook('onRequest', async (req, reply) => {
    reply
      .header('Cache-Control', 'no-store')
      .header('X-Frame-Options', 'DENY')
      .header('Referrer-Policy', 'no-referrer')
      .header('X-Content-Type-Options', 'nosniff')
      .header(
        'Content-Security-Policy',
        "default-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
      );
    const actual = (app.server.address() as AddressInfo | null)?.port ?? port;
    const origin = `http://127.0.0.1:${actual}`;
    if (req.headers.host !== `127.0.0.1:${actual}` || (req.headers.origin && req.headers.origin !== origin))
      throw new ToolError(403, 'این ابزار فقط برای میزبان محلی است.');
    if (req.routeOptions.url?.startsWith('/tool/')) {
      const supplied = req.headers['x-bonyaad-tool'];
      if (
        typeof supplied !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(token))
      )
        throw new ToolError(401, 'نشست ابزار معتبر نیست. ابزار را دوباره اجرا کنید.');
    }
  });
  app.setErrorHandler((error, _req, reply) => {
    const code = (error as { statusCode?: number }).statusCode ?? 500;
    return reply.code(code).send({
      error:
        code >= 500
          ? 'عملیات کامل نشد. دسترسی فایل یا وضعیت دیتابیس را بررسی کنید.'
          : error instanceof Error
            ? error.message
            : 'درخواست معتبر نیست.',
    });
  });
  const staticFile = (name: string, mime: string, route: string) =>
    app.get(route, async (_req, reply) =>
      reply.type(mime).send(await readFile(new URL(`./ui/${name}`, import.meta.url))),
    );
  staticFile(view + '.html', 'text/html; charset=utf-8', '/');
  staticFile('tool.css', 'text/css; charset=utf-8', '/tool.css');
  staticFile('client.js', 'text/javascript; charset=utf-8', '/client.js');
  staticFile(view + '.js', 'text/javascript; charset=utf-8', '/view.js');
  return app;
}
function openBrowser(url: string) {
  if (process.env.BONYAAD_NO_BROWSER === '1') return;
  const command =
    process.platform === 'win32' ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
  execFile(command, args, { windowsHide: true }, () => {});
}
export async function launchTool(app: FastifyInstance, port: number, token: string) {
  await app.listen({ host: '127.0.0.1', port });
  const url = `http://127.0.0.1:${port}/#${token}`;
  console.log(`Open on ${hostname()}: ${url}\nKeep this terminal open. Ctrl+C closes the private tool.`);
  openBrowser(url);
  const close = () =>
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
}
export function isEntrypoint(url: string) {
  return process.argv[1] !== undefined && fileURLToPath(url) === resolve(process.argv[1]);
}
export function portNumber(value: string | undefined, defaultPort: number) {
  const port = Number(value ?? defaultPort);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Choose a port from 1024 to 65535.');
  return port;
}
