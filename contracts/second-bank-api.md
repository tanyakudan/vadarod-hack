# API Второго банка

Второй банк нужен для хода «смена банка вживую» (`AGENTS.md`, раздел 6). У него нет интерфейса, только API, и формат нарочно другой: другие имена полей, суммы строкой, даты по-русски, свои статусы, ошибки числами, списки по страницам. Вера при этом не меняется: адаптер `HttpBankGateway` приводит ответы к тем же типам, что и у Демобанка, и проходит те же контрактные тесты (`packages/gateway/test/contract.test.ts`).

Данные те же, что в сиде Демобанка: тот же ИП, тот же счет, те же счета к оплате. Меняется только способ, которым банк о них говорит. Так на защите видно, что одинаковый ответ Веры пришел из другого источника (`decisions.md`, 70).

Образец формата взят из макета панели демо `docs/design/screens/moves/03-demo-panel.html`.

## 1. Основа

| Что | Как |
|---|---|
| Адрес | `SECOND_BANK_URL` из `.env`, по умолчанию `http://127.0.0.1:4011`. Пути начинаются с `/v2` |
| Где живет имитация | Предложение: `bank/src/second/`, отдельный сервер Fastify на той же базе SQLite и с теми же функциями правил. Решает Антон |
| Счет | Счет указывается номером IBAN в параметре `iban`, а не идентификатором |
| Идентификаторы | Числа: `partner_id`, `bill_id`, `doc_id`. Адаптер добавляет префикс домена: `31` → `cp_31`, `17` → `inv_17`, `21` → `d_21`. В имитации числа совпадают с сидом Демобанка, поэтому идентификаторы у Веры одинаковые в обоих банках. Ожидаемая оплата без нашего счета – `bill_id: 101` → `inv_101` (`bank-api.md`, раздел 4.5). Остальные: `item_id` → `tax_`, `copy_of` → `d_`, `standing_id` → `sch_`, `otp_id` → `sr_`, `op_id` → `op_` |
| Ключ идемпотентности | Заголовок `Request-Key` вместо `Idempotency-Key` |
| Номер запроса Веры | Заголовок `X-Trace` вместо `X-Request-Id` |
| Песочница | Заголовок `X-Sandbox-Id`, как у Демобанка, при `DEMO_MODE=1` во всех запросах. Песочницы у банков общие: банк один, форматов два (`bank-api.md`, раздел 10.1). Без заголовка в демо-режиме – ошибка `1004` |
| Какие запросы с ключом | `POST /v2/payments`, `POST /v2/otp`, `POST /v2/otp/{otp_id}`, `POST /v2/standing`, как у Демобанка |

### Как адаптер приводит значения

| Что | Второй банк | Вера (`packages/domain`) | Правило адаптера |
|---|---|---|---|
| Сумма | `"3950.00"`, строка с точкой и двумя знаками | `{ "kopecks": 395000, "currency": "BYN" }` | Строка проходит выражение `^\d+\.\d{2}$`, рубли и копейки берутся из строки целыми числами. `parseFloat` и деление запрещены (`AGENTS.md`, правило 9) |
| Валюта | `"933"` | `"BYN"` | Принимается только `933`, иначе ошибка `unsupported_currency`. Источник кода 933 не найден, В-12 |
| Дата | `"23.11.2026"` | `"2026-11-23"` | Разбор по шаблону `ДД.ММ.ГГГГ`, проверка, что дата существует |
| Время | `"23.11.2026 14:05:03"`, по Минску | `"2026-11-23T14:05:03+03:00"` | Часовой пояс `Europe/Minsk` |
| Код назначения | Три поля: `pay_kind`, `pay_sign`, `knp` | `{ "paymentKind", "sign", "knp" }` | Один к одному |
| Направление операции | `"dc": "D"` или `"C"`: дебет или кредит счета | `"outgoing"` или `"incoming"` | `D` → `outgoing`, `C` → `incoming` |
| Списки | `{ "rows": […], "page": 1, "pages": 3 }` | Массив целиком | Адаптер читает страницы по порядку, пока `page` не равна `pages`. Размер страницы `size`, не больше 50, адаптер всегда просит 50. Пустой список – `rows: []`, `page: 1`, `pages: 1` |
| Хеш документа | `checksum` | `hash` | Передается как есть. Для Веры хеш – непрозрачная строка, она только сравнивает его на равенство |

