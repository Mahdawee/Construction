import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_PATH } from '../../server/embedded-site';
import { fingerprint, publicKeysFromPem } from '../../server/license/crypto';
import { REPO_PUBLISHER_FILE, readPublisherFile } from '../../publisher-pem';
import {
  createDemo,
  inspectTarget,
  installedDbPath,
  installedRoot,
  locateDatabases,
  officeLocation,
  performTarget,
  releaseStaleLocks,
  resetLicense,
  runningService,
  stopService,
  type Target,
} from './core';
import { ToolError, isEntrypoint, launchToken, launchTool, portNumber, toolApp } from '../local';

const publisherInfo = async () => {
  try {
    const pem = await readPublisherFile(REPO_PUBLISHER_FILE);
    const fingerprints = publicKeysFromPem(pem).map(fingerprint);
    return { file: REPO_PUBLISHER_FILE, fingerprint: fingerprints.join(' · '), fingerprints };
  } catch {
    return { file: REPO_PUBLISHER_FILE };
  }
};
export function buildHandoverTool(backupDir: string, token: string, port = 4193) {
  const app = toolApp(token, port, {
    html: fileURLToPath(new URL('./ui.html', import.meta.url)),
    js: fileURLToPath(new URL('./ui.js', import.meta.url)),
  });
  let plan: { target: Target; code: string; until: number } | undefined;
  let busy = false;
  const assertIdle = () => {
    if (busy) throw new ToolError(409, 'منتظر انجام عملیات قبلی بمانید.');
  };
  app.get('/tool/status', async () => {
    const installed = await officeLocation();
    return {
      demoPath: resolve(DEMO_PATH),
      backupDir,
      // The installed Windows app is the default target: its folder is discovered, not typed in.
      localPath: installed.path,
      installed: {
        root: installedRoot() ?? null,
        path: installedDbPath() ?? null,
        licenseDir: installed.installed ? installed.licenseDir : null,
        found: installed.installed && installed.exists,
        source: installed.source,
      },
      publisher: await publisherInfo(),
    };
  });
  const officePath = (body: { path?: unknown } | null) => {
    const value = body?.path;
    if (
      typeof value !== 'string' ||
      !value.trim().length ||
      value.length > 1200 ||
      !isAbsolute(value.trim())
    )
      throw new ToolError(400, 'مسیر کامل و مطلق پوشهٔ دیتابیس را وارد کنید.');
    return resolve(value.trim());
  };
  // Stop = close the local service that holds the database lock, so the folder is free for
  // maintenance/backup. Restart = reopen the app (or npm run start:embedded).
  app.get('/tool/service', async (req) => {
    const query = req.query as { office?: string };
    // With no path the panel asks about the installed app, which is what an operator means.
    const location = await officeLocation(query.office);
    return {
      ...(await runningService(location.path, location.licenseDir)),
      officePath: location.path,
      licenseDir: location.licenseDir,
      installed: location.installed,
    };
  });
  app.post('/tool/stop-service', async (req) => {
    assertIdle();
    const body = req.body as { path?: unknown; force?: unknown } | null;
    const office = officePath(body);
    busy = true;
    try {
      const location = await officeLocation(office);
      return await stopService(office, { licenseDir: location.licenseDir, force: body?.force === true });
    } finally {
      busy = false;
    }
  });
  app.post('/tool/release-locks', async (req) => {
    assertIdle();
    const body = req.body as { path?: unknown } | null;
    const office = officePath(body);
    busy = true;
    try {
      const location = await officeLocation(office);
      return await releaseStaleLocks(office, location.licenseDir);
    } finally {
      busy = false;
    }
  });
  app.post('/tool/reset-license', async (req) => {
    assertIdle();
    const body = req.body as { path?: unknown; confirm?: unknown } | null;
    const office = officePath(body);
    busy = true;
    try {
      const location = await officeLocation(office);
      return await resetLicense(location.licenseDir, { confirm: body?.confirm });
    } finally {
      busy = false;
    }
  });
  app.get('/tool/databases', async (req) => {
    const query = req.query as { office?: string };
    const location = await officeLocation(query.office);
    return {
      ...(await locateDatabases(query.office)),
      officePath: location.path,
      licenseDir: location.licenseDir,
      installed: location.installed,
      source: location.source,
    };
  });
  app.post('/tool/create-demo', async (req) => {
    assertIdle();
    const body = req.body as { path?: unknown } | null;
    busy = true;
    try {
      return await createDemo(body?.path);
    } finally {
      busy = false;
    }
  });
  app.post('/tool/inspect', async (req) => {
    assertIdle();
    plan = undefined;
    busy = true;
    try {
      const body = req.body as { operation?: unknown; path?: unknown } | null;
      const target = await inspectTarget(body?.operation, body?.path, backupDir);
      const code = `${target.operation === 'reset-office' ? 'RESET' : 'DEMO'} ${randomBytes(3).toString('hex').toUpperCase()}`;
      plan = { target, code, until: Date.now() + 5 * 60 * 1000 };
      return { ...target, code };
    } finally {
      busy = false;
    }
  });
  app.post('/tool/execute', async (req) => {
    assertIdle();
    const body = req.body as { code?: unknown; reviewed?: unknown } | null;
    if (!plan || Date.now() > plan.until)
      throw new ToolError(409, 'ابتدا هدف را بررسی کنید. تأیید قبلی منقضی شده است.');
    if (body?.code !== plan.code || body?.reviewed !== true)
      throw new ToolError(400, 'مسیر و پیامد را بررسی و عبارت تأیید را عیناً وارد کنید.');
    const target = plan.target;
    plan = undefined;
    busy = true;
    try {
      return await performTarget(target);
    } finally {
      busy = false;
    }
  });
  return app;
}
if (isEntrypoint(import.meta.url)) {
  const port = portNumber(process.env.BONYAAD_HANDOVER_PORT, 4193),
    token = launchToken();
  const backupDir = resolve(process.env.BONYAAD_BACKUP_DIR || join(homedir(), '.bonyaad-backups'));
  await launchTool(buildHandoverTool(backupDir, token, port), port, token);
}
