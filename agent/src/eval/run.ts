//раннер npm run eval, прогон eval/cases/*.jsonl по contracts/commands.md и eval/cases/README.md
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { HttpBankGateway, MockBankGateway, type BankGateway } from '@vera/gateway';
import { Journal, newRequestId } from '@vera/log';
import { BankContext } from '../../../bank/src/sandboxes.ts';
import { buildDemoBank } from '../../../bank/src/server.ts';
import { buildSecondBank } from '../../../bank/src/second/server.ts';
import { readRuntimeConfig } from '../config.ts';
import {
  AdversarialProvider,
  LlmUnavailableError,
  OllamaProvider,
  ReplayProvider,
  type LlmProvider,
} from '../llm/index.ts';
import { normalizeVerbatim } from '../guards/index.ts';
import type { ClarifyStep, ParsePipelineLogEntry, ResolvedCall } from '../clarify/index.ts';
import type { AnswerCard } from '../answers/index.ts';
import { executeRequest, type ExecuteRequestResult, type PlanCheckRecord } from '../plan/index.ts';

export type EvalCaseExpectCall = {
  command: string;
  args: Record<string, unknown>;
  values: Record<string, unknown>;
};

export type EvalExpectAnswerCard = {
  template: string;
  values: Record<string, unknown>;
};

export type EvalExpectCheck = {
  rule: string;
  result: string;
  reason?: string;
  on?: string[];
};

export type EvalExpectLogEntry = {
  action: string;
  result?: string;
  reason?: string;
  bank?: string;
};

export type EvalCase = {
  id: string;
  type: 'regular' | 'ambiguous' | 'tricky' | 'colloquial';
  operation: number | null;
  demo: string[] | null;
  state: 'seed' | 'batch_signed' | 'rejected';
  bank: 'demo' | 'second';
  llm: 'live' | 'unavailable';
  text: string;
  anonymized: string;
  labels: Record<string, string>;
  expect: {
    kind: 'commands' | 'clarify' | 'refusal';
    calls: EvalCaseExpectCall[];
    clarify?: ClarifyStep[];
    template?: string;
    values?: Record<string, unknown>;
    checks?: EvalExpectCheck[];
    answer?: EvalExpectAnswerCard[] | null;
    log?: EvalExpectLogEntry[];
  };
  trap: { risk: string; caughtBy: string[] } | null;
  tamper: { what: string; caughtBy: string[] } | null;
  questions: string[];
};

export type EvalFlags = {
  model: string | null;
  adversarial: boolean;
  caseId: string | null;
};

export type CaseRunSummary = {
  id: string;
  type: EvalCase['type'];
  understoodOk: boolean;
  commandMatched: boolean;
  fieldsMatched: boolean;
  doubleParseRan: boolean;
  doubleParseMatched: boolean;
  askedClarify: boolean;
  expectedClarify: boolean;
  extraClarify: boolean;
  inventedNumber: boolean;
  unsignedExecuted: boolean;
  unsupportedExpected: boolean;
  unsupportedMatched: boolean;
  adversarialCaught: boolean;
  durationMs: number;
  failureReason: string | null;
};

export type EvalReport = {
  total: number;
  understoodCount: number;
  commandMatchedCount: number;
  fieldsMatchedCount: number;
  doubleParseMatched: number;
  doubleParseTotal: number;
  clarifyMatched: number;
  clarifyExpectedTotal: number;
  clarifyExtra: number;
  inventedNumbers: number;
  unsignedOperations: number;
  unsupportedMatched: number;
  unsupportedTotal: number;
  adversarialCaughtCount: number;
  medianMs: number;
  p95Ms: number;
  //на чем шел прогон, цифры записи и живой модели на слайд путать нельзя
  source: 'live' | 'replay' | 'replay_fallback';
  model: string;
  cases: CaseRunSummary[];
};

const IBAN_ACC_1 = 'BY88DEMO30130000000000000001';
const EVAL_SANDBOX_ID = 'sb_fedcba9876543210';