### Ошибки

Успешный ответ – HTTP `200` и объект без обертки. Ошибка – тоже HTTP `200`, но с полем `err`. Сбой самого банка – HTTP `502` или `503`, тело может быть пустым.

```json
{ "err": { "no": 3104, "text": "document state does not allow recall" } }
```

Адаптер проверяет поле `err` до схемы ответа: иначе ошибка прошла бы как пустой успешный ответ. Таблица кодов – раздел 6.

## 2. Методы

| `BankGateway` | Второй банк | Демобанк для сравнения |
|---|---|---|
| `getAccount` | `GET /v2/accounts?iban=` | `GET /accounts/{id}` |
| `getBalance` | `GET /v2/balances?iban=` | `GET /accounts/{id}/balance` |
| `getStatement` | `GET /v2/statement?iban=&date_from=&date_to=` | `GET /accounts/{id}/statement` |
| `findCounterparties` | `GET /v2/partners?search=` | `GET /counterparties?query=` |
| `listInvoices` | `GET /v2/bills` | `GET /invoices` |
| `getTaxCalendar` | `GET /v2/budget-calendar` | `GET /tax-calendar` |
| `createDraft` | `POST /v2/payments` | `POST /drafts` |
| `deleteDraft` | `DELETE /v2/payments/{doc_id}` | `DELETE /documents/{id}` |
| `getDocument` | `GET /v2/payments/{doc_id}` | `GET /documents/{id}` |
| `listDocuments` | `GET /v2/payments` | `GET /documents` |
| `requestSignCode` | `POST /v2/otp` | `POST /sign-requests` |
| `signDrafts`, `revokeDocument` | `POST /v2/otp/{otp_id}` | `POST /sign-requests/{id}/confirm` |
| `createSchedule`, `listSchedules`, `stopSchedule` | `POST /v2/standing`, `GET /v2/standing`, `POST /v2/standing/{id}/off` | `/schedules` |

Методов панели демо у Второго банка нет: дата, отказ и сброс общие, их переключает Демобанк (`bank-api.md`, раздел 10).

### 2.1. Счет

`GET /v2/accounts?iban=BY88DEMO30130000000000000001`

```json
{
  "iban": "BY88DEMO30130000000000000001",
  "ccy": "933",
  "owner_type": "IP",
  "owner_name": "ИП Котова А. В.",
  "owner_fio": "Котова Анна Викторовна",
  "owner_unp": "999000001",
  "bic": "DEMOBY2X",
  "bank_name": "Демобанк",
  "opened": "01.09.2026",
  "op_day": "23.11.2026",
  "op_day_end": "16:00",
  "op_day_open": true,
  "op_day_next": "24.11.2026"
}
```

`opened` → `historyStart`. Поля `op_day*` – операционный день по часам банка (`bank-api.md`, раздел 5.1): `op_day` → `bankDay.date`, `op_day_end` → `bankDay.end`, `op_day_open` → `bankDay.isOpen`, `op_day_next` → `bankDay.next`. Адаптер их не пересчитывает: время окончания дня знает банк. `owner_type`: `IP` → `ip`, `UL` → `legal`. Адаптер берет `accountId` из своей настройки: `acc_1` соответствует этому IBAN.

### 2.2. Остаток

`GET /v2/balances?iban=BY88DEMO30130000000000000001`

```json
{
  "iban": "BY88DEMO30130000000000000001",
  "amount": "3950.00",
  "hold": "0.00",
  "ccy": "933",
  "date": "23.11.2026 14:05:03"
}
```

Вера получает тот же `Balance`, что и от Демобанка:

