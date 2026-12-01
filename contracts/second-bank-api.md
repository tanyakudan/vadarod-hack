# API Второго банка (API v1 из архива организаторов)

Второй банк нужен для хода «смена банка вживую» (`AGENTS.md`, раздел 6) и одновременно реализует спецификацию REST API ДБО из архива организаторов `Хакатон.rar`. У него нет интерфейса, только API `/api/v1/...`: суммы строкой, валюта объектом с кодом `933`, документы `PAYDOCBY` в формате EAV (`attributes: [{ enumName, value }]`), двухшаговое создание черновика (`POST -> PATCH`) и подписание через `/sign` (`OTP_SMS` или `GOS_ECP`).

Вера при переключении банка не меняется: адаптер `HttpBankGateway` приводит ответы API v1 к тем же доменным типам `@vera/domain`, что и `MockBankGateway` Демобанка, и проходит те же 62 контрактных теста (`packages/gateway/test/contract.test.ts`).

Сервер Второго банка (`bank/src/second/server.ts`, порт `4011`) обслуживает два набора клиентов:

- **Демо-клиент `2000000001` (ИП Котова А. В.)** – работает поверх общей базы SQLite `BankStore` и тех же правил `bank/src/rules/`. На защите переключение на Второй банк сохраняет все 8 операций MVP, остаток 3 950,00 BYN, налоги 1 190,00 и 800,00 BYN и счета № 17, 21, 23 (`decisions.md`, 70 и 112).
- **Тестовые клиенты `2000000020-2000000034` из архива `Хакатон.rar`** (`bank/src/second/vadarod-fixtures.ts`) – 10 клиентов (5 ИП и 5 ЮЛ), 15 балансов счетов, 15 контрагентов и 30 документов `PAYDOCBY` с рабочим циклом `POST -> PATCH -> /sign`.

## 1. Основа

| Что | Как |
|---|---|
| Адрес | `SECOND_BANK_URL` из `.env`, по умолчанию `http://127.0.0.1:4011`. Пути начинаются с `/api/v1` |
| Аутентификация | Заголовок `Authorization: Bearer <token>` (в адаптере по умолчанию `vadarod-demo-token`, задается через `authToken`) |
| Идентификатор запроса | Заголовок `X-Request-ID` (обязателен по спецификации архива) |
| Ключ идемпотентности | Заголовок `X-Idempotency-Key` (UUID) |
| Песочница | Заголовок `X-Sandbox-Id`, как у Демобанка, при `DEMO_MODE=1` во всех запросах. Без заголовка – HTTP `400`, код `SANDBOX_REQUIRED` |
| Какие запросы с ключом | `POST /api/v1/clients/{id}/documents`, `POST /api/v1/clients/{id}/otp`, `POST /api/v1/clients/{id}/documents/{docId}/sign`, `POST /api/v1/clients/{id}/documents/{docId}/revoke`, `POST /api/v1/clients/{id}/schedules` |
| Клиент адаптера | `clientId` в `SecondGatewayOptions`, по умолчанию `2000000001`. При подключении к внешнему стенду задается `2000000020` и реальный JWT |

### Как адаптер приводит значения

| Что | API v1 (Второй банк) | Вера (`packages/domain`) | Правило адаптера |
|---|---|---|---|
| Сумма | `"3950.00"`, строка с двумя знаками после точки | `{ "kopecks": 395000, "currency": "BYN" }` | Проверка `^\d+\.\d{2}$`, разбор целыми числами без `parseFloat` (`AGENTS.md`, правило 9) |
| Валюта | `"933"` или `{ "code": "933", "alphaCode": "BYN" }` | `"BYN"` | Принимается только `933` / `BYN`, иначе `unsupported_currency` |
| Дата | `"23.11.2026"` (в атрибутах EAV) и `"2026-11-23"` (в фильтрах query) | `"2026-11-23"` | Разбор обоих форматов с проверкой существования даты |
| Время | `"23.11.2026 14:05:03"`, Минск | `"2026-11-23T14:05:03+03:00"` | Часовой пояс `Europe/Minsk` (`+03:00`) |
| Контрагент | `"CP-031"` | `"cp_31"` | Разбор `CP-0*(\d+)` в `cp_<n>` и обратно |
| Документ | `20095191` (число) | `"d_20095191"` | Префикс `d_` |
| Списки | Массив с параметрами `limit` и `offset` | Массив целиком | Адаптер читает батчами по `limit`/`offset` до конца списка или лимита |

### Ошибки

