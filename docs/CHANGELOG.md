# Changelog

## 2027-01-02 · fix/anime-schedule-ignore-finished-next-episode · Исключение завершённых аниме с синтетическим `nextEpisodeAt` Shikimori из расписания

- **Изменённые файлы:** `apps/web/src/lib/integrations/library-schedule-import.ts`, `apps/web/src/lib/integrations/providers.ts`, `apps/web/src/lib/integrations/schedule-day.ts`, `apps/web/src/lib/services/catalog-next-episode.ts`, `apps/web/src/lib/services/library-service.ts`, `apps/web/src/lib/external-api/schedule-window.ts`, `apps/web/src/lib/external-api/formatters.ts`, `apps/web/src/components/week/my-week-view.tsx`, `apps/web/src/components/schedule-view.tsx`, `apps/web/tests/schedule-day.test.ts`, `apps/web/tests/library-schedule-import.test.ts`, `apps/web/tests/catalog-next-episode-merge.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- **Причина бага:** Shikimori GraphQL API возвращает вычисленный по историческому дню/времени эфира `nextEpisodeAt` даже для давно завершившихся аниме (`status: "released"` — например *Nichijou*, *Owarimonogatari*, *Kingdom 5* и др.), из-за чего сотни `planned`-тайтлов попадали в 7-дневное расписание `/anime` и «Мою неделю».
- **Исправление на всех уровнях:**
  - Добавлены `isProviderFinishedStatus` и `sanitizeNextEpisodeDate` (`released`, `finished`, `finished_airing`, `completed`, `cancelled` → `nextEpisodeDate = null`).
  - Санитизация встроена в провайдеры (Shikimori / AniList), фильтр schedule-импорта (`shouldIncludeInScheduleImport`), слияние каталога (`resolveNextEpisodeDate`, очищающее устаревшие даты в БД при синке), чтение библиотеки (`LibraryService.listUserLibrary` / `getUserLibraryEntry` — мгновенный эффект без миграции БД), расчёт дней (`schedule-day.ts`), внешний API (`schedule-window.ts`) и UI (`my-week-view.tsx`, `schedule-view.tsx`).
  - В `schedule-view.tsx` бейдж времени на карточке теперь учитывает `getAiredEarlierTodayInstant` и часовой пояс пользователя (для реальных онгоингов, вышедших сегодня утром, отображается сегодняшнее время вместо `+7 дней`).
- **Тесты:** добавлены регрессионные тесты в `schedule-day.test.ts`, `library-schedule-import.test.ts`, `catalog-next-episode-merge.test.ts`. Миграций БД и breaking changes нет.

## 2026-12-30 · feat/anime-licensing-and-streaming · Лицензиаты и ссылки на стриминги в модалках аниме

- **Изменённые и добавленные файлы:** `apps/web/src/lib/integrations/anime-licensing.ts`, `apps/web/src/app/api/anime/licensing/route.ts`, `apps/web/src/components/shared/anime-licensing-section.tsx`, `apps/web/src/components/shared/index.ts`, `apps/web/src/components/shared/page-primitives.tsx`, `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/src/components/seasonal-catalog-view.tsx`, `apps/web/tests/anime-licensing.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- **Серверный агрегатор и API (`anime-licensing.ts`, `GET /api/anime/licensing`):** добавлена параллельная агрегация данных о лицензиатах и прямых ссылках на просмотр с приоритетом РФ-источников (`Shikimori GraphQL` → `AniList GraphQL` → `Jikan/MAL`) и кросс-резолвом `anilistId → malId` через `anime_id_mappings` (`animap`). Очищаются UTM-параметры, игнорируются не-стриминговые и внутренние ссылки (`kind: "shiki"`), страница Кинопоиска выделяется отдельно, результаты кешируются на 7 дней (hit) / 12 часов (miss).
- **Адаптивный UI (`AnimeLicensingSection`, обе модалки аниме):** в `anime-detail-modal.tsx` и `seasonal-catalog-view.tsx` добавлен компактный блок «Лицензировано» (с официальным русским названием при расхождении) и «Где смотреть» (чипы платформ: РФ-сервисы первыми, затем международные, touch-цели `min-h-10` на мобильных), а в «На сервисах» добавлен кликабельный чип **Кинопоиск** (`tone="kinopoisk"`). Блок автоматически скрывается, если данных нет.
- **Тесты:** добавлены юнит-тесты `tests/anime-licensing.test.ts` (санитизация URL, приоритеты, дедупликация, fallback Jikan). Миграций БД и breaking changes нет.

## 2026-12-30 · feat/animap-cross-id-sync · Интеграция датасета `cplieger/animap` (AniList ↔ MAL ↔ AniDB ↔ TVDB ↔ TMDB)

- **Изменённые и добавленные файлы:** `apps/web/src/lib/db/schema.ts`, `apps/web/drizzle/0022_anime_id_mappings.sql`, `apps/web/drizzle/meta/_journal.json`, `apps/web/src/lib/integrations/animap/client.ts`, `apps/web/src/lib/integrations/tmdb/backdrops.ts`, `apps/web/src/lib/services/anime-season-service.ts`, `apps/web/src/lib/queue/names.ts`, `apps/web/src/lib/queue/scheduler.ts`, `apps/web/src/lib/queue/workers.ts`, `apps/web/tests/animap.test.ts`, `README.md`, `docs/CHANGELOG.md`.
- **Миграция БД (`0022_anime_id_mappings.sql`):** добавлена компактная таблица `anime_id_mappings` (`anilist_id`, `mal_id`, `anidb_id`, `tvdb_id`, `tmdb_tv_id`, `tmdb_movie_id`, `media_type`, `source_hash`, `updated_at`) с индексами по `anilist_id`, `mal_id` и `anidb_id`.
- **Синхронизация `animap.json` (`animap/client.ts`, BullMQ):** добавлена еженедельная фоновая задача (`sync-animap-dataset`, понедельник 04:30 UTC + стартовая проверка) в очереди `maintenance.cleanup`: сначала сверяется 78-байтный `.sha256` с `source_hash` (без скачивания 11.5 МБ JSON при совпадении), затем проверяется SHA-256 и выполняется батч-UPSERT с поддержкой схем v2 и v3.
- **Фоны, логотипы и сезоны:** `resolveAnimeMediaVisuals` сначала проверяет `anime_id_mappings` по `malId` (прямой `tmdbMovieId` / `tmdbTvId` / `tvdbId → TMDB /find` с сохранением результата в БД), сохраняя прежний каскад `Taizen → TMDB search` как fallback; `anime-season-service.ts` использует `anime_id_mappings` для дозаполнения `malId` до дедупликации и мгновенного восстановления ссылок AniList при 429.
- **Тесты и атрибуция:** добавлены юнит-тесты `tests/animap.test.ts`; в `README.md` добавлена атрибуция ODbL 1.0. Breaking changes нет.

## 2026-12-29 · docs/public-repo-refresh · Актуализация публичного `README.md`, `docs/ENV_INVENTORY.md` и метаданных GitHub

- **Изменённые файлы:** `README.md`, `docs/ENV_INVENTORY.md`, `docs/CHANGELOG.md`.
- `README.md` переработан в формат публичной витрины проекта: убраны инструкции локальной разработки и деплоя, добавлены актуальные описания OpenStream TWS, локализованных логотипов поверх чистых backdrops (TMDB + Fanart.tv + Taizen), автономного 3-уровневого WebP-кеша медиа, защиты ручных правок метаданных и нативных Telegram Rich Messages с композитными обложками.
- `docs/ENV_INVENTORY.md` актуализирован под текущие переменные (`TWS_*`, `FANART_TV_API_KEY`, `MEDIA_CACHE_DIR`, `IGDB_*`, `TRAKT_CLIENT_ID`), удалены устаревшие архивные секции.
- На GitHub (`denis-ershov/anisync`) обновлены описание репозитория, homepage (`https://anisync.ru`) и topics.
- Изменений кода и миграций БД нет.

## 2026-12-29 · fix/media-card-title-below-artwork · Отображение названия тайтла под изображением во всех карточках `MediaCard`

- **Изменённые файлы:** `apps/web/src/components/shared/media-card.tsx`, `docs/CHANGELOG.md`.
- Название тайтла (`title`) перенесено под изображение в `.media-body` для всех карточек (Аниме, Сезоны, Моя неделя, Релизы, Торренты, Профиль) с `line-clamp-2`, кликом для открытия подробностей и hover-тултипом для длинных названий. На самом изображении остаётся чистый кадр/постер (или прозрачный логотип поверх кадра), благодаря чему русское название всегда читается даже при оригинальном/английском логотипе, а ряды карточек выровнены по одной линии.
- Миграций БД и breaking changes нет.

## 2026-12-29 · feat/persistent-media-cache-and-locked-metadata · Персистентный кеш медиа (БД + WebP на диске + localStorage + SW) и защита ручных метаданных

- **Изменённые и добавленные файлы:** `apps/web/src/lib/db/schema.ts`, `apps/web/drizzle/0021_media_visual_cache_and_locks.sql`, `apps/web/drizzle/meta/_journal.json`, `apps/web/src/lib/media/asset-cache.ts`, `apps/web/src/app/api/media/asset/[hash]/route.ts`, `apps/web/src/lib/integrations/tmdb/backdrops.ts`, `apps/web/src/lib/integrations/telegram/backdrop-banner.ts`, `apps/web/src/lib/torrents/types.ts`, `apps/web/src/app/api/torrents/watchlist/[id]/route.ts`, `apps/web/src/lib/services/torrent-local-store.ts`, `apps/web/src/lib/services/torrent-metadata-refresh-service.ts`, `apps/web/src/components/shared/use-clean-backdrop.ts`, `apps/web/src/components/torrents/torrent-metadata-refresh-settings.tsx`, `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`, `apps/web/src/app/sw.ts`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`, `apps/web/Dockerfile`, `docker-compose.yml`, `apps/web/tests/tmdb-backdrops.test.ts`, `apps/web/tests/torrent-metadata-refresh.test.ts`, `docs/modules/TORRENTS_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- **Миграция БД (`0021_media_visual_cache_and_locks.sql`):**
  - Добавлена таблица `media_visual_cache` — персистентный БД-кеш найденных backdrops и логотипов (без повторных обращений к TMDB/Fanart.tv/Taizen до ручного/автообновления).
  - Добавлена таблица `media_assets` — реестр локально кешированных WebP-файлов (защита от SSRF: `/api/media/asset/[hash]` принимает только 32-hex хеш).
  - Добавлена колонка `locked_metadata_fields` (`jsonb`, default `[]`) в `torrent_watchlist`.
- **Локальный WebP-кеш на диске (`/api/media/asset/[hash]`, volume `media-cache`):** сервер однократно скачивает и сжимает картинки через `sharp` в WebP (`backdrop` 1280px, `logo` 640px) с лимитом диска 1 ГБ и `Cache-Control: public, max-age=2592000, immutable` — полная независимость от доступности Cloudflare и внешних CDN.
- **Клиентский кеш (`use-clean-backdrop.ts`, `sw.ts`):** добавлен `localStorage` LRU-кеш (до 800 записей, TTL 30 дней) как `initialData` для мгновенной отрисовки после F5 без мигания + правило `CacheFirst` (30 дней, 500 файлов) для `/api/media/asset/*` в PWA Service Worker.
- **Настройки автообновления 3×3 и защита ручных правок:** добавлены независимые поля `backdrops` и `logos` (итого 9 полей = 3×3). При ручном редактировании метаданных в `torrent-preferences-dialog.tsx` изменённые поля автоматически фиксируются в `locked_metadata_fields` и никогда не перезаписываются автообновлением; очистка URL или кнопка «Сбросить защиту» возвращают автоподбор.
- Breaking changes нет.

## 2026-12-29 · feat/media-external-source-badges · Чистые бейджи внешних сайтов (IMDb, TMDB, Trakt, Letterboxd) и проброс `tmdbId` в торренты

- **Изменённые файлы:** `apps/web/src/lib/torrents/types.ts`, `apps/web/src/lib/services/torrent-local-store.ts`, `apps/web/src/lib/services/torrent-metadata-refresh-service.ts`, `apps/web/src/components/shared/page-primitives.tsx`, `apps/web/src/components/torrents/torrent-watchlist-detail-modal.tsx`, `apps/web/src/components/torrents/torrent-watchlist-card.tsx`, `apps/web/src/components/releases/release-detail-modal.tsx`, `docs/CHANGELOG.md`.
- **Чистые бейджи источников:** заменены подписи `IMDb tt...` / `IMDb · tt...` / `tt...` на аккуратный бейдж **IMDb** (с ID в `title`-подсказке при наведении).
- **Дополнительные бейджи по известным ID:** в `SourceChip` добавлены тона `tmdb`, `trakt`, `letterboxd`; в `TorrentWatchlistItem` проброшен `tmdbId` из БД (также ускоряет точный подбор backdrop/логотипа). В модалках торрентов и релизов выводятся кликабельные бейджи **IMDb**, **TMDB** (если известен `tmdbId`), **Trakt** и **Letterboxd** (для фильмов).
- Миграций БД и breaking changes нет.

## 2026-12-29 · fix/pagination-grid-alignment-24-48-96 · Выравнивание пагинации (`24 / 48 / 96`) под сетки карточек без висящих строк

- **Изменённые файлы:** `apps/web/src/lib/ui/catalog-pagination.ts`, `apps/web/src/lib/services/release-catalog-aggregator.ts`, `apps/web/src/lib/services/releases-precompute-service.ts`, `apps/web/src/components/releases/releases-discover-view.tsx`, `apps/web/src/components/releases/releases-watchlist-view.tsx`, `apps/web/src/components/torrents/torrents-watchlist-view.tsx`, `apps/web/tests/catalog-pagination.test.ts`, `apps/web/tests/url-query.test.ts`, `docs/CHANGELOG.md`.
- **Единые размеры страниц `[24, 48, 96]` (`DEFAULT_CATALOG_PAGE_SIZE = 24`):** заменены `25 / 50 / 100`, которые оставляли 1–2 «висящие» карточки в последнем ряду 4-колоночной сетки «Кадры» (`frames`). Новые значения кратны `1, 2, 3, 4` и `6` колонкам; старые query-параметры (`?size=25|50|100`) автоматически мапятся в `24|48|96` для обратной совместимости.
- **Сетка режима «Портреты» (`portraits`):** в каталоге релизов, списке релизов и списке торрентов десктопная сетка выровнена с `lg:grid-cols-5` на `lg:grid-cols-6`, чтобы все полные страницы были ровными в любом режиме просмотра (`frames`, `portraits`, `list`).
- Миграций БД и breaking changes нет.

## 2026-12-29 · feat/torrent-metadata-backdrop-logo-override · Ручное переопределение фона (backdrop) и логотипа в метаданных торрентов

- **Изменённые и добавленные файлы:** `apps/web/src/lib/db/schema.ts`, `apps/web/drizzle/0020_torrent_watchlist_backdrop_logo.sql`, `apps/web/drizzle/meta/_journal.json`, `apps/web/src/lib/torrents/types.ts`, `apps/web/src/app/api/torrents/watchlist/[id]/route.ts`, `apps/web/src/lib/services/torrent-local-store.ts`, `apps/web/src/lib/services/torrent-watcher-service.ts`, `apps/web/src/lib/integrations/telegram/live-sample.ts`, `apps/web/src/lib/integrations/telegram/backdrop-banner.ts`, `apps/web/src/app/api/media/backdrop-banner/route.ts`, `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`, `apps/web/src/components/torrents/torrent-watchlist-card.tsx`, `apps/web/src/components/torrents/torrent-watchlist-detail-modal.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`, `apps/web/tests/tmdb-backdrops.test.ts`, `docs/modules/TORRENTS_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- **Миграция БД (`0020_torrent_watchlist_backdrop_logo.sql`):** добавлены nullable колонки `backdrop_url` и `logo_url` в `torrent_watchlist` (`ADD COLUMN IF NOT EXISTS`, безопасная неразрушающая миграция).
- **Форма «Редактировать метаданные» (`torrent-preferences-dialog.tsx`, `ru.json`, `en.json`):** добавлены поля **URL фона (backdrop)** и **URL логотипа (PNG/SVG)** с валидацией `http(s)://` на сервере и живым 16:9 предпросмотром обложки; очистка поля возвращает автоподбор TMDB/Fanart.tv.
- **Сквозное применение:** переопределённые `backdropUrl` и `logoUrl` используются в карточках и модалках торрентов (`torrent-watchlist-card.tsx`, `torrent-watchlist-detail-modal.tsx`) и в обложках Telegram (`/api/media/backdrop-banner?watchlistId=...&v=...`, с проверкой против SSRF во внутренние/приватные адреса).
- **Тесты (`tmdb-backdrops.test.ts`):** покрыты `watchlistId`-ссылки и защита от SSRF для пользовательских URL. Breaking changes нет.

## 2026-12-29 · feat/media-backdrops-with-logos-fanart-and-telegram-banner · Прозрачные логотипы поверх backdrops (TMDB + Fanart.tv) в Web UI и обложках Telegram

- **Изменённые и добавленные файлы:** `apps/web/src/lib/integrations/fanart/client.ts`, `apps/web/src/lib/integrations/tmdb/backdrops.ts`, `apps/web/src/lib/integrations/telegram/backdrop-banner.ts`, `apps/web/src/app/api/media/backdrop/route.ts`, `apps/web/src/app/api/media/backdrop-banner/route.ts`, `apps/web/src/components/shared/use-clean-backdrop.ts`, `apps/web/src/components/shared/index.ts`, `apps/web/src/components/shared/media-card.tsx`, `apps/web/src/components/shared/media-detail-dialog.tsx`, `apps/web/src/components/week/my-week-view.tsx`, `apps/web/src/components/releases/release-detail-modal.tsx`, `apps/web/src/components/torrents/torrent-watchlist-detail-modal.tsx`, `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/src/components/seasonal-catalog-view.tsx`, `apps/web/src/lib/services/torrent-watcher-service.ts`, `apps/web/src/lib/integrations/telegram/live-sample.ts`, `apps/web/src/lib/integrations/telegram/prepare.ts`, `apps/web/src/lib/config.ts`, `.env.example`, `docker-compose.yml`, `apps/web/tests/tmdb-backdrops.test.ts`, `docs/modules/TORRENTS_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- **Интеграция Fanart.tv v3 + TMDB `/images` (`fanart/client.ts`, `tmdb/backdrops.ts`):**
  - Добавлен клиент `Fanart.tv v3` (`FANART_TV_API_KEY`, 7-дневный кеш, резолв `tvdb_id` из TMDB `external_ids` для сериалов с 30-дневным кешем).
  - Реализован единый каскад `resolveMediaVisualsByTmdbId` / `resolveMediaVisualsByTitle` / `resolveAnimeMediaVisuals`:
    - **Фон:** приоритет textless (`iso_639_1 === null`); если чистого нет — fallback с флагом `isCleanBackdrop: false` (поверх него логотип не накладывается).
    - **Логотип (фильмы и сериалы):** `TMDB (ru)` → `Fanart.tv (ru)` → `TMDB (en)` → `Fanart.tv (en)` → текстовый заголовок.
    - **Логотип (аниме):** `TMDB (ja/orig)` → `TMDB (en)` → `Fanart.tv (ja/en)` → текстовый заголовок.
- **Web UI (`MediaCard`, `MediaDetailDialog`, `HeroFeatureCard`, все 4 модалки):** в режиме «Кадры», в hero-блоке «Моей недели» и в шапках модалок поверх чистого backdrop отображается прозрачный логотип (с fallback на текстовый заголовок при отсутствии или ошибке загрузки и hover-подсказкой с русским названием).
- **Telegram обложка (`backdrop-banner.ts`, `/api/media/backdrop-banner`):** при наличии чистого backdrop + логотипа формируется кешируемая (`max-age=604800`) 1280×720 JPEG-обложка через `sharp` (градиент + логотип с тенью снизу слева, с allowlist хостов против SSRF), при этом текст, прогресс, таблица, озвучки и кнопки Telegram Rich Message остаются 100% нативными.
- **Конфигурация и тесты:** `FANART_TV_API_KEY` добавлен в `config.ts`, `.env.example`, `docker-compose.yml` (`web` и `worker`) и Coolify; добавлены юнит-тесты в `tmdb-backdrops.test.ts`. Миграций БД и breaking changes нет.

## 2026-12-29 · fix/torrents-cyrillic-voice-and-tws-scan-pacing · Исправление кириллических меток озвучки и бережный батч-скан для OpenStream TWS

- **Изменённые файлы:** `apps/web/src/lib/torrents/watcher/filters.ts`, `apps/web/src/lib/services/torrent-watcher-service.ts`, `apps/web/tests/torrent-watcher.test.ts`, `docs/modules/TORRENTS_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- **Фильтр русской озвучки (`filters.ts`):** в `RUSSIAN_VOICE_PATTERNS` добавлены кириллические трекерные метки `Р` и `Д` (`| Р |`, `| Д |`, `| D, Р |`, `| Р2 |`), которые релизеры на RuTor часто набирают в русской раскладке (исправлен пропуск релиза *Знакомство с Факерами: Новая глава / Focker In-Law (2026) WEBRip 1080p | Р | Смотри Кино*).
- **Бережный батч-скан для OpenStream TWS (`torrent-watcher-service.ts`):** добавлена стратегия `getWatcherScanStrategy(provider)` — при работе через TWS снижен параллелизм (`concurrency: 2` вместо `5`), добавлена пауза `1200 мс` между тайтлами в `mapPool` и отключён пустой `imdbId`-only fallback, который возвращал ленту последних раздач и выжигал rate-limit трекеров в TWS. Для Prowlarr сохранено прежнее поведение (`concurrency: 5`, `allowImdbFallback: true`).
- **Тесты (`torrent-watcher.test.ts`):** добавлены юнит-тесты на кириллические метки озвучки и на `getWatcherScanStrategy`. Миграций БД и breaking changes нет.

## 2026-12-29 · fix/movie-digital-release-dates-exclude-watchmode-theatrical · Исправление подмены цифровых релизов театральными датами из Watchmode

- **Изменённые файлы:** `apps/web/src/lib/services/movie-digital-release-date-service.ts`, `apps/web/src/lib/services/movie-digital-release-pick.ts`, `apps/web/src/lib/integrations/tmdb/client.ts`, `apps/web/tests/movie-digital-release-date-service.test.ts`, `docs/modules/MOVIE_DIGITAL_RELEASE_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- Исключён нетипизированный `Watchmode /title/movie-{id}/details` (`release_date` — кинотеатральная премьера) из агрегации цифровых релизов фильмов (`MovieDigitalReleaseDateService`), оставлены строго типизированные источники (`TMDB type: 4 / SVOD type: 6` и `Trakt digital`).
- В `pickEarliestDigitalCandidate` добавлен явный приоритет подтверждённых digital-источников (`tmdb`, `trakt`) над нетипизированными.
- Версии ключей кеша подняты (`movie:digital:candidates:v4:*` и `tmdb:movie:*:digital_display_v4`) для немедленной инвалидации испорченных дат.
- Добавлен регрессионный тест на кейс *The Hunger Games: Sunrise on the Reaping* (`2026-12-28` Digital vs `2026-11-18` Theatrical). Миграций БД и breaking changes нет.

## 2026-12-27 · fix/anime-schedule-dates-today-and-taizen-backdrops · Фикс дат `2027-01-01`, удержание вышедших сегодня серий и точные фоны аниме (Taizen → TMDB)

- **Изменённые и добавленные файлы:** `apps/web/src/lib/integrations/provider-utils.ts`, `apps/web/src/lib/integrations/providers.ts`, `apps/web/src/lib/integrations/schedule-day.ts`, `apps/web/src/lib/integrations/library-schedule-import.ts`, `apps/web/src/lib/integrations/taizen/client.ts`, `apps/web/src/lib/integrations/tmdb/backdrops.ts`, `apps/web/src/app/api/media/backdrop/route.ts`, `apps/web/src/components/shared/use-clean-backdrop.ts`, `apps/web/src/components/schedule-view.tsx`, `apps/web/src/components/week/my-week-view.tsx`, `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/src/components/seasonal-catalog-view.tsx`, `apps/web/src/components/profile/profile-collection-section.tsx`, `apps/web/tests/anime-schedule-and-backdrops.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- **Неполные даты анонсов (`2027-01-01`):** в `providers.ts` добавлен `formatFuzzyDate` (сохраняет реальную точность `YYYY` / `YYYY-MM` / `YYYY-MM-DD`, не подставляя `|| 1`), а в `schedule-day.ts` и `library-schedule-import.ts` добавлена строгая проверка `isExactIsoDateString` и отсев устаревших `YYYY-01-01` у анонсов без `nextEpisodeDate`.
- **Удержание вышедших сегодня серий:** добавлен `getAiredEarlierTodayInstant` в `schedule-day.ts` и подключён в `/anime` (`schedule-view.tsx`) и «Моей неделе» (`my-week-view.tsx`) — аниме, вышедшие сегодня, больше не скрываются после того, как провайдер сдвинул `nextEpisodeDate` на `+7 дней` (с защитой от премьер через 7 дней).
- **Точные 16:9 фоны аниме (`Taizen → TMDB`):** добавлен клиент `taizen/client.ts` (30-дневный кеш кросс-ID `idMal → tmdbTvId/tmdbMovieId` и 4K/HD `artwork`), обновлён `/api/media/backdrop` и `useCleanBackdrop` (прокинут `malId` и корректный `mediaType` `movie|tv` во всех аниме-компонентах), а в fallback-поиске TMDB по названию добавлена строгая проверка совпадения токенов названия (`computeTmdbTitleMatchScore`).
- Миграций БД и breaking changes нет.

## 2026-12-26 · feat/openstream-tws-integration · Интеграция с OpenStream TWS (TWS_URL / TWS_API_KEY) с обратной совместимостью Prowlarr

