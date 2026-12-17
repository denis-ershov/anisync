# Архитектура базы данных AniSync Platform

> **Версия:** 1.2  
> **Дата:** 2026-12-16  
> **СУБД:** PostgreSQL 18 (Coolify resource `anisync-postgres`)

---

## Обзор

AniSync использует **Drizzle ORM** и additive-миграции в `apps/web/drizzle/`. Схема описана в `src/lib/db/schema.ts`.

**Деплой:** миграции применяются автоматически при старте сервиса `web` (`entrypoint.sh` → `migrate.ts`, `RUN_MIGRATIONS=true` по умолчанию). Ручной шаг после Coolify deploy не требуется.

Платформа разделена на bounded contexts:

| Контекст | Основные таблицы | Назначение |
|----------|------------------|------------|
| Identity | `users`, `user_sessions`, `user_settings`, `user_api_keys` | Аутентификация, роли, настройки модулей, персональные API-ключи |
| Anime | `anime_catalog`, `anime_service_ids`, `user_library_entries`, `sync_jobs` | Библиотека аниме и синхронизация провайдеров |
| Cross-media IDs | `media_external_ids` | Связь TMDB / IMDB / MAL / AniList / Shikimori |
| Notifications | `notifications` | Единый hub уведомлений по модулям |
| Releases (фаза 2+) | `release_watchlist_entries` | Watchlist фильмов/сериалов (TMDB), прогресс просмотра сезонов/серий |
| Games (IGDB) | `user_game_settings`, `game_library_entries` | Общее приложение IGDB и личный переключатель, прежние персональные ключи AES-256-GCM, библиотека (`0017`), независимое избранное и индекс оценок (`0018`) |
| Torrents | `torrent_watchlist`, `torrent_releases`, `torrent_notification_log` | Локальный мониторинг раздач (Prowlarr + TMDB + Telegram Rich Messages) в основном PostgreSQL AniSync |

---

## Identity

### `users`

- `role`: `user` | `admin` — RBAC для админ-функций и cutover.
- `display_name`: отображаемое имя (опционально).
- `username`, `email`, `password_hash`, `bio` — существующие поля.
- `avatar_data`, `avatar_mime`, `avatar_updated_at` — сжатый аватар пользователя (PNG/JPEG/WebP ≤ 256 КиБ, base64, миграция `drizzle/0019_user_avatar.sql`), хранится в PostgreSQL чтобы переживать пересборки контейнера.

### `user_sessions`

- Cookie `auth-token` → в БД хранится `sha256:<hex>` (с обратной совместимостью dual-read для ранее выданных сессий).
- `expires_at` — TTL сессии; cleanup через `maintenance.cleanup` / `runRetentionCleanup()`.
- Смена пароля (`UserService.changePassword`) обновляет `password_hash` и удаляет все сессии пользователя в единой транзакции.

### `user_api_keys`

- Персональные read-only ключи для внешнего API `/api/v1/external/*`.
- `key_hash` (unique SHA-256) и `key_prefix` (первые 16 символов `as_live_...`); сырой ключ в БД не хранится.
- `scopes`: JSONB-массив (`['read:anime', 'read:releases']`).
- `expires_at`, `last_used_at`, `revoked_at` — срок действия, аудит использования и мягкий отзыв.
- **Миграция:** `drizzle/0012_user_api_keys.sql`.

### `user_settings`

- `enabled_modules`: JSONB-массив `['anime', 'releases', 'torrents']`.
- `notification_preferences`: JSONB `{ inApp, telegram, email, telegramChatId }`.
- `theme`, `language`, `primary_service` — UI и дефолтный провайдер.

---

## Notifications hub

### `notifications`

Расширена для мультимодульной платформы:

| Поле | Тип | Описание |
|------|-----|----------|
| `module` | enum | `anime` \| `releases` \| `torrents` \| `platform` |
| `channel` | enum | `in_app` \| `telegram` \| `email` |
| `payload` | JSONB | Произвольные метаданные (episode, tmdbId, magnet и т.д.) |

Сервис: `NotificationHubService` (`src/lib/services/notification-hub-service.ts`).

---

## Cross-media ID mapping

### `media_external_ids`

