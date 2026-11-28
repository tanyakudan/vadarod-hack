# API Демобанка

HTTP API имитации банка в `bank/` (Антон). Его вызывает `MockBankGateway` из `packages/gateway/`, больше никто: Вера и интерфейс ходят в банк только через шлюз (`AGENTS.md`, раздел 8). Общие соглашения о деньгах, датах и метках – в [`README.md`](README.md), вопросы `В-N` – там же.

## 1. Основа

| Что | Как |
|---|---|
| Адрес | `BANK_URL` из `.env`, по умолчанию `http://127.0.0.1:4010`, как в `docs/plan/app-build.md`. Наружу порт не открывается |
| Формат | JSON в UTF-8, имена полей `camelCase` |
| Проверка | Каждый запрос и ответ проходит схему Zod. Схемы лежат в `packages/gateway/src/demo/schemas.ts`, и банк, и шлюз берут их оттуда |
| Авторизация | В имитации один клиент, ИП Котова, без токена. В `HttpBankGateway` для настоящего банка здесь будет токен СДБО |

### Заголовки

| Заголовок | Где | Зачем |
|---|---|---|
| `X-Request-Id` | Во всех запросах Веры | `requestId` из журнала (`log-format.md`). Банк пишет его в свой журнал, так шаги банка и Веры сводятся в одну историю |
| `Idempotency-Key` | `POST /drafts`, `POST /sign-requests`, `POST /sign-requests/{id}/confirm`, `POST /schedules` | Повтор с тем же ключом возвращает тот же ответ и не создает второй документ (`AGENTS.md`, раздел 10, «Банк не отвечает»). Ключ – UUID, живет 24 часа |

Повтор с тем же ключом, но другим телом – ошибка `idempotency_conflict`.

### Ответ с ошибкой

У всех ошибок одна форма. Текст в `message` технический, для разработчика, человеку его не показывают: тексты Веры живут в `agent/src/answers/` (`AGENTS.md`, раздел 10). В `message` и `details` нет имен, счетов и УНП, потому что шлюз пишет ошибку в журнал.

```json
{
  "error": {
    "code": "rule_blocked",
    "message": "document has blocking checks",
    "ruleRef": "docs/sources/01-platezhi/06, поле 70",
    "details": { "documentId": "d_23", "rules": ["check_purpose_length"] }
  }
}
```

Все коды – в разделе 9.

## 2. Типы

Данные в примерах – из сида, раздел 12: реквизиты, полные ФИО и коды назначения утверждены в С8.

### Money

```json
{ "kopecks": 124000, "currency": "BYN" }
```

`kopecks` – целое число, не меньше нуля. Знак операции несет поле `direction`, а не минус в сумме. Валюта в MVP одна: счет ИП в белорусских рублях.

### Account

```json
{
  "id": "acc_1",
  "iban": "BY88DEMO30130000000000000001",
  "currency": "BYN",
  "owner": { "status": "ip", "name": "ИП Котова А. В.", "fullName": "Котова Анна Викторовна", "unp": "999000001" },
  "bank": { "bic": "DEMOBY2X", "name": "Демобанк", "demo": true },
  "historyStart": "2026-09-01"
}
```

`historyStart` – с какой даты есть выписка. По нему Вера говорит «история счета начинается с 01.09.2026».

### Counterparty

```json
{
  "id": "cp_31",
  "status": "ip",
  "name": "ИП Иванов А. С.",
  "fullName": "Иванов Алексей Сергеевич",
  "unp": "999000031",
  "iban": "BY54DEMO30130000000000000031",
  "bank": { "bic": "DEMOBY2X", "name": "Демобанк", "demo": true },
  "defaultPurposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "20103" },
  "paymentCount": 4,
  "lastPayment": { "date": "2026-11-12", "amount": { "kopecks": 28000, "currency": "BYN" }, "documentId": "d_188" }
}
```

`name` – короткое имя для экранов и поиска. `fullName` – фамилия, собственное имя и отчество ИП для поручения (Инструкция № 66, прил. 1, п. 4.2), у юридического лица `null`. `status`: `ip` – индивидуальный предприниматель, `legal` – юридическое лицо (Инструкция № 66, прил. 1, п. 4.1, В-4). `paymentCount` и `lastPayment` нужны вариантам уточнения «два Иванова» (`templates.json`, `options.counterparty`). `lastPayment` равен `null`, если платежей не было.

`defaultPurposeCode` – код назначения, который подставляется, когда человек платит контрагенту без счета. Его задает сид по приложению к кодификатору. Если `null`, интерфейс просит выбрать код из списка, модель его не выбирает (`AGENTS.md`, правило 1).

### Invoice

Счета к оплате и наши счета, по которым ждем деньги.

```json
{
  "id": "inv_17",
  "number": "17",
  "direction": "payable",
  "counterpartyId": "cp_17",
  "amount": { "kopecks": 124000, "currency": "BYN" },
  "dueDate": "2026-11-26",
  "status": "unpaid",
  "purpose": "Оплата по счету № 17",
  "purposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "11401" },
  "documentIds": []
}
```

| Поле | Значения |
|---|---|
| `direction` | `payable` – нам выставили, платим мы. `receivable` – выставили мы, ждем оплату |
| `status` у `payable` | `unpaid`, `in_payment` (документ подписан, но еще не исполнен), `paid` |
| `status` у `receivable` | `expected`, `received` |
| `documentIds` | Платежи по этому счету. По ним правило дублей ловит «счет уже оплачен» |

Код назначения счета задает сид по тому, что продает поставщик (раздел 12). Ожидаемая оплата от ООО «Альфа-Сервис» 28.11 – это счет с `direction: "receivable"` и `status: "expected"`.

### TaxItem

Обязательный платеж из налогового календаря.

```json
{
  "id": "tax_11",
  "name": "Налог",
  "amount": { "kopecks": 199000, "currency": "BYN" },
  "dueDate": "2026-11-25",
  "status": "due",
  "paidDate": null,
  "documentId": null,
  "budget": {
    "beneficiary": {
      "status": "legal",
      "name": "Главное управление по г. Минску (демо)",
      "unp": "999000090",
      "iban": "BY13DEMO30130000000000000090",
      "bank": { "bic": "DEMOBY2X", "name": "Демобанк", "demo": true }
    },
    "budgetPaymentCode": null,
    "operationTypeCode": null,
    "purposeCode": { "paymentKind": null, "sign": "1", "knp": "90101" },
    "purpose": "Налог, срок уплаты 25.11.2026"
  }
}
```

| Поле | Источник |
|---|---|
| `budget.beneficiary` | Бенефициар – главное управление по области и г. Минску, его УНП – УНП главного управления: `01-platezhi/02`, п. 9.1 и 9.4. Реквизиты в сиде вымышленные, В-17 |
| `budgetPaymentCode` | Код платежа в бюджет, пятизначное `ХРРПП`: `01-platezhi/02`, п. 9.6. В поручении – подполе KPB поля 77B, формат `5n` (СПР, поле 77B). Значение ждет В-13 и В-14 |
| `operationTypeCode` | Код типа операции, СПР, поле 26T, `3c`. Значение ждет В-15 |
| `purposeCode.knp` | `90101` «Операции по платежам в бюджет»: кодификатор, приложение, раздел 9. Для взносов ФСЗН – `90102`. Код вида платежа ждет В-16 |
| `purpose` | Наименование платежа и срок уплаты или период: `01-platezhi/02`, п. 9.2 |
| `status` | `due` или `paid`. У оплаченного заполнены `paidDate` и `documentId` |