- **Изменённые файлы:** `apps/web/src/lib/integrations/prowlarr/client.ts`, `apps/web/src/lib/integrations/prowlarr/health.ts`, `apps/web/src/lib/torrents/watcher/identity.ts`, `apps/web/src/lib/torrents/watcher/release-links.ts`, `apps/web/src/lib/integrations/telegram/download-token.ts`, `apps/web/src/lib/services/torrent-local-store.ts`, `apps/web/src/app/api/torrents/health/route.ts`, `apps/web/src/lib/config.ts`, `.env.example`, `docs/modules/TORRENTS_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- Добавлена поддержка **OpenStream TWS** через переменные `TWS_URL`, `TWS_PUBLIC_URL`, `TWS_API_KEY` (с приоритетом над `PROWLARR_*` и полной обратной совместимостью с Prowlarr).
- При подключении к OpenStream TWS клиент автоматически передаёт `includeMetadata=true` и заголовок `X-Api-Key`, типизирует `TwsReleaseMetadata`, распознаёт провайдер и версию в `checkProwlarrHealth` и разрешает подписанные ссылки скачивания Telegram для доменов `TWS_URL` / `TWS_PUBLIC_URL`.
- Миграций БД и breaking changes нет; откат сводится к возврату `PROWLARR_*` переменных без правки кода.

## 2026-12-26 · fix/torrents-prowlarr-fallback-and-dubbing-studios · Улучшение поиска сериалов в Prowlarr (каскадный fallback и распознавание студий дубляжа)

- **Каскадный резервный поиск Prowlarr (`torrent-watcher-service.ts`, `filters.ts`, `prowlarr/client.ts`):**
  - В `ProwlarrClient.searchByQuery` увеличен `limit` до `200` (чтобы свежие сериалы крупных франшиз вроде *Harry Potter* не обрезались лимитом выдачи), а из `searchForItem` убран жёсткий фильтр `TV_CATEGORIES` / `MOVIE_CATEGORIES` на стороне Prowlarr (ранее он отрезал раздачи `RuTor` и `seleZen` в основном запросе); не-видео категории (`Audio`, `Books`, `PC/Games`, `XXX`) теперь отсекаются локально функцией `isNonVideoCategoryRelease`.
  - Добавлен `buildFallbackSearchQueries` и каскадный fallback в `searchForItem`: если основной запрос не нашёл подходящих раздач, последовательно выполняются запросы с альтернативным годом (`item.year` и `year - 1` на стыке годов вроде 2026/2027), по локализованному названию (`Гарри Поттер 2026`), для сериалов с маркером сезона (`Harry Potter S01`) и крайний fallback по `imdbId`; улучшено логирование ошибок запросов Prowlarr.
  - В `filterResultsBySeason` для 1 сезона без явных меток добавлена защита от кино-сборников и антологий (`Антология`, `8 фильмов`, `movie collection`).
- **Распознавание русских студий дубляжа (`studios.ts`):** добавлены `Movie Dubbing`, `Postmodern`, `New-Team`, `Amedia/Амедиа`, `Novamedia`, `RuDub/РуДаб`, `Мосфильм`, `Видеофильм`, `F-Films`, `DubMix`, `СВ-Дубль`, `Кириллица`, `Кинопоиск`, `Okko` — раздачи с `seleZen` и `NoName Club` без суффикса `RUS` теперь проходят фильтр русской озвучки.
- **Тесты (`torrent-watcher.test.ts`):** добавлены тесты на все 5 реальных раздач *Гарри Поттер / Harry Potter (2026) S01E01-02*, защиту от сборников фильмов и генерацию `buildFallbackSearchQueries`. Миграций БД и breaking changes нет.

## 2026-12-21 · fix/seasons-shiki-mal-enrichment-and-dedup · Исправление загрузки Shikimori/MAL и дедупликации на странице «Сезоны»

- **Загрузка сезонов без потерь и с обновлением токенов (`anime-season-service.ts`):**
  - Перед запросами каталога и оценок вызывается `IntegrationService.refreshTokenIfNeeded`, а публичные GraphQL-запросы Shikimori и AniList при 401/403 автоматически повторяются без заголовка `Authorization`; для MyAnimeList добавлен fallback на `X-MAL-CLIENT-ID`, `nsfw=true` с фильтрацией `rating !== 'rx'`, `limit=250` и пагинация `paging.next`.
  - В `fetchShikimoriSeason` добавлены `censored: false, rating: "!rx"` (исключается только хентай `rx`, но больше не пропадают обычные тайтлы вроде `61035` *Kininatteru Hito ga Otoko ja Nakatta*), расширен `kind` (`tv,ona,ova,movie,tv_special,special`) и пагинация до 4 страниц (до 200 тайтлов; аналогично в `fetchAniListSeason` + бережный rate-limit контроль и пауза 650–1500 мс между страницами).
  - Усилена устойчивость AniList: при `400/401/403/429` с Bearer-токеном выполняется анонимный fallback, при `429` с `Retry-After > 10с` прекращаются лишние повторы, при сбое на 2–4-й странице возвращаются уже собранные страницы, добавлен 24-часовой stale-кеш (`:stale:v3`), обратное batch-дообогащение `fetchAniListByMalIds` (`idMal_in`) и мгновенный локальный SQL-fallback из `anime_catalog` + `anime_service_ids`.
  - Добавлено batch-дообогащение `fetchShikimoriByMalIds` (чанками по 50 ID) для тайтлов из AniList/MAL с известным `malId`, у которых на Shikimori не проставлено поле `season`; для всех карточек с известным `malId` гарантированно заполняется прямая ссылка `urls.myanimelist`, а версия кеша сезонного каталога поднята до `v3`.
- **Усиленная дедупликация и совместимость ссылок (`anime-seasons.ts`, `seasonal-catalog-view.tsx`, `provider-links.ts`):**
  - В `mergeAndDeduplicateSeasonalAnime` добавлены нормализация CJK-маркеров сезона/кура (`第N期`, `第Nクール`), японской пунктуации, фонетической романизации (`ou↔o`, `uu↔u`, `ei↔e`), сопоставление подзаголовков без префикса франшизы (`Monster Strike: Mera×Death...` ↔ `Mera×Death...`) и строгие guard-проверки (разные `malId` и разные номера сезонов/частей/файлов никогда не склеиваются).
  - В `seasonal-catalog-view.tsx` поддержан поиск `seasonItem` по `externalIds` (старые ссылки вроде `?seasonItem=anilist:186822` открывают объединённую карточку `shikimori:61035`), упорядочены кликабельные чипы `Shiki / MAL / AL` и расширен поиск по всем `titleAliases`.
  - В `provider-links.ts` добавлен домен `shikimori.io`.
- **Тесты (`anime-seasons.test.ts`, `provider-links.test.ts`):** добавлены тесты на кейс `61035 / 186822`, слияние с префиксом франшизы (`Monster Strike: Mera×Death`), защиту от ложного слияния разных `malId` и `File 1 / File 3`, а также распознавание домена `shikimori.io`. Миграций БД и breaking changes нет.

## 2026-12-21 · fix/tmdb-ru-localization-refresh · Автообновление русской локализации TMDB (тайтлы и описания) в watchlist и модалках

- **Умный выбор русской локализации TMDB (`tmdb/client.ts`):** добавлен `resolveTmdbRussianLocalization` — при запросе `ru-RU` дополнительно забираются `translations` и `alternative_titles` (без лишних HTTP-запросов), подхватывая русские названия и описания из любых `ru-*` переводов и RU-альтернативных названий; пустые строки `""` нормализуются в `null`.
- **Обновление устаревших нелокализованных записей в `release_watchlist_entries` (`release-watchlist-refresh-service.ts`, `release-watchlist-service.ts`, `/api/releases/watchlist`, `/api/releases/content/[tmdbId]`):**
  - При загрузке `GET /api/releases/watchlist?lang=ru` записи без кириллического `titleRu` автоматически догружают появившуюся русскую локализацию из TMDB (с 6-часовым cooldown на тайтл и бюджетом 2.5с).
  - Периодический `ReleaseWatchlistRefreshService.refreshSchedules`, добавление в watchlist и открытие карточки релиза (`/api/releases/content/[tmdbId]`) также синхронизируют `titleRu`, `genreRu`, рейтинг и постер, никогда не затирая уже существующее русское название английским fallback.
- **Тесты (`releases-cache.test.ts`):** покрыты `resolveTmdbRussianLocalization` (`translations`, `alternative_titles`) и `buildLocalizedMetadataPatch` (обновление на кириллицу и защита от даунгрейда). Миграций БД и breaking changes нет.

## 2026-12-21 · feat/my-week-full-week-button · Кнопка «Неделя» на главной вкладке «Моя неделя»

- **«Моя неделя» (`my-week-view.tsx`, `docs/NAVIGATION_ARCHITECTURE.md`):** первой кнопкой в полосе календаря добавлена кнопка «Неделя» с общим счётчиком событий недели (8-кнопочная сетка `4×2` на мобильных и `8×1` на десктопе, унифицированная с `/anime`); по умолчанию без `?date=` отображается вся неделя с указанием дня недели/даты в карточках, списке и режиме «В фокусе», а при пустом выбранном дне доступна кнопка возврата ко всей неделе. Миграций БД и breaking changes нет.

## 2026-12-18 · fix/url-navigation-reactivity-and-modal-cleanup · Исправление реактивности кликов по модалкам/вкладкам/датам и исключение наложения query-параметров

- **Реактивность `useSearchParams()` в Next.js 15 (`use-url-query-sync.ts`):** убрано копирование внутренних ключей Next.js (`__NA`, `_N`, `__PRIVATE_NEXTJS_INTERNALS_TREE`) в `history.pushState`/`replaceState` внутри `updateUrl` — ранее наличие `__NA: true` заставляло патч App Router пропускать `applyUrlFromHistoryPushReplace`, из-за чего модалки, вкладки и переключения дней реагировали только после F5.
- **Исключение наложения query-параметров (`use-url-query-sync.ts`, `my-week-view.tsx`, `schedule-view.tsx`, `releases-dashboard-view.tsx`, `games-releases-view.tsx`):** добавлен хелпер `clearModalParams`, который очищает все остальные модальные параметры (`entry`, `game`, `tab`, `selected`, `seasonItem`, `torrent`, `panel`) при открытии другой модалки, выборе другой даты/секции/месяца или переключении страницы.
- **Тесты и документация (`url-query.test.ts`, `docs/NAVIGATION_ARCHITECTURE.md`):** добавлен регрессионный тест отсутствия наложения параметров при смене даты и переключении модалок. Миграций БД и breaking changes нет.

## 2026-12-18 · feat/navigation-url-state-and-anime-sync · Согласованное обновление аниме и единая навигация по URL во всех 23 маршрутах

- **Исправление сохранения аниме и гонок (`anime-entry-queue.ts`, `use-anime-entry.ts`, `anime-detail-modal.tsx`, `anime-card.tsx`, `use-mark-episode.tsx`, `schedule-view.tsx`, `my-week-view.tsx`, `profile-collection-section.tsx`):**
  - Введена очередь сериализации и объединения PATCH-изменений `EntryPatchQueue` по `userRateId` с версионированием (отбрасывание устаревших фоновых чтений), откатом к подтверждённому снимку при ошибке и кнопкой «Повторить».
  - Заменён узкий `onEpisodesUpdate` на `onEntryChanged(entry)` + общую публикацию `usePublishAnime` в React Query кеши `['my-week', 'anime']` и `['profile', 'collection']` (сразу обновляются серии, личная оценка, статус, избранное, заметки и состояние синхронизации).
  - Открытая модалка берёт актуальные данные из живого списка и удерживает подтверждённый снимок, если запись выпала из фильтра после смены статуса.
- **Единый механизм URL и истории (`url-query.ts`, `use-url-query-sync.ts`, `platform-shell.tsx`, `schedule-filters.tsx`):**
  - Добавлены валидаторы календарных дат `isValidDateKey`, `diffDateKeys` (UTC/DST-безопасно), `parseDateDayInMonth`, `readEntryId`, `internalReturnPath`, `withQuery`.
  - В `updateUrl` сохраняется существующий `window.history.state` (совместимость с Next.js App Router), `useUrlDetail` разделяет `pushState` (открытие модалки/выбор дня/страницы) и `replaceState` (фильтры, дебаунс поиска, очистка 404/битых параметров без `history.back()`).
- **Покрытие всех маршрутов (`my-week-view.tsx`, `schedule-view.tsx`, `seasonal-catalog-view.tsx`, `releases-dashboard-view.tsx`, `releases-discover-view.tsx`, `releases-module-context.tsx`, `games-catalog-view.tsx`, `games-library-view.tsx`, `games-releases-view.tsx`, `game-detail-modal.tsx`, `torrents-watchlist-view.tsx`, `torrent-watchlist-card.tsx`, `profile-collection-section.tsx`, `app/{games,releases,settings,profile,anime,seasons,login,register}/page.tsx`, `login-form.tsx`, `register-form.tsx`, `protected-route.tsx`, `settings/{integrations,notifications}`):**
  - Сохранение абсолютной даты `YYYY-MM-DD` (в часовом поясе профиля), режима отображения, фильтров и баннер «К текущей неделе» для дат вне 7-дневного окна на `/`, `/anime`, `/releases/dashboard`.
  - Прямые ссылки на модалки и вкладки (`?entry=`, `?selected=movie:ID|show:ID`, `?game=&tab=`, `?seasonItem=`, `?torrent=`, `?panel=`), подъём `TorrentWatchlistDetailModal` на уровень списка (работает для любой страницы пагинации), согласование `month` и `date` в календаре игр, якоря секций настроек (`#igdb`, `#shikimori`, `#anilist`, `#myanimelist`, `#sync-queue`, `#telegram`) и безопасное сохранение `returnTo` через `/login` и `/register`.
- **Тесты и документация (`url-query.test.ts`, `anime-entry-state.test.ts`, `docs/NAVIGATION_ARCHITECTURE.md`):** добавлены модульные тесты валидации дат, часовых поясов, URL-сериализации, очереди PATCH/coalescing, отбрасывания устаревших фоновых чтений, отката и повтора. Миграций БД и breaking changes нет.

## 2026-12-17 · feat/multi-filters-and-game-media-modals · Гибкие мультифильтры во всех разделах, лайтбокс изображений и 80% видео-модалка в играх

- **Единый мультиселект и URL-синхронизация (`multi-select-filter.tsx`, `url-query.ts`, `shared/index.ts`):** создан переиспользуемый компонент `<MultiSelectFilter>` (варианты `default` и `overlay`, встроенный поиск для длинных списков, счётчики, бейдж количества выбранных значений, быстрый сброс) и утилиты `parseMultiParam`, `parseMultiIntParam`, `serializeMultiParam`, `toggleMultiValue` с обратной совместимостью старых одиночных URL-параметров.
- **Игры (`igdb/client.ts`, `game-service.ts`, `/api/games`, `/api/games/library`, `games-catalog-view.tsx`, `games-releases-view.tsx`, `games-library-view.tsx`):** поддержан выбор нескольких платформ и жанров в каталоге (Apicalypse `platforms = (...)` / `genres = (...)`), в календаре релизов (добавлен также мультифильтр жанров) и в личной библиотеке (мультистатусы + независимое «Избранное» + мультиплатформы + мультижанры в SQL/JSONB).
- **Релизы (`tmdb/cache-keys.ts`, `tmdb/client.ts`, `releases-request.ts`, `release-catalog-aggregator.ts`, `modules/releases/*`, `releases-discover-view.tsx`, `releases-watchlist-view.tsx`):** поддержан выбор нескольких жанров в каталоге TMDB (`with_genres` с OR-семантикой `|` и маппингом movie/tv) и мультивыбор статусов и жанров в «Моём списке».
- **Аниме, Сезоны, Торренты и Профиль (`/api/user/anime`, `library-filters.ts`, `schedule-filters.tsx`, `seasonal-catalog-view.tsx`, `torrents-watchlist-view.tsx`, `profile-collection-section.tsx`, `messages/{ru,en}.json`):**
  - В расписании аниме добавлен мультивыбор статусов, расширенный набор из 16 жанров (с EN↔RU синонимами для Shikimori/AniList/MAL), мультиформаты и несколько студий через запятую.
  - В «Сезонах» быстрые фильтры переведены на мультивыбор, добавлены мультифильтры жанров и форматов.
  - В «Торрентах» добавлены мультифильтры типов, качества, локализованной озвучки и жанров.
  - В «Профиле» выбор типов медиа (Аниме + Релизы + Игры) и статусов переведён на мультивыбор, добавлен общий мультифильтр жанров по коллекции.
- **Лайтбокс скриншотов и видео-модалка в карточке игры (`media-lightbox.tsx`, `game-detail-modal.tsx`):** исправлено увеличение скриншотов во вкладках «Обзор» и «Галерея» — открывается полноэкранный `ImageLightboxModal` в 1080p с масштабированием, стрелками, клавиатурной навигацией (`←`/`→`/`Esc`), свайпами и лентой миниатюр; трейлеры открываются в адаптивной модалке `VideoPlayerModal` (80% ширины на десктопе с сохранением 16:9 без обрезки, адаптивный размер для планшетов и портретного/ландшафтного мобильного, переключение между роликами внутри модалки).
- **Тесты (`url-query.test.ts`, `library-filters.test.ts`, `releases-cache.test.ts`):** добавлены unit-тесты мульти-параметров, RU↔EN синонимов жанров, мультипоиска студий и ключей кеша TMDB. Миграций БД и breaking changes нет.

## 2026-12-17 · feat/games-releases-and-profile-unification · Календарь релизов игр (`/games/releases`) со всеми 6 режимами, фикс загрузки игр и объединённая коллекция `/profile`

- **Страница «Игры → Релизы» (`/games/releases`, `/api/games/releases`, `listIgdbMonthlyReleases`, `GameService.listMonthlyReleases`, `games-releases-view.tsx`, `games-subnav.tsx`):** добавлен календарь игровых релизов месяца на данных IGDB (новые игры + крупные порты на новые платформы + гарантированное включение игр из библиотеки пользователя) с переключением месяцев, фильтрами (платформа, «Только из моего списка», «Без портов») и **единым иконочным переключателем всех 6 режимов**: Мозаичный календарь, Бенто-недели (по умолчанию, с раскрытием витрины дня), Постерные недели, Кадры (`16:9`), Постеры (`2:3`) и Список.
- **Фикс загрузки игр на «Моей неделе» и `/profile` (`my-week-view.tsx`, `profile-collection-section.tsx`, `/api/games/library`, `game-service.ts`):** исправлено чтение поля `items` из ответа `/api/games/library` (ранее ожидалось `entries`, из-за чего игры в статусе «Играю» не попадали в «Мою неделю», а `/profile?media=games` выглядел пустым); лимит `pageSize` поднят до 200; устранён сброс `?media=games` во время инициализации авторизации.
- **Объединение списков и статусов на `/profile` (`profile-collection-section.tsx`, `ru.json`, `en.json`):** аниме, фильмы/сериалы и игры объединены в единую общую сетку/список с живыми счётчиками по типам медиа, бейджами типа контента и унифицированными статусами (`В процессе`, `В планах`, `Завершено`, `На паузе`, `Брошено`).
- **Тесты (`games-releases.test.ts`):** покрыты разбор/сдвиг месяцев, построение календарной матрицы, дедупликация платформ и расчёт пропорций колонок `mosaic` и `bento`. Миграций БД и breaking changes нет.

## 2026-12-17 · feat/profile-avatar-and-games-week-profile · Аватар пользователя, игры в «Моей неделе» и на `/profile`

- **Аватар пользователя (`0019_user_avatar.sql`, `avatar.ts`, `user-service.ts`, `/api/user/profile/avatar`, `/api/user/avatar/[userId]`, `user-avatar.tsx`, `platform-shell.tsx`, `settings/profile/page.tsx`):** добавлена загрузка, обрезка до квадрата 256×256 на клиенте, серверная валидация по magic bytes (PNG/JPEG/WebP ≤ 256 КиБ, отклонение SVG/HTML), хранение в PostgreSQL (`users.avatar_data`, `avatar_mime`, `avatar_updated_at`), раздача с `X-Content-Type-Options: nosniff` и отображение в шапке, профиле и настройках.
- **Игры в «Моей неделе» (`game-service.ts`, `/api/games/library?scope=week`, `week-profile-helpers.ts`, `my-week-view.tsx`, `media-artwork.tsx`, `media-card.tsx`):** игры из библиотеки (`plan`, `playing`, `on_hold`) с точной датой релиза на текущей неделе попадают в календарь «Моей недели», а игры в статусе `playing` вне недели — в блок «Продолжить просмотр»; клик открывает `GameDetailModal`.
- **Игры на `/profile` (`profile/page.tsx`, `/api/user/profile/stats`, `profile-collection-section.tsx`):** при включённой интеграции IGDB добавлен компактный ряд карточек игровой статистики (пройдено, играю, в планах, наиграно / средняя оценка), фильтр типа медиа (`Все · Аниме · Релизы · Игры`, синхронизированный с `?media=...`), единый маппинг статусов и модалка `GameDetailModal`.
- **Локализация и тесты:** обновлены `apps/web/messages/{ru,en}.json`, добавлены тесты в `apps/web/tests/profile-avatar-and-week.test.ts`.
- **Миграции / откат:** additive-миграция `apps/web/drizzle/0019_user_avatar.sql` (nullable-поля `avatar_data`, `avatar_mime`, `avatar_updated_at` в `users`), применяется автоматически при старте; откат безопасен возвратом предыдущего образа без удаления столбцов.

## 2026-12-17 · fix/games-spotlight-trending-modal · Spotlight 3 мес, сортировка «Популярные новинки» и полировка модалки

- **Spotlight (2–3 мес):** окно `listIgdbSpotlightGames` сужено до 90 дней (fallback 180 дней), кеш поднят до `v2`.
- **Сортировка по умолчанию «Популярные новинки» (`trending`):** добавлена новая дефолтная сортировка каталога `/api/games` и `GamesCatalogView` (популярные релизы последних 12 месяцев); «Популярные за всё время» (`popular`) сохранена в списке.
- **Модалка (`game-detail-modal.tsx`, `igdb/client.ts`):** добавлен отсутствующий вертикальный отступ `py-2.5` у первой строки «Оценки AniSync» в блоке «Об игре», локализовано форматирование дат (`formatGameDate` вместо сырого ISO `YYYY-MM-DD`), исправлена нормализация `Series X|S` → `Xbox Series X|S`.

## 2026-12-17 · fix/games-ui-polish · Единый PlatformShell для /games, свежий Spotlight, чистые artworks и верстка модалки

- **Единый сервис (`apps/web/src/app/games/layout.tsx`):** страницы `/games/catalog` и `/games/library` обёрнуты в `ProtectedRoute` + `PlatformShell` (единая шапка AniSync, навигация, Ctrl+K поиск, уведомления, профиль и мобильный таббар).
- **Свежий блок «В центре внимания» (`igdb/client.ts`, `game-service.ts`, `/api/games`, `games-catalog-view.tsx`):** добавлена отдельная подборка `listIgdbSpotlightGames` по высокооценённым релизам последних ~18 месяцев (с кешем 30 мин), вместо старых игр из общей сортировки по числу оценок.
- **Фоны из чистых artworks (`pickBestArtworkBackdrop`):** запрашиваются `width`, `height`, `alpha_channel`, `animated` у `artworks`; отбрасываются логотипы с `alpha_channel=true` и вертикальные арты, при их отсутствии используется широкий игровой скриншот.
- **Верстка модалки и кнопка «Закрыть» (`dialog.tsx`, `game-detail-modal.tsx`):** кнопка закрытия смещена левее скроллбара (`right-4 top-3 z-30`) с аккуратной круглой подложкой и `focus-visible:ring-2`; карточки фактов в левой колонке модалки переведены на сетку `grid-cols-2` без переноса слова «Достижения». Миграций БД и breaking changes нет.

## 2026-12-17 · games-shared · Общий каталог IGDB

- Одно приложение Twitch на установку, включение в профиле, личное избранное, общая оценка AniSync и количество голосов. Устранены пропуски при равных датах, переведён жанр баннера, снято ограничение списка дат, добавлены слоты Redis и перенос прежних ключей.
- Изменены `apps/web/src/components/{games/*,settings/igdb-integration-card.tsx}`, `app/api/games/{route.ts,library/route.ts,library/[igdbId]/route.ts}` и `lib/{services/game-service.ts,integrations/igdb/client.ts,games/types.ts,db/schema.ts,crypto/secret-box.ts}` внутри `apps/web/src`, а также `apps/web/messages/{ru,en}.json`, `apps/web/tests/games-igdb.test.ts`, `apps/web/scripts/rotate-igdb.ts`, `docker-compose.yml`, `docs/{API_ARCHITECTURE,DB_ARCHITECTURE,CHANGELOG}.md`.
- Миграция `apps/web/drizzle/0018_game_favorites.sql` и `meta/_journal.json` добавляют флаг с начальным значением false и индекс. Выполнить до запуска новой версии. Для отката вернуть предыдущий образ без удаления столбца, сохранить ключи для обеих версий.

## 2026-12-17 · fix/games-igdb-final · Финальная доводка модуля «Игры · IGDB» (rate-limit, подтверждение удаления, словари, пагинация, тесты)

- **Строгий ограничитель IGDB (`igdb/client.ts`):** `enforceIgdbRateLimit` гарантирует получение разрешения (4 req/s) до отправки запроса и бросает `429 RATE_LIMITED` при исчерпании бюджета ожидания вместо обхода лимита.
- **Единое подтверждение удаления (`game-status-button.tsx`):** добавлен `AlertDialog` подтверждения удаления игры из меню карточки в каталоге и библиотеке (исключено случайное удаление оценок/часов/заметок).
- **Локализация и даты релизов (`dictionaries.ts`, `igdb/client.ts`, `game-detail-modal.tsx`):** добавлены словари перевода жанров, тематик, режимов, перспектив, языков и регионов IGDB для русской локали; в `releaseDatesByPlatform` сохраняются регион и точность даты (`day` / `month` / `quarter` / `year` / `tba`).
- **Пагинация и фасеты библиотеки (`game-service.ts`, `/api/games/library`, `games-library-view.tsx`):** добавлена серверная пагинация (`page`, `pageSize`, `hasMore`) и SQL-агрегация фасетов (`DISTINCT platform_name` и `jsonb_array_elements_text(genres)`).
- **Ротация ключей (`secret-box.ts`):** поддержана плавная ротация через `IGDB_ENCRYPTION_KEY_PREVIOUS` + fallback на `JWT_SECRET` при расшифровке.
- **Тесты (`games-igdb.test.ts`):** добавлены unit-тесты строгого rate-limiter, ротации ключей, словарей, дат с точностью/регионом и интеграционный PostgreSQL-тест (6 параллельных upsert, изоляция пользователей, 403 после отключения, сохранение библиотеки и пагинация). Миграций БД и breaking changes нет.

## 2026-12-17 · fix/games-igdb-hardening · Доработки модуля «Игры · IGDB» (P1 + P2)

- **Атомарное сохранение (`game-service.ts`):** `upsertLibraryEntry` переведён на `INSERT ... ON CONFLICT (user_id, igdb_id) DO UPDATE`, что полностью устраняет ошибку уникальности `23505` при параллельных запросах.
- **Единый контроль доступа:** при отключении IGDB (`user_game_settings.enabled = false`) все API библиотеки (`/api/games/library`, `/api/games/library/[igdbId]`) и страница `/games/library` возвращают закрытое состояние (`403 IGDB_DISABLED`), при этом библиотека сохраняется и остаётся доступной при временном сбое самого IGDB API.
- **Оптимизация библиотеки:** добавлен лёгкий `GET /api/games/library?summary=1` (`GROUP BY status`) для счётчика в каталоге, а фильтрация (`status`, `q`, `platform`, `genre`) и сортировка перенесены в SQL.
- **Клиент IGDB + Steam (`igdb/client.ts`):** добавлены распределённый rate-limiter через `checkRateLimit` (4 req/s на приложение), семафор (до 8 concurrent запросов), in-flight дедупликация запросов, ограничение размера `tokenCache`, а также поля из демо — `player_perspectives`, `release_dates` по платформам, дата релиза в Steam, поддержка геймпада, языки озвучки/субтитров/Steam и русское описание из Steam при `locale=ru`.
- **UI и модалка (`game-detail-modal.tsx`, `games-library-view.tsx`):** сброс состояния при переключении игры в модалке (исключено редактирование старой записи), подтверждение удаления из библиотеки, отображение всех новых блоков демо, полноценное состояние ошибки с кнопкой «Повторить» в библиотеке.
- **Docker / env:** добавлены `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET`, `IGDB_ENCRYPTION_KEY`, `GAMES_MODULE_ENABLED`, `NEXT_PUBLIC_GAMES_MODULE_ENABLED` в `.env.example`, `docker-compose.yml` и `apps/web/Dockerfile`; расширены тесты в `apps/web/tests/games-igdb.test.ts`. Миграций БД и breaking changes нет.

## 2026-12-17 · feat/games-igdb · Модуль «Игры · IGDB» и интеграция в /settings/integrations

- **БД и миграция:** добавлены таблицы `user_game_settings` (статус подключения и зашифрованные AES-256-GCM ключи с AAD-привязкой к `userId`) и `game_library_entries` (личная библиотека игр: статус, платформа, оценка 1–10, наигранные часы, заметки) в `apps/web/src/lib/db/schema.ts` и миграция `apps/web/drizzle/0017_games_igdb.sql`.
- **Интеграция IGDB + Steam:** реализованы `apps/web/src/lib/crypto/secret-box.ts`, клиент IGDB v4 + Twitch OAuth Client Credentials + best-effort обогащение Steam (системные требования ПК и достижения) в `apps/web/src/lib/integrations/igdb/client.ts` и `apps/web/src/lib/services/game-service.ts`.
- **API:** добавлены `/api/user/igdb` (`GET`/`PUT`/`DELETE` с проверкой доступа и rate-limit), `/api/games`, `/api/games/[igdbId]`, `/api/games/library`, `/api/games/library/[igdbId]`.
- **UI и настройки:** карточка подключения **«Игры · IGDB»** встроена прямо в `/settings/integrations` (`IgdbIntegrationCard`, отдельно от primary/secondary аниме-синхронизации); добавлен пункт «Игры» в `PlatformShell`, страницы `/games/catalog` (Hero-баннер «В центре внимания», поиск, фильтры с URL-синхронизацией) и `/games/library`, а также модалка подробностей `GameDetailModal` (Обзор, Галерея, Требования, Похожие, время прохождения, панель «Моя библиотека»).
- **Локализация и конфиг:** добавлены переводы `ru`/`en`, домен `images.igdb.com` и `*.steamstatic.com` в `next.config.ts`, юнит-тесты `apps/web/tests/games-igdb.test.ts`. Миграция `0017_games_igdb.sql` аддитивна, breaking changes нет.

