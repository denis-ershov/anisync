# Архитектура базы данных AniSync Platform

> **Версия:** 1.1  
> **Дата:** 2026-11-26  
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
| Releases (фаза 2+) | `release_watchlist_entries` | Watchlist фильмов/сериалов (TMDB) |
| Torrents (фаза 3–4) | `torrent_watchlist`, `torrent_releases`, `torrent_notification_log` | Целевые таблицы cutover NW (`0006`); runtime watcher пока на NW PG |

---

## Identity

### `users`

- `role`: `user` | `admin` — RBAC для админ-функций и cutover.
- `display_name`: отображаемое имя (опционально).
- `username`, `email`, `password_hash`, `bio` — существующие поля.

### `user_sessions`

- Cookie `auth-token` → `session_token` (SHA-256 hash).
- `expires_at` — TTL сессии; cleanup через `maintenance.cleanup` / `runRetentionCleanup()`.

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

Фоновая очистка (`src/lib/maintenance/retention.ts`), очередь `maintenance.cleanup`:

| Сущность | Политика (env) | По умолчанию |
|----------|----------------|--------------|
| `user_sessions` | expired `expires_at` | немедленно |
| `sync_jobs` | completed старше N дней | `RETENTION_SYNC_JOBS_DAYS=180` |
| `sync_job_attempts` | старше N дней | `RETENTION_SYNC_JOB_ATTEMPTS_DAYS=90` |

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
