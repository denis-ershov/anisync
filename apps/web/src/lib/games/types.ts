import type { GameLibraryStatus } from '@/lib/db/schema';

export type { GameLibraryStatus };

export interface GamePlatformRef {
  id: number;
  name: string;
}

export type CommunityRating = { average: number; count: number };

export interface GameLibraryEntryDto {
  favorite: boolean;
  community?: CommunityRating | null;
  id: number;
  igdbId: number;
  slug: string | null;
  title: string;
  coverUrl: string | null;
  backdropUrl: string | null;
  releaseYear: number | null;
  firstReleaseDate: string | null;
  genres: string[];
  platforms: GamePlatformRef[];
  igdbRating: number | null;
  status: GameLibraryStatus;
  platformId: number | null;
  platformName: string | null;
  personalRating: number | null;
  hoursPlayed: number | null;
  notes: string | null;
  addedAt: string;
  updatedAt: string;
}

export interface GameCatalogCardDto {
  community?: CommunityRating | null;
  igdbId: number;
  slug: string | null;
  title: string;
  summary: string | null;
  coverUrl: string | null;
  backdropUrl: string | null;
  releaseYear: number | null;
  firstReleaseDate: string | null;
  genres: string[];
  platforms: GamePlatformRef[];
  igdbRating: number | null;
  igdbRatingCount: number | null;
  libraryEntry: GameLibraryEntryDto | null;
}

export interface GameReleaseItemDto extends GameCatalogCardDto {
  releaseDate: string;
  releaseDay: number;
  isPort: boolean;
  portPlatforms: string[];
  studio: string | null;
  hypes: number | null;
  featured: boolean;
}

export interface GameReleasesMonthResponseDto {
  month: string;
  year: number;
  monthNumber: number;
  items: GameReleaseItemDto[];
  heroGameId: number | null;
}

export interface GameTimeToBeatDto {
  hastilyHours: number | null;
  normallyHours: number | null;
  completelyHours: number | null;
  count: number | null;
}

export interface GameSystemRequirementsDto {
  minimum: string | null;
  recommended: string | null;
  storageHint: string | null;
}

export interface GameRelatedItemDto {
  igdbId: number;
  slug: string | null;
  title: string;
  coverUrl: string | null;
  releaseYear: number | null;
  igdbRating: number | null;
}

export type GameReleaseDatePrecision = 'day' | 'month' | 'quarter' | 'year' | 'tba';

export interface GamePlatformReleaseDateDto {
  platformName: string;
  date: string | null;
  human: string | null;
  precision: GameReleaseDatePrecision;
  region: string | null;
}

export interface GameLanguageBreakdownDto {
  audio: string[];
  subtitles: string[];
  interface: string[];
  steamLanguagesText: string | null;
}

export interface GameDetailDto extends GameCatalogCardDto {
  localizedTitle: string | null;
  localizedSummary: string | null;
  storyline: string | null;
  criticRating: number | null;
  criticRatingCount: number | null;
  ageRatingLabel: string | null;
  themes: string[];
  gameModes: string[];
  playerPerspectives: string[];
  engines: string[];
  developers: string[];
  publishers: string[];
  russianSupport: string | null;
  languages: GameLanguageBreakdownDto;
  releaseDatesByPlatform: GamePlatformReleaseDateDto[];
  steamReleaseDate: string | null;
  controllerSupport: string | null;
  screenshots: string[];
  artworks: string[];
  videos: Array<{ name: string; videoId: string }>;
  timeToBeat: GameTimeToBeatDto | null;
  steamAppId: number | null;
  steamAchievementsCount: number | null;
  pcRequirements: GameSystemRequirementsDto | null;
  dlcs: GameRelatedItemDto[];
  similarGames: GameRelatedItemDto[];
  websites: {
    igdb: string | null;
    steam: string | null;
    official: string | null;
  };
}

export interface IgdbConnectionStatusDto {
  enabled: boolean;
  useServerCredentials: boolean;
  hasCustomCredentials: boolean;
  serverCredentialsAvailable: boolean;
  verifiedAt: string | null;
  lastError: string | null;
}

export type GameCatalogSort = 'trending' | 'popular' | 'rating' | 'newest' | 'upcoming';

export const GAME_PLATFORMS_FILTER: Array<{ id: number; label: string }> = [
  { id: 6, label: 'PC' },
  { id: 167, label: 'PS5' },
  { id: 48, label: 'PS4' },
  { id: 169, label: 'Xbox Series X|S' },
  { id: 49, label: 'Xbox One' },
  { id: 130, label: 'Nintendo Switch' },
  { id: 508, label: 'Nintendo Switch 2' },
];

export const GAME_GENRES_FILTER: Array<{ id: number; labelRu: string; labelEn: string }> = [
  { id: 12, labelRu: 'RPG', labelEn: 'RPG' },
  { id: 5, labelRu: 'Шутер', labelEn: 'Shooter' },
  { id: 31, labelRu: 'Приключения', labelEn: 'Adventure' },
  { id: 8, labelRu: 'Платформер', labelEn: 'Platformer' },
  { id: 15, labelRu: 'Стратегия', labelEn: 'Strategy' },
  { id: 32, labelRu: 'Инди', labelEn: 'Indie' },
  { id: 13, labelRu: 'Симулятор', labelEn: 'Simulator' },
  { id: 25, labelRu: 'Слэшер', labelEn: 'Hack and Slash' },
  { id: 10, labelRu: 'Гонки', labelEn: 'Racing' },
  { id: 4, labelRu: 'Файтинг', labelEn: 'Fighting' },
  { id: 9, labelRu: 'Головоломка', labelEn: 'Puzzle' },
];
