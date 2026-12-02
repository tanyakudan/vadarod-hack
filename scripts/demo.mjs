//npm run demo: сборка интерфейса, банк, Вера и раздача собранного интерфейса с прокси /api
//с одного порта 0.0.0.0:5173 в режиме DEMO_MODE=1 и прогрев модели перед показом.
//Общий код запуска процессов и проверки портов живет в scripts/runner.mjs
import { spawnSync } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { extname, join, resolve } from 'node:path';
import {
  backendParts,
  checkNode,
  createRunner,
  dim,
  ensurePortsFree,
  loadEnv,
  printAddresses,
  root,
  viteBin,
  waitHealthy,
} from './runner.mjs';

const MIME = {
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
  '.woff': 'font/woff',
};

checkNode();
loadEnv();

//в режиме показа всегда включены песочницы устройств и панель демо; по умолчанию берем установленную qwen3:4b-instruct
const env = {
  ...process.env,
  DEMO_MODE: '1',
  LLM_MODEL: process.env.LLM_MODEL ?? 'qwen3:4b-instruct-2507-q4_K_M',
};
const webHost = env.WEB_HOST ?? '0.0.0.0';
const webPort = Number(env.WEB_PORT ?? '5173');
const veraUrl = new URL(env.VERA_URL ?? `http://127.0.0.1:${env.VERA_PORT ?? '4020'}`);
const distDir = resolve(root, 'web', 'dist');

const parts = backendParts(env, { watch: false });
const webCheck = { label: 'Интерфейс', host: webHost, port: String(webPort) };
const checks = [...parts.flatMap((part) => part.checks), webCheck];

await ensurePortsFree(checks);
buildWeb();

let webServer;
const runner = createRunner(env, {
  onStop: () => webServer?.close(),
});

for (const part of parts) runner.start(part);
webServer = startWebServer();

try {
  await Promise.all(checks.map((check) => waitHealthy(check, runner.isStopping)));
  await warmupModel();
  printAddresses(checks, env, [
    dim('  Режим показа: DEMO_MODE=1 (у каждого устройства своя песочница)'),
    dim(`  Туннель HTTPS: cloudflared tunnel --url http://localhost:${webPort}`),
  ]);
} catch (error) {
  process.stderr.write(`\n${error.message}\n`);
  runner.stop(1);
}

function buildWeb() {
  process.stdout.write(dim('Сборка интерфейса web/dist...\n'));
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

//раздаем собранный интерфейс и проксируем /api в Веру без буферизации, чтобы поток SSE не застревал
function startWebServer() {
  const server = createServer((req, res) => {
    const rawUrl = req.url ?? '/';
    const pathname = rawUrl.split('?')[0] ?? '/';

    if (pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ status: 'ok', service: 'web' }));
      return;
    }

    if (pathname.startsWith('/api/vera') || pathname.startsWith('/api/bank')) {
      proxyToVera(req, res, rawUrl);
      return;
    }

    serveStatic(req, res, pathname);
  });

  server.listen(webPort, webHost);
  return server;
}

function proxyToVera(req, res, rawUrl) {
  const upstream = httpRequest(
    {
      hostname: veraUrl.hostname,
      port: veraUrl.port || 80,
      path: rawUrl,
      method: req.method,
      headers: { ...req.headers, host: veraUrl.host },
    },
    (upRes) => {
      const headers = { ...upRes.headers };
      if (String(headers['content-type'] ?? '').includes('text/event-stream')) {
        headers['x-accel-buffering'] = 'no';
        headers['cache-control'] = 'no-cache, no-transform';
      }
      res.writeHead(upRes.statusCode ?? 502, headers);
      upRes.pipe(res);
    },
  );

  upstream.on('error', () => {
    if (res.headersSent) {
      res.end();
      return;
    }
    res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: { code: 'bank_unavailable' } }));
  });

  //если браузер закрыл соединение (например, нажали «Остановить»), сразу обрываем запрос к Вере
  res.on('close', () => {
    if (!res.writableEnded) upstream.destroy();
  });

  req.pipe(upstream);
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    res.end();
    return;
  }

  const decoded = decodeURIComponent(pathname);
  const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  let filePath = resolve(distDir, rel);

  //защита от выхода за пределы web/dist и SPA-маршруты на index.html
  if (!filePath.startsWith(distDir) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(distDir, 'index.html');
  }

  const ext = extname(filePath).toLowerCase();
  const contentType = MIME[ext] ?? 'application/octet-stream';
  const cacheControl =
    filePath.includes(`${resolve(distDir, 'assets')}`) && ext !== '.html'
      ? 'public, max-age=31536000, immutable'
      : 'no-cache';

  res.writeHead(200, {
    'content-type': contentType,
    'cache-control': cacheControl,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

//прогрев модели до первого запроса жюри: Ollama заранее загрузит веса в память
async function warmupModel() {
  const mode = env.LLM_MODE ?? 'ollama';
  if (mode === 'replay') {
    process.stdout.write(dim('Режим модели: replay (записанные ответы, прогрев не нужен)\n'));
    return;
  }
  process.stdout.write(dim(`Прогрев модели ${env.LLM_MODEL ?? 'qwen2.5:14b'}...\n`));
  try {
    const res = await fetch(`${veraUrl.origin}/api/vera/warmup`, { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.ok) {
      process.stdout.write(dim('Модель прогрета и готова к работе\n'));
    } else {
      process.stdout.write(
        dim('Модель не ответила на прогрев: проверьте Ollama или запустите с LLM_MODE=replay\n'),
      );
    }
  } catch {
    process.stdout.write(
      dim('Прогрев не удался: проверьте Ollama или запустите с LLM_MODE=replay\n'),
    );
  }
}
