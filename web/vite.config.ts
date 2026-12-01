//интерфейс Демобанка с Верой. Наружу смотрит только он: банк и Вера доступны лишь с ноутбука,
//поэтому все запросы к ним идут через прокси этого сервера (docs/plan/app-build.md, «Как устроено на ноутбуке»)
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { tokensCss } from './tokens-css.ts';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const tokensPath = fileURLToPath(new URL('../docs/design/tokens.json', import.meta.url));
const TOKENS_ID = 'virtual:tokens.css';

//токены дизайна приходят в интерфейс модулем virtual:tokens.css, собранным из docs/design/tokens.json.
//Файл токенов под наблюдением: поправили значение – страница обновилась без перезапуска
function tokens(): Plugin {
  return {
    name: 'vera-tokens',
    resolveId: (id) => (id === TOKENS_ID ? TOKENS_ID : null),
    load: (id) => (id === TOKENS_ID ? tokensCss(tokensPath) : null),
    configureServer(server) {
      server.watcher.add(tokensPath);
      server.watcher.on('change', (file) => {
        if (file !== tokensPath) return;
        const mod = server.moduleGraph.getModuleById(TOKENS_ID);
        if (mod) server.reloadModule(mod);
      });
    },
  };
}

//путь /health отвечает сам Vite, без прокси: так scripts/dev.mjs видит, что поднялся именно интерфейс
function health(): Plugin {
  return {
    name: 'vera-health',
    configureServer(server) {
      server.middlewares.use('/health', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ status: 'ok', service: 'web' }));
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  //общий .env лежит в корне. Третий аргумент '' читает все переменные, но в браузер Vite
  //по-прежнему отдает только VITE_*, порты и имя модели туда не попадают
  const env = loadEnv(mode, repoRoot, '');
  const veraUrl = env.VERA_URL ?? 'http://127.0.0.1:4020';

  return {
    envDir: repoRoot,
    plugins: [react(), health(), tokens()],
    //в демо-режиме банк требует номер песочницы с каждым запросом: интерфейс узнает о режиме из того же DEMO_MODE
    define: {
      'import.meta.env.VITE_DEMO_MODE': JSON.stringify(env.DEMO_MODE ?? '0'),
    },
    server: {
      host: env.WEB_HOST ?? '0.0.0.0',
      port: Number(env.WEB_PORT ?? 5173),
      //занятый порт – ошибка, а не тихий переезд на 5174: адрес туннеля и QR-код смотрят на 5173
      strictPort: true,
      //путь /api/bank тоже ведет в Веру: шлюз живет там, см. contracts/README.md, «Где что работает»
      proxy: {
        '/api/vera': { target: veraUrl, changeOrigin: true },
        '/api/bank': { target: veraUrl, changeOrigin: true },
      },
    },
  };
});
