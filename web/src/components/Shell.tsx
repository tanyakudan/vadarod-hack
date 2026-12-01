//оболочка Демобанка: меню слева на компьютере, вкладки внизу на телефоне, шапка раздела и уведомления
import type { ReactNode } from 'react';
import { t } from '../lib/copy.ts';
import { initials } from '../lib/format.ts';
import { href, type Route } from '../lib/router.ts';
import { useBank } from '../state/bank.tsx';
import { useDemo } from '../state/demo.tsx';
import { useToasts } from '../state/toasts.tsx';
import type { IconId } from './sprite.ts';
import { Icon, Mark } from './ui.tsx';

type NavItem = { key: string; icon: IconId; route: Route; match: Route['name'][] };

//пять разделов. Счет у ИП один, поэтому отдельного раздела «Счета» нет (app-map.md, «Устройство окна»)
const NAV: NavItem[] = [
  { key: 'home', icon: 'home', route: { name: 'home' }, match: ['home'] },
  {
    key: 'payments',
    icon: 'doc',
    route: { name: 'payments', tab: 'invoices' },
    match: ['payments', 'document'],
  },
  {
    key: 'statement',
    icon: 'list',
    route: { name: 'statement', tab: 'operations' },
    match: ['statement'],
  },
  {
    key: 'counterparties',
    icon: 'people',
    route: { name: 'counterparties' },
    match: ['counterparties'],
  },
  { key: 'taxes', icon: 'calendar', route: { name: 'taxes' }, match: ['taxes'] },
];

export function Sidebar({ route }: { route: Route }) {
  const { data } = useBank();
  const owner = data?.account.owner;
  return (
    <nav className="sidebar" aria-label={t('nav.home')}>
      <div className="brand">
        <span className="brand-glyph" aria-hidden="true">
          Д
        </span>
        {t('demo.bankDemo')}
      </div>
      <ul className="nav-list">
        {NAV.map((n) => (
          <li key={n.key}>
            <a
              className="nav-item"
              href={href(n.route)}
              aria-current={n.match.includes(route.name) ? 'page' : undefined}
            >
              <Icon id={n.icon} />
              {t(`nav.${n.key}`)}
            </a>
          </li>
        ))}
      </ul>
      <div className="nav-bottom">
        <a className="nav-item org" href={href({ name: 'stub', section: 'profile' })}>
          <span className="avatar" aria-hidden="true">
            {owner?.fullName ? initials(owner.fullName) : ''}
          </span>
          <span className="org-text">
            {owner?.name}
            <span className="org-unp">
              УНП <span className="tnum">{owner?.unp}</span>
            </span>
          </span>
        </a>
      </div>
    </nav>
  );
}

//пять вкладок, Вера в центре под большим пальцем (app-map.md, «Устройство на телефоне»)
const VERA_TAB: NavItem = { key: 'vera', icon: 'home', route: { name: 'vera' }, match: ['vera'] };
const TABS: NavItem[] = [...NAV.slice(0, 2), VERA_TAB, ...NAV.slice(2, 4)];

export function TabBar({ route }: { route: Route }) {
  return (
    <div className="tabdock">
      <nav className="tabbar" aria-label={t('nav.home')}>
        {TABS.map((n) => (
          <a
            key={n.key}
            className="tab"
            href={href(n.route)}
            aria-current={n.match.includes(route.name) ? 'page' : undefined}
          >
            {n.key === 'vera' ? <Mark /> : <Icon id={n.icon} />}
            {t(`nav.${n.key}`)}
          </a>
        ))}
      </nav>
    </div>
  );
}

export function AppBar({ title, sub, tools }: { title: string; sub?: string; tools?: ReactNode }) {
  const demo = useDemo();
  return (
    <header className="appbar">
      <div className="heading">
        <h1>{title}</h1>
        {sub && <span className="date">{sub}</span>}
      </div>
      <div className="appbar-tools">
        {demo.demoMode && demo.bank === 'second' && (
          <span className="source-chip">
            Данные: <b>Второй банк</b>
          </span>
        )}
        {demo.demoMode && (
          <button
            className="btn btn-secondary demo-open"
            type="button"
            aria-haspopup="dialog"
            onClick={demo.openScenarios}
          >
            Сценарии
            <span className="demo-tag">Демо</span>
          </button>
        )}
        {tools}
        <span className="badge-wrap">
          <a
            className="btn btn-text btn-icon"
            href={href({ name: 'stub', section: 'letters' })}
            aria-label={t('nav.letters')}
          >
            <Icon id="mail" />
          </a>
        </span>
      </div>
    </header>
  );
}

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toast-dock" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className={x.leaving ? 'toast toast-out' : 'toast toast-in'} role="status">
          <span
            className={`toast-icon ${x.tone === 'fail' ? 'fail' : x.tone === 'ok' ? 'ok' : ''}`}
          >
            {x.tone === 'vera' ? <Mark /> : <Icon id={x.tone === 'fail' ? 'alert' : 'check'} />}
          </span>
          <span className="toast-text">
            <span className="toast-head">
              <strong>{x.title}</strong>
              {x.time && <span className="toast-time">{x.time}</span>}
            </span>
            {x.text && <small>{x.text}</small>}
            {x.action && (
              <button className="toast-action" type="button" onClick={x.action.run}>
                {x.action.label}
              </button>
            )}
          </span>
          <button
            className="toast-close"
            type="button"
            aria-label={t('buttons.close.label')}
            onClick={() => dismiss(x.id)}
          >
            <Icon id="close" />
          </button>
        </div>
      ))}
    </div>
  );
}
