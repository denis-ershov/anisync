import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSignedDownloadUrl,
  signDownloadToken,
  verifyDownloadToken,
} from '@/lib/integrations/telegram/download-token';
import {
  buildTorrentRichMessagePayload,
  formatStyledTorrentFallbackHtml,
  renderRichTextPlain,
} from '@/lib/integrations/telegram/rich-message';
import { deliverTelegramMessage } from '@/lib/integrations/telegram/bot';
import {
  TELEGRAM_SAMPLE_SCENARIOS,
  messageLayout,
  normalizeTelegramStyle,
  sampleMessage,
  sampleScenarioMessage,
  type TelegramCanonicalStyle,
  type TelegramProgressScale,
} from '@/lib/integrations/telegram/layout';
import { renderProgressScaleBar } from '@/lib/integrations/telegram/blocks/progress';
import { classifyRelease, episodeInfo, releaseTracks } from '@/lib/integrations/telegram/episode';
import { buildSample, prepareMessage } from '@/lib/integrations/telegram/prepare';

test('signDownloadToken and verifyDownloadToken protect Prowlarr URLs and enforce expiration', () => {
  const prowlarrUrl = 'http://prowlarr:9696/1/download?apikey=SUPER_SECRET_KEY&link=abc';
  const now = 1_700_000_000_000;
  const token = signDownloadToken(prowlarrUrl, 3600, now);

  assert.ok(!token.includes('SUPER_SECRET_KEY'));
  assert.equal(verifyDownloadToken(token, now + 1000), prowlarrUrl);
  assert.equal(verifyDownloadToken(token, now + 3601 * 1000), null);
  assert.equal(verifyDownloadToken(`${token}tampered`, now + 1000), null);

  const publicUrl = buildSignedDownloadUrl('https://anisync.ru', prowlarrUrl);
  assert.ok(publicUrl.startsWith('https://anisync.ru/api/torrents/dl/'));
  assert.ok(!publicUrl.includes('SUPER_SECRET_KEY'));
});

test('normalizeTelegramStyle maps legacy and canonical styles accurately', () => {
  assert.equal(normalizeTelegramStyle('cinematic'), 'cinematic');
  assert.equal(normalizeTelegramStyle('premium'), 'cinematic');
  assert.equal(normalizeTelegramStyle('editorial'), 'editorial');
  assert.equal(normalizeTelegramStyle('standard'), 'editorial');
  assert.equal(normalizeTelegramStyle('dense'), 'dense');
  assert.equal(normalizeTelegramStyle('compact'), 'dense');
  assert.equal(normalizeTelegramStyle(undefined), 'cinematic');
});

test('buildTorrentRichMessagePayload builds native Bot API 10.5 blocks with signed download CTA', () => {
  const payload = buildTorrentRichMessagePayload({
    title: 'Ноктюрн',
    originalTitle: 'Nocturne',
    releaseTitle: 'Nocturne.S01E01-08.1080p.WEB-DL.RUS.2xDUB.MVO(LostFilm).Sub',
    imdbId: 'tt26598805',
    year: '2026',
    genre: 'криминал, драма',
    rating: 7.5,
    plot: 'Детектив расследует дело.',
    quality: '1080p WEB-DL',
    sizeBytes: 34 * 1024 ** 3,
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
    changeType: 'new_episode',
    style: 'cinematic',
    seasonNumber: 1,
    seasonTotal: 8,
    airedEpisodes: 8,
    appBaseUrl: 'https://anisync.ru',
    links: {
      downloadUrl: 'http://prowlarr:9696/1/download?apikey=SECRET',
      infoUrl: 'https://rutracker.org/forum/viewtopic.php?t=123',
    },
  });

  const blocks = payload.rich_message.blocks;
  assert.equal(blocks[0].type, 'photo');
  assert.ok(blocks[0].type === 'photo' && blocks[0].caption);
  assert.ok(
    blocks.some(
      (b) => b.type === 'heading' && b.size === 1 && renderRichTextPlain(b.text) === 'Ноктюрн',
    ),
  );
  assert.ok(blocks.some((b) => b.type === 'footer'));
  assert.ok(blocks.some((b) => b.type === 'table' && b.is_compact === true));
  assert.ok(blocks.some((b) => b.type === 'details'));

  const cta = payload.reply_markup?.inline_keyboard[0]?.[0];
  assert.equal(cta?.style, 'success');
  assert.ok(cta?.url?.startsWith('https://anisync.ru/api/torrents/dl/'));
  assert.ok(!cta?.url?.includes('SECRET'));
});

