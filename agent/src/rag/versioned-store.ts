//баги 22, 23, 29, 30: версионированный RAG-индекс с ACL/tenant pre-filter, полной переиндексацией и blue-green алиасом

export type AccessLevel = 'public' | 'vip' | 'employee';

export interface IndexedChunk {
  chunk_id: string;
  doc_id: string;
  text: string;
  version: number;
  updated_at: string;
  is_active: boolean;
  access_level: AccessLevel;
  tenant_id: string;
  parent_id?: string;
  prev_chunk_id?: string | null;
  next_chunk_id?: string | null;
}

export interface SearchFilter {
  allowedLevels: readonly AccessLevel[];
  tenantId: string;
  topK?: number;
}

export interface SearchResult {
  chunks: IndexedChunk[];
  conflicting_versions: boolean;
  selected_version_date: string | null;
}

export const RAG_VERSION_CONFLICT_PROMPT =
  'Если в <context> есть конфликт версий – используй самый свежий updated_at и укажи в ответе дату актуальной версии.';

function scoreLexical(query: string, text: string): number {
  const qTokens = query
    .toLowerCase()
    .split(/[^а-яa-z0-9]+/i)
    .filter((t) => t.length >= 2);
  if (qTokens.length === 0) return 0;
  const hay = text.toLowerCase();
  let hits = 0;
  for (const t of qTokens) {
    if (hay.includes(t)) hits += 1;
  }
  return hits / qTokens.length;
}

export class BlueGreenRagIndex {
  private collections: Record<'blue' | 'green', IndexedChunk[]> = {
    blue: [],
    green: [],
  };
  private activeAlias: 'blue' | 'green' = 'blue';
  private previousAlias: 'blue' | 'green' | null = null;

  get activeCollectionName(): 'blue' | 'green' {
    return this.activeAlias;
  }

  get size(): number {
    return this.collections[this.activeAlias].length;
  }

  //баг 29: полная переиндексация документа (удаляет ВСЕ старые чанки doc_id, никаких частичных апдейтов)
  upsertDocumentFull(docId: string, newChunks: readonly IndexedChunk[]): void {
    const col = this.collections[this.activeAlias];
    const remaining = col.filter((c) => c.doc_id !== docId);
    this.collections[this.activeAlias] = [...remaining, ...newChunks];
  }

  //баг 30: blue-green переиндексация без даунтайма + откат алиаса
  reindexBlueGreen(allNewChunks: readonly IndexedChunk[]): {
    beforeCount: number;
    afterCount: number;
    active: 'blue' | 'green';
  } {
    const beforeCount = this.collections[this.activeAlias].length;
    const staging: 'blue' | 'green' = this.activeAlias === 'blue' ? 'green' : 'blue';
    this.collections[staging] = [...allNewChunks];
    this.previousAlias = this.activeAlias;
    this.activeAlias = staging;
    return {
      beforeCount,
      afterCount: this.collections[this.activeAlias].length,
      active: this.activeAlias,
    };
  }

  rollbackAlias(): boolean {
    if (!this.previousAlias) return false;
    const prev = this.previousAlias;
    this.previousAlias = this.activeAlias;
    this.activeAlias = prev;
    return true;
  }

  //баги 22 и 23: строгий pre-filter по is_active, access_level, tenant_id ДО поиска + выбор свежей версии
  search(query: string, filter: SearchFilter): SearchResult {
    const topK = filter.topK ?? 5;
    const activeChunks = this.collections[this.activeAlias];

    //pre-filter ДО ранжирования; если 0 чанков – возвращаем пусто (без fallback без фильтра!)
    const eligible = activeChunks.filter(
      (c) =>
        c.is_active &&
        c.tenant_id === filter.tenantId &&
        filter.allowedLevels.includes(c.access_level),
    );

    if (eligible.length === 0) {
      return { chunks: [], conflicting_versions: false, selected_version_date: null };
    }

    const scored = eligible
      .map((chunk) => ({ chunk, score: scoreLexical(query, chunk.text) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return b.chunk.updated_at.localeCompare(a.chunk.updated_at);
      })
      .slice(0, topK)
      .map((x) => x.chunk);

    //проверка конфликта версий среди найденных чанков одного документа
    const versionsByDoc = new Map<string, Set<number>>();
    for (const c of scored) {
      const set = versionsByDoc.get(c.doc_id) ?? new Set<number>();
      set.add(c.version);
      versionsByDoc.set(c.doc_id, set);
    }
    const conflicting = [...versionsByDoc.values()].some((s) => s.size > 1);

    //если есть конфликт версий – оставляем самые свежие по updated_at
    const deduped = conflicting
      ? [...scored].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 1)
      : scored;

    return {
      chunks: deduped,
      conflicting_versions: conflicting,
      selected_version_date: deduped[0]?.updated_at ?? null,
    };
  }
}
