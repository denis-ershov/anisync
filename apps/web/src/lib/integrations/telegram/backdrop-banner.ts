import type { MediaVisualAssets } from '@/lib/integrations/tmdb/backdrops';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('integrations:telegram:backdrop-banner');

const BANNER_WIDTH = 1280;
const BANNER_HEIGHT = 720;
const MAX_LOGO_WIDTH = 700;
const MAX_LOGO_HEIGHT = 185;
const LOGO_PADDING_LEFT = 48;
const LOGO_PADDING_BOTTOM = 44;
const MAX_ASSET_BYTES = 12 * 1024 * 1024;

const ALLOWED_IMAGE_HOSTS = new Set([
  'image.tmdb.org',
  'assets.fanart.tv',
  'webservice.fanart.tv',
  's4.anilist.co',
  'cdn.taizen.moe',
  'artworks.thetvdb.com',
]);

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost')
  ) {
    return true;
  }
  // IPv4 private / loopback / link-local / CGNAT
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 private / link-local (fc00::/7, fe80::/10)
  if (h.includes(':') && /^(?:fc|fd|fe[89ab])/i.test(h)) {
    return true;
  }
  // Single-label internal Docker hostnames (no dot)
  if (!h.includes('.')) {
    return true;
  }
  return false;
}

export function isAllowedBannerImageUrl(
  rawUrl: string,
  options?: { allowCustomPublicUrl?: boolean },
): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_IMAGE_HOSTS.has(host)) return true;
    if (options?.allowCustomPublicUrl) {
      return !isPrivateOrLocalHostname(host);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Формирует URL обложки для Telegram (`InputRichBlockPhoto`).
 * Если есть чистый backdrop + прозрачный логотип и задан публичный `appBaseUrl`,
 * возвращает ссылку на `/api/media/backdrop-banner` (1280×720 композит с логотипом).
 * Иначе возвращает исходный `backdropUrl` напрямую.
 */
export function buildTelegramBackdropBannerUrl(
  appBaseUrl: string | null | undefined,
  visuals: MediaVisualAssets,
  query: {
    mediaType: 'movie' | 'tv';
    tmdbId?: number | null;
    watchlistId?: number | null;
    cacheBust?: number | string | null;
    title?: string | null;
    altTitle?: string | null;
    year?: number | null;
    isAnime?: boolean;
  },
): string | null {
  if (!visuals.backdropUrl) return null;
  if (!visuals.isCleanBackdrop || !visuals.logoUrl) {
    return visuals.backdropUrl;
  }

  const base = (appBaseUrl || '').trim().replace(/\/$/, '');
  if (!base || !/^https?:\/\//i.test(base)) {
    return visuals.backdropUrl;
  }

  // Не строим localhost-ссылки для внешнего Telegram Bot API
  try {
    const host = new URL(base).hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
      return visuals.backdropUrl;
    }
  } catch {
    return visuals.backdropUrl;
  }

  const params = new URLSearchParams();
  if (query.watchlistId && Number.isFinite(query.watchlistId) && query.watchlistId > 0) {
    params.set('watchlistId', String(Math.trunc(query.watchlistId)));
    if (query.cacheBust != null && String(query.cacheBust).trim()) {
      params.set('v', String(query.cacheBust));
    }
    return `${base}/api/media/backdrop-banner?${params.toString()}`;
  }

  const effectiveType = visuals.mediaType ?? query.mediaType;
  params.set('type', effectiveType);

  const tmdbId = visuals.tmdbId ?? query.tmdbId ?? null;
  if (tmdbId && Number.isFinite(tmdbId) && tmdbId > 0) {
    params.set('tmdbId', String(Math.trunc(tmdbId)));
  } else if (query.title && query.title.trim().length >= 2) {
    params.set('title', query.title.trim());
    if (query.altTitle && query.altTitle.trim() && query.altTitle.trim() !== query.title.trim()) {
      params.set('altTitle', query.altTitle.trim());
    }
    if (query.year && Number.isFinite(query.year)) {
      params.set('year', String(Math.trunc(query.year)));
    }
  } else {
    return visuals.backdropUrl;
  }

  if (query.isAnime) {
    params.set('anime', '1');
  }

  return `${base}/api/media/backdrop-banner?${params.toString()}`;
}

