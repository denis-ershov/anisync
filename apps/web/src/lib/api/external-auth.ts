import { NextRequest, NextResponse } from 'next/server';
import type { ApiKeyScope } from '@/lib/db/schema';
import { ApiKeyService, type AuthenticatedApiKey } from '@/lib/services/api-key-service';
import { buildRateLimitHeaders, checkRateLimit } from '@/lib/api/rate-limit';

/** Лимит запросов внешнего API на один ключ в минуту. */
const EXTERNAL_API_RATE_LIMIT = 60;
const EXTERNAL_API_RATE_WINDOW_SECONDS = 60;

export type ExternalAuthOutcome =
  | {
      ok: true;
      auth: AuthenticatedApiKey;
      headers: Record<string, string>;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Извлекает API-ключ строго из HTTP-заголовков (`Authorization: Bearer` или `X-API-Key`).
 * Передача ключа в URL query запрещена для предотвращения утечки в логи прокси.
 */
export function extractApiKeyFromHeaders(request: NextRequest): string | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const headerKey = request.headers.get('x-api-key')?.trim();
  if (headerKey) {
    return headerKey;
  }

  return null;
}

/**
 * Аутентифицирует запрос к внешнему API, применяет rate-limit и проверяет обязательный scope.
 */
export async function authenticateExternalRequest(
  request: NextRequest,
  requiredScope?: ApiKeyScope
): Promise<ExternalAuthOutcome> {
  const baseHeaders: Record<string, string> = {
    'Cache-Control': 'private, no-store',
  };

  const rawKey = extractApiKeyFromHeaders(request);
  if (!rawKey) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Unauthorized',
          message: 'Provide an API key via "Authorization: Bearer <key>" or "X-API-Key" header.',
        },
        { status: 401, headers: baseHeaders }
      ),
    };
  }

  const auth = await ApiKeyService.authenticate(rawKey);
  if (!auth) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unauthorized', message: 'Invalid, expired, or revoked API key.' },
        { status: 401, headers: baseHeaders }
      ),
    };
  }

  const rateLimit = await checkRateLimit(
    `key:${auth.keyId}`,
    EXTERNAL_API_RATE_LIMIT,
    EXTERNAL_API_RATE_WINDOW_SECONDS
  );
  const headers: Record<string, string> = {
    ...baseHeaders,
    ...buildRateLimitHeaders(rateLimit),
  };

  if (!rateLimit.allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Too many requests', message: 'Rate limit exceeded. Try again later.' },
        { status: 429, headers }
      ),
    };
  }

  if (requiredScope && !auth.scopes.includes(requiredScope)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Forbidden',
          message: `API key does not have required scope "${requiredScope}".`,
        },
        { status: 403, headers }
      ),
    };
  }

  return { ok: true, auth, headers };
}
