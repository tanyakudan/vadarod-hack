//маршруты в адресе после #: так ссылка на раздел работает и с туннеля, и с открытого с диска билда, без настройки сервера
import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'payments'; tab: 'invoices' | 'documents' | 'recurring' }
  | { name: 'document'; id: string }
  | { name: 'statement'; tab: 'operations' | 'analytics' }
  | { name: 'counterparties' }
  | { name: 'taxes' }
  | { name: 'trace'; requestId: string }
  | { name: 'vera' }
  | { name: 'demo' }
  | { name: 'qr' }
  | { name: 'stub'; section: 'letters' | 'profile' };

export function parseRoute(hash: string): Route {
  const [first = '', second = ''] = hash.replace(/^#\/?/, '').split('/');
  switch (first) {
    case 'payments':
      return {
        name: 'payments',
        tab: second === 'documents' || second === 'recurring' ? second : 'invoices',
      };
    case 'document':
      return second ? { name: 'document', id: second } : { name: 'payments', tab: 'documents' };
    case 'statement':
      return { name: 'statement', tab: second === 'analytics' ? 'analytics' : 'operations' };
    case 'counterparties':
      return { name: 'counterparties' };
    case 'taxes':
      return { name: 'taxes' };
    case 'trace':
      return second ? { name: 'trace', requestId: second } : { name: 'home' };
    case 'vera':
      return { name: 'vera' };
    case 'demo':
      return { name: 'demo' };
    case 'qr':
      return { name: 'qr' };
    case 'letters':
    case 'profile':
      return { name: 'stub', section: first };
    default:
      return { name: 'home' };
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'payments':
      return route.tab === 'invoices' ? '#/payments' : `#/payments/${route.tab}`;
    case 'document':
      return `#/document/${route.id}`;
    case 'statement':
      return route.tab === 'operations' ? '#/statement' : '#/statement/analytics';
    case 'trace':
      return `#/trace/${route.requestId}`;
    case 'stub':
      return `#/${route.section}`;
    default:
      return `#/${route.name}`;
  }
}

export function navigate(route: Route): void {
  const next = href(route);
  if (location.hash !== next) location.hash = next;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

//раздел для подсказок Веры и для поля section в запросе: Вера знает, откуда ее спросили
export function sectionOf(route: Route): string {
  switch (route.name) {
    case 'payments':
    case 'document':
      return 'payments';
    case 'statement':
      return route.tab === 'analytics' ? 'analytics' : 'statement';
    case 'counterparties':
    case 'taxes':
      return route.name;
    default:
      return 'home';
  }
}
