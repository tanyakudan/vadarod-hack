//подпись одна на весь банк, черновики Веры, платежи из «К оплате» и отзыв идут через одно окно (app-map.md, «Навигация»).
//Окно получает документы с хешами, которые человек видел. Если черновик поменяется, банк не примет код (hash_mismatch)
import type { Money } from '@vera/domain';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type SignDoc = {
  id: string;
  hash: string;
  title: string;
  note?: string;
  amount: Money;
};

export type SignOutcome = { ok: true; docIds: string[] } | { ok: false };

export type SignTask = {
  action: 'sign' | 'revoke';
  documents: SignDoc[];
  requestId?: string;
  onDone?: (outcome: SignOutcome) => void;
};

type SignState = {
  task: SignTask | null;
  open: (task: SignTask) => void;
  close: (outcome: SignOutcome) => void;
};

const SignContext = createContext<SignState | null>(null);

export function SignProvider({ children }: { children: ReactNode }) {
  const [task, setTask] = useState<SignTask | null>(null);
  //итог отдаем тому, кто открыл окно, ровно один раз, ссылка не зависит от повторного рендера
  const current = useRef<SignTask | null>(null);

  const open = useCallback((next: SignTask) => {
    current.current = next;
    setTask(next);
  }, []);
  const close = useCallback((outcome: SignOutcome) => {
    const done = current.current?.onDone;
    current.current = null;
    setTask(null);
    done?.(outcome);
  }, []);

  const value = useMemo(() => ({ task, open, close }), [task, open, close]);
  return <SignContext.Provider value={value}>{children}</SignContext.Provider>;
}

export function useSign(): SignState {
  const ctx = useContext(SignContext);
  if (!ctx) throw new Error('useSign вне SignProvider');
  return ctx;
}