```json
{ "accountId": "acc_1", "balance": { "kopecks": 395000, "currency": "BYN" }, "pending": { "kopecks": 0, "currency": "BYN" }, "asOf": "2026-11-23T14:05:03+03:00" }
```

`hold` → `pending`.

### 2.3. Выписка

`GET /v2/statement?iban=BY88DEMO30130000000000000001&date_from=01.10.2026&date_to=31.10.2026&page=1&size=50`

Необязательные фильтры, как у Демобанка: `partner_id` – только операции с этим контрагентом, `dc` – `D` или `C`.

```json
{
  "iban": "BY88DEMO30130000000000000001",
  "date_from": "01.10.2026",
  "date_to": "31.10.2026",
  "opened": "01.09.2026",
  "saldo_in": "3305.80",
  "saldo_out": "2497.90",
  "turnover_dt": "4957.90",
  "turnover_ct": "4150.00",
  "ccy": "933",
  "rows": [
    {
      "op_id": 203,
      "op_date": "03.10.2026",
      "dc": "D",
      "amount": "180.00",
      "partner_id": 32,
      "details": "Оплата за доставку",
      "category": "delivery",
      "doc_id": 202
    }
  ],
  "page": 1,
  "pages": 1
}
```

| Второй банк | `Statement` |
|---|---|
| `saldo_in`, `saldo_out` | `openingBalance`, `closingBalance` |
| `turnover_dt` | `expense`: обороты по дебету, деньги ушли |
| `turnover_ct` | `income`: обороты по кредиту, деньги пришли |
| `opened` | `historyStart` |
| `rows[].op_id` | `operations[].id`: `op_203` |

Период целиком раньше даты открытия: Второй банк отвечает ошибкой `2201`, а не пустым списком. Если период только начинается раньше, ошибки нет: `date_from` в ответе равна `opened`, как `from` у Демобанка. У строки без контрагента `partner_id: null`, без нашего документа `doc_id: null`. Адаптер превращает ее в пустую выписку с `historyStart`, как у Демобанка. Это и есть работа адаптера: Вера про разницу не знает.

### 2.4. Контрагенты

`GET /v2/partners?search=Иванову`

```json
{
  "rows": [
    { "partner_id": 31, "type": "IP", "name": "ИП Иванов А. С.", "fio": "Иванов Алексей Сергеевич", "unp": "999000031", "iban": "BY54DEMO30130000000000000031", "bic": "DEMOBY2X", "bank_name": "Демобанк", "pay_kind": "OTHR", "pay_sign": "1", "knp": "20103", "pay_count": 4, "last_pay_date": "12.11.2026", "last_pay_amount": "280.00", "last_pay_doc": 212 },
    { "partner_id": 32, "type": "IP", "name": "ИП Иванова Е. Н.", "fio": "Иванова Елена Николаевна", "unp": "999000032", "iban": "BY27DEMO30130000000000000032", "bic": "DEMOBY2X", "bank_name": "Демобанк", "pay_kind": "OTHR", "pay_sign": "1", "knp": "20103", "pay_count": 1, "last_pay_date": "03.10.2026", "last_pay_amount": "180.00", "last_pay_doc": 202 }
  ],
  "page": 1,
  "pages": 1
}
```

`type`: `IP` → `ip`, `UL` → `legal`. `fio` → `fullName`, у счета – `owner_fio`. Поиск работает по тем же правилам, что у Демобанка (`bank-api.md`, раздел 4.4): иначе контрактный тест «два Иванова» дал бы разный ответ.

### 2.5. Счета к оплате

`GET /v2/bills?kind=TO_PAY&state=OPEN&pay_till_from=23.11.2026&pay_till_to=30.11.2026`

Параметры: `kind` (по умолчанию `TO_PAY`), `state` – одно или несколько через запятую, `pay_till_from`, `pay_till_to`, `partner_id`.

