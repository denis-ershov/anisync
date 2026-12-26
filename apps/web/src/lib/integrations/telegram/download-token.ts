import crypto from 'node:crypto';

const DEFAULT_TTL_SECONDS = 24 * 60 * 60; // 24 hours

function getSigningSecret(): string {
  const secret = process.env.JWT_SECRET || process.env.SESSION_SECRET || process.env.TELEGRAM_BOT_TOKEN;
  if (!secret) throw new Error('Не настроен ключ ссылок скачивания');
  return secret;
}

function downloadKey() {
  return crypto.createHmac('sha256', getSigningSecret()).update('anisync/download/v2').digest();
}

type TokenPayload = {
  u: string;
  exp: number;
};

/**
 * Генерирует зашифрованный токен AES-256-GCM для безопасного скачивания раздачи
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
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', downloadKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
  return 'v2.' + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

export function verifyDownloadToken(token: string, nowMs = Date.now()): string | null {
  if (!token || typeof token !== 'string' || token.length > 8192) return null;
  if (token.startsWith('v2.')) {
    try {
      const bytes = Buffer.from(token.slice(3), 'base64url');
      if (bytes.length <= 28 || bytes.toString('base64url') !== token.slice(3)) return null;
      const cipher = crypto.createDecipheriv('aes-256-gcm', downloadKey(), bytes.subarray(0, 12));
      cipher.setAuthTag(bytes.subarray(12, 28));
      const data = Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
      const { u, exp } = JSON.parse(data.toString('utf8')) as TokenPayload;
      return exp > Math.floor(nowMs / 1000) && /^(?:https?:\/\/|magnet:\?)/i.test(u) ? u : null;
    } catch { return null; }
  }
  // Совместимость с ранее выданными подписанными ссылками до истечения их TTL.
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

/** Разрешаем только маршрут загрузки настроенного индексатора. */
export function isIndexerDownload(value: string) {
  try {
    const target = new URL(value);
    if (target.username || target.password || !/^https?:$/.test(target.protocol)) return false;
    return [
      process.env.TWS_URL,
      process.env.TWS_PUBLIC_URL,
      process.env.PROWLARR_URL,
      process.env.PROWLARR_PUBLIC_URL,
    ].some(base => {
      if (!base) return false;
      const root = new URL(base);
      const prefix = root.pathname.replace(/\/api\/v1\/?$/, '').replace(/\/$/, '') + '/';
      return target.origin === root.origin && target.pathname.startsWith(prefix)
        && /^\d+\/download\/?$/.test(target.pathname.slice(prefix.length));
    });
  } catch { return false; }
}