test('formatStyledTorrentFallbackHtml respects styles and showDescription', () => {
  const base = {
    title: 'Ведьмин лес',
    originalTitle: 'Wildwood',
    releaseTitle: 'Wildwood.2026.1080p.WEB-DL',
    imdbId: 'tt1234567',
    year: '2026',
    genre: 'фэнтези',
    rating: 8.3,
    plot: 'История девочки Прю.',
    quality: '1080p',
    sizeBytes: 9.6 * 1024 ** 3,
  };

  const denseHidden = formatStyledTorrentFallbackHtml({
    ...base,
    style: 'dense',
    showDescription: false,
  });
  assert.ok(!denseHidden.includes('История девочки Прю'));
  assert.ok(denseHidden.includes('Ведьмин лес'));

  const cinematic = formatStyledTorrentFallbackHtml({
    ...base,
    style: 'cinematic',
    showDescription: true,
  });
  assert.ok(cinematic.includes('NIGHTWATCHER'));
  assert.ok(cinematic.includes('<blockquote expandable>'));
  assert.ok(cinematic.includes('История девочки Прю'));
});

test('Разбор серий, сезонов и структурированных дорожек релиза', () => {
  const title =
    'Ноктюрн S1E1-8 2 x DUB, MVO (HDrezka Studio, TVShows, LostFilm), DVO (Kubik), Sub WEBDL 1080p RUSSIAN';
  assert.equal(episodeInfo('2 сезон: 1-10 серии').label, 'Сезон 2 · Серии 1–10');
  assert.equal(episodeInfo(title).label, 'Сезон 1 · Серии 1–8');
  assert.equal(episodeInfo('02x01-04 из 10').label, 'Сезон 2 · Серии 1–4');
  assert.equal(classifyRelease('С02Е01'), 'new_season');
  assert.equal(classifyRelease('S02E04', 'S02E03', 3), 'new_episode');
  assert.equal(classifyRelease('S02E04', 'S02E04', 4), 'update');
  assert.equal(classifyRelease('Movie.2026.1080p'), 'new');

  const parsed = releaseTracks(title);
  assert.deepEqual(parsed.tracks, [
    'Дубляж · ×2',
    'Многоголосый · HDrezka Studio, TVShows, LostFilm',
    'Двухголосый · Kubik',
    'Субтитры',
  ]);
  assert.equal(parsed.trackCount, 6);
  assert.equal(parsed.hasSubtitles, true);
  assert.equal(parsed.structured[0]?.label, 'Дубляж');
  assert.equal(parsed.structured[0]?.value, '2 дорожки');
});

test('Все 3 нативных варианта и все 11 сценариев из демо формируют валидные Bot API 10.5 блоки', () => {
  const styles: TelegramCanonicalStyle[] = ['cinematic', 'editorial', 'dense'];
  const scales: TelegramProgressScale[] = ['auto', 'color', 'mono', 'line', 'numbers'];

  for (const style of styles) {
    for (const scenario of TELEGRAM_SAMPLE_SCENARIOS) {
      for (const progressScale of scales) {
        const input = sampleScenarioMessage({
          scenario: scenario.id,
          style,
          progressScale,
          showMedia: true,
          showDescription: true,
          backdropUrl: 'https://image.tmdb.org/t/p/w1280/demo.jpg',
          appBaseUrl: 'https://example.org',
        });
        const payload = buildTorrentRichMessagePayload(input);
        const blocks = payload.rich_message.blocks;

        assert.ok(
          blocks.some(
            (b) =>
              b.type === 'heading' &&
              b.size === (style === 'dense' ? 2 : 1) &&
              renderRichTextPlain(b.text) === 'Ноктюрн',
          ),
        );
        assert.equal(
          blocks.some((b) => b.type === 'photo'),
          scenario.id !== 'error',
        );
        if (style === 'editorial' && scenario.id !== 'error') {
          assert.ok(blocks.some((b) => b.type === 'divider'));
        }
        if (scenario.id === 'error') {
          assert.equal(payload.reply_markup?.inline_keyboard[0]?.[0]?.style, 'danger');
        } else {
          assert.equal(payload.reply_markup?.inline_keyboard[0]?.[0]?.style, 'success');
        }
      }

      // Проверка скрытия обложки и описания
      const hidden = sampleScenarioMessage({
        scenario: scenario.id,
        style,
        showMedia: false,
        showDescription: false,
        backdropUrl: 'https://image.tmdb.org/t/p/w1280/demo.jpg',
        appBaseUrl: 'https://example.org',
      });
      const hiddenJson = JSON.stringify(buildTorrentRichMessagePayload(hidden));
      assert.ok(!hiddenJson.includes('demo.jpg'));
      assert.ok(!hiddenJson.includes('Юрека Уолтера'));
      assert.ok(!formatStyledTorrentFallbackHtml(hidden).includes('Юрека Уолтера'));
    }
  }
});