Название `Налог` и пустые коды – честное состояние до ответа на В-13: какой именно налог платит ИП Котова до 25.11, в источниках не нашлось.

### PurposeCode

Код назначения платежа `ЕЕЕЕ Х АВВСС` (кодификатор, раздел 3).

```json
{ "paymentKind": "OTHR", "sign": "1", "knp": "12301" }
```

| Поле | Что | Источник |
|---|---|---|
| `paymentKind` | `ЕЕЕЕ`, код вида платежа по справочнику Е004. Для платежей ИП не в бюджет – `OTHR`, в бюджет – один из `TAXS`, `VATX`, `WHLD`, `TREA`, `GOVT` | Кодификатор, раздел 4 |
| `sign` | `Х`, признак: `1` – платеж, `0` – возврат платежа | Кодификатор, раздел 3 |
| `knp` | `АВВСС`, пять цифр: раздел, подраздел, код в подразделе | Кодификатор, раздел 3 и приложение |

В поручении код печатается как `OTHR 1 12301`, с пробелами, как в `AGENTS.md`, раздел 7. Пример из кодификатора: «осуществление юридическим лицом оплаты по договору подряда: OTHR 130201». Кодов в одном платеже – ровно один (кодификатор, раздел 4).

### RuleCheck

Результат одного правила банка (раздел 7).

```json
{
  "rule": "check_tax_reserve",
  "result": "warn",
  "reason": "after_payment_below_tax",
  "ruleRef": "docs/sources/03-nalogi/03",
  "params": { "shortage": { "kopecks": 20000, "currency": "BYN" }, "taxItemId": "tax_11", "taxDueDate": "2026-11-25" }
}
```

`result`: `ok` – можно, `warn` – можно с предупреждением, `block` – нельзя (`AGENTS.md`, раздел 6, шаг 10). `params` – значения для меток шаблона из `templates.json`, раздел `checks`. В `params` только суммы, даты, числа и идентификаторы: Вера пишет проверку в журнал целиком.

## 3. Платежное поручение

`PaymentDocument` – один объект от черновика до исполнения. Идентификатор (`d_…`) выдается при создании черновика и больше не меняется, меняется только `status`.

Номера полей и форматы – по СПР 2.02-2-2018, таблица 5.1 и описание полей в п. 5.1.2. Этот стандарт описывает МТ 102, который формирует банк, поэтому для поручения клиента номера полей «по МТ 102», пока не ответят на В-1 (`decisions.md`, 69). Состав реквизитов поручения задает Инструкция № 66, приложение 3, а их описание – приложение 1.

```json
{
  "id": "d_21",
  "number": "000215",
  "date": "2026-11-24",
  "title": "Платежное поручение",
  "type": "invoice",
  "status": "draft",
  "invoiceId": "inv_21",
  "taxItemId": null,
  "repeatOf": null,
  "scheduleId": null,
  "batchId": "b_1",
  "urgency": "non_urgent",
  "amount": { "kopecks": 60000, "currency": "BYN" },
  "amountInWords": "Шестьсот рублей 00 копеек",
  "payer": {
    "status": "ip",
    "name": "ИП Котова А. В.",
    "fullName": "Котова Анна Викторовна",
    "unp": "999000001",
    "iban": "BY88DEMO30130000000000000001",
    "bank": { "bic": "DEMOBY2X", "name": "Демобанк", "demo": true }
  },
  "beneficiary": {
    "status": "legal",
    "name": "ООО «Вектор»",
    "fullName": null,
    "unp": "999000021",
    "iban": "BY33DEMO30130000000000000021",
    "bank": { "bic": "DEMOBY2X", "name": "Демобанк", "demo": true }
  },
  "purpose": ["Оплата по счету № 21"],
  "purposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "12301" },
  "priority": null,
  "charges": null,
  "valueDate": null,
  "budget": null,
  "bankReference": null,
  "createdAt": "2026-11-24T14:05:40+03:00",
  "signedAt": null,
  "sentAt": null,
  "acceptedAt": null,
  "executedAt": null,
  "rejectedAt": null,
  "revokedAt": null,
  "rejectReason": null,
  "hash": "5d41c2f0a8e94b17c3d6e2a90f7b18c4e6a3d9b2f1c07e5a48b3d6c9e2f1a07b"
}
```

### Поля и источники