## 2026-12-16 · fix/audit-wave3-p3 · Волна 3 аудита (M4, D4, R3, R4)

- **M4 (утечка таймеров тостов):** в `apps/web/src/hooks/use-toast.ts` `TOAST_REMOVE_DELAY` снижен с 1 000 000 мс до 5 000 мс, добавлена очистка таймеров при удалении/вытеснении тостов, исправлена лишняя переподписка `useEffect(..., [])`.
- **D4 (индексы БД):** добавлена миграция `apps/web/drizzle/0016_audit_indexes.sql` (зарегистрирована в `meta/_journal.json`) и обновлена схема `apps/web/src/lib/db/schema.ts`: удалены дублирующие уникальные индексы (`users_username_idx`, `users_email_idx`, `user_api_keys_key_hash_idx`), добавлены недостающие FK-индексы (`user_library_entries_anime_idx`, `user_entry_changes_user_idx`, `user_lists_anime_idx`, `notifications_anime_idx`, `torrent_notification_log_user_idx`) и индексы горячих выборок (`release_watchlist_tmdb_type_idx`, `torrent_watchlist_due_idx`).
- **R3 (устойчивость Redis и пула БД):** в `apps/web/src/lib/queue/redis.ts` и `queues.ts` разделены опции подключения — web-продюсеры и `pingRedis` используют `maxRetriesPerRequest: 3` и `connectTimeout: 5000`, а BullMQ workers/scheduler сохраняют `maxRetriesPerRequest: null`; в `apps/web/src/lib/db/index.ts` добавлены настраиваемые `DATABASE_POOL_MAX` и `DATABASE_STATEMENT_TIMEOUT_MS` (с обходом startup-параметра для PgBouncer `:6432`).
- **R4 (CI и документация):** в `.github/workflows/ci.yml` добавлены проверки новых таблиц/индексов и шаг `pnpm lint`; актуализированы `docs/DB_ARCHITECTURE.md` и `docs/COOLIFY_DEPLOY.md` (раздел бэкапов, DR-восстановления и RPO/RTO).
- Добавлены юнит-тесты `apps/web/tests/audit-wave3-p3.test.ts`. Миграция `0016_audit_indexes.sql` аддитивна/идемпотентна, breaking changes нет.

## 2026-12-16 · fix/audit-wave2-p2 · Волна 2 аудита (M1, M2, M3, D2, D3, R1, S4, S5)

- **M1 (история BullMQ):** в `apps/web/src/lib/queue/scheduler.ts` добавлены ограничения `removeOnComplete` (`age: 86400, count: 50`) и `removeOnFail` (`age: 7d, count: 100`) для всех repeatable-очередей.
- **M2 (rate-limiter):** в `apps/web/src/lib/api/rate-limit.ts` переход на атомарный Redis Lua-скрипт (`INCR` + `EXPIRE`), а в in-memory fallback добавлен жёсткий потолок ключей с троттлингом очистки и порционным вытеснением старейших записей.
- **M3 (in-process кеш):** в `apps/web/src/lib/cache/store.ts` убрана двойная JSON-сериализация и введён бюджет памяти (макс. 512 KiB на запись, 16 MiB общий, LRU-вытеснение).
- **D2 (дедупликация watchlist refresh):** `handleReleaseWatchlistRefreshJob` в `apps/web/src/lib/queue/workers.ts` теперь вызывает `ReleaseWatchlistRefreshService.refreshSchedules({ onlyStale: true })`.
- **D3 (батчевый retention):** `apps/web/src/lib/maintenance/retention.ts` переведён на батчевое удаление по 500 строк с лимитом времени 20 с и валидацией env-параметров; добавлена очистка старых `notifications`, `torrent_notification_log` и failed `sync_jobs`.
- **R1 (торрент-мониторинг):** в `torrent-watcher-service.ts` сортировка `scanDueItems()` переведена на `last_checked ASC NULLS FIRST` (новые записи больше не голодают), а `lastWatcherRunAt` сохраняется в общий Redis/cache; в `torrent-local-store.ts` добавлена дедупликация параллельных `reconcileStaleSchedules` по `userId`.
- **S4 (безопасность сессий и смены пароля):** в `user-service.ts` `changePassword` выполняется в `db.transaction`, новые токены сессий хранятся в БД как `sha256:<digest>` с обратной совместимостью (dual-read для старых сессий); `/api/auth/login` больше не возвращает raw `token` в JSON-теле (только HttpOnly cookie).
- **S5 (секреты и логи):** в `apps/web/src/lib/observability/logger.ts` настроен Pino `redact` для токенов/паролей/заголовков; в `.dockerignore` добавлены `.secrets` и приватные ключи; из `scheduler` в `docker-compose.yml` убраны лишние секреты провайдеров.
- Добавлены юнит-тесты `apps/web/tests/audit-wave2-p2.test.ts`. Миграций БД и breaking changes нет.

## 2026-12-16 · fix/audit-wave1-p1 · Волна 1 аудита (D1, S1, S2, S3)

- **D1 (сохранность дат релизов):** в `movie-digital-release-date-service.ts`, `release-schedule-date-service.ts` и `release-watchlist-refresh-service.ts` ошибки внешнего API отделены от достоверного отсутствия даты. При сбое провайдера сохранённые даты и `scheduleUpdatedAt` больше не затираются, пустой `null` не кешируется, а `UPDATE` защищён условием свежести `scheduleUpdatedAt`.
- **S1 (TLS PostgreSQL):** вынесен единый модуль `apps/web/src/lib/db/ssl.ts` (подключён в `db/index.ts` и `db/migrate.ts`). Режимы `verify-ca` и `verify-full` теперь строго проверяют сертификат (`rejectUnauthorized: true`) с поддержкой `PGSSLROOTCERT` / `DATABASE_SSL_CA` / `sslrootcert`.
- **S2 (критические зависимости):** обновлён `next` до `^15.5.31`, удалён неиспользуемый `patch-package` (и транзитивная цепочка `cross-spawn@7.0.6`), пересобран `pnpm-lock.yaml`.
- **S3 (изоляция приватного кеша):** в `apps/web/src/app/sw.ts` для всех `/api/*` задан `NetworkOnly` и очистка устаревшего кеша `apis` при активации/сообщении `CLEAR_PRIVATE_CACHES`; в `auth-context.tsx` при выходе и смене аккаунта очищаются React Query и Cache Storage.
- Добавлены юнит-тесты `apps/web/tests/audit-wave1-p1.test.ts`. Миграций БД и breaking changes нет.

## 2026-12-15 · feat/url-query-state-readme · URL query-параметры для фильтров/поиска/пагинации и обновление README

- Добавлена синхронизация поиска, фильтров, сортировки, вида карточек и пагинации с query-параметрами URL (`useSyncUrlQuery`, `url-query.ts`) на страницах `/releases/discover`, `/releases/watchlist`, `/torrents`, `/seasons` и `/profile`. Дефолтные значения удаляются из URL для чистоты ссылок, при этом посторонние параметры сохраняются.
- Актуализирован `README.md` под текущую архитектуру и возможности AniSync (единая дизайн-система, cookie-based i18n, сезонный каталог, трекер сериалов, нативные Telegram Bot API 10.5 Rich Messages, выборочное обновление метаданных).
- Добавлены юнит-тесты `apps/web/tests/url-query.test.ts`. Миграций БД и breaking changes нет.

## 2026-12-15 · feat/torrents-titles-field · Отдельное поле обновления названий и отключение TG-уведомлений об ошибках

- Отключена отправка уведомлений в Telegram при сбоях мониторинга (`MonitorUnavailable` теперь только логируется в `torrent-watcher-service.ts`).
- Выделено отдельное поле `titles` («Названия») в выборочном обновлении метаданных торрентов (`schema.ts`, `torrent-metadata-refresh-service.ts`, `torrent-metadata-refresh-settings.tsx`, `messages/{ru,en}.json`, `tests/torrent-metadata-refresh.test.ts`); поле `details` теперь отвечает только за год премьеры, хронометраж и тип контента.
- Миграций БД и breaking changes нет. Откат — предыдущий образ web и worker.

## 2026-12-15 · fix/telegram-db-sync · Исправление обновления раздач в БД и живой предпросмотр из БД + TMDB

- Исправлено обновление раздач в БД при смене `infoHash` (`btih`) на трекере: поиск `existing` в `torrent_releases` теперь идёт также по стабильным алиасам/трекер-ID, при обновлении перезаписываются `infoHash`, `title`, `size`, `currentEpisode`, `totalEpisodes`, `lastUpdate`, а в `torrent_watchlist` обновляются `pinnedReleaseTitle`, `pinnedReleaseKey` и `pinnedReleaseAliases`.
- `resolveReleaseSummary` сортирует `latestRelease` по `COALESCE(last_update, created_at) DESC`. Ручная отправка `notifyRelease` синхронизирует релиз в `torrent_releases` и `pinnedReleaseTitle`.
- `notifyChannels` сверяет устаревший/отстающий прогресс сезона через TMDB (`getShowEpisodeProgress`) и сохраняет актуальные `airedEpisodes` / `seasonEpisodeCount` обратно в `torrent_watchlist`.
- `GET/POST /api/user/telegram/test` и `TelegramPreview` по умолчанию используют реальные записи пользователя из `torrent_watchlist` + `torrent_releases` + свежие данные TMDB (с возможностью переключиться на любой тайтл из мониторинга или на демо-сценарии).
- Файлы в `apps/web`: `src/lib/services/torrent-watcher-service.ts`, `src/lib/services/torrent-local-store.ts`, `src/lib/integrations/telegram/live-sample.ts`, `src/app/api/user/telegram/test/route.ts`, `src/components/telegram-preview.tsx`, а также `docs/CHANGELOG.md` и `docs/API_ARCHITECTURE.md`.
- Миграций БД и breaking changes нет. Откат — предыдущий образ web и worker.

## 2026-12-15 · feat/telegram-native-rich · Нативные Telegram Bot API 10.5 Rich Messages (A/B/C + предпросмотр)

- Полностью удалена генерация JPEG-карточек (`premium-card.ts`, `sharp`, шрифт `Manrope.ttf`, `attach://card` / multipart). Единственным изображением в сообщении остаётся оригинальный backdrop TMDB (или постер).
- Внедрена модульная архитектура нативных Rich Messages: `types.ts`, `normalize.ts`, `blocks/{cover,heading,metadata,description,progress,specifications,audio-details,release-details,actions}.ts`, `templates/{cinematic,editorial,dense}.ts`, `layout.ts`, `rich-message.ts`, `prepare.ts`, `bot.ts`.
- Поддержаны все 3 варианта оформления (A — Cinematic, B — Editorial, C — Dense с обратной совместимостью `premium`/`standard`/`compact`), 4 шкалы прогресса (`color`, `mono`, `line`, `numbers` + `auto`) и все 11 сценариев уведомлений.
- В `/settings/notifications` и `TelegramPreview` добавлены настройки варианта и шкалы прогресса, сравнение всех 3 вариантов, выбор из 11 сценариев, переключение светлой/тёмной темы Telegram, узкий мобильный режим, просмотр/копирование точного JSON `sendRichMessage` и тестовая отправка.
- Файлы в `apps/web`: `src/lib/integrations/telegram/**`, `src/lib/services/torrent-watcher-service.ts`, `src/lib/types.ts`, `src/app/api/user/settings/route.ts`, `src/app/api/user/telegram/test/route.ts`, `src/app/settings/notifications/page.tsx`, `src/components/telegram-preview.tsx`, `tests/telegram-rich-messages.test.ts`, а также `docs/API_ARCHITECTURE.md`, `docs/modules/TORRENTS_ARCHITECTURE.md`, `docs/CHANGELOG.md`.
- Миграций БД и breaking changes нет (`notification_preferences` хранится в JSONB, legacy-значения стилей маппятся автоматически). Откат — предыдущий образ web и worker.

## 2026-12-15 · fix/telegram-rich · Уведомления NightWatcher

- Исправлены блоки Bot API, общий шаблон ручной и автоматической доставки, разбор серий и дорожек. Добавлены предупреждение о сбое поиска, предпросмотр пяти событий в трёх стилях и пробная отправка с указанием формата. Причина изменения — потеря содержания и оформления при отклонении Rich Message.
- Новые ссылки загрузки зашифрованы. Ссылки со старой подписью для разрешённых адресов поддерживаются до истечения срока. Миграций нет. При откате web и worker на предыдущую сборку ссылки v2 перестанут открываться, поэтому следует сохранить обработчик v2 до истечения выданных ссылок.

Изменённые файлы в `apps/web`

- `src/lib/integrations/telegram/{bot,download-token,episode,layout,rich-message}.ts`, `src/lib/services/torrent-watcher-service.ts`, `src/lib/torrents/watcher/{filters,studios}.ts`
- `src/app/api/torrents/dl/[token]/route.ts`, `src/app/api/user/settings/route.ts`, `src/app/api/user/telegram/test/route.ts`
- `src/app/settings/notifications/page.tsx`, `src/components/telegram-preview.tsx`, `tests/telegram-rich-messages.test.ts`

Обновлены `docs/API_ARCHITECTURE.md`, `docs/modules/TORRENTS_ARCHITECTURE.md` и `docs/CHANGELOG.md`.

## 2026-12-14 · fix/demo-parity · Перенос действий из демо и исправления интерфейса

- Выбор из общего поиска открывает нужный тайтл. Неделя и профиль объединяют аниме и релизы. Карточки адаптируют действия к доступной ширине. Расписание получило фильтры и планы, сезоны учитывают URL и позволяют менять статус.
- Исправлены запросы отметки серии, перевод статусов и переполнение элементов управления. Добавлены отмена смены статуса релиза и паузы мониторинга, повтор загрузки, подтверждение удаления аккаунта и однократное раскрытие ключа в диалоге.
- Добавлены статус «Отложено», сохранение последней серии и сезона, фильтр жанра, сортировка по названию, переход на IMDb, получение доступных раздач через сервер и настройки групп уведомлений.
- Миграция `0014_release_progress.sql` применяется при штатном запуске web. Старые запросы смены статуса поддерживаются. Для отката вернуть предыдущую сборку, сохранив колонки. Перед откатом проверить наличие статуса `on_hold`, который старый интерфейс не распознаёт. Данные не удалять.

Изменённые файлы

- `apps/web/drizzle/0014_release_progress.sql`, `apps/web/drizzle/meta/_journal.json`, `apps/web/messages/en.json`
- `apps/web/messages/ru.json`, `apps/web/public/offline.html`, `apps/web/src/app/api/releases/content/imdb/route.ts`
- `apps/web/src/app/api/releases/watchlist/[id]/route.ts`, `apps/web/src/app/api/releases/watchlist/route.ts`, `apps/web/src/app/api/torrents/releases/[imdbId]/download/route.ts`
- `apps/web/src/app/api/user/settings/route.ts`, `apps/web/src/app/globals.css`, `apps/web/src/app/settings/account/page.tsx`
- `apps/web/src/app/settings/api-keys/page.tsx`, `apps/web/src/app/settings/integrations/page.tsx`, `apps/web/src/app/settings/notifications/page.tsx`
- `apps/web/src/components/add-anime-dialog.tsx`, `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/src/components/global-search-dialog.tsx`
- `apps/web/src/components/profile/profile-collection-section.tsx`, `apps/web/src/components/releases/release-content-card.tsx`, `apps/web/src/components/releases/release-detail-modal.tsx`
- `apps/web/src/components/releases/release-progress.tsx`, `apps/web/src/components/releases/release-scope.tsx`, `apps/web/src/components/releases/releases-dashboard-view.tsx`
- `apps/web/src/components/releases/releases-discover-view.tsx`, `apps/web/src/components/releases/releases-watchlist-view.tsx`, `apps/web/src/components/schedule-filters.tsx`
- `apps/web/src/components/schedule-view.tsx`, `apps/web/src/components/seasonal-catalog-view.tsx`, `apps/web/src/components/shared/episode-progress-meter.tsx`
- `apps/web/src/components/shared/media-card.tsx`, `apps/web/src/components/shared/page-primitives.tsx`, `apps/web/src/components/sync-queue-panel.tsx`
- `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`, `apps/web/src/components/torrents/torrent-watchlist-card.tsx`, `apps/web/src/components/torrents/torrent-watchlist-detail-modal.tsx`
- `apps/web/src/components/torrents/torrents-watchlist-view.tsx`, `apps/web/src/components/ui/dialog.tsx`, `apps/web/src/components/week/my-week-view.tsx`
- `apps/web/src/hooks/use-mark-episode.tsx`, `apps/web/src/hooks/use-undo-toast.tsx`, `apps/web/src/lib/anime-seasons.ts`
- `apps/web/src/lib/api/releases-request.ts`, `apps/web/src/lib/db/schema.ts`, `apps/web/src/lib/external-api/schedule-window.ts`
- `apps/web/src/lib/integrations/tmdb/client.ts`, `apps/web/src/lib/services/anime-season-service.ts`, `apps/web/src/lib/services/notification-hub-service.ts`
- `apps/web/src/lib/services/release-catalog-aggregator.ts`, `apps/web/src/lib/services/release-watchlist-service.ts`, `apps/web/src/lib/services/torrent-facade.ts`
- `apps/web/src/lib/services/torrent-local-store.ts`, `apps/web/src/lib/services/torrent-watcher-service.ts`, `apps/web/src/lib/torrents/types.ts`
- `apps/web/src/lib/types.ts`, `apps/web/src/modules/releases/api.ts`, `apps/web/src/modules/releases/hooks.ts`
- `apps/web/src/modules/releases/query-keys.ts`, `apps/web/src/modules/releases/types.ts`, `apps/web/src/modules/releases/utils.ts`
- `apps/web/tests/anime-seasons.test.ts`, `apps/web/tests/release-progress.test.ts`, `apps/web/tests/releases-loading.test.ts`
- `docs/API_ARCHITECTURE.md`, `docs/CHANGELOG.md`, `docs/DB_ARCHITECTURE.md`
- `docs/modules/ANIME_ARCHITECTURE.md`, `docs/modules/RELEASES_ARCHITECTURE.md`, `docs/modules/TORRENTS_ARCHITECTURE.md`
- `docs/openapi/external-v1.yaml`, `docs/openapi/releases.yaml`

## 2026-12-14 (feat/unified-redesign-i18n-rich-tg: редизайн по единой системе, cookie i18n без /ru /en, фикс дедупликации сезонов, TMDB textless backdrops и Telegram Rich Messages)

**Файлы:**
- `apps/web/src/lib/anime-seasons.ts`, `apps/web/src/lib/services/anime-season-service.ts`, `apps/web/tests/anime-seasons.test.ts`
- `apps/web/src/lib/i18n/locale.ts`, `apps/web/i18n/request.ts`, `apps/web/src/middleware.ts`, `apps/web/src/navigation.ts`, `apps/web/src/app/api/locale/route.ts`, `apps/web/tests/i18n-locale.test.ts`
- `apps/web/src/app/**` (миграция маршрутов из `[locale]` в корень, новая главная `/` «Моя неделя», `/anime`)
- `apps/web/src/app/globals.css`, `apps/web/tailwind.config.ts`, `apps/web/src/components/providers/theme-provider.tsx`, `apps/web/src/components/platform-shell.tsx`, `apps/web/src/components/global-search-dialog.tsx`
- `apps/web/src/lib/integrations/tmdb/backdrops.ts`, `apps/web/src/app/api/media/backdrop/route.ts`, `apps/web/tests/tmdb-backdrops.test.ts`
- `apps/web/src/components/shared/**`, `apps/web/src/components/week/my-week-view.tsx`
- `apps/web/src/components/brand-logo.tsx`, `apps/web/src/components/schedule-view.tsx`, `apps/web/src/components/seasonal-catalog-view.tsx`, `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/src/components/releases/*`, `apps/web/src/components/torrents/torrent-watchlist-card.tsx`, `apps/web/src/components/torrents/torrents-watchlist-view.tsx`, `apps/web/src/components/torrents/torrent-watchlist-detail-modal.tsx`
- `apps/web/src/lib/integrations/telegram/download-token.ts`, `apps/web/src/lib/integrations/telegram/rich-message.ts`, `apps/web/src/lib/integrations/telegram/bot.ts`, `apps/web/src/app/api/torrents/dl/[token]/route.ts`, `apps/web/tests/telegram-rich-messages.test.ts`
- `apps/web/src/app/profile/page.tsx`, `apps/web/src/app/settings/layout.tsx`, `apps/web/src/app/settings/appearance/page.tsx`, `apps/web/src/app/settings/notifications/page.tsx`, `apps/web/src/app/login/page.tsx`, `apps/web/src/app/register/page.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`

**Причины:** унификация дизайна и переиспользуемых компонентов по всему проекту, переход на чистые URL без `/ru` и `/en`, устранение дублей в сезонном каталоге, чистые фоны TMDB без текста и переход уведомлений Telegram на Bot API 10.1 (`sendRichMessage`) с безопасными ссылками скачивания.

**Изменения:**
1. **Дедупликация «Сезонов»:** добавлены сбор всех алиасов (`ru/en/romaji/native/synonyms`), каноническая нормализация сезонов (`3rd Season` / `Season 3` / `III` / `3` → `s3`), компактные ключи без пробелов и переиндексация после слияния.
2. **Мультиязычность без `/ru` `/en`:** маршруты перенесены в корень `src/app/`, локаль определяется через cookie `anisync_locale` → настройки профиля → `Accept-Language` → `en`; старые `/ru/*` и `/en/*` редиректятся с `308`.
3. **Единая дизайн-система и оболочка:** палитра `#101016`/`#1a1b24`, акценты `--iris`/`--mint`, шрифт `Manrope`, `ThemeProvider` (`dark/light/system`), единая шапка `PlatformShell`, мобильный таббар и глобальный поиск `Ctrl+K`.
4. **Shared-примитивы и TMDB textless backdrops:** созданы `MediaCard`, `MediaRow`, `MediaDetailDialog`, 9-состояний `EpisodeProgressMeter`, `MediaArtwork` с blur-fallback, `StateBlock`, а также серверный резолвер чистых TMDB backdrops (`iso_639_1 === null`, кеш 7 дней).
5. **Главная «Моя неделя» (`/`):** 7-дневный календарь (аниме + релизы), 4 режима (`В фокусе`, `Список`, `Кадры`, `Постеры`), Hero-карточка + Agenda и «Продолжить просмотр» с Undo-тостом.
6. **Telegram Rich Messages (Bot API 10.1):** `buildTorrentRichMessagePayload` (`compact`/`standard`/`premium`), `sendTelegramRichMessage` с fallback на `sendPhoto`, подписанные временные ссылки `/api/torrents/dl/[token]` (HMAC-SHA256) без раскрытия API-ключа Prowlarr и настройки оформления в `/settings/notifications`.
7. **Полный перенос демо, логотип из фавикона и выбор шрифтов:** единый `BrandLogo` (вектор из `public/logo.svg`) в шапке и на `/login`/`/register`, выбор 5 кириллических шрифтов в `/settings/appearance` (`Manrope`, `Sofia Sans`, `Inter`, `Plus Jakarta Sans`, `Rubik`), полный перенос `/anime`, `/seasons`, `/releases/*`, `/torrents`, `/profile` и `/settings/*` на `PlatformShell`, `MediaCard`/`MediaRow`, `MediaDetailDialog`, `DateRail`, `SeasonNav` и `EpisodeProgressMeter`.
8. **Глобальный аудит 100% соответствия демо, фикс длинных названий и TMDB backdrops на аниме:**
   - Устранён конфликт `line-clamp-2 block` в `MediaCard` и `AnimeCard`; для длинных названий реализован Вариант A (строго 2 строки поверх арта + всплывающий тултип с полным названием при наведении и безопасный отступ от верхних бейджей).
   - Улучшен поиск чистых TMDB backdrops для аниме (`buildTmdbSearchQueries` снимает суффиксы сезонов и добавляет префикс до `:`, ранжирование с приоритетом Animation/JP, fallback `tv` → `movie`, ленивая подгрузка в `MediaCard` через `IntersectionObserver`).
   - `/torrents` полностью пересобран по демо: `.health`-баннер, тулбар с диалогами «По IMDb ID» и «Автообновление», `ViewModeSwitch` (`Кадры/Постеры/Список`), карточки на `MediaCard`/`MediaRow` и модалка на `MediaDetailDialog`.
   - `/profile` дополнен секциями «Моя коллекция» (с фильтрами, видами и модалкой) и «В планах на сезоны».
   - `/releases/dashboard`, `/releases/discover`, `/releases/watchlist`, 5 оставшихся страниц `/settings/*`, мобильный `<select>` в `SidebarNav` и `public/offline.html` приведены к единой дизайн-системе.
9. **Посезонный и поэпизодный трекер сериалов (Релизы + Моя неделя):**
   - Миграция `0015_release_watched_progress.sql`: добавлены `watched_progress` (`jsonb`), `aired_episodes_total` и `total_seasons` в `release_watchlist_entries`.
   - `getContentDetail` теперь возвращает список сезонов (`aired` / `airing` / `announced`) с количеством вышедших и анонсированных сезонов и серий; добавлен эндпоинт `GET /api/releases/content/[tmdbId]/season/[seasonNumber]`.
   - В модалке сериала (`ReleaseProgress`) можно отмечать как отдельные вышедшие серии (невышедшие заблокированы с датой выхода), так и целые сезоны одним кликом; «Продолжить просмотр» в «Моей неделе» точно считает непросмотренные вышедшие серии для всех сезонов (включая 1-й).

## 2026-12-11 (feat/seasons-and-discover-search-pagination: сезонный каталог аниме и пагинация поиска релизов)

**Файлы:**
- `apps/web/src/lib/anime-seasons.ts`
- `apps/web/src/lib/services/anime-season-service.ts`
- `apps/web/src/app/api/user/anime/season/route.ts`
- `apps/web/src/components/seasonal-catalog-view.tsx`
- `apps/web/src/app/[locale]/seasons/page.tsx`
- `apps/web/src/components/schedule-view.tsx`
- `apps/web/src/lib/integrations/tmdb/client.ts`
- `apps/web/src/app/api/releases/content/search/route.ts`
- `apps/web/src/modules/releases/api.ts`
- `apps/web/src/modules/releases/hooks.ts`
- `apps/web/src/components/releases/releases-discover-view.tsx`
- `apps/web/messages/ru.json`, `apps/web/messages/en.json`
- `apps/web/tests/anime-seasons.test.ts`
- `docs/CHANGELOG.md`

**Причины:** требовалась страница просмотра аниме на следующий сезон (в духе AniChart) с привязкой к основному источнику пользователя и отображением статусов/оценок из библиотеки (продолжения, отложенные, брошенные или недосмотренные предыдущие сезоны), а также пагинация результатов поиска в `/ru/releases/discover`.

**Изменения:**
1. Добавлена пагинация поиска в `/ru/releases/discover` (`GET /api/releases/content/search?page=N`, `useInfiniteQuery`, кнопка «Загрузить ещё» и дедупликация результатов).
2. Реализован сервис `AnimeSeasonService` и эндпоинт `GET /api/user/anime/season`: сезонный каталог собирается параллельно **со всех подключённых к учётке источников** (`shikimori`, `anilist`, `myanimelist`) с дедупликацией по `malId` и нормализованному названию и объединением связей `prequels`, а пользовательские статусы и оценки берутся строго из **основного источника** (`user.settings.primaryService`) + локальных изменений.
3. Создана страница `/[locale]/seasons` (`SeasonalCatalogView`) и кнопка «Сезоны» на странице расписания аниме: переключение сезонов (по умолчанию открывается следующий сезон), отображение источников каталога и основного источника списка, быстрые фильтры, бейджи статуса и личной оценки предыдущего сезона, добавление в «Запланировано» в 1 клик.
4. Добавлен компонент семантического прогресс-бара `AnimeEpisodeProgressBar` с 9 цветовыми состояниями (`completed`, `ahead`, `finale_ready`, `penultimate`, `binge_behind` +2+, `one_ready`, `caught_up`, `not_aired`, `unknown`), двуслойной полосой прогресса (вышедшие + просмотренные серии) и маркером границы вышедших серий; интегрирован в `AnimeCard`, `AnimeDetailModal` и `SeasonalCatalogView`.
5. Добавлены unit-тесты в `tests/anime-seasons.test.ts` и `tests/anime-episodes-and-discover-search.test.ts`.

**Миграции и совместимость:** миграции БД не требуются. Breaking changes нет.

**Откат:** откатить релиз `web`.

