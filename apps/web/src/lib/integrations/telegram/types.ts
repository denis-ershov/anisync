export type TelegramTorrentEventType =
  | 'new'
  | 'new_episode'
  | 'new_season'
  | 'update'
  | 'full_season'
  | 'error';

/**
 * Канонические стили нативных Rich Messages из эталонного демо:
 * - cinematic (A) — максимально близкий к демо: обложка + подпись, крупный заголовок, таблица, цветная шкала
 * - editorial (B) — акцент на типографике, разделителях и компактных таблицах с границами
 * - dense (C) — максимальная информативность при минимальной высоте и числовом прогрессе
 *
 * Legacy-значения (`premium`, `standard`, `compact`) поддерживаются для обратной совместимости.
 */
export type TelegramCanonicalStyle = 'cinematic' | 'editorial' | 'dense';
export type TelegramLegacyStyle = 'premium' | 'standard' | 'compact';
export type TelegramRichStyle = TelegramCanonicalStyle | TelegramLegacyStyle;

export type TelegramProgressScale = 'auto' | 'color' | 'mono' | 'line' | 'numbers';
export type TelegramResolvedProgressScale = Exclude<TelegramProgressScale, 'auto'>;

export type TelegramSampleScenarioId =
  | 'new_episodes'
  | 'full_season'
  | 'new_season'
  | 'audio_update'
  | 'single_episode'
  | 'mid_season'
  | 'new_show'
  | 'long_season'
  | 'no_schedule'
  | 'movie'
  | 'error';

// --- Telegram Bot API 10.5 RichText & InputRichBlock ---

export type RichTextNode =
  | string
  | { type: 'bold'; text: RichText }
  | { type: 'italic'; text: RichText }
  | { type: 'url'; text: RichText; url: string };

export type RichText = RichTextNode | RichTextNode[];

export type RichBlockCaption = {
  text: RichText;
  credit?: RichText;
};

export type RichBlockTableCell = {
  text: RichText;
  is_header?: true;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
};

export type RichMessageBlock =
  | { type: 'photo'; photo: { type: 'photo'; media: string }; caption?: RichBlockCaption }
  | { type: 'heading'; size: 1 | 2 | 3 | 4 | 5 | 6; text: RichText }
  | { type: 'paragraph'; text: RichText }
  | { type: 'footer'; text: RichText }
  | { type: 'divider' }
  | {
      type: 'table';
      cells: RichBlockTableCell[][];
      is_compact?: boolean;
      is_bordered?: boolean;
      is_striped?: boolean;
    }
  | {
      type: 'details';
      summary: RichText;
      blocks: RichMessageBlock[];
    };

export type InlineKeyboardButtonRich = {
  text: string;
  url?: string;
  callback_data?: string;
  style?: 'primary' | 'success' | 'danger';
};

export type TelegramRichMessagePayload = {
  rich_message: {
    blocks: RichMessageBlock[];
  };
  reply_markup?: {
    inline_keyboard: InlineKeyboardButtonRich[][];
  };
};

export type FormatTorrentRichMessageInput = {
  title: string;
  originalTitle?: string | null;
  releaseTitle: string;
  imdbId: string;
  year?: string | null;
  genre?: string | null;
  rating?: number | string | null;
  plot?: string | null;
  quality?: string | null;
  audioSummary?: string | null;
  episodeLabel?: string | null;
  sizeBytes?: number | null;
  seeders?: number | null;
  leechers?: number | null;
  indexer?: string | null;
  itemType?: 'movie' | 'tv' | string | null;
  backdropUrl?: string | null;
  posterUrl?: string | null;
  changeType?: TelegramTorrentEventType;
  style?: TelegramRichStyle;
  progressScale?: TelegramProgressScale;
  showMedia?: boolean;
  showDescription?: boolean;
  appBaseUrl?: string | null;
  seasonNumber?: number | null;
  airedEpisodes?: number | null;
  seasonTotal?: number | null;
  lastCheckedTime?: string | null;
  errorMessage?: string | null;
  links?: {
    magnet?: string | null;
    downloadUrl?: string | null;
    directDownloadUrl?: string | null;
    infoUrl?: string | null;
  } | null;
};

export type NormalizedAudioTrack = {
  label: string;
  value: string;
};

export type NormalizedProgress = {
  season: number | null;
  total: number | null;
  aired: number | null;
  start: number | null;
  end: number | null;
  count: number | null;
  isFullSeason: boolean;
  rangeLabel: string;
  seasonLine: string;
};

export type TelegramNotificationModel = {
  style: TelegramCanonicalStyle;
  scale: TelegramResolvedProgressScale;
  event: TelegramTorrentEventType;
  eventLabel: string;
  isError: boolean;
  isFilm: boolean;
  isUpdate: boolean;
  title: string;
  originalTitle: string | null;
  year: string | null;
  genre: string | null;
  rating: string | null;
  imdbId: string | null;
  imdbUrl: string | null;
  coverUrl: string | null;
  showDescription: boolean;
  shortPlot: string | null;
  fullPlot: string | null;
  progress: NormalizedProgress | null;
  quality: string | null;
  size: string | null;
  languages: string | null;
  audioTracks: NormalizedAudioTrack[];
  audioTrackCount: number;
  hasSubtitles: boolean;
  audioShort: string | null;
  rawReleaseTitle: string;
  indexer: string | null;
  seeders: number | null;
  leechers: number | null;
  lastCheckedTime: string | null;
  errorMessage: string;
  actionButtonText: string;
  appBaseUrl: string | null;
  links: FormatTorrentRichMessageInput['links'];
};

export function normalizeTelegramStyle(style?: string | null): TelegramCanonicalStyle {
  switch (style) {
    case 'cinematic':
    case 'premium':
      return 'cinematic';
    case 'editorial':
    case 'standard':
      return 'editorial';
    case 'dense':
    case 'compact':
      return 'dense';
    default:
      return 'cinematic';
  }
}

export function normalizeProgressScale(scale?: string | null): TelegramProgressScale {
  switch (scale) {
    case 'color':
    case 'mono':
    case 'line':
    case 'numbers':
    case 'auto':
      return scale;
    default:
      return 'auto';
  }
}

export function resolveProgressScale(
  scale: TelegramProgressScale,
  style: TelegramCanonicalStyle,
): TelegramResolvedProgressScale {
  if (scale !== 'auto') return scale;
  if (style === 'cinematic') return 'color';
  if (style === 'editorial') return 'mono';
  return 'numbers';
}

export const bold = (text: RichText): RichTextNode => ({ type: 'bold', text });
export const italic = (text: RichText): RichTextNode => ({ type: 'italic', text });
export const urlNode = (text: RichText, url: string): RichTextNode => ({ type: 'url', text, url });
export const paragraph = (text: RichText): RichMessageBlock => ({ type: 'paragraph', text });
export const footer = (text: RichText): RichMessageBlock => ({ type: 'footer', text });
export const divider = (): RichMessageBlock => ({ type: 'divider' });