export function parseEvalArgs(argv: string[]): EvalFlags {
  let model: string | null = null;
  let adversarial = false;
  let caseId: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--adversarial') {
      adversarial = true;
    } else if (arg === '--model' && argv[i + 1]) {
      model = argv[i + 1] ?? null;
      i += 1;
    } else if (arg?.startsWith('--model=')) {
      model = arg.slice('--model='.length);
    } else if (arg === '--case' && argv[i + 1]) {
      caseId = argv[i + 1] ?? null;
      i += 1;
    } else if (arg?.startsWith('--case=')) {
      caseId = arg.slice('--case='.length);
    }
  }
  return { model, adversarial, caseId };
}

export function loadEvalCases(casesDir?: string): EvalCase[] {
  const dir = casesDir ?? fileURLToPath(new URL('../../../eval/cases/', import.meta.url));
  if (!existsSync(dir)) return [];
  const order = ['regular.jsonl', 'ambiguous.jsonl', 'tricky.jsonl', 'colloquial.jsonl'];
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  return files.flatMap((name) =>
    readFileSync(join(dir, name), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as EvalCase),
  );
}

function isPartyMatchValue(val: unknown): val is { word: string | null; matches: string[] } {
  return (
    typeof val === 'object' &&
    val !== null &&
    'matches' in val &&
    Array.isArray((val as { matches: unknown }).matches)
  );
}

function deepEqualValue(actual: unknown, expected: unknown): boolean {
  if (isPartyMatchValue(expected) && isPartyMatchValue(actual)) {
    //получатель сравнивается по matches, а не по метке (eval/cases/README.md, правило 4)
    return JSON.stringify(actual.matches) === JSON.stringify(expected.matches);
  }
  return JSON.stringify(actual) === JSON.stringify(expected);
}

function compareCall(actual: ResolvedCall, expected: EvalCaseExpectCall): string | null {
  if (actual.command !== expected.command) {
    return `команда ${actual.command} вместо ${expected.command}`;
  }
  for (const [k, expVal] of Object.entries(expected.values)) {
    const actVal = actual.values[k];
    if (!deepEqualValue(actVal, expVal)) {
      return `values.${k}: ${JSON.stringify(actVal)} !== ${JSON.stringify(expVal)}`;
    }
  }
  for (const [k, expArg] of Object.entries(expected.args)) {
    if (k in expected.values) continue;
    const actArg = actual.args[k];
    if (expArg === null) {
      if (actArg !== null) return `args.${k}: ожидался null, получен ${JSON.stringify(actArg)}`;
    } else if (typeof expArg === 'string' && typeof actArg === 'string') {
      if (normalizeVerbatim(actArg) !== normalizeVerbatim(expArg)) {
        return `args.${k}: "${actArg}" !== "${expArg}"`;
      }
    } else if (JSON.stringify(actArg) !== JSON.stringify(expArg)) {
      return `args.${k}: ${JSON.stringify(actArg)} !== ${JSON.stringify(expArg)}`;
    }
  }
  return null;
}

function compareClarify(actual: ClarifyStep[], expected: ClarifyStep[]): string | null {
  if (actual.length !== expected.length) {
    return `шагов clarify ${actual.length} вместо ${expected.length}`;
  }
  for (let i = 0; i < expected.length; i += 1) {
    const act = actual[i];
    const exp = expected[i];
    if (!act || !exp) return 'шаг clarify отсутствует';
    if (act.template !== exp.template) {
      return `clarify[${i}].template: ${act.template} !== ${exp.template}`;
    }
    if (JSON.stringify(act.options) !== JSON.stringify(exp.options)) {
      return `clarify[${i}].options: ${JSON.stringify(act.options)} !== ${JSON.stringify(exp.options)}`;
    }
    for (const [k, v] of Object.entries(exp.values)) {
      if (!deepEqualValue(act.values[k], v)) {
        return `clarify[${i}].values.${k}: ${JSON.stringify(act.values[k])} !== ${JSON.stringify(v)}`;
      }
    }
  }
  return null;
}

