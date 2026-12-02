//интерактивная форма для недостающих параметров банковских услуг (44 джсоно-укладчика)
import { useState } from 'react';

export type ServiceFieldKind = 'number' | 'select' | 'text';

export type ServiceFieldSpec = {
  name: string;
  label: string;
  kind: ServiceFieldKind;
  placeholder?: string;
  options?: readonly { value: string; label: string }[];
};

const FIELD_SPECS: Record<string, ServiceFieldSpec> = {
  amount: {
    name: 'amount',
    label: 'Сумма',
    kind: 'number',
    placeholder: 'Например, 500',
  },
  currency: {
    name: 'currency',
    label: 'Валюта',
    kind: 'select',
    options: [
      { value: 'BYN', label: 'BYN (белорусский рубль)' },
      { value: 'USD', label: 'USD (доллар США)' },
      { value: 'EUR', label: 'EUR (евро)' },
      { value: 'RUB', label: 'RUB (российский рубль)' },
      { value: 'CNY', label: 'CNY (юань)' },
    ],
  },
  termMonths: {
    name: 'termMonths',
    label: 'Срок (месяцев)',
    kind: 'number',
    placeholder: 'Например, 12',
  },
  quantity: {
    name: 'quantity',
    label: 'Количество',
    kind: 'number',
    placeholder: 'Например, 1',
  },
  channel: {
    name: 'channel',
    label: 'Способ получения',
    kind: 'select',
    options: [
      { value: 'electronic', label: 'Электронно' },
      { value: 'mobile', label: 'В мобильном приложении' },
      { value: 'atm', label: 'В банкомате' },
      { value: 'cash_desk', label: 'В кассе отделения' },
      { value: 'paper', label: 'На бумаге' },
    ],
  },
  direction: {
    name: 'direction',
    label: 'Направление операции',
    kind: 'select',
    options: [
      { value: 'buy', label: 'Покупка валюты' },
      { value: 'sell', label: 'Продажа валюты' },
    ],
  },
  entityType: {
    name: 'entityType',
    label: 'Форма бизнеса',
    kind: 'select',
    options: [
      { value: 'IP', label: 'ИП' },
      { value: 'OOO', label: 'ООО' },
    ],
  },
  accountingSystem: {
    name: 'accountingSystem',
    label: 'Бухгалтерская система',
    kind: 'text',
    placeholder: 'Например, 1С',
  },
};

export function getServiceFieldSpec(paramName: string): ServiceFieldSpec {
  return (
    FIELD_SPECS[paramName] ?? {
      name: paramName,
      label: paramName,
      kind: 'text',
      placeholder: 'Введите значение',
    }
  );
}

const CHANNEL_TEXT: Record<string, string> = {
  electronic: 'электронно',
  mobile: 'в приложении',
  atm: 'в банкомате',
  cash_desk: 'в кассе',
  paper: 'на бумаге',
};

const DIRECTION_TEXT: Record<string, string> = {
  buy: 'покупка валюты',
  sell: 'продажа валюты',
};

const ENTITY_TEXT: Record<string, string> = {
  IP: 'ИП',
  OOO: 'ООО',
};

const CHANNEL_DISPLAY: Record<string, string> = {
  electronic: 'Электронно',
  mobile: 'В мобильном приложении',
  atm: 'В банкомате',
  cash_desk: 'В кассе отделения',
  paper: 'На бумаге',
};

const DIRECTION_DISPLAY: Record<string, string> = {
  buy: 'Покупка валюты',
  sell: 'Продажа валюты',
};

const CATEGORY_DISPLAY: Record<string, string> = {
  rko: 'Расчетно-кассовое обслуживание',
  acquiring: 'Эквайринг',
  ved: 'Валютный контроль и ВЭД',
  payroll: 'Зарплатные проекты',
  online: 'Онлайн-сервисы и управление',
  credit: 'Кредитование и финансирование',
  finance: 'Финансовые инструменты',
  non_financial: 'Сопутствующие сервисы',
  special: 'Специальные сервисы',
};

export type ServiceApplicationView = {
  title: string;
  category: string;
  statusLabel: string;
  requiresSign: boolean;
  rows: Array<{ label: string; value: string }>;
};

