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
} from '@/lib/integrations/telegram/rich-message';

import { deliverTelegramMessage } from '@/lib/integrations/telegram/bot';
import { sampleMessage } from '@/lib/integrations/telegram/layout';
import { classifyRelease, episodeInfo, releaseTracks } from '@/lib/integrations/telegram/episode';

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

test('buildTorrentRichMessagePayload produces structured Rich Message blocks with safe signed download CTA', () => {
  const payload = buildTorrentRichMessagePayload({
    title: 'Ноктюрн',
    originalTitle: 'Nocturne',
    releaseTitle: 'Nocturne.S01.1080p.WEB-DL.RUS',
    imdbId: 'tt26598805',
    year: '2026',
    genre: 'криминал, драма',
    rating: 7.5,
    plot: 'Детектив расследует дело.',
    quality: '1080p WEB-DL',
    audioSummary: '2× DUB · MVO',
    episodeLabel: 'Сезон 1 · Серии 1–8',
    sizeBytes: 34 * 1024 ** 3,
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/backdrop.jpg',
    changeType: 'new_episode',
    style: 'premium',
    appBaseUrl: 'https://anisync.ru',
    links: {
      downloadUrl: 'http://prowlarr:9696/1/download?apikey=SECRET',
      infoUrl: 'https://rutracker.org/forum/viewtopic.php?t=123',
    },
  });

  assert.equal(payload.rich_message.blocks[0].type, 'photo');
  assert.ok(payload.rich_message.blocks.some((b) => b.type === 'heading' && b.text === 'Ноктюрн'));
  assert.ok(payload.rich_message.blocks.some((b) => b.type === 'table'));
  assert.ok(payload.rich_message.blocks.some((b) => b.type === 'details'));

  const cta = payload.reply_markup?.inline_keyboard[0]?.[0];
  assert.equal(cta?.style, 'success');
  assert.ok(cta?.url?.startsWith('https://anisync.ru/api/torrents/dl/'));
  assert.ok(!cta?.url?.includes('SECRET'));
});

test('formatStyledTorrentFallbackHtml respects compact/standard/premium styles and showDescription', () => {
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

  const compact = formatStyledTorrentFallbackHtml({ ...base, style: 'compact', showDescription: false });
  assert.ok(!compact.includes('История девочки Прю'));
  assert.ok(compact.includes('Ведьмин лес'));

  const premium = formatStyledTorrentFallbackHtml({ ...base, style: 'premium', showDescription: true });
  assert.ok(premium.includes('NIGHTWATCHER'));
  assert.ok(premium.includes('<blockquote expandable>'));
  assert.ok(premium.includes('История девочки Прю'));
});

test('Разбор серий, сезонов и реальных дорожек релиза', () => {
  const title = 'Ноктюрн S1E1-8 2 x DUB, MVO (HDrezka Studio, TVShows, LostFilm), DVO (Kubik), Sub WEBDL 1080p RUSSIAN';
  assert.equal(episodeInfo('2 сезон: 1-10 серии').label, 'Сезон 2 · Серии 1–10');
  assert.equal(episodeInfo(title).label, 'Сезон 1 · Серии 1–8');
  assert.equal(episodeInfo('02x01-04 из 10').label, 'Сезон 2 · Серии 1–4');
  assert.equal(classifyRelease('С02Е01'), 'new_season');
  assert.equal(classifyRelease('S02E04', 'S02E03', 3), 'new_episode');
  assert.equal(classifyRelease('S02E04', 'S02E04', 4), 'update');
  assert.equal(classifyRelease('Movie.2026.1080p'), 'new');
  assert.deepEqual(releaseTracks(title).tracks, ['Дубляж · ×2', 'Многоголосый · HDrezka Studio, TVShows, LostFilm', 'Двухголосый · Kubik', 'Субтитры']);
});

