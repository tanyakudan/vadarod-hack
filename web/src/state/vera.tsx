//разговор с Верой. Один обмен – одна просьба человека и ответ сервера: ход работы, карточки, уточнение, подпись.
//Текст ответа интерфейс не сочиняет: карточки приходят собранными из шаблонов, а итог подписи собирается тем же шаблоном
import { formatMoney, type Money } from '@vera/domain';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiError } from '../lib/api.ts';
import { answer, type Segment } from '../lib/copy.ts';
import { chat, stopChat, type AnswerCard, type ChatInput, type ChatResult } from '../lib/vera.ts';
import { useBank, type BankData } from './bank.tsx';
import { useSign, type SignDoc } from './sign.tsx';

export type SignedInfo = { docIds: string[]; segments: Segment[][] };

export type Exchange = {
  id: number;
  text: string;
  time: string;
  input: ChatInput;
  phase: 'running' | 'done' | 'error';
  requestId?: string;
  result?: ChatResult;
  errorCode?: string;
  //на карточке с выбором («Оплатить по плану» или «Оплатить все сейчас») ответ ждет человека: дальше не показываем
  choice?: string;
  signed?: SignedInfo;
  //обмен заменен следующим: человек нажал «Изменить» или ответил на уточнение. Его черновики уже не подписать
  superseded?: boolean;
};

//действия, после которых Вера ждет выбора человека, прежде чем показать «Как я поняла»
const DECISIONS = new Set([
  'payByPlan',
  'payAllNow',
  'setReminder',
  'useLastDay',
  'chooseOtherDay',
]);

export function visibleCards(ex: Exchange): AnswerCard[] {
  const cards = ex.result?.answer ?? [];
  if (ex.choice) return cards;
  const stop = cards.findIndex((c) => c.actions?.some((a) => DECISIONS.has(a)));
  return stop < 0 ? cards : cards.slice(0, stop + 1);
}

//уточнение, на которое человек еще не ответил: последнее без поля choose
export function pendingClarify(ex: Exchange) {
  const list = ex.result?.clarify ?? [];
  const last = list[list.length - 1];
  return last && last.choose === undefined ? last : null;
}

type VeraState = {
  exchanges: Exchange[];
  busy: boolean;
  draft: string;
  setDraft: (text: string) => void;
  send: (text: string, extra?: Partial<ChatInput>) => void;
  answerClarify: (ex: Exchange, label: string, value: string) => void;
  choose: (ex: Exchange, action: string, label: string) => void;
  edit: (ex: Exchange) => void;
  stop: () => void;
  sign: (ex: Exchange) => void;
  section: string;
  setSection: (section: string) => void;
};

const VeraContext = createContext<VeraState | null>(null);

const nowTime = () => new Date().toTimeString().slice(0, 5);
const sumKopecks = (list: Money[]) => list.reduce((s, m) => s + m.kopecks, 0);
const money = (kopecks: number): Money => ({ kopecks, currency: 'BYN' });

