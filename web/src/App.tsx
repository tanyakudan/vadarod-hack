//оболочка Демобанка с Верой, песочницами, экраном «Сценарии», демо-подписью и панелью демо
import { useCallback, useEffect, useState } from 'react';
import { DemoPanel } from './components/DemoPanel.tsx';
import { ScenariosModal } from './components/ScenariosModal.tsx';
import { SignModal } from './components/SignModal.tsx';
import { TracePanel } from './components/TracePanel.tsx';
import { VeraPanel, type VeraMessage } from './components/VeraPanel.tsx';
import { bankTime, freeUntilMonthEnd, initials, purposeText, rejectText } from './lib/bank-view.ts';
import { formatDate, formatMoney, formatShortDate } from './lib/format.ts';
import { apiFetch, getSandboxId } from './lib/sandbox.ts';
import type { DemoScenario } from './lib/scenarios.ts';
import type {
  Account,
  Balance,
  Counterparty,
  Invoice,
  Operation,
  PaymentDocument,
  TaxItem,
  TraceResponse,
  VeraHealth,
} from './lib/types.ts';

type Section = 'home' | 'payments' | 'statement' | 'counterparties' | 'taxes';
type MobileTab = Section | 'vera';

const STATUS_LABELS: Record<PaymentDocument['status'], string> = {
  draft: 'Черновик',
  signed: 'Подписан',
  sent: 'Отправлен',
  accepted: 'Принят банком',
  executed: 'Исполнен',
  rejected: 'Отклонен',
  revoked: 'Отозван',
};