test('Каждый стиль и событие соответствуют полям блоков Telegram', () => {
  for (const style of ['standard', 'premium', 'compact'] as const) {
    for (const event of ['new', 'new_episode', 'new_season', 'update', 'error'] as const) {
      const input = sampleMessage(event, style, true, true, 'https://example.org/image.jpg');
      input.appBaseUrl = 'https://example.org';
      const { rich_message: { blocks } } = buildTorrentRichMessagePayload(input);
      assert.ok(blocks.some(b => b.type === 'heading' && b.size >= 1 && b.size <= 6 && b.text === (style === 'compact' ? 'Ноктюрн (2026) ⭐ 7.5' : 'Ноктюрн')));
      assert.equal(blocks.some(b => b.type === 'photo'), style !== 'compact' && event !== 'error');
      assert.equal(blocks.some(b => b.type === 'table'), style === 'premium' && event !== 'error');
      for (const b of blocks) {
        switch (b.type) {
          case 'photo': assert.deepEqual(b.photo, { type: 'photo', media: input.backdropUrl }); break;
          case 'table':
            assert.equal(b.cells.length, 2);
            assert.ok(b.cells[0].every(c => c.is_header === true && c.text));
            assert.deepEqual(b.cells[1].map(c => c.text), ['1080p WEB-DL', event === 'new_season' ? '4.3 ГБ' : '34 ГБ', 'RU + SUB']);
            break;
          case 'details': assert.ok(b.summary && b.blocks[0].type === 'paragraph' && b.blocks[0].text); break;
          case 'heading': case 'paragraph': assert.ok(b.text); break;
          default: assert.fail('Неизвестный тип блока');
        }
      }
      const hidden = { ...input, showMedia: false, showDescription: false };
      const hiddenPayload = JSON.stringify(buildTorrentRichMessagePayload(hidden));
      assert.ok(!hiddenPayload.includes('Детектив') && !hiddenPayload.includes('image.jpg'));
      assert.ok(!formatStyledTorrentFallbackHtml(hidden).includes('Детектив'));
    }
  }
});

test('Доставка сохраняет кнопки при отказе Rich API и не повторяет запрос после таймаута или 429', async t => {
  const saved = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = 'local-test';
  t.after(() => {
    if (saved === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = saved;
  });
  const calls: string[] = [];
  let status = 200;
  const sample = sampleMessage('new_episode', 'standard', true, true, 'https://example.org/image.jpg');
  sample.appBaseUrl = 'https://example.org';
  sample.links = { downloadUrl: 'https://example.org/file', infoUrl: 'https://example.org/?apikey=private' };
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
  const send = () => deliverTelegramMessage({ payload, chatId: '123', fallbackText: formatStyledTorrentFallbackHtml(sample), fallbackPhotoUrl: sample.backdropUrl });
  assert.equal(await send(), 'rich');
  status = 400;
  assert.equal(await send(), 'html');
  status = 429;
  assert.equal(await send(), 'failed');
  status = 0;
  assert.equal(await send(), 'failed');
  assert.deepEqual(calls, ['sendRichMessage', 'sendRichMessage', 'sendPhoto', 'sendRichMessage', 'sendRichMessage']);
});

test('Токен скрывает адрес даже после декодирования и меняется при повторной генерации', () => {
  const url = 'https://example.org/?apikey=demo';
  const token = signDownloadToken(url);
  assert.notEqual(token, signDownloadToken(url));
  assert.equal(verifyDownloadToken(token), url);
  assert.ok(!Buffer.from(token.split('.')[1], 'base64url').includes('apikey'));
});

test('Прокси скачивания принимает ссылки Prowlarr и отклоняет посторонние адреса до обращения к сети', async t => {
  const { GET } = await import('@/app/api/torrents/dl/[token]/route');
  const { NextRequest } = await import('next/server');
  const old = process.env.PROWLARR_URL;
  process.env.PROWLARR_URL = 'https://indexer.example';
  t.after(() => {
    if (old === undefined) delete process.env.PROWLARR_URL;
    else process.env.PROWLARR_URL = old;
  });
  const network = t.mock.method(globalThis, 'fetch', async () => new Response('d4:infodee'));
  const load = (url: string) => GET(new NextRequest('https://example.org'), {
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