## 2026-12-11 (feat/anime-aired-episodes-and-discover-search: вышедшие серии в расписании аниме и свободный поиск в каталоге релизов)

**Файлы:**
- `apps/web/src/lib/types.ts`
- `apps/web/src/lib/anime-episodes.ts`
- `apps/web/src/lib/integrations/providers.ts`
- `apps/web/src/components/schedule-view.tsx`
- `apps/web/src/components/anime-card.tsx`
- `apps/web/src/components/anime-detail-modal.tsx`
- `apps/web/src/lib/integrations/tmdb/client.ts`
- `apps/web/src/modules/releases/api.ts`
- `apps/web/src/modules/releases/hooks.ts`
- `apps/web/src/components/releases/releases-discover-view.tsx`
- `apps/web/messages/ru.json`, `apps/web/messages/en.json`
- `apps/web/tests/anime-episodes-and-discover-search.test.ts`
- `docs/CHANGELOG.md`

**Причины:** на странице расписания аниме и в модалке подробностей не отображалось число уже вышедших серий, из-за чего можно было отмечать просмотр наперёд; поиск в `/ru/releases/discover` отфильтровывал часть жанров (мультфильмы, документалки и т.д.) и дублировал строку поиска на мобильных устройствах.

**Изменения:**
1. Добавлено поле `episodesAired` в тип `Anime`, вычисление вышедших серий в AniList-провайдере (`nextAiringEpisode.episode - 1`) и общий хелпер `resolveAiredEpisodesCount` / `getAnimeEpisodeWatchState`.
2. В `ScheduleView`, `AnimeCard` и `AnimeDetailModal` выведено количество вышедших серий, двойной прогресс-бар (вышедшие + просмотренные серии), индикатор доступных новых серий (`+N`) и предупреждение при отметке наперёд.
3. В `searchContent` (`tmdb/client.ts`) снято ограничение `isAllowedCatalogGenreIds`, чтобы поиск в `/ru/releases/discover` работал отдельным запросом без фильтрации жанров и категорий; добавлена отмена устаревших запросов через `AbortSignal`.
4. В `ReleasesDiscoverView` устранён дубль строки поиска на мобильных, добавлена кнопка очистки, немедленный поиск по Enter и кнопка повтора при ошибке поиска.
5. Добавлены unit-тесты в `tests/anime-episodes-and-discover-search.test.ts`.

**Миграции и совместимость:** миграции БД не требуются (`episodes_aired` уже присутствует в `anime_catalog`). Breaking changes нет.

**Откат:** откатить релиз `web`.

## 2026-11-30 (feat/torrents-episodes-and-selective-refresh: прогресс вышедших серий и исправление выборочного обновления метаданных)

**Файлы:**
- `apps/web/src/lib/db/schema.ts`
- `apps/web/drizzle/0013_torrent_watchlist_episode_progress.sql`
- `apps/web/drizzle/meta/_journal.json`
- `apps/web/src/lib/torrents/types.ts`
- `apps/web/src/lib/torrents/episode-progress.ts`
- `apps/web/src/lib/integrations/tmdb/client.ts`
- `apps/web/src/lib/services/torrent-metadata-refresh-service.ts`
- `apps/web/src/lib/services/torrent-local-store.ts`
- `apps/web/src/lib/services/torrent-facade.ts`
- `apps/web/src/app/api/torrents/watchlist/[id]/refresh/route.ts`
- `apps/web/src/app/api/torrents/watchlist/refresh/route.ts`
- `apps/web/src/modules/torrents/api.ts`
- `apps/web/src/modules/torrents/hooks.ts`
- `apps/web/src/components/torrents/torrent-watchlist-card.tsx`
- `apps/web/src/components/torrents/torrent-watchlist-detail-modal.tsx`
- `apps/web/src/components/torrents/torrent-metadata-refresh-settings.tsx`
- `apps/web/messages/ru.json`, `apps/web/messages/en.json`
- `apps/web/tests/torrent-metadata-refresh.test.ts`
- `docs/modules/TORRENT_METADATA_SYNC_ARCHITECTURE.md`, `docs/CHANGELOG.md`

**Причины:** на странице `/ru/torrents` не отображалось количество вышедших серий из общего числа в сезоне сериала, а выборочное обновление метаданных имело ряд дефектов (фоновая сверка расписаний игнорировала выбранные поля, при пустом выборе возвращался ложный успех, ручное обновление использовало кэш TMDB, часть обновляемых полей не возвращалась в API и не отображалась в UI, отсутствовало пакетное обновление по выбранным полям).

**Изменения:**
1. Добавлены поля `aired_season` и `aired_episodes` в `torrent_watchlist` (additive-миграция `0013_torrent_watchlist_episode_progress.sql`) и расчёт прогресса выхода серий по отслеживаемому сезону через TMDB (`getShowEpisodeProgress`, `computeSeasonEpisodeProgress`).
2. В `TorrentWatchlistItem` добавлены поля `plot`, `runtime`, `totalSeasons`, `totalEpisodes`, `airedSeason`, `airedEpisodes`, `seasonEpisodeCount`; на карточках и в модальном окне деталей отображается прогресс серий (`S2 · 5/8 эп.`, «Вышло 5 из 8 серий» с прогресс-баром), а также описание и хронометраж.
3. Исправлено выборочное обновление метаданных: явная передача выбранных полей из UI, запрет тихого успеха при 0 выбранных полей (`NoMetadataFieldsSelectedError` -> HTTP 400), обход кэша TMDB при ручном обновлении, защита существующих значений рейтинга и дат от затирания при нулевом ответе или сетевой ошибке, учёт флага `episodes` в фоновой сверке `reconcileStaleSchedules`.
4. Добавлен эндпоинт `POST /api/torrents/watchlist/refresh` и кнопка «Обновить все» в панели настроек метаданных для немедленного выборочного обновления всего списка.
5. Исправлен выбор следующей серии в `getShowEpisodeForDisplay` (`pickNextUpcomingEpisode`): выбирается только ближайший будущий эпизод (`air_date >= today`) с учётом `targetSeason`, исключая попадание уже вышедших серий; `TorrentLocalStore.list()` ожидает сверку устаревших дат и отсутствующего прогресса (`airedEpisodes`/`seasonEpisodeCount`) в пределах 2.5 с, чтобы актуальные данные отображались сразу при открытии страницы.
6. Добавлен учёт сезона при обновлении и добавлении сериалов (`resolveSeasonAwareShowMetadata`): постер, год выхода и описание берутся из отслеживаемого `targetSeason` (либо текущего активного сезона), а не всегда из 1-го сезона, с fallback на общие метаданные сериала.
7. Расширены unit-тесты в `tests/torrent-metadata-refresh.test.ts` и актуализирована `docs/modules/TORRENT_METADATA_SYNC_ARCHITECTURE.md`.

**Миграции и совместимость:** additive-миграция `0013_torrent_watchlist_episode_progress.sql` применяется автоматически при старте `web`. Breaking changes нет.

**Откат:** откатить релиз `web`; добавленные nullable-колонки не нарушают работу предыдущей версии.

## 2026-11-26 (feat/external-api: внешний read-only API v1 и управление API-ключами в настройках)

**Файлы:**
- `apps/web/src/lib/db/schema.ts`
- `apps/web/drizzle/0012_user_api_keys.sql`
- `apps/web/drizzle/meta/_journal.json`
- `apps/web/src/lib/external-api/key-crypto.ts`
- `apps/web/src/lib/external-api/schedule-window.ts`
- `apps/web/src/lib/external-api/formatters.ts`
- `apps/web/src/lib/external-api/queries.ts`
- `apps/web/src/lib/services/api-key-service.ts`
- `apps/web/src/lib/api/rate-limit.ts`
- `apps/web/src/lib/api/external-auth.ts`
- `apps/web/src/app/api/user/api-keys/route.ts`
- `apps/web/src/app/api/user/api-keys/[id]/route.ts`
- `apps/web/src/app/api/v1/external/anime/route.ts`
- `apps/web/src/app/api/v1/external/releases/route.ts`
- `apps/web/src/app/api/v1/external/watchlist/route.ts`
- `apps/web/src/app/[locale]/settings/api-keys/page.tsx`
- `apps/web/src/app/[locale]/settings/layout.tsx`
- `apps/web/src/navigation.ts`
- `apps/web/messages/ru.json`, `apps/web/messages/en.json`
- `apps/web/tests/external-api.test.ts`
- `docs/openapi/external-v1.yaml`
- `docs/API_ARCHITECTURE.md`, `docs/DB_ARCHITECTURE.md`, `docs/CHANGELOG.md`

**Причины:** пользователям требовался защищённый внешний API для получения списков просмотра и планов (отдельно по аниме и фильмам/сериалам, а также объединённо) с фильтрацией по дню, неделе или месяцу выхода.

**Изменения:**
1. Добавлена таблица `user_api_keys` (additive-миграция `0012_user_api_keys.sql`) с хранением SHA-256 хешей ключей, префикса, скоупов (`read:anime`, `read:releases`), срока действия и даты отзыва.
2. Реализованы `ApiKeyService`, header-only аутентификация (`Authorization: Bearer` / `X-API-Key`) и rate limiter (60 req/min на ключ через Redis с in-memory fallback).
3. Добавлены маршруты внешнего API `GET /api/v1/external/anime`, `GET /api/v1/external/releases` и `GET /api/v1/external/watchlist` с поддержкой `period=day|week|month`, `date=YYYY-MM-DD`, `from`/`to`, `tz`, `status` и `type`.
4. Добавлен раздел «API-ключи» в настройках пользователя (`/[locale]/settings/api-keys`) с созданием ключей, однократным показом, отзывом и примерами `curl`.
5. Добавлены unit-тесты (`tests/external-api.test.ts`) и OpenAPI-спецификация (`docs/openapi/external-v1.yaml`).

**Миграции и совместимость:** additive-миграция `0012_user_api_keys.sql` применяется автоматически при старте `web`. Breaking changes нет.

**Откат:** откатить релиз `web`; таблица `user_api_keys` изолирована и не влияет на существующие маршруты.

## 2026-11-05 (fix/releases-loading: загрузка расписания и каталога релизов)

**Файлы:**
- `apps/web/src/lib/services/release-watchlist-service.ts`
- `apps/web/src/app/api/releases/watchlist/route.ts`
- `apps/web/src/lib/services/release-catalog-aggregator.ts`
- `apps/web/src/lib/services/releases-precompute-service.ts`
- `apps/web/src/app/api/releases/content/upcoming/route.ts`
- `apps/web/src/lib/integrations/tmdb/client.ts`
- `apps/web/src/lib/integrations/tmdb/digital-release-dates.ts`
- `apps/web/src/lib/integrations/tvmaze/client.ts`
- `apps/web/src/lib/integrations/trakt/client.ts`
- `apps/web/src/lib/integrations/watchmode/client.ts`
- `apps/web/src/modules/releases/api.ts`
- `apps/web/src/modules/releases/hooks.ts`
- `apps/web/src/modules/releases/types.ts`
- `apps/web/src/components/releases/releases-discover-view.tsx`
- `apps/web/messages/ru.json`, `apps/web/messages/en.json`
- `apps/web/tests/releases-loading.test.ts`
- `docs/modules/RELEASES_ARCHITECTURE.md`
- `docs/API_ARCHITECTURE.md`
- `docs/openapi/releases.yaml`
- `docs/CHANGELOG.md`

**Причины:** GET watchlist ожидал внешние запросы дат каждого фильма; холодный каталог собирал пул из 100 карточек с последовательным обогащением несколькими API; внешние клиенты не имели таймаута. Будущие премьеры сериалов исключались проверкой только `last_air_date`, а ошибка загрузки сопровождалась ложным пустым состоянием.

**Изменения:**
1. Расписание читает сохранённые данные из БД. Проверка необходимости обновления и постановка задачи выполняются после ответа через Next.js `after()`; обновление дат остаётся в существующем worker.
2. Каталог отдаёт последний успешный снимок с пагинацией и обновляет его в фоне. Свежесть — 30 минут по умолчанию, хранение — не менее суток в пределах того же окна дат. Прогрев продолжает остальные комбинации после отдельного сбоя.
3. Без снимка загружается только запрошенная страница TMDB с проверенными цифровыми датами, без ожидания сторонних календарей. Сетевой бюджет — 15 секунд; одинаковые одновременные запросы объединяются. Для фонового TMDB-пула бюджет составляет 120 секунд.
4. Сериалы учитывают будущую премьеру и следующую серию. Частичный сбой возвращает доступные данные с необязательным `partial`, без записи неполного ответа в серверный/CDN-кэш; полный сбой возвращает 502. Ошибка обновления не удаляет предыдущий снимок.
5. У TVmaze/Trakt/Watchmode появился таймаут 5 секунд; длительный или некорректный `Retry-After` не приводит к ожиданию. Клиент отменяет запрос каталога при смене фильтров или через 25 секунд.
6. В Discover добавлены локализованные состояния частичной выдачи и ошибки с повтором. Внешние источники не добавляют неподтверждённые по жанру карточки при активном жанровом фильтре.
7. Добавлены восемь регрессионных тестов с синтетическими данными: холодная загрузка, объединение запросов, будущие серии, устаревший снимок, сбои источников, таймаут, фоновый прогрев и чтение watchlist без сетевого обогащения.

**Миграции и совместимость:** миграций БД и новых переменных окружения нет. `CatalogPage.partial` — необязательное поле, прежние поля сохранены. Формат снимка изолирован ключом v6; предыдущий v5 не переиспользуется. Полный общий кэш и регулярная актуализация требуют работающих Redis, worker и scheduler; без Redis используется память web-процесса.

**Откат:** развернуть предыдущую версию web и worker. Данные watchlist не преобразуются и не удаляются; кэши разных версий независимы и истекут по TTL. Изменения подготовлены локально; выкладка и проверка production после авторизации выполняются отдельно.

## 2026-10-28 (fix: поиск торрентов — один запрос «оригинальное название + год сезона»)

**Файлы:**
- `apps/web/src/lib/torrents/watcher/filters.ts`
- `apps/web/src/lib/services/torrent-watcher-service.ts`
- `apps/web/src/lib/integrations/tmdb/client.ts`
- `apps/web/src/lib/integrations/prowlarr/client.ts`
- `apps/web/tests/torrent-watcher.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`

**Причина поломки:**
- Для сериалов во все 12 текстовых запросов подставлялся год премьеры (`The Terminal List 2022 s02`, `Tulsa King 2022 4 сезон`), а раздачи новых сезонов подписаны годом выхода сезона (2026). Трекеры ищут по всем словам — выдача пустая. Запроса без года при выбранном сезоне не было.
- 13 одновременных поисков (12 текстовых + «IMDb») с таймаутом 20 с перегружали индексаторы; ошибки молча превращались в пустой список.
- «Поиск по IMDb» отправлял несуществующий параметр `imdbId` — фактически пустой запрос.
- Фильтр сезонов не распознавал `Сезон: N` (RuTracker) из-за `\b` перед кириллицей и отбрасывал такие раздачи для сезонов ≥ 2.

**Изменения:**
1. `buildSearchQueries` возвращает один запрос: оригинальное название (или локализованное, если оригинала нет) + год. Для сериала — год выхода целевого сезона (`searchYear`).
2. Добавлены `pickShowSeasonAirYear` / `getShowSeasonAirYear` (TMDB `seasons[].air_date`, кэш деталей шоу).
3. `searchForItem` выполняет только текстовый поиск, без IMDb-запроса и параллельного веера; таймаут Prowlarr возвращён к 30 с.
4. Регулярные выражения сезонов переписаны без `\b` у кириллицы; `(3 сезон: 1-12 серии)` не путается с сезоном 1.
5. Тесты: новые кейсы на запросы (Tulsa King, VisionQuest, Колобок), год сезона, формат `Сезон: N` и реальные выдачи Prowlarr (Tulsa King S4, The Terminal List S2, VisionQuest S1).

## 2026-10-21 (feat: добавление кликабельной ссылки на IMDb и описания фильма/сериала в Telegram-уведомления)

**Файлы:**
- `apps/web/src/lib/integrations/telegram/bot.ts`
- `apps/web/src/lib/services/torrent-watcher-service.ts`
- `apps/web/tests/torrent-watcher.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`

**Изменения:**
1. **Ссылка на IMDb в Telegram-уведомлениях:**
   - В шаблоне уведомления `formatTorrentNotification` реализовано добавление ссылки на страницу тайтла на IMDb (`https://www.imdb.com/title/${imdbId}/`).
   - Рейтинг теперь оформлен в виде кликабельной ссылки (`⭐️ IMDb: <a href="...">8.4</a>`), а если рейтинга нет — ссылки на IMDb (`⭐️ <a href="...">IMDb</a>`).
   - В нижнюю строку быстрых действий добавлена отдельная кнопка-ссылка `⭐️ IMDb`.
2. **Описание фильма или сериала (`plot`):**
   - В тело уведомления добавлен блок с описанием сюжета (`📖 <i>...</i>`).
   - Реализована функция умной очистки и обрезки `truncatePlot`: вычищает HTML-теги, нормализует пробелы и ограничивает длину до ~350 символов с аккуратным завершением по границе последнего слова (`…`), гарантируя, что сообщение с постером помещается в лимит Telegram `caption` (1024 символа).
   - В `TorrentWatcherService` (для авто-watcher и для ручной отправки) добавлена автоматическая передача `plot`, а если в БД поле было пустым — фоновое подтягивание из метаданных TMDB с сохранением в `torrent_watchlist`.
3. **Тестирование:**
   - Добавлены тесты на формирование ссылок на IMDb и аккуратную обрезку описания.
   - Все 128 тестов пройдены успешно.

## 2026-10-19 (fix: исправление отправки уведомлений в Telegram по выбранной раздаче, устранение 404 и сетевых таймаутов)

**Файлы:**
- `apps/web/src/lib/torrents/types.ts`
- `apps/web/src/lib/integrations/telegram/bot.ts`
- `apps/web/src/lib/services/torrent-watcher-service.ts`
- `apps/web/src/lib/services/torrent-facade.ts`
- `apps/web/src/app/api/torrents/watchlist/[id]/notify/route.ts`
- `apps/web/src/modules/torrents/api.ts`
- `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`
- `apps/web/messages/ru.json`
- `apps/web/messages/en.json`
- `apps/web/tests/torrent-watcher.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`

**Изменения:**
1. **Устранение повторного 20-секундного сетевого поиска в Prowlarr и ошибки 404 при ручной отправке уведомления:**
   - Ранее при нажатии кнопки «Отправить в Telegram» в диалоге раздач (`POST /api/torrents/watchlist/[id]/notify`) метод `TorrentWatcherService.notifyRelease` повторно запускал 13 параллельных HTTP-запросов к Prowlarr (`searchForItem`). При задержках или таймаутах (20s) результат поиска оказывался пустым, релиз не находился, сервер выбрасывал `Release not found in Prowlarr results`, что приводило к ложному коду HTTP 404 Not Found и ошибке «Не удалось отправить уведомление в Telegram» в UI.
   - Клиент теперь передает полный объект кандидата (`title`, `quality`, `size`, `seeders`, `tracker`, `magnetUrl`, `downloadUrl`, `infoUrl`, `indexerId`, `guid`).
   - `TorrentWatcherService.notifyRelease` использует готовые данные кандидата напрямую: отправка уведомления в Telegram происходит за <200 мс без блокирующего сетевого поиска.
   - Если magnet-ссылка отсутствует, выполняется точечный запрос `getDownloadArtifact(indexerId, guid)` ровно по одной раздаче вместо 13 тяжелых поисковых запросов по трекерам.
2. **Автоматический резолвинг Telegram Chat ID:**
   - Если в элементе списка (`torrent_watchlist.telegram_chat_id`) chat ID пуст, сервис автоматически подтягивает `telegramChatId` из профиля пользователя (`user_settings.notification_preferences.telegram_chat_id`) и асинхронно сохраняет его в элемент вотчлиста.
   - При отсутствии настроек Telegram (нет `TELEGRAM_BOT_TOKEN` или отсутствует Chat ID) API возвращает структурированный HTTP 400 со статусом `telegram_bot_not_configured` или `telegram_chat_not_configured`.
3. **Логирование и информативный UI фидбек:**
   - В `sendTelegramMessage` подключен логгер с выводом статусов и текстов ошибок Telegram API.
   - В `TorrentPreferencesDialog` добавлен вывод понятных подсказок («Укажите Telegram Chat ID в настройках уведомлений профиля», «Telegram-бот не настроен на сервере») вместо обобщенного сбоя.
4. **Тестирование и валидация:**
   - Добавлен юнит-тест `formatTorrentNotification produces correct HTML message with direct candidate links`.
   - Проверка типов `tsc --noEmit` и 127 тестов `npm test` пройдены успешно без единой ошибки.

## 2026-10-19 (perf & fix: кардинальное ускорение страницы торрентов с 60с до <20мс и мгновенная актуализация поиска кандидатов после редактирования)

**Файлы:**
- `apps/web/src/lib/db/schema.ts`
- `apps/web/drizzle/0011_torrent_watchlist_schedule.sql`
- `apps/web/drizzle/meta/_journal.json`
- `apps/web/src/lib/services/torrent-local-store.ts`
- `apps/web/src/lib/services/torrent-metadata-refresh-service.ts`
- `apps/web/src/app/api/torrents/watchlist/route.ts`
- `apps/web/src/app/api/torrents/watchlist/[id]/candidates/route.ts`
- `apps/web/src/modules/torrents/api.ts`
- `apps/web/src/modules/torrents/hooks.ts`
- `apps/web/src/modules/torrents/query-keys.ts`
- `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`
- `apps/web/tests/torrent-metadata-refresh.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`

**Изменения:**
1. **Устранение блокирующих сетевых водопадов при загрузке вотчлиста (ускорение с 60 секунд до < 20 мс):**
   - Ранее при открытии `GET /api/torrents/watchlist` для каждой строки вотчлиста синхронно вызывались внешние API (TMDB, Trakt, Watchmode). При 20–50 тайтлах происходили десятки внешних HTTP-запросов с задержками и таймаутами (включая Trakt 403 Forbidden), блокируя ответ до 1 минуты.
   - Поля расписания (`digitalReleaseDate`, `nextEpisodeSeason`, `nextEpisodeNumber`, `nextEpisodeDate`, `scheduleUpdatedAt`) теперь хранятся прямо в таблице `torrent_watchlist` (миграция `0011_torrent_watchlist_schedule.sql`).
   - `TorrentLocalStore.list()` возвращает данные моментально из БД.
   - Сверка устаревших или отсутствующих расписаний (`reconcileStaleSchedules`) вынесена в фоновый неблокирующий воркер (каждые 12 часов), не замедляющий работу пользователя.
2. **Ликвидация N+1 SQL-запросов к таблице релизов:**
   - Вместо 2N отдельных запросов (`count(*)` и `SELECT ... LIMIT 1` на каждый элемент) выполняется ровно 2 пакетных запроса: групповой подсчет релизов `GROUP BY imdb_id` и выборка последних релизов через `DISTINCT ON (imdb_id)` с индексированной сортировкой.
3. **Мгновенная актуализация поиска кандидатов после редактирования настроек:**
   - Ранее из-за `staleTime: 30_000` в React Query и отсутствия сохранения формы перед нажатием кнопки «Поиск раздач» сервер искал раздачи по устаревшим данным из базы, а клиент повторно отдавал старый кэш.
   - В `TorrentPreferencesDialog` добавлено автоматическое сохранение изменений формы (`update.mutateAsync`) перед вызовом поиска кандидатов: если пользователь изменил сезон, качество, аудио или метаданные и нажал «Поиск раздач», новые параметры сначала сохраняются в БД.
   - Кэш кандидатов элемента `['torrents', 'watchlist', id, 'candidates']` принудительно очищается (`removeQueries`) при сохранении, обновлении и ручном поиске.
   - Для запроса кандидатов установлен `staleTime: 0`, что гарантирует получение актуальных данных при каждом вызове.
   - На эндпоинтах `/api/torrents/watchlist` и `/api/torrents/watchlist/[id]/candidates` добавлены директивы `force-dynamic`, `revalidate = 0` и HTTP-заголовки `Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate`.
4. **Тестирование и валидация:**
   - Добавлены тесты на обнаружение устаревших расписаний и генерацию ключей кэша кандидатов.
   - Все 126 тестов успешно пройдены (`npm test`).
   - Проверка типов `tsc --noEmit` успешно пройдена без ошибок.

## 2026-10-19 (fix: улучшение поиска сезонов, поддержка трекерных форматов NxMM, кириллических маркеров С/Е и pipe-разделителей звука)

**Файлы:**
- `apps/web/src/lib/torrents/watcher/parsers.ts`
- `apps/web/src/lib/torrents/watcher/filters.ts`
- `apps/web/src/lib/services/torrent-watcher-service.ts`
- `apps/web/tests/torrent-watcher.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`

**Изменения:**
1. **Поддержка форматов диапазонов сезонов и серий трекеров (NxMM, кириллица):**
   - В `extractSeasonFromTitle` и `filterResultsBySeason` добавлена поддержка формата NxMM (`3x01`, `03x12`, `02x01-04`, `2x1`).
   - В `normalizeSeasonTitle` и `extractEpisodeInfo` добавлена нормализация кириллических маркеров С и Е (`С03Е01`, `С4Е1-6 of 10`, `(3 сезон: 1-12 серии)`).
   - В `extractEpisodeInfo` добавлена поддержка диапазонов и одиночных серий в формате NxMM с общим числом серий (напр. `[02x01-04 из 10]`, `02x04 of 10`), а также одиночных серий с общим числом (`S02E04 of 10`).
2. **Очистка релизных названий (`cleanReleaseTitleForTokens`):**
   - Добавлена очистка блоков метаданных с диапазонами серий в квадратных скобках (напр. `[02x01-04 из 10]`, `[S02E01-05 of 10]`).
   - Добавлена очистка сокращений аудиодорожек трекеров (`| D, P |`, `| D, P, P2 |`).
3. **Поддержка разделителей аудиодорожек трекеров (`RUSSIAN_VOICE_PATTERNS`):**
   - Добавлено распознавание стандартных pipe-разделителей трекеров: `| D |`, `| P |`, `| P2 |`, `| D, P |`, `| D, P, P2 |`, `| L |`, `| A |`.
4. **Поиск и отбор кандидатов в watcher (`torrent-watcher-service.ts`):**
   - В `searchForItem` внедрено автоматическое вычисление `effectiveSeason` из названия тайтла, если `target_season` не задан явно в БД.
   - В `buildSearchQueries` расширен набор генерируемых сезонных поисковых запросов (`s02`, `s2`, `2 сезон`, `сезон 2`), что обеспечивает гарантированное нахождение всех вариантов раздач индексаторами Prowlarr.
5. **Тестирование:**
   - Добавлен тест для 25 реальных раздач `MobLand` (Сезон 2), подтверждающий 100% извлечение сезона 2, строгое отсечение сезонов 1 и 3, парсинг эпизодов (включая `[02x01-04 из 10]`), распознавание русского аудио и сопоставление с тайтлом.
   - Все 124 теста успешно пройдены (`npm test`).
   - Проверка типов `tsc --noEmit` успешно пройдена без ошибок.

## 2026-10-16 (fix: исправление поиска торрентов, разделение SDR/HDR, сквозное ранжирование кандидатов и Mobile First редизайн карточек)

**Файлы:**
- `apps/web/src/lib/torrents/watcher/filters.ts`
- `apps/web/src/lib/torrents/watcher/identity.ts`
- `apps/web/src/lib/services/torrent-watcher-service.ts`
- `apps/web/src/components/torrents/torrent-watchlist-card.tsx`
- `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`
- `apps/web/src/components/torrents/torrents-watchlist-view.tsx`
- `apps/web/tests/torrent-watcher.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`

