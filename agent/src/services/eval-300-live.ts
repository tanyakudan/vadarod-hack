//живой прогон 300 кейсов через реальный каскад,
//векторный роутер (Ollama qwen3-embedding,0.6b) -> RAG (нормативка + Сбер Банк) -> rag.not_found
import { buildGroundedContext, classifyRagGate } from '../rag/index.ts';
import { createOllamaBatchEmbedder, SemanticServiceRouter } from './semantic.ts';
import { ROUTING_300_DATASET } from './routing-300.dataset.ts';

const baseUrl = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
const embedModel = process.env.OLLAMA_EMBED_MODEL ?? 'qwen3-embedding:0.6b';

const router = new SemanticServiceRouter(
  createOllamaBatchEmbedder(baseUrl, embedModel),
  undefined,
  `${baseUrl}|${embedModel}`,
);

const t0 = performance.now();
const ready = await router.ensureReady();
if (!ready) {
  process.stderr.write(`Не удалось подключиться к Ollama (${baseUrl}, модель ${embedModel})\n`);
  process.exit(1);
}
process.stdout.write(`Индекс эталонов готов за ${Math.round(performance.now() - t0)} мс\n`);

let jsonTotal = 0;
let jsonOk = 0;
let jsonWrongService = 0;
let jsonMissedToRag = 0;
let jsonMissedToNotFound = 0;
let jsonStatusMismatch = 0;

let ragTotal = 0;
let ragOk = 0;
let ragFalseJson = 0;
let ragMissedToNotFound = 0;

let nfTotal = 0;
let nfOk = 0;
let nfFalseJson = 0;
let nfFalseRag = 0;

const failures: string[] = [];

let chitchatSkippedRag = 0;

const runStart = performance.now();
for (const tc of ROUTING_300_DATASET) {
  const vec = await router.buildRequest(tc.text);
  let rag = null;
  if (!vec) {
    const gate = classifyRagGate(tc.text);
    if (gate.type === 'chitchat') {
      chitchatSkippedRag += 1;
    } else {
      rag = buildGroundedContext(tc.text, { minScore: 2.2 });
    }
  }
  const actualRoute = vec ? 'json' : rag ? 'rag' : 'not_found';

  if (tc.expectedRoute === 'json') {
    jsonTotal += 1;
    if (vec && vec.json.serviceId === tc.expectedServiceId) {
      jsonOk += 1;
      if (tc.expectedStatus && vec.json.status !== tc.expectedStatus) {
        jsonStatusMismatch += 1;
        failures.push(
          `[STATUS ${tc.id}] "${tc.text}" -> ${vec.json.serviceId} status=${vec.json.status} (exp ${tc.expectedStatus}) missing=${JSON.stringify(vec.json.missingParams)}`,
        );
      }
    } else if (vec) {
      jsonWrongService += 1;
      failures.push(
        `[WRONG_SVC ${tc.id}] "${tc.text}" -> got ${vec.json.serviceId} (sim=${vec.score}, ex="${vec.matchedExample}") exp ${tc.expectedServiceId}`,
      );
    } else if (rag) {
      jsonMissedToRag += 1;
      failures.push(
        `[JSON->RAG ${tc.id}] "${tc.text}" -> fell to RAG (${rag.primaryDocTitle}) exp ${tc.expectedServiceId}`,
      );
    } else {
      jsonMissedToNotFound += 1;
      failures.push(
        `[JSON->NF ${tc.id}] "${tc.text}" -> fell to not_found exp ${tc.expectedServiceId}`,
      );
    }
  } else if (tc.expectedRoute === 'rag') {
    ragTotal += 1;
    if (actualRoute === 'rag') {
      ragOk += 1;
    } else if (vec) {
      ragFalseJson += 1;
      failures.push(
        `[RAG->JSON ${tc.id}] "${tc.text}" -> false JSON ${vec.json.serviceId} (sim=${vec.score}, ex="${vec.matchedExample}")`,
      );
    } else {
      ragMissedToNotFound += 1;
      failures.push(`[RAG->NF ${tc.id}] "${tc.text}" -> fell to not_found`);
    }
  } else {
    nfTotal += 1;
    if (actualRoute === 'not_found') {
      nfOk += 1;
    } else if (vec) {
      nfFalseJson += 1;
      failures.push(
        `[NF->JSON ${tc.id}] "${tc.text}" -> false JSON ${vec.json.serviceId} (sim=${vec.score}, ex="${vec.matchedExample}")`,
      );
    } else if (rag) {
      nfFalseRag += 1;
      failures.push(
        `[NF->RAG ${tc.id}] "${tc.text}" -> false RAG (${rag.primaryDocTitle} / ${rag.primarySection})`,
      );
    }
  }
}

const totalMs = Math.round(performance.now() - runStart);
const totalOk = jsonOk + ragOk + nfOk;
const totalCases = ROUTING_300_DATASET.length;

process.stdout.write(
  `\n=== ИТОГИ ЖИВОГО ПРОГОНА (${totalCases} кейсов за ${totalMs} мс, ${Math.round(totalMs / totalCases)} мс/запрос) ===\n`,
);
process.stdout.write(
  `Общая точность маршрутизации: ${totalOk}/${totalCases} (${((totalOk / totalCases) * 100).toFixed(1)}%)\n`,
);
process.stdout.write(
  `  JSON (220):      ${jsonOk}/${jsonTotal} ok | wrong_svc=${jsonWrongService}, to_rag=${jsonMissedToRag}, to_nf=${jsonMissedToNotFound}, status_mismatch=${jsonStatusMismatch}\n`,
);
process.stdout.write(
  `  RAG (50):        ${ragOk}/${ragTotal} ok | false_json=${ragFalseJson}, to_nf=${ragMissedToNotFound}\n`,
);
process.stdout.write(
  `  NOT_FOUND (30):  ${nfOk}/${nfTotal} ok | false_json=${nfFalseJson}, false_rag=${nfFalseRag}, chitchat_skipped_rag=${chitchatSkippedRag}\n`,
);

if (failures.length > 0) {
  process.stdout.write(`\nОшибки (${failures.length}):\n`);
  for (const f of failures) process.stdout.write(`  ${f}\n`);
  process.exitCode = 1;
}
