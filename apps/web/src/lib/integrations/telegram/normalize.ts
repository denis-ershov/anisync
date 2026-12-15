import { episodeInfo, releaseQuality, releaseTracks } from './episode';
import {
  normalizeProgressScale,
  normalizeTelegramStyle,
  resolveProgressScale,
  type FormatTorrentRichMessageInput,
  type NormalizedAudioTrack,
  type NormalizedProgress,
  type TelegramNotificationModel,
  type TelegramTorrentEventType,
} from './types';

export function formatSizeRu(bytes: number | null | undefined): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) {
    const formatted =
      gb >= 10
        ? Math.round(gb).toString()
        : Number(gb.toFixed(1)).toLocaleString('ru-RU', { maximumFractionDigits: 1 });
    return `${formatted} ГБ`;
  }
  return `${Math.round(bytes / 1024 ** 2)} МБ`;
}

export function clipWordBoundary(value: string, maxLength: number): string {
  const clean = value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLength) return clean;
  const slice = clean.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > maxLength * 0.65 ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[\uD800-\uDBFF]$/, '').replace(/[.,;:!?—-]+$/, '').trim() + '…';
}

function resolveEventLabel(
  event: TelegramTorrentEventType,
  isFilm: boolean,
  progress: NormalizedProgress | null,
): string {
  switch (event) {
    case 'error':
      return 'Ошибка мониторинга';
    case 'new_season':
      return 'Новый сезон';
    case 'full_season':
      return 'Сезон завершён';
    case 'update':
      return 'Обновление раздачи';
    case 'new_episode':
      if (progress?.isFullSeason) return 'Сезон завершён';
      if (progress?.count === 1) return 'Новая серия';
      return 'Новые серии';
    case 'new':
    default:
      if (isFilm) return 'Новый фильм';
      if (progress?.isFullSeason) return 'Сезон завершён';
      return 'Новый сериал';
  }
}

function resolveActionButtonText(
  event: TelegramTorrentEventType,
  isFilm: boolean,
  progress: NormalizedProgress | null,
  size: string | null,
): string {
  if (event === 'error') return 'Открыть мониторинг';
  const verb = isFilm
    ? 'фильм'
    : event === 'update'
      ? 'обновление'
      : progress?.isFullSeason || event === 'full_season'
        ? 'сезон'
        : progress?.count === 1
          ? 'серию'
          : progress?.count && progress.count > 1
            ? 'серии'
            : 'релиз';
  return '⬇ ' + [`Скачать ${verb}`, size].filter(Boolean).join(' · ');
}

export function normalizeNotification(
  input: FormatTorrentRichMessageInput,
): TelegramNotificationModel {
  const style = normalizeTelegramStyle(input.style);
  const scale = resolveProgressScale(normalizeProgressScale(input.progressScale), style);
  const event: TelegramTorrentEventType = input.changeType ?? 'new';
  const isError = event === 'error';

  const rawReleaseTitle = String(input.releaseTitle || '').trim().slice(0, 1000);
  const ep = episodeInfo(rawReleaseTitle);
  const explicitFilm = input.itemType === 'movie';
  const season = explicitFilm || isError ? null : (ep.season ?? input.seasonNumber ?? null);

  const sameSeason = !input.seasonNumber || input.seasonNumber === season;
  const rawTotal = (sameSeason ? input.seasonTotal : null) ?? ep.total ?? null;
  const total = rawTotal != null && rawTotal > 0 ? rawTotal : null;
  const aired =
    !explicitFilm && !isError && sameSeason && input.airedEpisodes != null
      ? Math.max(0, input.airedEpisodes)
      : null;

  const start = ep.start ?? null;
  const end = ep.end ?? null;
  const count = start != null && end != null && end >= start ? end - start + 1 : null;
  const hasSeriesData = !explicitFilm && !isError && Boolean(season || count || total);
  const isFilm = !isError && (explicitFilm || !hasSeriesData);

  let progress: NormalizedProgress | null = null;
  if (hasSeriesData) {
    const isFullSeason = Boolean(total && count && count >= total);
    const rangeLabel =
      count === 1 && end != null
        ? `Серия ${end}`
        : start != null && end != null
          ? `Серии ${start}–${end}`
          : '';
    const seasonLine =
      input.episodeLabel?.trim() ||
      [season ? `Сезон ${season}` : '', rangeLabel].filter(Boolean).join(' · ');
    progress = {
      season,
      total,
      aired,
      start,
      end,
      count,
      isFullSeason,
      rangeLabel,
      seasonLine,
    };
  }

  const title = clipWordBoundary(input.title || input.imdbId || 'NightWatcher', 150);
  const originalTitle =
    input.originalTitle && input.originalTitle.trim() !== input.title?.trim()
      ? clipWordBoundary(input.originalTitle, 130)
      : null;
  const year = input.year ? String(input.year).trim() : null;
  const genre = input.genre ? clipWordBoundary(input.genre, 90) : null;
  const ratingNum = Number(input.rating);
  const rating = Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum.toFixed(1) : null;

  const rawImdb = String(input.imdbId || '').trim();
  const imdbId = /^tt\d+$/i.test(rawImdb) ? rawImdb : null;
  const imdbUrl = imdbId ? `https://www.imdb.com/title/${imdbId}/` : null;

  const candidateCover = input.backdropUrl || input.posterUrl || null;
  const coverUrl =
    input.showMedia !== false && !isError && candidateCover && /^https?:\/\//i.test(candidateCover)
      ? candidateCover
      : null;

  const showDescription = input.showDescription !== false && !isError;
  const rawPlot = String(input.plot || '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const shortPlot = showDescription && rawPlot ? clipWordBoundary(rawPlot, 150) : null;
  const fullPlot = showDescription && rawPlot ? clipWordBoundary(rawPlot, 650) : null;

  const audio = releaseTracks(rawReleaseTitle);
  const audioTracks: NormalizedAudioTrack[] = audio.structured.length
    ? audio.structured
    : input.audioSummary
      ? [{ label: 'Озвучка', value: clipWordBoundary(input.audioSummary, 200) }]
      : [];
  const quality = releaseQuality(rawReleaseTitle, input.quality) || null;
  const size = formatSizeRu(input.sizeBytes);
  const languages = audio.languages || null;

  const eventLabel = resolveEventLabel(event, isFilm, progress);
  const actionButtonText = resolveActionButtonText(event, isFilm, progress, size);

  return {
    style,
    scale,
    event,
    eventLabel,
    isError,
    isFilm,
    isUpdate: event === 'update',
    title,
    originalTitle,
    year,
    genre,
    rating,
    imdbId,
    imdbUrl,
    coverUrl,
    showDescription,
    shortPlot,
    fullPlot,
    progress,
    quality,
    size,
    languages,
    audioTracks,
    audioTrackCount: audio.trackCount,
    hasSubtitles: audio.hasSubtitles,
    audioShort: audio.short || input.audioSummary || null,
    rawReleaseTitle,
    indexer: input.indexer?.trim() || null,
    seeders: typeof input.seeders === 'number' && input.seeders >= 0 ? input.seeders : null,
    leechers: typeof input.leechers === 'number' && input.leechers >= 0 ? input.leechers : null,
    lastCheckedTime: input.lastCheckedTime?.trim() || null,
    errorMessage:
      input.errorMessage?.trim() ||
      'Не удалось проверить раздачи. Мониторинг повторит попытку автоматически.',
    actionButtonText,
    appBaseUrl: input.appBaseUrl ?? null,
    links: input.links ?? null,
  };
}
