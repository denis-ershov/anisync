<p align="center">
  <img src="apps/web/public/logo.svg" width="112" height="112" alt="AniSync Logo"/>
</p>

<h1 align="center">AniSync</h1>

<p align="center">
  <strong>Единый self-hosted медиацентр для аниме, фильмов, сериалов, игр и умного мониторинга торрентов.</strong><br/>
  Расписание недели, двусторонняя синхронизация библиотек, локализованные обложки с логотипами и нативные уведомления в Telegram — в одном быстром PWA-приложении.
</p>

<p align="center">
  <a href="https://anisync.ru">
    <img src="https://img.shields.io/badge/Live-anisync.ru-6366f1?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Live Instance" />
  </a>
</p>

<p align="center">
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js_15-000000?style=flat-square&logo=nextdotjs&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React_19-149ECA?style=flat-square&logo=react&logoColor=white" />
  <img alt="TypeScript 5" src="https://img.shields.io/badge/TypeScript_5-3178C6?style=flat-square&logo=typescript&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white" />
  <img alt="Redis & BullMQ" src="https://img.shields.io/badge/Redis_%26_BullMQ-DC382D?style=flat-square&logo=redis&logoColor=white" />
  <img alt="IGDB & Steam" src="https://img.shields.io/badge/IGDB_%26_Steam-9146FF?style=flat-square&logo=twitch&logoColor=white" />
  <img alt="Telegram Rich Messages 10.5" src="https://img.shields.io/badge/Telegram_Rich_Messages-26A5E4?style=flat-square&logo=telegram&logoColor=white" />
  <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-22c55e?style=flat-square" />
</p>

---

## О проекте

**AniSync** объединяет всю личную медиатеку в одном современном интерфейсе — без десятков вкладок, ручной сверки дат выхода и разрозненных трекеров:

