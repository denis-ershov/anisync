export interface CalendarDayCell {
  day: number;
  inMonth: boolean;
  /** 0 = ПН, 6 = ВС */
  dow: number;
}

export type GameReleasesViewMode =
  | 'mosaic'
  | 'bento'
  | 'weeks'
  | 'frames'
  | 'portraits'
  | 'list';

export const GAME_RELEASES_VIEW_MODES: readonly GameReleasesViewMode[] = [
  'mosaic',
  'bento',
  'weeks',
  'frames',
  'portraits',
  'list',
] as const;

export function parseMonthParam(
  raw: string | null | undefined,
  now: Date = new Date()
): { year: number; month: number; key: string } {
  if (raw && /^\d{4}-\d{2}$/.test(raw)) {
    const [yStr, mStr] = raw.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    if (year >= 1980 && year <= 2035 && month >= 1 && month <= 12) {
      return { year, month, key: `${year}-${String(month).padStart(2, '0')}` };
    }
  }
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return { year, month, key: `${year}-${String(month).padStart(2, '0')}` };
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const { year, month } = parseMonthParam(monthKey);
  const d = new Date(Date.UTC(year, month - 1 + delta, 1));
  const nextYear = d.getUTCFullYear();
  const nextMonth = d.getUTCMonth() + 1;
  const clampedYear = Math.max(1980, Math.min(2035, nextYear));
  return `${clampedYear}-${String(nextMonth).padStart(2, '0')}`;
}

export function buildMonthCalendarMatrix(
  year: number,
  month: number
): { weeks: CalendarDayCell[][]; daysInMonth: number } {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const prevDays = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  const startDow = (first.getUTCDay() + 6) % 7; // ПН = 0 .. ВС = 6

  const cells: CalendarDayCell[] = [];
  for (let i = startDow - 1; i >= 0; i--) {
    cells.push({ day: prevDays - i, inMonth: false, dow: cells.length % 7 });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, inMonth: true, dow: cells.length % 7 });
  }
  while (cells.length % 7 !== 0) {
    cells.push({
      day: cells.length - startDow - daysInMonth + 1,
      inMonth: false,
      dow: cells.length % 7,
    });
  }

  const weeks: CalendarDayCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return { weeks, daysInMonth };
}

export type PlatformBadgeTone = 'pc' | 'ps' | 'xbox' | 'nintendo' | 'other';

export function shortPlatformBadge(name: string): { label: string; tone: PlatformBadgeTone } {
  const lower = name.toLowerCase();
  if (lower === 'pc' || lower.includes('windows') || lower === 'win') {
    return { label: 'PC', tone: 'pc' };
  }
  if (lower.includes('ps5') || lower.includes('playstation 5')) {
    return { label: 'PS5', tone: 'ps' };
  }
  if (lower.includes('ps4') || lower.includes('playstation 4')) {
    return { label: 'PS4', tone: 'ps' };
  }
  if (lower.includes('series') || lower === 'xsx') {
    return { label: 'XSX', tone: 'xbox' };
  }
  if (lower.includes('xbox one') || lower === 'xb1') {
    return { label: 'XB1', tone: 'xbox' };
  }
  if (lower.includes('switch 2') || lower === 'ns2') {
    return { label: 'NS2', tone: 'nintendo' };
  }
  if (lower.includes('switch') || lower === 'ns') {
    return { label: 'NS', tone: 'nintendo' };
  }
  if (lower.includes('mac')) {
    return { label: 'Mac', tone: 'other' };
  }
  if (lower.includes('linux')) {
    return { label: 'Linux', tone: 'other' };
  }
  if (lower.includes('ios')) {
    return { label: 'iOS', tone: 'other' };
  }
  if (lower.includes('android')) {
    return { label: 'Android', tone: 'other' };
  }
  return { label: name.slice(0, 8), tone: 'other' };
}

export function dedupeShortPlatformBadges(
  platforms: Array<{ name: string }>,
  limit = 5
): Array<{ label: string; tone: PlatformBadgeTone }> {
  const seen = new Set<string>();
  const out: Array<{ label: string; tone: PlatformBadgeTone }> = [];
  for (const p of platforms) {
    const badge = shortPlatformBadge(p.name);
    if (seen.has(badge.label)) continue;
    seen.add(badge.label);
    out.push(badge);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Динамические ширины 7 колонок (ПН–ВС) для режима «Мозаичный календарь» (Вариант 01).
 */
export function computeMosaicColumnTracks(
  weeks: CalendarDayCell[][],
  countByDay: Map<number, number>
): { colMax: number[]; templateColumns: string } {
  const colMax = [0, 0, 0, 0, 0, 0, 0];
  for (const wk of weeks) {
    wk.forEach((cell, idx) => {
      if (!cell.inMonth) return;
      const cnt = countByDay.get(cell.day) ?? 0;
      if (cnt > colMax[idx]) colMax[idx] = cnt;
    });
  }

  const trackFor = (c: number) => {
    if (c === 0) return 'minmax(34px, 0.28fr)';
    if (c === 1) return 'minmax(130px, 1.08fr)';
    if (c === 2) return 'minmax(210px, 1.8fr)';
    if (c <= 4) return 'minmax(290px, 2.45fr)';
    return 'minmax(420px, 3.4fr)';
  };

  return {
    colMax,
    templateColumns: colMax.map(trackFor).join(' '),
  };
}

/**
 * Независимые пропорции колонок одной недели для режима «Бенто-недели» (Вариант 02).
 */
export function computeBentoWeekTracks(
  week: CalendarDayCell[],
  countByDay: Map<number, number>
): string {
  return week
    .map((cell) => {
      const cnt = cell.inMonth ? (countByDay.get(cell.day) ?? 0) : 0;
      if (cnt === 0) return '34px';
      if (cnt === 1) return 'minmax(0, 1fr)';
      if (cnt === 2) return 'minmax(0, 1.75fr)';
      return 'minmax(0, 2.25fr)';
    })
    .join(' ');
}
