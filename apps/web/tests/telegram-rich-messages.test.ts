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

  assert.equal(payload.rich_message.blocks[0].type, 'media');
  assert.ok(payload.rich_message.blocks.some((b) => b.type === 'section_heading' && b.text === 'Ноктюрн'));
  assert.ok(payload.rich_message.blocks.some((b) => b.type === 'table'));
  assert.ok(payload.rich_message.blocks.some((b) => b.type === 'expandable_block_quotation'));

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
