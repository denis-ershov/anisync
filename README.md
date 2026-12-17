<p align="center">
  <img src="apps/web/public/logo.svg" width="110" height="110" alt="AniSync Logo"/>
</p>

<h1 align="center">AniSync</h1>

<p align="center">
  <strong>Единый self-hosted центр управления вашей медиатекой.</strong><br/>
  Аниме, сезоны, фильмы, сериалы, игры (IGDB + Steam) и умный мониторинг торрентов с нативными уведомлениями в Telegram — в одном месте.
</p>

<p align="center">
  <a href="https://anisync.ru">
    <img src="https://img.shields.io/badge/Live_Instance-anisync.ru-6366f1?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Live Instance" />
  </a>
</p>

<p align="center">
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js_15-000000?style=flat-square&logo=nextdotjs&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React_19-149ECA?style=flat-square&logo=react&logoColor=white" />
  <img alt="TypeScript 5" src="https://img.shields.io/badge/TypeScript_5-3178C6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" />
  <img alt="Redis / BullMQ" src="https://img.shields.io/badge/Redis_/_BullMQ-DC382D?style=flat-square&logo=redis&logoColor=white" />
  <img alt="IGDB & Steam" src="https://img.shields.io/badge/IGDB_&_Steam-9146FF?style=flat-square&logo=twitch&logoColor=white" />
  <img alt="Telegram Bot API 10.5" src="https://img.shields.io/badge/Telegram_Rich_Messages-26A5E4?style=flat-square&logo=telegram&logoColor=white" />
  <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-22c55e?style=flat-square" />
</p>

---

## О проекте

**AniSync** решает проблему «сотни открытых вкладок». Это быстрый адаптивный PWA-сервис для личного или семейного self-hosted запуска, который объединяет в едином интерфейсе:

- расписание выхода серий аниме, сериалов, фильмов и игровых релизов на неделю;
- двустороннюю синхронизацию списков аниме и сезонный каталог с историей франшиз;
- каталог фильмов и сериалов (TMDB) с посезонным и посерийным трекером;
- игровой каталог, календарь релизов месяца и личную библиотеку игр (IGDB + Steam);
- автоматический мониторинг торрент-раздач (Prowlarr) с доставкой в Telegram.

### Ключевые возможности

- **Единая дизайн-система (Nocturnal Indigo):** режимы отображения (`Кадры`, `Постеры`, `Список`, календарные режимы), тёмная и светлая темы, выбор шрифта интерфейса (Manrope, Inter, Sofia Sans, Plus Jakarta Sans, Rubik), полная адаптивность от 320 px до 4K.
- **URL-состояние каталогов:** поиск, фильтры, сортировка, вид карточек, выбранный месяц и пагинация синхронизируются с query-параметрами URL.
- **Чистая мультиязычность (RU / EN):** cookie-based локализация без префиксов `/ru` и `/en` в URL.
- **Объединённый профиль:** загрузка собственного аватара, общая статистика по аниме и играм, единая коллекция всех медиа с унифицированными статусами (`В процессе`, `В планах`, `Завершено`, `На паузе`, `Брошено`).
- **Полноценный PWA:** устанавливается на смартфон или ПК (Serwist).
- **Фоновые очереди:** синхронизация списков, обновление метаданных и сканирование трекеров вынесены в отдельные процессы `worker` и `scheduler`.
- **Внешний Read-Only API (`/api/v1/external/*`):** персональные API-ключи с областями доступа для виджетов, скриптов и Home Assistant.

---

## Модули и разделы

| Раздел | Маршрут | Возможности | Интеграции |
| :--- | :--- | :--- | :--- |
| **Моя неделя** | `/` | Единый 7-дневный календарь выхода серий аниме, сериалов, цифровых релизов фильмов и игр из вашего списка + блок «Продолжить просмотр» (включая игры в статусе «Играю»). | Shikimori · MAL · AniList · TMDB · IGDB |
| **Аниме** | `/anime` | Двусторонняя синхронизация списков, отображение реально вышедших серий, семантические цветовые прогресс-бары, быстрая отметка эпизодов. | Shikimori · MyAnimeList · AniList |
| **Сезоны** | `/seasons` | Каталог текущего и будущих сезонов со сбором из всех подключённых источников, дедупликацией и бейджами статусов/оценок предыдущих сезонов. | Shikimori · MyAnimeList · AniList |
| **Релизы** | `/releases/*` | Каталог и глобальный поиск TMDB, Watchlist со статусами (`Смотрю`, `В планах`, `Просмотрено`, `Отложено`, `Брошено`), посезонный и посерийный трекер сериалов. | TMDB · Trakt · Watchmode |
| **Игры** | `/games/catalog`, `/games/releases`, `/games/library` | Каталог IGDB с подборкой «В центре внимания», **календарь релизов месяца** с 6 режимами отображения, личная библиотека (статусы, избранное, платформы, оценки, наигранные часы, заметки) и общие оценки AniSync. | IGDB (Twitch) · Steam |
| **Торренты** | `/torrents` | Умный мониторинг раздач с фильтрацией CAM/TS, качества и озвучек, закрепление релиза в БД, выборочное автообновление метаданных. | Prowlarr · TMDB · Telegram |
| **Профиль и настройки** | `/profile`, `/settings/*` | Аватар пользователя, статистика по аниме и играм, объединённая коллекция, API-ключи, управление интеграциями, темы/шрифты и конструктор уведомлений Telegram. | PostgreSQL · Telegram Bot API 10.5 |