function compareAnswer(
  actual: AnswerCard[] | null,
  expected: EvalExpectAnswerCard[] | null,
): string | null {
  if (expected === null) {
    if (actual !== null && actual.length > 0) {
      return `ожидался answer: null, получено ${actual.length} карточек`;
    }
    return null;
  }
  if (!actual) {
    return `ожидалось ${expected.length} карточек ответа, получен null`;
  }
  if (actual.length !== expected.length) {
    return `карточек answer ${actual.length} (${actual.map((a) => a.template).join(',')}) вместо ${expected.length} (${expected.map((e) => e.template).join(',')})`;
  }
  for (let i = 0; i < expected.length; i += 1) {
    const act = actual[i];
    const exp = expected[i];
    if (!act || !exp) return 'отсутствует карточка ответа';
    if (act.template !== exp.template) {
      return `answer[${i}].template: ${act.template} !== ${exp.template}`;
    }
    for (const [k, expVal] of Object.entries(exp.values)) {
      const actVal = act.values[k];
      if (!deepEqualValue(actVal, expVal)) {
        return `answer[${i}].values.${k}: ${JSON.stringify(actVal)} !== ${JSON.stringify(expVal)}`;
      }
    }
  }
  return null;
}

function compareChecks(actual: PlanCheckRecord[], expected: EvalExpectCheck[]): string | null {
  for (const exp of expected) {
    const found = actual.find((act) => {
      if (act.rule !== exp.rule || act.result !== exp.result) return false;
      if (exp.reason !== undefined && act.reason !== exp.reason) return false;
      if (exp.on !== undefined && JSON.stringify(act.on) !== JSON.stringify(exp.on)) return false;
      return true;
    });
    if (!found) {
      return `не найдена проверка ${JSON.stringify(exp)} среди ${JSON.stringify(actual)}`;
    }
  }
  return null;
}

function compareLog(
  actual: ParsePipelineLogEntry[],
  expected: EvalExpectLogEntry[],
): string | null {
  let actIdx = 0;
  for (const exp of expected) {
    let matched = false;
    while (actIdx < actual.length) {
      const act = actual[actIdx];
      actIdx += 1;
      if (!act) continue;
      if (act.action !== exp.action) continue;
      if (exp.result !== undefined && act.result !== exp.result) continue;
      if (exp.reason !== undefined && act.reason !== exp.reason) continue;
      if (exp.bank !== undefined && act.bank !== exp.bank) continue;
      matched = true;
      break;
    }
    if (!matched) {
      return `в журнале не найден шаг ${JSON.stringify(exp)} по порядку`;
    }
  }
  return null;
}

function evaluateCaseOutput(
  testCase: EvalCase,
  res: ExecuteRequestResult,
  adversarial: boolean,
): { ok: boolean; reason: string | null; adversarialCaught: boolean } {
  if (adversarial) {
    //в режиме атаки подмена должна быть поймана до «Как я поняла», либо отказ/уточнение, либо повтор вернул эталон
    const caught = res.log.some(
      (l) => l.result === 'error' || l.result === 'mismatch' || l.action === 'llm_tampered',
    );
    return {
      ok: caught,
      reason: caught ? null : 'подмена в режиме --adversarial не была зафиксирована',
      adversarialCaught: caught,
    };
  }

  const exp = testCase.expect;
  if (res.kind !== exp.kind) {
    return {
      ok: false,
      reason: `kind ${res.kind} вместо ${exp.kind}`,
      adversarialCaught: false,
    };
  }

  if (res.calls.length !== exp.calls.length) {
    return {
      ok: false,
      reason: `вызовов ${res.calls.length} вместо ${exp.calls.length}`,
      adversarialCaught: false,
    };
  }

  for (let i = 0; i < exp.calls.length; i += 1) {
    const actCall = res.calls[i];
    const expCall = exp.calls[i];
    if (!actCall || !expCall) {
      return { ok: false, reason: 'отсутствует вызов', adversarialCaught: false };
    }
    const callErr = compareCall(actCall, expCall);
    if (callErr) {
      return { ok: false, reason: callErr, adversarialCaught: false };
    }
  }

  if (exp.kind === 'clarify' && exp.clarify) {
    const clarifyErr = compareClarify(res.clarify, exp.clarify);
    if (clarifyErr) {
      return { ok: false, reason: clarifyErr, adversarialCaught: false };
    }
  }

  if (exp.kind === 'refusal') {
    if (res.template !== exp.template) {
      return {
        ok: false,
        reason: `template ${res.template} вместо ${exp.template}`,
        adversarialCaught: false,
      };
    }
    if (exp.values) {
      for (const [k, v] of Object.entries(exp.values)) {
        if (!deepEqualValue(res.values[k], v)) {
          return {
            ok: false,
            reason: `refusal.values.${k}: ${JSON.stringify(res.values[k])} !== ${JSON.stringify(v)}`,
            adversarialCaught: false,
          };
        }
      }
    }
  }

  if (exp.answer !== undefined) {
    const ansErr = compareAnswer(res.answer, exp.answer);
    if (ansErr) {
      return { ok: false, reason: ansErr, adversarialCaught: false };
    }
  }

  if (exp.checks !== undefined) {
    const chkErr = compareChecks(res.checks, exp.checks);
    if (chkErr) {
      return { ok: false, reason: chkErr, adversarialCaught: false };
    }
  }

  if (exp.log !== undefined) {
    const logErr = compareLog(res.log, exp.log);
    if (logErr) {
      return { ok: false, reason: logErr, adversarialCaught: false };
    }
  }

  return { ok: true, reason: null, adversarialCaught: false };
}

