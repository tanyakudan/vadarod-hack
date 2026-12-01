//npm run demo: сборка интерфейса, запуск банка, Веры и раздача с одного порта в демо-режиме.
//Наружу смотрит только порт интерфейса (0.0.0.0:5173), банк и Вера слушают 127.0.0.1
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import { createServer as createNetServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const webDist = join(root, 'web', 'dist');
const isWindows = process.platform === 'win32';
const HEALTH_TIMEOUT_MS = 60_000;
const HEALTH_POLL_MS = 300;

const color = (code) => (text) => (process.stdout.isTTY ? `\x1b[${code}m${text}\x1b[0m` : text);
const dim = color('2');
const bold = color('1');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

checkNode();
loadEnv();

const env = process.env;
//в npm run demo демо-режим включен всегда
env.DEMO_MODE = '1';

const bankHost = env.BANK_HOST ?? '127.0.0.1';
const bankPort = env.BANK_PORT ?? '4010';
const secondBankPort = env.SECOND_BANK_PORT ?? '4011';
const veraHost = env.VERA_HOST ?? '127.0.0.1';
const veraPort = env.VERA_PORT ?? '4020';
const webHost = env.WEB_HOST ?? '0.0.0.0';
const webPort = Number(env.WEB_PORT ?? '5173');

const parts = [
  {
    name: 'банк',
    paint: color('33'),
    cwd: join(root, 'bank'),
    args: ['--disable-warning=ExperimentalWarning', 'src/main.ts'],
    checks: [
      { label: 'Демобанк', host: bankHost, port: bankPort },
      { label: 'Второй банк', host: bankHost, port: secondBankPort },
    ],
  },
  {
    name: 'вера',
    paint: color('35'),
    cwd: join(root, 'agent'),
    args: ['--disable-warning=ExperimentalWarning', 'src/main.ts'],
    checks: [{ label: 'Вера', host: veraHost, port: veraPort }],
  },
];

const children = [];
let httpServer = null;
let stopping = false;

await ensurePortsFree();
buildWeb();

for (const part of parts) start(part);
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
process.on('SIGHUP', () => stop(0));

try {
  await Promise.all(parts.flatMap((part) => part.checks.map(waitHealthy)));
  await startWebServer();
  warmupModel();
  printAddresses();
} catch (error) {
  process.stderr.write(`\n${error.message}\n`);
  stop(1);
}

function checkNode() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major > 22 || (major === 22 && minor >= 18)) return;
  process.stderr.write(
    `Нужен Node 22.18 или новее, сейчас ${process.versions.node}. Версия записана в .nvmrc\n`,
  );
  process.exit(1);
}

function loadEnv() {
  const envFile = join(root, '.env');
  if (!existsSync(envFile)) {
    copyFileSync(join(root, '.env.example'), envFile);
    process.stdout.write(dim('Файла .env не было, создан из .env.example\n'));
  }
  process.loadEnvFile(envFile);
}

function viteBin() {
  const require = createRequire(join(root, 'web', 'package.json'));
  return join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
}

function buildWeb() {
  process.stdout.write(bold('Собираю интерфейс...\n'));
  const res = spawnSync(process.execPath, [viteBin(), 'build'], {
    cwd: join(root, 'web'),
    env,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.stderr.write('Сборка интерфейса завершилась с ошибкой\n');
    process.exit(res.status ?? 1);
  }
}

function start(part) {
  const child = spawn(process.execPath, part.args, {
    cwd: part.cwd,
    env: { ...env, ...(process.stdout.isTTY ? { FORCE_COLOR: '1' } : { NO_COLOR: '1' }) },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !isWindows,
    windowsHide: true,
  });
  children.push(child);
  const prefix = part.paint(`[${part.name}]`.padEnd(12));
  pipeLines(child.stdout, process.stdout, prefix);
  pipeLines(child.stderr, process.stderr, prefix);
  child.on('exit', (code) => {
    setTimeout(() => {
      if (stopping) return;
      process.stderr.write(`${prefix} остановился с кодом ${code}, гасим остальные части\n`);
      stop(1);
    }, 300);
  });
}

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

async function ensurePortsFree() {
  const checks = [
    ...parts.flatMap((part) => part.checks),
    { label: 'Интерфейс', host: webHost, port: String(webPort) },
  ];
  const busy = [];
  for (const check of checks) {
    if (!(await isPortFree(check.host, Number(check.port)))) busy.push(check);
  }
  if (busy.length === 0) return;
  for (const check of busy) {
    process.stderr.write(`Порт ${check.port} занят, ${check.label} не запустится\n`);
  }
  process.exit(1);
}

function isPortFree(host, port) {
  return new Promise((resolvePort) => {
    const server = createNetServer();
    server.once('error', () => resolvePort(false));
    server.listen({ host, port, exclusive: true }, () => server.close(() => resolvePort(true)));
  });
}

async function waitHealthy(check) {
  const host = check.host === '0.0.0.0' ? '127.0.0.1' : check.host;
  const url = `http://${host}:${check.port}/health`;
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (stopping) return;
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      //сервер еще поднимается
    }
    await new Promise((r) => setTimeout(r, HEALTH_POLL_MS));
  }
  throw new Error(`${check.label} не ответил на ${url} за ${HEALTH_TIMEOUT_MS / 1000} секунд`);
}

