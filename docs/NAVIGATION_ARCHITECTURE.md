# Архитектура навигации, URL-состояния и согласованного обновления аниме

Документ фиксирует единые правила управления адресной строкой, историей браузера, прямыми ссылками на модальные окна и согласованным обновлением пользовательских записей аниме в AniSync.

## 1. Согласованное обновление записей аниме

### Поток данных

```text
Действие пользователя (модалка или быстрый +1)
  └─▶ EntryPatchQueue (сериализация и coalesce по userRateId)
        └─▶ PATCH /api/user/library/:id
              ├─ Успех: mapLibraryEntryToAnime(result.entry)
              │   ├─▶ подтверждённый снимок очереди (EntryPatchQueue)
              │   ├─▶ usePublishAnime → React Query кеши ['my-week','anime'] и ['profile','collection']
              │   └─▶ onEntryChanged → локальное состояние страницы (ScheduleView / AnimeCard)
              └─ Ошибка: откат не-черновых полей к confirmed + ToastAction «Повторить»
```

### Ключевые модули

- `apps/web/src/lib/anime-entry-queue.ts` — чистая очередь сериализации PATCH-изменений по `userRateId`. Объединяет ожидающие поля при активном запросе, инкрементирует `version` для отбрасывания устаревших фоновых чтений (`canApplyBackgroundRead`), изолирует параллельные записи разных тайтлов и передаёт функцию `retry()` при ошибке.
- `apps/web/src/hooks/use-anime-entry.ts` — единый хук `useAnimeEntry(liveItems?)` и `usePublishAnime()`:
  - Читает `?entry=<userRateId>`, проверяет ID (`readEntryId`), очищает невалидные/404/403 параметры через `replaceState`.
  - По возможности берёт актуальный объект из `liveItems`, а при выпадении записи из фильтра удерживает подтверждённый снимок до закрытия модалки.
- `apps/web/src/components/anime-detail-modal.tsx` — использует `EntryPatchQueue`, передаёт наружу полную запись через `onEntryChanged(entry)`, сохраняет черновик заметки при ошибке сохранения, приостанавливает фоновый опрос синхронизации во время активного PATCH.
- `apps/web/src/hooks/use-mark-episode.tsx` — сериализует быстрые `+1` по ID, публикует полный ответ сервера в общие кеши и предоставляет Undo и Retry.

## 2. Единые правила URL и истории браузера

### Модули

- `apps/web/src/lib/ui/url-query.ts` — чистые парсеры и валидаторы (`parseEnumParam`, `parseMultiParam`, `parseMultiIntParam`, `serializeMultiParam`, `toggleMultiValue`, `buildSyncedQueryString`, `readEntryId`, `isValidDateKey`, `diffDateKeys`, `parseDateDayInMonth`, `internalReturnPath`, `withQuery`).
- `apps/web/src/hooks/use-url-query-sync.ts`:
  - `updateUrl(values, push, modal)` — читает актуальный `window.location.href` в момент записи (не затирая соседние фильтры), передаёт чистый state `{ aniModal }` **без** внутренних полей Next.js (`__NA`, `_N`, `__PRIVATE_NEXTJS_INTERNALS_TREE`), чтобы патч App Router сам скопировал их и немедленно обновил `useSearchParams()`, и диспатчит событие `anisync:url`.
  - `clearModalParams(except?)` — очищает все модальные query-параметры (`entry`, `game`, `tab`, `selected`, `seasonItem`, `torrent`, `panel`) при открытии другой модалки, смене даты/секции/месяца/страницы, исключая наложение параметров.
  - `useUrlDetail(key)` / `useGameUrl()` — управляют открытием модалок (`pushState` при открытии, `history.back()` только если текущая запись истории была создана открытием этой модалки, иначе `replaceState` при закрытии прямой ссылки). Возвращают `clearInvalid` (всегда `replaceState`) для очистки 404/битых параметров.
  - `useSyncUrlQuery(values, defaults)` — дифф-синхронизация фильтров (`replaceState` для фильтров/поиска, `pushState` для пагинации/смены месяца).
- `apps/web/src/components/platform-shell.tsx` — слушает `popstate` и перечитывает фильтры списка только при изменении не-модальных и не-дневных параметров, сохраняя позицию прокрутки при открытии/закрытии модалок и смене дней.

### Даты и часовые пояса

- Параметр `date` всегда кодируется как календарная дата `YYYY-MM-DD` в часовом поясе профиля (`resolveTimeZone(user?.settings?.timezone)`).
- Валидация `isValidDateKey` отклоняет несуществующие даты (например, `2026-02-29`).
- Разница дней вычисляется через чистую UTC-функцию `diffDateKeys`, независимую от часового пояса устройства и переходов DST.
- Если валидная дата находится вне 7-дневного окна расписания (`/`, `/anime`, `/releases/dashboard`), отображается баннер с пояснением и кнопкой «К текущей неделе».

## 3. Матрица параметров маршрутов

| Маршрут | Параметры URL | Примечания |
|---|---|---|
| `/` | `date`, `view`, `event`, `entry`, `game`, `selected` | Без `date` — режим «Неделя» (вся текущая 7-дневная неделя, как на `/anime`); `selected=movie:ID\|show:ID` |
| `/anime` | `date`, `section=catchup`, `view`, `search`, `entry`, `genres`, `types`, `status`, `studio`, `min*`, `max*` | `date` и `section=catchup` взаимоисключающие; `search` дебаунсится (300 мс) |
| `/seasons` | `season`, `year`, `q`, `filter`, `genres`, `kinds`, `hideDropped`, `view`, `seasonItem` | Смена сезона очищает `seasonItem`; невалидный `seasonItem` очищается через `replaceState` |
| `/releases/dashboard` | `date`, `q`, `view`, `selected` | `q` дебаунсится (300 мс); баннер для даты вне 7-дневного окна |
| `/releases/discover` | `q`, `type`, `sort`, `genre`, `page`, `size`, `view`, `selected` | Прямая загрузка по `selected=movie:ID\|show:ID` |
| `/releases/watchlist` | `q`, `status`, `type`, `genre`, `sort`, `page`, `size`, `view`, `selected` | Мультифильтры статусов и жанров + прямые ссылки на модалку |
| `/games/catalog`, `/games/library` | `q`, `platform`, `genre`, `status`, `favorites`, `sort`, `page`, `game`, `tab` | Восстановление глубины пагинации (до 4 страниц последовательно, иначе сразу целевая) + вкладка модалки |
| `/games/releases` | `month`, `date`, `view`, `platform`, `genre`, `sort`, `mine`, `noPorts`, `game`, `tab` | `month` и `date` согласуются; `date` проверяется на реальную календарную дату |
| `/torrents` | `q`, `status`, `type`, `quality`, `audio`, `genre`, `page`, `size`, `view`, `torrent`, `panel` | Модалка `?torrent=ID` поднята на уровень списка (работает для любой страницы пагинации); `panel=add\|fields` |
| `/profile` | `media`, `filter`, `genre`, `view`, `entry`, `game`, `selected` | Унифицированная коллекция и прямые ссылки на модалки |
| `/games`, `/releases`, `/settings` | — | Серверные редиректы с сохранением query-параметров (`withQuery`) |
| `/settings/*` | Якоря секций (`#igdb`, `#shikimori`, `#anilist`, `#myanimelist`, `#sync-queue`, `#telegram`) | Значения форм, токены и действия в URL не кодируются |
| `/login`, `/register` | `returnTo`, `message` | `internalReturnPath` разрешает только внутренние пути (исключены внешние URL и рекурсия `/login`, `/register`) |