**Изменения:**
1. **Точная передача оригинальных названий и исправление сопоставления тайтлов:**
   - Оригинальные тайтлы (`VisionQuest`) сохраняются в точном виде без искусственного разделения, как и принято на трекерах.
   - Функция `buildSearchQueries` формирует точные запросы (`VisionQuest 2026`, `Квест Вижна 2026`, а также базовые запросы `VisionQuest`, `Квест Вижна`).
   - Разработана функция `cleanReleaseTitleForTokens`, вычищающая технический шум, сезонность (`S1E1-2`, `1-2 of 8`), кодеки (`HDR10+`, `DV P8`, `10-bit`, `WEB-DL`) и студии перед токенизацией, предотвращая загрязнение массива токенов служебными номерами.
   - Защита от сиквелов в `containsSequence` (`Холоп` vs `Холоп 3`) изолирована строго для фильмов (`itemType === 'movie'`). Для ТВ-сериалов эпизодные номера (`S1E1-2`) больше не вызывают ложный отсев раздач как «сиквелов».
   - В `searchForItem` расширен перечень запрашиваемых категорий Prowlarr (`TV/Foreign 5020`, `TV/HD 5040`, `TV/UHD 5045`, `Movies/Foreign 2010`, `Other 8000`), гарантируя попадание раздач с RuTor и зарубежных подразделов RuTracker.
2. **Точное разделение качества (Resolution + Dynamic Range) SDR vs HDR / Dolby Vision:**
   - Разработан парсер `detectReleaseQuality`, строго разделяющий разрешение (`2160p`, `1080p`, `720p`, `480p`) и динамический диапазон (`SDR`, `HDR`, `DV`).
   - В `filterReleasesByPreferences` устранена ошибка `qualityPref.includes(qualityStr)`, из-за которой любой 2160p релиз ошибочно подходил и под `2160p SDR`, и под `2160p HDR`. Теперь `2160p SDR` принимает исключительно 4K релизы без HDR (или с явным маркером SDR), а `2160p HDR` — исключительно HDR10, HDR10+, Dolby Vision и HLG.
   - Функция `qualityLabel` в `identity.ts` теперь возвращает информативные метки (`2160p HDR`, `2160p SDR`, `2160p DV`, `1080p`).
   - В `RUSSIAN_VOICE_PATTERNS` добавлена поддержка релизных суффиксов трекеров `- RUSSIAN`.
3. **Сквозной отбор и ранжирование кандидатов без преждевременной обрезки:**
   - В `TorrentWatcherService.listReleaseCandidates` устранён преждевременный срез по квотам трекеров (`TOTAL_LIMIT = 50`) до сортировки по предпочтениям.
   - Все найденные со всех трекеров раздачи дедуплицируются и ранжируются сквозным образом: закрепленные (pinned) -> совпадение с предпочтениями (качество + аудио) -> число сидеров -> размер. Срез применяется строго к уже отсортированному релевантному списку.
   - В авто-watcher (`processItem`) поиск проверяет все варианты, а лимит применяется строго к отправке уведомлений (`maxReleasesCount`).
4. **Mobile First редизайн карточки торрента (`TorrentWatchlistCard`):**
   - На экранах `< sm` (смартфоны) карточка переведена в горизонтальный формат (media card) высотой ~140px с компактным постером (96px, aspect 2/3), лаконичными метаданными и удобными сенсорными кнопками (touch target >= 36-40px). На экран мобильного устройства теперь умещается 4–5 карточек вместо одной гигантской карточки в 800px.
   - На экранах `sm` и шире сохранена классическая 5-колоночная сетка вертикальных постеров.
   - В `TorrentPreferencesDialog` добавлен опциональный параметр `trigger` для кастомных компактных кнопок.
   - Скелетон загрузки в `TorrentsWatchlistView` адаптирован под отзывчивую высоту карточек.
5. **Тестирование:**
   - Добавлены тесты в `torrent-watcher.test.ts`:
     - Сохранение оригинальных названий без разделения (`VisionQuest`).
     - Генерация поисковых запросов с точным оригинальным названием (`VisionQuest 2026`, `VisionQuest`).
     - Сопоставление точных релизов `VisionQuest` и отсечение нерелевантных раздач.
     - Детекция разрешений и цветового диапазона (SDR, HDR, DV).
     - Строгое разграничение фильтров `2160p SDR`, `2160p HDR` и мульти-выбора `1080p, 2160p SDR`.
   - Все 119 unit-тестов успешно пройдены (`npm test`).
   - Production-сборка Next.js (`npm run build`) и проверка типов (`npm run typecheck`) завершены успешно.

## 2026-10-16 (feat: гибкая гранулярная настройка автообновления метаданных торрентов)

**Файлы:**
- `apps/web/src/lib/db/schema.ts`
- `apps/web/src/lib/types.ts`
- `apps/web/src/lib/services/user-service.ts`
- `apps/web/src/lib/services/torrent-metadata-refresh-service.ts`
- `apps/web/src/lib/services/torrent-local-store.ts`
- `apps/web/src/lib/services/torrent-facade.ts`
- `apps/web/src/app/api/torrents/watchlist/[id]/refresh/route.ts`
- `apps/web/src/modules/torrents/api.ts`
- `apps/web/src/modules/torrents/hooks.ts`
- `apps/web/src/components/torrents/torrent-metadata-refresh-settings.tsx`
- `apps/web/src/components/torrents/torrents-watchlist-view.tsx`
- `apps/web/messages/ru.json`
- `apps/web/messages/en.json`
- `apps/web/drizzle/0010_torrent_metadata_refresh_fields.sql`
- `apps/web/drizzle/meta/_journal.json`
- `apps/web/tests/torrent-metadata-refresh.test.ts`
- `docs/modules/TORRENT_METADATA_SYNC_ARCHITECTURE.md`

**Изменения:**
1. **Гранулярные категории метаданных:**
   - Введена схема разделения метаданных TMDB/IMDb на 6 независимых категорий:
     - `posters` (Постеры): `posterUrl`
     - `ratings` (Рейтинг): `rating`
     - `genres` (Категории и жанры): `genre`
     - `plot` (Описание): `plot`
     - `details` (Название и год): `title`, `originalTitle`, `year`, `runtime`
     - `episodes` (Сезоны и даты): `totalSeasons`, `totalEpisodes`, `nextEpisode*`, `digitalReleaseDate`
2. **Схема базы данных и настройки пользователя (`user_settings`):**
   - Добавлена колонка `torrent_metadata_refresh_fields` (тип `jsonb`, по умолчанию включены все 6 категорий).
   - Создана миграция `0010_torrent_metadata_refresh_fields.sql` с безопасным добавлением колонки через `ADD COLUMN IF NOT EXISTS`.
   - В `user-service.ts` реализована санитизация входных данных: валидация ключей, удаление дубликатов, безопасный фоллбек.
3. **Сервисный слой (`TorrentMetadataRefreshService`):**
   - Добавлена чистая функция `computeMetadataUpdate(row, metadata, fields)` для детерминированного расчёта диффа обновления: обновляются строго выбранные категории, остальные поля в `torrent_watchlist` гарантированно не затрагиваются.
   - Метод `refreshSingle` теперь принимает опциональный параметр `options.fields`; при отсутствии параметра поля считываются из сохранённого профиля пользователя.
   - Метод пакетной тихой сверки `reconcileStaleIfEnabled` считывает настройки полей один раз на пользователя и передаёт их в фоновый пул обработки.
4. **API и хуки фронтенда:**
   - `POST /api/torrents/watchlist/[id]/refresh` поддерживает опциональное тело `{ fields: [...] }` для ручного обновления конкретного набора полей с сохранением полной обратной совместимости при вызове без тела.
   - Хук `useRefreshTorrentWatchlistItem` расширен для поддержки вызова как с ID (`number`), так и с объектом `{ id, fields }`.
5. **Пользовательский интерфейс (UI/UX Mobile First):**
   - Создан компонент `TorrentMetadataRefreshSettings` в стиле Linear/Apple с поддержкой экранов от iPhone SE до 4K.
   - В верхней строке отображается бейдж количества активных полей, кнопка «Настроить поля» и переключатель автообновления.
   - Раскрывающаяся панель содержит кнопки быстрого выбора («Выбрать все» / «Снять все») и сетку интерактивных карточек с иконками, заголовками и описаниями категорий (минимальная область нажатия >= 44px).
   - При попытке отключить все категории выводится предупреждающий баннер.
   - Все текстовые строки локализованы в `ru.json` и `en.json`.
6. **Тестирование:**
   - Добавлены модульные тесты в `apps/web/tests/torrent-metadata-refresh.test.ts` проверяющие частичное обновление полей (только рейтинг и постеры, только категории, пустое множество полей, сохранение пользовательских настроек раздач).

**Обоснование:** обеспечивает пользователю полный контроль над тем, какие именно данные перезаписываются при автоматической фоновой или ручной актуализации метаданных, предотвращая нежелательное затирание кастомных описаний, названий или категорий.

---

## 2026-10-16 (fix: устранение ошибки и пустой выдачи при поиске кандидатов торрентов)

**Файлы:**
- `apps/web/src/lib/services/torrent-watcher-service.ts`
- `apps/web/src/lib/integrations/prowlarr/client.ts`
- `apps/web/src/lib/torrents/watcher/filters.ts`
- `apps/web/src/lib/torrents/watcher/identity.ts`
- `apps/web/src/lib/torrents/watcher/release-links.ts`
- `apps/web/src/app/api/torrents/watchlist/[id]/candidates/route.ts`
- `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`
- `apps/web/tests/torrent-watcher.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`

**Изменения:**
1. **Параллелизация поиска Prowlarr (`searchForItem`):**
   - Ранее запросы к Prowlarr выполнялись строго последовательно (IMDb + серия текстовых запросов с таймаутом по 30с каждый), что приводило к суммарному ожиданию 50–90 секунд и ошибке `504 Gateway Time-out` на стороне обратного прокси (Nginx/Traefik). При этом в Prowlarr запросы продолжали выполняться в фоне.
   - Поиск по IMDb и текстовым запросам переведен на параллельное выполнение через `Promise.allSettled`. Таймаут отдельного запроса в `ProwlarrClient` оптимизирован до 20с. Суммарное время ответа сокращено до 5–10 секунд.
2. **Неотсекающая выдача кандидатов для ручного закрепления (`listReleaseCandidates`):**
   - Устранен сброс 100% раздач из-за несовпадения текущих настроек пользователя (`preferredAudio`, `preferredQuality`). В режиме ручного поиска кандидатов убирается только CAM/TS мусор, а пользовательские предпочтения используются для приоритизации (сортировки наверх), позволяя пользователю увидеть и закрепить (pin) любую валидную раздачу.
   - Аналогично в `notifyRelease` поиск раздачи для ручной отправки теперь находит выбранный кандидатом релиз даже при отличии от дефолтных настроек.
3. **Корректная обработка годов для ТВ-сериалов (`yearMatchesRelease`):**
   - Для сериалов (`type === 'tv'`) год старта сериала больше не отсекает последующие сезоны (2, 3, 4...), выходящие в более поздние годы. Отсекаются только заведомо старые релизы до премьеры сериала (старые одноименные ремейки).
4. **Защита от сбоев декодирования URI (`URIError: URI malformed`):**
   - Добавлена безопасная функция `safeDecodeURIComponent` в `identity.ts` и `release-links.ts`. Невалидные проценты (`%`, `%D0%` и т.д.) в URL трекеров больше не вызывают необработанных исключений и 500 ошибок API.
5. **Исправление сезонного фильтра (`filterResultsBySeason`):**
   - Релизы без явной метки сезона допускаются только для 1-го сезона (паки и мини-сериалы), но строго отсекаются для сезонов 2+.
6. **Диагностика и таймаут эндпоинта:**
   - В `GET /api/torrents/watchlist/[id]/candidates` добавлен `export const maxDuration = 60` и логирование ошибок через `createLogger`.
   - В UI диалоге настроек (`torrent-preferences-dialog.tsx`) отображается конкретный текст ошибки при сбое.

**Обоснование:** восстанавливает работоспособность ручного поиска кандидатов раздач из Prowlarr в веб-интерфейсе и устраняет ложные таймауты и отсечения результатов.

---



**Файлы:**
- `apps/web/src/lib/integrations/trakt/client.ts`
- `apps/web/src/lib/integrations/watchmode/client.ts`

**Изменения:**
1. **Trakt `403 Forbidden` (`/movies/.../releases/us`):**
   - Добавлена явная обработка `status === 403`: логируем как `warn` (не `error`), возвращаем `null` без шума.
   - Ранее каждый запрос к недоступному эндпоинту порождал `log.error` — при массовых фоновых синках это заполняло логи.
   - Добавлен `ERROR_CACHE_TTL_MS` (24ч по умолчанию): пустой массив дат теперь кэшируется с длинным TTL, поэтому один 403 → одна запись в лог, не повторяется.
   - Добавлен env-флаг `TRAKT_MOVIE_RELEASES_ENABLED=false` для полного отключения эндпоинта без перезапуска кода.
   - Все остальные non-ok ответы переведены с `log.error` → `log.warn`.

2. **Watchmode `429 Too Many Requests`:**
   - Добавлен `sleep` + retry (1 попытка) с задержкой по заголовку `Retry-After`.
   - После исчерпания попыток — тихий `null` без `log.error`.
   - `log.error` для HTTP-ошибок заменён на `log.warn`; исключения (сетевые сбои) остаются `log.error`.
   - `null`-результат теперь кэшируется с `ERROR_CACHE_TTL_MS` (1ч), что исключает повторное долбление API в цикле.
   - Исправлена утечка apiKey в URL: ключ больше не дублируется в строке пути (`?apiKey=...`) — он добавляется через `searchParams` внутри `getJson`.

**Обоснование:** внешние API (Trakt releases endpoint, Watchmode) недоступны или перегружены для текущего плана/лимита. Без кэша отказов и retry backoff каждый фоновый цикл синхронизации генерировал по N ошибок (по числу фильмов в очереди) — логи засорялись, алёрты срабатывали ложно.

**Откат:** `TRAKT_MOVIE_RELEASES_ENABLED=false` в `.env` полностью отключает Trakt releases. Watchmode отключается через `WATCHMODE_API_KEY=`.

---

## 2026-09-25 (fix: anime schedule sorting by air time, next week releases in today section & tomorrow releases showing today)

**Файлы:**
- `apps/web/src/components/schedule-view.tsx`
- `apps/web/src/lib/integrations/schedule-day.ts`
- `apps/web/src/lib/timezone.ts`
- `apps/web/tests/schedule-day.test.ts`
- `apps/web/scripts/verify-schedule-today.mjs`