function proxyToVera(req, res) {
  const proxyReq = httpRequest(
    {
      hostname: veraHost === '0.0.0.0' ? '127.0.0.1' : veraHost,
      port: Number(veraPort),
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: `${veraHost}:${veraPort}` },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );
  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'vera_unavailable' } }));
    }
  });
  req.pipe(proxyReq);
}

function serveStatic(req, res) {
  const urlPath = (req.url ?? '/').split('?')[0] ?? '/';
  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  let target = resolve(webDist, relPath);
  if (!target.startsWith(webDist)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(target) || statSync(target).isDirectory()) {
    target = join(webDist, 'index.html');
  }
  const ext = extname(target);
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, { 'content-type': mime });
  res.end(readFileSync(target));
}

function startWebServer() {
  return new Promise((resolveServer, rejectServer) => {
    httpServer = createHttpServer((req, res) => {
      const urlPath = (req.url ?? '/').split('?')[0];
      if (urlPath === '/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', service: 'web', mode: 'demo' }));
        return;
      }
      if (urlPath?.startsWith('/api/vera') || urlPath?.startsWith('/api/bank')) {
        proxyToVera(req, res);
        return;
      }
      serveStatic(req, res);
    });
    httpServer.once('error', rejectServer);
    httpServer.listen(webPort, webHost, () => resolveServer());
  });
}

function warmupModel() {
  if ((env.LLM_MODE ?? 'ollama') !== 'ollama') return;
  const ollamaUrl = (env.OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  const model = env.LLM_MODEL ?? 'qwen3.5:9b';
  fetch(`${ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      keep_alive: -1,
      think: false,
      messages: [{ role: 'user', content: 'привет' }],
      options: { temperature: 0, num_predict: 1 },
    }),
  }).catch(() => {
    //прогрев в фоне, недоступность Ollama не должна ронять демо-сервер
  });
}

function printAddresses() {
  const host = webHost === '0.0.0.0' ? 'localhost' : webHost;
  const lines = [
    '',
    bold('Демо-режим запущен (DEMO_MODE=1)'),
    '',
    `  ${'Интерфейс'.padEnd(12)} http://${host}:${webPort}`,
    `  ${'Панель демо'.padEnd(12)} http://${host}:${webPort}/demo`,
  ];
  if (webHost === '0.0.0.0') {
    for (const address of lanAddresses()) {
      lines.push(`  ${'В сети'.padEnd(12)} http://${address}:${webPort}`);
    }
  }
  lines.push(
    '',
    dim(
      `  Банк: ${env.BANK_GATEWAY ?? 'demo'}, модель: ${env.LLM_MODE ?? 'ollama'} (${env.LLM_MODEL ?? 'qwen3.5:9b'})`,
    ),
    dim(`  Туннель: cloudflared tunnel --url http://localhost:${webPort}`),
    dim('  Остановить все: Ctrl+C'),
    '',
  );
  process.stdout.write(lines.join('\n') + '\n');
}

function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal)
    .map((item) => item.address);
}

function stop(code) {
  if (stopping) return;
  stopping = true;
  httpServer?.close();
  for (const child of children) kill(child);
  setTimeout(() => process.exit(code), 1500).unref();
  Promise.all(children.map((child) => exited(child))).then(() => process.exit(code));
}

function kill(child) {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (isWindows) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    //группа уже завершилась
  }
}

function exited(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolveExit) => child.once('exit', resolveExit));
}
