//общий код запуска серверов для scripts/dev.mjs и scripts/demo.mjs.
//Работает на Node без bash: одинаково на Windows и Mac (docs/plan/app-build.md, «Что учесть на Windows»)
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const isWindows = process.platform === 'win32';
//сколько ждем /health каждой части. Vite на холодном Windows с антивирусом стартует долго
const HEALTH_TIMEOUT_MS = 60_000;
const HEALTH_POLL_MS = 300;

export const color = (code) => (text) =>
  process.stdout.isTTY ? `\x1b[${code}m${text}\x1b[0m` : text;
export const dim = color('2');
export const bold = color('1');

//type stripping включен по умолчанию с Node 22.18: банк и Вера запускаются из .ts без сборки
export function checkNode() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major > 22 || (major === 22 && minor >= 18)) return;
  process.stderr.write(
    `Нужен Node 22.18 или новее, сейчас ${process.versions.node}. Версия записана в .nvmrc\n`,
  );
  process.exit(1);
}

//первый запуск с нуля не должен падать из-за забытого cp: копируем пример и говорим об этом
export function loadEnv() {
  const envFile = join(root, '.env');
  if (!existsSync(envFile)) {
    copyFileSync(join(root, '.env.example'), envFile);
    process.stdout.write(dim('Файла .env не было, создан из .env.example\n'));
  }
  //переменные, заданные в терминале, важнее файла: так удобно включить LLM_MODE=replay на один запуск
  process.loadEnvFile(envFile);
}

export function nodeArgs(entry, { watch = false } = {}) {
  return [...(watch ? ['--watch'] : []), '--disable-warning=ExperimentalWarning', entry];
}

export function viteBin() {
  const require = createRequire(join(root, 'web', 'package.json'));
  return join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
}

//общие серверные части для dev и demo: Демобанк + Второй банк и Вера
export function backendParts(env, { watch = false } = {}) {
  return [
    {
      name: 'банк',
      paint: color('33'),
      cwd: join(root, 'bank'),
      args: nodeArgs('src/main.ts', { watch }),
      checks: [
        { label: 'Демобанк', host: env.BANK_HOST ?? '127.0.0.1', port: env.BANK_PORT ?? '4010' },
        {
          label: 'Второй банк',
          host: env.BANK_HOST ?? '127.0.0.1',
          port: env.SECOND_BANK_PORT ?? '4011',
        },
      ],
    },
    {
      name: 'вера',
      paint: color('35'),
      cwd: join(root, 'agent'),
      args: nodeArgs('src/main.ts', { watch }),
      checks: [
        { label: 'Вера', host: env.VERA_HOST ?? '127.0.0.1', port: env.VERA_PORT ?? '4020' },
      ],
    },
  ];
}

//занятый порт – частая беда на Windows после аварийного выхода. Лучше сказать сразу, чем ждать минуту
export async function ensurePortsFree(checks) {
  const busy = [];
  for (const check of checks) {
    if (!(await isPortFree(check.host, Number(check.port)))) busy.push(check);
  }
  if (busy.length === 0) return;
  for (const check of busy) {
    process.stderr.write(`Порт ${check.port} занят, ${check.label} не запустится\n`);
  }
  process.stderr.write(
    isWindows
      ? `Найти, кто держит порт: netstat -ano | findstr :${busy[0].port}, погасить: taskkill /PID номер /F\n`
      : `Найти, кто держит порт: lsof -i :${busy[0].port}, погасить: kill номер\n`,
  );
  process.exit(1);
}

function isPortFree(host, port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen({ host, port, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

export async function waitHealthy(check, isStopping = () => false) {
  //0.0.0.0 слушает все адреса, а стучаться туда нельзя, спрашиваем через localhost
  const host = check.host === '0.0.0.0' ? '127.0.0.1' : check.host;
  const url = `http://${host}:${check.port}/health`;
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (isStopping()) return;
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      //сервер еще не слушает порт, пробуем снова
    }
    await new Promise((resolve) => setTimeout(resolve, HEALTH_POLL_MS));
  }
  throw new Error(`${check.label} не ответил на ${url} за ${HEALTH_TIMEOUT_MS / 1000} секунд`);
}

export function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal)
    .map((item) => item.address);
}