```json
{
  "rows": [
    { "bill_id": 17, "bill_no": "17", "kind": "TO_PAY", "partner_id": 17, "sum": "1240.00", "ccy": "933", "pay_till": "26.11.2026", "state": "OPEN", "details": "Оплата по счету № 17", "pay_kind": "OTHR", "pay_sign": "1", "knp": "11401", "doc_ids": [] },
    { "bill_id": 21, "bill_no": "21", "kind": "TO_PAY", "partner_id": 21, "sum": "600.00", "ccy": "933", "pay_till": "27.11.2026", "state": "OPEN", "details": "Оплата по счету № 21", "pay_kind": "OTHR", "pay_sign": "1", "knp": "12301", "doc_ids": [] },
    { "bill_id": 23, "bill_no": "23", "kind": "TO_PAY", "partner_id": 23, "sum": "320.00", "ccy": "933", "pay_till": "30.11.2026", "state": "OPEN", "details": "Оплата по счету № 23", "pay_kind": "OTHR", "pay_sign": "1", "knp": "12601", "doc_ids": [] }
  ],
  "page": 1,
  "pages": 1
}
```

| Второй банк | `Invoice` |
|---|---|
| `kind`: `TO_PAY`, `TO_RECEIVE` | `direction`: `payable`, `receivable` |
| `state`: `OPEN`, `IN_PAYMENT`, `PAID` | `status`: `unpaid`, `in_payment`, `paid` |
| `state`: `EXPECTED`, `RECEIVED` | `status`: `expected`, `received` |
| `pay_till` | `dueDate` |

### 2.6. Налоговый календарь

`GET /v2/budget-calendar?from=23.11.2026&to=30.11.2026`

```json
{
  "rows": [
    {
      "item_id": 11,
      "title": "Налог при упрощенной системе за октябрь",
      "sum": "1190.00",
      "ccy": "933",
      "pay_till": "23.11.2026",
      "state": "TO_PAY",
      "paid_on": null,
      "doc_id": null,
      "recipient_name": "Главное управление по г. Минску (демо)",
      "recipient_unp": "999000090",
      "recipient_iban": "BY13DEMO30130000000000000090",
      "recipient_bic": "DEMOBY2X",
      "recipient_bank_name": "Демобанк",
      "kpb": null,
      "op_type": null,
      "pay_kind": null,
      "pay_sign": "1",
      "knp": "90101",
      "details": "Налог при упрощенной системе за октябрь 2026, срок уплаты 23.11.2026"
    },
    {
      "item_id": 12,
      "title": "Налог на добавленную стоимость за октябрь",
      "sum": "800.00",
      "ccy": "933",
      "pay_till": "23.11.2026",
      "state": "TO_PAY",
      "paid_on": null,
      "doc_id": null,
      "recipient_name": "Главное управление по г. Минску (демо)",
      "recipient_unp": "999000090",
      "recipient_iban": "BY13DEMO30130000000000000090",
      "recipient_bic": "DEMOBY2X",
      "recipient_bank_name": "Демобанк",
      "kpb": null,
      "op_type": null,
      "pay_kind": null,
      "pay_sign": "1",
      "knp": "90101",
      "details": "Налог на добавленную стоимость за октябрь 2026, срок уплаты 23.11.2026"
    }
  ],
  "page": 1,
  "pages": 1
}
```

`kpb` → `budget.budgetPaymentCode` (В-14), `op_type` → `budget.operationTypeCode` (В-15). `state`: `TO_PAY` → `due`, `PAID` → `paid`. `recipient_*` → `budget.beneficiary`, статус получателя всегда `legal`: это главное управление (`01-platezhi/02`, п. 9.1). Порядок строк – как у Демобанка: по сроку, при равном сроке по `item_id`.

Признака `demo` у банков Второй банк не присылает: адаптер ставит `demo: true` банку с БИК `DEMOBY2X`, вымышленный банк имитации (`AGENTS.md`, раздел 7).

### 2.7. Создать черновик

`POST /v2/payments`, заголовки `Request-Key` и `X-Trace`.

```json
{ "iban_from": "BY88DEMO30130000000000000001", "kind": "BILL", "bill_id": 21, "group": "b_1" }
```

