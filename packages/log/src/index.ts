//структурированный журнал, одна строка JSON на шаг и цепочка хешей, contracts/log-format.md.
//console.log в коде запрещен, шаги пишутся только отсюда (AGENTS.md, раздел 9)
export * from './record.ts';
export * from './chain.ts';
export * from './pii.ts';
export * from './writer.ts';
export * from './reader.ts';
