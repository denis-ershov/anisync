export const AVATAR_MAX_BYTES = 256 * 1024; // 256 KiB после клиентского сжатия 256×256
export const ALLOWED_AVATAR_MIMES = ['image/webp', 'image/jpeg', 'image/png'] as const;
export type AllowedAvatarMime = (typeof ALLOWED_AVATAR_MIMES)[number];

/**
 * Определяет MIME-тип исключительно по magic bytes (сигнатурам заголовка).
 * Гарантированно отклоняет SVG, HTML, скрипты и любые не-растровые форматы.
 */
export function detectAvatarMimeFromMagicBytes(buf: Uint8Array): AllowedAvatarMime | null {
  if (buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF .... WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export function buildUserAvatarUrl(
  userId: number,
  avatarUpdatedAt: Date | string | null | undefined,
  hasAvatar = true
): string | null {
  if (!hasAvatar || !avatarUpdatedAt) return null;
  const ts =
    avatarUpdatedAt instanceof Date
      ? avatarUpdatedAt.getTime()
      : new Date(avatarUpdatedAt).getTime();
  if (!Number.isFinite(ts)) return null;
  return `/api/user/avatar/${userId}?v=${ts}`;
}