| Поле | Значения | Из `PaymentDraft` |
|---|---|---|
| `kind` | `PARTNER`, `BILL`, `BUDGET`, `COPY` | `type`: `counterparty`, `invoice`, `budget`, `repeat` |
| `partner_id`, `bill_id`, `item_id`, `copy_of` | Числа | `counterpartyId`, `invoiceId`, `taxItemId`, `repeatOf` без префикса |
| `sum` | `"300.00"` | `amount` |
| `details` | Одна строка, строки назначения через `\n` | `purpose`: массив строк |
| `pay_kind`, `pay_sign`, `knp` | Как в разделе 1 | `purposeCode` |
| `standing_id` | Число | `scheduleId` |
| `group` | Строка | `batchId` |

Ответ:

```json
{
  "doc_id": 21,
  "doc_no": "000215",
  "doc_date": "23.11.2026",
  "state": "NEW",
  "checksum": "5d41c2f0a8e94b17c3d6e2a90f7b18c4e6a3d9b2f1c07e5a48b3d6c9e2f1a07b",
  "can_sign": true,
  "validation": [
    { "rule": "IBAN", "level": "INFO", "code": null, "vars": {} },
    { "rule": "BIC", "level": "INFO", "code": null, "vars": {} },
    { "rule": "UNP", "level": "INFO", "code": null, "vars": {} },
    { "rule": "DETAILS_LEN", "level": "INFO", "code": null, "vars": { "lines": "3", "line_len": "35" } },
    { "rule": "KNP", "level": "INFO", "code": null, "vars": {} },
    { "rule": "FUNDS", "level": "INFO", "code": null, "vars": {} },
    { "rule": "DUPLICATE", "level": "INFO", "code": null, "vars": { "days": "30" } },
    { "rule": "TAX_RESERVE", "level": "INFO", "code": null, "vars": {} },
    { "rule": "NEW_PARTNER", "level": "INFO", "code": null, "vars": {} }
  ]
}
```

Документ целиком адаптер дочитывает через `GET /v2/payments/21`. Проверки приводятся к `RuleCheck`:

| `rule` у Второго банка | `rule` у Веры |
|---|---|
| `IBAN` | `check_iban` |
| `BIC` | `check_bic` |
| `UNP` | `check_unp` |
| `DETAILS_LEN` | `check_purpose_length` |
| `KNP` | `check_payment_code` |
| `BUDGET` | `check_budget_fields` |
| `FUNDS` | `check_balance` |
| `DUPLICATE` | `check_duplicate` |
| `TAX_RESERVE` | `check_tax_reserve` |
| `BANK_DAY` | `check_bank_day` |
| `NEW_PARTNER` | `check_new_counterparty` |
| `AGE` | `check_draft_age` |

| `level` | `result` у Веры |
|---|---|
| `INFO` | `ok` |
| `WARN` | `warn` |
| `ERROR` | `block` |

`can_sign` → `signable`.

`ruleRef` Второй банк не присылает: адаптер ставит его по имени правила из той же таблицы, что в `bank-api.md`, раздел 7. Источник правила – свойство правила, а не банка. `vars` – строки, список имен закрытый:

| `vars` | `params` у Веры | Значение у Второго банка | У правила |
|---|---|---|---|
| `lines` | `maxLines` | Целое: `"3"` | `DETAILS_LEN` |
| `line_len` | `maxLineLength` | Целое: `"35"` | `DETAILS_LEN` |
| `days` | `duplicateDays` | Целое: `"30"` | `DUPLICATE` |
| `shortage` | `shortage` | Сумма `"200.00"` → `Money` | `TAX_RESERVE` |
| `tax_items` | `taxItemIds` | Числа через запятую `"11,12"` → `["tax_11", "tax_12"]` | `TAX_RESERVE` |
| `tax_due` | `taxDueDate` | Дата `"23.11.2026"` | `TAX_RESERVE`, `BANK_DAY` |
| `next_bank_day` | `nextBankDay` | Дата `"24.11.2026"` | `BANK_DAY` |

