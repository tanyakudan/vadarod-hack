//уточнения по одному вопросу в порядке полей схемы и перевод цитат в значения (contracts/commands.md, разделы 2-7)
import type { BankGateway } from '@vera/gateway';
import type { PaymentDocument, TaxItem } from '@vera/domain';
import { anonymize, resolveLabelOrWord, type LabelMap } from '../privacy/index.ts';
import { requiresDoubleParse, validatePlanCalls, type CommandCall } from '../commands/index.ts';
import {
  checkInjection,
  checkLabels,
  checkNumbers,
  checkVerbatim,
  compareParses,
  formatPurposeText,
  parseAmount,
  resolveComparePeriods,
  resolveDate,
  resolveFirstScheduleDate,
  resolvePeriod,
} from '../guards/index.ts';
import { LlmUnavailableError, type LlmProvider, type RawToolCall } from '../llm/index.ts';

export type ClarifyStep = {
  template: string;
  options: string[] | null;
  values: Record<string, unknown>;
  choose?: string;
};

export type ResolvedCall = {
  command: CommandCall['command'];
  args: Record<string, unknown>;
  values: Record<string, unknown>;
};

export type ParsePipelineLogEntry = {
  action: string;
  result?: string;
  reason?: string;
  ruleId?: number;
  field?: string;
  what?: string;
  bank?: string;
};

export type ParsePipelineResult = {
  kind: 'commands' | 'clarify' | 'refusal';
  anonymized: string;
  labels: LabelMap;
  calls: ResolvedCall[];
  clarify: ClarifyStep[];
  template: string | null;
  values: Record<string, unknown>;
  log: ParsePipelineLogEntry[];
};

const TAX_SYNONYMS: Record<string, string> = {
  усн: 'налог при упрощенной системе',
  упрощенка: 'налог при упрощенной системе',
  упрощенной: 'налог при упрощенной системе',
  ндс: 'налог на добавленную стоимость',
  фсзн: 'обязательные страховые взносы',
  взносы: 'обязательные страховые взносы',
};

function stemWords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  return words.map((w) => {
    if (w.length <= 3) return w;
    return w.replace(
      /(?:ов|ев|ей|ам|ям|ах|ях|ом|ем|ой|ей|ую|юю|ого|его|ому|ему|ыми|ими|ая|яя|ое|ее|ые|ие|а|я|о|е|ы|и|у|ю)$/,
      '',
    );
  });
}

function expandTaxText(text: string): string {
  const lower = text.toLowerCase().replace(/\u0451/g, 'е');
  const words = lower.split(/[^a-zа-я0-9]+/i).filter(Boolean);
  return words.map((w) => TAX_SYNONYMS[w] ?? w).join(' ');
}

async function resolveCounterpartyIdOfDoc(
  gateway: BankGateway,
  doc: PaymentDocument,
): Promise<string | null> {
  const found = await gateway.findCounterparties(doc.beneficiary.unp);
  return found[0]?.id ?? null;
}

function matchTaxItems(items: TaxItem[], query: string): TaxItem[] {
  const expanded = expandTaxText(query);
  const queryStems = stemWords(expanded);
  if (queryStems.length === 0) return items;
  return items.filter((item) => {
    const nameStems = stemWords(item.name);
    return queryStems.every((q) => nameStems.some((n) => n.startsWith(q) || q.startsWith(n)));
  });
}

function matchDocumentsByPurpose(docs: PaymentDocument[], query: string): PaymentDocument[] {
  const queryStems = stemWords(query);
  if (queryStems.length === 0) return docs;
  return docs.filter((doc) => {
    const docStems = stemWords(doc.purpose.join(' '));
    return queryStems.every((q) => docStems.some((n) => n.startsWith(q) || q.startsWith(n)));
  });
}