export function printAddresses(rows, env, extraLines = []) {
  const web = rows.find((row) => row.label === 'Интерфейс');
  const lines = ['', bold('Все части запущены'), ''];
  for (const row of rows) {
    const host = row.host === '0.0.0.0' ? 'localhost' : row.host;
    lines.push(`  ${row.label.padEnd(12)} http://${host}:${row.port}`);
  }
  //интерфейс слушает 0.0.0.0, поэтому с телефона в той же сети он открывается по адресу ноутбука
  if (web && web.host === '0.0.0.0') {
    for (const address of lanAddresses()) {
      lines.push(`  ${'В сети'.padEnd(12)} http://${address}:${web.port}`);
    }
  }
  lines.push(
    '',
    dim(`  Банк за шлюзом: ${env.BANK_GATEWAY ?? 'demo'}, модель: ${env.LLM_MODE ?? 'ollama'}`),
    ...extraLines,
    dim('  Остановить все: Ctrl+C'),
    '',
  );
  process.stdout.write(lines.join('\n') + '\n');
}

export function createRunner(env, { onStop } = {}) {
  const children = [];
  let stopping = false;

  const stop = (code) => {
    if (stopping) return;
    stopping = true;
    try {
      onStop?.();
    } catch {
      //игнорируем ошибку закрытия локального сервера при выходе
    }
    for (const child of children) kill(child);
    //даем серверам закрыть порты, потом выходим в любом случае, чтобы терминал не завис
    setTimeout(() => process.exit(code), 1500).unref();
    Promise.all(children.map((child) => exited(child))).then(() => process.exit(code));
  };

  process.on('SIGINT', () => stop(0));
  process.on('SIGTERM', () => stop(0));
  //на Windows закрытие окна терминала приходит как SIGHUP
  process.on('SIGHUP', () => stop(0));

  const start = (part) => {
    const child = spawn(process.execPath, part.args, {
      cwd: part.cwd,
      //цвета только в живом терминале: в файл или CI escape-коды попали бы мусором
      env: { ...env, ...(process.stdout.isTTY ? { FORCE_COLOR: '1' } : { NO_COLOR: '1' }) },
      stdio: ['ignore', 'pipe', 'pipe'],
      //на Mac отдельная группа процессов, чтобы погасить и детей node --watch одним сигналом.
      //На Windows detached открыл бы новое окно, там дерево гасит taskkill
      detached: !isWindows,
      windowsHide: true,
    });
    children.push(child);
    const prefix = part.paint(`[${part.name}]`.padEnd(12));
    pipeLines(child.stdout, process.stdout, prefix);
    pipeLines(child.stderr, process.stderr, prefix);
    child.on('exit', (code) => {
      //на Windows Ctrl+C приходит всем процессам окна сразу, и часть может выйти раньше,
      //чем мы сами услышим SIGINT. Ждем немного, чтобы не принять обычную остановку за аварию
      setTimeout(() => {
        if (stopping) return;
        process.stderr.write(`${prefix} остановился с кодом ${code}, гасим остальные части\n`);
        stop(1);
      }, 300);
    });
  };

  return { start, stop, isStopping: () => stopping };
}

//у каждой строки метка части, иначе вывод серверов в одном окне не разобрать
function pipeLines(from, to, prefix) {
  let tail = '';
  from.setEncoding('utf8');
  from.on('data', (chunk) => {
    const lines = (tail + chunk).split(/\r?\n/);
    tail = lines.pop() ?? '';
    for (const line of lines) to.write(`${prefix} ${line}\n`);
  });
  from.on('end', () => {
    if (tail) to.write(`${prefix} ${tail}\n`);
  });
}

function kill(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (isWindows) {
    //node --watch держит сервер дочерним процессом, без /T он остался бы висеть на порте
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    //группа уже завершилась сама
  }
}

function exited(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => child.once('exit', resolve));
}