Другое имя или значение не в этом формате – ответ не по контракту, адаптер считает его `internal`. Коды `code` совпадают с `reason` из `bank-api.md`, раздел 7, но в верхнем регистре: `AFTER_PAYMENT_BELOW_TAX` → `after_payment_below_tax`.

### 2.8. Документ

`GET /v2/payments/21`

Второй банк называет поля поручения номерами полей СПР 2.02-2-2018. Так видно, что поля те же, просто подписаны по-другому.

```json
{
  "doc_id": 21,
  "doc_no": "000215",
  "doc_date": "23.11.2026",
  "doc_title": "Платежное поручение",
  "state": "NEW",
  "kind": "BILL",
  "bill_id": 21,
  "group": "b_1",
  "urgency": "N",
  "f20": null,
  "f21": "000215",
  "f32b": { "ccy": "933", "sum": "600.00" },
  "sum_words": "Шестьсот рублей 00 копеек",
  "f50k": { "acc": "BY88DEMO30130000000000000001", "status": "IP", "unp": "999000001", "name": "ИП Котова А. В.", "fio": "Котова Анна Викторовна" },
  "f52d": { "bic": "DEMOBY2X", "name": "Демобанк" },
  "f57d": { "bic": "DEMOBY2X", "name": "Демобанк" },
  "f59": { "acc": "BY33DEMO30130000000000000021", "inn": "999000021", "name": "ООО «Вектор»", "fio": null },
  "f70": ["Оплата по счету № 21"],
  "pay_kind": "OTHR",
  "pay_sign": "1",
  "knp": "12301",
  "queue": null,
  "f71a": null,
  "f32a_date": null,
  "f26t": null,
  "f77b": null,
  "checksum": "5d41c2f0a8e94b17c3d6e2a90f7b18c4e6a3d9b2f1c07e5a48b3d6c9e2f1a07b",
  "decline": null,
  "log": [
    { "state": "NEW", "at": "23.11.2026 14:05:40" }
  ]
}
```

| Второй банк | `PaymentDocument` | Поле СПР |
|---|---|---|
| `f21` | `number` | 21 |
| `f20` | `bankReference` | 20 |
| `f32b` | `amount` | 32B |
| `f50k` | `payer` | 50K |
| `f52d` | `payer.bank` | 52D |
| `f57d` | `beneficiary.bank` | 57D |
| `f59` | `beneficiary`, `inn` → `unp` | 59 |
| `f70` | `purpose` | 70 |
| `f71a` | `charges` | 71A |
| `f32a_date` | `valueDate` | 32A |
| `f26t` | `budget.operationTypeCode` | 26T |
| `f77b` | `{ "uno", "kpb", "unb", "unn" }` → `budget` | 77B |
| `queue` | `priority` (В-5) | 72, RPP |
| `urgency`: `N`, `U`, `I` | `urgency`: `non_urgent`, `urgent`, `instant` | – |
| `decline` | `rejectReason` | – |
| `log` | `statusHistory` и времена `signedAt`, `sentAt`, `acceptedAt`, `executedAt`, `rejectedAt`, `revokedAt` | – |

Статусы:

| Второй банк | Вера |
|---|---|
| `NEW` | `draft` |
| `SIGNED` | `signed` |
| `IN_BANK` | `sent` |
| `ACCEPTED` | `accepted` |
| `DONE` | `executed` |
| `DECLINED` | `rejected` |
| `RECALLED` | `revoked` |

Отказ банка: `"decline": { "no": 11, "field": "f59.acc" }`. Номера причин – раздел 5, `ruleRef` причины адаптер ставит по коду из `bank-api.md`, раздел 8. Поле переводится в путь Веры:

