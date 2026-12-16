# Деплой AniSync в Coolify

> **Версия:** 7.2  
> **Дата:** 2026-07-24  
> **Связанные документы:** [PLATFORM_ARCHITECTURE.md](PLATFORM_ARCHITECTURE.md), [ENV_INVENTORY.md](ENV_INVENTORY.md), [`.env.example`](../.env.example)

Целевой прод-деплой — **Coolify** + ресурс типа **Docker Compose** ([`docker-compose.yml`](../docker-compose.yml)).

Секреты — в **Environment Variables** Coolify.  
PostgreSQL и Redis — **отдельные** Coolify Database resources. В compose только приложение; подключение через `DATABASE_URL` и `REDIS_URL`. Переменные `POSTGRES_*` **не нужны**.

---

## 1. Что поднимает compose

| Сервис | Роль |
|--------|------|
| `web` | Next.js UI + API, **миграции при старте** (общий image `anisync-runtime:local`) |
| `worker` | BullMQ consumers (тот же image `anisync-runtime:local`) |
| `scheduler` | Repeatable jobs (тот же image `anisync-runtime:local`) |

Все три сервиса используют общий якорь `x-anisync-image` с единым именем `image: anisync-runtime:local` и спецификацией `build: *anisync-build`.  
Секция `build` необходима каждому сервису, так как при деплое Coolify запускает команду `docker compose pull --ignore-buildable`. Сервисы без блока `build` Docker Compose трактует как внешние образы и пытается стянуть их с Docker Hub (`pull access denied for anisync-runtime`). Благодаря общему тегу и BuildKit образ компилируется ровно один раз и мгновенно переиспользуется всеми контейнерами стека.

Postgres и Redis **не** входят в compose — Coolify Database + **Connect To Predefined Network**.  
В env только полные строки `DATABASE_URL` и `REDIS_URL` (internal hostname из карточки ресурса).

### Миграции БД (автоматически)

При каждом старте контейнера `web` entrypoint (`apps/web/docker/entrypoint.sh`) запускает `src/lib/db/migrate.ts`, если `RUN_MIGRATIONS` не выставлен в `false` (в compose для `web` по умолчанию `true`; у `worker`/`scheduler` — `false`).

Новые файлы в `apps/web/drizzle/` (например `0007_secondary_service.sql`) применяются **сами при деплое** — отдельный ручной `db:migrate` на проде не нужен. В логах `web` ищите `Running database migrations...` / `Database migrations completed`.

---

## 2. Создание ресурса

1. Coolify → **+ New** → **Docker Compose**.
2. Git-репозиторий AniSync, compose file: `docker-compose.yml`.
3. Environment Variables (§3).
4. Домен на сервис **`web`**, порт `3000`, HTTPS.

---

## 3. Environment Variables

Шаблон: [`.env.example`](../.env.example).

### Обязательные

| Ключ | Пример |
|------|--------|
| `APP_BASE_URL` | `https://anisync.ru` |
| `NEXT_PUBLIC_BASE_URL` | `https://anisync.ru` (**build-time** в Coolify) |
| `DATABASE_URL` | полная строка `postgresql://…` или `postgres://…` |
| `REDIS_URL` | полная строка Coolify Redis (internal) — **обязателен** |
| `JWT_SECRET` | ≥ 16 символов |
| `CRON_SECRET` | ≥ 16 символов |
| `INTERNAL_SERVICE_SECRET` | ≥ 16 символов |

### Redis / Postgres

1. Создайте Coolify **Database** (PostgreSQL + Redis) или используйте существующие.
2. В ресурсе Compose включите **Connect To Predefined Network** (общая сеть с Database).
3. В Environment Variables вставьте **internal** connection strings из карточек Database.
4. `REDIS_URL` **не оставляйте пустым** — entrypoint упадёт с ошибкой.
5. `POSTGRES_*` не нужны.

### Интеграции (по модулям)

`TMDB_API_KEY`, `PROWLARR_*`, `TELEGRAM_*`, `SHIKIMORI_*` / `MYANIMELIST_*` / `ANILIST_*` — см. [ENV_INVENTORY.md](ENV_INVENTORY.md).

### Bootstrap admin (один раз)

`BOOTSTRAP_ADMIN_USERNAME` / `_EMAIL` / `_PASSWORD` — затем:

```bash
node --import tsx scripts/seed-bootstrap-admin.ts
```

(в Terminal сервиса `web`).

---

## 4. DATABASE_URL

1. Создайте PostgreSQL 18 в Coolify (**Database**) или используйте уже существующий.
2. Скопируйте connection string в `DATABASE_URL`.
3. Если БД — Coolify Database на том же сервере: используйте **internal** URL (hostname из карточки БД), чтобы `web`/`worker` резолвили хост из Docker-сети.
4. Публичный IP/порт — только если БД реально доступна с хоста compose снаружи.
5. Если в URL порт **`6432`** (PgBouncer / pooler): в коде уже `prepare: false`. Не включайте prepared statements вручную. Предпочтителен **session** mode или прямой `:5432`, если pooler в transaction mode нестабилен.

`POSTGRES_*` задавать не нужно — всё внутри одной строки.

---

## 5. Первый деплой

1. Заполните env (§3), особенно `DATABASE_URL` и `REDIS_URL`.
2. **Deploy** (rebuild образа).
3. Проверьте `https://<domain>/api/health` и `/api/health/ready`.
4. Bootstrap admin (§3).

### Health checks (Coolify / Traefik)

В `docker-compose.yml` заданы Docker health checks для всех сервисов:

