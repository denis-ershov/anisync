import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCurrentUserId } from '@/lib/api/auth';
import { checkRateLimit } from '@/lib/api/rate-limit';
import { UserSettingsService } from '@/lib/services/user-service';
import { buildSample, prepareSample, resolveDemoBackdrop } from '@/lib/integrations/telegram/prepare';
import { deliverTelegramMessage } from '@/lib/integrations/telegram/bot';
import {
  normalizeTelegramStyle,
  type TelegramCanonicalStyle,
  type TelegramSampleScenarioId,
} from '@/lib/integrations/telegram/types';
import { env } from '@/lib/config';

const scenarioEnum = z.enum([
  'new_episodes',
  'full_season',
  'new_season',
  'audio_update',
  'single_episode',
  'mid_season',
  'new_show',
  'long_season',
  'no_schedule',
  'movie',
  'error',
]);

const legacyEventEnum = z.enum(['new', 'new_episode', 'new_season', 'update', 'full_season', 'error']);

const styleEnum = z.enum(['cinematic', 'editorial', 'dense', 'standard', 'premium', 'compact']);
const scaleEnum = z.enum(['auto', 'color', 'mono', 'line', 'numbers']);

const postOptionsSchema = z
  .object({
    scenario: scenarioEnum.optional(),
    event: legacyEventEnum.optional(),
    style: styleEnum.default('cinematic'),
    progressScale: scaleEnum.default('auto'),
    showMedia: z.boolean().default(true),
    showDescription: z.boolean().default(true),
  })
  .strict();

function resolveScenario(
  scenario?: TelegramSampleScenarioId,
  event?: z.infer<typeof legacyEventEnum>,
): TelegramSampleScenarioId {
  if (scenario) return scenario;
  switch (event) {
    case 'new':
      return 'new_show';
    case 'new_season':
      return 'new_season';
    case 'update':
      return 'audio_update';
    case 'full_season':
      return 'full_season';
    case 'error':
      return 'error';
    case 'new_episode':
    default:
      return 'new_episodes';
  }
}

export async function POST(request: NextRequest) {
  const userId = await requireCurrentUserId(request);
  if (!userId) return new NextResponse(null, { status: 401 });
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return new NextResponse(null, { status: 415 });
  }
  const parsed = postOptionsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 400 });

  const prefs = (await UserSettingsService.getUserSettings(userId))?.notificationPreferences;
  const chatId = prefs?.telegramChatId?.trim();
  if (!prefs?.telegram || !chatId) return new NextResponse(null, { status: 409 });
  if (!process.env.TELEGRAM_BOT_TOKEN) return new NextResponse(null, { status: 503 });
  if (
    !(await checkRateLimit('telegram-sample-' + userId, 3, 60)).allowed ||
    !(await checkRateLimit('telegram-samples', 30, 60)).allowed
  ) {
    return new NextResponse(null, { status: 429 });
  }

  const scenario = resolveScenario(parsed.data.scenario, parsed.data.event);
  const sample = await prepareSample(
    {
      scenario,
      style: normalizeTelegramStyle(parsed.data.style),
      progressScale: parsed.data.progressScale,
      showMedia: parsed.data.showMedia,
      showDescription: parsed.data.showDescription,
    },
    env.APP_BASE_URL,
    true,
  );
  const format = await deliverTelegramMessage({ ...sample, chatId });
  return NextResponse.json({ format }, { status: format === 'failed' ? 502 : 200 });
}

export async function GET(request: NextRequest) {
  if (!(await requireCurrentUserId(request))) return new NextResponse(null, { status: 401 });
  const params = request.nextUrl.searchParams;
  const parsed = postOptionsSchema.safeParse({
    scenario: params.get('scenario') ?? undefined,
    event: params.get('event') ?? undefined,
    style: params.get('style') ?? 'cinematic',
    progressScale: params.get('progressScale') ?? 'auto',
    showMedia: params.get('showMedia') !== 'false',
    showDescription: params.get('showDescription') !== 'false',
  });
  if (!parsed.success) return new NextResponse(null, { status: 400 });

  const scenario = resolveScenario(parsed.data.scenario, parsed.data.event);
  const backdrop =
    parsed.data.showMedia && scenario !== 'error' ? await resolveDemoBackdrop() : null;

  const styles: TelegramCanonicalStyle[] = ['cinematic', 'editorial', 'dense'];
  const variants = Object.fromEntries(
    await Promise.all(
      styles.map(async (style) => {
        const delivery = await buildSample(
          {
            scenario,
            style,
            progressScale: parsed.data.progressScale,
            showMedia: parsed.data.showMedia,
            showDescription: parsed.data.showDescription,
          },
          env.APP_BASE_URL,
          backdrop,
          false,
        );
        return [style, delivery.payload] as const;
      }),
    ),
  ) as Record<TelegramCanonicalStyle, ReturnType<typeof buildSample> extends Promise<infer T> ? T extends { payload: infer P } ? P : never : never>;

  const activeStyle = normalizeTelegramStyle(parsed.data.style);
  const activePayload = variants[activeStyle];

  return NextResponse.json(
    {
      activeStyle,
      payload: activePayload,
      variants,
    },
    { headers: { 'Cache-Control': 'private, max-age=300' } },
  );
}
