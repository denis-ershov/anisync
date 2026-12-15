import type { TelegramSampleScenarioId, TelegramTorrentEventType } from './types';

export type TelegramSampleScenarioMeta = {
  id: TelegramSampleScenarioId;
  labelRu: string;
  labelEn: string;
  event: TelegramTorrentEventType;
  isSeries: boolean;
  seasonTotal: number | null;
  airedEpisodes: number | null;
};

export type TelegramSampleScenarioDef = TelegramSampleScenarioMeta & {
  season: number | null;
  start: number | null;
  end: number | null;
  sizeGb: number;
  isAudioUpdate?: boolean;
};

export const TELEGRAM_SAMPLE_SCENARIOS: TelegramSampleScenarioDef[] = [
  {
    id: 'new_episodes',
    labelRu: 'Новые серии',
    labelEn: 'New episodes',
    event: 'new_episode',
    isSeries: true,
    season: 1,
    seasonTotal: 8,
    airedEpisodes: 7,
    start: 1,
    end: 6,
    sizeGb: 25.5,
  },
  {
    id: 'full_season',
    labelRu: 'Полный сезон',
    labelEn: 'Full season',
    event: 'full_season',
    isSeries: true,
    season: 1,
    seasonTotal: 8,
    airedEpisodes: 8,
    start: 1,
    end: 8,
    sizeGb: 34,
  },
  {
    id: 'new_season',
    labelRu: 'Новый сезон',
    labelEn: 'New season',
    event: 'new_season',
    isSeries: true,
    season: 2,
    seasonTotal: 8,
    airedEpisodes: 1,
    start: 1,
    end: 1,
    sizeGb: 4.3,
  },
  {
    id: 'audio_update',
    labelRu: 'Обновление озвучки',
    labelEn: 'Audio update',
    event: 'update',
    isSeries: true,
    season: 1,
    seasonTotal: 8,
    airedEpisodes: 8,
    start: 1,
    end: 8,
    sizeGb: 34,
    isAudioUpdate: true,
  },
  {
    id: 'single_episode',
    labelRu: 'Отдельная серия',
    labelEn: 'Single episode',
    event: 'new_episode',
    isSeries: true,
    season: 1,
    seasonTotal: 8,
    airedEpisodes: 5,
    start: 5,
    end: 5,
    sizeGb: 4.3,
  },
  {
    id: 'mid_season',
    labelRu: 'Серии из середины',
    labelEn: 'Mid-season range',
    event: 'new_episode',
    isSeries: true,
    season: 1,
    seasonTotal: 8,
    airedEpisodes: 7,
    start: 3,
    end: 6,
    sizeGb: 17,
  },
  {
    id: 'new_show',
    labelRu: 'Новый сериал',
    labelEn: 'New series',
    event: 'new',
    isSeries: true,
    season: 1,
    seasonTotal: 12,
    airedEpisodes: 4,
    start: 1,
    end: 3,
    sizeGb: 12.8,
  },
  {
    id: 'long_season',
    labelRu: 'Длинный сезон',
    labelEn: 'Long season (120 ep)',
    event: 'new_episode',
    isSeries: true,
    season: 1,
    seasonTotal: 120,
    airedEpisodes: 87,
    start: 1,
    end: 75,
    sizeGb: 115,
  },
  {
    id: 'no_schedule',
    labelRu: 'Нет данных об эфире',
    labelEn: 'No schedule data',
    event: 'new_episode',
    isSeries: true,
    season: 1,
    seasonTotal: null,
    airedEpisodes: null,
    start: 1,
    end: 4,
    sizeGb: 17,
  },
  {
    id: 'movie',
    labelRu: 'Фильм',
    labelEn: 'Movie',
    event: 'new',
    isSeries: false,
    season: null,
    seasonTotal: null,
    airedEpisodes: null,
    start: null,
    end: null,
    sizeGb: 9.2,
  },
  {
    id: 'error',
    labelRu: 'Ошибка мониторинга',
    labelEn: 'Monitoring error',
    event: 'error',
    isSeries: false,
    season: null,
    seasonTotal: null,
    airedEpisodes: null,
    start: null,
    end: null,
    sizeGb: 0,
  },
];

export function getSampleScenario(id?: string | null): TelegramSampleScenarioDef {
  return (
    TELEGRAM_SAMPLE_SCENARIOS.find((item) => item.id === id) ??
    TELEGRAM_SAMPLE_SCENARIOS[0]
  );
}
