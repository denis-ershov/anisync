# Архитектура API

> **Версия:** 1.3
> **Дата:** 2026-12-17

---

## Обзор

AniSync использует **Next.js App Router** route handlers под префиксом `/api`. Модули платформы изолируют свои endpoints:

| Модуль | Префикс | Спецификация |
|--------|---------|--------------|
| Core auth | `/api/auth/*` | Встроенные маршруты AniSync |
| Anime library | `/api/user/*` | См. `DB_ARCHITECTURE.md` |
| User API keys | `/api/user/api-keys*` | Сессионное управление персональными ключами |
| External API v1 | `/api/v1/external/*` | `docs/openapi/external-v1.yaml` |
| Releases | `/api/releases/*` | `docs/openapi/releases.yaml` |
| Health | `/api/health/*` | Защищённые operational endpoints |

---

## Observability (SLO)

### In-memory метрики

- **Модуль:** `src/lib/observability/slo-metrics.ts`
- **Обёртка:** `src/lib/api/with-slo.ts` — `withSloRoute(path, handler)`
- **Endpoint:** `GET /api/health/slo` — p50/p95/p99, error rate по ключевым маршрутам

Отслеживаемые пути (`SLO_TRACKED_PATHS`):

- `/api/releases/content/upcoming`
- `/api/releases/content/trending`
- `/api/releases/watchlist`
- `/api/auth/login`

### Медленные запросы

Запросы дольше `API_SLOW_REQUEST_MS` (по умолчанию **1500 ms**) логируются через **pino** (`module: api:slo`, уровень `warn`).

### Доступ к health/SLO

В production требуется `CRON_SECRET` через `Authorization: Bearer` или заголовок `x-health-secret` (`src/lib/api/health.ts`).

---

## Поток запроса (Releases + SLO)

`GET /api/releases/watchlist` читает сохранённые данные пользователя из БД. Проверка необходимости фонового обновления выполняется после ответа через `after()`. `GET /api/releases/content/upcoming` отдаёт готовый снимок каталога, включая устаревший во время обновления; без снимка запрашивает нужную страницу TMDB с сетевым бюджетом 15 секунд. Полный сбор нескольких источников выполняется после ответа и отдельным воркером. Подробности: [архитектура Releases](modules/RELEASES_ARCHITECTURE.md).

Контракт `CatalogPage` сохраняет обязательные поля и дополнен необязательным `partial`. Частичная выдача не кэшируется HTTP-кэшем; полный отказ источника возвращает 502 без внутренних подробностей. Ошибки фонового обновления логируются, а длительность фоновой работы не включается в HTTP SLO.

```mermaid
sequenceDiagram
  participant Client
  participant Route as withSloRoute
  participant Handler as Route handler
  participant SLO as slo-metrics
  participant Log as pino

  Client->>Route: HTTP request
  Route->>Handler: invoke
  Handler-->>Route: Response
  Route->>SLO: observeApiRequest(path, ms, status)
  alt elapsed > 1500ms
    Route->>Log: warn Slow API request
  end
  Route-->>Client: Response
```

---

## OpenAPI

- Спецификация модуля Releases: **`docs/openapi/releases.yaml`** (OpenAPI 3.1).
- Спецификация внешнего API v1: **`docs/openapi/external-v1.yaml`** (OpenAPI 3.1).

---

## Внешний API v1 (`/api/v1/external/*`)

Read-only API для получения списков пользователя во внешних сервисах, виджетах и скриптах:

- `GET /api/v1/external/anime` — список аниме (scope `read:anime`, по умолчанию `watching,planned`).
- `GET /api/v1/external/releases` — список фильмов и сериалов (scope `read:releases`, по умолчанию `watching,plan`, фильтр `type=all|movie|show`).
- `GET /api/v1/external/watchlist` — объединённый ответ `{ anime, releases }` в пределах scopes ключа.

### Аутентификация, защита и ограничения

- **Ключи (`user_api_keys`)**: формат `as_live_<64 hex>`, в БД хранится только SHA-256 хеш и короткий префикс; полный ключ показывается пользователю один раз в `/{locale}/settings/api-keys`.
- **Передача ключа**: строго через заголовок `Authorization: Bearer <key>` или `X-API-Key` (query-параметры не принимаются).
- **Изоляция**: ключ привязан к `userId`, работает только на чтение (`GET`) и не принимается внутренними маршрутами `/api/user/*` и `/api/auth/*`.
- **Rate limit**: 60 запросов/мин на ключ (`src/lib/api/rate-limit.ts` — Redis с fallback в память процесса), возвращаются заголовки `X-RateLimit-*` и `Retry-After`.
- **Фильтрация по периоду выхода**: `period=day|week|month` (+ опциональная `date=YYYY-MM-DD`), произвольный диапазон `from=YYYY-MM-DD&to=YYYY-MM-DD` (до 366 дней), часовой пояс `tz` (по умолчанию `user_settings.timezone`).

---

## Ключевые решения

1. **Обёртка вместо глобального middleware** — в App Router middleware не измеряет время handler; SLO вешается на route через `withSloRoute`.
2. **Шаблонные пути** — динамические сегменты агрегируются как `/api/releases/content/[tmdbId]`, а не по конкретным ID.
3. **In-memory buckets** — подходит для single-instance и dev; для multi-instance в production позже — Redis/Prometheus.