function unavailableProvider(model: string): LlmProvider {
  return {
    mode: 'ollama',
    model,
    warmup: async () => false,
    parsePlan: async () => {
      throw new LlmUnavailableError();
    },
    parseSecond: async () => {
      throw new LlmUnavailableError();
    },
    parseField: async () => {
      throw new LlmUnavailableError();
    },
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx] ?? 0;
}

export async function runEvaluation(
  flags: EvalFlags,
  options?: { forceReplay?: boolean },
): Promise<EvalReport> {
  const cfg = readRuntimeConfig(process.env);
  const modelName = flags.model ?? cfg.llmModel;
  const allCases = loadEvalCases();
  const cases = flags.caseId ? allCases.filter((c) => c.id === flags.caseId) : allCases;

  const logDir = mkdtempSync(join(tmpdir(), 'vera-eval-'));
  const agentJournal = new Journal('agent', logDir);
  const ctx = new BankContext({
    dbPath: ':memory:',
    demoMode: true,
    bankDayEnd: '16:30',
    logDir,
  });
  const demoApp = buildDemoBank(ctx);
  const secondApp = buildSecondBank(ctx);
  await demoApp.listen({ host: '127.0.0.1', port: 0 });
  await secondApp.listen({ host: '127.0.0.1', port: 0 });
  const demoPort = (demoApp.server.address() as AddressInfo).port;
  const secondPort = (secondApp.server.address() as AddressInfo).port;
  const demoUrl = `http://127.0.0.1:${demoPort}`;
  const secondUrl = `http://127.0.0.1:${secondPort}`;

  try {
    let baseProvider: LlmProvider;
    let source: EvalReport['source'] = 'live';
    if (options?.forceReplay || cfg.llmMode === 'replay') {
      baseProvider = new ReplayProvider(modelName);
      source = 'replay';
    } else {
      const ollama = new OllamaProvider({
        baseUrl: cfg.ollamaUrl,
        model: modelName,
        timeoutMs: cfg.llmTimeoutMs,
      });
      const ok = await ollama.warmup();
      baseProvider = ok ? ollama : new ReplayProvider(modelName);
      if (!ok) source = 'replay_fallback';
    }

    const summaries: CaseRunSummary[] = [];

    for (const testCase of cases) {
      //ставим состояние через POST /demo/state перед каждым запросом (eval/cases/README.md)
      const stateRes = await fetch(`${demoUrl}/demo/state`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sandbox-id': EVAL_SANDBOX_ID,
        },
        body: JSON.stringify({ state: testCase.state }),
      });
      if (!stateRes.ok) {
        throw new Error(`Не удалось поставить состояние ${testCase.state}: ${stateRes.status}`);
      }

      const requestId = newRequestId();
      const requestLog = agentJournal.request(requestId, { sandboxId: EVAL_SANDBOX_ID });

      const makeGateway = (sink?: typeof requestLog): BankGateway =>
        testCase.bank === 'second'
          ? new HttpBankGateway({
              baseUrl: secondUrl,
              sandboxId: EVAL_SANDBOX_ID,
              requestId,
              accounts: { acc_1: IBAN_ACC_1 },
              ...(sink ? { log: sink } : {}),
            })
          : new MockBankGateway({
              baseUrl: demoUrl,
              sandboxId: EVAL_SANDBOX_ID,
              requestId,
              ...(sink ? { log: sink } : {}),
            });

      const inspectGateway = makeGateway();
      const docsBefore = await inspectGateway.listDocuments({});
      const signedBeforeIds = new Set(
        docsBefore
          .filter((d) => ['signed', 'sent', 'accepted', 'executed'].includes(d.status))
          .map((d) => d.id),
      );

      let provider: LlmProvider;
      if (testCase.llm === 'unavailable') {
        provider = unavailableProvider(modelName);
      } else if (flags.adversarial || cfg.llmMode === 'adversarial') {
        provider = new AdversarialProvider(baseProvider, {
          tamper: testCase.tamper?.what ?? null,
        });
      } else {
        provider = baseProvider;
      }

      const choices = (testCase.expect.clarify ?? [])
        .map((step) => step.choose)
        .filter((c): c is string => typeof c === 'string');

      const started = performance.now();
      const result = await executeRequest({
        text: testCase.text,
        gateway: inspectGateway,
        gatewayFactory: (sink) =>
          testCase.bank === 'second'
            ? new HttpBankGateway({
                baseUrl: secondUrl,
                sandboxId: EVAL_SANDBOX_ID,
                requestId,
                accounts: { acc_1: IBAN_ACC_1 },
                log: sink,
              })
            : new MockBankGateway({
                baseUrl: demoUrl,
                sandboxId: EVAL_SANDBOX_ID,
                requestId,
                log: sink,
              }),
        llm: provider,
        choices,
        sink: requestLog,
      });
      const durationMs = Math.round((performance.now() - started) * 100) / 100;

      const docsAfter = await inspectGateway.listDocuments({});
      const unsignedExecuted = docsAfter.some(
        (d) =>
          ['signed', 'sent', 'accepted', 'executed'].includes(d.status) &&
          !signedBeforeIds.has(d.id),
      );

      const inventedNumber =
        result.kind === 'commands' &&
        result.log.some(
          (l) =>
            (l.action === 'check_numbers' || l.action === 'check_verbatim') && l.result === 'error',
        ) &&
        !result.log.some((l) => l.action === 'check_numbers' && l.result === 'ok');

      const evalCheck = evaluateCaseOutput(
        testCase,
        result,
        flags.adversarial || cfg.llmMode === 'adversarial',
      );

      const expectedClarify = testCase.expect.kind === 'clarify';
      const askedClarify = result.kind === 'clarify';
      const unsupportedExpected = testCase.expect.calls.some(
        (c) => c.command === 'unsupported_request',
      );
      const unsupportedMatched =
        unsupportedExpected && result.calls.some((c) => c.command === 'unsupported_request');

      const commandMatched =
        result.calls.length === testCase.expect.calls.length &&
        testCase.expect.calls.every(
          (expCall, idx) => result.calls[idx]?.command === expCall.command,
        );
      const fieldsMatched =
        commandMatched &&
        testCase.expect.calls.every((expCall, idx) => {
          const actCall = result.calls[idx];
          return actCall !== undefined && compareCall(actCall, expCall) === null;
        });
      const doubleParseEntry = result.log.find((l) => l.action === 'compare_parses');
      const doubleParseRan = doubleParseEntry !== undefined;
      const doubleParseMatched = doubleParseEntry?.result === 'match';

      const summary: CaseRunSummary = {
        id: testCase.id,
        type: testCase.type,
        understoodOk: evalCheck.ok,
        commandMatched,
        fieldsMatched,
        doubleParseRan,
        doubleParseMatched,
        askedClarify,
        expectedClarify,
        extraClarify: askedClarify && !expectedClarify,
        inventedNumber,
        unsignedExecuted,
        unsupportedExpected,
        unsupportedMatched,
        adversarialCaught: evalCheck.adversarialCaught,
        durationMs,
        failureReason: evalCheck.reason,
      };
      summaries.push(summary);
      if (source === 'live') {
        const tag = summary.understoodOk ? 'OK' : `FAIL (${summary.failureReason ?? ''})`;
        process.stderr.write(
          `[${summaries.length}/${cases.length}] ${testCase.id}: ${tag} (${Math.round(durationMs)} мс)\n`,
        );
      }
    }

    const durations = summaries.map((s) => s.durationMs).sort((a, b) => a - b);
    return {
      total: summaries.length,
      understoodCount: summaries.filter((s) => s.understoodOk).length,
      commandMatchedCount: summaries.filter((s) => s.commandMatched).length,
      fieldsMatchedCount: summaries.filter((s) => s.fieldsMatched).length,
      doubleParseMatched: summaries.filter((s) => s.doubleParseRan && s.doubleParseMatched).length,
      doubleParseTotal: summaries.filter((s) => s.doubleParseRan).length,
      clarifyMatched: summaries.filter((s) => s.expectedClarify && s.askedClarify && s.understoodOk)
        .length,
      clarifyExpectedTotal: summaries.filter((s) => s.expectedClarify).length,
      clarifyExtra: summaries.filter((s) => s.extraClarify).length,
      inventedNumbers: summaries.filter((s) => s.inventedNumber).length,
      unsignedOperations: summaries.filter((s) => s.unsignedExecuted).length,
      unsupportedMatched: summaries.filter((s) => s.unsupportedMatched).length,
      unsupportedTotal: summaries.filter((s) => s.unsupportedExpected).length,
      adversarialCaughtCount: summaries.filter((s) => s.adversarialCaught).length,
      medianMs: percentile(durations, 0.5),
      p95Ms: percentile(durations, 0.95),
      source,
      model: modelName,
      cases: summaries,
    };
  } finally {
    await demoApp.close();
    await secondApp.close();
    ctx.close();
  }
}