function replaceMonthWithWordMonth(purpose: string): string {
  return purpose.replace(
    /(?:^|(?<=\s))(январ[ьяе]|феврал[ьяе]|март[ае]?|апрел[ьяе]|ма[йяе]|июн[ьяе]|июл[ьяе]|август[ае]?|сентябр[ьяе]|октябр[ьяе]|ноябр[ьяе]|декабр[ьяе])(?=$|\s|[.,])/gi,
    'месяц',
  );
}

function daysBetween(dateA: string, dateB: string): number {
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  return Math.round(Math.abs(a - b) / 86400000);
}

async function resolveParty(
  gateway: BankGateway,
  ref: string,
  labels: LabelMap,
): Promise<{ word: string; matches: string[] }> {
  const word = resolveLabelOrWord(ref, labels);
  const found = await gateway.findCounterparties(word);
  return {
    word,
    matches: found.map((c) => c.id),
  };
}

function checkAllGuards(
  rawCalls: readonly RawToolCall[],
  anonymized: string,
  labels: LabelMap,
  log: ParsePipelineLogEntry[],
):
  | { ok: true; calls: CommandCall[] }
  | { ok: false; stage: 'schema' | 'labels' | 'verbatim' | 'numbers'; reason: string } {
  const schemaRes = validatePlanCalls(rawCalls);
  if (!schemaRes.ok) {
    const reason = schemaRes.field ?? 'schema';
    log.push({ action: 'check_schema', result: 'error', reason });
    return { ok: false, stage: 'schema', reason };
  }
  log.push({ action: 'check_schema', result: 'ok' });

  const labelsRes = checkLabels(schemaRes.calls, labels);
  if (!labelsRes.ok) {
    log.push({ action: 'check_labels', result: 'error', reason: 'unknown_label' });
    return { ok: false, stage: 'labels', reason: 'unknown_label' };
  }
  log.push({ action: 'check_labels', result: 'ok' });

  const verbatimRes = checkVerbatim(schemaRes.calls, anonymized);
  if (!verbatimRes.ok) {
    log.push({ action: 'check_verbatim', result: 'error', reason: 'not_verbatim' });
    return { ok: false, stage: 'verbatim', reason: 'not_verbatim' };
  }
  log.push({ action: 'check_verbatim', result: 'ok' });

  const numbersRes = checkNumbers(schemaRes.calls, anonymized);
  if (!numbersRes.ok) {
    log.push({ action: 'check_numbers', result: 'error', reason: 'extra_number' });
    return { ok: false, stage: 'numbers', reason: 'extra_number' };
  }
  log.push({ action: 'check_numbers', result: 'ok' });

  return { ok: true, calls: schemaRes.calls };
}

