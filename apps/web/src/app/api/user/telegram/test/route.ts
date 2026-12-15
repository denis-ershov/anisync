import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCurrentUserId } from '@/lib/api/auth';
import { checkRateLimit } from '@/lib/api/rate-limit';
import { UserSettingsService } from '@/lib/services/user-service';
import { sampleMessage } from '@/lib/integrations/telegram/layout';
import { buildTorrentRichMessagePayload, formatStyledTorrentFallbackHtml } from '@/lib/integrations/telegram/rich-message';
import { deliverTelegramMessage } from '@/lib/integrations/telegram/bot';
import { resolveCleanBackdropByTitle } from '@/lib/integrations/tmdb/backdrops';
import { env } from '@/lib/config';

const sampleOptions = z.object({
  event: z.enum(['new', 'new_episode', 'new_season', 'update', 'error']),
  style: z.enum(['standard', 'premium', 'compact']),
  showMedia: z.boolean(),
  showDescription: z.boolean(),
}).strict();

export async function POST(request: NextRequest) {
  const userId = await requireCurrentUserId(request);
  if (!userId) return new NextResponse(null, { status: 401 });
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return new NextResponse(null, { status: 415 });
  }
  const parsed = sampleOptions.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 400 });
  const prefs = (await UserSettingsService.getUserSettings(userId))?.notificationPreferences;
  const chatId = prefs?.telegramChatId?.trim();
  if (!prefs?.telegram || !chatId) return new NextResponse(null, { status: 409 });
  if (!process.env.TELEGRAM_BOT_TOKEN) return new NextResponse(null, { status: 503 });
  if (!(await checkRateLimit('telegram-sample-' + userId, 3, 60)).allowed ||
      !(await checkRateLimit('telegram-samples', 30, 60)).allowed) {
    return new NextResponse(null, { status: 429 });
  }
  const { event, style, showMedia, showDescription } = parsed.data;
  const backdrop = showMedia && style !== 'compact' && event !== 'error'
    ? await resolveCleanBackdropByTitle('Nocturne', { altTitles: ['Ноктюрн'], year: 2026, mediaType: 'tv' }).catch(() => null)
    : null;
  const sample = sampleMessage(event, style, showMedia, showDescription, backdrop);
  sample.appBaseUrl = env.APP_BASE_URL;
  const payload = buildTorrentRichMessagePayload(sample);
  payload.rich_message.blocks.push({ type: 'paragraph', text: 'Тестовое сообщение AniSync' });
  if (event !== 'error') {
    payload.reply_markup?.inline_keyboard.unshift([{
      text: 'Открыть мониторинг', style: 'success', url: new URL('/torrents', env.APP_BASE_URL).href,
    }]);
  }
  const format = await deliverTelegramMessage({
    chatId, payload, fallbackPhotoUrl: backdrop,
    fallbackText: formatStyledTorrentFallbackHtml(sample) + '\n\nТестовое сообщение AniSync',
  });
  return NextResponse.json({ format }, { status: format === 'failed' ? 502 : 200 });
}