HTTP-статусы `400`, `401`, `403`, `404`, `409`, `422`, `500`, `502`, `503`, `504`. Поддерживаются оба формата тела из архива организаторов:

```json
{
  "timestamp": "2026-11-24T01:16:00+03:00",
  "requestId": "8f14e45f-ea9a-4b1e-9b2d-1a2b3c4d5e6f",
  "error": {
    "code": "ACCOUNT_NOT_FOUND",
    "message": "Счет BY02BPSB30121962750139330010 не найден"
  }
}
```

и

```json
{
  "timestamp": "2026-11-24T02:31:00Z",
  "status": 409,
  "error": "Conflict",
  "message": "Редактирование запрещено: документ id=20095192 находится в статусе 'Исполнен' (17041)",
  "path": "/api/v1/clients/2000000020/documents/20095192"
}
```

HTTP `502`, `503` и `504` переводятся в `BankUnavailableError` с одним автоматическим повтором.

## 2. Методы

Первые 7 эндпоинтов соответствуют спецификации из архива `Хакатон.rar`. Остальные реализованы в том же стиле `/api/v1/...` для полного покрытия 8 операций MVP.

| `BankGateway` | Второй банк (API v1) | Источник |
|---|---|---|
| `getAccount` | `GET /api/v1/clients/{id}` | `API Клиенты.docx` |
| `getBalance` | `GET /api/v1/accounts/{accountNumber}/balance` | `API Баланс.docx` |
| `findCounterparties` | `GET /api/v1/clients/{id}/counterparties?name=&unp=` | `API Контрагенты.docx` |
| `listDocuments` | `GET /api/v1/clients/{id}/documents?docType=PAYDOCBY&statusId=&dateFrom=&dateTo=&limit=&offset=` | `API Документы.docx` |
| `getDocument` | `GET /api/v1/clients/{id}/documents/{documentId}` | Расширение `API Документы.docx` |
| `createDraft` | 1) `POST /api/v1/clients/{id}/documents` (`201 Created`)<br>2) `PATCH /api/v1/clients/{id}/documents/{documentId}` | `API Создание документа.docx`<br>`API Заполнение документа.docx` |
| `signDrafts` | `POST /api/v1/clients/{id}/documents/{documentId}/sign` | `API Подписание и отправка.docx` |
| `deleteDraft` | `DELETE /api/v1/clients/{id}/documents/{documentId}` | Расширение MVP |
| `requestSignCode` | `POST /api/v1/clients/{id}/otp` | Расширение MVP (OTP с хешем) |
| `revokeDocument` | `POST /api/v1/clients/{id}/documents/{documentId}/revoke` | Расширение MVP |
| `getStatement` | `GET /api/v1/accounts/{accountNumber}/statement` | Расширение MVP |
| `listInvoices` | `GET /api/v1/clients/{id}/invoices` | Расширение MVP |
| `getTaxCalendar` | `GET /api/v1/clients/{id}/tax-calendar` | Расширение MVP |
| `createSchedule`, `listSchedules`, `stopSchedule` | `POST /api/v1/clients/{id}/schedules`, `GET /api/v1/clients/{id}/schedules`, `POST /api/v1/clients/{id}/schedules/{scheduleId}/stop` | Расширение MVP |

## 3. Ключевые форматы API v1

### 3.1. Баланс (`API Баланс.docx`)

`GET /api/v1/accounts/BY88DEMO30130000000000000001/balance`

```json
{
  "accountNumber": "BY88DEMO30130000000000000001",
  "clientId": 2000000001,
  "currency": {
    "code": "933",
    "alphaCode": "BYN"
  },
  "balance": "3950.00",
  "pending": "0.00",
  "asOf": "2026-11-23T14:05:03+03:00"
}
```

Для клиентов из архива (например, `BY02BPSB30121962750139330010`) возвращается канонический ответ без `pending` и `asOf` – адаптер подставляет `pending = 0`.

### 3.2. Документ `PAYDOCBY` (`API Документы.docx`)

Реквизиты передаются в массиве `attributes` (`enumName` / `value`):

