import { studioPatterns } from '@/lib/torrents/watcher/studios';
import { extractEpisodeInfo, extractSeasonFromTitle } from '@/lib/torrents/watcher/parsers';

export type TelegramTorrentEventType = 'new' | 'new_episode' | 'new_season' | 'update' | 'error';

export function episodeInfo(raw: string) {
  const title = raw.replace(/[–—]/g, '-').replace(/([SС]\d+)\s*[ЕE](?=\d)/gi, '$1E');
  const season = extractSeasonFromTitle(title) ?? extractSeasonFromTitle(title.replace(/сезон\s*:/gi, 'сезон '));
  const episode = extractEpisodeInfo(title.replace(/(\d{1,2})\s*сезон\s*:\s*(\d{1,3})\s*-/i, 'S$1E$2-'));
  const range = /(?:[sс]\d+\s*e|\d+x|серии\s*|episodes?\s*|сезон\s*:\s*|\[|[(])0*(\d{1,3})\s*-\s*e?0*(\d{1,3})(?!\d)/i.exec(title);
  const end = episode?.current;
  const start = range && Number(range[2]) === end ? Number(range[1]) : end;
  const label = [
    season ? 'Сезон ' + season : '',
    end && start ? (start < end ? 'Серии ' + start + '–' + end : 'Серия ' + end) : '',
  ].filter(Boolean).join(' · ');
  return { season, start, end, total: episode?.total, label };
}

export function classifyRelease(title: string, previousTitle?: string | null, previousEpisode?: number | null): TelegramTorrentEventType {
  const { season, start, end } = episodeInfo(title);
  const previous = extractSeasonFromTitle(previousTitle);
  if (season && season > 1 && (previous ? season > previous : start === 1)) return 'new_season';
  if (end && end !== previousEpisode) return 'new_episode';
  return previousTitle ? 'update' : 'new';
}

export function releaseTracks(title: string) {
  const names = { DUB: 'Дубляж', MVO: 'Многоголосый', DVO: 'Двухголосый', AVO: 'Авторский перевод', VO: 'Одноголосый' };
  const tracks: string[] = [];
  const short: string[] = [];
  for (const hit of title.matchAll(/(?:^|[^a-z0-9])(?:(\d{1,2})\s*[xх×]\s*)?(DUB|MVO|DVO|AVO|VO)\b(?:\s*\(([^()]{1,160})\))?/gi)) {
    const kind = hit[2].toUpperCase() as keyof typeof names;
    const studios = hit[3]?.trim();
    const count = Number(hit[1]) || studios?.split(/[,;]/).length || 1;
    short.push((count > 1 ? count + '× ' : '') + kind);
    tracks.push([names[kind], studios || (count > 1 ? '×' + count : '')].filter(Boolean).join(' · '));
  }
  const listed = tracks.join(' ').toLowerCase();
  const extra = new Set<string>();
  for (const pattern of studioPatterns) {
    const name = pattern.exec(title)?.[0];
    if (name && !listed.includes(name.toLowerCase())) extra.add(name);
  }
  if (extra.size) tracks.push('Студии · ' + [...extra].join(', '));
  const sub = /\b(?:subs?|subtitles?)\b|субтитр/i.test(title);
  if (sub) tracks.push('Субтитры');
  const languages = [/\b(?:ru|rus|russian)\b/i.test(title) && 'RU', /\b(?:en|eng|english)\b/i.test(title) && 'EN', sub && 'SUB'].filter(Boolean).join(' + ');
  return { tracks, languages, short: [...short, sub && 'SUB'].filter(Boolean).join(' · ') };
}

export function releaseQuality(title: string, quality?: string | null) {
  const raw = title + ' ' + (quality || '');
  const resolution = raw.match(/\b(?:2160|1080|720|576|480)[pi]\b/i)?.[0];
  const source = raw.match(/\b(?:web[ .-]?(?:dl|rip)|blu[ .-]?ray|bdrip|hdtv|remux)\b/i)?.[0];
  const format = source?.toUpperCase().replace(/^WEB[ .-]?DL$/, 'WEB-DL');
  return [resolution, format].filter(Boolean).join(' ') || quality?.slice(0, 60) || '';
}