| Поле API | Реквизит | Формат в поручении | СПР 2.02-2-2018 | Инструкция № 66 | В MVP |
|---|---|---|---|---|---|
| `title`, `number`, `date` | Идентификатор документа: наименование, номер, дата | Номер до 16 знаков без пробелов и прописной кириллицы, дата `ДД.ММ.ГГГГ` | Поле 21 «Референс операции», `16x`. Номер и дата документа – подполя NUM (`16x`) и RPP (`6n`) поля 72 | Прил. 1, п. 1. Прил. 3, п. 1, обязательный | Да. Номер в имитации – 6 цифр по порядку, формат выбрали мы |
| `urgency` | Признак перевода | `non_urgent` несрочный, `urgent` срочный, `instant` мгновенный | Нет отдельного поля, В-8 | Прил. 1, п. 2. Прил. 3, п. 2, обязательный | Да, всегда `non_urgent` (В-6) |
| `amount` | Сумма перевода | `19d`: запятая между рублями и копейками, всегда два знака копеек: `600,00` | Поле 32B «Сумма операции», `3a19d`. Правила `19d` – описание поля 72, подполе P19 | Прил. 1, п. 3. Прил. 3, п. 5, обязательный | Да |
| `amount.currency` | Валюта перевода | `BYN` | Поле 32B, элемент `3a` – код валюты буквами | Прил. 1, п. 3: по справочнику валют, его нет (В-12) | Да |
| `amountInWords` | Сумма прописью | Строка, ее собирает код | Нет | Прил. 1, п. 3: «цифрами и прописью» | Да, для формы на бумаге. Как писать пропись, источники не задают |
| `payer.iban` | Счет плательщика | 28 знаков | Поле 50K, `/28c` | Прил. 1, п. 4.6 | Да |
| `payer.status` | Статус стороны | `ip` | Поле 50K, `3a`, значения по документации АС МБР (В-4) | Прил. 1, п. 4.1: «индивидуальный предприниматель» | Да, словами в поручении |
| `payer.unp` | УНП плательщика | 9 знаков | Поле 50K, `9c` | Прил. 1, п. 4.5 | Да |
| `payer.fullName`, `payer.name` | Наименование плательщика | До 3 строк по 35 знаков с адресом | Поле 50K, `35x [2*35x]` | Прил. 1, п. 4.2: у ИП фамилия, собственное имя, отчество. Адрес – п. 4.3, только при необходимости | Да. В поручении «Индивидуальный предприниматель Котова Анна Викторовна», на экранах `name` |
| `payer.bank` | Банк-отправитель: БИК и наименование | БИК до 11 знаков | Поле 52D, `/11c` и `35x [2*35x]` | Прил. 1, п. 5. Прил. 3, п. 4.1, обязательный | Да |
| `beneficiary.iban` | Счет бенефициара | 28 знаков | Поле 59, `/28c` | Прил. 1, п. 4.6 | Да |
| `beneficiary.unp` | УНП бенефициара | 9 знаков после слова `INN` во второй строке | Поле 59, `[3a9c]`: при наличии УНП обязательно | Прил. 1, п. 4.5: при наличии | Да |
| `beneficiary.fullName`, `beneficiary.name` | Наименование бенефициара | До 3 строк по 35 знаков | Поле 59, `35x [2*35x]` | Прил. 1, п. 4.2: у ИП полное ФИО, у юридического лица наименование | Да |
| `beneficiary.bank` | Банк-получатель | БИК до 11 знаков | Поле 57D, `/11c` и `35x [2*35x]` | Прил. 1, п. 5. Прил. 3, п. 4.3, обязательный | Да |
| `purpose` | Назначение платежа | Массив строк, в каждой до 35 знаков, строк до 3 (В-2) | Поле 70, `35x [3*35x]` | Прил. 1, п. 6. Прил. 3, п. 7: при необходимости. Банк наличие назначения не проверяет, п. 11 | Да. Вера все равно спрашивает назначение, если человек его не назвал (`flows.md`, операция 3) |
| `purposeCode` | Код назначения платежа | `ЕЕЕЕ Х АВВСС` | Отдельного поля нет, В-9 | Прил. 1, п. 6.1: по Кодификатору | Да |
| `priority` | Очередь | Код очередности | Поле 72, подполе RPP, `[2n]` | Прил. 1, п. 7. Прил. 3, п. 6, обязательный. Коды – Инструкция № 63, ее нет (В-5) | Поле есть, значение `null` |
| `charges` | Расходы по переводу | `OUR`, `SHA`, `BEN`, `FRE` | Поле 71A, `3a` | Прил. 1, п. 9. Прил. 3, п. 8: при необходимости | Нет, `null` (В-7) |
| `valueDate` | Дата валютирования | `ДД.ММ.ГГГГ` | Поле 32A, `6n` | Прил. 1, п. 14. Прил. 3, п. 9: при необходимости | Нет, `null` |
| `budget.operationTypeCode` | Код типа операции | 3 знака | Поле 26T, `3c`, обязательно для платежей в бюджет (таблица 5.2) | Прил. 1, п. 16-17 | Только платеж в бюджет, значение ждет В-15 |
| `budget.budgetPaymentCode` | Код платежа в бюджет | 5 цифр `ХРРПП` | Поле 77B, подполе KPB, `5n` | Прил. 1, п. 17. `01-platezhi/02`, п. 9.6 | Только платеж в бюджет, значение ждет В-14 |
| `payer.unp` в платеже в бюджет | УНП плательщика | 9 знаков | Поле 77B, подполе UNO, обязательно для платежей в бюджет | `01-platezhi/02`, п. 9.3 | Только платеж в бюджет |
| `budget.beneficiary.unp` | УНП бенефициара | 9 знаков | Поле 77B, подполе UNB | `01-platezhi/02`, п. 9.4 | Только платеж в бюджет |
| `bankReference` | Референс сообщения | `16x`, без пробелов и прописной кириллицы, не повторяется | Поле 20 | Нет | Банк ставит при отправке, в имитации `BR` и номер документа |
| `signedAt` | Подпись клиента | Дата и время | Нет | Прил. 2, п. 1: на копии электронного документа – данные, по которым видно, кто подписал | Да. В поручении: «Подписано ИП Котова А. В.» и время |
| `sentAt` | Дата и время поступления в банк | Дата и время | Нет | Прил. 2, п. 3 и 4 | Да |
| `executedAt` | Штамп банка: дата исполнения, наименование и код банка | Дата и время | Нет | Прил. 2, п. 5 | Да |

Код банковской операции (поле 23B, всегда `CRED`) и итоговая сумма (поле 19) относятся к межбанковскому сообщению МТ 102, клиент их не заполняет. В форме поручения их нет.

Платеж в бюджет отличается только полем `budget` и получателем: остальные поля те же. Поля 26T и 77B идут вместе: одно без другого не используется (СПР, описание поля 77B).

### Хеш черновика

`hash` – SHA-256 в шестнадцатеричном виде от канонического JSON из полей, которые меняют деньги или получателя: `number`, `date`, `amount`, `urgency`, `payer.iban`, `payer.unp`, `beneficiary.iban`, `beneficiary.unp`, `beneficiary.name`, `beneficiary.fullName`, `beneficiary.bank.bic`, `purpose`, `purposeCode`, `priority`, `charges`, `valueDate`, `budget`. Канонический JSON: ключи по алфавиту, без пробелов, UTF-8. Функция одна, в `packages/domain`.

Человек видит черновик с хешем. При подписи банк сравнивает хеш, который видел человек, с хешем черновика сейчас. Не совпал – подписи нет (`AGENTS.md`, правило 2). На экране хватает первых 8 знаков.

## 4. Методы

| Метод | Путь | `BankGateway` | Раздел |
|---|---|---|---|
| Счет | `GET /accounts/{accountId}` | `getAccount` | 4.1 |
| Остаток | `GET /accounts/{accountId}/balance` | `getBalance` | 4.2 |
| Выписка | `GET /accounts/{accountId}/statement` | `getStatement` | 4.3 |
| Контрагенты | `GET /counterparties` | `findCounterparties` | 4.4 |
| Счета к оплате | `GET /invoices` | `listInvoices` | 4.5 |
| Налоговый календарь | `GET /tax-calendar` | `getTaxCalendar` | 4.6 |
| Создать черновик | `POST /drafts` | `createDraft` | 4.7 |
| Удалить черновик | `DELETE /documents/{id}` | `deleteDraft` | 4.8 |
| Документ | `GET /documents/{id}` | `getDocument` | 4.9 |
| Список документов | `GET /documents` | `listDocuments` | 4.10 |
| Запросить код | `POST /sign-requests` | `requestSignCode` | 4.11 |
| Подписать или отозвать | `POST /sign-requests/{id}/confirm` | `signDrafts`, `revokeDocument` | 4.12 |
| Расписания | `POST /schedules`, `GET /schedules`, `POST /schedules/{id}/stop` | `createSchedule`, `listSchedules`, `stopSchedule` | 4.13 |
| Демо | `/demo/…` | Нет, только панель демо | 10 |

Методы `BankGateway` – по `AGENTS.md`, раздел 8, в редакции С8.

### 4.1. Счет

`GET /accounts/acc_1`

Ответ `200` – `Account` из раздела 2.

### 4.2. Остаток

`GET /accounts/acc_1/balance`

```json
{
  "accountId": "acc_1",
  "balance": { "kopecks": 395000, "currency": "BYN" },
  "pending": { "kopecks": 0, "currency": "BYN" },
  "asOf": "2026-11-24T14:05:03+03:00"
}
```

