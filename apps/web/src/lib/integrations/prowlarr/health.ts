import { getIndexerEnvConfig } from './client';

export type ProwlarrHealthResult = {
  ok: boolean;
  configured: boolean;
  status: 'ok' | 'not_configured' | 'unreachable' | 'error';
  url: string | null;
  provider?: 'tws' | 'prowlarr';
  version?: string;
  message?: string;
};

export async function checkProwlarrHealth(
  baseUrl?: string,
  apiKey?: string
): Promise<ProwlarrHealthResult> {
  const envCfg = !baseUrl || !apiKey ? getIndexerEnvConfig() : null;
  const resolvedUrl = baseUrl || envCfg?.baseUrl;
  const resolvedKey = apiKey || envCfg?.apiKey;

  if (!resolvedUrl || !resolvedKey) {
    return {
      ok: false,
      configured: false,
      status: 'not_configured',
      url: resolvedUrl ?? null,
      message: 'TWS_URL / TWS_API_KEY (or PROWLARR_URL / PROWLARR_API_KEY) not set',
    };
  }

  const root = resolvedUrl.replace(/\/$/, '');

  try {
    const response = await fetch(
      `${root}/api/v1/system/status?apikey=${encodeURIComponent(resolvedKey)}`,
      {
        headers: { 'X-Api-Key': resolvedKey },
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      }
    );

    if (!response.ok) {
      return {
        ok: false,
        configured: true,
        status: 'error',
        url: root,
        message: `Indexer responded with ${response.status}`,
      };
    }

    const body = (await response.json().catch(() => ({}))) as {
      appName?: string;
      version?: string;
    };
    const isTws =
      typeof body.appName === 'string' && body.appName.toLowerCase().includes('openstream');

    return {
      ok: true,
      configured: true,
      status: 'ok',
      url: root,
      provider: isTws ? 'tws' : envCfg?.provider ?? 'prowlarr',
      version: body.version,
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      status: 'unreachable',
      url: root,
      message: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}
