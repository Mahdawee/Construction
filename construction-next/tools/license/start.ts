import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { isEntrypoint } from '../local';

// Runs the tool server next to this file with this project's tsx; keeps one entry point per tool.
const here = dirname(fileURLToPath(import.meta.url));
const server = join(here, 'server.ts');
const tsxCli = resolve('node_modules/tsx/dist/cli.mjs');

if (isEntrypoint(import.meta.url)) {
  const packageRoot = resolve(here, '..', '..');
  const child = spawn(process.execPath, [tsxCli, server, ...process.argv.slice(2)], {
    stdio: 'inherit',
    cwd: packageRoot,
    env: { ...process.env, BONYAAD_TOOL_PARENT: String(process.pid) },
  });
  const forward = (signal: NodeJS.Signals) => child.kill(signal);
  process.once('SIGINT', () => forward('SIGINT'));
  process.once('SIGTERM', () => forward('SIGTERM'));
  child.once('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 1);
  });
}