`balance` – остаток по счету. `pending` – сумма документов в статусах `sent` и `accepted`: они еще не списаны, но уже ушли в банк. Свободную сумму до конца месяца банк не считает, ее считает код Веры: остаток минус `pending` минус обязательные платежи до конца месяца (`flows.md`, операция 2).

### 4.3. Выписка

`GET /accounts/acc_1/statement?from=2026-10-01&to=2026-10-31`

| Параметр | Обязателен | Что |
|---|---|---|
| `from`, `to` | Да | Границы периода включительно. Слова «за октябрь» в даты переводит код Веры, а не банк и не модель |
| `counterpartyId` | Нет | Только операции с этим контрагентом |
| `direction` | Нет | `incoming` или `outgoing` |

```json
{
  "accountId": "acc_1",
  "from": "2026-10-01",
  "to": "2026-10-31",
  "historyStart": "2026-09-01",
  "openingBalance": { "kopecks": 512000, "currency": "BYN" },
  "closingBalance": { "kopecks": 431500, "currency": "BYN" },
  "income": { "kopecks": 640000, "currency": "BYN" },
  "expense": { "kopecks": 720500, "currency": "BYN" },
  "operations": [
    {
      "id": "op_203",
      "date": "2026-10-03",
      "direction": "outgoing",
      "amount": { "kopecks": 18000, "currency": "BYN" },
      "counterpartyId": "cp_32",
      "purpose": "Оплата за доставку",
      "category": "delivery",
      "documentId": "d_171"
    }
  ]
}
```

Суммы октября в примере условные: в сиде их еще нет (`flows.md`, операция 2).

| Случай | Что отвечает банк |
|---|---|
| Период целиком раньше `historyStart` | `200`, `operations: []`, `openingBalance` и `closingBalance` равны `null`. Вера отвечает шаблоном `no_data_before_history` |
| Период начинается раньше `historyStart` | `200`, операции с `historyStart`, поле `from` в ответе равно `historyStart`. Вера добавляет `partialHistory` |
| `to` позже сегодняшнего дня | `400 period_in_future`. Вера предлагает прогноз, шаблон `no_data_future` |
| `from` позже `to` | `400 validation_failed` |

`category` – код категории из сида, подписи категорий живут в `web/src/copy/ui.json`. Сравнение периодов (`compare_periods`) – это две выписки и сложение по категориям в коде Веры, отдельного метода нет.

### 4.4. Контрагенты

`GET /counterparties?query=Иванову`

| Параметр | Что |
|---|---|
| `query` | Имя целиком или часть, или УНП. Обязателен, не короче 2 знаков |

```json
{
  "items": [
    { "id": "cp_31", "status": "ip", "name": "ИП Иванов А. С.", "fullName": "Иванов Алексей Сергеевич", "unp": "999000031", "iban": "BY54DEMO30130000000000000031", "bank": { "bic": "DEMOBY2X", "name": "Демобанк", "demo": true }, "defaultPurposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "20103" }, "paymentCount": 4, "lastPayment": { "date": "2026-11-12", "amount": { "kopecks": 28000, "currency": "BYN" }, "documentId": "d_188" } },
    { "id": "cp_32", "status": "ip", "name": "ИП Иванова Е. Н.", "fullName": "Иванова Елена Николаевна", "unp": "999000032", "iban": "BY27DEMO30130000000000000032", "bank": { "bic": "DEMOBY2X", "name": "Демобанк", "demo": true }, "defaultPurposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "20103" }, "paymentCount": 1, "lastPayment": { "date": "2026-10-03", "amount": { "kopecks": 18000, "currency": "BYN" }, "documentId": "d_171" } }
  ]
}
```

Как банк ищет, чтобы тесты давали один и тот же ответ:

1. Запрос и имена приводятся к нижнему регистру, кавычки и точки убираются.
2. Если запрос – 9 цифр, ищется точное совпадение УНП.
3. Иначе запрос обрезается до основы: у слова от 5 букв убираются две последние. «Иванову» превращается в «иван», «Ромашке» – в «ромаш».
4. Совпадение – если основа стоит в начале любого слова в `name` или в фамилии и имени из `fullName`. Отчество не участвует: иначе «Андрею» нашел бы «Дмитрия Андреевича».
5. Порядок – по алфавиту. Банк не выбирает «самого похожего»: несколько совпадений – это вопрос человеку (`AGENTS.md`, правило 8).

Ничего не нашлось – `200` и `items: []`, а не ошибка.

### 4.5. Счета к оплате

`GET /invoices?direction=payable&status=unpaid&dueFrom=2026-11-24&dueTo=2026-11-30`

| Параметр | Что |
|---|---|
| `direction` | `payable` или `receivable`, по умолчанию `payable` |
| `status` | Один или несколько через запятую. Без параметра – все |
| `dueFrom`, `dueTo` | Срок оплаты включительно |
| `counterpartyId` | Счета одного контрагента |

```json
{
  "items": [
    { "id": "inv_17", "number": "17", "direction": "payable", "counterpartyId": "cp_17", "amount": { "kopecks": 124000, "currency": "BYN" }, "dueDate": "2026-11-26", "status": "unpaid", "purpose": "Оплата по счету № 17", "purposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "11401" }, "documentIds": [] },
    { "id": "inv_21", "number": "21", "direction": "payable", "counterpartyId": "cp_21", "amount": { "kopecks": 60000, "currency": "BYN" }, "dueDate": "2026-11-27", "status": "unpaid", "purpose": "Оплата по счету № 21", "purposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "12301" }, "documentIds": [] },
    { "id": "inv_23", "number": "23", "direction": "payable", "counterpartyId": "cp_23", "amount": { "kopecks": 32000, "currency": "BYN" }, "dueDate": "2026-11-30", "status": "unpaid", "purpose": "Оплата по счету № 23", "purposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "12601" }, "documentIds": [] }
  ]
}
```

Ожидаемое поступление для прогноза и для переноса счета: `GET /invoices?direction=receivable&status=expected`.

```json
{
  "items": [
    { "id": "inv_a1", "number": null, "direction": "receivable", "counterpartyId": "cp_41", "amount": { "kopecks": 240000, "currency": "BYN" }, "dueDate": "2026-11-28", "status": "expected", "purpose": null, "purposeCode": null, "documentIds": [] }
  ]
}
```

Номера нашего счета для ООО «Альфа-Сервис» в сиде нет, поэтому `number: null`.

### 4.6. Налоговый календарь

`GET /tax-calendar?from=2026-11-24&to=2026-11-30`

| Параметр | Что |
|---|---|
| `from`, `to` | Срок уплаты включительно |
| `status` | `due`, `paid` или оба через запятую. Без параметра – оба |

```json
{ "items": [ { "id": "tax_11", "name": "Налог", "amount": { "kopecks": 199000, "currency": "BYN" }, "dueDate": "2026-11-25", "status": "due", "paidDate": null, "documentId": null, "budget": { "…": "как в разделе 2, TaxItem" } } ] }
```

