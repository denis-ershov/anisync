'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

type UserAvatarProps = {
  username?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  className?: string;
  fallbackClassName?: string;
};

export function UserAvatar({
  username,
  email,
  avatarUrl,
  className,
  fallbackClassName,
}: UserAvatarProps) {
  const initial = (username?.[0] || email?.[0] || 'U').toUpperCase();

  return (
    <Avatar className={cn('h-10 w-10', className)}>
      {avatarUrl ? (
        <AvatarImage
          src={avatarUrl}
          alt={username || 'Avatar'}
          className="object-cover"
        />
      ) : null}
      <AvatarFallback
        className={cn(
          'bg-accent text-sm font-extrabold text-[var(--iris)]',
          fallbackClassName
        )}
      >
        {initial}
      </AvatarFallback>
    </Avatar>
  );
}
