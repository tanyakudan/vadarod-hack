//баг 24: детектор агрегационных вопросов и инструменты подсчета/сравнения по структурированному каталогу

export interface TariffItem {
  id: string;
  name: string;
  segment: 'ip' | 'corp' | 'retail';
  monthlyFeeByn: number;
  freeTransfersCount: number;
}

const AGGREGATE_QUERY_RE =
  /(?:^|[^а-яa-z0-9])(?:сколько\s+(?:всего\s+)?|самый\s+дешев|самый\s+дорог|минимальн|максимальн|сравни|список\s+всех|все\s+тарифы)/i;

export function isAggregateQuery(text: string): boolean {
  return AGGREGATE_QUERY_RE.test(text.trim());
}

export function countTariffs(
  catalog: readonly TariffItem[],
  filter?: { segment?: TariffItem['segment'] },
): number {
  if (!filter?.segment) return catalog.length;
  return catalog.filter((t) => t.segment === filter.segment).length;
}

export function minPriceTariff(
  catalog: readonly TariffItem[],
  filter?: { segment?: TariffItem['segment'] },
): TariffItem | null {
  const list = filter?.segment ? catalog.filter((t) => t.segment === filter.segment) : catalog;
  if (list.length === 0) return null;
  return [...list].sort((a, b) => a.monthlyFeeByn - b.monthlyFeeByn)[0] ?? null;
}

export function compareTariffs(
  catalog: readonly TariffItem[],
  ids: readonly string[],
): Record<string, TariffItem> {
  const result: Record<string, TariffItem> = {};
  for (const id of ids) {
    const found = catalog.find((t) => t.id === id);
    if (found) result[id] = found;
  }
  return result;
}