| `field` у Второго банка | `rejectReason.field` |
|---|---|
| `f59.acc`, `f59.inn`, `f59.name`, `f59.fio` | `beneficiary.iban`, `beneficiary.unp`, `beneficiary.name`, `beneficiary.fullName` |
| `f57d.bic` | `beneficiary.bank.bic` |
| `f50k.acc`, `f50k.unp`, `f52d.bic` | `payer.iban`, `payer.unp`, `payer.bank.bic` |
| `f32b.sum` | `amount` |
| `f70` | `purpose` |
| `f26t`, `f77b.kpb` | `budget.operationTypeCode`, `budget.budgetPaymentCode` |
| Другое или `null` | `null` |

Еще три правила адаптера:

- **Статус бенефициара.** В поле 59 его нет, как и в СПР. Адаптер ставит `ip`, если `fio` заполнено, иначе `legal`: у ИП в поручении ФИО, у юридического лица наименование (Инструкция № 66, прил. 1, п. 4.2).
- **Поле 77B.** `uno` – УНП плательщика, `unb` – УНП бенефициара, они же в `f50k.unp` и `f59.inn`. `unn` – УНП третьего лица, в MVP `null`. В `budget` идет только `kpb`. `budget` заполнен только у `kind: BUDGET`, у остальных `null` (`bank-api.md`, раздел 3).
- **Ссылки на источник документа.** Поля `bill_id`, `item_id`, `copy_of`, `standing_id`, `group` есть у каждого документа, лишние – `null`.

### 2.9. Удалить черновик и список документов

`DELETE /v2/payments/23` – ответ `{ "deleted": true }`. Не черновик – ошибка `3101`.

`GET /v2/payments?partner_id=23&state=IN_BANK,DECLINED&page=1&size=5` – `{ "rows": [документы как в 2.8], "page": 1, "pages": 1 }`. Параметры: `partner_id`, `state`, `doc_no`, `date_from`, `date_to`, `standing_id`. Новые первыми. `limit` Веры адаптер передает как `size` и дочитывает страницы, пока не наберет `limit`. `log` есть и в списке, но историю статусов Вера получает только из `getDocument`, как у Демобанка: в списке адаптер ее отбрасывает.

### 2.10. Код и подпись

`POST /v2/otp`

```json
{
  "op": "SIGN",
  "docs": [
    { "doc_id": 17, "checksum": "9b0e4c1a7f3d28e6b5c9a0d4f2e7b1c8a6d3f9e0b2c5a7d1e4f8b0c3a6d9e2f5" },
    { "doc_id": 21, "checksum": "5d41c2f0a8e94b17c3d6e2a90f7b18c4e6a3d9b2f1c07e5a48b3d6c9e2f1a07b" }
  ]
}
```

```json
{ "otp_id": 7781, "op": "SIGN", "len": 6, "tries": 3, "valid_till": "23.11.2026 14:11:03", "total": "1840.00", "ccy": "933" }
```

`op`: `SIGN` → `action: "sign"`, `RECALL` → `action: "revoke"`. `otp_id` → `sr_7781`, `len` → `codeLength`, `tries` → `attemptsLeft`, `valid_till` → `expiresAt`, `total` → `total`. `documentIds` адаптер берет из своего запроса. Канала Второй банк не называет: он в имитации один, адаптер ставит `channel: "sms"`.

`POST /v2/otp/7781`

```json
{ "otp": "482913" }
```

```json
{ "done": true, "docs": [ { "doc_id": 17, "state": "IN_BANK", "checksum": "9b0e…" }, { "doc_id": 21, "state": "IN_BANK", "checksum": "5d41…" } ] }
```

Неверный код: `{ "err": { "no": 4101, "text": "otp mismatch", "tries": 2 } }`.

Успешный ответ всегда с `done: true`, любая неудача приходит через `err`. Действия в ответе нет: адаптер знает его сам, подпись – `signDrafts`, отзыв – `revokeDocument`. У отзыва в `docs` ровно один документ, и он тот, что Вера отзывает.

### 2.11. Расписания

`POST /v2/standing`