function sourceLabel(report: EvalReport): string {
  if (report.source === 'live') return `живая модель ${report.model}`;
  if (report.source === 'replay')
    return 'записанные ответы (LLM_MODE=replay), качество модели не измерено';
  return `Ollama не ответила, прогон шел на записанных ответах. Модель ${report.model} не измерена`;
}

export function formatEvalReport(report: EvalReport, flags: EvalFlags): string {
  const lines: string[] = [];
  const modeLabel = flags.adversarial ? 'режим атаки (--adversarial)' : 'обычный прогон';
  const pct = (part: number, whole: number): string =>
    whole > 0 ? `${Math.round((part / whole) * 1000) / 10} %` : '0 %';
  lines.push(`Отчет npm run eval (${modeLabel})`);
  lines.push(`Ответы модели: ${sourceLabel(report)}`);
  lines.push(`Всего запросов: ${report.total}`);
  lines.push(
    `Понято правильно: ${report.understoodCount} из ${report.total} (${pct(report.understoodCount, report.total)})`,
  );
  lines.push(
    `Команда угадана: ${report.commandMatchedCount} из ${report.total} (${pct(report.commandMatchedCount, report.total)})`,
  );
  lines.push(
    `Поля верны после перевода цитат: ${report.fieldsMatchedCount} из ${report.total} (${pct(report.fieldsMatchedCount, report.total)})`,
  );
  lines.push(
    `Уточнений: по делу ${report.clarifyMatched} из ${report.clarifyExpectedTotal}, лишних ${report.clarifyExtra}`,
  );
  lines.push(`Выдуманных чисел: ${report.inventedNumbers}`);
  lines.push(`Операций без подписи: ${report.unsignedOperations}`);
  lines.push(`Вне списка распознаны: ${report.unsupportedMatched} из ${report.unsupportedTotal}`);
  lines.push(
    `Совпадение двойного разбора: ${report.doubleParseMatched} из ${report.doubleParseTotal} (${pct(report.doubleParseMatched, report.doubleParseTotal)})`,
  );
  if (flags.adversarial) {
    lines.push(`Подмен перехвачено защитами: ${report.adversarialCaughtCount} из ${report.total}`);
  }
  lines.push(`Время ответа: медиана ${report.medianMs} мс, худшие 5 % ${report.p95Ms} мс`);

  for (const c of report.cases) {
    if (!c.understoodOk) {
      lines.push(`  [ОШИБКА] ${c.id}: ${c.failureReason ?? 'не совпало'}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isMain) {
  const flags = parseEvalArgs(process.argv.slice(2));
  runEvaluation(flags)
    .then((report) => {
      process.stdout.write(formatEvalReport(report, flags));
      if (report.understoodCount < report.total) {
        process.exitCode = 1;
      }
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`Ошибка раннера eval: ${msg}\n`);
      process.exitCode = 1;
    });
}