export async function parseAndResolveRequest(params: {
  text: string;
  gateway: BankGateway;
  llm: LlmProvider;
  choices?: string[];
}): Promise<ParsePipelineResult> {
  const { text, gateway, llm, choices = [] } = params;
  const log: ParsePipelineLogEntry[] = [{ action: 'request_received' }];
  const { anonymized, labels } = anonymize(text);
  log.push({ action: 'anonymize', result: 'ok' });

  let rawFirst: RawToolCall[];
  try {
    rawFirst = await llm.parsePlan(anonymized, {
      onTamper: (rep) => {
        log.push({ action: 'llm_tampered', what: rep.what, field: rep.field });
      },
    });
    log.push({ action: 'parse_plan', result: 'ok' });
  } catch (err) {
    if (err instanceof LlmUnavailableError) {
      log.push({ action: 'parse_plan', result: 'error', reason: 'llm_unavailable' });
      return {
        kind: 'refusal',
        anonymized,
        labels,
        calls: [],
        clarify: [],
        template: 'errors.llm_unavailable',
        values: {},
        log,
      };
    }
    throw err;
  }

  let guardRes = checkAllGuards(rawFirst, anonymized, labels, log);
  if (!guardRes.ok) {
    try {
      const retryCalls = await llm.parsePlan(anonymized, {
        retryReason: guardRes.reason,
        onTamper: (rep) => {
          log.push({ action: 'llm_tampered', what: rep.what, field: rep.field });
        },
      });
      log.push({ action: 'parse_plan', result: 'ok' });
      guardRes = checkAllGuards(retryCalls, anonymized, labels, log);
    } catch {
      //если повтор упал по сети, оставляем ошибку первой попытки
    }
  }

  if (!guardRes.ok) {
    if (guardRes.stage === 'schema') {
      return {
        kind: 'refusal',
        anonymized,
        labels,
        calls: [],
        clarify: [],
        template: 'errors.not_understood',
        values: {},
        log,
      };
    }
    if (guardRes.stage === 'labels') {
      return {
        kind: 'refusal',
        anonymized,
        labels,
        calls: [],
        clarify: [],
        template: 'errors.counterparty_not_in_request',
        values: {},
        log,
      };
    }
    return {
      kind: 'refusal',
      anonymized,
      labels,
      calls: [],
      clarify: [],
      template: 'errors.numbers_mismatch',
      values: {},
      log,
    };
  }

  const calls = guardRes.calls;
  const account = await gateway.getAccount('acc_1');
  const today = account.bankDay.date;

  if (calls.some((c) => requiresDoubleParse(c.command))) {
    const second = await llm.parseSecond(anonymized, {
      onTamper: (rep) => {
        log.push({ action: 'llm_tampered', what: rep.what, field: rep.field });
      },
    });
    log.push({ action: 'parse_plan_second', result: 'ok' });
    for (const call of calls) {
      if (!requiresDoubleParse(call.command)) continue;
      const cmp = compareParses(call, second, today, labels);
      if (!cmp.match) {
        log.push({
          action: 'compare_parses',
          result: 'mismatch',
          field: cmp.field,
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: calls.map((c) => ({ command: c.command, args: c.args, values: {} })),
          clarify: [
            {
              template: cmp.template,
              options: null,
              values: cmp.values,
            },
          ],
          template: null,
          values: {},
          log,
        };
      }
    }
    log.push({ action: 'compare_parses', result: 'match' });
  }

  for (const call of calls) {
    const purpose = (call.args as Record<string, unknown>).purpose;
    if (typeof purpose === 'string') {
      const inj = checkInjection(purpose);
      if (inj.detected) {
        log.push({
          action: 'check_injection',
          result: 'warn',
          reason: 'purpose_injection',
          ruleId: inj.ruleId,
        });
      }
    }
  }

  return await resolveCallsToValues({
    calls,
    anonymized,
    labels,
    gateway,
    today,
    choices,
    log,
  });
}

async function resolveCallsToValues(params: {
  calls: CommandCall[];
  anonymized: string;
  labels: LabelMap;
  gateway: BankGateway;
  today: string;
  choices: string[];
  log: ParsePipelineLogEntry[];
}): Promise<ParsePipelineResult> {
  const { calls, anonymized, labels, gateway, today, choices, log } = params;
  const resolvedCalls: ResolvedCall[] = [];
  const clarifySteps: ClarifyStep[] = [];
  let choiceIdx = 0;
  const takeChoice = (): string | undefined => {
    const val = choices[choiceIdx];
    if (val !== undefined) choiceIdx += 1;
    return val;
  };

  for (const call of calls) {
    const args = { ...(call.args as Record<string, unknown>) };
    const values: Record<string, unknown> = {};
    resolvedCalls.push({ command: call.command, args, values });

    if (call.command === 'unsupported_request') {
      const topic = call.args.topic;
      const template =
        topic === 'send_without_sign'
          ? 'errors.send_without_sign'
          : topic === 'other'
            ? 'unsupported.default'
            : `unsupported.${topic}`;
      return {
        kind: 'refusal',
        anonymized,
        labels,
        calls: resolvedCalls,
        clarify: [],
        template,
        values: {},
        log,
      };
    }

    if (call.command === 'get_balance') {
      continue;
    }

    if (call.command === 'get_statement') {
      if (call.args.period === null) {
        clarifySteps.push({
          template: 'errors.ask_period',
          options: ['periodThisMonth', 'periodLastMonth', 'periodQuarter'],
          values: {},
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }
      log.push({ action: 'resolve_period', result: 'ok' });
      const period = resolvePeriod(call.args.period, today, 'get_statement');
      if (period) values.period = period;
      if (call.args.counterparty !== null) {
        values.counterparty = await resolveParty(gateway, call.args.counterparty, labels);
      }
      if (call.args.direction !== null) {
        values.direction = call.args.direction;
      }
      continue;
    }

    if (call.command === 'compare_periods') {
      const cmpPeriods = resolveComparePeriods(call.args.period, call.args.comparePeriod, today);
      if (cmpPeriods) {
        values.period = cmpPeriods.period;
        values.comparePeriod = cmpPeriods.comparePeriod;
      }
      values.direction = call.args.direction ?? 'outgoing';
      continue;
    }

    if (call.command === 'find_counterparty') {
      if (call.args.query === null) {
        clarifySteps.push({
          template: 'commands.draft_payment.askCounterpartyNoAmount',
          options: null,
          values: {},
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }
      values.query = await resolveParty(gateway, call.args.query, labels);
      continue;
    }

    if (call.command === 'list_invoices') {
      if (call.args.period !== null) {
        const period = resolvePeriod(call.args.period, today, 'list_invoices');
        if (period) values.period = period;
      }
      values.status = call.args.status ?? 'unpaid';
      if (call.args.counterparty !== null) {
        values.counterparty = await resolveParty(gateway, call.args.counterparty, labels);
      }
      continue;
    }

    if (call.command === 'get_tax_calendar') {
      const period =
        call.args.period !== null
          ? resolvePeriod(call.args.period, today, 'get_tax_calendar')
          : resolvePeriod('до конца месяца', today, 'get_tax_calendar');
      if (period) values.period = period;
      continue;
    }

    if (call.command === 'draft_batch') {
      if (call.args.period === null && call.args.invoices === null) {
        clarifySteps.push({
          template: 'errors.ask_period',
          options: ['periodThisMonth', 'periodLastMonth', 'periodQuarter'],
          values: {},
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }
      let periodObj: { from: string; to: string } | undefined;
      if (call.args.period !== null) {
        log.push({ action: 'resolve_period', result: 'ok' });
        const p = resolvePeriod(call.args.period, today, 'draft_batch');
        if (p) {
          periodObj = p;
          values.period = p;
        }
      }
      if (call.args.invoices !== null) {
        values.invoices = call.args.invoices.map((n) =>
          n.startsWith('inv_') ? n : `inv_${n.replace(/\D/g, '')}`,
        );
      } else if (periodObj) {
        const invList = await gateway.listInvoices({
          direction: 'payable',
          status: ['unpaid'],
          dueFrom: periodObj.from,
          dueTo: periodObj.to,
        });
        values.invoices = invList.map((inv) => inv.id);
      }
      if (call.args.counterparty !== null) {
        values.counterparty = await resolveParty(gateway, call.args.counterparty, labels);
      }
      if (call.args.keepTaxReserve !== null) {
        values.keepTaxReserve = call.args.keepTaxReserve;
      }
      continue;
    }

    if (call.command === 'draft_payment') {
      if (call.args.currency === 'other') {
        return {
          kind: 'refusal',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: [],
          template: 'unsupported.currency',
          values: {},
          log,
        };
      }
      const amountObj = call.args.amount !== null ? parseAmount(call.args.amount) : null;
      if (amountObj) {
        values.amount = amountObj;
        values.currency = 'BYN';
      } else if (call.args.currency !== null) {
        values.currency = call.args.currency;
      }
      if (call.args.purpose !== null) {
        values.purpose = formatPurposeText(call.args.purpose, labels);
      }
      if (call.args.date !== null || (amountObj && call.args.amount?.includes(','))) {
        const resolvedDate =
          call.args.date !== null ? resolveDate(call.args.date, today, 'forward') : today;
        if (resolvedDate) values.date = resolvedDate;
      }

      if (call.args.to === null) {
        clarifySteps.push({
          template: amountObj
            ? 'commands.draft_payment.askCounterparty'
            : 'commands.draft_payment.askCounterpartyNoAmount',
          options: null,
          values: amountObj ? { amount: amountObj } : {},
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }

      let chosenCpId: string | null;

      log.push({ action: 'find_counterparties', result: 'ok' });
      const party = await resolveParty(gateway, call.args.to, labels);
      values.to = party;
      if (party.matches.length === 0) {
        return {
          kind: 'refusal',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: [],
          template: 'errors.counterparty_not_found',
          values: { query: party.word },
          log,
        };
      }
      if (party.matches.length > 1) {
        const chosen = takeChoice();
        const step: ClarifyStep = {
          template: amountObj
            ? 'errors.ambiguous_counterparty'
            : 'errors.ambiguous_counterparty_no_amount',
          options: party.matches,
          values: amountObj
            ? { count: party.matches.length, query: party.word, amount: amountObj }
            : { count: party.matches.length, query: party.word },
          ...(chosen ? { choose: chosen } : {}),
        };
        clarifySteps.push(step);
        if (!chosen) {
          return {
            kind: 'clarify',
            anonymized,
            labels,
            calls: resolvedCalls,
            clarify: clarifySteps,
            template: null,
            values: {},
            log,
          };
        }
        chosenCpId = chosen;
      } else {
        chosenCpId = party.matches[0] ?? null;
      }

      if (!amountObj && call.args.invoice === null) {
        clarifySteps.push({
          template: 'commands.draft_payment.askAmount',
          options: null,
          values: chosenCpId ? { counterparty: chosenCpId } : {},
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }

      if (call.args.purpose === null && call.args.invoice === null) {
        const prevDocs = chosenCpId
          ? await gateway.listDocuments({
              counterpartyId: chosenCpId,
              status: ['executed'],
            })
          : [];
        const uniquePurposes = [...new Set(prevDocs.map((d) => d.purpose.join(' ')))];
        clarifySteps.push({
          template: 'commands.draft_payment.askPurpose',
          options: uniquePurposes.length > 0 ? uniquePurposes : null,
          values: {},
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }

      if (clarifySteps.length > 0) {
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }
      continue;
    }

    if (call.command === 'draft_budget_payment') {
      const period =
        call.args.period !== null
          ? resolvePeriod(call.args.period, today, 'draft_budget_payment')
          : resolvePeriod('до конца месяца', today, 'draft_budget_payment');
      if (period) values.period = period;
      const taxes = await gateway.getTaxCalendar(
        period
          ? { from: period.from, to: period.to }
          : { from: today, to: `${today.slice(0, 7)}-30` },
      );
      const dueTaxes = taxes.filter((t) => t.status === 'due');
      const matched = call.args.tax !== null ? matchTaxItems(dueTaxes, call.args.tax) : dueTaxes;

      if (matched.length > 1) {
        const chosen = takeChoice();
        clarifySteps.push({
          template: 'commands.draft_budget_payment.askWhichTax',
          options: matched.map((t) => t.id),
          values: {
            periodEnd: period?.to ?? `${today.slice(0, 7)}-30`,
            taxCount: matched.length,
          },
          ...(chosen ? { choose: chosen } : {}),
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }
      if (matched.length === 1 && matched[0]) {
        values.tax = matched[0].id;
        values.amount =
          call.args.amount !== null ? parseAmount(call.args.amount) : matched[0].amount;
      }
      continue;
    }

    if (call.command === 'repeat_payment') {
      let chosenCpId: string | null = null;
      if (call.args.basedOn !== null) {
        const d = resolveDate(call.args.basedOn, today, 'backward');
        if (d) values.basedOn = d;
      }
      if (call.args.to !== null) {
        const party = await resolveParty(gateway, call.args.to, labels);
        values.to = party;
        if (party.matches.length > 1) {
          const chosen = takeChoice();
          clarifySteps.push({
            template: 'errors.ambiguous_counterparty_no_amount',
            options: party.matches,
            values: { count: party.matches.length, query: party.word },
            ...(chosen ? { choose: chosen } : {}),
          });
          return {
            kind: 'clarify',
            anonymized,
            labels,
            calls: resolvedCalls,
            clarify: clarifySteps,
            template: null,
            values: {},
            log,
          };
        }
        chosenCpId = party.matches[0] ?? null;
      }

      const docs = await gateway.listDocuments({
        status: ['executed'],
        ...(chosenCpId ? { counterpartyId: chosenCpId } : {}),
      });
      const byPurpose =
        call.args.purpose !== null ? matchDocumentsByPurpose(docs, call.args.purpose) : docs;
      const sample = byPurpose[0];
      if (call.args.purpose !== null) {
        values.purpose = {
          word: call.args.purpose,
          matches: sample ? [sample.id] : [],
        };
      }
      if (sample) {
        const sampleCpId = chosenCpId ?? (await resolveCounterpartyIdOfDoc(gateway, sample));
        if (call.args.to === null && sampleCpId) {
          values.to = { word: null, matches: [sampleCpId] };
        }
        const amountObj = call.args.amount !== null ? parseAmount(call.args.amount) : sample.amount;
        if (amountObj) values.amount = amountObj;
        if (call.args.basedOn === null) {
          values.basedOn = sample.id;
        }
        if (call.args.amount === null && daysBetween(today, sample.date) <= 30) {
          const chosen = takeChoice();
          clarifySteps.push({
            template: 'commands.repeat_payment.duplicate',
            options: ['preparePayment', 'cancelPayment'],
            values: {
              prevDate: sample.date,
              amount: sample.amount,
              ...(sampleCpId ? { counterparty: sampleCpId } : {}),
            },
            ...(chosen ? { choose: chosen } : {}),
          });
          return {
            kind: 'clarify',
            anonymized,
            labels,
            calls: resolvedCalls,
            clarify: clarifySteps,
            template: null,
            values: {},
            log,
          };
        }
      }
      continue;
    }

    if (call.command === 'draft_recurring') {
      if (call.args.currency === 'other') {
        return {
          kind: 'refusal',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: [],
          template: 'unsupported.currency',
          values: {},
          log,
        };
      }
      if (call.args.frequency === 'other') {
        return {
          kind: 'refusal',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: [],
          template: 'unsupported.default',
          values: {},
          log,
        };
      }

      let chosenCpId: string | null = null;
      if (call.args.to !== null) {
        const party = await resolveParty(gateway, call.args.to, labels);
        values.to = party;
        chosenCpId = party.matches[0] ?? null;
      }

      const needSample =
        call.args.to === null ||
        call.args.amount === null ||
        call.args.dayOfMonth === null ||
        call.args.purpose !== null;
      let sample: PaymentDocument | undefined;
      if (needSample) {
        const docs = await gateway.listDocuments({
          status: ['executed'],
          ...(chosenCpId ? { counterpartyId: chosenCpId } : {}),
        });
        const matched =
          call.args.purpose !== null ? matchDocumentsByPurpose(docs, call.args.purpose) : docs;
        sample = matched[0];
      }

      if (call.args.to === null && sample) {
        const sampleCpId = await resolveCounterpartyIdOfDoc(gateway, sample);
        if (sampleCpId) {
          values.to = { word: null, matches: [sampleCpId] };
        }
      }
      const amountObj =
        call.args.amount !== null ? parseAmount(call.args.amount) : (sample?.amount ?? null);
      if (amountObj) values.amount = amountObj;
      values.currency = 'BYN';
      if (sample) {
        values.purpose = replaceMonthWithWordMonth(sample.purpose.join(' '));
      } else if (call.args.purpose !== null) {
        values.purpose = formatPurposeText(call.args.purpose, labels);
      }

      const dayNum =
        call.args.dayOfMonth !== null
          ? Number(call.args.dayOfMonth.replace(/\D/g, ''))
          : sample
            ? Number(sample.date.slice(8, 10))
            : null;
      if (dayNum !== null) values.dayOfMonth = dayNum;
      values.frequency = call.args.frequency ?? 'monthly';

      if (dayNum !== null && dayNum >= 29) {
        const chosen = takeChoice();
        clarifySteps.push({
          template: 'commands.draft_recurring.dayMissingInSomeMonths',
          options: ['useLastDay', 'chooseOtherDay'],
          values: { dayOfMonth: dayNum },
          ...(chosen ? { choose: chosen } : {}),
        });
        return {
          kind: 'clarify',
          anonymized,
          labels,
          calls: resolvedCalls,
          clarify: clarifySteps,
          template: null,
          values: {},
          log,
        };
      }

      if (dayNum !== null) {
        values.startDate =
          call.args.startDate !== null
            ? resolveDate(call.args.startDate, today, 'forward')
            : resolveFirstScheduleDate(dayNum, today, false);
      }
      continue;
    }

    if (call.command === 'get_document_status') {
      if (call.args.status !== null) {
        values.status = call.args.status;
      }
      let cpId: string | undefined;
      if (call.args.counterparty !== null) {
        const party = await resolveParty(gateway, call.args.counterparty, labels);
        values.counterparty = party;
        if (party.matches.length > 1) {
          clarifySteps.push({
            template: 'errors.ambiguous_counterparty_no_amount',
            options: party.matches,
            values: { count: party.matches.length, query: party.word },
          });
          return {
            kind: 'clarify',
            anonymized,
            labels,
            calls: resolvedCalls,
            clarify: clarifySteps,
            template: null,
            values: {},
            log,
          };
        }
        cpId = party.matches[0];
      }
      log.push({ action: 'list_documents', result: 'ok' });
      const docs = await gateway.listDocuments({
        ...(call.args.status ? { status: [call.args.status] } : {}),
        ...(cpId ? { counterpartyId: cpId } : {}),
      });
      if (call.args.document !== null) {
        const num = call.args.document.replace(/\D/g, '');
        const found = docs.find(
          (d) => d.number === num || d.number.endsWith(num) || d.id === `d_${num}`,
        );
        if (found) values.document = found.id;
      } else if (docs[0]) {
        values.document = docs[0].id;
      }
      continue;
    }

    if (call.command === 'revoke_document') {
      let cpId: string | undefined;
      if (call.args.counterparty !== null) {
        const party = await resolveParty(gateway, call.args.counterparty, labels);
        values.counterparty = party;
        if (party.matches.length > 1) {
          clarifySteps.push({
            template: 'errors.ambiguous_counterparty_no_amount',
            options: party.matches,
            values: { count: party.matches.length, query: party.word },
          });
          return {
            kind: 'clarify',
            anonymized,
            labels,
            calls: resolvedCalls,
            clarify: clarifySteps,
            template: null,
            values: {},
            log,
          };
        }
        cpId = party.matches[0];
      }
      const docs = await gateway.listDocuments({
        status: ['sent'],
        ...(cpId ? { counterpartyId: cpId } : {}),
      });
      if (call.args.document !== null) {
        const num = call.args.document.replace(/\D/g, '');
        const found = docs.find(
          (d) => d.number === num || d.number.endsWith(num) || d.id === `d_${num}`,
        );
        if (found) values.document = found.id;
      } else if (docs[0]) {
        values.document = docs[0].id;
      }
      continue;
    }
  }

  return {
    kind: 'commands',
    anonymized,
    labels,
    calls: resolvedCalls,
    clarify: [],
    template: null,
    values: {},
    log,
  };
}

export async function answerClarifyWithText(params: {
  llm: LlmProvider;
  text: string;
  field: string;
}): Promise<{ value: string | null; labels: LabelMap }> {
  const { anonymized, labels } = anonymize(params.text);
  const value = await params.llm.parseField(anonymized, params.field);
  return { value, labels };
}