export function VeraProvider({ children }: { children: ReactNode }) {
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState('');
  const [section, setSection] = useState('home');
  const nextId = useRef(1);
  const running = useRef<{ id: number; requestId?: string; abort: AbortController } | null>(null);
  const { data, refresh } = useBank();
  //окно подписи закрывается позже, чем создан обработчик: остаток берем свежий, а не тот, что был при открытии
  const dataRef = useRef(data);
  dataRef.current = data;
  const signer = useSign();

  const patch = useCallback((id: number, change: Partial<Exchange>) => {
    setExchanges((list) => list.map((e) => (e.id === id ? { ...e, ...change } : e)));
  }, []);

  const run = useCallback(
    (text: string, input: ChatInput) => {
      if (running.current) return;
      const id = nextId.current++;
      const abort = new AbortController();
      running.current = { id, abort };
      setExchanges((list) => [...list, { id, text, time: nowTime(), input, phase: 'running' }]);
      chat(
        input,
        {
          started: (requestId) => {
            if (running.current?.id === id) running.current.requestId = requestId;
            patch(id, { requestId });
          },
        },
        abort.signal,
      )
        .then((result) => {
          patch(id, { phase: 'done', result, requestId: result.requestId });
          //Вера создала черновики или поменяла данные: экраны банка показывают то же, что и разговор
          if (result.drafts.length > 0) void refresh();
        })
        .catch((err: unknown) => {
          const code = err instanceof ApiError ? err.code : 'llm_unavailable';
          patch(id, { phase: 'error', errorCode: abort.signal.aborted ? 'stopped' : code });
        })
        .finally(() => {
          if (running.current?.id === id) running.current = null;
        });
    },
    [patch, refresh],
  );

  const send = useCallback(
    (text: string, extra: Partial<ChatInput> = {}) => {
      const clean = text.trim();
      if (!clean) return;
      //ответ на открытое уточнение текстом из поля: назначение платежа, сумма, дата
      const last = exchanges[exchanges.length - 1];
      const open = last && last.phase === 'done' && !last.superseded ? pendingClarify(last) : null;
      if (open && last && !extra.choices) {
        patch(last.id, { superseded: true });
        run(clean, { ...last.input, choices: [...(last.input.choices ?? []), clean] });
      } else {
        run(clean, { text: clean, section, ...extra });
      }
      setDraft('');
    },
    [exchanges, patch, run, section],
  );

  const answerClarify = useCallback(
    (ex: Exchange, label: string, value: string) => {
      patch(ex.id, { superseded: true });
      run(label, { ...ex.input, choices: [...(ex.input.choices ?? []), value] });
    },
    [patch, run],
  );

  //«Оплатить все сейчас» – новая просьба теми же словами кнопки, черновики прошлого плана банк удалит сам (decisions.md, 19)
  const choose = useCallback(
    (ex: Exchange, action: string, label: string) => {
      if (action === 'payByPlan') {
        patch(ex.id, { choice: label });
        return;
      }
      patch(ex.id, { choice: label, superseded: true });
      run(label, {
        text: label,
        section,
        replaceDraftIds: ex.result?.drafts.map((d) => d.document.id) ?? [],
      });
    },
    [patch, run, section],
  );

  //«Изменить» возвращает текст в поле, а при отправке банк удалит черновики этого плана
  const edit = useCallback(
    (ex: Exchange) => {
      patch(ex.id, { superseded: true });
      setDraft(ex.input.text);
      pendingReplace.current = ex.result?.drafts.map((d) => d.document.id) ?? [];
    },
    [patch],
  );
  const pendingReplace = useRef<string[]>([]);

  const stop = useCallback(() => {
    const cur = running.current;
    if (!cur) return;
    if (cur.requestId) void stopChat(cur.requestId).catch(() => undefined);
    cur.abort.abort();
  }, []);

  const sign = useCallback(
    (ex: Exchange) => {
      const drafts = (ex.result?.drafts ?? []).filter((d) => d.signable);
      if (drafts.length === 0) return;
      const docs: SignDoc[] = drafts.map((d) => ({
        id: d.document.id,
        hash: d.hash,
        title: d.document.beneficiary.name,
        note: d.document.purpose.join(' '),
        amount: d.document.amount,
      }));
      signer.open({
        action: 'sign',
        documents: docs,
        requestId: ex.requestId,
        onDone: (outcome) => {
          if (!outcome.ok) return;
          const segments = resultSegments(ex, docs, dataRef.current);
          patch(ex.id, { signed: { docIds: outcome.docIds, segments } });
          void refresh();
        },
      });
    },
    [patch, refresh, signer],
  );

  const sendWithReplace = useCallback(
    (text: string, extra: Partial<ChatInput> = {}) => {
      const replace = pendingReplace.current;
      pendingReplace.current = [];
      send(text, replace.length > 0 ? { ...extra, replaceDraftIds: replace } : extra);
    },
    [send],
  );

  const value = useMemo<VeraState>(
    () => ({
      exchanges,
      busy: exchanges.some((e) => e.phase === 'running'),
      draft,
      setDraft,
      send: sendWithReplace,
      answerClarify,
      choose,
      edit,
      stop,
      sign,
      section,
      setSection,
    }),
    [exchanges, draft, sendWithReplace, answerClarify, choose, edit, stop, sign, section],
  );
  return <VeraContext.Provider value={value}>{children}</VeraContext.Provider>;
}

//итог подписи по шаблону команды. Остаток после платежей считает код из остатка банка, модель тут не участвует
function resultSegments(ex: Exchange, docs: SignDoc[], data: BankData | null): Segment[][] {
  const command = ex.result?.calls?.[0]?.command ?? 'draft_payment';
  const total = sumKopecks(docs.map((d) => d.amount));
  const out: Segment[][] = [];
  const first = ex.result?.drafts[0]?.document;
  const main =
    command === 'draft_batch'
      ? answer('commands.draft_batch.result', {
          count: docs.length,
          total: money(total),
          remaining: money((data?.balance.balance.kopecks ?? 0) - total),
        })
      : first
        ? answer(`commands.${command}.result`, {
            docNo: first.number,
            amount: first.amount,
            counterparty: first.beneficiary.name,
          })
        : null;
  if (main) out.push(main);
  for (const r of ex.result?.reminders ?? []) {
    const numbers = r.invoiceIds.map((id) => data?.invoices.find((i) => i.id === id)?.number ?? id);
    const line = answer('commands.draft_batch.reminderSet', {
      postponedCount: numbers.length,
      postponedList: numbers,
      reminderDate: r.date,
    });
    if (line) out.push(line);
  }
  return out;
}

export function useVera(): VeraState {
  const ctx = useContext(VeraContext);
  if (!ctx) throw new Error('useVera вне VeraProvider');
  return ctx;
}

export const totalOf = (list: Money[]): string => formatMoney(money(sumKopecks(list)));
