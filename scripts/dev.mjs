//npm run dev: банк, Вера и интерфейс одной командой на Windows и Mac.
//Общий код запуска процессов, портов и проверок живет в scripts/runner.mjs
import { join } from 'node:path';
import {
  backendParts,
  checkNode,
  color,
  createRunner,
  ensurePortsFree,
  loadEnv,
  printAddresses,
  root,
  viteBin,
  waitHealthy,
} from './runner.mjs';

checkNode();
loadEnv();

const env = process.env;
const parts = [
  ...backendParts(env, { watch: true }),
  {
    name: 'интерфейс',
    paint: color('36'),
    cwd: join(root, 'web'),
    //Vite запускаем через node, а не через npx: у npx на Windows лишний .cmd и cmd.exe,
    //и тогда Ctrl+C гасит обертку, а сам сервер остается висеть на порте
    args: [viteBin()],
    checks: [{ label: 'Интерфейс', host: env.WEB_HOST ?? '0.0.0.0', port: env.WEB_PORT ?? '5173' }],
  },
];

const checks = parts.flatMap((part) => part.checks);
const runner = createRunner(env);

await ensurePortsFree(checks);
for (const part of parts) runner.start(part);

try {
  await Promise.all(checks.map((check) => waitHealthy(check, runner.isStopping)));
  printAddresses(checks, env);
} catch (error) {
  process.stderr.write(`\n${error.message}\n`);
  runner.stop(1);
}