---

## Модуль «Игры» (IGDB + Steam)

Модуль поддерживает одно общее серверное приложение Twitch/IGDB (включается переключателем в `/settings/integrations`) и сохраняет персональную библиотеку даже при временном отключении интеграции.

- **Каталог (`/games/catalog`):** свежий блок «В центре внимания» (высокооценённые релизы последних 2–3 месяцев), сортировка по умолчанию «Популярные новинки», чистые широкоформатные арты (`artworks`) без логотипов.
- **Календарь релизов (`/games/releases`):** значимые релизы выбранного месяца + крупные порты на новые платформы + гарантированное отображение игр из вашей библиотеки. Единый переключатель с иконками объединяет **6 режимов**:
  - **Мозаичный календарь** — динамические колонки месяца с угловыми датами и схлопыванием пустых дней и недель;
  - **Бенто-недели** *(по умолчанию)* — независимые по ширине недели, мини-карта дат и раскрываемая витрина плотных дней прямо под неделей;
  - **Постерные недели** — редакционная витрина с широким флагманом дня и сеткой без пустот;
  - **Кадры (`16:9`)**, **Постеры (`2:3`)** и **Список** — классические виды AniSync с сортировкой по дате, рейтингу IGDB или вашему списку.
- **Карточка игры:** русские описания (Steam), локализованные справочники IGDB (жанры, режимы, перспективы, движки, регионы), скриншоты с лайтбоксом, трейлеры, время прохождения (IGDB), системные требования ПК и достижения (Steam), дополнения и похожие игры.

---

## Нативные уведомления Telegram (NightWatcher)

Модуль торрентов использует нативные **Telegram Bot API 10.5 Rich Messages** (`sendRichMessage`) без рендера картинок — единственное изображение в сообщении это оригинальный широкий backdrop TMDB (или постер):

- **3 варианта оформления:**
  - **A · Cinematic** — обложка с подписью события, крупный заголовок, таблица характеристик и цветная шкала прогресса.
  - **B · Editorial** — акцент на типографике, разделителях и таблицах с границами.
  - **C · Dense** — компактная сводка с числовым прогрессом для высокого потока уведомлений.
- **4 стиля шкалы прогресса серий:** цветная (`🟦🟩⬜`), минималистичная (`▰▰▱`), типографическая (`━━┄`) и числовая таблица (автоматически для длинных сезонов > 12 серий).
- **Безопасные ссылки скачивания:** вместо раскрытия API-ключа Prowlarr генерируются временные зашифрованные ссылки `/api/torrents/dl/[token]`.
- **Живой предпросмотр в `/settings/notifications`:** рендерится напрямую из того же `sendRichMessage` JSON на реальных записях из мониторинга + TMDB (или на демо-сценариях), с переключением темы Telegram, мобильного режима, просмотром JSON и тестовой отправкой.

---

## Архитектура

Проект построен как **Modular Monolith** на единой БД PostgreSQL, общей авторизации, центре уведомлений и очередях BullMQ:

```mermaid
flowchart LR
    U([Пользователь]) <-->|UI & API| W[Next.js Web]
    W <--> PG[(PostgreSQL)]
    W <--> R[(Redis)]

    subgraph Background Services
        S[Scheduler] -->|Cron-задачи| R
        WK[Worker] <-->|Очереди BullMQ| R
        WK <--> PG
    end

    W <-->|Каталоги & Детали| LIVE[IGDB / Steam / TMDB]
    WK <-->|Синхронизация & Поиск| API[Shikimori / MAL / AniList / TMDB / Prowlarr / Telegram]
```

### Процессы
1. **`web`** — Next.js 15 App Router (UI + API routes). При старте автоматически применяет Drizzle-миграции (`RUN_MIGRATIONS=true`).
2. **`scheduler`** — периодически ставит задачи в очереди (обновление расписания, метаданных, сканирование торрентов, очистка истории).
3. **`worker`** — выполняет фоновые задачи BullMQ (синхронизация библиотек, поиск и обновление раздач, отправка уведомлений).

---

## Безопасность

