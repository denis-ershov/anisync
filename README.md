<p align="center">
  <img src="apps/web/public/icons/icon-192.png" width="110" height="110" alt="AniSync Logo"/>
</p>

<h1 align="center">AniSync</h1>

<p align="center">
  <strong>Единый центр управления вашей медиатекой.</strong><br/>
  Аниме, сезоны, сериалы, фильмы и умный мониторинг торрентов с нативными уведомлениями в Telegram — в одном месте.
</p>

<p align="center">
  <a href="https://anisync.ru">
    <img src="https://img.shields.io/badge/Live_Demo-anisync.ru-6366f1?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Live Demo" />
  </a>
</p>

<p align="center">
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js_15-000000?style=flat-square&logo=nextdotjs&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React_19-149ECA?style=flat-square&logo=react&logoColor=white" />
  <img alt="TypeScript 5" src="https://img.shields.io/badge/TypeScript_5-3178C6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" />
  <img alt="Redis / BullMQ" src="https://img.shields.io/badge/Redis_/_BullMQ-DC382D?style=flat-square&logo=redis&logoColor=white" />
  <img alt="Telegram Bot API 10.5" src="https://img.shields.io/badge/Telegram_Rich_Messages-26A5E4?style=flat-square&logo=telegram&logoColor=white" />
  <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-22c55e?style=flat-square" />
</p>

---

## О проекте

**AniSync** решает проблему «сотни открытых вкладок». Это современный, быстрый и адаптивный PWA-сервис, который объединяет расписание выхода серий, трекинг аниме, сериалов и фильмов, каталог грядущих сезонов и автоматический поиск торрент-раздач с доставкой в Telegram.

### Ключевые возможности

- **Единая дизайн-система:** режимы отображения («Кадры», «Портреты», «Список»), тёмная и светлая темы, выбор шрифта интерфейса (Inter, Sofia Sans и др.), полная адаптивность от 320 px до 4K.
- **URL-состояние каталогов:** поиск, фильтры, сортировка, вид карточек и пагинация синхронизируются с query-параметрами URL — ссылками удобно делиться и обновлять страницу без потери контекста.
- **Чистая мультиязычность (RU / EN):** cookie-based локализация без префиксов `/ru` и `/en` в URL.
- **Полноценный PWA:** устанавливается на смартфон или ПК (Serwist), быстрая работа без блокировки интерфейса.
- **Фоновые очереди:** синхронизация списков, обновление метаданных и сканирование трекеров вынесены в отдельные процессы `worker` и `scheduler`.

---

## Модули и разделы

| Раздел | Маршрут | Возможности | Интеграции |
| :--- | :--- | :--- | :--- |
| **Моя неделя** | `/` | Единое расписание выхода серий аниме, сериалов и цифровых релизов фильмов + блок «Продолжить просмотр». | Shikimori · MAL · AniList · TMDB |
| **Аниме** | `/anime` | Двусторонняя синхронизация списков, отображение реально вышедших серий, семантические цветовые прогресс-бары. | Shikimori · MyAnimeList · AniList |
| **Сезоны** | `/seasons` | Каталог текущего и будущих сезонов со сбором из всех подключённых источников, дедупликацией и бейджами статусов/оценок прошлых сезонов. | Shikimori · MyAnimeList · AniList |
| **Релизы** | `/releases/*` | Каталог и глобальный поиск TMDB, Watchlist со статусами (`Смотрю`, `В планах`, `Просмотрено`, `Брошено`), посезонный и посерийный трекер сериалов. | TMDB |
| **Торренты** | `/torrents` | Умный мониторинг раздач с фильтрацией CAM/TS, качества и озвучек, закрепление релиза с обновлением в БД, выборочное обновление метаданных (постеры, рейтинги, жанры, описание, названия, год/хронометраж, сезоны/даты). | Prowlarr · TMDB · Telegram |
| **Настройки и профиль** | `/profile`, `/settings/*` | Статистика и коллекция, API-ключи, интеграции, внешний вид и конструктор уведомлений Telegram с живым предпросмотром. | PostgreSQL · Telegram Bot API 10.5 |

---

## Нативные уведомления Telegram (NightWatcher)

Модуль торрентов использует нативные **Telegram Bot API 10.5 Rich Messages** (`sendRichMessage`) без генерации картинок — единственное изображение в сообщении это оригинальный широкий backdrop TMDB (или постер):

- **3 варианта оформления:**
  - **A · Cinematic** — обложка с подписью события, крупный заголовок, таблица характеристик и цветная шкала прогресса.
  - **B · Editorial** — акцент на типографике, разделителях и таблицах с границами.
  - **C · Dense** — компактная сводка с числовым прогрессом для высокого потока уведомлений.
- **4 стиля шкалы прогресса серий:** цветная (`🟦🟩⬜`), минималистичная (`▰▰▱`), типографическая (`━━┄`) и числовая таблица (автоматически для длинных сезонов > 12 серий).
- **Безопасные ссылки скачивания:** вместо передачи API-ключа Prowlarr в Telegram генерируются временные зашифрованные ссылки `/api/torrents/dl/[token]`.
- **Живой предпросмотр в `/settings/notifications`:** рендерится напрямую из того же `sendRichMessage` JSON на реальных записях из вашего мониторинга + TMDB (или на 11 демо-сценариях), с переключением светлой/тёмной темы Telegram, узкого мобильного режима, просмотром JSON и тестовой отправкой.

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

    WK <-->|Синхронизация & Поиск| API[Shikimori / MAL / AniList / TMDB / Prowlarr / Telegram]
```

### Процессы
1. **`web`** — Next.js 15 App Router (UI + API routes).
2. **`scheduler`** — периодически ставит задачи в очереди (обновление расписания, метаданных, сканирование торрентов).
3. **`worker`** — выполняет фоновые задачи BullMQ (синхронизация библиотек, поиск и обновление раздач, отправка уведомлений).

---

## Технологический стек

- **Frontend & Backend:** Next.js 15 (App Router), React 19, TypeScript 5
- **State & i18n:** TanStack Query v5, `next-intl` (cookie-based RU/EN)
- **UI & Styling:** Tailwind CSS, Radix UI / shadcn/ui, Lucide Icons
- **Database & ORM:** PostgreSQL, Drizzle ORM
- **Queues & Cache:** Redis, BullMQ
- **PWA:** Serwist
- **Deployment:** Docker Compose (`web`, `worker`, `scheduler`)

---

## Быстрый старт

### Локальная разработка
```bash
pnpm install
cp .env.example .env
pnpm --filter @anisync/web db:migrate
pnpm dev
```

Для фоновых задач в отдельных терминалах:
```bash
pnpm --filter @anisync/web worker
pnpm --filter @anisync/web scheduler
```

### Проверки качества
```bash
pnpm test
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
- [docs/API_ARCHITECTURE.md](docs/API_ARCHITECTURE.md) — архитектура API
- [docs/DB_ARCHITECTURE.md](docs/DB_ARCHITECTURE.md) — схема БД и миграции
- [docs/modules/TORRENTS_ARCHITECTURE.md](docs/modules/TORRENTS_ARCHITECTURE.md) — архитектура модуля торрентов и Telegram

---

## Попробуйте сами

Рабочий инстанс доступен по адресу: **[anisync.ru](https://anisync.ru)**

## Лицензия

Распространяется под лицензией **MIT**. © 2025–2026 [Denis Ershov](/LICENSE)