## Изменения интерфейса и данных от 14 декабря 2026

- `PATCH /api/releases/watchlist/{id}` принимает статус или пару `watchedSeason`, `watchedEpisodes`. Сервер проверяет владельца, тип записи и диапазоны. Схемы приведены в [OpenAPI](openapi/releases.yaml).
- `GET /api/releases/content/imdb` разрешает TMDB ID по запросу авторизованного пользователя и перенаправляет на IMDb.
- `GET /api/torrents/releases/{imdbId}/download?id=…` возвращает файл доступной раздачи из мониторинга текущего пользователя. При отсутствии совпадения возвращается 404, при сбое индексатора 502.
- `PUT /api/user/settings` поддерживает флаги `anime`, `releases`, `torrents` внутри `notificationPreferences`. Отсутствие флага сохраняет прежнее поведение. Флаги фильтруют существующие события, сами по себе событий не создают.

## Telegram · 15 декабря 2026

`GET /api/user/telegram/test` требует сессию и принимает параметры `source` (`auto` | `watchlist` | `scenario`), `watchlistItemId`, `scenario` (11 демо-сценариев), `style` (`cinematic`, `editorial`, `dense` + legacy `premium`, `standard`, `compact`), `progressScale` (`auto`, `color`, `mono`, `line`, `numbers`), `showMedia` и `showDescription`. По умолчанию (`source=auto`) подтягивает реальную запись пользователя из `torrent_watchlist` + `torrent_releases` и актуальный прогресс/backdrop из TMDB; при отсутствии записей использует демо-сценарий. Возвращает `watchlistItems`, `sourceMode` и точный `TelegramRichMessagePayload` (`payload` и `variants` A/B/C).

`POST /api/user/telegram/test` требует сессию, включённый канал Telegram и сохранённый чат. Принимает те же параметры (`source`, `watchlistItemId` или `scenario`/`event`, `style`, `progressScale`, `showMedia`, `showDescription`) и отправляет нативный `sendRichMessage` (JSON без multipart) с автоматическим HTML-fallback. Успешный ответ содержит `format` (`rich` или `html`). Код 409 означает отсутствие настроенного чата, 503 — отсутствие бота, 502 — неподтверждённую доставку. Лимит: 3 запроса на пользователя и 30 на приложение в минуту (429).

`GET /api/torrents/dl/{token}` принимает ссылки с шифрованием AES-256-GCM и проверяет старые HMAC-ссылки до окончания их срока. Срок новых ссылок по умолчанию составляет 24 часа. Разрешены magnet и путь загрузки с числовым ID индексатора на настроенном адресе Prowlarr. Произвольные HTTP-переадресации не выполняются. Для работы ссылок web и worker должны использовать общий секрет.

## Игры и общий каталог IGDB

Для общей установки администратор один раз регистрирует приложение типа Confidential в [Twitch](https://api-docs.igdb.com/#account-creation) и передаёт серверному процессу web пару `IGDB_CLIENT_ID` и `IGDB_CLIENT_SECRET`. Флаги `GAMES_MODULE_ENABLED` и `NEXT_PUBLIC_GAMES_MODULE_ENABLED` должны совпадать при сборке и запуске. Пользователю нужен только профиль AniSync. В отсутствие общей пары прежние персональные подключения остаются работоспособными. Общие реквизиты приоритетны.

- `GET /api/user/igdb` показывает доступность. `PUT` с `{"useServerCredentials":true}` проверяет доступ и включает раздел у владельца сессии. `DELETE` выключает раздел, удаляет прежние персональные ключи этого профиля и сохраняет библиотеку и оценки. Токен сервера остаётся доступен остальным.
- `GET /api/games` и `GET /api/games/[igdbId]` используют общий кеш метаданных. У каждого запроса своя выборка `libraryEntry`. Поле `community` содержит среднее до десятых по шкале 1–10 и число оценок или `null`. Учитываются ранее выставленные оценки и оценки отключённых профилей, пока запись существует. Удаление записи и сброс балла исключают голос. Имена, заметки и статусы в агрегат не входят. Ответы с личной частью нельзя помещать в общий HTTP-кеш.
- `GET /api/games/library?status=favorites` фильтрует личное избранное. `PUT /api/games/library/[igdbId]` принимает `favorite` независимо от статуса. Отсутствие поля сохраняет текущий выбор. Сортировка страниц завершается уникальным ID.
- Реплики должны использовать один Redis и префикс. Слот IGDB резервируется по отпечатку Client ID с ограниченным сроком жизни. При отсутствии Redis ограничения локальны. Ошибка резервирования в настроенном Redis прерывает запрос.

### Смена ключа прежних персональных подключений

В защищённом окружении с резервной копией задайте новый `IGDB_ENCRYPTION_KEY` и старый `IGDB_ENCRYPTION_KEY_PREVIOUS`. Если ранее применялся JWT, оставьте действующим прежний ключ JWT на время перехода. После перевода всех реплик на новый ключ из `apps/web` запустите `pnpm exec tsx scripts/rotate-igdb.ts` для проверки. Затем повторите с `--apply` и снова без параметра. Удалять прежний ключ из окружения можно после успешной проверки с `pending = 0`. При прерывании сохраните оба ключа и повторите проверку. Для старых резервных копий сохраните ключи в защищённом хранилище.
