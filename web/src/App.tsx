//временная страница каркаса: показывает, что интерфейс достучался до Веры и до шлюза банка.
//Настоящие экраны по макетам docs/design/screens/ появятся в С12
import { useEffect, useState } from 'react';

type Check = { path: string; label: string };
type State = 'wait' | 'ok' | 'down';

const CHECKS: Check[] = [
  { path: '/api/vera/health', label: 'Вера' },
  { path: '/api/bank/health', label: 'Банк через шлюз Веры' },
];

const STATE_TEXT: Record<State, string> = {
  wait: 'проверяем',
  ok: 'на связи',
  down: 'не отвечает',
};

function useHealth(path: string): State {
  const [state, setState] = useState<State>('wait');
  useEffect(() => {
    fetch(path)
      .then((res) => setState(res.ok ? 'ok' : 'down'))
      .catch(() => setState('down'));
  }, [path]);
  return state;
}

function Row({ check }: { check: Check }) {
  const state = useHealth(check.path);
  return (
    <li className={`row row-${state}`}>
      <span>{check.label}</span>
      <span>{STATE_TEXT[state]}</span>
    </li>
  );
}

export function App() {
  return (
    <main className="page">
      <h1>Демобанк</h1>
      <p className="note">Каркас приложения. Экраны появятся позже, сейчас здесь проверка связи.</p>
      <ul className="rows">
        {CHECKS.map((check) => (
          <Row key={check.path} check={check} />
        ))}
      </ul>
    </main>
  );
}