async function fetchAllowedBuffer(
  url: string,
  options?: { allowCustomPublicUrl?: boolean },
): Promise<Buffer | null> {
  if (url.startsWith('/api/media/asset/')) {
    const hash = url.slice('/api/media/asset/'.length).trim();
    const { getOrFetchMediaAssetBuffer } = await import('@/lib/media/asset-cache');
    const local = await getOrFetchMediaAssetBuffer(hash);
    if (local && 'buffer' in local) {
      return local.buffer;
    }
    if (local && 'redirectUrl' in local) {
      url = local.redirectUrl;
    } else {
      return null;
    }
  }
  if (!isAllowedBannerImageUrl(url, options)) {
    log.warn({ url }, 'Blocked disallowed image host for backdrop banner');
    return null;
  }
  const res = await fetch(url, {
    headers: { Accept: 'image/*' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const contentLength = Number(res.headers.get('content-length') || '0');
  if (contentLength > MAX_ASSET_BYTES) return null;

  const arr = new Uint8Array(await res.arrayBuffer());
  if (arr.byteLength === 0 || arr.byteLength > MAX_ASSET_BYTES) return null;
  return Buffer.from(arr);
}

const BOTTOM_GRADIENT_SVG = Buffer.from(
  `<svg width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0b0a15" stop-opacity="0.06"/>
        <stop offset="48%" stop-color="#0b0a15" stop-opacity="0.18"/>
        <stop offset="78%" stop-color="#0b0a15" stop-opacity="0.62"/>
        <stop offset="100%" stop-color="#0b0a15" stop-opacity="0.88"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
  </svg>`,
);

/**
 * Склеивает чистый 16:9 backdrop (1280×720) + мягкий нижний градиент + прозрачный PNG/SVG логотип снизу слева.
 * Используется для обложки Telegram (`InputRichBlockPhoto`); текст, таблицы и кнопки остаются нативными.
 */
export async function renderBackdropWithLogo(
  backdropUrl: string,
  logoUrl: string,
  options?: { allowCustomPublicUrl?: boolean },
): Promise<Buffer | null> {
  try {
    const [backdropBuf, logoBuf] = await Promise.all([
      fetchAllowedBuffer(backdropUrl, options),
      fetchAllowedBuffer(logoUrl, options),
    ]);
    if (!backdropBuf || !logoBuf) return null;

    const sharpMod = await import('sharp');
    const sharp = sharpMod.default;

    const resizedLogo = await sharp(logoBuf, { density: 180 })
      .resize({
        width: MAX_LOGO_WIDTH,
        height: MAX_LOGO_HEIGHT,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .ensureAlpha()
      .png()
      .toBuffer({ resolveWithObject: true });

    const logoHeight = resizedLogo.info.height || MAX_LOGO_HEIGHT;
    const logoTop = Math.max(24, BANNER_HEIGHT - logoHeight - LOGO_PADDING_BOTTOM);

    // Мягкая тень под логотипом для читаемости на светлых кадрах
    const shadowBuf = await sharp(resizedLogo.data)
      .tint({ r: 0, g: 0, b: 0 })
      .blur(6)
      .png()
      .toBuffer();

    const output = await sharp(backdropBuf)
      .resize(BANNER_WIDTH, BANNER_HEIGHT, {
        fit: 'cover',
        position: 'centre',
      })
      .composite([
        { input: BOTTOM_GRADIENT_SVG, top: 0, left: 0 },
        { input: shadowBuf, top: Math.min(BANNER_HEIGHT - logoHeight, logoTop + 4), left: LOGO_PADDING_LEFT },
        { input: resizedLogo.data, top: logoTop, left: LOGO_PADDING_LEFT },
      ])
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();

    return output;
  } catch (error) {
    log.warn({ error }, 'Failed to composite backdrop banner with logo');
    return null;
  }
}
