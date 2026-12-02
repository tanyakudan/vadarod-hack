//состояние демо-режима, берется из /api/vera/health, управляет сценариями, банком, режимом модели и сбросом песочницы
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { setDemoModeActive } from '../lib/api.ts';
import { demoApi, type DemoBank, type DemoLlmMode, type DemoScenario } from '../lib/demo.ts';
import { navigate } from '../lib/router.ts';
import { useBank } from './bank.tsx';
import { useToasts } from './toasts.tsx';
import { useVera } from './vera.tsx';

export type ActiveScenarioBanner = {
  id: string;
  title: string;
  note: string;
  hasPrompt: boolean;
  followUp?: string;
};

type DemoState = {
  demoMode: boolean;
  bank: DemoBank;
  llmMode: DemoLlmMode;
  llmAvailable: boolean;
  llmModel: string;
  rejectNext: boolean;
  bankUnavailable: boolean;
  busy: boolean;
  scenariosOpen: boolean;
  openScenarios: () => void;
  closeScenarios: () => void;
  activeScenario: ActiveScenarioBanner | null;
  clearPromptHint: () => void;
  runScenario: (scenario: DemoScenario, opts: { mobile: boolean }) => Promise<void>;
  resetSandbox: () => Promise<void>;
  switchBank: (bank: DemoBank) => Promise<void>;
  switchModel: (mode: DemoLlmMode, available: boolean) => Promise<void>;
  toggleRejectNext: (enabled: boolean) => Promise<void>;
  toggleUnavailable: (enabled: boolean) => Promise<void>;
  advanceTo2811: () => Promise<void>;
};