| Сервис | Проверка | Назначение |
|--------|----------|------------|
| `web` | `node -e` → `GET /api/health` | Traefik маршрутизирует трафик только на healthy `web` |
| `worker` | TCP к Redis из `REDIS_URL` | процесс жив + Redis доступен |
| `scheduler` | TCP к Redis из `REDIS_URL` | repeatable jobs + Redis |

**В Coolify UI** для Compose-ресурса **не дублируйте** health check в настройках сервиса — достаточно блока `healthcheck` в compose (при конфликте приоритет у Dockerfile/compose).

- Liveness (`/api/health`) — быстрый, без БД; используется в health check контейнера `web`.
- Readiness (`/api/health/ready`) — DB + Redis; для ручной диагностики, не для Docker health check (иначе Traefik снимет маршрут при кратковременных сбоях БД).

Если статус **Running (unknown)** — redeploy после обновления compose; если **unhealthy** — логи `web` (миграции/env) и `docker inspect` → `Health`. `depends_on` не ждёт healthy — стек поднимется, Traefik всё равно смотрит health у `web`.

### Почему не удаляются старые образы

Деплой **не** чистит disk сам по себе. Coolify **намеренно** оставляет предыдущие application images для Rollback.

- Теги вида `{uuid}_web:{commit}` / `{uuid}_worker:{commit}` накапливаются после каждого build.
- Cleanup — отдельная задача сервера (**Servers → Docker Cleanup**), не шаг Redeploy.
- Чтобы чистить агрессивнее: включите **Force Docker Cleanup** и при необходимости **Disable Application Image Retention** (или снизьте число образов в Rollback).
- Разовый ручной сброс на сервере: `docker image prune -af` (удалит все неиспользуемые образы; rollback по старым тегам станет недоступен).
- Раньше AniSync билдил один Dockerfile без указания image (`web`/`worker`/`scheduler`) → 3 разных тега и ×3 мусора за деплой; сейчас общий `image: anisync-runtime:local` со спецификацией `build` у всех сервисов.

---

## 6. Частые ошибки

### Image anisync-runtime:local Error pull access denied

Симптом: при деплое шаг `docker compose ... pull --ignore-buildable` падает с:
`pull access denied for anisync-runtime, repository does not exist or may require 'docker login'`
- **Причина:** у сервисов `worker` или `scheduler` отсутствовала секция `build:`. Флаг `--ignore-buildable` пропускает только сервисы с явным блоком `build:`; сервисы без `build` Docker Compose считает внешними и пытается скачать из Docker Hub.
- **Решение:** в `docker-compose.yml` секция `build` подключена ко всем сервисам через общий якорь `x-anisync-build`.

### Restart loop / Exited (10x restarts)

1. В Coolify откройте **Logs** у конкретного сервиса (`web` / `worker` / `scheduler`) — там будет точная ошибка.
2. Частые причины:
   - **`REDIS_URL is required`** — не задан или пустой; нужен internal URL Coolify Redis + predefined network.
   - **`DATABASE_URL` / migration failed** — БД недоступна; проверьте Connect To Predefined Network и internal URL.
   - **`JWT_SECRET`** короче 16 символов или пустой.
3. После правок env — Redeploy (для кода с новым entrypoint нужен rebuild образа).

### Readiness 503 / не подключается к БД

- `DATABASE_URL` недоступен из контейнера (internal hostname другой сети, firewall, неверный пароль).
- Проверьте логи `web` на старте миграций.

### Build: старый домен в UI

`NEXT_PUBLIC_BASE_URL` не помечен build-time → Redeploy **with build**.

### OAuth redirect mismatch

`APP_BASE_URL` = публичный `https://` домен.

### Prowlarr

`PROWLARR_URL` должен открываться из контейнера `worker`.

---

## 7. Откат, бэкапы и восстановление (DR)

- **Приложение:** откат на предыдущий commit/образ в Coolify.
- **Redis:** используется только для очередей BullMQ и кеша, не является источником истины (при пересоздании очереди и кеш прогреваются автоматически).
- **PostgreSQL (источник истины):**
  - **Целевые показатели:** RPO ≤ 24 ч (ежедневный автоматический бэкап Coolify Database + ручной снимок перед крупными изменениями), RTO ≤ 30 мин.
  - **Хранение и доступ:** хранить зашифрованные дампы во внешнем S3-совместимом хранилище (Coolify Scheduled Backups → S3) с ограниченным доступом, ротация минимум 14 дней.
  - **Ручной дамп перед релизом:**
    ```bash
    pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges -f "anisync-$(date +%Y%m%d-%H%M).dump"
    ```
  - **Восстановление в пустую/новую БД:**
    ```bash
    pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$TARGET_DATABASE_URL" anisync-YYYYMMDD-HHMM.dump
    ```
  - **Проверка после восстановления:**
    1. Запустить `pnpm --filter @anisync/web db:migrate` (должно завершиться без ошибок).
    2. Проверить количество строк в ключевых таблицах (`users`, `user_library_entries`, `release_watchlist_entries`, `torrent_watchlist`).
    3. Проверить `GET /api/health/ready` (`database: "ok"`, `redis: "ok"`).
  - **Регулярный DR-тест:** не реже раза в квартал разворачивать последний дамп в изолированную тестовую БД PostgreSQL 18 и сверять контрольные суммы.

---

*При изменении топологии — [PLATFORM_ARCHITECTURE.md](PLATFORM_ARCHITECTURE.md) и [CHANGELOG.md](CHANGELOG.md).*
