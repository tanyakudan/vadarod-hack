//данные банка для экранов, один раз при входе и заново после подписи, отзыва и ответов Веры.
//Экраны ничего не считают сами, кроме простых сумм для подписей; правила и резерв считает банк и Вера
import type {
  Account,
  Balance,
  Counterparty,
  Invoice,
  PaymentDocument,
  Schedule,
  TaxItem,
} from '@vera/domain';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { bank } from '../lib/api.ts';

export type BankData = {
  account: Account;
  balance: Balance;
  invoices: Invoice[];
  taxes: TaxItem[];
  counterparties: Counterparty[];
  documents: PaymentDocument[];
  schedules: Schedule[];
};

type BankState = {
  data: BankData | null;
  failed: boolean;
  refresh: () => Promise<void>;
  counterparty: (id: string | null | undefined) => Counterparty | undefined;
};

const BankContext = createContext<BankState | null>(null);

async function loadAll(): Promise<BankData> {
  const [account, balance, invoices, taxes, counterparties, documents, schedules] =
    await Promise.all([
      bank.account(),
      bank.balance(),
      bank.invoices(),
      bank.taxes(),
      bank.counterparties(),
      bank.documents(),
      bank.schedules(),
    ]);
  return { account, balance, invoices, taxes, counterparties, documents, schedules };
}

export function BankProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<BankData | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setData(await loadAll());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  //документы после подписи меняют статус сами, банк принимает и исполняет их с задержкой (contracts/bank-api.md, раздел 5).
  //Пока есть документ в пути, переспрашиваем банк, чтобы «Отправлен» сменился на «Исполнен» без перезагрузки
  const inFlight =
    data?.documents.some((d) => ['signed', 'sent', 'accepted'].includes(d.status)) ?? false;
  useEffect(() => {
    if (!inFlight) return;
    const timer = window.setInterval(
      () => void refresh(),
      Number(import.meta.env.VITE_POLL_MS ?? 4000),
    );
    return () => window.clearInterval(timer);
  }, [inFlight, refresh]);

  const value = useMemo<BankState>(
    () => ({
      data,
      failed,
      refresh,
      counterparty: (id) => (id ? data?.counterparties.find((c) => c.id === id) : undefined),
    }),
    [data, failed, refresh],
  );
  return <BankContext.Provider value={value}>{children}</BankContext.Provider>;
}

export function useBank(): BankState {
  const ctx = useContext(BankContext);
  if (!ctx) throw new Error('useBank вне BankProvider');
  return ctx;
}
