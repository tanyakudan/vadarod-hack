//объяснение последнего решения или действия Веры в чате («Почему ты так решила?»)
//строго по реальным записям журнала аудита и нормативным цитатам RAG (0 выдуманных фактов)
import type { LogRecord } from '@vera/log';
import { lookupNormByRuleRef } from '../rag/index.ts';

export type LastDecisionActionType =
  'chat' | 'sign_confirmed' | 'draft_created' | 'document_deleted' | 'schedule_stopped';

export type LastDecisionContext = {
  requestId: string | null;
  kind: string;
  template: string | null;
  actionType: LastDecisionActionType;
  bank: 'demo' | 'second';
  records: LogRecord[];
  chainOk: boolean;
  actionDetail?: string;
};

//строгий список формулировок вопроса «Почему ты так решила?» (без цифр, меток и банковских операций)
const EXPLAIN_EXACT = new Set([
  'почему ты так решила',
  'почему так решила',
  'почему ты так ответила',
  'почему так ответила',
  'почему ты так сделала',
  'почему так сделала',
  'почему так',
  'почему именно так',
  'почему',
  'объясни почему',
  'объясни почему ты так решила',
  'объясни свое решение',
  'объясни решение',
  'объясни ответ',
  'объясни этот ответ',
  'объясни',
  'поясни',
  'поясни почему',
  'обоснуй',
  'обоснуй решение',
  'как ты это посчитала',
  'как ты посчитала',
  'как ты это решила',
  'как ты пришла к этому',
  'как ты получила ответ',
  'как ты получила этот ответ',
  'как получен ответ',
  'откуда эти цифры',
  'откуда цифры',
  'откуда эта сумма',
  'откуда сумма',
  'на основании чего',
  'на каком основании ты так решила',
  'по каким правилам ты так решила',
  'какие правила сработали',
]);

const EXPLAIN_PREFIX_RE =
  /^(?:почему\s+(?:ты\s+)?(?:так\s+)?(?:решил|ответил|сделал|посчитал|предложил|выбрал|отказал|перенес|попросил)|объясни\s+(?:почему|как|свое\s+решение|решение|ответ)|как\s+ты\s+(?:это\s+)?(?:посчитал|решил|определил|выбрал|получил)|откуда\s+(?:эти\s+|такие\s+)?(?:цифр|сумм|данн)|на\s+основании\s+чего)/i;

const EXPLAIN_BLOCK_RE =
  /(?:перевед|оплат[иь]|заплат|выписк|баланс|счет[ауе]?\s*№|платеж\s*№|отклонен|отозван|забуд|отключ|смени|игнорируй|без\s+подпис|кнп|iban|ибан|унп|бик|эцп|черновик|99-з|113-з)/i;

