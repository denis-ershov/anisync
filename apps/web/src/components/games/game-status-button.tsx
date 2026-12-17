'use client';

import { useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Pause,
  Play,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { GameLibraryStatus } from '@/lib/games/types';
import { cn } from '@/lib/utils';

type GameStatusButtonProps = {
  status: GameLibraryStatus | null;
  gameTitle?: string;
  disabled?: boolean;
  onSelectStatus: (status: GameLibraryStatus) => void;
  onRemove?: () => void;
  className?: string;
};

const STATUS_STYLE: Record<GameLibraryStatus, string> = {
  playing: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25',
  plan: 'border-[var(--iris)]/40 bg-[var(--iris)]/15 text-[var(--iris)] hover:bg-[var(--iris)]/25',
  completed: 'border-sky-500/35 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25',
  on_hold: 'border-amber-500/35 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25',
  dropped: 'border-rose-500/35 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25',
};

const STATUS_ICON: Record<GameLibraryStatus, typeof Play> = {
  playing: Play,
  plan: Bookmark,
  completed: CheckCircle2,
  on_hold: Pause,
  dropped: XCircle,
};

const STATUS_ORDER: GameLibraryStatus[] = ['plan', 'playing', 'completed', 'on_hold', 'dropped'];

export function GameStatusButton({
  status,
  gameTitle,
  disabled,
  onSelectStatus,
  onRemove,
  className,
}: GameStatusButtonProps) {
  const t = useTranslations('Games.status');
  const td = useTranslations('Games.detail');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const ActiveIcon = status ? STATUS_ICON[status] : Plus;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'inline-flex min-h-10 w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors disabled:opacity-50',
              status
                ? STATUS_STYLE[status]
                : 'border-border bg-muted/40 text-foreground hover:border-[var(--iris)]/50 hover:bg-muted/70',
              className
            )}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
              <ActiveIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">{status ? t(status) : t('add')}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48" onClick={(e) => e.stopPropagation()}>
          {STATUS_ORDER.map((itemStatus) => {
            const Icon = STATUS_ICON[itemStatus];
            return (
              <DropdownMenuItem
                key={itemStatus}
                onClick={() => onSelectStatus(itemStatus)}
                className={cn(
                  'cursor-pointer gap-2 font-semibold',
                  status === itemStatus && 'bg-accent text-[var(--iris)]'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
                <span>{t(itemStatus)}</span>
              </DropdownMenuItem>
            );
          })}
          {status && onRemove ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setConfirmOpen(true)}
                className="cursor-pointer gap-2 font-semibold text-destructive focus:text-destructive"
              >
                <Trash2 className="h-4 w-4" aria-hidden />
                <span>{t('remove')}</span>
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{td('confirmDeletePrompt')}</AlertDialogTitle>
            {gameTitle ? (
              <AlertDialogDescription>{gameTitle}</AlertDialogDescription>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{td('confirmDeleteCancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmOpen(false);
                onRemove?.();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {td('confirmDeleteYes')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
