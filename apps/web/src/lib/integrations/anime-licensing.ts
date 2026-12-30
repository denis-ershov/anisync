import { cacheRead, cacheWrite } from '@/lib/cache/store';
import { lookupAnimapMalIdsByAnilistIds } from '@/lib/integrations/animap/client';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:anime-licensing');

const LICENSING_HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const LICENSING_MISS_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export type StreamingPlatformTone =
  | 'kinopoisk'
  | 'amediateka'
  | 'deep'
  | 'ivi'
  | 'okko'
  | 'wink'
  | 'kion'
  | 'start'
  | 'crunchyroll'
  | 'netflix'
  | 'blue'
  | 'emerald'
  | 'red'
  | 'default';

export type AnimeStreamingLink = {
  id: string;
  label: string;
  url: string;
  region: 'ru' | 'global';
  tone: StreamingPlatformTone;
  source: 'shikimori' | 'anilist' | 'mal';
};

export type AnimeLicensingInfo = {
  licenseNameRu: string | null;
  licensors: string[];
  streamingLinks: AnimeStreamingLink[];
  kinopoiskUrl: string | null;
};

type PlatformDef = {
  id: string;
  label: string;
  region: 'ru' | 'global';
  tone: StreamingPlatformTone;
  priority: number;
  aliases: string[];
};

const STREAMING_PLATFORMS: PlatformDef[] = [
  {
    id: 'kinopoisk_hd',
    label: 'Кинопоиск HD',
    region: 'ru',
    tone: 'kinopoisk',
    priority: 10,
    aliases: ['kinopoisk_hd', 'kinopoisk hd', 'hd.kinopoisk.ru'],
  },
  {
    id: 'amediateka',
    label: 'Амедиатека',
    region: 'ru',
    tone: 'amediateka',
    priority: 15,
    aliases: ['amediateka', 'амедиатека', 'amediateka.ru'],
  },
  {
    id: 'deep',
    label: 'DEEP',
    region: 'ru',
    tone: 'deep',
    priority: 20,
    aliases: ['deep', 'ruanime', 'руаниме', 'deep-ent.ru'],
  },
  {
    id: 'ivi',
    label: 'Иви',
    region: 'ru',
    tone: 'ivi',
    priority: 25,
    aliases: ['ivi', 'иви', 'ivi.ru'],
  },
  {
    id: 'okko',
    label: 'Okko',
    region: 'ru',
    tone: 'okko',
    priority: 30,
    aliases: ['okko', 'окко', 'okko.tv'],
  },
  {
    id: 'wink',
    label: 'Wink',
    region: 'ru',
    tone: 'wink',
    priority: 35,
    aliases: ['wink', 'wink.ru'],
  },
  {
    id: 'kion',
    label: 'KION',
    region: 'ru',
    tone: 'kion',
    priority: 40,
    aliases: ['kion', 'kion.ru'],
  },
  {
    id: 'start',
    label: 'START',
    region: 'ru',
    tone: 'start',
    priority: 45,
    aliases: ['start', 'start.ru'],
  },
  {
    id: 'premier',
    label: 'PREMIER',
    region: 'ru',
    tone: 'kinopoisk',
    priority: 50,
    aliases: ['premier', 'premier.one'],
  },
  {
    id: 'more_tv',
    label: 'more.tv',
    region: 'ru',
    tone: 'default',
    priority: 55,
    aliases: ['more_tv', 'more.tv'],
  },
  {
    id: 'crunchyroll',
    label: 'Crunchyroll',
    region: 'global',
    tone: 'crunchyroll',
    priority: 70,
    aliases: ['crunchyroll', 'crunchyroll.com'],
  },
  {
    id: 'netflix',
    label: 'Netflix',
    region: 'global',
    tone: 'netflix',
    priority: 75,
    aliases: ['netflix', 'netflix.com'],
  },
  {
    id: 'disney_plus',
    label: 'Disney+',
    region: 'global',
    tone: 'blue',
    priority: 80,
    aliases: ['disney_plus', 'disney+', 'disney plus', 'disneyplus.com'],
  },
  {
    id: 'amazon',
    label: 'Prime Video',
    region: 'global',
    tone: 'blue',
    priority: 85,
    aliases: ['amazon', 'amazon prime video', 'prime video', 'primevideo.com'],
  },
  {
    id: 'hidive',
    label: 'HIDIVE',
    region: 'global',
    tone: 'blue',
    priority: 90,
    aliases: ['hidive', 'hidive.com'],
  },
  {
    id: 'hulu',
    label: 'Hulu',
    region: 'global',
    tone: 'emerald',
    priority: 95,
    aliases: ['hulu', 'hulu.com'],
  },
  {
    id: 'youtube',
    label: 'YouTube',
    region: 'global',
    tone: 'red',
    priority: 100,
    aliases: ['youtube', 'youtube.com', 'youtu.be'],
  },
  {
    id: 'bilibili',
    label: 'Bilibili',
    region: 'global',
    tone: 'blue',
    priority: 105,
    aliases: ['bilibili', 'bilibili tv', 'bilibili.tv'],
  },
];