**Изменения:**
1. **Сортировка аниме в расписании по времени выхода серии:**
   - Реализованы функции `compareScheduleAnimeByAirTime` и `sortScheduleAnimeByAirTime` в [`schedule-day.ts`](file:///e:/DEV/Project/anisync/apps/web/src/lib/integrations/schedule-day.ts), сортирующие карточки аниме внутри каждого дня недели по возрастанию времени эфира (ранние серии первыми, например 11:30 перед 16:30). При одинаковом времени выхода серии применяется вторичная сортировка по алфавиту названий на русском языке.
   - Сортировка подключена в [`schedule-view.tsx`](file:///e:/DEV/Project/anisync/apps/web/src/components/schedule-view.tsx) для списков серий каждого дня недели (`getWeekSchedule`) и секции «В процессе» (`getCatchingUpAnime`).
2. **Устранение ложного попадания аниме следующей недели в карточку «Сегодня»:**
   - В функции `getLatestAiredInstant` удалена спекулятивная эвристика с вычитанием 7 и 14 дней (`previous = next - 7d`), которая ошибочно считала любое аниме, выходящее ровно через неделю в тот же день недели, «вышедшим сегодня». Из-за этого такие тайтлы попадали в блок «Сегодня» с бейджем «через 7 дн.».
   - Теперь `getLatestAiredInstant` возвращает дату эфира только в том случае, если она уже фактически наступила (`next.getTime() <= now.getTime()`). Для будущих дат прошедший эфир не синтезируется.
   - Проверка `isRecentlyAiredForToday` теперь срабатывает строго для серий, эфир которых уже состоялся в текущие календарные сутки в таймзоне пользователя.
3. **Исправление ошибочного статуса «сегодня HH:mm» для завтрашних серий:**
   - В функции `formatNextEpisodeShort` (`apps/web/src/lib/timezone.ts`) условие `if (sameDay || hours < 24)` ошибочно помечало любые релизы в пределах 24 часов как `сегодня ${time}`, даже если календарно дата эфира приходится на завтра (например, серия завтра в 16:30 отображалась как «След. сегодня 16:30»).
   - Логика переведена на точное сопоставление календарных дней в таймзоне пользователя (`diffDateKeys`):
     - `daysDiff <= 0`: «сегодня HH:mm» (при разнице > 6 часов);
     - `daysDiff === 1`: «завтра HH:mm» (при разнице > 6 часов);
     - `hours <= 6`: «через X ч» / «через X мин» для ближайших релизов;
     - `daysDiff >= 2 && daysDiff <= 7`: «через N дн.».
4. **Корректное распределение по блокам интерфейса:**
   - Тайтлы со следующей серией через 7 дней теперь не попадают ни в день 0 («Сегодня»), ни в дни 1..6 текущей недели, а корректно отображаются в секции «В процессе» (`belongsToCatchingUp = true`), пока не наступит неделя их эфира.
5. **Тестирование:**
   - Добавлены модульные тесты для `sortScheduleAnimeByAirTime` (проверка порядка утренних/дневных/вечерних серий, обработка отсутствующих дат, алфавитный tie-break).
   - В `apps/web/tests/schedule-day.test.ts` устаревший тест заменен на проверку корректного поведения: эпизод через 7 дней не попадает в «Сегодня» и уходит в «В процессе».
   - Добавлены проверки для `formatNextEpisodeShort` на разделение «сегодня» и «завтра», дни 6, 7 и ближайшие часы. Все 107 тестов успешно проходят.

## 2026-09-17 (fix: sequel title matching, 4K SDR comma tolerance & prowlarr search client enhancements)

**Файлы:**
- `apps/web/src/lib/torrents/watcher/filters.ts`
- `apps/web/src/lib/integrations/prowlarr/client.ts`
- `apps/web/tests/torrent-watcher.test.ts`

**Изменения:**
1. **Умный парсер номеров сиквелов и контекстная фильтрация чисел:**
   - В `titleTokens` теперь сохраняются значимые номера сиквелов (например «3» в «Холоп 3»), тогда как номера сезонов, эпизодов, битности (8-bit, 10-bit), каналов звука (5.1, 7.1) и 4K отсекаются по контекстным маркерам (`SEASON_EPISODE_CONTEXT_WORDS`).
   - Добавлена поддержка римских цифр (например, `Холоп III` сопоставляется с `Холоп 3`).
   - В `containsSequence` реализована защита от ложных совпадений для первой части фильма: при поиске «Холоп (2019)» релизы сиквела «Холоп 3 (2026)» корректно отклоняются.
   - Заменена хрупкая функция `containsExactSegment`, ломавшаяся на слэшах внутри тегов кодеков вида `[H.264/1080p]`.
2. **Толерантность сопоставления качества «2160p SDR» и пунктуации:**
   - В `filterReleasesByPreferences` добавлена очистка знаков препинания (`titleClean`), а также логика `has4k && (hasSdr || !hasHdr)` для профиля `2160p SDR`, что гарантирует пропуск раздач с тегами вроде `[4K, SDR, 8 bit]`.
3. **Обновление ProwlarrClient:**
   - В `searchByQuery` и `searchByImdb` добавлен заголовок `X-Api-Key` и явное указание типа поиска `type=search` / `type=movie` по умолчанию.
4. **Тестирование:**
   - Добавлен тест сопоставления раздач с NoNaMe Club и BigFANGroup для фильма «Холоп 3» (1080p, 2160p SDR, russian, римские цифры, защита от первой части). 104 из 104 тестов проходят успешно.

## 2026-09-17 (fix: resolve coolify pull access denied for local anisync-runtime image)

**Файлы:**
- `docker-compose.yml`
- `docs/COOLIFY_DEPLOY.md`

**Изменения:**
1. **Спецификация `build` для всех сервисов в Compose:**
   - Вынесена общая конфигурация сборки в якорь `x-anisync-build`.
   - Включен якорь сборки `build: *anisync-build` в базовый шаблон сервисов `x-anisync-image`.
   - Сервисы `worker` и `scheduler` теперь имеют явную декларацию `build`, сохраняя единое имя образа `image: anisync-runtime:local`.
2. **Устранение падения деплоя в Coolify (`pull access denied`):**
   - На этапе подготовки Coolify выполняет команду `docker compose pull --ignore-buildable`. Сервисы без секции `build:` (ранее `worker` и `scheduler`) трактовались Docker Compose как внешние образы и запрашивались из Docker Hub, завершая деплой ошибкой `Error pull access denied for anisync-runtime, repository does not exist or may require 'docker login'`.
   - Благодаря наличию `build` у всех сервисов, Docker Compose корректно определяет их как buildable и пропускает (`Image anisync-runtime:local Skipped Image can be built`).
   - Использование единого имени `image: anisync-runtime:local` гарантирует, что BuildKit билдит образ один раз и не дублирует экспорт слоев.

## 2026-09-17 (fix: torrent voice audio filtering, domestic russian cinema search & prowlarr multi-indexer support)

**Файлы:**
- `apps/web/src/lib/torrents/watcher/parsers.ts`
- `apps/web/src/lib/torrents/watcher/filters.ts`
- `apps/web/src/lib/integrations/prowlarr/client.ts`
- `apps/web/src/lib/services/torrent-watcher-service.ts`
- `apps/web/tests/torrent-watcher.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`

**Изменения:**
1. **Умный фильтр озвучки (`russian`, `original`, студии):**
   - Расширен словарь `RUSSIAN_VOICE_PATTERNS` всеми актуальными студиями озвучки: `Red Head Sound` / `RHS`, `HDrezka Studio` / `HDrezka в Кубе (Kubik³)` / `Rezka`, `LostFilm`, `NewComers`, `TVShows`, `AlexFilm`, `ViruseProject`, `Kubik`, `WinMedia`, `Syncmer`, `Le-Production`, `Coldfilm`, `Dragon Money Studio`, `Дубляж (TVOЁ)`, `NewStudio`, `Пифагор`, `Flarrow Films`, `Невафильм`, `Кураж-Бамбей`, `Jaskier`, `AniLibria`, `AniDUB`, `AnimeVost`, `SHIZA Project` и др.
   - Добавлены сокращения типов звука: `дб`, `пд`, `пм`, `лд`, `лм`, а также `лицензия` и `чистый звук`.
   - Устранено ложное срабатывание «только субтитры» на релизах с аудиодорожками и субтитрами.
   - Реализована поддержка оригинального звука (`original`) для сцен-релизов с международных трекеров (YTS, 1337x, EZTV, TGx) без обязательного наличия слова «original» в заголовке.
2. **Полноценная поддержка отечественного (русского) кино и сериалов:**
   - Внедрена функция `isRussianTitleOrigin` и контекст `isRussianOrigin`: для российских и советских фильмов (например, «Холоп 3», «Слово пацана», «Мастер и Маргарита») оригинальный звук является русским по умолчанию. Раздачи больше не отсекаются при выборе `russian` или `original`.
   - В `buildSearchQueries` добавлена генерация поисковых запросов под отечественные стандарты трекеров (`"1 сезон"`, `"сезон 1"`, `"s01"`), а также очистка от спецсимволов и разделение составных названий с подзаголовками.
   - В `tokenize` и `titleTokens` реализована нормализация буквы `ё` к `е` и разделение цифр и букв в кириллице.
3. **Опрос всех настроенных индексаторов Prowlarr и защита от монополизации выдачи:**
   - В `ProwlarrClient` добавлена поддержка категорий (`categories: 2000` для фильмов, `5000` для ТВ) и типов поиска.
   - В `searchForItem` устранен досрочный `break` в цикле по поисковым запросам — запросы по оригинальному и русскому названиям выполняются в полном объеме, результаты объединяются и дедуплицируются.
   - Текстовый поиск теперь выполняется параллельно с поиском по IMDb, обеспечивая опрос трекеров без поддержки IMDb (RuTracker, NNM-Club, Rutor).
   - В `listReleaseCandidates` реализован алгоритм Fair Representation: квота до 8 лучших раздач от каждого ответившего индексатора с последующим дозаполнением до общего лимита в 50 кандидатов, что предотвращает монополизацию топ-30 одним зарубежным трекером с тысячами сидеров.
4. **Исправление парсинга сезонов в названиях раздач:**
   - В `extractSeasonFromTitle` добавлена поддержка паттерна `s(\d{1,2})e`, корректно распознающая сезон из обозначений вроде `S4E1-6 of 10` и `S1E1-5 of 8`.
5. **Тестирование:**
   - Добавлены тесты на реальные кейсы (Тед Лассо с перечислением студий, Фонари, Холоп 3, Dragon Money Studio, YTS scene, нормализация буквы ё, составные названия). 103 из 103 тестов проходят успешно.

## 2026-09-02 (feat: torrent metadata sync, manual card refresh & opt-in auto-refresh switch)

**Файлы:**
- `apps/web/src/lib/db/schema.ts`
- `apps/web/src/lib/types.ts`
- `apps/web/src/lib/services/user-service.ts`
- `apps/web/src/lib/services/torrent-metadata-refresh-service.ts`
- `apps/web/src/lib/services/torrent-local-store.ts`
- `apps/web/src/lib/services/torrent-facade.ts`
- `apps/web/src/app/api/torrents/watchlist/[id]/refresh/route.ts`
- `apps/web/src/modules/torrents/api.ts`
- `apps/web/src/modules/torrents/hooks.ts`
- `apps/web/src/components/torrents/torrent-watchlist-card.tsx`
- `apps/web/src/components/torrents/torrent-watchlist-detail-modal.tsx`
- `apps/web/src/components/torrents/torrents-watchlist-view.tsx`
- `apps/web/messages/ru.json`
- `apps/web/messages/en.json`
- `apps/web/tests/torrent-metadata-refresh.test.ts`
- `apps/web/drizzle/0009_auto_refresh_torrent_metadata.sql`
- `apps/web/drizzle/meta/_journal.json`
- `docs/modules/TORRENT_METADATA_SYNC_ARCHITECTURE.md`

**Изменения:**
1. **Ручное обновление метаданных и дат торрентов по кнопке:**
   - Добавлен защищенный эндпоинт `POST /api/torrents/watchlist/[id]/refresh` для мгновенной актуализации метаданных конкретной карточки.
   - В карточку `TorrentWatchlistCard` и модальное окно деталей `TorrentWatchlistDetailModal` добавлена кнопка «Обновить данные» (`RefreshCw`) с плавной анимацией вращения и Toast-уведомлением.
   - Пользовательские предпочтения (`preferredQuality`, `preferredAudio`, `pinnedReleaseKey`, `targetSeason`, `maxReleasesCount`, `notifyOnce`) строго защищены и не перезаписываются.
2. **Опция автоматического фонового обновления (тихая сверка):**
   - Добавлено поле `autoRefreshTorrentMetadata` (по умолчанию `false`) в таблицу `user_settings` и контекст пользователя.
   - В интерфейс `TorrentsWatchlistView` добавлен эргономичный переключатель `Switch` в стиле UI/UX Pro Max с описанием и tooltip.
   - При включении опции сервис `TorrentMetadataRefreshService` выполняет тихую пакетную сверку записей старше 24 часов в фоне без блокировки интерфейса.
3. **Тестирование и документация:**
   - Добавлены unit-тесты в `apps/web/tests/torrent-metadata-refresh.test.ts` (96/96 тестов проходят).
   - Создан архитектурный документ `docs/modules/TORRENT_METADATA_SYNC_ARCHITECTURE.md`.

## 2026-09-02 (fix: canonical movie digital release dates, discover catalog list aggregator fix & comprehensive quality audit)

**Файлы:**
- `apps/web/src/lib/services/movie-digital-release-pick.ts`
- `apps/web/src/lib/integrations/tmdb/client.ts`
- `apps/web/src/lib/integrations/tmdb/cache-keys.ts`
- `apps/web/src/lib/services/release-catalog-aggregator.ts`
- `apps/web/src/app/api/releases/content/upcoming/route.ts`
- `apps/web/src/app/api/releases/content/genres/route.ts`
- `apps/web/src/modules/releases/types.ts`
- `apps/web/src/components/releases/release-content-card.tsx`
- `apps/web/src/components/releases/release-detail-modal.tsx`
- `apps/web/src/modules/releases/hooks.ts`
- `apps/web/src/app/[locale]/layout.tsx`
- `apps/web/src/app/[locale]/login/page.tsx`
- `apps/web/src/app/[locale]/settings/notifications/page.tsx`
- `apps/web/src/app/[locale]/settings/integrations/page.tsx`
- `apps/web/src/components/releases/releases-watchlist-view.tsx`
- `apps/web/src/lib/services/release-watchlist-service.ts`
- `apps/web/src/lib/services/release-watchlist-refresh-service.ts`
- `apps/web/src/lib/db/index.ts`
- `apps/web/src/lib/cache/store.ts`
- `apps/web/tests/movie-digital-release-date-service.test.ts`
- `apps/web/tests/releases-cache.test.ts`
- `docs/modules/MOVIE_DIGITAL_RELEASE_ARCHITECTURE.md`

**Изменения:**
1. **Канонические даты цифровых релизов, фильтрация и сортировка (Вариант А):**
   - Устранена подмена официальной даты цифрового релиза (PVOD) датами последующих подписочных стриминг-окон (SVOD) во всех слоях системы: карточки, модальные окна, каталог, тренды, поиск, Watchlist и расписание торрентов.
   - Синхронизирована фильтрация и сортировка по дате:
     - В `ReleaseCatalogAggregator` и `getUpcoming` фильтрация окна каталога строго исключает вышедшие ранее фильмы (`releaseDate < from`), а сортировка `sort=releaseDate` использует истинные канонические цифровые даты.
     - В `ReleasesWatchlistView` сортировка по дате релиза (`sort=releaseDate`) объединена для фильмов (`releaseDate`) и сериалов (`nextEpisodeDate`), гарантируя хронологический порядок ближайших релизов.
     - В `getTrending` фильмы обогащены каноническими цифровыми датами для корректного ранжирования и отображения.
   - Устранена подмена официальной даты цифрового релиза (PVOD) датами последующих подписочных стриминг-окон (SVOD) как в карточке деталей, так и в списке каталога (`ReleaseCatalogAggregator`).
   - В `resolveFromTmdbId`, `resolveFromImdb` и `enrichTmdbFromExternal` каноническая дата фильма из TMDB сделана приоритетной над внешними календарями стримингов (Trakt/Disney+).
   - В `loadUpcomingMovies` и `ReleaseCatalogAggregator.fetchMergedPool` внедрена строгая фильтрация по Варианту А: фильмы, чей официальный цифровой релиз состоялся до начала окна каталога (`releaseDate < from`, например `2026-07-21 < 2026-09-01`), считаются уже вышедшими и исключаются из списка предстоящих релизов.
   - Обновлены версии ключей кэша (`tmdb:upcoming:v3:...`, `releases:catalog:pool:v5:...`) для мгновенного сброса устаревших данных.
2. **Оптимизация производительности и нагрузки на БД:**
   - Полностью устранены синхронные записи в базу данных (`MediaExternalIdsService.upsert`) на горячем пути GET-запросов каталога.
   - Реализовано Page-Independent пуловое кэширование каталога в Redis с мгновенной пагинацией в памяти (<5ms при переключении страниц).
   - Внедрен механизм Request Coalescing (SingleFlight) для предотвращения stampede / лавинных запросов при холодном кэше.
   - Добавлены HTTP-заголовки `Cache-Control` (`public, max-age=60, s-maxage=300, stale-while-revalidate=1800`) для эндпоинта `/api/releases/content/upcoming`.
   - В React Query увеличено `staleTime` до 5 минут и добавлен `placeholderData: (prev) => prev` для плавной пагинации.
3. **Обогащение информации в карточках и деталях:**
   - В карточки релизов добавлено оригинальное название (`originalTitle`), если оно отличается от локализованного названия интерфейса.
   - Добавлен кликабельный бейдж со ссылкой на IMDb (`https://www.imdb.com/title/...`) с изоляцией клика (`stopPropagation`).
   - Улучшена типографика и компоновка метаинформации (год, рейтинг со звездой, жанры, статус релиза).
4. **Комплексный аудит качества, безопасности и предотвращения утечек:**
   - Настроен ESLint (`next/core-web-vitals`), исправлены все ошибки линтера (`<a> → <Link>`, зависимости `useEffect` в настройках).
   - Миграция шрифтов на `next/font/google` (`Sofia_Sans`) без блокировки внешними сетевыми запросами.
   - Синглтон для пула PostgreSQL (`postgres.js`) и защита от переполнения памяти `memoryCache` (eviction guard).
   - Все 92 unit-теста пройдены успешно (`92/92 pass`).

**Обоснование:**
Устранена рассинхронизация дат цифрового релиза между карточкой и каталогом, исключены ложные даты релизов, оптимизирована нагрузка на БД и сервер, код приведен к строгим стандартам качества и безопасности.

---

## 2026-08-05 (fix: catalog card grid Tailwind classes)

**Файлы:** `components/ui/catalog-grid.ts`, `releases-discover-view.tsx`, `releases-watchlist-view.tsx`, `torrents-watchlist-view.tsx`, `tailwind.config.ts`, `lib/ui/catalog-pagination.ts`.

**Изменения:** классы сетки `sm:grid-cols-5` перенесены из `src/lib` в `src/components` (и `lib` добавлен в Tailwind `content`), иначе JIT не генерировал utility и сетка оставалась в 1 колонку.

**Обоснование:** на Каталоге карточка растягивалась на всю ширину.

## 2026-08-05 (ci: fix quality — cache key test + pnpm action Node 24)

**Файлы:** `tests/releases-cache.test.ts`, `.github/workflows/ci.yml`.

**Изменения:**
- Тест `buildUpcomingCacheKey` обновлён под формат `tmdb:upcoming:v2:…:window`.
- `pnpm/action-setup` → `@v5` (Node.js 24), убрано deprecation-предупреждение Node 20.

**Обоснование:** quality job падал на устаревшем ожидании cache key после выравнивания окна каталога.

## 2026-08-05 (ui: pagination page size 25/50/100 + even card grid)

**Файлы:** `catalog-pagination.ts`, `catalog-pagination-bar.tsx`, `releases-discover-view.tsx`, `releases-watchlist-view.tsx`, `torrents-watchlist-view.tsx`, `release-content-card.tsx`, `torrent-watchlist-card.tsx`, messages, tests, `releases-precompute-service.ts`.

**Изменения:**
- На Каталоге, Списке и Торрентах — пагинация с выбором размера страницы **25 / 50 / 100**.
- Сетка карточек: **1 → 5 колонок** (`sm+`), чтобы полная страница делилась без «хвоста» (раньше 6 колонок при pageSize 24/25 ломали ряды).
- Общий `CatalogPaginationBar` + константы в `lib/ui/catalog-pagination.ts`.

**Обоснование:** ровная сетка и единый контроль размера страницы на страницах со списками карточек.

## 2026-08-05 (fix: Discover catalog window alignment)

**Файлы:** `release-catalog-aggregator.ts`, `tmdb/client.ts`, `tmdb/cache-keys.ts`, `tests/catalog-window.test.ts`, `docs/modules/RELEASES_ARCHITECTURE.md`.

**Изменения:**
- Discover больше не режет TMDB-выборку «2 месяца → top N» до отдельного окна 14 дней: aggregator и `getUpcoming` используют **одно** окно дат.
- По умолчанию окно = текущий + следующий календарный месяц; `RELEASES_CATALOG_WINDOW_DAYS` — опциональный rolling override.
- Cache keys `merged:v3` / `tmdb:upcoming:v2` включают границы окна, чтобы не отдавать устаревшие «урезанные» страницы.

**Обоснование:** на `/releases/discover` оставалось ~11 карточек и `hasNextPage=false`, потому что из топа 2-месячного Discover почти ничего не попадало в 14-дневный post-filter.

## 2026-07-29 (feat: multi-source movie digital date aggregation)

**Файлы:** `movie-digital-release-date-service.ts`, `release-schedule-date-service.ts`, `torrent-local-store.ts`, `tmdb/client.ts`, `trakt/client.ts`, `tmdb/cache-keys.ts`, `movie-digital-release-date-service.test.ts`, `docs/modules/MOVIE_DIGITAL_RELEASE_ARCHITECTURE.md`, `RELEASES_ARCHITECTURE.md`.

**Изменения:**
- Единый агрегатор digital dates: TMDB (все digital-like entries по регионам) + Watchmode + Trakt US.
- Display и schedule window: **earliest** дата среди всех источников, не «TMDB first + Watchmode fallback».
- `ReleaseScheduleDateService.resolveMovie` и torrent enrich используют агрегатор; `source` = победивший API.
- Cache keys `v3` для windowed movie release dates.

**Обоснование:** даты нужно сравнивать между всех доступных сервисов (FNAF2 и др.), а не полагаться только на TMDB.

## 2026-07-29 (fix: TMDB digital release date aggregation)

**Файлы:** `tmdb/digital-release-dates.ts`, `tmdb/client.ts`, `tmdb/cache-keys.ts`, `digital-release-dates.test.ts`, `docs/modules/MOVIE_DIGITAL_RELEASE_ARCHITECTURE.md`, `RELEASES_ARCHITECTURE.md`.

**Изменения:**
- Агрегация digital: все US entries type 4 + SVOD type 6 (note с платформой); **earliest** дата.
- Display (карточки/modal/torrent): earliest US digital без окна (FNAF2 → 2025-12-23, не 2026-08-03).
- Catalog/schedule window: earliest US digital **внутри окна**, не «canonical вне окна → null».
- Cache keys `v2` для сброса старых значений.

**Обоснование:** показывалась поздняя digital date; реальный первый digital (US VOD) терялся.

## 2026-07-29 (ui: torrent watchlist digital / premiere dates)

**Файлы:** `torrent-local-store.ts`, `torrents/types.ts`, `torrents/schedule-label.ts`, `torrent-watchlist-card.tsx`, `torrent-watchlist-detail-modal.tsx`, `tmdb/client.ts`, messages.

**Изменения:** при загрузке torrent watchlist TMDB enrich: фильмы — canonical digital date; сериалы — премьера сезона / следующий эпизод. Даты на карточке и в модалке.

**Обоснование:** в torrent watchlist не было понятно, когда ждать цифровой релиз.

## 2026-07-29 (ui: Releases digital / season premiere dates)

**Файлы:** `release-content-card.tsx`, `release-detail-modal.tsx`, `release-schedule-item.tsx`, `modules/releases/utils.ts`, `tmdb/client.ts` (`getContentDetail`, episode sort), messages.

**Изменения:**
- На карточке и в модалке фильмов показывается дата **цифрового** релиза.
- Для сериалов — дата премьеры сезона (E1) или ближайшего эпизода с читаемой подписью.
- `getContentDetail` для movie подставляет digital date; при выборе эпизода TMDB приоритет у E1.

**Обоснование:** без даты на карточке/в модалке непонятно что и когда выходит.

## 2026-07-29 (ui: integration service logos)

**Файлы:** `integration-service-icon.tsx`, `settings/integrations/page.tsx`, `public/icons/{anilist,myanimelist,shikimori}.svg`.

**Изменения:** в настройках интеграций inline SVG заменены на актуальные логотипы из `public/icons/` через общий компонент `IntegrationServiceIcon`.

**Обоснование:** единые брендированные иконки MAL / AniList / Shikimori в разделе подключения и выбора primary/secondary.

## 2026-07-29 (ui: torrent watchlist cards + detail modal)

**Файлы:** `torrent-watchlist-card.tsx`, `torrent-watchlist-detail-modal.tsx`, `torrents-watchlist-view.tsx`, `torrent-preferences-dialog.tsx`, messages.

**Изменения:** карточки с постером 2:3, бейджи и метаданные; клик открывает модалку с фильтрами, релизами и действиями; Trakt/TVmaze enrich остаётся на backend.

**Обоснование:** постеры и инфо были нечитаемы на маленьких thumbnail.

## 2026-07-29 (feat: user timezone + schedule Today + Releases posters)

**Файлы:** `timezone.ts`, `schedule-day.ts`, `drizzle/0008_user_timezone.sql`, `user-service`/`schema`/`types`, `appearance/page.tsx`, `anime-card.tsx`, `anime-detail-modal.tsx`, `schedule-view.tsx`, `release-catalog-aggregator.ts`, messages, tests, docs.

**Изменения:**
- Настройка IANA timezone в профиле (Внешний вид); даты в БД остаются UTC.
- «Сегодня» = календарный день в TZ пользователя (убран rolling 24h через границу суток); implied Shiki +7d сохранён.
- Короткий таймер «След. через N мин/ч/дн.» на карточке и в модалке.
- Releases: Trakt/TVmaze обогащаются через TMDB (`getContentDetail`), dedup по tmdbId+imdb, карточки без постера отфильтровываются.

**Обоснование:** корректное «Сегодня» и читаемый countdown; Discover без пустых дублей.

## 2026-07-29 (fix: Trakt calendars auth headers + streaming = movies)

**Файлы:** `integrations/trakt/client.ts`, `release-catalog-aggregator.ts`, `.env.example`, `docs/modules/RELEASES_ARCHITECTURE.md`.

**Изменения:** для публичных `/calendars/all/*` достаточно Client ID (`trakt-api-key`) + `User-Agent` / `trakt-api-version`; OAuth Bearer не используется. Streaming-календарь мержится как digital movies, не shows.

**Обоснование:** по docs Trakt OAuth нужен для `/calendars/my/*`; без User-Agent API может отклонять запросы.

## 2026-07-29 (feat: AniList next_episode + multi-source Releases)

**Файлы:** `catalog-next-episode.ts`, `library-service.ts`, `sync-service.ts`, `release-catalog-aggregator.ts`, `release-schedule-date-service.ts`, `release-watchlist-*.ts`, `releases-precompute-service.ts`, `integrations/{tvmaze,trakt,watchmode}/`, `modules/releases/utils.ts`, `docs/modules/{ANIME,RELEASES}_ARCHITECTURE.md`, `docs/openapi/releases.yaml`, `.env.example`, тесты.

**Изменения:**
- AniList: режим `fill-gaps-next-date` — при sync перезаписывается только `nextEpisodeDate`.
- Releases Discover: aggregator TMDB + TVmaze (+ Trakt при `TRAKT_CLIENT_ID`).
- Releases schedule: `ReleaseScheduleDateService` (TMDB digital / TVmaze episodes / Watchmode fallback); dates при add и batch refresh (movies + shows).
- Dashboard TZ: ISO-instant → `localDateKey` в локали браузера.
- Precompute прогревает merged catalog; env `TRAKT_CLIENT_ID`, `WATCHMODE_API_KEY`.

**Обоснование:** secondary AniList даёт актуальные эфиры; Discover и 7-дневное расписание покрывают стриминг/digital, а не только theatrical TMDB.

## 2026-07-24 (fix: «Сегодня» после сдвига next_episode на +7д)

**Файлы:** `apps/web/src/lib/integrations/schedule-day.ts`, `apps/web/tests/schedule-day.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** если Shiki уже переставил `nextEpisodeAt` на следующую неделю (+7д), UI восстанавливает предыдущий слот (`next − 7`) и держит тайтл в «Сегодня». Иначе пятничные эфиры пропадали из недели (ровно +7 не в гриде 0..6 и не в catching-up).

**Обоснование:** live БД — у пятничных тайтлов `next` уже 31.07, «Сегодня» пустое при вышедших сегодня сериях.

## 2026-07-24 (fix: MAL NSFW list + broken Shiki mal_id lookup)

**Файлы:** `apps/web/src/lib/integrations/providers.ts`, `apps/web/scripts/diag-mal-46488*.mjs`, `apps/web/scripts/verify-mal-46488-import.mjs`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:**
- MAL `fetchLibrary` всегда запрашивает `nsfw=true` — иначе API скрывает NSFW/часть Girls Love (MAL 46488: watching есть, в list без nsfw — нет).
- `resolveShikimoriIdByMalId`: убран REST `?mal_id=` (параметр игнорируется, брался чужой `response[0]`); lookup через GraphQL `ids` + проверка `malId` / `isCensored`.

**Обоснование:** 46488 в `anime_catalog` (censored), в MAL watching, но не попадал в `user_library_entries` — secondary gap не видел тайтл в schedule fetch.

## 2026-07-24 (fix: застрявшие pending правки тайтлов)

**Файлы:** `apps/web/src/lib/queue/queues.ts`, `workers.ts`, `scheduler.ts`, `names.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/app/api/user/integrations/sync/queue/route.ts`, `apps/web/src/components/sync-queue-panel.tsx`, `apps/web/messages/*`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:**
- `enqueueEntrySync` больше не блокируется старым completed/failed `jobId` — снимает и ставит заново; `removeOnComplete: true`.
- Минутный drain pending через scheduler + job `process-entry-sync-drain`.
- Кнопка «Запустить обработку» + `POST /api/user/integrations/sync/queue` (`flushPendingEntrySyncs`).
- Счётчики pending/processing/failed через `COUNT(*)`, не из лимита 40 строк.

**Обоснование:** 40 правок висели в pending при processing=0 — повторный enqueue с тем же BullMQ jobId тихо падал, drain не было.

## 2026-07-24 (ui: очередь синхронизации на интеграциях)

**Файлы:** `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/app/api/user/integrations/sync/queue/route.ts`, `apps/web/src/components/sync-queue-panel.tsx`, `apps/web/src/[locale]/settings/integrations/page.tsx`, `apps/web/messages/*`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** панель «Очередь и задачи» — counts, последние sync jobs, pending/failed правки тайтлов с названиями; автообновление при активной работе; API `GET /api/user/integrations/sync/queue`.

**Обоснование:** на интеграциях было непонятно, что в очереди и работает ли sync.

## 2026-07-24 (ui: компактные карточки на mobile/PWA)

**Файлы:** `apps/web/src/components/schedule-view.tsx`, `apps/web/src/components/anime-card.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`.

**Изменения:** сетка расписания `grid-cols-2` на мобиле (как Releases); компактные отступы/заголовки/empty state; у карточек на xs скрыты описание и жанры, уменьшены паддинги, touch-target ≥44px для +/− и меню.

**Обоснование:** одна колонка + полный poster делали карточку на весь экран PWA.

## 2026-07-24 (fix: цензура Shiki = gap для secondary)

**Файлы:** `apps/web/src/lib/integrations/providers.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/tests/provider-http-error.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** `probeShikimoriAnimeExists` / resolve by MAL считают `isCensored` **unusable** (не эталон primary). Такие тайтлы (напр. MAL 46488) импортируются с secondary и не блокируются «есть в API Shiki».

**Обоснование:** цензурный тайтл виден в API, но list/write недоступны — secondary должен закрывать gap.

## 2026-07-24 (fix: вышедшие сегодня не скрываются из «Сегодня»)

**Файлы:** `apps/web/src/lib/integrations/schedule-day.ts`, `apps/web/src/components/schedule-view.tsx`, `apps/web/tests/schedule-day.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** тайтлы с эфиром сегодня / за последние 24ч остаются в блоке «Сегодня», а не пропадают из недели в catching-up из‑за `daysUntilRelease < 0` (уже вышло / сдвиг TZ).

**Обоснование:** после выхода серии расписание выглядело пустым на сегодня.

## 2026-07-24 (sync: primary эталон при сравнении сервисов)

**Файлы:** `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/services/library-service.ts`, `apps/web/src/lib/integrations/providers.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:**
- Primary всегда эталон vs secondary: есть на primary без статуса → не импортируем secondary, cascade удаляет и пушит отсутствие.
- Gap только если тайтла физически нет на primary (`probe` / `resolveShikimoriIdByMalId`).
- Primary → local с `preserveOutOfSync`; затем push primary-состояния на остальные.
- Outbound «из каталога» только для явных правок (`manual_update` / `retry_sync`), не для secondary-import.

**Обоснование:** secondary не должен перебивать primary; ручные правки в AniSync должны уходить на все сервисы без случайных откатов/удалений от импорта.

## 2026-07-24 (fix: gap с secondary когда тайтла нет на primary)

**Файлы:** `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/integrations/library-schedule-import.ts`, `apps/web/tests/library-schedule-import.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:**
- Gap = нет в **membership** primary (malId / external id), а не «в каталоге есть shiki id».
- Cascade: primary эталон, но если аниме физически нет на Shiki (probe) — не удаляем (оставляем secondary).
- Schedule: `planned` + `currently_airing` импортируется без `nextEpisodeDate` (иначе MAL PTW airing не попадал в каталог).

**Обоснование:** MAL 46488 и подобные — нет на Shiki, есть на MAL secondary, но не загружались / сносились.

## 2026-07-24 (fix: локальные правки не затираются inbound)

**Файлы:** `apps/web/src/lib/services/library-service.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/integrations/library-schedule-import.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** schedule refresh больше не перезаписывает статус/серии/оценки уже локальных записей с primary (`onExistingLibrary: 'keep'`). `upsertLibraryEntries` / `upsertLibraryEntry` по умолчанию не трогают `outOfSync`. После refresh outbound пушит новые с primary + все pending локальные правки (каталог → сервисы), а не «состояние primary на всех».

**Обоснование:** правки в AniSync откатывались stale refresh и уходили на сервисы уже затёртыми данными primary.

## 2026-07-24 (fix: cascade + gap secondary)

**Файлы:** `apps/web/src/lib/services/sync-service.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** уточнены правила cascade/gap — см. запись «gap с secondary когда тайтла нет на primary».

**Обоснование:** primary — эталон при наличии тайтла на сервисе; physically missing → secondary.

## 2026-07-24 (sync: recovery когда Shikimori недоступен)

**Файлы:** `apps/web/src/lib/integrations/provider-types.ts`, `apps/web/src/lib/integrations/providers.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/services/library-service.ts`, `apps/web/src/components/anime-card.tsx`, `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/messages/*`, `apps/web/tests/provider-http-error.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** `ProviderHttpError` + probe каталога Shiki; при 404/422 write и отсутствующем anime — DELETE rate, rebind на secondary, push на остальные; null-safe rates; бейдж «Недоступно на Shikimori».

**Обоснование:** после цензуры/удаления тайтла с Shiki user_rate остаётся, PATCH падает и блокирует sync на MAL/AL.

## 2026-07-24 (fix: secondary не затирает локальные правки)

**Файлы:** `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/services/library-service.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** schedule refresh с secondary/MAL только **добавляет** gap-тайтлы; уже локальные записи не перезаписываются. При `outOfSync` — повторный outbound sync. `upsertLibraryEntry(..., onExistingLibrary: 'keep')`.

**Обоснование:** правки статуса/серий на тайтле только с MAL откатывались inbound refresh с secondary.

## 2026-07-24 (deploy: один image для web/worker/scheduler)

**Файлы:** `docker-compose.yml`, `apps/web/Dockerfile`, `docs/COOLIFY_DEPLOY.md`.

**Изменения:** общий `anisync-runtime:local`; `build` только у `web`. Worker/scheduler берут тот же image.

**Обоснование:** Coolify трижды экспортировал один тяжёлый образ → деплой зависал на unpack/provenance.

## 2026-07-24 (fix: dropped не в расписании)

**Файлы:** `apps/web/src/app/api/user/anime/route.ts`, `apps/web/src/lib/services/library-types.ts`, `apps/web/src/lib/services/library-service.ts`, `apps/web/src/components/schedule-view.tsx`, `apps/web/tests/library-schedule-import.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** `/api/user/anime` по умолчанию отдаёт только schedule-статусы; UI недели/catching-up отсекает `dropped`/`completed`/`on_hold`.

**Обоснование:** тайтлы «Брошено» с датой серии попадали в календарь расписания.

## 2026-07-24 (fix: Shiki badge → AniList URL)

**Файлы:** `apps/web/src/lib/integrations/provider-links.ts`, `apps/web/tests/provider-links.test.ts`.

**Изменения:** `catalog.url` применяется только к бейджу того сервиса, чей хост в URL; чужой URL (например AniList при source=Shikimori) больше не подменяет ссылку Shiki.

**Обоснование:** общий catalog.url с другого провайдера ломал бейдж «Shiki».

## 2026-07-24 (ui: sync badge layout in detail modal)

**Файлы:** `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/src/components/anime-card.tsx`.

**Изменения:** кнопка «Повторить синхронизацию» не показывается при pending/processing; в detail modal блок статуса + кнопка переведены на колонку с переносом, без обрезки текста.

**Обоснование:** при статусе «в очереди» кнопка перекрывала бейдж и обрезалась справа.

## 2026-07-24 (deploy: авто-миграции при старте web)

**Файлы:** `apps/web/src/lib/db/migrate.ts`, `docs/COOLIFY_DEPLOY.md`, `docs/DB_ARCHITECTURE.md`.

**Изменения:** путь к `drizzle/` в migrate резолвится от файла (не от cwd); в Coolify/DB docs зафиксировано, что `0007` и последующие SQL применяются entrypoint `web` при деплое.

**Обоснование:** миграции на проде должны идти автоматически, без ручного шага после deploy.

## 2026-07-24 (integrations: primary/secondary + full catalog sync)

**Файлы:** `apps/web/src/lib/db/schema.ts`, `apps/web/drizzle/0007_secondary_service.sql`, `apps/web/src/lib/types.ts`, `apps/web/src/lib/services/user-service.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/app/api/user/settings/route.ts`, `apps/web/src/app/api/user/integrations/sync/catalog/route.ts`, `apps/web/src/app/[locale]/settings/integrations/page.tsx`, `apps/web/messages/*`, `docs/modules/ANIME_ARCHITECTURE.md`, `docs/COOLIFY_DEPLOY.md`, `docs/DB_ARCHITECTURE.md`.

**Изменения:**
- Поле `secondary_service` + выбор Primary/Secondary на экране интеграций.
- Кнопка и job `primary_catalog_push`: полный membership primary → local → push на остальные сервисы; тайтлы вне primary не трогаем.
- Schedule refresh заполняет gaps сначала с explicit secondary.
- `0007_secondary_service.sql` подхватывается entrypoint `web` при деплое (`RUN_MIGRATIONS=true`); ручной migrate на проде не нужен. Документация Coolify/DB уточнена.

**Обоснование:** явная модель эталона и отдельная операция выравнивания всех connected под каталог primary.

## 2026-07-24 (sync: primary всегда authoritative)

**Файлы:** `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/integrations/library-schedule-import.ts`, `apps/web/tests/library-schedule-import.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** refresh берёт primary membership → upsert (schedule + выравнивание локальных, в т.ч. completed) → **push всех primary entries** на остальные сервисы; secondary только если тайтла нет на primary. «Продолжаю смотреть» тоже идёт из primary.

**Обоснование:** статус/прогресс с primary должен побеждать (пример: primary=просмотрено, MAL=смотрю → везде просмотрено).

## 2026-07-24 (fix: ложный cascade delete с secondary)

**Файлы:** `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/integrations/providers.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** external delete детектится **только по primary membership**; secondary больше не триггерят wipe; защита от пустого/урезанного ответа API; Shikimori `externalAnimeId` нормализуется в `String`.

**Обоснование:** AniList id enrichment + cascade «с любого сервиса» удаляли тайтлы с primary (ложный массовый wipe в истории Shikimori). Primary всегда authoritative.

## 2026-07-24 (ui: ссылки на сервисы + бейдж источника)

**Файлы:** `apps/web/src/lib/integrations/provider-links.ts`, `apps/web/src/lib/services/library-service.ts`, `apps/web/src/lib/services/library-types.ts`, `apps/web/src/lib/types.ts`, `apps/web/src/components/provider-service-links.tsx`, `apps/web/src/components/anime-card.tsx`, `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/src/components/schedule-view.tsx`, `apps/web/messages/*`, `docs/CHANGELOG.md`.

**Изменения:** в API библиотеки отдаются `serviceLinks` по всем известным `anime_service_ids` (+ MAL по `mal_id`); на карточке — бейдж источника и компактные ссылки; в модалке — полный блок «На сервисах».

**Обоснование:** удобный переход на Shikimori/MAL/AniList и понимание, откуда взят тайтл в смешанном каталоге.

## 2026-07-24 (ui: индикатор фонового schedule refresh)

**Файлы:** `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/app/api/user/anime/route.ts`, `apps/web/src/components/schedule-view.tsx`, `docs/CHANGELOG.md`.

**Изменения:** статус фонового `schedule_refresh` пишется в `sync_jobs` (видно между запросами); API отдаёт live status; на расписании — заметный бейдж со спиннером «Обновление списка…».

**Обоснование:** in-memory Set не переживал poll/другие инстансы, индикатор сразу пропадал.

## 2026-07-24 (anime: catching-up import вне окна 14 дней)

**Файлы:** `apps/web/src/lib/integrations/library-schedule-import.ts`, `apps/web/tests/library-schedule-import.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** schedule-import всегда тянет **watching/rewatching** (даже без даты или с эфиром за пределами 14 дней) для блока «Продолжаю смотреть»; окно 14 дней остаётся только для **planned**.

**Обоснование:** иначе тайтлы в статусе «смотрю» вне окна не попадали в локальную библиотеку и секция catching-up была пустой.

## 2026-07-24 (ci: pnpm version из packageManager)

**Файлы:** `.github/workflows/ci.yml`.

**Изменения:** убран дублирующий `version: 9` у `pnpm/action-setup` (используется `packageManager: pnpm@9.15.0`); checkout/setup-node обновлены до v5.

**Обоснование:** CI падал с `ERR_PNPM_BAD_PM_VERSION` из‑за конфликта version в Action и package.json.

## 2026-07-24 (anime: outbound upsert-all, cascade delete, search/add)

**Файлы:** `apps/web/src/lib/integrations/provider-types.ts`, `apps/web/src/lib/integrations/providers.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/services/library-service.ts`, `apps/web/src/app/api/user/anime/search/route.ts`, `apps/web/src/app/api/user/library/route.ts`, `apps/web/src/components/add-anime-dialog.tsx`, `apps/web/src/components/schedule-view.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:**
- Outbound sync на все connected: create missing (Shikimori POST `user_rates`), порядок primary → MAL → rest.
- Cascade delete: UI DELETE и детект external delete через `membership` на refresh; soft prune (не удалять по окну 14 дней).
- После primary refresh — push изменившихся entries на остальные сервисы.
- `searchAnime` + `GET /api/user/anime/search` + `POST /api/user/library`; UI-диалог добавления на расписании.

**Обоснование:** единая модель sync действий и возможность добавлять тайтлы без ручного импорта всего списка.

## 2026-07-24 (anime: primary владеет метаданными каталога)

**Файлы:** `apps/web/src/lib/services/library-service.ts`, `apps/web/src/lib/services/sync-service.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** secondary (MAL/AniList) больше не перезаписывают обложку/описание тайтлов с primary; порядок fallback для «нет на primary»: MAL → остальные. Режим каталога `fill-gaps` / `link-only`.

**Обоснование:** при primary=Shikimori обложки ошибочно подменялись AniList CDN после mixed import.

## 2026-07-24 (fix: обложки MAL/AniList CDN)

**Файлы:** `apps/web/next.config.ts`.

**Изменения:** в `images.remotePatterns` добавлены `cdn.myanimelist.net`, `api-cdn.myanimelist.net`, `*.anilist.co` и `*.shikimori…` — реальные хосты постеров, которые отдаёт API.

**Обоснование:** Next/Image блокировал обложки (битая картинка), т.к. были разрешены только `myanimelist.net` / `anilist.co`, а CDN — `cdn.myanimelist.net` и `s4.anilist.co`.

## 2026-07-24 (anime: мгновенная загрузка + смешанный каталог)

**Файлы:** `apps/web/src/app/api/user/anime/route.ts`, `apps/web/src/app/api/internal/schedule-refresh/process/route.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/services/library-service.ts`, `apps/web/src/lib/services/catalog-match.ts`, `apps/web/src/lib/integrations/providers.ts`, `apps/web/src/lib/queue/*`, `apps/web/src/modules/anime/jobs.ts`, `apps/web/src/components/schedule-view.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`, `apps/web/src/lib/config.ts`, `docs/modules/ANIME_ARCHITECTURE.md`, `docs/PLATFORM_ARCHITECTURE.md`, `apps/web/tests/catalog-match.test.ts`.

**Изменения:** `/api/user/anime` отдаёт БД сразу, фоновый `anime.schedule.refresh` (TTL 15м); import со всех подключённых провайдеров с матчем по `mal_id` / AniList `idMal` и title-fallback; outbound sync с per-service ID и primary-first.

**Обоснование:** F5 больше не ждёт внешний fetch; цензурные/отсутствующие на Shikimori тайтлы подтягиваются из MAL/AniList и синкаются туда, где они есть.

## 2026-07-22 (anime: удаление статуса из списка)

**Файлы:** `apps/web/src/app/api/user/library/[id]/route.ts`, `apps/web/src/lib/services/library-service.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/src/lib/integrations/provider-types.ts`, `apps/web/src/lib/integrations/providers.ts`, `apps/web/src/components/anime-card.tsx`, `apps/web/src/components/anime-detail-modal.tsx`, `apps/web/src/components/schedule-view.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** добавлен `DELETE /api/user/library/[id]` — удаляет запись библиотеки локально и best-effort на primary/auto-sync провайдерах (Shikimori / MAL / AniList). В карточке и модалке — действие «Удалить из списка».

**Обоснование:** раньше можно было только менять статус, но не убирать аниме из списка AniSync.

## 2026-07-22 (anime: точечный import расписания)

**Файлы:** `apps/web/src/lib/integrations/library-schedule-import.ts`, `apps/web/src/lib/integrations/providers.ts`, `apps/web/src/lib/integrations/provider-types.ts`, `apps/web/src/lib/services/sync-service.ts`, `apps/web/tests/library-schedule-import.test.ts`, `docs/modules/ANIME_ARCHITECTURE.md`.

**Изменения:** primary import больше не тянет всю библиотеку (completed/dropped/…). Скачиваются только `watching` / `planned` / `rewatching`, затем оставляются тайтлы с эфиром/стартом в ближайшие 14 дней (текущая + следующая неделя).

**Обоснование:** полный импорт (~тысячи записей) раздувает БД и тормозит sync; для расписания нужны только активные тайтлы на ближайшие недели.

## 2026-07-21 (torrents: удаление раздачи из БД при откреплении)


**Файлы:** `apps/web/src/lib/services/torrent-local-store.ts`, `docs/modules/TORRENTS_ARCHITECTURE.md`.

**Изменения:** `unpin` удаляет соответствующую запись из `torrent_releases` (по `info_hash` / aliases); при смене pin предыдущая раздача тоже удаляется из БД.

**Обоснование:** откреплённый релиз не должен оставаться в истории и мешать повторному уведомлению/охоте.

## 2026-07-21 (fix: login 500 через PgBouncer)


**Файлы:** `apps/web/src/lib/db/index.ts`, `apps/web/src/lib/db/migrate.ts`, `apps/web/src/app/api/auth/login/route.ts`, `docs/COOLIFY_DEPLOY.md`.

**Изменения:** для postgres.js включён `prepare: false` (совместимость с PgBouncer `:6432`); ошибки логина пишутся в лог (`Login failed`).

**Обоснование:** миграции проходили, а `POST /api/auth/login` отдавал 500 — типичный симптом prepared statements за transaction-mode pooler.

## 2026-07-21 (torrents: год в поиске + фильтр СТ/субтитров)


**Файлы:** `apps/web/src/lib/torrents/watcher/filters.ts`, `apps/web/src/lib/services/torrent-watcher-service.ts`, `apps/web/tests/torrent-watcher.test.ts`, `docs/modules/TORRENTS_ARCHITECTURE.md`.

**Изменения:** для фильмов с годом текстовый поиск только с годом (без fallback `Carrie` → 1976); год проверяется даже при IMDb-совпадении, если в названии другой год; `russian` требует маркеры озвучки (AVO/DVO/дубляж/RUS) и отсекает `СТ`/субтитры.

**Обоснование:** ложные срабатывания на ремейки без года и на раздачи только с субтитрами при фильтре «русский».

## 2026-07-21 (torrents: junk-фильтр + pin search по клику)


**Файлы:** `apps/web/src/lib/torrents/watcher/filters.ts`, `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`, `apps/web/tests/torrent-watcher.test.ts`, `docs/modules/TORRENTS_ARCHITECTURE.md`.

**Изменения:** расширен фильтр низкокачественных раздач (HDTS / TS / CAM / Telesync / Screener и др.); поиск кандидатов для закрепления только по кнопке (без автозапроса при открытии диалога); открепление и замена закреплённой раздачи.

**Обоснование:** не показывать/не уведомлять о CAM/TS; не дёргать Prowlarr при каждом открытии настроек.

## 2026-07-21 (torrents: формат TG NightWatcher + ручная отправка)


**Файлы:** `apps/web/src/lib/integrations/telegram/bot.ts`, `apps/web/src/lib/torrents/watcher/release-links.ts`, `apps/web/src/lib/services/torrent-watcher-service.ts`, `apps/web/src/lib/services/torrent-facade.ts`, `apps/web/src/app/api/torrents/watchlist/[id]/notify/route.ts`, `apps/web/src/lib/torrents/types.ts`, `apps/web/src/modules/torrents/api.ts`, `apps/web/src/modules/torrents/hooks.ts`, `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`, `apps/web/src/lib/config.ts`, `docker-compose.yml`, `.env.example`, `apps/web/.env.example`, `docs/modules/TORRENTS_ARCHITECTURE.md`, `docs/API_MAPPING.md`, `docs/ENV_INVENTORY.md`.

**Изменения:** уведомления о торрентах в формате NightWatcher (постер + HTML: title/year/IMDb/genre, релиз, размер, magnet / Prowlarr / страница раздачи); кнопка ручной отправки в Telegram у кандидатов; `POST /api/torrents/watchlist/[id]/notify`; опциональный `PROWLARR_PUBLIC_URL` для кликабельных download-ссылок вне Docker-сети.

**Обоснование:** нужен привычный формат NW и возможность вручную продублировать уведомление без ожидания watcher.

## 2026-07-21 (fix: web unhealthy → deploy fail)


**Файлы:** `docker-compose.yml`.

**Изменения:** healthcheck web/worker/scheduler на чистом `node -e` (без `tsx`); `depends_on` снова `service_started`.

**Обоснование:** Coolify — build OK, но `web is unhealthy` блокировал `compose up` (worker/scheduler ждут healthy).

## 2026-07-21 (Releases: статус «Просмотрено» в watchlist)

**Файлы:** `apps/web/src/lib/db/schema.ts`, `apps/web/src/lib/services/release-watchlist-service.ts`, `apps/web/src/app/api/releases/watchlist/route.ts`, `apps/web/src/app/api/releases/watchlist/[id]/route.ts`, `apps/web/src/modules/releases/types.ts`, `apps/web/src/modules/releases/api.ts`, `apps/web/src/modules/releases/hooks.ts`, `apps/web/src/modules/releases/utils.ts`, `apps/web/src/components/releases/release-detail-modal.tsx`, `apps/web/src/components/releases/release-content-card.tsx`, `apps/web/src/components/releases/releases-watchlist-view.tsx`, `apps/web/src/components/releases/releases-discover-view.tsx`, `apps/web/src/components/releases/release-schedule-item.tsx`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`, `docs/openapi/releases.yaml`, `docs/modules/RELEASES_ARCHITECTURE.md`.

**Изменения:** добавлен статус watchlist `watched` («Просмотрено»); быстрая смена статуса через сегментированные кнопки на карточках списка; фильтр и счётчик по просмотренным; цикл статусов в каталоге расширен до `plan → watching → watched`.

**Обоснование:** пользователям нужно отмечать просмотренные релизы и быстро переключать статус без открытия модалки.

## 2026-07-21 (torrents: настройки quality/audio и редактирование метаданных)

**Файлы:** `apps/web/src/components/torrents/torrent-preferences-dialog.tsx`, `apps/web/src/lib/torrents/types.ts`, `apps/web/src/lib/services/torrent-local-store.ts`, `apps/web/src/app/api/torrents/watchlist/[id]/route.ts`, `apps/web/src/modules/torrents/api.ts`, `apps/web/src/modules/torrents/hooks.ts`, `apps/web/messages/ru.json`, `apps/web/messages/en.json`.

**Изменения:** в диалоге настроек торрента поля Quality и Audio заменены на combobox с пресетами и свободным вводом; добавлена секция редактирования метаданных карточки (title, originalTitle, year, genre, posterUrl). PATCH API и local store принимают новые поля.

**Обоснование:** пользователю нужны пресеты фильтров из watcher и возможность править метаданные без повторного добавления из TMDB.

## 2026-07-21 (compose: health checks для web/worker/scheduler)

**Файлы:** `docker-compose.yml`, `apps/web/scripts/healthcheck-web.ts`, `apps/web/scripts/healthcheck-queue.ts`, `docs/COOLIFY_DEPLOY.md`.

**Изменения:** единые health checks в compose — `web` проверяет `/api/health`, `worker`/`scheduler` — ping Redis; `depends_on` с `service_healthy`.

**Обоснование:** Coolify показывал Running (unknown); Traefik нужен корректный Docker health status.

## 2026-07-21 (fix: OAuth redirect на 0.0.0.0:3000)

**Файлы:** `apps/web/src/lib/integrations/oauth.ts`.

**Изменения:** после callback интеграции редирект идёт на `APP_BASE_URL`, а не на `request.url` (в Docker за прокси это `http://0.0.0.0:3000`).

**Обоснование:** после OAuth пользователь попадал на неверный URL.

## 2026-07-21 (fix: client crash — env validation in browser)

**Файлы:** `apps/web/src/lib/config.ts`, `apps/web/src/lib/feature-flags.ts`, `apps/web/src/lib/feature-flags.server.ts`, `apps/web/package.json`.

**Изменения:** серверная валидация env (`DATABASE_URL`, `JWT_SECRET` и т.д.) больше не выполняется в клиентском бандле. `feature-flags` разделён на client/server; `env` загружается лениво только на сервере.

**Обоснование:** на anisync.ru падал клиент с `Invalid environment configuration: APP_BASE_URL: Required; …`.

## 2026-07-20 (compose: внешний Redis через REDIS_URL)

**Файлы:** `docker-compose.yml`, `.env.example`, `apps/web/docker/entrypoint.sh`, `docs/COOLIFY_DEPLOY.md`, `docs/PLATFORM_ARCHITECTURE.md`, `docs/ENV_INVENTORY.md`.

**Изменения:** сервис `redis` снова убран из compose. Redis — отдельный Coolify Database; приложение подключается только через `REDIS_URL`. Entrypoint требует непустой `REDIS_URL`.

**Обоснование:** Redis деплоится отдельно в Coolify, не в стеке приложения.

## 2026-07-20 (compose: вернули сервис redis)

**Файлы:** `docker-compose.yml`, `.env.example`, `apps/web/docker/entrypoint.sh`, `docs/COOLIFY_DEPLOY.md`.

**Изменения:** снова поднимается `redis:7-alpine` в стеке; `REDIS_URL` по умолчанию `redis://redis:6379`; web/worker/scheduler ждут healthy redis.

**Обоснование:** без сервиса redis в compose Redis не деплоился вместе с приложением.

## 2026-07-20 (fix: scheduler exit 0 → restart loop)

**Файлы:** `apps/web/src/lib/queue/scheduler.ts`, `apps/web/scripts/scheduler.ts`, `docker-compose.yml`.

**Изменения:** после регистрации repeatable jobs scheduler больше не закрывает все Queue (и добавлен явный keep-alive). Раньше Node сразу делал exit 0 → Docker restart loop. В compose задан `ANISYNC_PROCESS` для логов.

**Обоснование:** логи показали многократный «Scheduler is running» каждые ~1–2 с при живом web/worker.

## 2026-07-20 (Coolify: внешний Redis через predefined network)

**Файлы:** `docker-compose.yml`, `.env.example`, `apps/web/docker/entrypoint.sh`, `docs/COOLIFY_DEPLOY.md`.

**Изменения:** убран встроенный сервис `redis` из compose. `REDIS_URL` снова берётся из Coolify env (internal hostname + Connect To Predefined Network). Стек: только `web` / `worker` / `scheduler`.

**Обоснование:** при Connect To Predefined Network Coolify Redis резолвится; дублирующий redis в compose не нужен.

## 2026-07-20 (fix: restart loop web/worker)

**Файлы:** `apps/web/docker/entrypoint.sh`, `apps/web/src/lib/db/migrate.ts`, `apps/web/src/lib/db/index.ts`, `docker-compose.yml`, `docs/COOLIFY_DEPLOY.md`.

**Изменения:** entrypoint подставляет `REDIS_URL` если пустой и проверяет `DATABASE_URL`/`JWT_SECRET`; миграции с SSL и корректным exit; `REDIS_URL` в compose зафиксирован на `redis://redis:6379`; безопасный разбор sslmode при спецсимволах в пароле.

**Обоснование:** пустой `REDIS_URL` из Coolify UI ронял worker/scheduler (`exit 1` → 10 restarts); падение migrate не давало стартовать web.

## 2026-07-20 (Coolify: только DATABASE_URL, без POSTGRES_*)

**Файлы:** `docker-compose.yml`, `.env.example`, `docs/COOLIFY_DEPLOY.md`, `docs/PLATFORM_ARCHITECTURE.md`, `docs/ENV_INVENTORY.md`.

**Изменения:** сервис `postgres` убран из compose. БД — внешняя через единственную переменную `DATABASE_URL`. `POSTGRES_USER` / `PASSWORD` / `DB` больше не используются. В стеке остаются `web` / `worker` / `scheduler` + `redis`.

**Обоснование:** в Coolify уже есть готовый Postgres connection string; дублировать креды в отдельных env не нужно.

## 2026-07-20 (fix: Coolify postgres unhealthy)

**Файлы:** `docker-compose.yml`, `docs/COOLIFY_DEPLOY.md`

**Изменения:** дефолт для `POSTGRES_PASSWORD`, более терпимый healthcheck (`start_period`, shell-дефолты пользователя/БД), в гайде — диагностика `postgres unhealthy`.

**Обоснование:** официальный образ Postgres без пароля сразу выходит; Coolify-деплой останавливался на `depends_on`.

## 2026-07-20 (fix: Docker build — zod hoist + profile schema)

**Файлы:** `apps/web/Dockerfile`, `apps/web/src/app/[locale]/settings/profile/page.tsx`, `apps/web/src/lib/config.ts`

**Изменения:**
- Dockerfile копирует `apps/web/node_modules` (zod@3), а не только корневой hoist (там zod@4 от Serwist) — иначе `next build` падает на typecheck.
- Убран `z.string({ required_error })` в profile form (несовместимо с zod 4 API, если резолвится неверный пакет).
- Пустые строки env из Coolify трактуются как unset; в builder — placeholder secrets для import `config.ts`.

**Обоснование:** Coolify падал на `RUN pnpm run build` из‑за type error Zod при резолве zod@4 из root `node_modules`.

## 2026-07-20 (fix: pnpm-lock для Docker/Coolify build)

**Файлы:** `pnpm-lock.yaml`

**Изменения:** синхронизирован lockfile с `apps/web/package.json` (убраны устаревшие записи `firebase`, `jsonwebtoken`, `@types/jsonwebtoken`). `pnpm install --frozen-lockfile` в Dockerfile снова проходит.

**Обоснование:** Coolify build падал на `RUN pnpm install --filter @anisync/web... --frozen-lockfile` с `ERR_PNPM_OUTDATED_LOCKFILE`.

## 2026-07-20 (Coolify + docker-compose.yml)

### Деплой через Coolify Docker Compose

**Файлы:** `docker-compose.yml`, `docs/COOLIFY_DEPLOY.md`, `.env.example`, `docs/PLATFORM_ARCHITECTURE.md`.

**Изменения:**
- `docker-compose.yml` адаптирован под Coolify: полный стек `postgres` + `redis` + `web` + `worker` + `scheduler`; порт `web` = `3000` для Proxy; env через явный `environment:` + `${VAR}` (без `env_file`); убран profile `bundled-data`.
- `docs/COOLIFY_DEPLOY.md` снова про Coolify UI (создание Compose-ресурса, env, домен, rebuild, admin).
- `.env.example` — шаблон ключей для Coolify Environment Variables с URL на хосты `postgres`/`redis`.

**Обоснование:** прод на сервере идёт через Coolify Compose, а не ручной `docker compose` на хосте.

## 2026-07-20 (README — продуктовое описание)

**Файлы:** `README.md`

**Изменения:** README сведён к описанию продукта (модули, функционал, стек, ссылка на anisync.ru). Убраны быстрый старт, env, команды, деплой, troubleshooting и прочие инструкции по локальному запуску — продукт позиционируется как веб-сервис с регистрацией на сайте.

**Обоснование:** пользователи настраивают AniSync через UI, а не через клон репозитория.

## 2026-07-20 (деплой: Docker Compose + корневой `.env`)

### Серверный деплой через compose; гайд переписан

**Файлы:** `docker-compose.yml`, `.env.example`, `docs/COOLIFY_DEPLOY.md`, `README.md`, `docs/GREENFIELD.md`, `docs/ENV_INVENTORY.md`, `docs/PLATFORM_ARCHITECTURE.md`.

**Изменения:**
- `docker-compose.yml` — runtime из корневого `.env` (`env_file` + `${VAR}`); по умолчанию только `web`/`worker`/`scheduler`; Postgres/Redis — профиль `bundled-data`; healthcheck web через Node `fetch`; `restart: unless-stopped`; порт `WEB_PORT`.
- Корневой `.env.example` восстановлен как канон для compose-деплоя.
- `docs/COOLIFY_DEPLOY.md` переписан под Docker Compose на сервере (больше не Coolify UI resources).
- README / ENV_INVENTORY / GREENFIELD синхронизированы.

**Обоснование:** единый путь «клонировал → заполнил `.env` → `docker compose up`» без отдельных Coolify application resources.

## 2026-07-20 (репозиторий: cleanup + переписан README)

### Очистка исторических planning/parity-документов и обновление верхнеуровневой документации

**Удалены файлы:**
- Планы объединения сервисов: `docs/SERVICE_CONSOLIDATION_PLAN.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`, `docs/REPO_DECOMMISSION.md`.
- Legacy parity/cutover-аудиты: `docs/LEGACY_PARITY_AUDIT.md`, `docs/POST_AUDIT_CLOSURE_PLAN.md`, `docs/SCHEMA_PARITY.md`, `docs/DUAL_WRITE_CUTOVER.md`, `docs/RELEASES_BETA_CUTOVER.md`, `docs/RELEASES_PARITY_CHECKLIST.md`, `docs/AUTH_SESSION_MAPPING.md`, `docs/SECURITY_NOTES.md`.
- Legacy миграционные скрипты (OnTrash/NightWatcher): `scripts/migrate-ontrash-users.ts`, `scripts/migrate-ontrash-watchlist.ts`, `scripts/migrate-nightwatcher-watchlist.ts`, `scripts/migrate-verify-counts.ts`, `scripts/apply-nw-tables-on-anisync.ts`.
- Устаревшие схема-снимки: `docs/schemas/nightwatcher.sql`, `docs/schemas/ontrash.sql`.
- Разовые setup/миграционные заметки в корне: `DATABASE_SETUP.md`, `MIGRATION_GUIDE.md`, `MIGRATION_SUMMARY.md`, `MIGRATION_USER_SESSIONS.md`, `VERCEL_SETUP.md`, `VPS_POSTGRES_SETUP.md`, корневой `.env.example` (канон — `apps/web/.env.example`), `apps/web/apphosting.yaml`.

**Обновлены файлы:**
- `README.md` — полностью переписан на русском по структуре readme-skill: обзор, стек, быстрый старт (Windows/PowerShell + bash), архитектура (дерево каталогов, жизненный цикл запроса, поток данных Torrents watcher, модули, очереди BullMQ), переменные окружения (обязательные/опциональные из `apps/web/.env.example`), доступные команды, тестирование, деплой (Coolify), диагностика проблем, карта документации, лицензия.
- `scripts/README.md` — сокращён до актуальных ops-скриптов (`probe-anisync-db`, `probe-integrations`, `inspect-prod-dbs`, `seed-bootstrap-admin`, `promote-admin`); убраны разделы миграции OnTrash/NightWatcher.
- `docs/schemas/README.md` — оставлены только `anisync.sql` и `anisync-live.sql`.
- `.gitignore` — убраны игноры `services/**/.env`, `services/**/__pycache__/`, `services/**/.venv/` (Python-сайдкар удалён) и `scripts/.ontrash-user-map.json` (артефакт удалённого миграционного скрипта).
- `docs/MODULE_CONTRACT.md`, `docs/PLATFORM_ARCHITECTURE.md` — ссылки на удалённые `SERVICE_CONSOLIDATION_PLAN.md`/`SERVICE_CONSOLIDATION_IMPLEMENTATION.md` в заголовках заменены на `GREENFIELD.md`/`MODULE_CONTRACT.md`/`PLATFORM_ARCHITECTURE.md`.
- `docs/GREENFIELD.md`, `docs/API_MAPPING.md`, `docs/DB_ARCHITECTURE.md`, `docs/modules/TORRENTS_ARCHITECTURE.md`, `docs/modules/RELEASES_ARCHITECTURE.md` — мёртвые ссылки на `SERVICE_CONSOLIDATION_*` заменены на `PLATFORM_ARCHITECTURE.md` / `MODULE_CONTRACT.md` / `GREENFIELD.md` / `CHANGELOG.md`; в `modules/RELEASES_ARCHITECTURE.md` исправлены относительные пути (`../`).
- `.dockerignore` — удалена строка `services/nightwatcher` (сайдкар снят).

**Обоснование:**
AniSync — однопродуктовый greenfield-репозиторий: временные планы консолидации сервисов, parity-аудиты legacy-систем (OnTrash/NextScene, NightWatcher) и разовые миграционные скрипты выполнили свою роль и больше не отражают актуальную архитектуру. Их сохранение вводит в заблуждение новых читателей и создаёт риск устаревших ссылок. Оставшаяся документация консолидирована вокруг единого runtime (`apps/web`) и текущего набора скриптов.

## 2026-07-20 (финальный parity-аудит и единый runtime)

**Файлы:** `docs/{LEGACY_PARITY_AUDIT,POST_AUDIT_CLOSURE_PLAN,API_MAPPING,SCHEMA_PARITY,SERVICE_CONSOLIDATION_IMPLEMENTATION}.md`.
Также: `docker-compose.yml`, `apps/web/Dockerfile`, torrent API/store/watcher/UI,
Releases views, TMDB tests, CI и deployment docs.

**Изменения:** опубликована доказательная матрица NextScene/NightWatcher → AniSync;
зафиксирован новый P0–P2 план закрытия; remote NightWatcher исключён из целевой API/DB
архитектуры. Python sidecar и bridge endpoint удалены. Добавлены TMDB metadata on add,
preferences, bencode magnet, pin/hunting/adopt, Releases list/grid + sort/pagination,
portable admin bootstrap и clean-Postgres CI migration. DB SSL теперь определяется
явным `sslmode`, а health checks имеют ограниченный timeout.

**Обоснование:** архив legacy допустим только после классификации каждой runtime-функции.

## 2026-07-20 (TS torrent watcher — unified stack)

### Порт NightWatcher scan-loop на TypeScript внутри AniSync

**Файлы:**
- `apps/web/src/lib/services/torrent-watcher-service.ts`
- `apps/web/src/lib/torrents/watcher/{identity,parsers,filters}.ts`
- `apps/web/src/lib/integrations/prowlarr/client.ts`
- `apps/web/src/lib/integrations/telegram/bot.ts`
- `apps/web/src/lib/queue/{names,scheduler,workers,queues}.ts`
- `apps/web/src/app/api/internal/torrents/watch/route.ts`
- `apps/web/src/modules/torrents/jobs.ts`
- `apps/web/tests/torrent-watcher.test.ts`
- `docs/modules/TORRENTS_ARCHITECTURE.md`, `SERVICE_CONSOLIDATION_IMPLEMENTATION.md`, `GREENFIELD.md`

**Изменения:**
- Единый watcher на `torrent_*`: Prowlarr → фильтры → DB → Telegram + in-app.
- BullMQ `torrents.watcher` каждые 30 мин; cron fallback без Redis.
- Python NW sidecar больше не обязателен для greenfield.

**Обоснование:**
- Продукт работает как одно целое на TypeScript (фаза 5.3).

## 2026-07-20 (integrations live + NW tables on AniSync PG)

### TMDB Bearer health; Prowlarr health; shared PG for NW sidecar

**Файлы:**
- `apps/web/src/lib/integrations/tmdb/health.ts`
- `apps/web/src/lib/integrations/prowlarr/health.ts`
- `apps/web/src/lib/config.ts`, `torrent-local-store.ts`
- `scripts/probe-integrations.ts`, `scripts/apply-nw-tables-on-anisync.ts`
- `services/nightwatcher/.env.example`
- `docs/GREENFIELD.md`, `docs/modules/TORRENTS_ARCHITECTURE.md`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- TMDB health: Bearer JWT (как client) + fallback `api_key`.
- Local torrents health зондирует Prowlarr / Telegram env.
- На AniSync PG добавлены `imdb_watchlist` + `notifications_history` для greenfield sidecar.
- Probe-скрипт интеграций; NW `.env.example`.

**Обоснование:**
- Releases готов к live TMDB; Torrents готов к sidecar без отдельной БД.

## 2026-07-20 (greenfield: skip data migration)

### Режим с нуля; миграции/cutover → N/A; registration gate

**Файлы:**
- `docs/GREENFIELD.md`, `docs/PRODUCT_DEFAULTS.md`
- `docs/SERVICE_CONSOLIDATION_PLAN.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`
- `apps/web/src/app/api/auth/register/route.ts`, `app/[locale]/register/page.tsx`
- `apps/web/src/lib/feature-flags.ts`, `settings/layout.tsx`
- `apps/web/.env.example`, `apps/web/messages/{en,ru}.json`

**Изменения:**
- Принят greenfield: нет ETL OnTrash/NW, parallel/dual-write/DNS legacy → `[n/a]`.
- Product defaults закрыты (§11).
- `REGISTRATION_OPEN` enforced в API и на странице регистрации.
- Admin OnTrash import скрыт без `LEGACY_ONTRASH_IMPORT_ENABLED`.
- Defaults модулей Releases/Torrents = on в `.env.example`.

**Обоснование:**
- Пустые БД; фокус на product-ready AniSync без strangler cutover.

## 2026-07-20 (torrents local store + parity docs)

### Local `torrent_*` facade; закрытие code-complete пунктов

**Файлы:**
- `apps/web/src/lib/services/torrent-local-store.ts`, `torrent-facade.ts`
- `apps/web/src/lib/api/torrents-module.ts`, `api/torrents/**`, `user-service.ts`
- `docs/PRODUCT_DEFAULTS.md`, `docs/RELEASES_PARITY_CHECKLIST.md`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`, `docs/modules/TORRENTS_ARCHITECTURE.md`

**Изменения:**
- Без NightWatcher: CRUD watchlist/releases/health на AniSync `torrent_*`.
- С NW URL — прежний remote mode.
- Product defaults + Releases parity checklist из кода.
- Трекер: 0.6.3/0.6.4, 1.6, 3.3.2 → `[x]`.

**Обоснование:**
- Dev/cutover prep без sidecar; модуль Torrents usable на одной AniSync DB.

## 2026-07-20 (torrent_* schema + bootstrap admin + parity docs)

### Целевые torrent-таблицы в AniSync; seed admin; parity без чужих БД

**Файлы:**
- `apps/web/src/lib/db/schema.ts`, `drizzle/0006_torrent_tables.sql`, `drizzle/meta/_journal.json`
- `scripts/seed-bootstrap-admin.ts`, `scripts/probe-anisync-db.ts` (migrate)
- `docs/SCHEMA_PARITY.md`, `docs/DUAL_WRITE_CUTOVER.md`
- `docs/DB_ARCHITECTURE.md`, `docs/modules/TORRENTS_ARCHITECTURE.md`
- `apps/web/.env.example`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Additive `torrent_watchlist` / `torrent_releases` / `torrent_notification_log` на prod AniSync (19 tables).
- Bootstrap admin при пустой `users` (`seed-bootstrap-admin.ts`).
- Документация parity схем из кода; runbook dual-write.
- Миграции OnTrash отмечены code-complete без source DB.

**Обоснование:**
- Prep фазы 4.2/4.3 без доступа к NW/OnTrash Postgres.

## 2026-07-20 (prod DB migrate + Admin OnTrash import)

### Применены Drizzle-миграции на prod AniSync; Admin UI импорта

**Файлы:**
- `scripts/probe-anisync-db.ts`, `inspect-prod-dbs.ts`, `promote-admin.ts`
- `docs/schemas/anisync-live.sql`, `docs/schemas/README.md`
- `apps/web/src/lib/api/auth.ts` (`requireAdminUser`)
- `apps/web/src/app/api/admin/migrations/ontrash/route.ts`
- `apps/web/src/app/[locale]/settings/admin/import/page.tsx`, `settings/layout.tsx`
- `apps/web/messages/en.json`, `ru.json`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Prod БД `anisync` была **пустой** → применено 16 таблиц (foundation + releases).
- Live schema snapshot `anisync-live.sql`.
- Admin UI `/settings/admin/import` (dry-run/apply при `ONTRASH_DATABASE_URL`).
- CLI `promote-admin.ts` для выдачи `role=admin`.
- NW prod с этой сети: CONNECT_TIMEOUT (миграции NW не применены удалённо).

**Обоснование:**
- Разблокирует foundation/Releases на целевой Postgres; закрывает 0.2 live и 2.3.3.

## 2026-07-20 (фаза 0.2 / 1.2 / verify / NW check_interval)

### Schema snapshots, session docs, verify-counts, check_interval

**Файлы:**
- `docs/schemas/{anisync,nightwatcher,ontrash}.sql`, `docs/schemas/README.md`
- `docs/AUTH_SESSION_MAPPING.md`
- `scripts/migrate-verify-counts.ts`, `scripts/README.md`
- `services/nightwatcher/app/watcher.py` — SQL-фильтр по `check_interval`/`last_checked`
- `services/nightwatcher/tests/test_check_interval_due.py`
- `apps/web/package.json` — удалены неиспользуемые `firebase`, `jsonwebtoken`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`, `services/nightwatcher/docs/DB_ARCHITECTURE.md`

**Изменения:**
- Снимки схем из репо (замена blocked live `pg_dump` до доступа к prod).
- Документация cutover сессий OnTrash/NW → AniSync.
- Скрипт сверки counts после миграций.
- Per-item `check_interval` в watcher; unit-тесты правила due.
- Cleanup мёртвых npm-зависимостей.

**Обоснование:**
- Закрывает незаблокированные пункты §8.4 / 0.2 / 1.2 и техдолг NW из inventory.

## 2026-07-20 (фаза 0.6.5 / 1.3 UI / 4.2 prep)

### In-app notifications, SKIP LOCKED, NW migrate script

**Файлы:**
- `apps/web/src/components/notifications-bell.tsx`, `header.tsx`, `platform-shell.tsx`
- `apps/web/src/app/api/user/notifications/route.ts`
- `apps/web/src/lib/services/notification-hub-service.ts`, `sync-service.ts`
- `apps/web/messages/en.json`, `ru.json`
- `scripts/migrate-nightwatcher-watchlist.ts`, `scripts/README.md`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Колокольчик уведомлений в header / module top bar (touch ≥44px, unread badge, mark all read).
- Claim sync jobs / entry changes через `FOR UPDATE SKIP LOCKED`.
- CLI миграция legacy NW `imdb_watchlist` → текущая NW БД (`--dry-run` / `--apply`).

**Обоснование:**
- Закрывает UX notification hub, безопасный multi-worker claim и prep к фазе 4.2 без prod cutover.

## 2026-07-20 (фаза 0.4 / 2.3 — security + migration scripts)

### Санитизация секретов и скрипты OnTrash

**Файлы:**
- `VERCEL_SETUP.md`, `VPS_POSTGRES_SETUP.md` — убраны реальные пароль/IP
- `scripts/migrate-ontrash-users.ts`, `scripts/migrate-ontrash-watchlist.ts`, `scripts/README.md`
- `services/nightwatcher/tests/test_telegram_per_user.py`
- `.github/workflows/ci.yml` (pytest)
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Docs больше не содержат live credentials (требуется **ротация** пароля PostgreSQL вне репо).
- CLI миграция OnTrash users/watchlist с `--dry-run` / `--apply`.
- NW unit-тесты на telegram per-user surface.

**Обоснование:**
- Закрывает незаблокированные пункты плана без доступа к prod DNS/Coolify UI.

## 2026-07-20 (фаза 3.1.5 / 3.3.3 — per-user Telegram + in-app)

### Telegram chat_id на пользователя

**Файлы (AniSync):**
- `apps/web/src/app/[locale]/settings/notifications/page.tsx`
- `apps/web/src/app/api/user/settings` (merge prefs + sync NW)
- `apps/web/src/app/api/torrents/watchlist/route.ts`
- `apps/web/src/app/api/internal/torrents/notify/route.ts`
- `apps/web/src/lib/integrations/nightwatcher/client.ts`
- `apps/web/messages/en.json`, `ru.json`
- `docs/API_MAPPING.md`, `docs/modules/TORRENTS_ARCHITECTURE.md`

**Файлы (NightWatcher):**
- `migrations/007_add_telegram_chat_id.sql`, `migrations/init.sql`, `app/db.py`
- `app/notifier.py`, `app/watcher.py`, `app/api.py`, `app/internal_routes.py`
- `app/anisync_notify.py`, `app/config.py` (`ANISYNC_INTERNAL_URL`)

**Изменения:**
- Settings → Notifications: `telegramChatId` + каналы.
- При add watchlist / update settings chat_id пишется в `imdb_watchlist.telegram_chat_id`.
- Notifier шлёт в per-user chat (fallback `TELEGRAM_CHAT_ID`).
- Dual-write in-app: NW → `POST /api/internal/torrents/notify`.

**Обоснование:**
- Закрывает 3.1.5 и 3.3.3 плана консолидации.

## 2026-07-20 (monorepo R0–R5 — единый репозиторий)

### Modular monorepo layout

**Файлы:**
- `docs/MODULE_CONTRACT.md`
- `docs/modules/*_ARCHITECTURE.md`
- `docs/PLATFORM_ARCHITECTURE.md`, `docs/SERVICE_CONSOLIDATION_PLAN.md` (§5.2)
- `docs/REPO_DECOMMISSION.md`
- `pnpm-workspace.yaml`, root `package.json`
- `apps/web/` (бывший корень Next.js)
- `services/nightwatcher/` (бывший отдельный репозиторий)
- `packages/README.md`

**Изменения:**
- Один репозиторий: Next.js BFF в `apps/web`, Python sidecar в `services/nightwatcher`.
- Контракт модулей (manifest + registry + feature flags).
- pnpm workspace; Docker/CI обновлены под `apps/web`.

**Обоснование:**
- Масштабирование модулей без трёх репозиториев и без выноса API в Express.

## 2026-06-16 (фаза 3.1.2 — multi-user NightWatcher)

### User-scoped torrent watchlist

**Файлы (AniSync):**
- `src/lib/integrations/nightwatcher/client.ts`
- `src/app/api/torrents/watchlist/route.ts`
- `src/app/api/torrents/watchlist/[id]/route.ts`
- `src/app/api/torrents/watchlist/[id]/toggle/route.ts`
- `src/app/api/torrents/releases/[imdbId]/route.ts`
- `tests/nightwatcher-client.test.ts`, `tests/setup-env.mjs`
- `docs/TORRENTS_ARCHITECTURE.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Файлы (NightWatcher):**
- `migrations/006_add_user_id.sql`, `migrations/init.sql`
- `app/db.py`, `app/internal_auth.py`, `app/internal_routes.py`, `app/api.py`

**Изменения:**
- Колонка `imdb_watchlist.user_id`, unique `(user_id, imdb_id)`.
- Internal API требует `X-AniSync-User-Id`; CRUD scoped per user.
- AniSync facade проксирует `users.id` в NightWatcher.

**Обоснование:**
- Устраняет IDOR: каждый пользователь видит только свой torrent watchlist.

## 2026-06-16 (фаза 3.1.4 — Torrents UI)

### React UI watchlist NightWatcher

**Файлы:**
- `src/lib/torrents/api.ts`, `hooks.ts`, `query-keys.ts`
- `src/components/torrents/torrents-watchlist-view.tsx`
- `src/components/torrents/torrent-watchlist-card.tsx`
- `src/components/torrents/torrent-add-form.tsx`
- `src/components/torrents/torrents-health-banner.tsx`
- `src/app/[locale]/torrents/layout.tsx`, `page.tsx`
- `messages/en.json`, `messages/ru.json`
- `docs/TORRENTS_ARCHITECTURE.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Watchlist: карточки, toggle, удаление, lazy-load релизов по IMDb.
- Форма добавления по IMDb id, баннер health NW.
- Адаптивная сетка карточек (без таблиц на mobile), touch targets `min-h-11`.
- Layout с feature flag `NEXT_PUBLIC_TORRENTS_MODULE_ENABLED`.

**Обоснование:**
- Закрывает 3.1.4: пользовательский UI поверх готового facade API.

## 2026-06-16 (фаза 3.2.1–3.2.2 — Releases ↔ Torrents)

### IMDb lookup + кнопка «Следить за торрентом»

**Файлы:**
- `src/lib/integrations/tmdb/client.ts`
- `src/lib/releases/types.ts`
- `src/components/releases/release-detail-modal.tsx`
- `messages/en.json`, `messages/ru.json`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- TMDB detail расширен `imdbId` через `external_ids`, с сохранением в `media_external_ids`.
- В detail modal добавлена кнопка «Следить за торрентом» (добавляет IMDb id в NightWatcher watchlist).

**Обоснование:**
- Связывает модуль Releases с Torrents без отдельного ручного ввода IMDb id.

## 2026-06-16 (фаза 3.1.1 / 3.1.3 — Torrents facade)

### HTTP facade к NightWatcher

**Файлы (AniSync):**
- `src/lib/integrations/nightwatcher/client.ts`, `types.ts`
- `src/lib/api/torrents-module.ts`
- `src/app/api/torrents/health/route.ts`
- `src/app/api/torrents/watchlist/route.ts`
- `src/app/api/torrents/watchlist/[id]/route.ts`
- `src/app/api/torrents/watchlist/[id]/toggle/route.ts`
- `src/app/api/torrents/releases/[imdbId]/route.ts`
- `src/lib/config.ts`, `.env.example`
- `tests/nightwatcher-client.test.ts`
- `docs/TORRENTS_ARCHITECTURE.md`, `docs/RELEASES_BETA_CUTOVER.md`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`, `docs/ENV_INVENTORY.md`

**Файлы (NightWatcher):**
- `app/internal_auth.py`, `app/internal_routes.py`
- `app/config.py`, `app/api.py`

**Изменения:**
- Service token `X-Internal-Service-Token` для `/api/internal/*` в NW.
- AniSync проксирует watchlist CRUD, toggle, releases, health.
- Чеклист beta cutover Releases (`RELEASES_BETA_CUTOVER.md`).

**Обоснование:**
- Strangler Fig: не переписывать watcher, дать единую точку входа из AniSync.

## 2026-06-16 (фаза 1.5.2 — адаптив Releases)

### Mobile-first UI модуля Releases

**Файлы:**
- `src/components/releases/releases-subnav.tsx`
- `src/components/releases/releases-discover-view.tsx`
- `src/components/releases/releases-watchlist-view.tsx`
- `src/components/releases/release-content-card.tsx`
- `messages/en.json`, `messages/ru.json`
- `docs/RELEASES_ARCHITECTURE.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Discover: bottom sheet с фильтрами на mobile/tablet, inline-фильтры на desktop.
- Subnav: sticky + горизонтальный scroll табов.
- Touch targets `min-h-11` на интерактивных элементах.
- Parity-чеклист фазы 2 обновлён (кроме сверки upcoming с OnTrash prod).

**Обоснование:**
- Соответствие PLATFORM_ARCHITECTURE: карточки вместо таблиц, удобство на телефонах.

## 2026-06-16 (фаза 1.5.1 / 2.2.4 — PWA Serwist)

### Service worker и иконки платформы

**Файлы:**
- `@serwist/next`, `serwist`, `src/app/sw.ts`, `next.config.ts`
- `src/components/providers/serwist-provider.tsx`
- `src/components/pwa/install-prompt.tsx`
- `public/offline.html`, `public/icons/icon-192.png`, `public/icons/icon-512.png`
- `src/app/manifest.ts`, `src/app/[locale]/layout.tsx`, `src/middleware.ts`
- `tsconfig.json`, `.gitignore`
- `docs/PLATFORM_ARCHITECTURE.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Serwist: precache, `defaultCache`, offline fallback на `/offline.html`.
- SW регистрируется в production (`SerwistProvider`); в dev отключён.
- PNG-иконки 192/512 в manifest и metadata.
- Install prompt: `src/components/pwa/install-prompt.tsx` (после 2-й авторизованной сессии).

**Обоснование:**
- Паритет с OnTrash PWA и единый installable experience для AniSync.

## 2026-06-16 (фаза 2.2.3 + PWA manifest)

### Releases React Query + платформенный manifest

**Файлы:**
- `@tanstack/react-query`, `src/components/providers/query-provider.tsx`
- `src/lib/releases/hooks.ts`, `src/lib/releases/query-keys.ts`
- `src/components/releases/*.tsx` — переход с `useEffect`+fetch на hooks
- `src/app/manifest.ts`, `src/app/[locale]/layout.tsx`
- `docs/RELEASES_ARCHITECTURE.md`, `docs/PLATFORM_ARCHITECTURE.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- React Query: кэш каталога, watchlist, деталей; мутации с автоматической invalidation.
- Удалён счётчик `watchlistRevision` — синхронизация через query cache.
- Единый PWA manifest для платформы (service worker — отдельно, фаза 1.5.1).

**Обоснование:**
- Меньше дублирования запросов, проще синхронизация UI между экранами Releases.

## 2026-06-16 (фаза 2.1.4–2.1.5 — OpenAPI + SLO)

### API observability и спецификация Releases

**Файлы:**
- `src/lib/observability/slo-metrics.ts`, `src/lib/api/with-slo.ts`
- `src/app/api/health/slo/route.ts`
- `src/app/api/releases/**/route.ts`, `src/app/api/auth/login/route.ts`
- `docs/openapi/releases.yaml`, `docs/API_ARCHITECTURE.md`
- `tests/slo-metrics.test.ts`
- `docs/RELEASES_ARCHITECTURE.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- In-memory SLO (p50/p95/p99, error rate) для ключевых API-маршрутов.
- `withSloRoute` — обёртка route handlers; медленные запросы (>1.5s) в pino.
- `GET /api/health/slo` — снимок метрик (с health secret в production).
- OpenAPI 3.1 для модуля Releases.

**Обоснование:**
- Паритет с OnTrash observability и контракт API для клиентов/Orval.

## 2026-06-16 (фаза 2.3 — Redis cache + watchlist refresh)

### Releases performance

**Файлы:**
- `src/lib/cache/redis-client.ts`, `src/lib/cache/store.ts`
- `src/lib/integrations/tmdb/cache-keys.ts`, `src/lib/integrations/tmdb/client.ts`
- `src/lib/services/releases-precompute-service.ts`
- `src/lib/services/release-watchlist-refresh-service.ts`
- `src/lib/services/release-watchlist-service.ts`
- `src/lib/queue/names.ts`, `queues.ts`, `workers.ts`, `scheduler.ts`
- `drizzle/0005_release_watchlist_schedule_updated.sql`, `src/lib/db/schema.ts`
- `tests/releases-cache.test.ts`, `.env.example`
- `docs/RELEASES_ARCHITECTURE.md`, `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Redis-кэш TMDB (upcoming, detail, release dates, schedule) с in-memory fallback.
- Worker: precompute upcoming каждые 30 мин, batch refresh watchlist каждый час.
- `GET watchlist` без N×TMDB; данные обновляются фоновой очередью.
- Колонка `schedule_updated_at` в `release_watchlist_entries`.

**Обоснование:**
- Снижение нагрузки на TMDB и ускорение API при нескольких инстансах app.

## 2026-06-16 (фаза 2.2 — Dashboard + detail modal)

### Releases UI

**Файлы:**
- `src/app/[locale]/releases/dashboard/page.tsx`
- `src/components/releases/release-detail-modal.tsx`
- `src/components/releases/releases-dashboard-view.tsx`
- `src/components/releases/release-schedule-item.tsx`
- `src/components/releases/releases-module-context.tsx`
- `src/lib/releases/utils.ts`, `src/lib/releases/api.ts`, `src/lib/releases/types.ts`
- `src/components/releases/release-content-card.tsx` — клик по карточке
- `src/navigation.ts`, `messages/en.json`, `messages/ru.json`
- `tests/release-schedule-utils.test.ts`
- `docs/RELEASES_ARCHITECTURE.md`

**Изменения:**
- Dashboard: блок «Сегодня» + сетка на 7 дней по watchlist (фильмы по `releaseDate`, сериалы по `nextEpisodeDate`).
- Модалка деталей: overview, cast, trailer, статусы plan/watching, удаление из списка.
- Общий `ReleasesModuleProvider` в layout; синхронизация watchlist между экранами.
- `/releases` и platform nav ведут на dashboard.

**Обоснование:**
- Паритет с OnTrash Dashboard и DetailModal — ключевой UX модуля Releases.

## 2026-06-16 (фаза 2 — Releases MVP, старт)

### Releases backend + UI

**Файлы:**
- `drizzle/0004_release_watchlist.sql`, `src/lib/db/schema.ts`
- `src/lib/integrations/tmdb/client.ts` (порт из OnTrash)
- `src/lib/services/release-watchlist-service.ts`
- `src/app/api/releases/content/*`, `src/app/api/releases/watchlist/*`
- `src/app/[locale]/releases/layout.tsx`, `discover/page.tsx`, `watchlist/page.tsx`
- `src/components/releases/*`, `src/lib/releases/*`
- `tests/tmdb-pagination.test.ts`
- `docs/RELEASES_ARCHITECTURE.md`
- `next.config.ts` — `image.tmdb.org`

**Изменения:**
- TMDB client с логикой upcoming/digital releases.
- API content + watchlist под `/api/releases/*`.
- Таблица `release_watchlist_entries`.
- UI: Discover (каталог + поиск) и Watchlist (статистика + фильтры).

**Обоснование:**
- Первый рабочий срез модуля Releases перед cutover OnTrash.

## 2026-06-16 (фаза 1 — Foundation)

### Платформа / UI / Схема БД

**Файлы:**
- `drizzle/0003_platform_foundation.sql`, `src/lib/db/schema.ts`
- `src/lib/services/notification-hub-service.ts`, `src/lib/services/media-external-ids-service.ts`
- `src/lib/maintenance/retention.ts`, `src/lib/queue/workers.ts`
- `src/components/platform-shell.tsx`, `src/components/platform-nav.tsx`
- `src/app/[locale]/releases/page.tsx`, `src/app/[locale]/torrents/page.tsx`
- `src/app/api/releases/health/route.ts`, `src/app/api/user/settings/route.ts` (GET)
- `messages/en.json`, `messages/ru.json`, `src/navigation.ts`
- `docs/DB_ARCHITECTURE.md`

**Изменения:**
- Расширены `users` (role, display_name), `user_settings` (enabled_modules, notification_preferences), `notifications` (module, channel, payload).
- Таблица `media_external_ids` для кросс-модульного ID mapping.
- Platform navigation shell: sidebar (desktop) + bottom nav (mobile); заглушки Releases/Torrents.
- Notification hub v1; retention cleanup подключён к worker.
- TMDB health endpoint; client-safe feature flags через `NEXT_PUBLIC_*`.

**Обоснование:**
- Фундамент единой платформы перед портированием OnTrash (Releases) и NightWatcher (Torrents).

## 2026-06-16 (реализация фазы 0.5–0.7)

### Инфраструктура / Очереди / Observability

**Файлы:**
- `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `docker/entrypoint.sh`
- `next.config.ts` — `output: 'standalone'`
- `src/lib/queue/*` — BullMQ scaffold
- `src/lib/observability/*` — pino + DEBUG flags
- `src/lib/feature-flags.ts`
- `src/app/api/health/route.ts`, `src/app/api/health/ready/route.ts`
- `scripts/worker.ts`, `scripts/scheduler.ts`
- `docs/COOLIFY_DEPLOY.md`
- `tests/feature-flags.test.ts`
- `package.json`, `.env.example`

**Изменения:**
- Docker multi-stage + compose (web/worker/scheduler/postgres:18/redis) для local dev.
- BullMQ: очереди `anime.sync.primary`, `anime.sync.entry`, `maintenance.cleanup`.
- При наличии `REDIS_URL` sync dispatch идёт в очередь; без Redis — HTTP fallback (обратная совместимость).
- Публичные health endpoints; feature flags; pino logging.

**Обоснование:**
- Фундамент для Coolify-deploy и масштабирования без рефакторинга при росте нагрузки.

## 2026-06-16 (инфраструктура)

### Документация

**Файлы:**
- `docs/PLATFORM_ARCHITECTURE.md`
- `docs/SERVICE_CONSOLIDATION_PLAN.md`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Зафиксировано: **PostgreSQL 18** и **Redis 7** — отдельные Coolify Database resources (`anisync-postgres`, `anisync-redis`), не часть образа приложения.
- App-сервисы (`web`, `worker`, `scheduler`) подключаются по internal `DATABASE_URL` / `REDIS_URL`.
- `docker-compose` с PG/Redis — только для локальной разработки.

**Обоснование:**
- Независимое масштабирование, бэкапы и перезапуск data layer без редеплоя приложения.

## 2026-06-16

### Документация

**Файлы:**
- `docs/PLATFORM_ARCHITECTURE.md`
- `docs/SERVICE_CONSOLIDATION_PLAN.md`
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md`

**Изменения:**
- Зафиксирована целевая версия СУБД: **PostgreSQL 18** (образ `postgres:18-alpine`, Coolify/VPS).

**Обоснование:**
- Единая версия для всех трёх доменов после слияния; избегаем downgrade при миграции существующих данных.

## 2026-06-15 (вечер)

### Документация / Архитектура

**Файлы:**
- `docs/PLATFORM_ARCHITECTURE.md` (новый)
- `docs/SERVICE_CONSOLIDATION_PLAN.md` (обновление v1.2)
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md` (обновление)

**Изменения:**
- Повторный глубокий анализ трёх codebases подтвердил корректность стратегии Strangler Fig и bounded contexts.
- Зафиксировано расхождение: план изначально ориентирован на Vercel — **целевой деплой переведён на Coolify** (web + worker + scheduler как отдельные процессы).
- Добавлена целевая продакшен-архитектура: **BullMQ + Redis** (очереди, кэш TMDB, rate limits), pino + DEBUG flags, retention jobs, PWA, отказоустойчивость.
- В трекер добавлены фазы 0.5 (Docker), 0.6 (очереди), 0.7 (observability).

**Обоснование:**
- Текущий DB-as-queue + HTTP self-dispatch не выдержит нагрузку и большие библиотеки; TMDB/OnTrash и NightWatcher имеют критические bottlenecks, которые нужно закладывать до переноса UI.

## 2026-06-15

### Документация

**Файлы:**
- `docs/SERVICE_CONSOLIDATION_IMPLEMENTATION.md` (новый)
- `docs/SERVICE_CONSOLIDATION_PLAN.md` (восстановлен)
- `docs/CHANGELOG.md` (обновление)

**Изменения:**
- Проведена верификация плана объединения сервисов по фактическому коду трёх репозиториев (`anisync`, `NextScene`, `nightwatcher`): ключевые утверждения подтверждены.
- Создан трекер реализации `SERVICE_CONSOLIDATION_IMPLEMENTATION.md` с легендой статусов (`[x]`/`[~]`/`[ ]`/`[blocked]`), сводкой верификации, чеклистом по фазам 0–5, критериями готовности и сводным прогрессом.
- Восстановлен и исправлен план `SERVICE_CONSOLIDATION_PLAN.md` (версия 1.1): `app/watcher.py` ~1745 строк (было ~1280); NightWatcher single-tenant + обязательный `SESSION_SECRET`; OnTrash `lib/integrations` отсутствует (только glob), `app_sessions` вне Drizzle-схемы; AniSync cron — programmatic fetch (нет `vercel.json` schedule); таблица `notifications` AniSync рабочая (не «заготовка»).

**Обоснование:**
- Восстановить удалённые планы и привести документацию в соответствие с реальным состоянием кода (правило проекта о синхронности кода и документации).

## 2026-05-25

### Документация

**Файлы:**
- `docs/SERVICE_CONSOLIDATION_PLAN.md` (новый)
- `docs/CHANGELOG.md` (новый)

**Изменения:**
- Добавлен подробный план объединения трёх сервисов (AniSync, OnTrash/NextScene, NightWatcher) в единую платформу с AniSync как хостом.
- Описаны: сравнительный анализ, целевая архитектура (modular monolith + Python worker для торрентов), 6 фаз миграции со стратегией Strangler Fig, схема БД, унификация auth, риски и критерии готовности.

**Обоснование:**
- Зафиксировать стратегию плавного перехода до начала реализации; избежать big-bang и регрессий в prod AniSync.