Если последний день срока выпадает на выходной, сроком считается следующий рабочий день (`03-nalogi/03`, ч. 7 ст. 4 НК). Банк отдает уже перенесенную дату, Вера ее не пересчитывает.

### 4.7. Создать черновик

`POST /drafts`

Заголовки: `X-Request-Id`, `Idempotency-Key`. Банк заполняет все, что знает сам: плательщика, получателя по идентификатору, номер, дату, назначение и код из счета. Вера присылает только выбор человека и идентификаторы.

| Поле | Когда | Что |
|---|---|---|
| `accountId` | Всегда | Счет плательщика |
| `type` | Всегда | `counterparty`, `invoice`, `budget`, `repeat` |
| `counterpartyId` | `counterparty` | Получатель из справочника. Реквизиты получателя банк берет из справочника, а не из запроса |
| `invoiceId` | `invoice` | Сумма, получатель, назначение и код – из счета |
| `taxItemId` | `budget` | Сумма, получатель, коды – из налогового календаря (`decisions.md`, 23) |
| `repeatOf` | `repeat` | Документ-образец. Копируются получатель, сумма, назначение, код |
| `amount` | Нет | Своя сумма вместо суммы из счета, календаря или образца. Для `counterparty` обязательна |
| `purpose` | Нет | Массив строк назначения. Для `counterparty` обязателен |
| `purposeCode` | Нет | Для `counterparty`, если у контрагента нет `defaultPurposeCode` |
| `scheduleId` | Нет | Черновик по регулярному платежу |
| `batchId` | Нет | Несколько черновиков одного плана. Правило резерва считает их вместе, в порядке создания |

Пример: два счета из главного сценария, одним планом.

```json
{ "accountId": "acc_1", "type": "invoice", "invoiceId": "inv_17", "batchId": "b_1" }
```

```json
{ "accountId": "acc_1", "type": "invoice", "invoiceId": "inv_21", "batchId": "b_1" }
```

Пример: платеж Иванову из операции 3.

```json
{
  "accountId": "acc_1",
  "type": "counterparty",
  "counterpartyId": "cp_31",
  "amount": { "kopecks": 30000, "currency": "BYN" },
  "purpose": ["Оплата за доставку"]
}
```

Пример: налог из календаря, сумму человек не назвал.

```json
{ "accountId": "acc_1", "type": "budget", "taxItemId": "tax_11" }
```

Ответ `201`:

```json
{
  "document": { "id": "d_21", "number": "000215", "status": "draft", "…": "PaymentDocument из раздела 3" },
  "hash": "5d41c2f0a8e94b17c3d6e2a90f7b18c4e6a3d9b2f1c07e5a48b3d6c9e2f1a07b",
  "signable": true,
  "checks": [
    { "rule": "check_iban", "result": "ok", "reason": null, "ruleRef": "docs/sources/01-platezhi/06, поле 59", "params": {} },
    { "rule": "check_bic", "result": "ok", "reason": null, "ruleRef": "docs/sources/01-platezhi/08", "params": {} },
    { "rule": "check_unp", "result": "ok", "reason": null, "ruleRef": "docs/sources/01-platezhi/06, поле 59", "params": {} },
    { "rule": "check_purpose_length", "result": "ok", "reason": null, "ruleRef": "docs/sources/01-platezhi/06, поле 70", "params": { "maxLines": 3, "maxLineLength": 35 } },
    { "rule": "check_payment_code", "result": "ok", "reason": null, "ruleRef": "docs/sources/01-platezhi/07, разделы 3-4", "params": {} },
    { "rule": "check_balance", "result": "ok", "reason": null, "ruleRef": "docs/sources/01-platezhi/01, п. 22", "params": {} },
    { "rule": "check_duplicate", "result": "ok", "reason": null, "ruleRef": "источник не найден, сверить на лекции", "params": { "duplicateDays": 30 } },
    { "rule": "check_tax_reserve", "result": "ok", "reason": null, "ruleRef": "docs/sources/03-nalogi/03", "params": {} },
    { "rule": "check_new_counterparty", "result": "ok", "reason": null, "ruleRef": "docs/sources/03-nalogi/04", "params": {} }
  ]
}
```

Черновик создается и тогда, когда какое-то правило дало `block`: так Вера может показать причину и источник. Но `signable` у него `false`, и подписать его банк не даст (`rule_blocked`).

Ошибки: `400 validation_failed`, `404 not_found` (нет счета, контрагента, счета к оплате или налога), `409 idempotency_conflict`. Уже оплаченный счет – не ошибка, а предупреждение `check_duplicate` с `reason: invoice_already_paid` (`AGENTS.md`, раздел 7).

### 4.8. Удалить черновик

`DELETE /documents/d_23`

Ответ `204`. Удалить можно только `draft`, иначе `409 not_draft`. Так «Изменить» убирает черновики прошлого плана (`flows.md`, операция 1).

### 4.9. Документ

`GET /documents/d_21`

Ответ `200` – `PaymentDocument` из раздела 3 со всеми отметками банка и полем `statusHistory`:

```json
{
  "statusHistory": [
    { "from": null, "to": "draft", "at": "2026-11-24T14:05:40+03:00" },
    { "from": "draft", "to": "signed", "at": "2026-11-24T14:06:12+03:00" },
    { "from": "signed", "to": "sent", "at": "2026-11-24T14:06:12+03:00" },
    { "from": "sent", "to": "accepted", "at": "2026-11-24T14:30:00+03:00" },
    { "from": "accepted", "to": "executed", "at": "2026-11-24T14:52:00+03:00" }
  ]
}
```

Отклоненный документ из макета `desktop/10-rejected.html`:

```json
{
  "id": "d_23",
  "number": "000216",
  "status": "rejected",
  "rejectedAt": "2026-11-28T11:05:00+03:00",
  "rejectReason": { "code": "account_closed", "ruleRef": "docs/sources/01-platezhi/07, раздел 3", "field": "beneficiary.iban" }
}
```

`rejectReason.field` – поле, которое подсветить в поручении. Деньги по отклоненному документу не списаны: банк его не принял и не исполнил.

### 4.10. Список документов

`GET /documents?counterpartyId=cp_23&status=sent,rejected&limit=5`

| Параметр | Что |
|---|---|
| `status` | Один или несколько через запятую |
| `counterpartyId` | Документы одному получателю |
| `number` | Номер документа: «платеж 000215» |
| `from`, `to` | Дата документа включительно |
| `scheduleId` | Черновики по регулярному платежу |
| `limit` | Сколько вернуть, новые первыми. По умолчанию 20 |

Ответ `200`: `{ "items": [PaymentDocument, …] }`. Последний исполненный платеж контрагенту для `repeat_payment`: `status=executed&counterpartyId=cp_17&limit=1`.

### 4.11. Запросить код

`POST /sign-requests`

Код из СМС подтверждает одно из двух действий: подпись черновиков или отзыв документа (`decisions.md`, 25). Хеши фиксируются здесь, в момент, когда человек нажал «Подписать».