const TRACKING_QUERY_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'from_block',
];

/**
 * Валидирует внешний HTTP(S) URL и очищает трекинговые UTM-параметры.
 */
export function sanitizeExternalStreamingUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    for (const param of TRACKING_QUERY_PARAMS) {
      parsed.searchParams.delete(param);
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function matchStreamingPlatform(kindOrSite: string, url: string): PlatformDef | null {
  const key = kindOrSite.trim().toLowerCase();
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    // ignore
  }

  for (const def of STREAMING_PLATFORMS) {
    if (def.aliases.includes(key) || (host && def.aliases.some((a) => host === a || host.endsWith(`.${a}`)))) {
      return def;
    }
  }
  return null;
}

export type RawLicensingSources = {
  shikimori?: {
    licenseNameRu?: string | null;
    licensors?: string[] | null;
    externalLinks?: Array<{ kind?: string | null; url?: string | null }> | null;
  } | null;
  anilist?: {
    externalLinks?: Array<{ site?: string | null; url?: string | null; type?: string | null }> | null;
  } | null;
  jikan?: {
    licensors?: Array<{ name?: string | null }> | null;
    streaming?: Array<{ name?: string | null; url?: string | null }> | null;
  } | null;
};

/**
 * Объединяет и дедуплицирует данные лицензиаров и ссылок на стриминги
 * из Shikimori (приоритет РФ), AniList и Jikan/MAL.
 */
export function mergeAnimeLicensingSources(sources: RawLicensingSources): AnimeLicensingInfo {
  const licenseNameRu = sources.shikimori?.licenseNameRu?.trim() || null;

  // Лицензиары: приоритет Shikimori (РФ-лицензиары), fallback на Jikan только если в Shikimori пусто
  const licensors: string[] = [];
  const seenLicensors = new Set<string>();
  const addLicensor = (raw: string | null | undefined) => {
    const clean = raw?.trim();
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (seenLicensors.has(norm)) return;
    seenLicensors.add(norm);
    licensors.push(clean);
  };

  for (const l of sources.shikimori?.licensors ?? []) {
    addLicensor(l);
  }
  if (licensors.length === 0) {
    for (const l of sources.jikan?.licensors ?? []) {
      addLicensor(l?.name);
    }
  }

  let kinopoiskUrl: string | null = null;
  const linksById = new Map<string, { link: AnimeStreamingLink; priority: number }>();

  const registerLink = (
    kindOrSite: string | null | undefined,
    rawUrl: string | null | undefined,
    source: 'shikimori' | 'anilist' | 'mal',
  ) => {
    const cleanUrl = sanitizeExternalStreamingUrl(rawUrl);
    if (!cleanUrl) return;
    const key = (kindOrSite || '').trim().toLowerCase();

    if (key === 'kinopoisk') {
      if (!kinopoiskUrl) kinopoiskUrl = cleanUrl;
      return;
    }

    // Игнорируем внутреннюю ссылку просмотра на самом Shikimori
    if (key === 'shiki') return;

    const platform = matchStreamingPlatform(key, cleanUrl);
    if (!platform) return;

    if (!linksById.has(platform.id)) {
      linksById.set(platform.id, {
        priority: platform.priority,
        link: {
          id: platform.id,
          label: platform.label,
          url: cleanUrl,
          region: platform.region,
          tone: platform.tone,
          source,
        },
      });
    }
  };

  // 1. Shikimori (наивысший приоритет, прямые РФ-ссылки)
  for (const ext of sources.shikimori?.externalLinks ?? []) {
    registerLink(ext?.kind, ext?.url, 'shikimori');
  }

  // 2. AniList (только STREAMING)
  for (const ext of sources.anilist?.externalLinks ?? []) {
    if ((ext?.type || '').toUpperCase() === 'STREAMING') {
      registerLink(ext?.site, ext?.url, 'anilist');
    }
  }

  // 3. Jikan / MAL streaming
  for (const ext of sources.jikan?.streaming ?? []) {
    registerLink(ext?.name, ext?.url, 'mal');
  }

  const streamingLinks = Array.from(linksById.values())
    .sort((a, b) => a.priority - b.priority)
    .map((x) => x.link);

  return {
    licenseNameRu,
    licensors,
    streamingLinks,
    kinopoiskUrl,
  };
}

