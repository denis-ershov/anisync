import { episodeInfo, releaseQuality, releaseTracks, type TelegramTorrentEventType } from './episode';
export type { TelegramTorrentEventType } from './episode';
export type TelegramRichStyle = 'compact' | 'standard' | 'premium';
type Paragraph = { type: 'paragraph'; text: string };
export type RichMessageBlock =
  | { type: 'heading'; size: 1 | 2 | 3; text: string }
  | Paragraph
  | { type: 'paragraph'; text: [string, { type: 'url'; text: string; url: string }] }
  | { type: 'photo'; photo: { type: 'photo'; media: string } }
  | { type: 'table'; cells: Array<Array<{ text: string; is_header?: true }>>; is_compact: true }
  | { type: 'details'; summary: string; blocks: Paragraph[] };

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
  backdropUrl?: string | null;
  posterUrl?: string | null;
  changeType?: TelegramTorrentEventType;
  style?: TelegramRichStyle;
  showMedia?: boolean;
  showDescription?: boolean;
  appBaseUrl?: string | null;
  seasonTotal?: number | null;
  links?: {
    magnet?: string | null;
    downloadUrl?: string | null;
    directDownloadUrl?: string | null;
    infoUrl?: string | null;
  } | null;
};

const EVENT_HEADERS: Record<TelegramTorrentEventType, string> = {
  new: '🟢 Новый релиз',
  new_episode: '🔵 Новые серии',
  new_season: '🟣 Новый сезон',
  update: '🟠 Обновление раздачи',
  error: '🔴 Ошибка мониторинга',
};

function formatSizeGb(bytes: number | null | undefined): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(gb >= 10 ? 0 : 1)} ГБ` : `${Math.round(bytes / 1024 ** 2)} МБ`;
}

function clip(value: string, limit: number) {
  const clean = value.trim().replace(/\s+/g, ' ');
  return clean.length <= limit ? clean : clean.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

export function messageLayout(input: FormatTorrentRichMessageInput) {
  const style = input.style ?? 'standard';
  const compact = style === 'compact';
  const premium = style === 'premium';
  const event = input.changeType ?? 'new';
  const blocks: RichMessageBlock[] = [];
  const paragraph = (text: string) => { if (text) blocks.push({ type: 'paragraph', text }); };
  const details = (summary: string, text: string) => {
    if (text) blocks.push({ type: 'details', summary, blocks: [{ type: 'paragraph', text }] });
  };
  const photo = input.showMedia !== false && !compact && event !== 'error'
    ? input.backdropUrl || input.posterUrl : null;
  const header = (premium ? '🌙 NIGHTWATCHER / ' : '🌙 NightWatcher · ') + EVENT_HEADERS[event];
  if (!premium) paragraph(header);
  if (photo && /^https?:\/\//i.test(photo)) blocks.push({ type: 'photo', photo: { type: 'photo', media: photo } });
  if (premium) paragraph(header);
  const title = clip(input.title || input.imdbId, 150);
  const rating = Number(input.rating) > 0 ? '⭐ ' + Number(input.rating).toFixed(1) : '';
  blocks.push({ type: 'heading', size: compact ? 3 : 1, text: compact
    ? [title, input.year && '(' + input.year + ')', rating].filter(Boolean).join(' ') : title });
  const genre = clip(input.genre ?? '', 90);
  const meta = compact ? genre : [
    !premium && input.originalTitle !== input.title && clip(input.originalTitle ?? '', 130),
    input.year, genre, rating,
  ].filter(Boolean).join(' · ');
  if (!compact && /^tt\d+$/i.test(input.imdbId)) {
    blocks.push({ type: 'paragraph', text: [meta ? meta + ' · ' : '', {
      type: 'url', text: 'IMDb ↗', url: 'https://www.imdb.com/title/' + input.imdbId + '/',
    }] });
  } else paragraph(meta);
  if (event === 'error') {
    paragraph('Не удалось проверить раздачи. Мониторинг повторит попытку при следующей проверке.');
    return { blocks, button: 'Открыть мониторинг', photo: null };
  }

  const raw = input.releaseTitle.slice(0, 1000);
  const episode = episodeInfo(raw);
  const episodeLabel = input.episodeLabel || episode.label;
  const total = episode.total ?? input.seasonTotal;
  const audio = releaseTracks(raw);
  const quality = releaseQuality(raw, input.quality);
  const size = formatSizeGb(input.sizeBytes);
  const plot = input.showDescription === false ? '' : clip(input.plot || '', compact ? 260 : 650);
  const tracks = (audio.tracks.join('\n') || input.audioSummary || '').slice(0, 500);
  const tech = [quality, audio.languages, size].filter(Boolean).join(' · ');
  if (premium) {
    if (plot) paragraph(clip(plot, 180));
    paragraph(episodeLabel);
    if (episode.start === 1 && episode.end && total && total >= episode.end) {
      const n = Math.round(10 * episode.end / total);
      paragraph('▰'.repeat(n) + '▱'.repeat(10 - n) + '  ' + episode.end + ' из ' + total + ' серий в раздаче');
    }
    if (tech) blocks.push({ type: 'table', is_compact: true, cells: [
      ['Качество', 'Размер', 'Язык'].map(text => ({ text, is_header: true })),
      [quality || '—', size || '—', audio.languages || '—'].map(text => ({ text })),
    ] });
    details('Озвучки и субтитры', tracks);
    if (plot.length > 180) details('Полное описание', plot);
  } else if (compact) {
    paragraph([episodeLabel, quality, size].filter(Boolean).join(' · '));
    paragraph(audio.short || input.audioSummary || audio.languages);
    details(tracks ? (plot ? 'Озвучки и описание' : 'Озвучки') : 'Описание',
      [tracks, plot].filter(Boolean).join('\n\n'));
  } else {
    if (episodeLabel) blocks.push({ type: 'heading', size: 3, text: episodeLabel });
    paragraph(tech);
    paragraph(tracks);
    details('Описание', plot);
  }
  details(premium ? 'Информация о раздаче' : compact ? 'Данные раздачи' : 'Оригинальное название раздачи', clip(raw, 650));
  const action = event === 'update' ? 'Скачать обновление'
    : episode.start === 1 && total && total === episode.end ? 'Скачать сезон'
    : episode.end && episode.start === episode.end ? 'Скачать серию' : 'Скачать';
  return { blocks, photo, button: '⬇ ' + [action, size].filter(Boolean).join(' · ') };
}

export function sampleMessage(event: TelegramTorrentEventType, style: TelegramRichStyle,
  showMedia: boolean, showDescription: boolean, backdropUrl?: string | null): FormatTorrentRichMessageInput {
  const premiere = event === 'new_season';
  return {
    title: 'Ноктюрн', originalTitle: 'Nocturne', year: '2026', imdbId: 'tt26598805',
    rating: 7.5, genre: 'Криминал, драма', plot: 'Детектив Джона Линн ищет пропавшего человека, пока Сага Бауэр под прикрытием пытается получить ответы у самого убийцы.',
    changeType: event, style, showMedia, showDescription, backdropUrl, seasonTotal: 8,
    releaseTitle: 'Ноктюрн / Nocturne · ' + (premiere ? 'S02E01' : 'S01E01-08') +
      ' · 2026 · 2 x DUB, MVO (HDrezka Studio, TVShows' + (event === 'update' ? ', LostFilm, NewStudio' : ', LostFilm') +
      '), DVO (Kubik), Sub WEB-DL 1080p RUSSIAN',
    sizeBytes: (premiere ? 4.3 : 34) * 1024 ** 3,
  };
}