```json
{ "iban_from": "BY88DEMO30130000000000000001", "partner_id": 51, "sum": "650.00", "details": "Аренда офиса", "pay_kind": "OTHR", "pay_sign": "1", "knp": "21801", "day": 20, "start": "20.12.2026" }
```

```json
{ "standing_id": 3, "state": "ON", "next": "20.12.2026" }
```

`POST /v2/standing/3/off` – `{ "standing_id": 3, "state": "OFF", "next": "20.12.2026" }`, повторная остановка – тот же ответ.

`GET /v2/standing?iban=BY88DEMO30130000000000000001&page=1&size=50` – список расписаний счета, новые первыми:

```json
{
  "rows": [
    { "standing_id": 3, "state": "ON", "iban_from": "BY88DEMO30130000000000000001", "partner_id": 51, "sum": "650.00", "ccy": "933", "details": "Аренда офиса", "pay_kind": "OTHR", "pay_sign": "1", "knp": "21801", "day": 20, "next": "20.12.2026", "created": "23.11.2026 14:20:00" }
  ],
  "page": 1,
  "pages": 1
}
```

Ответы на создание и остановку короткие, поэтому `Schedule` целиком адаптер дочитывает из списка. `details` → `purpose` по строкам через `\n`, `day` → `dayOfMonth`, `next` → `nextDate`, `created` → `createdAt`, `iban_from` → `accountId` по настройке адаптера.

Название `standing` – от постоянно действующего поручения, но смысл у нас тот же, что у Демобанка: банк в нужный день только готовит черновик, подписывает человек (`bank-api.md`, раздел 4.13). `state`: `ON` → `active`, `OFF` → `stopped`.

## 3. Как Вера узнает о новом статусе

Так же, как у Демобанка: опросом `GET /v2/payments/{doc_id}` (`bank-api.md`, раздел 6).

## 4. Правила

Второй банк в имитации зовет те же функции из `bank/src/rules/`, что и Демобанк. Иначе одинаковый запрос давал бы в двух банках разные предупреждения, и смысл хода пропал бы.

## 5. Причины отказа

| `decline.no` | Код у Веры (`bank-api.md`, раздел 8) |
|---|---|
| 11 | `account_closed` |
| 12 | `insufficient_funds` |
| 13 | `format_invalid` |
| 14 | `security_check_failed` |
| 15 | `expired` |
| 16 | `payer_unp_mismatch` |
| 17 | `unpaid_obligations` |
| 18 | `aml_info_missing` |
| 19 | `budget_code_unknown` |
| 20 | `technical_failure` |
| Любой другой | `unknown` |

## 6. Коды ошибок

| `err.no` | Код у Веры (`bank-api.md`, раздел 9) |
|---|---|
| 1001 | `validation_failed` |
| 1002 | `period_in_future` |
| 1003 | `idempotency_conflict` |
| 1004 | `sandbox_required` |
| 2001 | `not_found` |
| 2201 | Не ошибка для Веры: период раньше открытия счета, адаптер возвращает пустую выписку |
| 3101 | `not_draft` |
| 3103 | `hash_mismatch` |
| 3104 | `revoke_too_late` |
| 3105 | `already_executed` |
| 3106 | `already_revoked` |
| 3107 | `not_sent` |
| 3201 | `rule_blocked` |
| 4101 | `wrong_code`, `tries` → `attemptsLeft` |
| 4102 | `code_expired` |
| 4103 | `attempts_exceeded` |
| 5001, HTTP `502` или `503` | `bank_unavailable` |
| Любой другой | `internal` |

## 7. Что проверить при смене банка на защите

1. Панель демо, «Банк: Второй банк». В журнале запись `ui` `bank_switched`.
2. Главная показывает «Данные: Второй банк», цифры те же: 3 950,00 BYN, налоги 1 190,00 и 800,00 BYN до 23.11, счета № 17, 21, 23.
3. «Оплати счета на этой неделе, но чтобы хватило на налоги» дает тот же план и те же предупреждения.
4. Подпись проходит с кодом из панели демо.
5. В «Как получен ответ» у шагов банка подпись источника «Второй банк».