Единая таблица для связи внешних идентификаторов между модулями:

- `media_type`: `anime` \| `movie` \| `show`
- `tmdb_id`, `imdb_id`, `mal_id`, `anilist_id`, `shikimori_id`

Сервис: `MediaExternalIdsService` (`src/lib/services/media-external-ids-service.ts`).

Индексы: TMDB+type, unique MAL, IMDB.

**Миграция:** `drizzle/0003_platform_foundation.sql`

---

## Retention

Фоновая очистка (`src/lib/maintenance/retention.ts`), очередь `maintenance.cleanup`. Удаление выполняется батчами по 500 записей с общим лимитом времени 20 с (чтобы не блокировать таблицы и не раздувать память Node.js):

| Сущность | Политика (env) | По умолчанию |
|----------|----------------|--------------|
| `user_sessions` | expired `expires_at` | немедленно |
| `sync_jobs` | `completed` и `failed` старше N дней | `RETENTION_SYNC_JOBS_DAYS=180` |
| `sync_job_attempts` | старше N дней | `RETENTION_SYNC_JOB_ATTEMPTS_DAYS=90` |
| `notifications` | прочитанные старше N дней (или любые старше 2N дней) | `RETENTION_NOTIFICATIONS_DAYS=90` |
| `torrent_notification_log` | старше N дней | `RETENTION_TORRENT_LOGS_DAYS=90` |

## Индексы и пул соединений

- Миграция `drizzle/0016_audit_indexes.sql` удаляет дублирующие уникальные индексы (`users_username_idx`, `users_email_idx`, `user_api_keys_key_hash_idx`) и добавляет FK/горячие индексы (`user_library_entries_anime_idx`, `user_entry_changes_user_idx`, `user_lists_anime_idx`, `notifications_anime_idx`, `torrent_notification_log_user_idx`, `release_watchlist_tmdb_type_idx`, `torrent_watchlist_due_idx`).
- TLS-подключение управляется единым модулем `src/lib/db/ssl.ts` (`verify-ca` и `verify-full` проверяют сертификат, поддерживается кастомный CA через `DATABASE_SSL_CA` / `PGSSLROOTCERT` / `sslrootcert`).
- Размер пула и `statement_timeout` (для прямого `:5432`) настраиваются через `DATABASE_POOL_MAX` (по умолчанию 10) и `DATABASE_STATEMENT_TIMEOUT_MS` (по умолчанию 30000 мс).

---

## Поток данных (Foundation)

```mermaid
flowchart LR
  subgraph Web
    UI[PlatformShell / Nav]
    API[Next.js API routes]
  end
  subgraph Worker
    BullMQ[BullMQ workers]
    Retention[runRetentionCleanup]
  end
  PG[(PostgreSQL 18)]
  Redis[(Redis 7)]

  UI --> API
  API --> PG
  API --> Redis
  BullMQ --> PG
  BullMQ --> Retention
  Retention --> PG
```

---

## Ключевые решения

1. **Additive migrations only** — без breaking changes для существующих пользователей AniSync.
2. **`media_external_ids` отдельно от `anime_service_ids`** — последняя привязана к anime catalog; новая таблица — для кросс-модульного matching (аниме ↔ TMDB ↔ torrent).
3. **Notification hub** — одна таблица с `module`/`channel` вместо отдельных таблиц на модуль (NightWatcher `notifications_history` мигрирует сюда в фазе 3).
4. **Sessions** — AniSync `user_sessions` остаётся каноном; mapping с OnTrash `app_sessions` документируется при cutover.

---

## Связанные документы

- [PLATFORM_ARCHITECTURE.md](PLATFORM_ARCHITECTURE.md)
- [GREENFIELD.md](GREENFIELD.md)

## Изменения интерфейса и данных от 14 декабря 2026

Миграция `0014_release_progress.sql` добавляет в `release_watchlist_entries` два целочисленных поля. `watched_season` допускает NULL до первого сохранения, `watched_episodes` имеет начальное значение 0. Хранится последняя отметка пользователя для сериала. Обновление дат выхода не меняет отметку. Статус `on_hold` хранится в существующей текстовой колонке. Настройки событий используют существующий JSON уведомлений.