test('Шкалы прогресса (color, mono, line, numbers) и граничные случаи (120 серий, 1 серия, фильм, нет расписания)', () => {
  assert.equal(renderProgressScaleBar('color', 8, 7, 1, 6), '🟦🟦🟦🟦🟦🟦🟩⬜');
  assert.equal(renderProgressScaleBar('color', 8, 8, 1, 8), '🟦🟦🟦🟦🟦🟦🟦🟦');
  assert.equal(renderProgressScaleBar('color', 8, 5, 5, 5), '🟩🟩🟩🟩🟦⬜⬜⬜');
  assert.equal(renderProgressScaleBar('color', 8, 7, 3, 6), '🟩🟩🟦🟦🟦🟦🟩⬜');
  assert.equal(renderProgressScaleBar('mono', 8, 7, 1, 6), '▰▰▰▰▰▰▱·');
  assert.equal(renderProgressScaleBar('line', 8, 7, 1, 6), '━━━━━━┄·');
  assert.equal(renderProgressScaleBar('numbers', 8, 7, 1, 6), '');
  assert.equal(renderProgressScaleBar('color', 120, 87, 1, 75), '');
  assert.equal(renderProgressScaleBar('color', null, null, 1, 4), '');

  const movie = messageLayout(
    sampleScenarioMessage({ scenario: 'movie', style: 'cinematic' }),
  );
  assert.equal(movie.model.progress, null);
  assert.equal(movie.model.isFilm, true);

  const longSeason = messageLayout(
    sampleScenarioMessage({ scenario: 'long_season', style: 'cinematic', progressScale: 'color' }),
  );
  assert.equal(longSeason.model.progress?.total, 120);
  assert.ok(!JSON.stringify(longSeason.blocks).includes('🟦'));
});

test('prepareMessage и buildSample не используют multipart/JPEG и отправляют чистый JSON', async (t) => {
  const sample = sampleMessage(
    'new_episode',
    'cinematic',
    true,
    true,
    'https://image.tmdb.org/t/p/w1280/demo.jpg',
  );
  sample.appBaseUrl = 'https://example.org';
  sample.links = {
    downloadUrl: 'https://example.org/1/download',
    infoUrl: 'https://example.org/release',
  };

  const delivery = await prepareMessage(sample);
  const firstBlock = delivery.payload.rich_message.blocks[0];
  assert.equal(firstBlock.type, 'photo');
  if (firstBlock.type === 'photo') {
    assert.equal(firstBlock.photo.media, 'https://image.tmdb.org/t/p/w1280/demo.jpg');
  }

  const testDelivery = await buildSample(
    {
      scenario: 'new_episodes',
      style: 'cinematic',
      progressScale: 'color',
      showMedia: true,
      showDescription: true,
    },
    'https://example.org',
    'https://image.tmdb.org/t/p/w1280/demo.jpg',
    true,
  );
  assert.equal(
    testDelivery.payload.reply_markup?.inline_keyboard[0]?.[0]?.text,
    '⬇ Скачать серии · 26 ГБ',
  );
  assert.equal(
    testDelivery.payload.reply_markup?.inline_keyboard[1]?.length,
    2,
  );
  assert.ok(!JSON.stringify(testDelivery.payload.reply_markup).includes('Открыть мониторинг'));

  // Описание не дублируется ни в одном из трёх вариантов
  for (const style of ['cinematic', 'editorial', 'dense'] as const) {
    const payload = buildTorrentRichMessagePayload(
      sampleScenarioMessage({
        scenario: 'new_episodes',
        style,
        showDescription: true,
      }),
    );
    const matches = JSON.stringify(payload).match(/Юрека Уолтера/g) ?? [];
    assert.equal(matches.length, 1, `Description duplicated in style=${style}`);
  }

  const saved = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = 'local-test';
  t.after(() => {
    if (saved === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = saved;
  });

  let capturedBody = '';
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(typeof init.body, 'string');
    capturedBody = String(init.body);
    return Response.json({ ok: true });
  });

  assert.equal(await deliverTelegramMessage({ ...testDelivery, chatId: '123' }), 'rich');
  assert.ok(capturedBody.length > 0);
  assert.ok(!capturedBody.includes('attach://card'));
});