```json
{
  "action": "sign",
  "documents": [
    { "id": "d_17", "hash": "9b0e4c1a7f3d28e6b5c9a0d4f2e7b1c8a6d3f9e0b2c5a7d1e4f8b0c3a6d9e2f5" },
    { "id": "d_21", "hash": "5d41c2f0a8e94b17c3d6e2a90f7b18c4e6a3d9b2f1c07e5a48b3d6c9e2f1a07b" }
  ]
}
```

Ответ `201`:

```json
{
  "id": "sr_1",
  "action": "sign",
  "documentIds": ["d_17", "d_21"],
  "total": { "kopecks": 184000, "currency": "BYN" },
  "channel": "sms",
  "codeLength": 6,
  "attemptsLeft": 3,
  "expiresAt": "2026-11-24T14:11:03+03:00"
}
```

Длина кода, попытки и срок жизни – решение продукта по макетам, источника нет (В-19). В имитации СМС никуда не уходит, код показывает панель демо (раздел 10). В журнал код не пишет никто.

Перед отправкой кода банк проверяет:

| Проверка | Ошибка |
|---|---|
| Для `sign` все документы в статусе `draft` | `409 not_draft` |
| Хеш каждого документа совпадает с присланным | `409 hash_mismatch` |
| Ни у одного документа нет правила с `block`, правила прогоняются заново: остаток мог измениться | `422 rule_blocked` |
| Документ создан не раньше чем 10 дней назад | `422 rule_blocked`, правило `check_draft_age` |
| Для `revoke` ровно один документ, и он в статусе `sent` | `409 revoke_too_late`, `409 already_executed`, `409 not_sent`, `409 already_revoked` |

Отзыв: `{ "action": "revoke", "documents": [{ "id": "d_21", "hash": "5d41…" }] }`.

### 4.12. Подписать или отозвать

`POST /sign-requests/sr_1/confirm`

```json
{ "code": "482913" }
```

Ответ `200` для подписи:

```json
{
  "signRequestId": "sr_1",
  "action": "sign",
  "result": "ok",
  "documents": [
    { "id": "d_17", "status": "sent", "hash": "9b0e4c1a7f3d28e6b5c9a0d4f2e7b1c8a6d3f9e0b2c5a7d1e4f8b0c3a6d9e2f5" },
    { "id": "d_21", "status": "sent", "hash": "5d41c2f0a8e94b17c3d6e2a90f7b18c4e6a3d9b2f1c07e5a48b3d6c9e2f1a07b" }
  ]
}
```

Документ сразу проходит `draft → signed → sent`: в имитации подписанный документ уходит в банк без задержки, оба перехода видны в `statusHistory`. Дальше банк сам ведет `sent → accepted → executed` (раздел 5).

Ответ `200` для отзыва: то же, у документа `status: "revoked"`.

| Ошибка | Когда | Что в `details` |
|---|---|---|
| `401 wrong_code` | Код не подошел | `attemptsLeft` |
| `410 code_expired` | Срок кода вышел | – |
| `429 attempts_exceeded` | Попытки кончились, нужен новый запрос кода | – |
| `409 hash_mismatch` | Документ изменился после запроса кода | `documentId` |
| `409 revoke_too_late` | Пока человек вводил код, банк принял документ | `documentId`, `acceptedAt` |

Подпись проверяется для всех документов вместе: если один не прошел, не подписан ни один. Два платежа из одного окна подписи либо уходят оба, либо не уходит ни один.

### 4.13. Расписания

Регулярный платеж – расписание, а не подписанное заранее поручение (`decisions.md`, 22). Инструкция № 66, п. 31, описывает постоянно действующее платежное поручение, но мы его не используем: оно исполняется без новой подписи, а у нас каждый платеж подписывает человек (`AGENTS.md`, правило 2).

`POST /schedules`, заголовок `Idempotency-Key`:

```json
{
  "accountId": "acc_1",
  "counterpartyId": "cp_51",
  "amount": { "kopecks": 65000, "currency": "BYN" },
  "purpose": ["Аренда офиса"],
  "purposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "21801" },
  "dayOfMonth": 20,
  "firstDate": "2026-12-20"
}
```

`21801` – «Аренда недвижимости», кодификатор, приложение, раздел 2.

Ответ `201`:

```json
{
  "id": "sch_3",
  "status": "active",
  "accountId": "acc_1",
  "counterpartyId": "cp_51",
  "amount": { "kopecks": 65000, "currency": "BYN" },
  "purpose": ["Аренда офиса"],
  "purposeCode": { "paymentKind": "OTHR", "sign": "1", "knp": "21801" },
  "dayOfMonth": 20,
  "nextDate": "2026-12-20",
  "createdAt": "2026-11-24T14:20:00+03:00"
}
```

В день платежа банк сам создает черновик с `scheduleId` и прогоняет правила на этот день. Вера находит его через `GET /documents?scheduleId=sch_3&status=draft` и просит подпись. Если в месяце нет такого числа, черновик создается в последний день месяца, если человек на это согласился (`templates.json`, `draft_recurring.dayMissingInSomeMonths`).

`GET /schedules?status=active` – `{ "items": [Schedule, …] }`. `POST /schedules/sch_3/stop` – `200`, `status: "stopped"`, новых черновиков нет.

## 5. Статусы документа

`draft` → `signed` → `sent` → `accepted` → `executed`, или `rejected` с причиной, или `revoked` (`AGENTS.md`, раздел 7). Переходы описаны в одном месте, `bank/src/documents/status.ts`, и покрыты тестами.

| Переход | Кто | Когда | Источник |
|---|---|---|---|
| `draft` | Банк по запросу Веры или человека | Черновик создан, деньги не тронуты | – |
| `draft → signed` | Человек | Код из СМС подошел, хеш совпал | Инструкция № 66, п. 9, ч. 2: клиент подтверждает правильность документа подписью или подтверждением программно-аппаратными средствами. Прил. 2, п. 1 |
| `signed → sent` | Банк | Сразу после подписи, документ поступил в банк | Прил. 2, п. 3 и 4: дата и время поступления |
| `sent → accepted` | Банк | Документ прошел проверку и принят к исполнению | Инструкция № 66, п. 10, 11, 15 |
| `sent → rejected` | Банк | Документ не принят. В имитации – только когда на панели демо включено «Следующий платеж банк отклонит» | Инструкция № 66, п. 12. Электронный документ аннулируется в день поступления, банк в тот же день сообщает причину со ссылкой на пункт акта: п. 13, ч. 2 и 3 |
| `accepted → executed` | Банк | Деньги списаны и ушли получателю | Инструкция № 66, п. 15 и 16 |
| `sent → revoked` | Человек, кодом | До того, как банк принял документ | Инструкция № 66, п. 17, гл. 24, п. 101-102 |

Инструкция разрешает отзыв до «фактических действий по исполнению» (п. 17), то есть и после приема, пока деньги не списаны. Мы строже: только из `sent`, как в `AGENTS.md`. После `accepted` Вера говорит, что отозвать нельзя, и предлагает попросить получателя вернуть деньги (`templates.json`, `revoke_document.tooLate`).

Платеж в бюджет банк принимает даже без денег на счете (Инструкция № 66, п. 22, ч. 2) и передает в АИС ИДО (п. 23). В MVP этого пути нет, правило `check_balance` для платежа в бюджет дает `warn`, а не `block`.

