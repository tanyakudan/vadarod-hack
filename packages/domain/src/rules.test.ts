import { expect, test } from 'vitest';
import { REJECT_CODES, RULE_NAMES, SOURCE_NOT_FOUND, rejectRefFor, ruleRefFor } from './rules.ts';

test('у каждого правила есть источник или честная пометка', () => {
  for (const rule of RULE_NAMES) expect(ruleRefFor(rule).length).toBeGreaterThan(0);
  expect(ruleRefFor('check_duplicate')).toBe(SOURCE_NOT_FOUND);
  expect(ruleRefFor('check_purpose_length')).toBe('docs/sources/01-platezhi/06, поле 70');
});

test('код типа операции стоит на своем пункте СПР', () => {
  expect(ruleRefFor('check_budget_fields', 'operation_type_missing')).toBe(
    'docs/sources/01-platezhi/06, поле 26T',
  );
  expect(ruleRefFor('check_budget_fields', 'budget_code_missing')).toBe(
    'docs/sources/01-platezhi/02, п. 9 и 14',
  );
});

test('у причин отказа источник есть у всех, кроме unknown', () => {
  for (const code of REJECT_CODES) {
    if (code === 'unknown') expect(rejectRefFor(code)).toBeNull();
    else expect(rejectRefFor(code)).toMatch(/^docs\/sources\//);
  }
});