async function fetchShikimoriLicensing(malId: number) {
  const query = `query($ids: String) {
    animes(ids: $ids, limit: 1) {
      licenseNameRu
      licensors
      externalLinks {
        kind
        url
      }
    }
  }`;
  for (const host of ['https://shikimori.io', 'https://shikimori.one']) {
    try {
      const res = await fetch(`${host}/api/graphql`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'AniSync/1.0',
        },
        body: JSON.stringify({ query, variables: { ids: String(malId) } }),
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: {
          animes?: Array<{
            licenseNameRu?: string | null;
            licensors?: string[] | null;
            externalLinks?: Array<{ kind?: string | null; url?: string | null }> | null;
          }>;
        };
      };
      const anime = json?.data?.animes?.[0];
      if (anime) return anime;
    } catch {
      // try fallback host
    }
  }
  return null;
}

async function fetchAniListStreaming(options: { malId?: number | null; anilistId?: number | null }) {
  const useAnilistId = Boolean(options.anilistId && options.anilistId > 0);
  const query = useAnilistId
    ? `query($id: Int) { Media(id: $id, type: ANIME) { externalLinks { site url type } } }`
    : `query($idMal: Int) { Media(idMal: $idMal, type: ANIME) { externalLinks { site url type } } }`;
  const variables = useAnilistId
    ? { id: options.anilistId }
    : { idMal: options.malId };

  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'AniSync/1.0',
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        Media?: {
          externalLinks?: Array<{ site?: string | null; url?: string | null; type?: string | null }> | null;
        };
      };
    };
    return json?.data?.Media ?? null;
  } catch {
    return null;
  }
}

async function fetchJikanLicensing(malId: number) {
  try {
    const res = await fetch(`https://api.jikan.moe/v4/anime/${malId}/full`, {
      headers: { Accept: 'application/json', 'User-Agent': 'AniSync/1.0' },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        licensors?: Array<{ name?: string | null }> | null;
        streaming?: Array<{ name?: string | null; url?: string | null }> | null;
      };
    };
    return json?.data ?? null;
  } catch {
    return null;
  }
}

/**
 * Получает и кеширует данные о лицензиарах и стримингах аниме.
 */
export async function resolveAnimeLicensing(options: {
  malId?: number | null;
  anilistId?: number | null;
}): Promise<AnimeLicensingInfo> {
  const anilistId =
    options.anilistId && Number.isInteger(options.anilistId) && options.anilistId > 0
      ? options.anilistId
      : null;
  let malId =
    options.malId && Number.isInteger(options.malId) && options.malId > 0
      ? options.malId
      : null;

  if (!malId && anilistId) {
    const mapped = await lookupAnimapMalIdsByAnilistIds([anilistId]);
    malId = mapped.get(anilistId) ?? null;
  }

  if (!malId && !anilistId) {
    return { licenseNameRu: null, licensors: [], streamingLinks: [], kinopoiskUrl: null };
  }

  const cacheKey = `anime:licensing:${malId ?? 0}:${anilistId ?? 0}:v1`;
  const cached = await cacheRead<AnimeLicensingInfo>(cacheKey);
  if (cached) {
    return cached;
  }

  const [shikiRes, alRes, jikanRes] = await Promise.allSettled([
    malId ? fetchShikimoriLicensing(malId) : Promise.resolve(null),
    fetchAniListStreaming({ malId, anilistId }),
    malId ? fetchJikanLicensing(malId) : Promise.resolve(null),
  ]);

  const result = mergeAnimeLicensingSources({
    shikimori: shikiRes.status === 'fulfilled' ? shikiRes.value : null,
    anilist: alRes.status === 'fulfilled' ? alRes.value : null,
    jikan: jikanRes.status === 'fulfilled' ? jikanRes.value : null,
  });

  const hasData =
    result.licensors.length > 0 ||
    result.streamingLinks.length > 0 ||
    Boolean(result.kinopoiskUrl);

  await cacheWrite(
    cacheKey,
    result,
    hasData ? LICENSING_HIT_TTL_MS : LICENSING_MISS_TTL_MS,
  ).catch((error) => {
    log.warn({ error, malId, anilistId }, 'Failed to cache anime licensing info');
  });

  return result;
}
