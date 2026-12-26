import type { ProwlarrRelease } from '@/lib/torrents/watcher/identity';

export type ProwlarrDownloadArtifact = {
  magnet: string | null;
  torrentBytes: Uint8Array | null;
};

function rootUrl(baseUrl: string) {
  return baseUrl.replace(/\/$/, '');
}

export type ProwlarrSearchOptions = {
  categories?: number[];
  type?: string;
  limit?: number;
};

export type IndexerEnvConfig = {
  baseUrl: string;
  publicUrl: string | null;
  apiKey: string;
  provider: 'tws' | 'prowlarr';
};

/**
 * Возвращает конфигурацию торрент-индексатора.
 * Приоритет у OpenStream TWS (`TWS_URL` / `TWS_API_KEY`), с fallback на Prowlarr (`PROWLARR_*`).
 */
export function getIndexerEnvConfig(): IndexerEnvConfig | null {
  const twsUrl = (process.env.TWS_URL || '').trim();
  const twsKey = (process.env.TWS_API_KEY || '').trim();
  if (twsUrl && twsKey) {
    return {
      baseUrl: twsUrl,
      publicUrl: (process.env.TWS_PUBLIC_URL || '').trim() || null,
      apiKey: twsKey,
      provider: 'tws',
    };
  }
  const prowlarrUrl = (process.env.PROWLARR_URL || '').trim();
  const prowlarrKey = (process.env.PROWLARR_API_KEY || '').trim();
  if (prowlarrUrl && prowlarrKey) {
    return {
      baseUrl: prowlarrUrl,
      publicUrl: (process.env.PROWLARR_PUBLIC_URL || '').trim() || null,
      apiKey: prowlarrKey,
      provider: 'prowlarr',
    };
  }
  return null;
}

export class ProwlarrClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    public readonly provider: 'tws' | 'prowlarr' = 'prowlarr'
  ) {}

  static fromEnv() {
    const cfg = getIndexerEnvConfig();
    if (!cfg) {
      return null;
    }
    return new ProwlarrClient(cfg.baseUrl, cfg.apiKey, cfg.provider);
  }

  async searchByImdb(
    imdbId: string,
    options?: ProwlarrSearchOptions
  ): Promise<ProwlarrRelease[]> {
    const url = new URL(`${rootUrl(this.baseUrl)}/api/v1/search`);
    url.searchParams.set('imdbId', imdbId);
    url.searchParams.set('apikey', this.apiKey);
    url.searchParams.set('type', options?.type || 'movie');
    if (this.provider === 'tws') {
      url.searchParams.set('includeMetadata', 'true');
    }
    if (options?.categories?.length) {
      for (const cat of options.categories) {
        url.searchParams.append('categories', String(cat));
      }
    }
    const response = await fetch(url, {
      headers: {
        'X-Api-Key': this.apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new Error(`Prowlarr searchByImdb failed: ${response.status}`);
    }
    return (await response.json()) as ProwlarrRelease[];
  }

  async searchByQuery(
    query: string,
    options?: ProwlarrSearchOptions
  ): Promise<ProwlarrRelease[]> {
    if (!query.trim()) {
      return [];
    }
    const url = new URL(`${rootUrl(this.baseUrl)}/api/v1/search`);
    url.searchParams.set('query', query);
    url.searchParams.set('apikey', this.apiKey);
    url.searchParams.set('type', options?.type || 'search');
    url.searchParams.set('limit', String(options?.limit ?? 200));
    if (this.provider === 'tws') {
      url.searchParams.set('includeMetadata', 'true');
    }
    if (options?.categories?.length) {
      for (const cat of options.categories) {
        url.searchParams.append('categories', String(cat));
      }
    }
    const response = await fetch(url, {
      headers: {
        'X-Api-Key': this.apiKey,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new Error(`Prowlarr searchByQuery failed: ${response.status}`);
    }
    return (await response.json()) as ProwlarrRelease[];
  }

  async getDownloadLink(indexerId: number, guid: string): Promise<string | null> {
    const artifact = await this.getDownloadArtifact(indexerId, guid);
    return artifact.magnet;
  }

  async getDownloadArtifact(
    indexerId: number,
    guid: string
  ): Promise<ProwlarrDownloadArtifact> {
    const url = new URL(`${rootUrl(this.baseUrl)}/${indexerId}/download`);
    url.searchParams.set('guid', guid);
    url.searchParams.set('apikey', this.apiKey);
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { 'X-Api-Key': this.apiKey },
      signal: AbortSignal.timeout(30_000),
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('Location');
      if (!location) return { magnet: null, torrentBytes: null };
      if (location.startsWith('magnet:')) {
        return { magnet: location, torrentBytes: null };
      }
      if (/^https?:\/\//i.test(location)) {
        const downloaded = await fetch(location, {
          signal: AbortSignal.timeout(30_000),
        });
        return this.readDownloadResponse(downloaded);
      }
      return { magnet: null, torrentBytes: null };
    }

    return this.readDownloadResponse(response);
  }

  private async readDownloadResponse(response: Response): Promise<ProwlarrDownloadArtifact> {
    if (!response.ok) return { magnet: null, torrentBytes: null };
    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > 10 * 1024 * 1024) {
      throw new Error('Torrent download exceeds 10 MiB limit');
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 10 * 1024 * 1024) {
      throw new Error('Torrent download exceeds 10 MiB limit');
    }
    const text = new TextDecoder().decode(bytes);
    const magnetMatch = /magnet:\?[^\s<>"]+/i.exec(text);
    if (magnetMatch) {
      return { magnet: magnetMatch[0].trim(), torrentBytes: null };
    }
    return {
      magnet: null,
      torrentBytes: bytes[0] === 0x64 ? bytes : null,
    };
  }
}