В имитации `sent → accepted` и `accepted → executed` идут сами через `BANK_ACCEPT_DELAY_MS` и `BANK_EXECUTE_DELAY_MS` из `.env`. Задержки нужны, чтобы на защите успеть показать отзыв документа в статусе `sent`.

## 6. Как Вера узнает о новом статусе

Банк не присылает событий. Вера опрашивает `GET /documents/{id}` для своих документов в статусах `signed`, `sent` и `accepted`, а также `GET /documents?scheduleId=…&status=draft`. Каждый замеченный переход – запись `status_changed` в журнале (`log-format.md`). Интервал опроса – `BANK_POLL_MS` из `.env`.

## 7. Правила банка

Правила – чистые функции в `bank/src/rules/`, у каждой тест и ссылка на источник в коде (`AGENTS.md`, правила 4 и 5). Банк прогоняет их при создании черновика и еще раз при запросе кода.

| Правило | Что проверяет | Результат | `reason` | `ruleRef` |
|---|---|---|---|---|
| `check_iban` | Счет получателя: 28 знаков, начинается с `BY`, контрольные цифры по модулю 97 | `block` | `iban_length`, `iban_country`, `iban_checksum` | `docs/sources/01-platezhi/06, поле 59`. Модуль 97 – `01-platezhi/03`, раздел 4, ссылка на СТБ ISO/IEC 7064. Разбивку счета не проверяем, В-10 |
| `check_bic` | БИК банка получателя есть в справочнике. `DEMOBY2X` добавлен в справочник отдельно и помечен как демо | `block` | `bic_unknown`, `bic_closed` | `docs/sources/01-platezhi/08`. У закрытых банков в справочнике пометка «ЗАКР» |
| `check_unp` | УНП получателя: 9 знаков. Контрольную цифру не считаем | `block` | `unp_format` | `docs/sources/01-platezhi/06, поле 59`, В-11 |
| `check_purpose_length` | Назначение: не больше 3 строк, в строке не больше 35 знаков | `block` | `purpose_too_long` | `docs/sources/01-platezhi/06, поле 70`, В-2 |
| `check_payment_code` | Код назначения: `knp` из приложения к кодификатору, `sign` равен `0` или `1`, `paymentKind` разрешен для ИП | `block` | `code_missing`, `knp_unknown`, `payment_kind_not_allowed` | `docs/sources/01-platezhi/07, разделы 3-4` |
| `check_budget_fields` | Платеж в бюджет: есть бенефициар, УНП бенефициара, код платежа в бюджет из 5 цифр | `block` | `budget_beneficiary_missing`, `budget_code_missing` | `docs/sources/01-platezhi/02, п. 9 и 14`. Без кода платежа банк возвращает документ без исполнения, п. 14 |
| `check_budget_fields` | Платеж в бюджет: есть код типа операции | `warn` | `operation_type_missing` | `docs/sources/01-platezhi/06, поле 26T`, В-15 |
| `check_balance` | Хватает ли денег: остаток минус `pending` не меньше суммы | `block`, у платежа в бюджет `warn` | `insufficient_funds` | `docs/sources/01-platezhi/01, п. 12 и 22` |
| `check_duplicate` | Тот же получатель и та же сумма за 30 дней или счет уже оплачен | `warn` | `same_amount_recently`, `invoice_already_paid` | Источник не найден, сверить на лекции (В-18) |
| `check_tax_reserve` | После платежа и всех черновиков того же `batchId`, созданных раньше, на счете останется не меньше суммы обязательных платежей до конца месяца | `warn` | `after_payment_below_tax` | `docs/sources/03-nalogi/03`: оттуда сроки. Само правило – совет Веры, а не норма банка |
| `check_new_counterparty` | Этому получателю еще не было исполненных платежей | `warn` | `first_payment` | `docs/sources/03-nalogi/04`: ИП обязан проверить контрагента |
| `check_draft_age` | С даты документа прошло не больше 10 дней. Проверяется только при запросе кода | `block` | `draft_expired` | `docs/sources/01-platezhi/01, п. 9 и 12` |

Константы правил живут рядом с функциями и ссылаются на источник:

```ts
//источник: СПР 2.02-2-2018, поле 70, формат 35x [3*35x]. Берем 3 строки, а не 4, пока не сверим на лекции
export const PURPOSE_MAX_LINES = 3;
export const PURPOSE_MAX_LINE_LENGTH = 35;
//источник: Инструкция № 66, п. 9: документ представляют в банк не позднее 10 дней после оформления
export const DRAFT_MAX_AGE_DAYS = 10;
//источник не найден, сверить на лекции: окно для проверки дублей
export const DUPLICATE_WINDOW_DAYS = 30;
```

## 8. Причины отказа банка

Код причины приходит в `rejectReason.code`. Текст для человека Вера берет из `agent/src/answers/templates.json`, раздел `rejectReasons`, по тому же ключу (`flows.md`, операция 4). По отклоненному документу деньги не списаны.

| Код | Что случилось | Источник |
|---|---|---|
| `account_closed` | Счет получателя закрыт. Это причина для демо: правила Веры ее поймать не могут (`decisions.md`, 27) | `docs/sources/01-platezhi/07, раздел 3`: возврат при невозможности зачисления, «счет клиента закрыт». Как это выглядит у настоящего банка, В-20 |
| `insufficient_funds` | На счете не хватило денег к моменту приема | `docs/sources/01-platezhi/01, п. 12 и 22` |
| `format_invalid` | Документ оформлен с нарушением требований | `docs/sources/01-platezhi/01, п. 12` |
| `security_check_failed` | Электронный документ не прошел процедуры безопасности | `docs/sources/01-platezhi/01, п. 12` |
| `expired` | Документ пришел в банк позже 10 дней после оформления | `docs/sources/01-platezhi/01, п. 9 и 12` |
| `payer_unp_mismatch` | Номер счета плательщика не соответствует его УНП | `docs/sources/01-platezhi/01, п. 12` |
| `unpaid_obligations` | В АИС ИДО есть неисполненные денежные обязательства плательщика | `docs/sources/01-platezhi/01, п. 12` |
| `aml_info_missing` | Банку не хватило сведений о плательщике или получателе по законодательству о предотвращении легализации доходов | `docs/sources/01-platezhi/01, п. 12` |
| `budget_code_unknown` | Кода платежа в бюджет нет в справочнике или он не указан | `docs/sources/01-platezhi/02, п. 14` |
| `technical_failure` | Технический сбой в системе расчетов | `docs/sources/01-platezhi/01, п. 12` |
| `unknown` | Банк не назвал причину | – |

Панель демо может включить любую причину, по умолчанию `account_closed`.

## 9. Коды ошибок API

Каждый код – отдельный тип в `packages/domain/errors.ts` (`AGENTS.md`, раздел 10). Шлюз превращает ответ банка в этот тип, дальше Вера работает с типом, а не с HTTP.