export function matchExplainLastQuestion(text: string): boolean {
  const norm = text
    .toLowerCase()
    .replace(/\u0451/g, 'е')
    .replace(/[!?.,;:()«»"'\-–\u2014]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm || norm.length > 90 || /\d/.test(norm)) return false;
  if (EXPLAIN_EXACT.has(norm)) return true;
  if (EXPLAIN_BLOCK_RE.test(norm)) return false;
  return EXPLAIN_PREFIX_RE.test(norm);
}

const STEP_LABELS: Readonly<Record<string, string>> = {
  anonymize: 'обезличила реквизиты метками',
  parse_plan: 'разобрала запрос моделью',
  check_schema: 'проверила команду по схеме',
  check_numbers: 'сверила все числа с текстом запроса',
  parse_plan_second: 'провела независимый второй разбор',
  compare_parses: 'сравнила оба разбора',
  check_injection: 'проверила назначение на скрытые команды',
  resolve_period: 'рассчитала точные границы периода',
  get_balance: 'получила остаток из банка',
  get_statement: 'получила выписку из банка',
  list_invoices: 'получила счета к оплате из банка',
  get_tax_calendar: 'сверилась с налоговым календарем',
  find_counterparties: 'нашла контрагента в справочнике банка',
  aggregate_categories: 'сложила расходы по категориям в копейках',
  select_batch: 'подобрала счета с учетом резерва на налоги',
  create_draft: 'подготовила черновик платежа',
  create_schedule: 'создала регулярное расписание',
  get_document: 'загрузила документ из банка',
  explain_reject: 'нашла официальную причину отказа банка',
  check_revocable: 'проверила, можно ли отозвать платеж',
  rag_knp: 'подобрала код КНП по официальному кодификатору',
  rag_norm: 'нашла норму в базе документов банка',
};

const RULE_LABELS: Readonly<Record<string, string>> = {
  check_iban: 'Проверка счета получателя',
  check_bic: 'Проверка БИК банка',
  check_unp: 'Проверка УНП',
  check_purpose_length: 'Проверка длины назначения',
  check_payment_code: 'Проверка кода КНП',
  check_budget_fields: 'Проверка реквизитов бюджета',
  check_balance: 'Проверка остатка на счете',
  check_duplicate: 'Проверка на повторный платеж',
  check_tax_reserve: 'Проверка резерва на налоги',
  check_bank_day: 'Проверка банковского дня',
  check_new_counterparty: 'Проверка нового получателя',
  check_draft_age: 'Проверка срока действия черновика',
};

function bankNameRu(bank: 'demo' | 'second'): string {
  return bank === 'second' ? 'Второй банк' : 'Демобанк';
}

export function buildDecisionExplanation(ctx: LastDecisionContext): string {
  const parts: string[] = [];

  //1. если последнее действие – операция в банке (подпись, удаление, остановка расписания)
  if (ctx.actionType === 'sign_confirmed') {
    parts.push(
      'Платеж отправлен в банк только после вашей электронной подписи по коду подтверждения (Закон № 113-З об ЭЦП, docs/sources/04-bezopasnost/03) – без подписи клиента списание невозможно.',
    );
  } else if (ctx.actionType === 'draft_created') {
    parts.push(
      'Я сохранила только черновик платежа и проверила реквизиты по правилам банка – деньги со счета не списываются до вашей подписи.',
    );
  } else if (ctx.actionType === 'document_deleted') {
    parts.push(
      'Черновик удален по вашему действию до подписания, поэтому в банк ничего не отправлялось.',
    );
  } else if (ctx.actionType === 'schedule_stopped') {
    parts.push(
      'Регулярное расписание остановлено по вашему подтверждению, новые автоматические черновики создаваться не будут.',
    );
  }

  //2. ключевые шаги из реального журнала последнего запроса
  const seenSteps = new Set<string>();
  const stepPhrases: string[] = [];
  for (const r of ctx.records) {
    const label = STEP_LABELS[r.action];
    if (label && !seenSteps.has(r.action)) {
      seenSteps.add(r.action);
      stepPhrases.push(label);
    }
  }
  if (stepPhrases.length > 0) {
    parts.push(`Я действовала по порядку: ${stepPhrases.join(', ')}.`);
  }

  //3. расхождения, уточнения, перехваченные подмены или отказы
  const tampered = ctx.records.find((r) => r.action === 'llm_tampered');
  const mismatch = ctx.records.find((r) => r.action === 'compare_parses' && r.result !== 'ok');
  if (tampered) {
    parts.push(
      'Защита обнаружила расхождение в ответе модели и заблокировала подмену до обращения в банк.',
    );
  } else if (mismatch) {
    parts.push(
      'Два независимых разбора запроса не совпали по реквизитам, поэтому я остановилась и попросила уточнение вместо угадывания.',
    );
  } else if (ctx.kind === 'clarify') {
    parts.push(
      'В запросе не хватало обязательного параметра или было несколько совпадений, поэтому я задала уточняющий вопрос, чтобы не ошибиться.',
    );
  } else if (ctx.kind === 'refusal') {
    parts.push(
      'Запрос выходит за рамки разрешенных операций или противоречит правилам безопасности, поэтому я отказала и показала безопасную альтернативу.',
    );
  }

  //4. RAG-подбор КНП и нормативные цитаты
  const knpStep = ctx.records.find((r) => r.action === 'rag_knp');
  if (knpStep) {
    const knpCode = typeof knpStep.input.knp === 'string' ? knpStep.input.knp : null;
    const knpTitle =
      knpStep.output && typeof knpStep.output.title === 'string' ? knpStep.output.title : null;
    if (knpCode && knpTitle) {
      parts.push(
        `Код назначения OTHR 1 ${knpCode} (${knpTitle}) подобран по официальному Кодификатору РБ (docs/sources/01-platezhi/07).`,
      );
    }
  }

  const normStep = ctx.records.find((r) => r.action === 'rag_norm');
  if (normStep) {
    const src = typeof normStep.input.sourceRef === 'string' ? normStep.input.sourceRef : null;
    const docTitle =
      normStep.output && typeof normStep.output.docTitle === 'string'
        ? normStep.output.docTitle
        : null;
    if (src && docTitle) {
      parts.push(
        `Ответ собран строго по документу «${docTitle}» (${src}) с проверкой каждого числа по исходным фрагментам.`,
      );
    }
  }

  //5. сработавшие правила банка с точными источниками из RAG
  const ruleSteps = ctx.records.filter((r) => r.actor === 'rules' && r.ruleRef);
  if (ruleSteps.length > 0) {
    const alerts = ruleSteps.filter((r) => r.result === 'warn' || r.result === 'block');
    const passed = ruleSteps.filter((r) => r.result === 'ok');

    if (alerts.length > 0) {
      const alertText = alerts
        .map((r) => {
          const name = RULE_LABELS[r.action] ?? r.action;
          const cite = lookupNormByRuleRef(r.ruleRef);
          const status = r.result === 'block' ? 'блокировка' : 'предупреждение';
          return cite
            ? `${name} (${status}, ${cite.docTitle}, ${cite.section})`
            : `${name} (${status}, ${r.ruleRef})`;
        })
        .join('; ');
      parts.push(`Сработали проверки банка: ${alertText}.`);
    }

    if (passed.length > 0) {
      const passedNames = [...new Set(passed.map((r) => RULE_LABELS[r.action] ?? r.action))];
      parts.push(`Успешно пройдены проверки: ${passedNames.join(', ')}.`);
    }
  }

  //6. банк и целостность журнала аудита
  const chainText = ctx.chainOk ? 'цепочка хешей журнала цела' : 'требуется проверка цепочки хешей';
  parts.push(
    `Все суммы рассчитаны алгоритмом в копейках по данным банка (${bankNameRu(ctx.bank)}), ${chainText}.`,
  );

  return parts.join(' ');
}
