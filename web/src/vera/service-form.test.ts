//тесты формы недостающих параметров для джсоно-укладчиков
import { describe, expect, it } from 'vitest';
import {
  buildServiceFormSubmission,
  formatServiceApplicationView,
  getServiceFieldSpec,
} from './service-form.tsx';

describe('service-form', () => {
  it('returns human field specs for known service params', () => {
    expect(getServiceFieldSpec('amount').kind).toBe('number');
    expect(getServiceFieldSpec('currency').kind).toBe('select');
    expect(getServiceFieldSpec('termMonths').label).toContain('Срок');
  });

  it('formats amount + currency + termMonths into parseable continuation text', () => {
    const sub = buildServiceFormSubmission(['amount', 'currency', 'termMonths'], {
      amount: '5000',
      currency: 'BYN',
      termMonths: '12',
    });
    expect(sub.value).toBe('5000 BYN, на 12 месяцев');
  });

  it('formats direction + channel + quantity cleanly', () => {
    const sub = buildServiceFormSubmission(['direction', 'channel', 'quantity'], {
      direction: 'buy',
      channel: 'electronic',
      quantity: '3',
    });
    expect(sub.value).toBe('покупка валюты, электронно, 3 штук');
  });

  it('formats ready serviceJson into human-readable application without raw JSON', () => {
    const view = formatServiceApplicationView(
      {
        serviceId: 'ved.fx_conversion',
        category: 'Валютный контроль и ВЭД',
        title: 'Конверсионные операции',
        status: 'draft_ready',
        requiresSign: true,
        params: { amount: 500, currency: 'USD', direction: 'buy', channel: 'electronic' },
      },
      false,
    );
    expect(view.title).toBe('Конверсионные операции');
    expect(view.statusLabel).toBe('Готова к подписи');
    expect(view.rows).toEqual([
      { label: 'Сумма', value: '500 USD' },
      { label: 'Направление операции', value: 'Покупка валюты' },
      { label: 'Способ получения', value: 'Электронно' },
    ]);

    const signedView = formatServiceApplicationView(
      { title: 'Конверсионные операции', requiresSign: true, params: {} },
      true,
    );
    expect(signedView.statusLabel).toBe('Подписана и отправлена');
  });
});