- **Регистрация закрыта по умолчанию (`REGISTRATION_OPEN=false`)** — подходит для приватных self-hosted инстансов; первый администратор создаётся через `pnpm admin:bootstrap`.
- **Сессии и API-ключи:** хранятся в БД в виде SHA-256 хешей; при смене пароля все активные сессии отзываются в одной транзакции.
- **Шифрование секретов:** персональные ключи интеграций шифруются AES-256-GCM с привязкой к пользователю (AAD) и поддержкой плановой ротации через `IGDB_ENCRYPTION_KEY_PREVIOUS`.
- **Аватары профиля:** серверная проверка magic bytes (разрешены только PNG, JPEG, WebP ≤ 256 КиБ, SVG/HTML отклоняются), раздача с `X-Content-Type-Options: nosniff`.
- **PostgreSQL TLS:** корректная проверка CA и имени хоста для режимов `verify-ca` и `verify-full`.

---

## Технологический стек

- **Frontend & Backend:** Next.js 15 (App Router), React 19, TypeScript 5
- **State & i18n:** TanStack Query v5, `next-intl` (cookie-based RU/EN)
- **UI & Styling:** Tailwind CSS, Radix UI / shadcn/ui, Lucide Icons
- **Database & ORM:** PostgreSQL 16+, Drizzle ORM
- **Queues & Cache:** Redis, BullMQ
- **PWA:** Serwist
- **Deployment:** Docker Compose (`web`, `worker`, `scheduler`), Coolify-ready

---

## Быстрый старт

### Требования
- Node.js 20+ и `pnpm` 9+
- PostgreSQL 16+ и Redis 7+

### Локальная разработка
```bash
pnpm install
cp .env.example .env
# Заполните DATABASE_URL, REDIS_URL, JWT_SECRET и нужные ключи интеграций
pnpm db:migrate
pnpm dev
```

Для фоновых задач в отдельных терминалах:
```bash
pnpm worker
pnpm scheduler
```

Создание первого администратора (если `REGISTRATION_OPEN=false`):
```bash
pnpm admin:bootstrap
```

### Основные переменные окружения

Полный шаблон находится в [`.env.example`](.env.example), подробная опись — в [`docs/ENV_INVENTORY.md`](docs/ENV_INVENTORY.md).

| Группа | Переменные | Назначение |
| :--- | :--- | :--- |
| **База и кеш** | `DATABASE_URL`, `REDIS_URL`, `BULLMQ_PREFIX` | Подключение к PostgreSQL и Redis |
| **Безопасность** | `JWT_SECRET`, `CRON_SECRET`, `INTERNAL_SERVICE_SECRET`, `IGDB_ENCRYPTION_KEY` | Сессии, внутренние задачи, шифрование ключей |
| **Модули и доступ** | `RELEASES_MODULE_ENABLED`, `TORRENTS_MODULE_ENABLED`, `GAMES_MODULE_ENABLED`, `REGISTRATION_OPEN` (+ `NEXT_PUBLIC_*`) | Включение модулей и управление регистрацией |
| **Аниме** | `SHIKIMORI_*`, `MYANIMELIST_*`, `ANILIST_*` | OAuth-интеграции аниме-трекеров |
| **Фильмы и сериалы** | `TMDB_API_KEY`, `TRAKT_CLIENT_ID`, `WATCHMODE_API_KEY` | Каталог, даты цифровых релизов и бэкдропы |
| **Игры** | `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` | Общий каталог IGDB (Twitch Developer App) |
| **Торренты и Telegram** | `PROWLARR_URL`, `PROWLARR_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Мониторинг раздач и Rich-уведомления |

### Проверки качества
```bash
pnpm test
pnpm lint
pnpm typecheck
pnpm build
```

### Docker Compose
```bash
docker compose up -d --build
```

---

## Документация

- [docs/CHANGELOG.md](docs/CHANGELOG.md) — журнал изменений
- [docs/PLATFORM_ARCHITECTURE.md](docs/PLATFORM_ARCHITECTURE.md) — архитектура платформы
- [docs/API_ARCHITECTURE.md](docs/API_ARCHITECTURE.md) — архитектура API и [OpenAPI внешнего API](docs/openapi/external-v1.yaml)
- [docs/DB_ARCHITECTURE.md](docs/DB_ARCHITECTURE.md) — схема БД и миграции
- [docs/ENV_INVENTORY.md](docs/ENV_INVENTORY.md) — полный справочник переменных окружения
- [docs/COOLIFY_DEPLOY.md](docs/COOLIFY_DEPLOY.md) — развёртывание в Coolify
- [docs/modules/TORRENTS_ARCHITECTURE.md](docs/modules/TORRENTS_ARCHITECTURE.md) — архитектура модуля торрентов и Telegram

---

## Лицензия

Распространяется под лицензией **MIT**. © 2025–2026 [Denis Ershov](LICENSE)