| HTTP | `code` | Когда | Что делает Вера, ключ шаблона |
|---|---|---|---|
| 400 | `validation_failed` | Запрос не прошел схему. Значит, ошибка в коде Веры, а не у человека | `not_understood`, в журнал `error` |
| 400 | `period_in_future` | Период выписки позже сегодняшнего дня | `no_data_future` |
| 404 | `not_found` | Нет такого счета, контрагента, счета к оплате, налога или документа. В `details.resource` – что именно | `get_document_status.notFound` и похожие |
| 409 | `not_draft` | Подписать или удалить можно только черновик | `get_document_status` по текущему статусу |
| 409 | `hash_mismatch` | Черновик изменился после показа | `hash_mismatch` |
| 409 | `not_sent` | Отзыв документа, который еще не ушел в банк | `revoke_document.notSigned` |
| 409 | `revoke_too_late` | Отзыв после того, как банк принял документ | `revoke_document.tooLate` |
| 409 | `already_executed` | Отзыв исполненного документа | `revoke_document.alreadyExecuted` |
| 409 | `already_revoked` | Повторный отзыв | `revoke_document.alreadyRevoked` |
| 409 | `idempotency_conflict` | Тот же ключ идемпотентности, другое тело | Ошибка кода Веры, `error` в журнал |
| 422 | `rule_blocked` | Есть правило с `block`. В `details.rules` – какие | `rule_blocked` и тексты `checks.*.block` |
| 401 | `wrong_code` | Код из СМС не подошел | Шторка подписи: «Код не подошел, осталось 2 попытки» |
| 410 | `code_expired` | Срок кода вышел | Шторка подписи, «Отправить код снова» |
| 429 | `attempts_exceeded` | Попытки кончились | Шторка подписи, «Отправить код снова» |
| 503 | `bank_unavailable` | Банк недоступен. В имитации включается с панели демо | Один повтор с тем же `Idempotency-Key`, потом `bank_unavailable` |
| 500 | `internal` | Ошибка в банке | Как `bank_unavailable` |

Нет ответа за `BANK_TIMEOUT_MS` – шлюз считает это `bank_unavailable`.

## 10. Методы панели демо

Только для защиты, работают, когда в `.env` стоит `DEMO_MODE=1`. В `BankGateway` их нет, их вызывает панель демо Д-1 (`decisions.md`, 31-32). Каждое переключение пишется в журнал с исполнителем `ui`.

| Метод | Путь | Тело | Что делает |
|---|---|---|---|
| Сбросить данные | `POST /demo/reset` | – | Пересоздает сид, как `npm run seed` |
| Перейти к дате | `POST /demo/clock` | `{ "date": "2026-11-28", "time": "11:00" }` | Двигает «сегодня» банка. Приходят ожидаемые поступления до этой даты, создаются черновики по расписаниям |
| Отклонить следующий | `POST /demo/reject-next` | `{ "code": "account_closed" }` | Следующий отправленный документ уйдет в `rejected` с этой причиной |
| Банк не отвечает | `POST /demo/unavailable` | `{ "on": true }` | Все методы, кроме `/demo/…`, отвечают `503` |
| Код для демо | `GET /demo/sign-code` | – | `{ "signRequestId": "sr_1", "code": "482913" }`. Вместо СМС, только для панели демо |

## 11. Что проверяют контрактные тесты

`packages/gateway/test/contract.test.ts` одинаково гоняет `MockBankGateway` и адаптер Второго банка (`AGENTS.md`, раздел 8). Минимальный набор:

- остаток из сида – 3 950,00 BYN на 24.11.2026, `pending` – 0;
- три неоплаченных счета с 24.11 по 30.11 на 2 160,00 BYN всего, ожидаемое поступление 2 400,00 BYN 28.11;
- один обязательный платеж до 30.11 на 1 990,00 BYN со сроком 25.11;
- поиск «Иванову» возвращает двух контрагентов, поиск по УНП – одного;
- черновики `inv_17`, `inv_21`, `inv_23` одним `batchId`: у третьего `check_tax_reserve` дает `warn` с нехваткой 200,00 BYN;
- подпись с неверным хешем не проходит, с верным кодом и хешем – документ в статусе `sent`;
- отзыв из `sent` проходит, из `accepted` – `revoke_too_late`;
- выписка за 2019 год – пустая, `historyStart` равен 2026-09-01.

## 12. Данные сида

Утверждено в С8 вместо Антона, сид в `bank/src/seed/` строится по этой таблице и по `AGENTS.md`, раздел 7. Все люди, компании и счета вымышленные (`AGENTS.md`, правило 10). Реквизиты совпадают с макетами `docs/design/screens/`, контрольные цифры IBAN сходятся.

| Идентификатор | `name` | `fullName` | УНП | Счет | Код назначения | Почему такой код |
|---|---|---|---|---|---|---|
| `acc_1`, владелец | ИП Котова А. В. | Котова Анна Викторовна | `999000001` | `BY88DEMO30130000000000000001` | – | – |
| `cp_17` | ООО «Ромашка» | – | `999000017` | `BY44DEMO30130000000000000017` | `OTHR 1 11401` | Поставляет бумагу и упаковку: «Древесина и целлюлозно-бумажные изделия» |
| `cp_21` | ООО «Вектор» | – | `999000021` | `BY33DEMO30130000000000000021` | `OTHR 1 12301` | Поставляет компьютеры и МФУ: «Компьютерное и серверное оборудование» |
| `cp_23` | ООО «Север» | – | `999000023` | `BY76DEMO30130000000000000023` | `OTHR 1 12601` | Разные товары: «Прочие товары» |
| `cp_31` | ИП Иванов А. С. | Иванов Алексей Сергеевич | `999000031` | `BY54DEMO30130000000000000031` | `OTHR 1 20103` | Доставка: «Услуги грузового транспорта. Автомобильный транспорт» |
| `cp_32` | ИП Иванова Е. Н. | Иванова Елена Николаевна | `999000032` | `BY27DEMO30130000000000000032` | `OTHR 1 20103` | Тоже доставка: два Иванова должны быть похожи, иначе уточнение не нужно |
| `cp_41` | ООО «Альфа-Сервис» | – | `999000041` | `BY75DEMO30130000000000000041` | – | Платит нам, ожидаемая оплата 2 400,00 BYN 28.11 |
| `cp_43` | ООО «Бета» | – | `999000043` | `BY21DEMO30130000000000000043` | – | Платит нам |
| `cp_51` | ИП Лис Д. А. | Лис Дмитрий Андреевич | `999000051` | `BY96DEMO30130000000000000051` | `OTHR 1 21801` | Аренда офиса: «Аренда недвижимости» |
| `tax_11`, получатель | Главное управление по г. Минску (демо) | – | `999000090` | `BY13DEMO30130000000000000090` | `90101`, вид платежа ждет В-16 | «Операции по платежам в бюджет» |

Все коды – из приложения к кодификатору (`docs/sources/01-platezhi/07`): раздел 1 «Товары» и раздел 2 «Нефинансовые услуги», для бюджета – раздел 9. Счета № 17, 21, 23 берут код своего поставщика. Имя «Андрей» в сиде не используется ни в именах, ни в отчествах: пример «переведи Андрею 5 руб» из `AGENTS.md` должен давать `counterparty_not_found`, а не случайное совпадение.