test('Доставка сохраняет кнопки при отказе Rich API и не повторяет запрос после таймаута или 429', async (t) => {
  const saved = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = 'local-test';
  t.after(() => {
    if (saved === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = saved;
  });
  const calls: string[] = [];
  let status = 200;
  const sample = sampleMessage(
    'new_episode',
    'editorial',
    true,
    true,
    'https://example.org/image.jpg',
  );
  sample.appBaseUrl = 'https://example.org';
  sample.links = {
    downloadUrl: 'https://example.org/file',
    infoUrl: 'https://example.org/?apikey=private',
  };
  const payload = buildTorrentRichMessagePayload(sample);
  assert.ok(!JSON.stringify(payload).includes('private'));

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const method = url.split('/').pop()!;
    calls.push(method);
    if (!status) throw new Error('timeout');
    const body = JSON.parse(String(init.body));
    assert.equal(body.reply_markup.inline_keyboard[0][0].style, 'success');
    const code = method === 'sendRichMessage' ? status : 200;
    return Response.json({ ok: code === 200 }, { status: code });
  });

  const send = () =>
    deliverTelegramMessage({
      payload,
      chatId: '123',
      fallbackText: formatStyledTorrentFallbackHtml(sample),
      fallbackPhotoUrl: sample.backdropUrl,
    });
  assert.equal(await send(), 'rich');
  status = 400;
  assert.equal(await send(), 'html');
  status = 429;
  assert.equal(await send(), 'failed');
  status = 0;
  assert.equal(await send(), 'failed');
  assert.deepEqual(calls, [
    'sendRichMessage',
    'sendRichMessage',
    'sendPhoto',
    'sendRichMessage',
    'sendRichMessage',
  ]);
});

test('Токен скрывает адрес даже после декодирования и меняется при повторной генерации', () => {
  const url = 'https://example.org/?apikey=demo';
  const token = signDownloadToken(url);
  assert.notEqual(token, signDownloadToken(url));
  assert.equal(verifyDownloadToken(token), url);
  assert.ok(!Buffer.from(token.split('.')[1], 'base64url').includes('apikey'));
});

test('Прокси скачивания принимает ссылки Prowlarr и отклоняет посторонние адреса до обращения к сети', async (t) => {
  const { GET } = await import('@/app/api/torrents/dl/[token]/route');
  const { NextRequest } = await import('next/server');
  const old = process.env.PROWLARR_URL;
  process.env.PROWLARR_URL = 'https://indexer.example';
  t.after(() => {
    if (old === undefined) delete process.env.PROWLARR_URL;
    else process.env.PROWLARR_URL = old;
  });
  const network = t.mock.method(globalThis, 'fetch', async () => new Response('d4:infodee'));
  const load = (url: string) =>
    GET(new NextRequest('https://example.org'), {
      params: Promise.resolve({ token: signDownloadToken(url) }),
    });
  assert.equal((await load('https://other.example/1/download')).status, 403);
  assert.equal((await load('https://indexer.example/1/other')).status, 403);
  assert.equal(network.mock.callCount(), 0);
  const file = await load('https://indexer.example/1/download?link=demo');
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/x-bittorrent');
  assert.equal(network.mock.callCount(), 1);
});
