import crypto from 'node:crypto';

const DEFAULT_TTL_SECONDS = 24 * 60 * 60; // 24 hours

function getSigningSecret(): string {
  return (
    process.env.JWT_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.TELEGRAM_BOT_TOKEN ||
    'anisync-dev-download-secret'
  );
}

type TokenPayload = {
  u: string;
  exp: number;
};

/**
 * Генерирует HMAC-SHA256 подписанный токен для безопасного скачивания раздачи
 * без раскрытия API-ключа Prowlarr в сообщениях Telegram.
 */
export function signDownloadToken(
  targetUrl: string,
  ttlSeconds = DEFAULT_TTL_SECONDS,
  nowMs = Date.now(),
): string {
  const payload: TokenPayload = {
    u: targetUrl,
    exp: Math.floor(nowMs / 1000) + Math.max(60, Math.floor(ttlSeconds)),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyDownloadToken(token: string, nowMs = Date.now()): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed?.u || typeof parsed.u !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Math.floor(nowMs / 1000) > parsed.exp) {
      return null;
    }
    if (!/^(?:https?:\/\/|magnet:\?)/i.test(parsed.u)) {
      return null;
    }
    return parsed.u;
  } catch {
    return null;
  }
}

export function buildSignedDownloadUrl(baseUrl: string, targetUrl: string): string {
  const cleanBase = baseUrl.replace(/\/$/, '');
  const token = signDownloadToken(targetUrl);
  return `${cleanBase}/api/torrents/dl/${encodeURIComponent(token)}`;
}
