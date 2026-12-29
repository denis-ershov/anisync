# Inventory переменных окружения

> **Версия:** 2.0  
> **Дата:** 2026-12-29  
> **Статус:** актуально для production (Coolify / Docker Compose); секреты не включать

---

## Основные переменные AniSync

| Переменная | Обязательна | Назначение |
|------------|:-----------:|------------|
| `APP_BASE_URL` | да | Server-side публичный URL (OAuth callbacks, ссылки обложек Telegram) |
| `NEXT_PUBLIC_BASE_URL` | да | Client-visible публичный URL |
| `DATABASE_URL` | да | PostgreSQL — полная строка подключения (`postgresql://…`) |
| `REDIS_URL` | prod | Redis — кеш и очереди BullMQ |
| `BULLMQ_PREFIX` | нет | Префикс ключей BullMQ (по умолчанию `anisync`) |
| `JWT_SECRET` | да | Подпись сессий (минимум 16 символов) |
| `CRON_SECRET` | prod | Авторизация внутренних cron-маршрутов |
| `INTERNAL_SERVICE_SECRET` | опционально | Внутренние сервисные маршруты |
| `IGDB_ENCRYPTION_KEY` | для Games | Ключ шифрования AES-256-GCM персональных ключей IGDB (≥ 16 символов) |
| `IGDB_ENCRYPTION_KEY_PREVIOUS` | опционально | Предыдущий ключ при плановой ротации `IGDB_ENCRYPTION_KEY` |
| `RUN_MIGRATIONS` | Docker | Применение Drizzle-миграций при старте `web` (по умолчанию `true`) |
| `ANISYNC_PROCESS` | нет | Тип процесса: `web` / `worker` / `scheduler` |
| `MEDIA_CACHE_DIR` | нет | Директория локального WebP-кеша медиа (в Docker: `/data/media-cache`) |
| `MEDIA_CACHE_MAX_BYTES` | нет | Лимит дискового WebP-кеша в байтах (по умолчанию `1073741824` — 1 ГБ) |
| `LOG_LEVEL` | нет | Уровень логирования Pino (`info`, `warn`, `debug`, …) |
| `DEBUG` / `DEBUG_MODULES` / `DEBUG_SQL` / `DEBUG_EXTERNAL_API` | нет | Отладочные флаги логирования |
| `SENTRY_DSN` | нет | Отправка ошибок в Sentry |

---

## Модули и доступ

| Переменная | Обязательна | Назначение |
|------------|:-----------:|------------|
| `RELEASES_MODULE_ENABLED` / `NEXT_PUBLIC_RELEASES_MODULE_ENABLED` | нет | Включение модуля релизов (по умолчанию `true`) |
| `TORRENTS_MODULE_ENABLED` / `NEXT_PUBLIC_TORRENTS_MODULE_ENABLED` | нет | Включение модуля торрентов (по умолчанию `true`) |
| `GAMES_MODULE_ENABLED` / `NEXT_PUBLIC_GAMES_MODULE_ENABLED` | нет | Включение модуля игр (по умолчанию `true`) |
| `REGISTRATION_OPEN` / `NEXT_PUBLIC_REGISTRATION_OPEN` | нет | Открыта ли регистрация новых пользователей (по умолчанию `false`) |
| `MAINTENANCE_MODE` | нет | Режим обслуживания (по умолчанию `false`) |

---

## Внешние интеграции

| Группа | Переменные | Назначение |
|--------|------------|------------|
| **Аниме-трекеры** | `SHIKIMORI_BASE_URL`, `SHIKIMORI_CLIENT_ID`, `SHIKIMORI_CLIENT_SECRET`, `MYANIMELIST_CLIENT_ID`, `MYANIMELIST_CLIENT_SECRET`, `ANILIST_CLIENT_ID`, `ANILIST_CLIENT_SECRET` | OAuth и синхронизация списков аниме |
| **Фильмы и сериалы** | `TMDB_API_KEY`, `FANART_TV_API_KEY`, `TRAKT_CLIENT_ID` | Каталог, даты цифровых релизов, чистые backdrops и RU/EN/JA логотипы |
| **Игры** | `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | Общий каталог IGDB (Twitch Developer App) |
| **Торрент-индексатор (приоритет)** | `TWS_URL`, `TWS_PUBLIC_URL`, `TWS_API_KEY` | OpenStream TWS — легковесный Rust-шлюз к трекерам |
| **Торрент-индексатор (fallback)** | `PROWLARR_URL`, `PROWLARR_PUBLIC_URL`, `PROWLARR_API_KEY` | Обратная совместимость с Prowlarr |
| **Telegram** | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Отправка нативных Rich Messages (Bot API 10.5) |

---

*При добавлении новых переменных окружения необходимо обновить `.env.example`, `docker-compose.yml`, `apps/web/src/lib/config.ts` и этот документ.*
