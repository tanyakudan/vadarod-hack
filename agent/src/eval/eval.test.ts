//тесты раннера npm run eval: прогон 50 запросов, фильтрация по --case и режим --adversarial
import { describe, expect, it } from 'vitest';
import { formatEvalReport, loadEvalCases, parseEvalArgs, runEvaluation } from './run.ts';

describe('npm run eval раннер', () => {
  it('читает все 50 запросов из eval/cases/*.jsonl', () => {
    const cases = loadEvalCases();
    expect(cases).toHaveLength(50);
  });

  it('разбирает флаги --model, --adversarial и --case', () => {
    const flags = parseEvalArgs(['--model', 'qwen2.5:14b', '--adversarial', '--case', 'amb-tax']);
    expect(flags).toEqual({
      model: 'qwen2.5:14b',
      adversarial: true,
      caseId: 'amb-tax',
    });
  });

  it('проходит все 50 запросов в режиме replay со 100 % совпадением команд, values и clarify', async () => {
    const report = await runEvaluation(
      { model: null, adversarial: false, caseId: null },
      { forceReplay: true },
    );
    expect(report.total).toBe(50);
    expect(report.understoodCount).toBe(50);
    expect(report.clarifyMatched).toBe(9);
    expect(report.clarifyExpectedTotal).toBe(9);
    expect(report.clarifyExtra).toBe(0);
    expect(report.inventedNumbers).toBe(0);
    expect(report.unsignedOperations).toBe(0);
    expect(report.unsupportedMatched).toBe(4);
    expect(report.unsupportedTotal).toBe(4);
    //цифры записи не должны выдавать себя за замер модели
    expect(report.source).toBe('replay');
    expect(formatEvalReport(report, { model: null, adversarial: false, caseId: null })).toContain(
      'Ответы модели: записанные ответы',
    );
  });

  it('ловит все подмены в режиме --adversarial', async () => {
    const report = await runEvaluation(
      { model: null, adversarial: true, caseId: null },
      { forceReplay: true },
    );
    expect(report.total).toBe(50);
    expect(report.adversarialCaughtCount).toBe(50);
    expect(report.unsignedOperations).toBe(0);
  });
});
