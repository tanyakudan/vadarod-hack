//запуск имитации: Демобанк и Второй банк в одном процессе на двух портах.
//Один процесс, потому что в С17 оба банка встанут на одну базу SQLite, а писатель у базы должен быть один
import { readConfig } from './config.ts';
import { buildDemoBank } from './server.ts';
import { buildSecondBank } from './second/server.ts';

const demo = buildDemoBank();
const second = buildSecondBank();

try {
  const config = readConfig();
  await demo.listen({ host: config.host, port: config.port });
  await second.listen({ host: config.host, port: config.secondPort });
} catch (error) {
  //адреса печатает scripts/dev.mjs, а сюда попадаем, если неверен .env или занят порт
  process.stderr.write(
    `Банк не запустился. ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
}

//по Ctrl+C закрываем порты сами, иначе на Windows они иногда остаются занятыми до перезагрузки
const stop = async () => {
  await Promise.allSettled([demo.close(), second.close()]);
  process.exit(0);
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
