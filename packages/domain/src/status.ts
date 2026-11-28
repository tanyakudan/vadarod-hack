//статусы платежного документа и разрешенные переходы, contracts/bank-api.md, раздел 5.
//Переходы задаются только здесь: bank/src/documents/status.ts и Вера берут их отсюда

export const DOCUMENT_STATUSES = [
  'draft',
  'signed',
  'sent',
  'accepted',
  'executed',
  'rejected',
  'revoked',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

//источники переходов – Инструкция № 66 (docs/sources/01-platezhi/01):
//draft → signed: п. 9, ч. 2, клиент подтверждает документ подписью;
//signed → sent: прил. 2, п. 3 и 4, документ поступил в банк;
//sent → accepted: п. 10, 11, 15; sent → rejected: п. 12 и 13;
//accepted → executed: п. 15 и 16;
//sent → revoked: п. 17. Инструкция разрешает отзыв и после приема, пока деньги не списаны,
//мы строже и отзываем только из sent, как в AGENTS.md, раздел 7
const TRANSITIONS: Readonly<Record<DocumentStatus, readonly DocumentStatus[]>> = {
  draft: ['signed'],
  signed: ['sent'],
  sent: ['accepted', 'rejected', 'revoked'],
  accepted: ['executed'],
  executed: [],
  rejected: [],
  revoked: [],
};

//документ рождается только черновиком: банк не создает сразу подписанный или отправленный
export const INITIAL_STATUS: DocumentStatus = 'draft';

export function canTransition(from: DocumentStatus | null, to: DocumentStatus): boolean {
  if (from === null) return to === INITIAL_STATUS;
  return TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: DocumentStatus): readonly DocumentStatus[] {
  return TRANSITIONS[from];
}

//дальше статус не меняется, опрашивать банк больше незачем (contracts/bank-api.md, раздел 6)
export function isFinalStatus(status: DocumentStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

//статусы, в которых Вера опрашивает банк о судьбе документа, contracts/bank-api.md, раздел 6
export const POLLED_STATUSES: readonly DocumentStatus[] = ['signed', 'sent', 'accepted'];