- `PAYMENT_TYPE` (`"1"`), `PAYMENT_URGENCY` (`"21"`), `CHARGES_TYPE` (`"1"`)
- `COMMON_COLUMNS_DOC_DATE` (`ДД.ММ.ГГГГ`), `COMMON_COLUMNS_DOC_NUMBER`, `COMMON_COLUMNS_DOC_REFERENCE`
- `COMMON_COLUMNS_CUSTOMER_UNP`, `COMMON_COLUMNS_CUSTOMER_ACCOUNT`, `COMMON_COLUMNS_CUSTOMER_CURRENCY_CODE` (`"933"`)
- `COMMON_COLUMNS_AMOUNT` (`"5000.00"`), `PAYMENT_PURPOSE`
- `COMMON_COLUMNS_CONTRAGENT`, `COMMON_COLUMNS_CONTRAGENT_IDENTIFICATION_NUMBER`, `COMMON_COLUMNS_CONTRAGENT_ACCOUNT`
- `CONTRAGENT_BANK_NAME`, `COMMON_COLUMNS_CONTRAGENT_BANK_BIC`, `COMMON_COLUMNS_CONTRAGENT_BANK_COUNTRY_CODE` (`"112"`)
- `COMMON_COLUMNS_DATE_RECEIVED`, `COMMON_COLUMNS_DATE_EXECUTION`

### 3.3. Статусы документа

| `status.id` | `status.name` | Статус в Вере (`DocumentStatus`) |
|---|---|---|
| `17001` | Черновик | `draft` |
| `17010` | Готов к подписанию | `draft` |
| `17015` | Подписан | `signed` |
| `17020` | Принят банком | `sent` |
| `17025` | Принят к исполнению | `accepted` |
| `17041` | Исполнен | `executed` |
| `17050` | Отклонен | `rejected` |
| `17060` | Отозван | `revoked` |

### 3.4. Создание, заполнение и подписание

1. `POST /api/v1/clients/{id}/documents` с `X-Idempotency-Key` и телом `{ "docType": "PAYDOCBY", "serviceType": "INTERNET_CLIENT", "customerCreatorId": 30700001 }` возвращает `201 Created`, заголовок `Location` и `{ "id": ... }`.
2. `PATCH /api/v1/clients/{id}/documents/{documentId}` передает `isFavorite` и массив `attributes`. Сервер прогоняет правила `bank/src/rules/` и возвращает обновленный документ со статусом `17010`, `checksum`, `canSign` и `validation`.
3. `POST /api/v1/clients/{id}/documents/{documentId}/sign` с `X-Idempotency-Key` принимает `{ "signerId": ..., "signType": "OTP_SMS", "signature": "<код>" }` (или `"GOS_ECP"` с Base64 ЭЦП) и переводит документ в `17020` «Принят банком».

## 4. Коды ошибок

| HTTP | `error.code` | Ошибка в Вере (`@vera/domain`) |
|---|---|---|
| `400` | `VALIDATION_FAILED` | `validation_failed` |
| `400` | `PERIOD_IN_FUTURE` | `period_in_future` |
| `400` | `SANDBOX_REQUIRED` | `sandbox_required` |
| `404` | `NOT_FOUND`, `ACCOUNT_NOT_FOUND`, `CLIENT_NOT_FOUND` | `not_found` |
| `409` | `IDEMPOTENCY_CONFLICT` | `idempotency_conflict` |
| `409` | `NOT_DRAFT` | `not_draft` |
| `409` | `HASH_MISMATCH` | `hash_mismatch` |
| `409` | `REVOKE_TOO_LATE` | `revoke_too_late` |
| `409` | `ALREADY_EXECUTED`, `ALREADY_REVOKED`, `NOT_SENT` | `already_executed`, `already_revoked`, `not_sent` |
| `422` | `RULE_BLOCKED` | `rule_blocked` |
| `422` | `WRONG_CODE`, `CODE_EXPIRED`, `ATTEMPTS_EXCEEDED` | `wrong_code`, `code_expired`, `attempts_exceeded` |
| `502` / `503` / `504` | `BANK_UNAVAILABLE` | `bank_unavailable` |

## 5. Что проверить при смене банка на защите

1. Панель демо (`#/demo`), «Банк: Второй банк». В журнале запись `ui` `bank_switched`.
2. Главная показывает «Данные: Второй банк», цифры те же: 3 950,00 BYN, налоги 1 190,00 и 800,00 BYN до 23.11, счета № 17, 21, 23.
3. «Оплати счета на этой неделе, но чтобы хватило на налоги» дает тот же план и те же предупреждения, черновики создаются циклом `POST -> PATCH`, подпись проходит через `/sign` с кодом из панели демо.
4. В «Как получен ответ» у шагов банка подпись источника «Второй банк».
5. Дополнительно на порту `4011` доступны все тестовые клиенты архива `Хакатон.rar` (`GET /api/v1/clients/2000000020`, баланс, контрагенты, документы и цикл `POST -> PATCH -> /sign`).
