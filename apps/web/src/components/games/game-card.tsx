'use client';

import Image from 'next/image';
import { Gamepad2, Heart, Star } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { GameStatusButton } from '@/components/games/game-status-button';
import { localizeGameGenre } from '@/lib/games/dictionaries';
import type { CommunityRating, GameLibraryStatus } from '@/lib/games/types';
import { cn } from '@/lib/utils';

export type GameCardItem = {
  igdbId: number;
  title: string;
  coverUrl: string | null;
  releaseYear: number | null;
  genres: string[];
  igdbRating: number | null;
  status: GameLibraryStatus | null;
  platformName?: string | null;
  favorite?: boolean;
  community?: CommunityRating | null;
  personalRating?: number | null;
};

type GameCardProps = {
  game: GameCardItem;
  busy?: boolean;
  onOpen: () => void;
  onSelectStatus: (status: GameLibraryStatus) => void;
  onRemove?: () => void;
};

export function GameCard({ game, busy, onOpen, onSelectStatus, onRemove }: GameCardProps) {
  const t = useTranslations('Games');
  const locale = useLocale();
  const primaryGenre = game.genres[0] ? localizeGameGenre(game.genres[0], locale) : null;
  const subtitleParts = [
    game.platformName || primaryGenre,
    game.releaseYear ? String(game.releaseYear) : null,
    game.personalRating ? t('myRatingShort', { rating: game.personalRating }) : null,
  ].filter(Boolean);

  return (
    <article
      className={cn(
        'group flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-panel)] border border-border bg-card transition-all duration-200 hover:border-[var(--iris)]/60 hover:shadow-[0_12px_28px_rgba(4,4,10,0.32)]'
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        title={game.title}
        className="relative aspect-[3/4] w-full overflow-hidden bg-muted text-left focus-visible:outline-offset-[-4px]"
      >
        {game.coverUrl ? (
          <Image
            src={game.coverUrl}
            alt={game.title}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 17vw"
            className="object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-muted/60 text-muted-foreground">
            <Gamepad2 className="h-10 w-10 opacity-40" aria-hidden />
          </div>
        )}

        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/25"
        />

        {game.favorite && (
          <span className="absolute right-2 top-2 rounded bg-black/80 p-1.5 text-rose-400" title={t('favorite')}>
            <Heart className="size-4 fill-current" aria-label={t('favorite')} />
          </span>
        )}
        {game.community && (
          <span className="absolute bottom-2 left-2 rounded bg-black/80 px-2 py-1 text-xs font-bold text-white" title={t('votes', { count: game.community.count })}>
            AniSync {game.community.average.toFixed(1)}/10
          </span>
        )}
        {game.igdbRating != null && game.igdbRating > 0 ? (
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-[var(--radius-label)] border border-white/15 bg-[#0e101d]/85 px-2 py-0.5 text-xs font-extrabold text-amber-300 backdrop-blur-md">
            <Star className="h-3 w-3 fill-current" aria-hidden />
            IGDB {game.igdbRating}
          </span>
        ) : null}
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-3">
        <button
          type="button"
          onClick={onOpen}
          title={game.title}
          className="min-w-0 text-left"
        >
          <h3 className="line-clamp-2 text-sm font-extrabold leading-snug text-foreground transition-colors group-hover:text-[var(--iris)]">
            {game.title}
          </h3>
          {subtitleParts.length > 0 ? (
            <p className="mt-1 truncate text-xs font-medium text-muted-foreground">
              {subtitleParts.join(' · ')}
            </p>
          ) : null}
        </button>

        <div className="mt-auto pt-0.5">
          <GameStatusButton
            status={game.status}
            gameTitle={game.title}
            disabled={busy}
            onSelectStatus={onSelectStatus}
            onRemove={onRemove}
          />
        </div>
      </div>
    </article>
  );
}
