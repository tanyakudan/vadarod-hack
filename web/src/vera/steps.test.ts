import { describe, expect, it } from 'vitest';
import { ChatResultSchema } from '../lib/vera.ts';
import {
  pendingClarify,
  shouldContinueClarify,
  visibleCards,
  type Exchange,
} from '../state/vera.tsx';
import { buildSteps } from './steps.ts';

//ответ сервера на главный сценарий в сокращении, журнал действий, два черновика и две карточки
const result = ChatResultSchema.parse({
  requestId: 'r_e109414d',
  bank: 'demo',
  kind: 'commands',
  calls: [{ command: 'draft_batch', values: { invoices: ['inv_17', 'inv_21', 'inv_23'] } }],
  log: [
    'request_received',
    'anonymize',
    'parse_plan',
    'check_schema',
    'check_numbers',
    'compare_parses',
    'list_invoices',
    'get_balance',
    'get_tax_calendar',
    'list_invoices',
    'select_batch',
    'create_draft',
    'create_draft',
    'check_iban',
    'check_tax_reserve',
    'render_answer',
  ].map((action) => ({ action, result: 'ok' })),
  answer: [
    {
      template: 'commands.draft_batch.proposePlan',
      kind: 'warning',
      segments: [{ kind: 'text', text: 'План' }],
      actions: ['payByPlan', 'payAllNow', 'showForecast'],
    },
    {
      template: 'commands.draft_batch.understood',
      kind: 'understood',
      segments: [{ kind: 'text', text: 'Как я поняла' }],
      actions: ['sign', 'edit'],
    },
  ],
});

const exchange = (patch: Partial<Exchange> = {}): Exchange => ({
  id: 1,
  text: 'Оплати счета на этой неделе',
  time: '14:05',
  input: { text: 'Оплати счета на этой неделе' },
  phase: 'done',
  result,
  ...patch,
});

describe('ход работы из журнала', () => {
  it('шаги идут в том порядке, в каком их сделал сервер, служебные действия не показываем', () => {
    expect(buildSteps(result).map((s) => s.key)).toEqual([
      'compare_parses',
      'list_invoices',
      'get_balance',
      'get_tax_calendar',
      'select_batch',
      'create_draft',
      'check_rules',
    ]);
  });

  it('число в подписи шага берется из ответа сервера, а не придумывается', () => {
    const labels = buildSteps(result).map((s) => s.label);
    expect(labels).toContain('Нашла 3 неоплаченных счета');
    expect(labels).toContain('Подготовила 2 платежа');
  });
});

describe('выбор на карточке плана', () => {
  it('пока человек не выбрал «Оплатить по плану», «Как я поняла» не показываем', () => {
    expect(visibleCards(exchange()).map((c) => c.kind)).toEqual(['warning']);
  });

  it('после выбора видны все карточки', () => {
    expect(visibleCards(exchange({ choice: 'Оплатить по плану' })).map((c) => c.kind)).toEqual([
      'warning',
      'understood',
    ]);
  });
});

describe('уточнение', () => {
  it('открыт только последний вопрос без ответа', () => {
    const clarify = ChatResultSchema.parse({
      ...result,
      answer: null,
      clarify: [
        { template: 'errors.ambiguous_counterparty', options: ['cp_31', 'cp_32'], choose: 'cp_31' },
        { template: 'commands.draft_payment.askPurpose', options: ['Оплата за доставку'] },
      ],
    });
    expect(pendingClarify(exchange({ result: clarify }))?.template).toBe(
      'commands.draft_payment.askPurpose',
    );
  });

  it('повторный запрос или новое сообщение при открытом выборе контрагента не ломает уточнение', () => {
    const openCp = {
      template: 'errors.ambiguous_counterparty',
      options: ['cp_31', 'cp_32'],
      values: {},
    };
    expect(
      shouldContinueClarify(openCp, '100 рублей иванову скинь', '100 рублей иванову скинь'),
    ).toBe(false);
    expect(
      shouldContinueClarify(openCp, 'переведи 100 рублей Иванову', 'скинь 100 рублей Иванову'),
    ).toBe(false);
    expect(shouldContinueClarify(openCp, 'Почему ты так решила?', 'скинь 100 рублей Иванову')).toBe(
      false,
    );
    expect(shouldContinueClarify(openCp, 'cp_31', 'скинь 100 рублей Иванову')).toBe(true);

    const openPurpose = {
      template: 'commands.draft_payment.askPurpose',
      options: ['Оплата за доставку'],
      values: {},
    };
    expect(shouldContinueClarify(openPurpose, 'За аренду офиса', 'скинь 100 рублей Иванову')).toBe(
      true,
    );
  });
});
