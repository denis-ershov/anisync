import { studioPatterns } from '@/lib/torrents/watcher/studios';
import { extractEpisodeInfo, extractSeasonFromTitle } from '@/lib/torrents/watcher/parsers';
import type { NormalizedAudioTrack, TelegramTorrentEventType } from './types';

export type { TelegramTorrentEventType } from './types';

export function episodeInfo(raw: string) {
  const title = raw.replace(/[–—]/g, '-').replace(/([SС]\d+)\s*[ЕE](?=\d)/gi, '$1E');
  const season =
    extractSeasonFromTitle(title) ??
    extractSeasonFromTitle(title.replace(/сезон\s*:/gi, 'сезон '));
  const episode = extractEpisodeInfo(
    title.replace(/(\d{1,2})\s*сезон\s*:\s*(\d{1,3})\s*-/i, 'S$1E$2-'),
  );
  const range =
    /(?:[sс]\d+\s*e|\d+x|(?<![a-zа-я0-9])e\s*|серии\s*|episodes?\s*|сезон\s*:\s*|\[|[(])0*(\d{1,3})\s*-\s*e?0*(\d{1,3})(?!\d)/i.exec(
      title,
    );
  const end = episode?.current;
  const start = range && Number(range[2]) === end ? Number(range[1]) : end;
  const label = [
    season ? 'Сезон ' + season : '',
    end && start ? (start < end ? 'Серии ' + start + '–' + end : 'Серия ' + end) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return { season, start, end, total: episode?.total, label };
}

export function classifyRelease(
  title: string,
  previousTitle?: string | null,
  previousEpisode?: number | null,
): TelegramTorrentEventType {
  const { season, start, end } = episodeInfo(title);
  const previous = extractSeasonFromTitle(previousTitle);
  if (season && season > 1 && (previous ? season > previous : start === 1)) return 'new_season';
  if (end && end !== previousEpisode) return 'new_episode';
  return previousTitle ? 'update' : 'new';
}

export function pluralizeTracksRu(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return 'дорожек';
  if (mod10 === 1) return 'дорожка';
  if (mod10 >= 2 && mod10 <= 4) return 'дорожки';
  return 'дорожек';
}

export function releaseTracks(title: string) {
  const names = {
    DUB: 'Дубляж',
    MVO: 'MVO',
    DVO: 'DVO',
    AVO: 'AVO',
    VO: 'VO',
  } as const;
  const longNames = {
    DUB: 'Дубляж',
    MVO: 'Многоголосый',
    DVO: 'Двухголосый',
    AVO: 'Авторский перевод',
    VO: 'Одноголосый',
  } as const;

  const tracks: string[] = [];
  const structured: NormalizedAudioTrack[] = [];
  const short: string[] = [];
  let trackCount = 0;

  for (const hit of title.matchAll(
    /(?:^|[^a-z0-9])(?:(\d{1,2})\s*[xх×]\s*)?(DUB|MVO|DVO|AVO|VO)\b(?:\s*\(([^()]{1,160})\))?/gi,
  )) {
    const kind = hit[2].toUpperCase() as keyof typeof names;
    const studios = hit[3]?.trim();
    const count = Number(hit[1]) || studios?.split(/[,;]/).filter(Boolean).length || 1;
    trackCount += count;
    short.push((count > 1 ? count + '× ' : '') + kind);
    tracks.push(
      [longNames[kind], studios || (count > 1 ? '×' + count : '')].filter(Boolean).join(' · '),
    );
    structured.push({
      label: names[kind],
      value: studios || `${count} ${pluralizeTracksRu(count)}`,
    });
  }

  const listed = tracks.join(' ').toLowerCase();
  const extra = new Set<string>();
  for (const pattern of studioPatterns) {
    const name = pattern.exec(title)?.[0];
    if (name && !listed.includes(name.toLowerCase())) extra.add(name);
  }
  if (extra.size) {
    const studioList = [...extra].join(', ');
    tracks.push('Студии · ' + studioList);
    structured.push({ label: 'Студии', value: studioList });
    if (trackCount === 0) trackCount = extra.size;
  }

  const sub = /\b(?:subs?|subtitles?)\b|субтитр/i.test(title);
  if (sub) tracks.push('Субтитры');

  const languages = [
    /\b(?:ru|rus|russian)\b/i.test(title) && 'RU',
    /\b(?:en|eng|english)\b/i.test(title) && 'EN',
    sub && 'SUB',
  ]
    .filter(Boolean)
    .join(' + ');

  return {
    tracks,
    structured,
    hasSubtitles: sub,
    languages,
    trackCount,
    short: [...short, sub && 'SUB'].filter(Boolean).join(' · '),
  };
}

export function releaseQuality(title: string, quality?: string | null) {
  const raw = title + ' ' + (quality || '');
  const resolution = raw.match(/\b(?:2160|1080|720|576|480)[pi]\b/i)?.[0];
  const source = raw.match(/\b(?:web[ .-]?(?:dl|rip)|blu[ .-]?ray|bdrip|hdtv|remux)\b/i)?.[0];
  const format = source
    ?.toUpperCase()
    .replace(/^WEB[ .-]?DL$/, 'WEB-DL')
    .replace(/^WEB[ .-]?RIP$/, 'WEBRip')
    .replace(/^BLU[ .-]?RAY$/, 'Blu-Ray');
  return [resolution, format].filter(Boolean).join(' ') || quality?.slice(0, 60) || '';
}
