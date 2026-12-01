//ход работы из журнала ответа: каждое действие плана, у которого есть подпись в templates.json (steps), становится шагом.
//Шаги берем из того, что сервер действительно сделал, а не рисуем заранее заданный список
import templates from '../../../agent/src/answers/templates.json';
import { answer, type Segment } from '../lib/copy.ts';
import type { ChatResult } from '../lib/vera.ts';

export type WorkStep = { key: string; label: string };

//действие журнала – ключ подписи шага. Проверки правил банка сливаются в один шаг «Проверила правила банка»
function stepKey(action: string): string | null {
  if (
    action.startsWith('check_') &&
    ![
      'check_schema',
      'check_numbers',
      'check_labels',
      'check_verbatim',
      'check_injection',
    ].includes(action)
  ) {
    return 'check_rules';
  }
  if (action === 'find_counterparties') return 'find_counterparty';
  const known = [
    'resolve_period',
    'compare_parses',
    'list_invoices',
    'get_balance',
    'get_tax_calendar',
    'select_batch',
    'find_counterparty',
    'find_last_payment',
    'get_statement',
    'aggregate_categories',
    'get_document',
    'explain_reject',
    'check_revocable',
    'create_draft',
    'create_schedule',
  ];
  return known.includes(action) ? action : null;
}

const text = (s: Segment[] | null) => (s ? s.map((x) => x.text).join('') : null);

//значения для подписей «Нашла 3 неоплаченных счета», «Подготовила 2 платежа»: только то, что вернул сервер
function valuesFor(key: string, result: ChatResult): Record<string, string | number> {
  const call = result.calls?.[0]?.values ?? {};
  const period = call.period as { from?: string; to?: string } | undefined;
  switch (key) {
    case 'list_invoices': {
      const list = call.invoices;
      return Array.isArray(list) ? { count: list.length } : {};
    }
    case 'create_draft':
      //сколько черновиков подготовлено, видно по журналу: одна запись create_draft на черновик
      return { count: result.log.filter((r) => r.action === 'create_draft').length };
    case 'resolve_period':
      return period?.from && period.to ? { periodStart: period.from, periodEnd: period.to } : {};
    default:
      return {};
  }
}

const LOG_LABELS = templates.log.actions as Record<string, string>;

export function buildSteps(result: ChatResult): WorkStep[] {
  const keys: string[] = [];
  for (const rec of result.log) {
    const key = stepKey(rec.action);
    if (key && keys[keys.length - 1] !== key && !(key === 'list_invoices' && keys.includes(key))) {
      keys.push(key);
    }
  }
  return keys.map((key) => {
    const values = valuesFor(key, result);
    //у шага без своего числа подпись «сделано» собрать нечем: берем подпись действия из журнала, она в прошедшем времени
    const label = text(answer(`steps.${key}.done`, values)) ?? LOG_LABELS[key] ?? key;
    return { key, label };
  });
}
