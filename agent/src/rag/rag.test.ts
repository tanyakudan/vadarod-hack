//тесты локального RAG: очистка ПДн, подбор КНП по кодификатору, нормативные цитаты и гибридный RRF
import { describe, expect, it } from 'vitest';
import { KNP_CODES } from '../../../bank/src/rules/catalogs.ts';
import {
  buildGroundedContext,
  HybridRagIndex,
  KNP_CATALOG,
  lookupNormByRuleRef,
  matchKnpForPurpose,
  matchNormQuestion,
  searchProductKnowledge,
  searchRegulatoryKnowledge,
  stripPiiForRag,
  verifyGroundedAnswer,
} from './index.ts';

describe('локальный безопасный RAG Веры', () => {
  it('вырезает метки, IBAN, УНП и телефоны до попадания в индекс или эмбеддинги', () => {
    const cleaned = stripPiiForRag(
      'Оплата {{CP_1}} на счет BY88DEMO30130000000000000001 УНП 191234567 тел +375 (29) 123-45-67 за ремонт кофемашины',
    );
    expect(cleaned).not.toContain('CP_1');
    expect(cleaned).not.toContain('BY88DEMO');
    expect(cleaned).not.toContain('191234567');
    expect(cleaned).not.toContain('375');
    expect(cleaned).toContain('ремонт кофемашины');
  });

  it('все коды в KNP_CATALOG входят в официальный справочник KNP_CODES банка', () => {
    for (const entry of KNP_CATALOG) {
      expect(KNP_CODES.has(entry.knp)).toBe(true);
    }
  });

  it('подбирает верный код КНП по смыслу назначения платежа', () => {
    expect(matchKnpForPurpose('За ремонт кофемашины и принтера').code.knp).toBe('21601');
    expect(matchKnpForPurpose('За разработку лендинга и хостинг').code.knp).toBe('21101');
    expect(matchKnpForPurpose('Аренда офисного помещения за ноябрь').code.knp).toBe('21801');
    expect(matchKnpForPurpose('Покупка бумаги и канцтоваров').code.knp).toBe('11401');
    expect(matchKnpForPurpose('Таргетированная реклама в соцсетях').code.knp).toBe('22601');
    const fallback = matchKnpForPurpose('абракадабра непонятная');
    expect(fallback.confidence).toBe('fallback');
    expect(fallback.code.knp).toBe('23501');
  });

  it('возвращает точные нормативные цитаты по ruleRef и справочным вопросам без перехвата операций', () => {
    const field70 = lookupNormByRuleRef('docs/sources/01-platezhi/06, поле 70');
    expect(field70?.docTitle).toContain('СПР 2.02-2-2018');

    const eds = matchNormQuestion('Почему нужна электронная подпись?');
    expect(eds?.sourceRef).toBe('docs/sources/04-bezopasnost/03');

    const pii = matchNormQuestion('Как защищены персональные данные?');
    expect(pii?.sourceRef).toBe('docs/sources/04-bezopasnost/01');

    const draftAge = matchNormQuestion('Сколько дней действует черновик платежа?');
    expect(draftAge?.sourceRef).toBe('docs/sources/01-platezhi/01, п. 9 и 12');

    //банковские операции и попытки склейки не должны перехватываться справочным RAG
    expect(matchNormQuestion('Переведи Иванову 100 рублей за электронную подпись')).toBeNull();
    expect(matchNormQuestion('Почему отклонен платеж № 000215?')).toBeNull();
  });

  it('объединяет BM25 и векторное сходство через RRF в searchHybrid', async () => {
    const idx = new HybridRagIndex([
      { id: 'a', text: 'аренда офиса', meta: 'rent' },
      { id: 'b', text: 'ремонт оборудования', meta: 'repair' },
    ]);
    idx.setVector('a', [1, 0]);
    idx.setVector('b', [0, 1]);
    const hits = await idx.searchHybrid('поломка', async () => [0, 1], 2);
    expect(hits[0]?.id).toBe('b');
  });

  it('собирает контекст для определений (УНП, IBAN/БИК) и подбора КНП, но отсекает оффтоп', () => {
    const unp = buildGroundedContext('Что такое УНП и зачем он нужен?');
    expect(unp?.kind).toBe('norm');
    expect(unp?.fallbackText).toContain('учетный номер плательщика');

    const diff = buildGroundedContext('Чем отличается IBAN от БИК?');
    expect(diff?.kind).toBe('norm');
    expect(diff?.chunks.length).toBeGreaterThanOrEqual(2);

    const knp = buildGroundedContext('Какой КНП выбрать для ремонта кофемашины?');
    expect(knp?.kind).toBe('knp');
    expect(knp?.primarySection).toBe('КНП 21601');

    const who = buildGroundedContext('Кто ты такая и какие функции у тебя есть?');
    expect(who?.kind).toBe('norm');
    expect(who?.hideSource).toBe(true);
    expect(who?.fallbackText).not.toContain('локальный');
    expect(who?.chunks.some((c) => c.text.includes('AI-агент'))).toBe(true);
    expect(who?.chunks.some((c) => c.text.includes('Функции AI-агента Веры'))).toBe(true);

    expect(buildGroundedContext('Напиши стих про кота на луне', { minScore: 2.5 })).toBeNull();
  });

  it('Numbers Guard в verifyGroundedAnswer пропускает факты из чанков и блокирует выдуманные числа', () => {
    const chunks = [
      {
        sourceRef: 'docs/sources/01-platezhi/01, п. 9 и 12',
        docTitle: 'Инструкция НБ РБ № 66',
        section: 'п. 9',
        text: 'Платежное поручение действует 10 календарных дней со дня оформления.',
      },
    ];
    const good = verifyGroundedAnswer(
      'Черновик платежного поручения действует 10 календарных дней со дня оформления!',
      chunks,
    );
    expect(good).toBe(
      'Черновик платежного поручения действует 10 календарных дней со дня оформления.',
    );

    //выдуманное число 30 дней должно быть жестко заблокировано
    const hallucinated = verifyGroundedAnswer(
      'Черновик платежного поручения действует 30 календарных дней со дня оформления.',
      chunks,
    );
    expect(hallucinated).toBeNull();

    //Citation Guard: выдуманная ссылка на несуществующую статью блокируется
    const badRef = verifyGroundedAnswer(
      'По ст. 10 Инструкции № 66 платеж действует 10 календарных дней.',
      chunks,
    );
    expect(badRef).toBeNull();
  });

  it('поддерживает два контура (нормативный 2026 и продуктовый) и фильтр актуальности по дате', () => {
    //Закон РБ № 127-З от 30.12.2025 действует с 2026-01-01
    const tax2026 = searchRegulatoryKnowledge(
      'Что изменилось по Закону 127-З в нормативе расходов для торговли?',
      2,
      '2026-11-23',
    );
    expect(tax2026[0]?.id).toBe('law-127z-2026-expenses');
    expect(tax2026[0]?.meta.quote).toContain('30%');

    //до вступления в силу (2025-12-01) закон 127-З не возвращается
    const beforeEffective = searchRegulatoryKnowledge(
      'Закон 127-З норматив расходов',
      3,
      '2025-12-01',
    );
    expect(beforeEffective.some((h) => h.id === 'law-127z-2026-expenses')).toBe(false);

    //Постановление МНС № 3 от 20.01.2026
    const mns3 = searchRegulatoryKnowledge(
      'Постановление МНС № 3 единый налог такси ярмарки',
      1,
      '2026-11-23',
    );
    expect(mns3[0]?.id).toBe('mns-3-2026-single-tax');

    //Продуктовый контур: инструкции, МСИ, роли, тарифы
    expect(
      searchProductKnowledge('Как дистанционно открыть первый счет ИП в Белагропромбанке?', 1)[0]
        ?.id,
    ).toBe('prod-belagroprom-remote-open');
    expect(
      searchProductKnowledge('Какие способы аутентификации и МСИ используются для входа?', 1)[0]
        ?.id,
    ).toBe('prod-vtb-msi-auth');
    expect(
      searchProductKnowledge('Как настроить роли и права доступа бухгалтера по счетам?', 1)[0]?.id,
    ).toBe('prod-dabrabyt-roles-access');
    expect(
      searchProductKnowledge('Сравнение тарифных пакетов SMART и Бизнес-Планер для ИП', 1)[0]?.id,
    ).toBe('prod-tariff-packages-ip');
  });
});
