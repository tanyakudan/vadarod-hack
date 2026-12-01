//тесты локального RAG: очистка ПДн, подбор КНП по кодификатору, нормативные цитаты и гибридный RRF
import { describe, expect, it } from 'vitest';
import { KNP_CODES } from '../../../bank/src/rules/catalogs.ts';
import {
  HybridRagIndex,
  KNP_CATALOG,
  lookupNormByRuleRef,
  matchKnpForPurpose,
  matchNormQuestion,
  stripPiiForRag,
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
});
