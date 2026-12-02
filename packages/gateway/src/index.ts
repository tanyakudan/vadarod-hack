//слой доступа к банку, интерфейс BankGateway и две реализации, AGENTS.md, раздел 8.
//Вера знает только интерфейс, какой банк стоит за ним, решает BANK_GATEWAY в .env
import type { BankGateway, BankName, GatewayOptions } from './gateway.ts';
import { MockBankGateway } from './demo/mock-gateway.ts';
import { HttpBankGateway, type SecondGatewayOptions } from './second/http-gateway.ts';

export * from './gateway.ts';
export { MockBankGateway } from './demo/mock-gateway.ts';
export { HttpBankGateway, type SecondGatewayOptions } from './second/http-gateway.ts';
export { DEMO_HEADERS, DemoRequests, DemoResponses, ErrorEnvelopeSchema } from './demo/schemas.ts';
export { DEFAULT_TIMEOUT_MS } from './http.ts';

//одна настройка на защите переключает банк, ход «смена банка вживую»
export function createGateway(bank: 'demo', options: GatewayOptions): BankGateway;
export function createGateway(bank: 'second', options: SecondGatewayOptions): BankGateway;
export function createGateway(
  bank: BankName,
  options: GatewayOptions | SecondGatewayOptions,
): BankGateway {
  if (bank === 'demo') return new MockBankGateway(options);
  if (!('accounts' in options)) throw new TypeError('gateway_second_needs_accounts');
  return new HttpBankGateway(options);
}
