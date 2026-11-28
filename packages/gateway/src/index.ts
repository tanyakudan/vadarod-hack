//слой доступа к банку: интерфейс BankGateway и две реализации, AGENTS.md, раздел 8
//сам интерфейс и реализации появятся в С16, здесь пока только список банков

//два вымышленных банка имитации. Тем же словом банк подписан в журнале, поле bank в contracts/log-format.md
export const BANKS = ['demo', 'second'] as const;
export type BankName = (typeof BANKS)[number];
