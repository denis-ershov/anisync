import { buildActionsKeyboard } from './blocks/actions';
import { normalizeNotification } from './normalize';
import { getSampleScenario } from './scenarios';
import { buildCinematicBlocks } from './templates/cinematic';
import { buildDenseBlocks } from './templates/dense';
import { buildEditorialBlocks } from './templates/editorial';
import type {
  FormatTorrentRichMessageInput,
  InlineKeyboardButtonRich,
  RichMessageBlock,
  TelegramNotificationModel,
  TelegramProgressScale,
  TelegramRichStyle,
  TelegramSampleScenarioId,
  TelegramTorrentEventType,
} from './types';

export * from './types';
export * from './scenarios';

export function messageLayout(input: FormatTorrentRichMessageInput): {
  model: TelegramNotificationModel;
  blocks: RichMessageBlock[];
  keyboard: InlineKeyboardButtonRich[][];
  photo: string | null;
  button: string;
} {
  const model = normalizeNotification(input);
  let blocks: RichMessageBlock[];
  switch (model.style) {
    case 'editorial':
      blocks = buildEditorialBlocks(model);
      break;
    case 'dense':
      blocks = buildDenseBlocks(model);
      break;
    case 'cinematic':
    default:
      blocks = buildCinematicBlocks(model);
      break;
  }
  const keyboard = buildActionsKeyboard(model);
  return {
    model,
    blocks,
    keyboard,
    photo: model.coverUrl,
    button: model.actionButtonText,
  };
}

const DEMO_FULL_PLOT =
  'Жертва известного серийного убийцы Юрека Уолтера оказывается жива. Детектив Джона Линн спешит найти пропавшего человека, пока Сага Бауэр под прикрытием пытается получить ответы у самого убийцы.';

export function sampleScenarioMessage(options: {
  scenario?: TelegramSampleScenarioId;
  style?: TelegramRichStyle;
  progressScale?: TelegramProgressScale;
  showMedia?: boolean;
  showDescription?: boolean;
  backdropUrl?: string | null;
  appBaseUrl?: string | null;
}): FormatTorrentRichMessageInput {
  const def = getSampleScenario(options.scenario);
  const tag =
    def.season != null && def.start != null && def.end != null
      ? `S${String(def.season).padStart(2, '0')}E${String(def.start).padStart(2, '0')}${
          def.end > def.start ? '-' + String(def.end).padStart(2, '0') : ''
        }`
      : '';
  const mvoStudios = def.isAudioUpdate
    ? 'HDrezka Studio, TVShows, LostFilm, NewStudio'
    : 'HDrezka Studio, TVShows, LostFilm';
  const releaseTitle =
    def.event === 'error'
      ? 'Ноктюрн / Nocturne (2026)'
      : `Ноктюрн / Nocturne (2026)${tag ? ' ' + tag : ''} · 2×DUB, MVO (${mvoStudios}), DVO (Kubik), Sub · WEB-DL 1080p RUSSIAN`;

  return {
    title: 'Ноктюрн',
    originalTitle: 'Nocturne',
    year: '2026',
    imdbId: 'tt26598805',
    rating: 7.5,
    genre: 'Криминал, драма',
    plot: DEMO_FULL_PLOT,
    itemType: def.isSeries ? 'tv' : 'movie',
    changeType: def.event,
    style: options.style ?? 'cinematic',
    progressScale: options.progressScale ?? 'auto',
    showMedia: options.showMedia ?? true,
    showDescription: options.showDescription ?? true,
    backdropUrl: options.backdropUrl ?? null,
    seasonNumber: def.season,
    seasonTotal: def.seasonTotal,
    airedEpisodes: def.airedEpisodes,
    releaseTitle,
    indexer: 'Kinozal',
    sizeBytes: def.sizeGb > 0 ? def.sizeGb * 1024 ** 3 : null,
    lastCheckedTime: '11:30',
    appBaseUrl: options.appBaseUrl ?? null,
    links: {
      downloadUrl: 'https://example.invalid/download',
      infoUrl: 'https://example.invalid/release',
    },
  };
}

/**
 * Обратно совместимая обёртка для тестов/вызовов по типу события.
 */
export function sampleMessage(
  event: TelegramTorrentEventType,
  style: TelegramRichStyle,
  showMedia: boolean,
  showDescription: boolean,
  backdropUrl?: string | null,
  progressScale: TelegramProgressScale = 'auto',
): FormatTorrentRichMessageInput {
  const scenarioMap: Record<TelegramTorrentEventType, TelegramSampleScenarioId> = {
    new: 'new_show',
    new_episode: 'new_episodes',
    new_season: 'new_season',
    update: 'audio_update',
    full_season: 'full_season',
    error: 'error',
  };
  return sampleScenarioMessage({
    scenario: scenarioMap[event],
    style,
    progressScale,
    showMedia,
    showDescription,
    backdropUrl,
  });
}