const DemoContext = createContext<DemoState | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [demoMode, setDemoMode] = useState(import.meta.env.VITE_DEMO_MODE === '1');
  const [bankName, setBankName] = useState<DemoBank>('demo');
  const [llmMode, setLlmMode] = useState<DemoLlmMode>('ollama');
  const [llmAvailable, setLlmAvailable] = useState(true);
  const [llmModel, setLlmModel] = useState('');
  const [rejectNext, setRejectNext] = useState(false);
  const [bankUnavailable, setBankUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scenariosOpen, setScenariosOpen] = useState(false);
  const [activeScenario, setActiveScenario] = useState<ActiveScenarioBanner | null>(null);
  const defaultLlmModeRef = useRef<DemoLlmMode>('ollama');

  const bankCtx = useBank();
  const vera = useVera();
  const toasts = useToasts();

  const loadHealth = useCallback(async () => {
    try {
      const h = await demoApi.health();
      setDemoMode(h.demoMode);
      setDemoModeActive(h.demoMode);
      setBankName(h.bank);
      setLlmMode(h.llmMode);
      defaultLlmModeRef.current = h.llmMode === 'adversarial' ? 'replay' : h.llmMode;
      setLlmAvailable(h.llmAvailable);
      setLlmModel(h.llmModel);
    } catch {
      //если сервер Веры недоступен, оставляем значение из env
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const clearPromptHint = useCallback(() => {
    setActiveScenario((cur) => (cur ? { ...cur, hasPrompt: false } : null));
  }, []);

  const switchBank = useCallback(
    async (next: DemoBank) => {
      setBusy(true);
      try {
        const res = await demoApi.setMode({ bank: next });
        setBankName(res.bank);
        await bankCtx.refresh();
      } catch {
        toasts.show({ tone: 'fail', title: 'Не удалось переключить банк' });
      } finally {
        setBusy(false);
      }
    },
    [bankCtx, toasts],
  );

  const switchModel = useCallback(
    async (mode: DemoLlmMode, available: boolean) => {
      setBusy(true);
      try {
        const res = await demoApi.setMode({ llmMode: mode, llmAvailable: available });
        setLlmMode(res.llmMode);
        setLlmAvailable(res.llmAvailable);
      } catch {
        toasts.show({ tone: 'fail', title: 'Не удалось переключить модель' });
      } finally {
        setBusy(false);
      }
    },
    [toasts],
  );

  const toggleRejectNext = useCallback(
    async (enabled: boolean) => {
      setBusy(true);
      try {
        await demoApi.rejectNext(enabled);
        setRejectNext(enabled);
      } catch {
        toasts.show({ tone: 'fail', title: 'Не удалось изменить настройку' });
      } finally {
        setBusy(false);
      }
    },
    [toasts],
  );

  const toggleUnavailable = useCallback(
    async (enabled: boolean) => {
      setBusy(true);
      try {
        await demoApi.unavailable(enabled);
        setBankUnavailable(enabled);
      } catch {
        toasts.show({ tone: 'fail', title: 'Не удалось изменить настройку' });
      } finally {
        setBusy(false);
      }
    },
    [toasts],
  );

  const advanceTo2811 = useCallback(async () => {
    setBusy(true);
    try {
      await demoApi.clock('2026-11-28T11:05:00Z');
      await bankCtx.refresh();
      toasts.show({ tone: 'ok', title: 'Дата банка: 28.11.2026, 11:05' });
    } catch {
      toasts.show({ tone: 'fail', title: 'Не удалось перевести часы банка' });
    } finally {
      setBusy(false);
    }
  }, [bankCtx, toasts]);

  const resetSandbox = useCallback(async () => {
    setBusy(true);
    try {
      await demoApi.reset();
      setRejectNext(false);
      setBankUnavailable(false);
      setActiveScenario(null);
      vera.reset();
      await loadHealth();
      await bankCtx.refresh();
      toasts.show({ tone: 'ok', title: 'Данные этой копии сброшены' });
    } catch {
      toasts.show({ tone: 'fail', title: 'Не удалось сбросить данные' });
    } finally {
      setBusy(false);
    }
  }, [bankCtx, loadHealth, toasts, vera]);

  const runScenario = useCallback(
    async (scenario: DemoScenario, opts: { mobile: boolean }) => {
      setBusy(true);
      try {
        await demoApi.setState(scenario.state);
        const targetBank: DemoBank = scenario.bank ?? 'demo';
        const targetMode: DemoLlmMode = scenario.llmMode ?? defaultLlmModeRef.current;
        const targetAvail = scenario.llmAvailable ?? true;
        const res = await demoApi.setMode({
          bank: targetBank,
          llmMode: targetMode,
          llmAvailable: targetAvail,
        });
        setBankName(res.bank);
        setLlmMode(res.llmMode);
        setLlmAvailable(res.llmAvailable);
        setRejectNext(false);
        setBankUnavailable(false);
        await bankCtx.refresh();

        setScenariosOpen(false);
        const banner: ActiveScenarioBanner = {
          id: scenario.id,
          title: scenario.title,
          note: scenario.stateNote,
          hasPrompt: scenario.request.trim().length > 0,
          followUp: scenario.followUp,
        };
        setActiveScenario(banner);

        if (scenario.openTrace) {
          const lastReq = [...vera.exchanges].reverse().find((e) => e.requestId)?.requestId;
          if (lastReq) {
            navigate({ name: 'trace', requestId: lastReq });
          } else {
            //если в песочнице еще нет запросов, подставляем главный сценарий, после ответа откроется журнал
            vera.reset();
            vera.setDraft('Оплати счета на этой неделе, чтобы хватило на налог');
            setActiveScenario({ ...banner, hasPrompt: true });
            if (opts.mobile) navigate({ name: 'vera' });
          }
          return;
        }

        vera.reset();
        vera.setDraft(scenario.request);
        if (opts.mobile) {
          navigate({ name: 'vera' });
        } else {
          navigate({ name: 'home' });
        }
      } catch {
        toasts.show({ tone: 'fail', title: 'Не удалось запустить сценарий' });
      } finally {
        setBusy(false);
      }
    },
    [bankCtx, toasts, vera],
  );

  const value = useMemo<DemoState>(
    () => ({
      demoMode,
      bank: bankName,
      llmMode,
      llmAvailable,
      llmModel,
      rejectNext,
      bankUnavailable,
      busy,
      scenariosOpen,
      openScenarios: () => setScenariosOpen(true),
      closeScenarios: () => setScenariosOpen(false),
      activeScenario,
      clearPromptHint,
      runScenario,
      resetSandbox,
      switchBank,
      switchModel,
      toggleRejectNext,
      toggleUnavailable,
      advanceTo2811,
    }),
    [
      demoMode,
      bankName,
      llmMode,
      llmAvailable,
      llmModel,
      rejectNext,
      bankUnavailable,
      busy,
      scenariosOpen,
      activeScenario,
      clearPromptHint,
      runScenario,
      resetSandbox,
      switchBank,
      switchModel,
      toggleRejectNext,
      toggleUnavailable,
      advanceTo2811,
    ],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoState {
  const ctx = useContext(DemoContext);
  if (!ctx) throw new Error('useDemo вне DemoProvider');
  return ctx;
}