- **Единое расписание недели:** вышедшие и предстоящие серии аниме, эпизоды сериалов, подтверждённые цифровые релизы фильмов и игровые релизы из вашей библиотеки.
- **Аниме и сезоны:** двусторонняя синхронизация с Shikimori, MyAnimeList и AniList, сезонные каталоги с дедупликацией и историей просмотренных приквелов.
- **Фильмы и сериалы:** каталог TMDB с посезонным и посерийным трекером, точными датами цифровых релизов и прямыми переходами на IMDb, TMDB, Trakt и Letterboxd.
- **Игры:** каталог и календарь релизов месяца на базе IGDB + Steam с личной библиотекой, достижениями и системными требованиями.
- **Умный мониторинг торрентов:** автоматический поиск раздач через [OpenStream TWS](https://github.com/denis-ershov/openstream-tws) (или Prowlarr) с фильтрацией качества, HDR/DV, озвучек и доставкой нативных уведомлений в Telegram.

---

## Модули и разделы

| Раздел | Маршрут | Возможности | Источники данных |
| :--- | :--- | :--- | :--- |
| **Моя неделя** | `/` | Единый календарь недели (кнопка «Неделя» + дни), блок «Продолжить просмотр» (аниме, сериалы, фильмы, игры в статусе «Играю»), быстрая отметка серий. | Shikimori · MAL · AniList · TMDB · IGDB |
| **Аниме** | `/anime` | Двусторонняя синхронизация списков, точный учёт вышедших серий (включая вышедшие сегодня), цветовые шкалы прогресса и мгновенное обновление карточек. | Shikimori · MyAnimeList · AniList · Taizen |
| **Сезоны** | `/seasons` | Текущие и будущие сезоны из всех подключённых трекеров с умной дедупликацией, точными датами премьер и статусами/оценками предыдущих сезонов. | Shikimori · MyAnimeList · AniList |
| **Релизы** | `/releases/*` | Каталог и поиск TMDB, персональный Watchlist (`Смотрю`, `В планах`, `Просмотрено`, `Отложено`, `Брошено`), посезонный и посерийный трекер, строгие даты цифровых релизов. | TMDB · Trakt |
| **Игры** | `/games/*` | Каталог IGDB, блок «В центре внимания», календарь релизов месяца (6 режимов отображения), личная библиотека (платформы, часы, оценки, заметки, избранное). | IGDB (Twitch) · Steam |
| **Торренты** | `/torrents` | Автоматический мониторинг раздач, фильтрация CAM/TS/HDR/DV и русских студий (включая кириллические метки трекеров), закрепление раздачи, 9-польное автообновление метаданных с защитой ручных правок. | OpenStream TWS · Prowlarr · TMDB · Fanart.tv · Telegram |
| **Профиль и настройки** | `/profile`, `/settings/*` | Пользовательский аватар, объединённая статистика и коллекция всех медиа, API-ключи, управление интеграциями, темы, шрифты и конструктор уведомлений Telegram. | PostgreSQL · Telegram Bot API 10.5 |

---

## Визуальная система и автономное кеширование медиа

- **Дизайн-система Nocturnal Indigo:** тёмная и светлая темы, выбор шрифта интерфейса (Manrope, Inter, Sofia Sans, Plus Jakarta Sans, Rubik), выровненная пагинация (`24 / 48 / 96`) под сетки `Кадры` (1–4 колонки), `Постеры` (2–6 колонок) и `Список`, полная адаптивность от 320 px до 4K.
- **Прозрачные логотипы поверх чистых 16:9 фонов:**
  - Фильмы и сериалы: чистый textless backdrop TMDB + прозрачный логотип по каскаду `TMDB (RU) → Fanart.tv (RU) → TMDB (EN) → Fanart.tv (EN)`.
  - Аниме: `Taizen 4K/HD artwork → TMDB` + логотип на языке оригинала (`JA → EN`).
  - Названия тайтлов всегда отображаются под изображением для мгновенной читаемости, а в форме «Редактировать метаданные» торрентов можно вручную переопределить фон и логотип с защитой от затирания при автообновлении.
- **Автономный 3-уровневый кеш (независимость от внешних CDN):**
  1. **PostgreSQL (`media_visual_cache` + `media_assets`):** найденные URL и привязки сохраняются в БД и не запрашиваются повторно у внешних API.
  2. **Локальный WebP-кеш на диске (`/api/media/asset/[hash]`):** сервер однократно оптимизирует изображения через `sharp` в WebP (с лимитом диска 1 ГБ) и раздаёт с `immutable`-кешем.
  3. **Клиентский кеш (`localStorage` LRU + PWA Service Worker `CacheFirst`):** мгновенная отрисовка после перезагрузки страницы без скачков и лишних запросов.
- **URL-навигация и мультиязычность:** все фильтры, поиск, выбранная дата, пагинация и открытые модалки синхронизированы с URL; переключение RU / EN работает через cookie без языковых префиксов в путях.

---

## Модуль «Игры» (IGDB + Steam)

- **Каталог (`/games/catalog`):** подборка «В центре внимания» (высокооценённые релизы последних 2–3 месяцев), сортировка «Популярные новинки», широкоформатные `artworks` и мульти-фильтры по платформам и жанрам.
- **Календарь релизов (`/games/releases`):** значимые релизы месяца, крупные порты на новые платформы и игры из вашей библиотеки в **6 режимах отображения**: *Мозаичный календарь*, *Бенто-недели*, *Постерные недели*, *Кадры*, *Постеры* и *Список*.
- **Карточка игры:** русские описания (Steam), локализованные справочники IGDB, скриншоты с лайтбоксом, трейлеры, время прохождения (IGDB), системные требования ПК и достижения (Steam), дополнения и похожие игры.

---

## Нативные уведомления Telegram (NightWatcher)

Модуль торрентов отправляет нативные **Telegram Bot API 10.5 Rich Messages** (`sendRichMessage`):

- **Обложка 1280×720 с логотипом (`/api/media/backdrop-banner`):** чистый backdrop с мягким градиентом и наложенным прозрачным русским/оригинальным логотипом; весь текст, описания, таблицы, озвучки, шкалы прогресса и кнопки остаются 100% нативными блоками Telegram.
- **3 стиля оформления:** `A · Cinematic`, `B · Editorial`, `C · Dense`.
- **4 варианта шкалы прогресса серий:** цветная (`🟦🟩⬜`), минималистичная (`▰▰▱`), типографическая (`━━┄`) и числовая таблица (автоматически для длинных сезонов).
- **Безопасные ссылки скачивания:** подписанные временные токены `/api/torrents/dl/[token]` без раскрытия ключей индексатора.
- **Живой предпросмотр в `/settings/notifications`:** рендерится напрямую из `sendRichMessage` JSON на реальных тайтлах из мониторинга, с переключением темы Telegram и тестовой отправкой.

---

## Архитектура

AniSync построен как **Modular Monolith** на единой БД PostgreSQL, общей авторизации, центре уведомлений и очередях BullMQ:

```mermaid
flowchart LR
    U([Пользователь]) <-->|PWA & API| W[Next.js Web]
    W <--> PG[(PostgreSQL)]
    W <--> R[(Redis)]
    W <--> MC[(WebP Media Cache)]

    subgraph Background Services
        S[Scheduler] -->|Cron| R
        WK[Worker] <-->|BullMQ| R
        WK <--> PG
    end

    W <-->|Каталоги & Арты| LIVE[TMDB / Fanart.tv / Taizen / IGDB / Steam]
    WK <-->|Синхронизация & Раздачи| API[Shikimori / MAL / AniList / OpenStream TWS / Telegram]
```

### Компоненты системы
- **`web`** — Next.js 15 App Router (UI, публичное и внутреннее API, раздача локальных WebP-ассетов и композитных обложек Telegram).
- **`scheduler`** — планировщик периодических задач (обновление расписаний, метаданных, сканирование раздач, обслуживание кеша).
- **`worker`** — исполнитель фоновых очередей BullMQ (синхронизация библиотек, поиск торрентов, доставка уведомлений).

---

## Безопасность

- **Закрытая регистрация по умолчанию** (`REGISTRATION_OPEN=false`) для приватных и семейных инстансов.
- **Сессии и внешние API-ключи (`/api/v1/external/*`):** хранятся в БД только в виде SHA-256 хешей; при смене пароля все активные сессии отзываются транзакционно.
- **Шифрование пользовательских секретов:** AES-256-GCM с привязкой к пользователю (AAD) и поддержкой плановой ротации ключей.
- **Защита медиа-эндпоинтов:** строгая валидация magic bytes для аватаров (PNG/JPEG/WebP ≤ 256 КиБ, `X-Content-Type-Options: nosniff`), хеш-реестр ассетов и защита от SSRF (блокировка приватных и внутренних адресов).
- **PostgreSQL TLS:** корректная проверка CA и имени хоста для режимов `verify-ca` и `verify-full`.

---

## Технологический стек

- **Core:** Next.js 15 (App Router), React 19, TypeScript 5
- **UI & i18n:** Tailwind CSS, Radix UI / shadcn/ui, Lucide Icons, `next-intl` (RU / EN)
- **Data & Queues:** PostgreSQL, Drizzle ORM, Redis, BullMQ, TanStack Query v5
- **Media & PWA:** `sharp` (WebP-оптимизация и композит обложек), Serwist PWA
- **Deployment:** Docker Compose (`web`, `worker`, `scheduler`), Coolify

---

## Документация

- [Журнал изменений](docs/CHANGELOG.md)
- [Архитектура платформы](docs/PLATFORM_ARCHITECTURE.md)
- [Архитектура API](docs/API_ARCHITECTURE.md) и [OpenAPI внешнего API](docs/openapi/external-v1.yaml)
- [Схема БД и миграции](docs/DB_ARCHITECTURE.md)
- [Архитектура модуля Аниме](docs/modules/ANIME_ARCHITECTURE.md)
- [Архитектура модуля Торрентов и Telegram](docs/modules/TORRENTS_ARCHITECTURE.md)
- [Архитектура цифровых релизов фильмов](docs/modules/MOVIE_DIGITAL_RELEASE_ARCHITECTURE.md)
- [Навигация и URL-состояние](docs/NAVIGATION_ARCHITECTURE.md)
- [Справочник переменных окружения](docs/ENV_INVENTORY.md)

---

## Лицензия

Распространяется под лицензией **MIT**. © 2025–2026 [Denis Ershov](LICENSE)

Кросс-ID маппинг аниме использует открытый датасет [cplieger/animap](https://github.com/cplieger/animap) (лицензия **ODbL 1.0**).
