import type { GameLibraryStatus } from '@/lib/games/types';

export type ProfileCollectionStatusFilter =
  | 'all'
  | 'watching'
  | 'planned'
  | 'completed'
  | 'on_hold'
  | 'dropped';

const WEEK_RELEASE_STATUSES = new Set<GameLibraryStatus>(['plan', 'playing', 'on_hold']);

/**
 * Возвращает смещение дня (0..6) относительно `today` (начало локального дня),
 * если дата выхода игры `YYYY-MM-DD` попадает в ближайшие 7 дней.
 */
export function getGameWeekDayOffset(
  firstReleaseDate: string | null | undefined,
  today: Date
): number | null {
  if (!firstReleaseDate) return null;
  const match = firstReleaseDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(target.getTime())) return null;

  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diffDays = Math.round((target.getTime() - startToday.getTime()) / (24 * 60 * 60 * 1000));
  return diffDays >= 0 && diffDays <= 6 ? diffDays : null;
}

/** Проверяет, должна ли игра с указанным статусом попадать в расписание выходящих на неделе релизов. */
export function isGameEligibleForWeekRelease(status: GameLibraryStatus): boolean {
  return WEEK_RELEASE_STATUSES.has(status);
}

/** Маппинг статуса игры в единый статус фильтра коллекции профиля. */
export function mapGameStatusToProfileFilter(
  status: GameLibraryStatus
): Exclude<ProfileCollectionStatusFilter, 'all'> {
  if (status === 'playing') return 'watching';
  if (status === 'plan') return 'planned';
  if (status === 'completed') return 'completed';
  if (status === 'on_hold') return 'on_hold';
  return 'dropped';
}
