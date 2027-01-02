import Fastify, { type FastifyInstance } from 'fastify';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hostname } from 'node:os';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';

export class ToolError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
export const launchToken = () => randomBytes(32).toString('base64url');
export const sharedUi = join(dirname(fileURLToPath(import.meta.url)), 'ui');

/**
 * One served file of a standalone exe. The licence manager's SEA entry packs the page, the scripts,
 * the stylesheet and the font into the executable itself and leaves them in
 * `globalThis.__BONYAAD_SEA_ASSETS__`; a tool run from a checkout has no such map and the routes
 * read the file on disk instead. `binary` returns the raw bytes for the font.
 */
export function seaAsset(key: string): string | undefined;
export function seaAsset(key: string, binary: true): Buffer | undefined;
export function seaAsset(key: string, binary = false): string | Buffer | undefined {
  const map = (globalThis as { __BONYAAD_SEA_ASSETS__?: Record<string, string | ArrayBuffer | Uint8Array> })
    .__BONYAAD_SEA_ASSETS__;
  const value = map?.[key];
  if (value === undefined) return undefined;
  const bytes = () =>
    typeof value === 'string'
      ? Buffer.from(value, 'utf8')
      : Buffer.from(value instanceof ArrayBuffer ? new Uint8Array(value) : value);
  return binary ? bytes() : bytes().toString('utf8');
}

export function toolApp(token: string, port: number, files: { html: string; js: string; css?: string }) {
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
  // A standalone exe carries its page and assets inside itself (Node SEA): `serve` reads the packed
  // copy first, and only falls back to the file on disk when the tool runs from a checkout.
  app.get('/', async (_req, reply) =>
    reply.type('text/html; charset=utf-8').send(seaAsset('html') ?? (await readFile(files.html))),
  );
  // Shared assets live once in tools/ui; each tool folder owns only its own page and script.
  // The tool CSP forbids external hosts, so the interface font is streamed from the app's own
  // font package instead of a CDN — the same Vazirmatn the app renders with.
  app.get('/font.woff2', async (_req, reply) =>
    reply
      .type('font/woff2')
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .send(
        seaAsset('font', true) ??
          (await readFile(
            join(
              dirname(fileURLToPath(import.meta.url)),
              '../node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2',
            ),
          )),
      ),
  );
  app.get('/kit.css', async (_req, reply) =>
    reply
      .type('text/css; charset=utf-8')
      .send(seaAsset('kit') ?? (await readFile(join(sharedUi, 'kit.css')))),
  );
  // A tool's own stylesheet is served beside the shared kit, never from a CDN (the CSP forbids
  // external hosts): the shared kit is the tokens and controls both tools read alike, and the
  // page's own file is only the layout this one tool needs.
  if (files.css)
    app.get('/tool.css', async (_req, reply) =>
      reply.type('text/css; charset=utf-8').send(seaAsset('css') ?? (await readFile(files.css!))),
    );
  app.get('/i18n.js', async (_req, reply) =>
    reply
      .type('text/javascript; charset=utf-8')
      .send(seaAsset('i18n') ?? (await readFile(join(sharedUi, 'i18n.js')))),
  );
  app.get('/kit.js', async (_req, reply) =>
    reply
      .type('text/javascript; charset=utf-8')
      .send(seaAsset('kitjs') ?? (await readFile(join(sharedUi, 'kit.js')))),
  );
  app.get('/client.js', async (_req, reply) =>
    reply
      .type('text/javascript; charset=utf-8')
      .send(seaAsset('client') ?? (await readFile(join(sharedUi, 'client.js')))),
  );
  app.get('/view.js', async (_req, reply) =>
    reply.type('text/javascript; charset=utf-8').send(seaAsset('view') ?? (await readFile(files.js))),
  );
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
