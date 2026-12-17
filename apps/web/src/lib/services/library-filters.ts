import type { LibraryEntryView, LibraryFilters } from './library-types';

const ANIME_GENRE_ALIASES: Record<string, string[]> = {
  action: ['action', 'экшен', 'боевик'],
  adventure: ['adventure', 'приключения'],
  comedy: ['comedy', 'комедия'],
  drama: ['drama', 'драма'],
  fantasy: ['fantasy', 'фэнтези'],
  romance: ['romance', 'романтика'],
  'sci-fi': ['sci-fi', 'фантастика', 'научная фантастика'],
  'slice of life': ['slice of life', 'повседневность'],
  supernatural: ['supernatural', 'сверхъестественное'],
  mystery: ['mystery', 'детектив', 'мистика', 'тайна'],
  psychological: ['psychological', 'психологическое', 'психология'],
  thriller: ['thriller', 'триллер', 'саспенс'],
  horror: ['horror', 'ужасы'],
  mecha: ['mecha', 'меха'],
  sports: ['sports', 'спорт'],
  music: ['music', 'музыка'],
};

function expandGenreTokens(genres: string[]): Set<string> {
  const tokens = new Set<string>();
  for (const raw of genres) {
    const key = raw.trim().toLowerCase();
    if (!key) continue;
    tokens.add(key);
    const aliases = ANIME_GENRE_ALIASES[key];
    if (aliases) {
      for (const alias of aliases) tokens.add(alias);
    } else {
      // Обратный поиск на случай, если в фильтре передали русское название
      for (const group of Object.values(ANIME_GENRE_ALIASES)) {
        if (group.includes(key)) {
          for (const alias of group) tokens.add(alias);
        }
      }
    }
  }
  return tokens;
}

function getEntryYear(entry: LibraryEntryView) {
  const year = entry.aired_on ? new Date(entry.aired_on).getFullYear() : Number.NaN;
  return Number.isFinite(year) ? year : null;
}

export function applyLibraryFilters(entries: LibraryEntryView[], filters?: LibraryFilters) {
  let mapped = [...entries];

  if (filters?.studio) {
    const needles = filters.studio
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    if (needles.length > 0) {
      mapped = mapped.filter((entry) =>
        entry.studios.some((studio) => {
          const studioName = studio.name.toLowerCase();
          return needles.some((needle) => studioName.includes(needle));
        }),
      );
    }
  }

  if (filters?.minRating !== undefined) {
    mapped = mapped.filter((entry) => entry.score >= filters.minRating!);
  }

  if (filters?.maxRating !== undefined) {
    mapped = mapped.filter((entry) => entry.score <= filters.maxRating!);
  }

  if (filters?.minYear !== undefined) {
    mapped = mapped.filter((entry) => {
      const year = getEntryYear(entry);
      return year !== null && year >= filters.minYear!;
    });
  }

  if (filters?.maxYear !== undefined) {
    mapped = mapped.filter((entry) => {
      const year = getEntryYear(entry);
      return year !== null && year <= filters.maxYear!;
    });
  }

  if (filters?.minEpisodes !== undefined) {
    mapped = mapped.filter((entry) => entry.episodes >= filters.minEpisodes!);
  }

  if (filters?.maxEpisodes !== undefined) {
    mapped = mapped.filter((entry) => entry.episodes <= filters.maxEpisodes!);
  }

  if (filters?.genres?.length) {
    const allowedTokens = expandGenreTokens(filters.genres);
    mapped = mapped.filter((entry) =>
      entry.genres.some((genre) => allowedTokens.has(genre.name.trim().toLowerCase())),
    );
  }

  if (filters?.types?.length) {
    const normalizedTypes = filters.types.map((type) => type.toLowerCase());
    mapped = mapped.filter((entry) => entry.kind && normalizedTypes.includes(entry.kind.toLowerCase()));
  }

  return mapped;
}