//превращает заполненный JSON услуги в человекочитаемую заявку без сырого JSON
export function formatServiceApplicationView(
  serviceJson: Record<string, unknown>,
  signed: boolean,
): ServiceApplicationView {
  const title = typeof serviceJson.title === 'string' ? serviceJson.title : 'Банковская заявка';
  const rawCategory = typeof serviceJson.category === 'string' ? serviceJson.category : '';
  const category = CATEGORY_DISPLAY[rawCategory] ?? rawCategory;
  const requiresSign = Boolean(serviceJson.requiresSign);
  const rawParams =
    serviceJson.params && typeof serviceJson.params === 'object'
      ? (serviceJson.params as Record<string, unknown>)
      : {};

  const rows: Array<{ label: string; value: string }> = [];
  const amount = rawParams.amount;
  const currency = typeof rawParams.currency === 'string' ? rawParams.currency : null;

  if (typeof amount === 'number' && Number.isFinite(amount)) {
    rows.push({
      label: 'Сумма',
      value: currency ? `${amount} ${currency}` : `${amount} BYN`,
    });
  } else if (currency) {
    rows.push({ label: 'Валюта', value: currency });
  }

  for (const [key, val] of Object.entries(rawParams)) {
    if (
      key === 'amount' ||
      key === 'currency' ||
      key === 'comment' ||
      val === null ||
      val === undefined ||
      val === ''
    ) {
      continue;
    }
    const spec = getServiceFieldSpec(key);
    let formatted = String(val);
    if (key === 'termMonths') formatted = `${formatted} мес.`;
    else if (key === 'quantity') formatted = `${formatted} шт.`;
    else if (key === 'channel') formatted = CHANNEL_DISPLAY[formatted] ?? formatted;
    else if (key === 'direction') formatted = DIRECTION_DISPLAY[formatted] ?? formatted;
    else if (key === 'entityType') formatted = ENTITY_TEXT[formatted] ?? formatted;
    rows.push({ label: spec.label, value: formatted });
  }

  const statusLabel = signed
    ? 'Подписана и отправлена'
    : requiresSign
      ? 'Готова к подписи'
      : 'Готова к отправке';

  return { title, category, statusLabel, requiresSign, rows };
}

export function ServiceApplicationCard({
  serviceJson,
  signed,
}: {
  serviceJson: Record<string, unknown>;
  signed: boolean;
}) {
  const view = formatServiceApplicationView(serviceJson, signed);
  return (
    <article className="card appear" aria-label={`Заявка: ${view.title}`}>
      <div className="row">
        <span className="who">Заявка: {view.title}</span>
        <span className="cap">{view.statusLabel}</span>
      </div>
      {view.category && (
        <div className="row">
          <span className="cap">Раздел</span>
          <span>{view.category}</span>
        </div>
      )}
      {view.rows.map((r) => (
        <div key={r.label} className="row">
          <span className="cap">{r.label}</span>
          <span className="num">{r.value}</span>
        </div>
      ))}
      <div className="row">
        <span className="cap">Подпись</span>
        <span>{view.requiresSign ? 'Требуется подпись ИП' : 'Не требуется'}</span>
      </div>
    </article>
  );
}

//собирает заполненные поля формы в чистую строку для дозаполнения джсоно-укладчика
export function buildServiceFormSubmission(
  missingParams: readonly string[],
  values: Record<string, string>,
): { label: string; value: string } {
  const parts: string[] = [];
  const hasAmount = missingParams.includes('amount');
  const hasCurrency = missingParams.includes('currency');

  if (hasAmount) {
    const amt = (values.amount ?? '').trim();
    const cur = hasCurrency ? (values.currency ?? '').trim() : '';
    if (amt) parts.push(cur ? `${amt} ${cur}` : `${amt} BYN`);
  } else if (hasCurrency) {
    const cur = (values.currency ?? '').trim();
    if (cur) parts.push(cur);
  }

  for (const param of missingParams) {
    if (param === 'amount' || param === 'currency') continue;
    const raw = (values[param] ?? '').trim();
    if (!raw) continue;
    if (param === 'termMonths') parts.push(`на ${raw} месяцев`);
    else if (param === 'quantity') parts.push(`${raw} штук`);
    else if (param === 'channel') parts.push(CHANNEL_TEXT[raw] ?? raw);
    else if (param === 'direction') parts.push(DIRECTION_TEXT[raw] ?? raw);
    else if (param === 'entityType') parts.push(ENTITY_TEXT[raw] ?? raw);
    else parts.push(raw);
  }

  const joined = parts.join(', ');
  return { label: joined, value: joined };
}

export function ServiceParamsForm({
  missingParams,
  onSubmit,
}: {
  missingParams: readonly string[];
  onSubmit: (label: string, value: string) => void;
}) {
  const specs = missingParams.map(getServiceFieldSpec);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const s of specs) {
      init[s.name] = s.kind === 'select' ? (s.options?.[0]?.value ?? '') : '';
    }
    return init;
  });

  const allFilled = specs.every((s) => (values[s.name] ?? '').trim().length > 0);

  return (
    <form
      className="card clarify appear"
      onSubmit={(e) => {
        e.preventDefault();
        if (!allFilled) return;
        const sub = buildServiceFormSubmission(missingParams, values);
        if (sub.value) onSubmit(sub.label, sub.value);
      }}
    >
      <div className="stack">
        {specs.map((field) => (
          <label key={field.name} className="stack" style={{ gap: '4px' }}>
            <span className="cap">{field.label}</span>
            {field.kind === 'select' ? (
              <select
                value={values[field.name] ?? ''}
                onChange={(e) => setValues((prev) => ({ ...prev, [field.name]: e.target.value }))}
              >
                {(field.options ?? []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={field.kind === 'number' ? 'number' : 'text'}
                min={field.kind === 'number' ? '0.01' : undefined}
                step={field.kind === 'number' ? 'any' : undefined}
                placeholder={field.placeholder}
                value={values[field.name] ?? ''}
                onChange={(e) => setValues((prev) => ({ ...prev, [field.name]: e.target.value }))}
              />
            )}
          </label>
        ))}
      </div>
      <button type="submit" className="btn btn-primary" disabled={!allFilled}>
        Продолжить
      </button>
    </form>
  );
}
