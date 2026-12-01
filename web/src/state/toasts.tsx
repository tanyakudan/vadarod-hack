//уведомления внизу справа на компьютере и баннером сверху на телефоне (components.md, «Уведомления»).
//Уведомление уходит само, но его можно закрыть раньше: человек не ждет, пока исчезнет анимация
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type Toast = {
  id: number;
  tone: 'ok' | 'fail' | 'vera' | 'info';
  title: string;
  text?: string;
  time?: string;
  action?: { label: string; run: () => void };
  leaving?: boolean;
};

type ToastState = {
  toasts: Toast[];
  show: (toast: Omit<Toast, 'id'>) => void;
  dismiss: (id: number) => void;
};

const ToastContext = createContext<ToastState | null>(null);
//сколько уведомление висит, если его не трогать. Решение для демо: успеть прочитать две строки
const TOAST_MS = 6000;
//уход длится столько же, сколько токен duration-base: после него уведомление убираем из дерева
const LEAVE_MS = 240;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), LEAVE_MS);
  }, []);

  const show = useCallback(
    (toast: Omit<Toast, 'id'>) => {
      const id = next.current++;
      //одновременно держим не больше двух: третье вытесняет самое старое, стопка не растет над разговором
      setToasts((list) => [...list.slice(-1), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), TOAST_MS);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toasts, show, dismiss }), [toasts, show, dismiss]);
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToasts(): ToastState {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToasts вне ToastProvider');
  return ctx;
}
