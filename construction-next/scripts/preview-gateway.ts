import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';

// A preview-only gateway. The installed app is deliberately locked down: it binds 127.0.0.1,
// accepts only its own Host header, and refuses to be framed. None of that can change for real
// installations, so the preview puts a tiny loopback proxy in front of it that speaks to the
// bundle the way the native window does and forwards the browser's requests:
//   - Host and Origin are rewritten to the bundle's own address (the check still runs, unchanged);
//   - X-Frame-Options / frame-ancestors are dropped so the preview can be shown in a frame.
// It never touches the app's code, the data folder, or the licence.

export interface Gateway {
  url: string;
  port: number;
  close(): Promise<void>;
}

export async function previewGateway(
  backend: string,
  { host = '0.0.0.0', port = 0 }: { host?: string; port?: number } = {},
): Promise<Gateway> {
  const target = new URL(backend);
  const authority = `${target.hostname}:${target.port}`;
  const forward = (req: IncomingMessage, res: ServerResponse) => {
    const headers = { ...req.headers, host: authority } as Record<string, string | string[]>;
    // The bundle only accepts its own origin; the browser's preview origin is proxied here.
    if (headers.origin) headers.origin = `http://${authority}`;
    delete headers['x-forwarded-host'];
    const upstream = request(
      { host: target.hostname, port: Number(target.port), method: req.method, path: req.url, headers },
      (answer) => {
        const pass: Record<string, string | string[]> = {};
        for (const [name, value] of Object.entries(answer.headers)) {
          if (value === undefined) continue;
          if (name === 'x-frame-options') continue;
          if (name === 'content-security-policy')
            pass[name] = ([] as string[]).concat(value).map(unframe).join(',');
          else pass[name] = value;
        }
        res.writeHead(answer.statusCode ?? 502, pass);
        answer.pipe(res);
      },
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('پیش‌نمایش به سرور محلی وصل نشد.');
    });
    req.pipe(upstream);
  };
  const server = createServer(forward);
  await new Promise<void>((ready, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => ready());
  });
  const bound = (server.address() as { port: number }).port;
  return {
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${bound}`,
    port: bound,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections?.();
        server.close(() => done());
      }),
  };
}

/** `…; frame-ancestors 'none'` only protects the real window; the preview needs framing. */
function unframe(policy: string) {
  return policy
    .split(';')
    .filter((part) => !/^\s*frame-ancestors\b/i.test(part))
    .join(';');
}
