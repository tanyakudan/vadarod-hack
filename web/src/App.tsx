//Демобанк с Верой. Компьютер: меню, раздел, панель Веры справа. Телефон: раздел и вкладки внизу, Вера отдельным экраном
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScenariosDialog } from './components/ScenariosDialog.tsx';
import { SignDialog } from './components/SignDialog.tsx';
import { AppBar, Sidebar, TabBar, Toasts } from './components/Shell.tsx';
import { Sprite } from './components/ui.tsx';
import { t } from './lib/copy.ts';
import { navigate, sectionOf, useRoute, type Route } from './lib/router.ts';
import { AnswerTrace } from './screens/AnswerTrace.tsx';
import { Counterparties } from './screens/Counterparties.tsx';
import { DemoPanel } from './screens/DemoPanel.tsx';
import { DocumentPage } from './screens/DocumentPage.tsx';
import { Home } from './screens/Home.tsx';
import { Payments } from './screens/Payments.tsx';
import { QrFull } from './screens/QrFull.tsx';
import { Statement } from './screens/Statement.tsx';
import { Taxes } from './screens/Taxes.tsx';
import { BankProvider } from './state/bank.tsx';
import { DemoProvider, useDemo } from './state/demo.tsx';
import { SignProvider } from './state/sign.tsx';
import { ToastProvider } from './state/toasts.tsx';
import { useVera, VeraProvider } from './state/vera.tsx';
import { VeraPanel } from './vera/VeraPanel.tsx';

//границы раскладок из tokens.json (layout.breakpoint-mobile и breakpoint-overlay): уже 900 – телефон, уже 1200 – Вера поверх
const MOBILE_QUERY = '(max-width: 899.98px)';
const NARROW_QUERY = '(max-width: 1199.98px)';
const COLLAPSED_KEY = 'vera.collapsed';

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

//свернутая панель запоминается: человек свернул Веру – при следующем входе она тоже свернута (app-map.md)
function useCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1');
      } catch {
        //хранилище закрыто в приватном окне: панель просто не запомнит состояние
      }
      return !c;
    });
  return [collapsed, toggle];
}

function Screen({ route, mobile }: { route: Route; mobile: boolean }): ReactNode {
  switch (route.name) {
    case 'home':
      return <Home mobile={mobile} />;
    case 'payments':
      return <Payments tab={route.tab} />;
    case 'document':
      return <DocumentPage id={route.id} />;
    case 'statement':
      return <Statement tab={route.tab} />;
    case 'counterparties':
      return <Counterparties />;
    case 'taxes':
      return <Taxes />;
    case 'trace':
      return <AnswerTrace requestId={route.requestId} />;
    case 'stub':
      return (
        <>
          <AppBar title={t(`nav.${route.section}`)} />
          <div className="content">
            <section className="card empty-card">
              <p className="empty-line">{t('empty.stub')}</p>
            </section>
          </div>
        </>
      );
    default:
      return <Home mobile={mobile} />;
  }
}

function Layout() {
  const route = useRoute();
  const mobile = useMedia(MOBILE_QUERY);
  const narrow = useMedia(NARROW_QUERY);
  const [collapsed, toggle] = useCollapsed();
  const vera = useVera();
  const demo = useDemo();
  const lastAutoTrace = useRef<string | null>(null);

  //Вера знает, из какого раздела ее спросили: подсказки и поле section в запросе
  const section = sectionOf(route);
  useEffect(() => vera.setSection(section), [section, vera]);

  //в демо-режиме на компьютере «Как получен ответ» открывается по умолчанию после каждого ответа Веры
  useEffect(() => {
    if (!demo.demoMode || mobile) return;
    if (route.name === 'demo' || route.name === 'qr') return;
    const last = vera.exchanges[vera.exchanges.length - 1];
    if (
      last &&
      last.phase === 'done' &&
      last.requestId &&
      last.requestId !== lastAutoTrace.current
    ) {
      lastAutoTrace.current = last.requestId;
      navigate({ name: 'trace', requestId: last.requestId });
    }
  }, [demo.demoMode, mobile, route.name, vera.exchanges]);

  //класс mobile включает шкалу текста телефона из tokens.json и телефонные варианты компонентов
  useEffect(() => {
    document.documentElement.classList.toggle('mobile', mobile);
  }, [mobile]);

  //служебные экраны демо (#/demo и #/qr) прокручиваются как обычная страница
  const standalone = route.name === 'demo' || route.name === 'qr';
  useEffect(() => {
    document.documentElement.classList.toggle('standalone', standalone);
  }, [standalone]);

  //новый раздел начинается сверху
  useEffect(() => {
    document.querySelector('.main')?.scrollTo({ top: 0 });
  }, [route]);

  if (route.name === 'demo') {
    return (
      <>
        <DemoPanel />
        <Toasts />
      </>
    );
  }
  if (route.name === 'qr') {
    return <QrFull />;
  }

  if (mobile) {
    if (route.name === 'vera') {
      return (
        <div className="phone-app phone-vera">
          <VeraPanel variant="screen" />
          <Toasts />
          <SignDialog sheet />
          <ScenariosDialog mobile />
        </div>
      );
    }
    return (
      <div className="phone-app">
        <main className="main" key={JSON.stringify(route)}>
          <div className="screen-in">
            <Screen route={route} mobile />
          </div>
        </main>
        <TabBar route={route} />
        <Toasts />
        <SignDialog sheet />
        <ScenariosDialog mobile />
      </div>
    );
  }

  const cls = ['app', collapsed ? 'collapsed' : '', narrow && !collapsed ? 'narrow' : '']
    .join(' ')
    .trim();
  return (
    <div className={cls}>
      <Sidebar route={route} />
      <main className="main">
        <div className="screen-in" key={JSON.stringify(route)}>
          <Screen route={route} mobile={false} />
        </div>
      </main>
      <VeraPanel variant="panel" collapsed={collapsed} onToggle={toggle} />
      <Toasts />
      <SignDialog sheet={false} />
      <ScenariosDialog mobile={false} />
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <BankProvider>
        <SignProvider>
          <VeraProvider>
            <DemoProvider>
              <Sprite />
              <Layout />
            </DemoProvider>
          </VeraProvider>
        </SignProvider>
      </BankProvider>
    </ToastProvider>
  );
}