export function App() {
  const [route, setRoute] = useState<string>(() => window.location.pathname);
  const [section, setSection] = useState<Section>('home');
  const [mobileTab, setMobileTab] = useState<MobileTab>('home');

  const [health, setHealth] = useState<VeraHealth | null>(null);
  const [defaultLlmMode, setDefaultLlmMode] = useState<'ollama' | 'replay'>('ollama');
  const [account, setAccount] = useState<Account | null>(null);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [taxes, setTaxes] = useState<TaxItem[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [documents, setDocuments] = useState<PaymentDocument[]>([]);
  const [counterparties, setCounterparties] = useState<Counterparty[]>([]);
  const [bankError, setBankError] = useState<string | null>(null);

  const [scenariosOpen, setScenariosOpen] = useState(false);
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [veraInput, setVeraInput] = useState('');
  const [demoLine, setDemoLine] = useState<string | null>(null);
  const [showSendHint, setShowSendHint] = useState(false);
  const [externalMsg, setExternalMsg] = useState<VeraMessage | null>(null);

  const [trace, setTrace] = useState<TraceResponse | null>(null);
  const [traceOpen, setTraceOpen] = useState(true);

  const [signModal, setSignModal] = useState<{
    open: boolean;
    action: 'sign' | 'revoke';
    docs: PaymentDocument[];
    requestId?: string | null;
  }>({ open: false, action: 'sign', docs: [] });

  const [copiedIban, setCopiedIban] = useState(false);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    setRoute(path);
  };

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const loadAll = useCallback(async () => {
    getSandboxId();
    try {
      const hRes = await apiFetch('/api/vera/health');
      if (hRes.ok) {
        const h = (await hRes.json()) as VeraHealth;
        setHealth(h);
        if (h.llmMode === 'replay' || h.llmMode === 'ollama') {
          setDefaultLlmMode((prev) =>
            prev === 'replay' ? 'replay' : h.llmMode === 'replay' ? 'replay' : 'ollama',
          );
        }
      }
    } catch {
      //игнорируем ошибку health при старте
    }

    try {
      const [accRes, balRes, invRes, taxRes, stmtRes, docRes, cpIpRes, cpOooRes] =
        await Promise.all([
          apiFetch('/api/bank/accounts/acc_1'),
          apiFetch('/api/bank/accounts/acc_1/balance'),
          apiFetch('/api/bank/invoices?direction=payable&status=unpaid,in_payment'),
          apiFetch('/api/bank/tax-calendar'),
          apiFetch('/api/bank/accounts/acc_1/statement'),
          apiFetch('/api/bank/documents?limit=20'),
          //поиск контрагентов требует запрос от 2 знаков (bank-api.md, раздел 4.4),
          //а все контрагенты сида – ИП или ООО, поэтому список собираем из двух запросов
          apiFetch('/api/bank/counterparties?query=ИП'),
          apiFetch('/api/bank/counterparties?query=ООО'),
        ]);
      if (!accRes.ok || !balRes.ok) {
        setBankError('Банк не отвечает');
        return;
      }
      setBankError(null);
      setAccount((await accRes.json()) as Account);
      setBalance((await balRes.json()) as Balance);
      if (invRes.ok) setInvoices(((await invRes.json()) as { items: Invoice[] }).items);
      if (taxRes.ok) setTaxes(((await taxRes.json()) as { items: TaxItem[] }).items);
      if (stmtRes.ok)
        setOperations(((await stmtRes.json()) as { operations: Operation[] }).operations);
      if (docRes.ok) setDocuments(((await docRes.json()) as { items: PaymentDocument[] }).items);
      const cpLists = await Promise.all(
        [cpIpRes, cpOooRes].map(async (r) =>
          r.ok ? ((await r.json()) as { items: Counterparty[] }).items : [],
        ),
      );
      const cpById = new Map(cpLists.flat().map((cp) => [cp.id, cp]));
      setCounterparties([...cpById.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
    } catch {
      setBankError('Нет связи с банком');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadTrace = useCallback(async (requestId: string) => {
    const res = await apiFetch(`/api/vera/log/${requestId}`);
    if (res.ok) {
      const data = (await res.json()) as TraceResponse;
      setTrace(data);
      setTraceOpen(true);
    }
  }, []);

  const handleVeraResult = async (requestId: string | null) => {
    await loadAll();
    if (requestId) {
      await loadTrace(requestId);
    }
  };

  const handleRunScenario = async (sc: DemoScenario) => {
    setScenarioBusy(true);
    try {
      await apiFetch('/api/vera/demo/state', {
        method: 'POST',
        body: JSON.stringify({ state: sc.state }),
      });
      await apiFetch('/api/vera/demo/mode', {
        method: 'POST',
        body: JSON.stringify({
          bank: sc.bank ?? 'demo',
          llmMode: sc.llmMode ?? defaultLlmMode,
          llmAvailable: sc.llmAvailable ?? true,
        }),
      });
      await loadAll();
      setScenariosOpen(false);
      const dayLabel = sc.state === 'rejected' ? '28.11, 11:05' : '23.11, 14:05';
      setDemoLine(`Сценарий «${sc.title}», данные на ${dayLabel}`);

      if (sc.openTrace) {
        const latestRes = await apiFetch('/api/vera/demo/latest-log');
        let latest = (await latestRes.json()) as TraceResponse;
        if (!latest.requestId || latest.records.length === 0) {
          await apiFetch('/api/vera/chat', {
            method: 'POST',
            body: JSON.stringify({ text: 'Сколько денег свободно до конца месяца' }),
          });
          const retryRes = await apiFetch('/api/vera/demo/latest-log');
          latest = (await retryRes.json()) as TraceResponse;
        }
        setTrace(latest);
        setTraceOpen(true);
        setVeraInput('');
        setShowSendHint(false);
        return;
      }

      if (sc.request) {
        setVeraInput(sc.request);
        setShowSendHint(true);
      } else {
        setVeraInput('');
        setShowSendHint(false);
      }
      setMobileTab('vera');
    } finally {
      setScenarioBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setScenarioBusy(true);
    try {
      await apiFetch('/api/vera/demo/reset', { method: 'POST', body: '{}' });
      setDemoLine('Данные устройства возвращены к исходному состоянию');
      setVeraInput('');
      setShowSendHint(false);
      setTrace(null);
      await loadAll();
      setScenariosOpen(false);
    } finally {
      setScenarioBusy(false);
    }
  };

  const handleCopyIban = async () => {
    if (!account) return;
    try {
      await navigator.clipboard.writeText(account.iban);
      setCopiedIban(true);
      setTimeout(() => setCopiedIban(false), 2000);
    } catch {
      //игнорируем ошибку буфера без HTTPS
    }
  };

  if (route === '/demo/qr' || route === '/demo') {
    return (
      <DemoPanel
        fullscreenQr={route === '/demo/qr'}
        health={health}
        account={account}
        onNavigate={navigate}
        onRefresh={loadAll}
      />
    );
  }

  const demoMode = health?.demoMode ?? true;
  const free = account && balance ? freeUntilMonthEnd(balance, taxes, account.bankDay.date) : null;
  const freePct =
    balance && free && balance.balance.kopecks > 0
      ? Math.max(0, Math.min(100, (free.free.kopecks / balance.balance.kopecks) * 100))
      : 0;
  const timeLabel = balance ? `, ${bankTime(balance.asOf)}` : '';
  const cpName = (id: string | null): string | null =>
    id ? (counterparties.find((cp) => cp.id === id)?.name ?? null) : null;

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Разделы банка">
        <div className="brand">
          <span className="brand-glyph" aria-hidden="true">
            Д
          </span>
          Демобанк
        </div>
        <ul className="nav-list">
          {(
            [
              ['home', 'Главная'],
              ['payments', 'Платежи'],
              ['statement', 'Выписка'],
              ['counterparties', 'Контрагенты'],
              ['taxes', 'Налоги'],
            ] as const
          ).map(([key, label]) => (
            <li key={key}>
              <button
                type="button"
                className={`nav-item ${section === key ? 'active' : ''}`}
                aria-current={section === key ? 'page' : undefined}
                onClick={() => {
                  setSection(key);
                  setMobileTab(key);
                }}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
        {account && (
          <div className="nav-bottom">
            <div className="org-box">
              <span className="avatar" aria-hidden="true">
                {initials(account.owner.fullName, account.owner.name)}
              </span>
              <span className="org-text">
                {account.owner.name}
                <span className="org-unp">УНП {account.owner.unp}</span>
              </span>
            </div>
          </div>
        )}
      </nav>

      <main className={`main ${mobileTab === 'vera' ? 'mobile-hidden' : ''}`}>
        <header className="appbar">
          <div className="heading">
            <h1>
              {section === 'home'
                ? 'Главная'
                : section === 'payments'
                  ? 'Платежи'
                  : section === 'statement'
                    ? 'Выписка'
                    : section === 'counterparties'
                      ? 'Контрагенты'
                      : 'Налоги'}
            </h1>
            {account && (
              <span className="date">
                {formatDate(account.bankDay.date)}
                {timeLabel}
                {health?.bank === 'second' ? ', данные из Второго банка' : ''}
              </span>
            )}
          </div>
          <div className="appbar-tools">
            {demoMode && (
              <>
                <button
                  className="btn btn-secondary demo-open"
                  type="button"
                  onClick={() => setScenariosOpen(true)}
                >
                  Сценарии<span className="demo-tag">Демо</span>
                </button>
                <button className="btn btn-text" type="button" onClick={() => navigate('/demo')}>
                  Панель демо
                </button>
              </>
            )}
          </div>
        </header>

        <div className="content">
          {bankError && (
            <div className="card error-banner" role="alert">
              <p>{bankError}. Попробуйте обновить или сбросить песочницу.</p>
            </div>
          )}

          {trace && (
            <TracePanel trace={trace} open={traceOpen} onToggle={() => setTraceOpen((v) => !v)} />
          )}

          {section === 'home' && account && balance && free && (
            <>
              <section className="card account account-glass" aria-labelledby="acc-label">
                <div className="account-top">
                  <div>
                    <h2 className="account-label" id="acc-label">
                      Остаток на {formatShortDate(account.bankDay.date)}
                      {timeLabel}
                    </h2>
                    <p className="balance tnum">{formatMoney(balance.balance.kopecks)}</p>
                  </div>
                  <div className="free">
                    <span className="account-label">Свободно до конца месяца</span>
                    <p className="free-sum tnum">{formatMoney(free.free.kopecks)}</p>
                  </div>
                </div>
                <div className="meter" aria-hidden="true">
                  <span className="m-free" style={{ width: `${freePct}%` }} />
                </div>
                <div className="legend">
                  <span>
                    Свободно <b className="tnum">{formatMoney(free.free.kopecks)}</b>
                  </span>
                  <span>
                    Оставить на налоги <b className="tnum">{formatMoney(free.reserve.kopecks)}</b>
                  </span>
                </div>
                <div className="account-foot">
                  <span className="mono">{account.iban}</span>
                  <button className="btn btn-text" type="button" onClick={handleCopyIban}>
                    {copiedIban ? 'Скопировано' : 'Скопировать'}
                  </button>
                </div>
              </section>

              <div className="cols">
                <section className="card flush">
                  <div className="block-head">
                    <h2 className="card-title">Скоро платить</h2>
                    <button
                      className="link-btn"
                      type="button"
                      onClick={() => setSection('payments')}
                    >
                      К оплате
                    </button>
                  </div>
                  <ul className="rows">
                    {taxes
                      .filter((t) => t.status !== 'paid')
                      .map((tax) => (
                        <li key={tax.id}>
                          <span className="r-main">
                            <span className="r-title">{tax.name}</span>
                            <span className="r-sub">до {formatShortDate(tax.dueDate)}</span>
                          </span>
                          <span className="r-end">
                            <span className="sum tnum">{formatMoney(tax.amount.kopecks)}</span>
                            <span className="r-sub">Обязательный</span>
                          </span>
                        </li>
                      ))}
                    {invoices.map((inv) => (
                      <li key={inv.id}>
                        <span className="r-main">
                          <span className="r-title">
                            Счет № {inv.number ?? inv.id}, {cpName(inv.counterpartyId)}
                          </span>
                          <span className="r-sub">до {formatShortDate(inv.dueDate)}</span>
                        </span>
                        <span className="r-end">
                          <span className="sum tnum">{formatMoney(inv.amount.kopecks)}</span>
                          <span className="r-sub">
                            {inv.status === 'in_payment' ? 'В оплате' : 'Не оплачен'}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="card flush">
                  <div className="block-head">
                    <h2 className="card-title">Последние операции</h2>
                    <button
                      className="link-btn"
                      type="button"
                      onClick={() => setSection('statement')}
                    >
                      Выписка
                    </button>
                  </div>
                  <ul className="rows">
                    {operations.slice(0, 6).map((op) => (
                      <li key={op.id}>
                        <span className="r-main">
                          <span className="r-title">{cpName(op.counterpartyId) ?? op.purpose}</span>
                          <span className="r-sub">
                            {formatShortDate(op.date)}, {op.purpose}
                          </span>
                        </span>
                        <span className="r-end">
                          <span className={`sum tnum ${op.direction === 'incoming' ? 'in' : ''}`}>
                            {op.direction === 'incoming' ? '+' : '\u2212'}
                            {formatMoney(op.amount.kopecks)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </>
          )}

          {section === 'payments' && (
            <section className="card flush">
              <div className="block-head">
                <h2 className="card-title">Документы</h2>
              </div>
              <ul className="rows">
                {documents.map((doc) => (
                  <li key={doc.id}>
                    <span className="r-main">
                      <span className="r-title">
                        № {doc.number}, {doc.beneficiary.name}
                      </span>
                      <span className="r-sub">
                        {formatDate(doc.date)}, {purposeText(doc)}
                      </span>
                      {rejectText(doc) && <span className="field-error">{rejectText(doc)}</span>}
                    </span>
                    <span className="r-end">
                      <span className="sum tnum">{formatMoney(doc.amount.kopecks)}</span>
                      <span className="r-sub">{STATUS_LABELS[doc.status] ?? doc.status}</span>
                      {doc.status === 'draft' && (
                        <button
                          className="btn btn-sign"
                          type="button"
                          onClick={() => setSignModal({ open: true, action: 'sign', docs: [doc] })}
                        >
                          Подписать
                        </button>
                      )}
                      {doc.status === 'sent' && (
                        <button
                          className="btn btn-secondary"
                          type="button"
                          onClick={() =>
                            setSignModal({ open: true, action: 'revoke', docs: [doc] })
                          }
                        >
                          Отозвать
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {section === 'statement' && (
            <section className="card flush">
              <div className="block-head">
                <h2 className="card-title">Выписка по счету</h2>
              </div>
              <ul className="rows">
                {operations.map((op) => (
                  <li key={op.id}>
                    <span className="r-main">
                      <span className="r-title">{cpName(op.counterpartyId) ?? op.purpose}</span>
                      <span className="r-sub">
                        {formatDate(op.date)}, {op.purpose}
                      </span>
                    </span>
                    <span className="r-end">
                      <span className={`sum tnum ${op.direction === 'incoming' ? 'in' : ''}`}>
                        {op.direction === 'incoming' ? '+' : '\u2212'}
                        {formatMoney(op.amount.kopecks)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {section === 'counterparties' && (
            <section className="card flush">
              <div className="block-head">
                <h2 className="card-title">Контрагенты</h2>
              </div>
              <ul className="rows">
                {counterparties.map((cp) => (
                  <li key={cp.id}>
                    <span className="r-main">
                      <span className="r-title">{cp.name}</span>
                      <span className="r-sub">
                        УНП {cp.unp}, {cp.bank.name} ({cp.bank.bic})
                      </span>
                      <span className="mono r-sub">{cp.iban}</span>
                    </span>
                    <span className="r-end">
                      <span className="r-sub">Платежей: {cp.paymentCount}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {section === 'taxes' && (
            <section className="card flush">
              <div className="block-head">
                <h2 className="card-title">Налоги и взносы</h2>
              </div>
              <ul className="rows">
                {taxes.map((tax) => (
                  <li key={tax.id}>
                    <span className="r-main">
                      <span className="r-title">{tax.name}</span>
                      <span className="r-sub">срок до {formatDate(tax.dueDate)}</span>
                    </span>
                    <span className="r-end">
                      <span className="sum tnum">{formatMoney(tax.amount.kopecks)}</span>
                      <span className="r-sub">
                        {tax.status === 'paid' ? 'Уплачен' : 'К оплате'}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>

      <div className={`vera-wrap ${mobileTab === 'vera' ? 'mobile-active' : ''}`}>
        <VeraPanel
          health={health}
          inputText={veraInput}
          onInputChange={setVeraInput}
          demoLine={demoLine}
          showSendHint={showSendHint}
          onClearSendHint={() => setShowSendHint(false)}
          onResult={handleVeraResult}
          onOpenSign={(docs, action, reqId) =>
            setSignModal({ open: true, action, docs, requestId: reqId })
          }
          onOpenTrace={(reqId) => {
            void loadTrace(reqId);
            setMobileTab('home');
          }}
          onNavigateTab={(tab) => {
            if (tab === 'payments' || tab === 'statement' || tab === 'taxes') {
              setSection(tab);
              setMobileTab(tab);
            }
          }}
          externalMessage={externalMsg}
        />
      </div>

      <nav className="mobile-tabbar" aria-label="Нижняя навигация">
        {(
          [
            ['home', 'Главная'],
            ['payments', 'Платежи'],
            ['vera', 'Вера'],
            ['statement', 'Выписка'],
            ['counterparties', 'Контрагенты'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`tabbar-item ${mobileTab === key ? 'active' : ''}`}
            onClick={() => {
              setMobileTab(key);
              if (key !== 'vera') setSection(key);
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      <ScenariosModal
        open={scenariosOpen}
        busy={scenarioBusy}
        onClose={() => setScenariosOpen(false)}
        onRun={(sc) => void handleRunScenario(sc)}
        onReset={() => void handleResetDemo()}
      />

      <SignModal
        open={signModal.open}
        action={signModal.action}
        documents={signModal.docs}
        demoMode={demoMode}
        requestId={signModal.requestId}
        onClose={() => setSignModal((prev) => ({ ...prev, open: false }))}
        onDone={(resultText) => {
          const reqId = signModal.requestId;
          setSignModal((prev) => ({ ...prev, open: false }));
          setExternalMsg({ id: `sign_${Date.now()}`, role: 'vera', text: resultText });
          void loadAll();
          if (reqId) void loadTrace(reqId);
        }}
      />
    </div>
  );
}
