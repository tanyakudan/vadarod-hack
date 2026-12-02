//запуск имитации, Демобанк и Второй банк в одном процессе на двух портах и одной базе SQLite
import { readRuntimeConfig } from './config.ts';
import { BankContext } from './sandboxes.ts';
import { buildDemoBank } from './server.ts';
import { buildSecondBank } from './second/server.ts';

let ctx: BankContext | undefined;

try {
  const config = readRuntimeConfig();
  ctx = new BankContext({
    dbPath: config.dbPath,
    dataDir: config.dataDir,
    logDir: config.logDir,
    demoMode: config.demoMode,
    maxSandboxes: config.maxSandboxes,
    bankDayEnd: config.bankDayEnd,
    acceptDelayMs: config.acceptDelayMs,
    executeDelayMs: config.executeDelayMs,
  });
  const demo = buildDemoBank(ctx);
  const second = buildSecondBank(ctx);

  await demo.listen({ host: config.host, port: config.port });
  await second.listen({ host: config.host, port: config.secondPort });

  //по Ctrl+C закрываем порты и базу сами, иначе на Windows они иногда остаются занятыми до перезагрузки
  const stop = async () => {
    await Promise.allSettled([demo.close(), second.close()]);
    ctx?.close();
    process.exit(0);
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  ctx?.close();
  //адреса печатает scripts/dev.mjs, а сюда попадаем, если неверен .env или занят порт
  process.stderr.write(
    `Банк не запустился. ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
}
