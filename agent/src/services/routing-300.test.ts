//автоматический набор из 300 тестов каскада «JSON-укладчик -> RAG -> rag.not_found»:
//220 кейсов по всем 44 функциям (5 формулировок на функцию), 50 кейсов RAG, 30 оффтоп-кейсов
import { describe, expect, it } from 'vitest';
import { buildGroundedContext } from '../rag/index.ts';
import {
  assembleServiceRequest,
  BANK_SERVICES,
  formatMissingServiceParams,
  formatServiceParamsSummary,
  type BankServiceSpec,
} from './index.ts';
import { ROUTING_300_DATASET } from './routing-300.dataset.ts';

const SPEC_BY_ID = new Map<string, BankServiceSpec>(BANK_SERVICES.map((s) => [s.id, s]));

const JSON_CASES = ROUTING_300_DATASET.filter((c) => c.expectedRoute === 'json');
const RAG_CASES = ROUTING_300_DATASET.filter((c) => c.expectedRoute === 'rag');
const NOT_FOUND_CASES = ROUTING_300_DATASET.filter((c) => c.expectedRoute === 'not_found');

describe('каскад из 300 тестов: 44 JSON-укладчика -> RAG -> rag.not_found', () => {
  it('датасет содержит ровно 300 уникальных кейсов (220 JSON по 5 на каждую из 44 функций + 50 RAG + 30 not_found)', () => {
    expect(ROUTING_300_DATASET).toHaveLength(300);
    expect(JSON_CASES).toHaveLength(220);
    expect(RAG_CASES).toHaveLength(50);
    expect(NOT_FOUND_CASES).toHaveLength(30);

    const uniqueIds = new Set(ROUTING_300_DATASET.map((c) => c.id));
    const uniqueTexts = new Set(ROUTING_300_DATASET.map((c) => c.text.toLowerCase()));
    expect(uniqueIds.size).toBe(300);
    expect(uniqueTexts.size).toBe(300);

    const perService = new Map<string, number>();
    for (const c of JSON_CASES) {
      perService.set(c.expectedServiceId, (perService.get(c.expectedServiceId) ?? 0) + 1);
    }
    expect(perService.size).toBe(44);
    for (const spec of BANK_SERVICES) {
      expect(perService.get(spec.id)).toBe(5);
    }
  });

  it('все 220 кейсов банковских функций корректно собирают JSON, статус (ready/needs_params) и человекочитаемый текст', () => {
    for (const tc of JSON_CASES) {
      const spec = SPEC_BY_ID.get(tc.expectedServiceId);
      expect(spec, tc.id).toBeDefined();
      if (!spec) continue;

      const built = assembleServiceRequest(spec, tc.text, 'vector', 0.88, null, spec.examples[0]);
      expect(built.json.serviceId, tc.id).toBe(spec.id);
      expect(built.json.action, tc.id).toBe(spec.action);
      expect(built.json.category, tc.id).toBe(spec.categoryId);
      if (tc.expectedStatus) {
        expect(built.json.status, `${tc.id}: ${tc.text}`).toBe(tc.expectedStatus);
      }
      if (built.json.missingParams.length > 0) {
        const prompt = formatMissingServiceParams(built.json.missingParams);
        expect(prompt.length, tc.id).toBeGreaterThan(3);
        expect(prompt, tc.id).not.toContain('{');
      } else {
        const summary = formatServiceParamsSummary(built.json.params, built.json.requiresSign);
        expect(summary.length, tc.id).toBeGreaterThan(5);
        expect(summary, tc.id).not.toContain('{');
        expect(summary, tc.id).not.toContain(spec.id);
      }
    }
  });

  it('все 50 справочных и продуктовых вопросов Сбер Банка находят обоснованный контекст в RAG', () => {
    for (const tc of RAG_CASES) {
      const ctx = buildGroundedContext(tc.text, { minScore: 2.2 });
      expect(ctx, `${tc.id}: ${tc.text}`).not.toBeNull();
      if (ctx) {
        expect(ctx.chunks.length, tc.id).toBeGreaterThan(0);
        expect(ctx.fallbackText.length, tc.id).toBeGreaterThan(15);
      }
    }
  });

  it('все 30 оффтоп-запросов и вопросов о сторонних банках не попадают в RAG (уходят в rag.not_found)', () => {
    for (const tc of NOT_FOUND_CASES) {
      const ctx = buildGroundedContext(tc.text, { minScore: 2.2 });
      expect(ctx, `${tc.id}: ${tc.text} -> ${ctx?.primaryDocTitle ?? ''}`).toBeNull();
    }
  });
});
