import { PlatformShell } from "@/components/platform-shell";
import { ProfileCollectionSection } from "@/components/profile/profile-collection-section";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { getTranslations } from "next-intl/server";
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getLocale } from 'next-intl/server';
import { ArrowUpRight, Gamepad2 } from 'lucide-react';
import { UserService } from '@/lib/services/user-service';
import Link from 'next/link';
import { SyncService } from '@/lib/services/sync-service';
import { LibraryService } from '@/lib/services/library-service';
import { GameService } from '@/lib/services/game-service';
import { buildUserAvatarUrl } from '@/lib/avatar';

import { withQuery } from '@/lib/ui/url-query';

export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    const back = withQuery('/profile', await searchParams);
    const t = await getTranslations('Profile');
    const locale = await getLocale();
    
    // Check if user is authenticated
    const cookieStore = await cookies();
    const token = cookieStore.get('auth-token')?.value;
    
    if (!token) {
        redirect('/login?returnTo=' + encodeURIComponent(back));
    }
    
    const decoded = await UserService.verifySessionToken(token);
    if (!decoded) {
        redirect('/login?returnTo=' + encodeURIComponent(back));
    }
    
    const user = await UserService.getUserById(decoded.userId);
    if (!user) {
        redirect('/login?returnTo=' + encodeURIComponent(back));
    }

    await SyncService.ensurePrimaryLibraryLoaded(decoded.userId);
    const [stats, gameStats] = await Promise.all([
        LibraryService.getProfileStats(decoded.userId),
        GameService.getProfileGameStats(decoded.userId),
    ]);
    const avatarUrl = buildUserAvatarUrl(user.id, user.avatarUpdatedAt, Boolean(user.avatarData));

    const joinedDate = new Date(user.createdAt).toLocaleDateString(locale === 'ru' ? 'ru-RU' : 'en-US', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });

    return (
        <PlatformShell>
            <div className="mx-auto w-[min(1280px,93%)] space-y-5 py-6">
                {/* Градиентная шапка профиля .profileHead из демо */}
                <section className="grid grid-cols-1 items-center gap-5 rounded-[var(--radius-panel)] border border-border bg-[#443b65] p-6 text-white dark:bg-[linear-gradient(115deg,#332d55,hsl(var(--card))_70%)] sm:grid-cols-[auto_1fr_auto] sm:p-7">
                    <UserAvatar
                        username={user.username}
                        avatarUrl={avatarUrl}
                        className="h-[78px] w-[78px] border border-white/20"
                        fallbackClassName="bg-[#514580] text-2xl font-extrabold text-[#dbcbff]"
                    />
                    <div className="min-w-0">
                        <p className="text-xs font-semibold text-white/75">
                            {t('joined', { date: joinedDate })}
                        </p>
                        <h1 className="mt-1 text-2xl font-extrabold tracking-[-0.04em] sm:text-3xl">
                            {user.username}
                        </h1>
                        <p className="mt-1 text-sm text-white/80">
                            {user.bio || user.email}
                        </p>
                    </div>
                    <Button
                        variant="secondary"
                        className="min-h-11 justify-self-start font-bold sm:justify-self-end"
                        asChild
                    >
                        <Link href="/settings/profile">{t('editProfile')}</Link>
                    </Button>
                </section>

                {/* Карточки статистики .numbers */}
                <section aria-label={t('statistics')}>
                    <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
                        <div className="rounded-[var(--radius-panel)] border border-border bg-card p-5">
                            <b className="block text-3xl font-extrabold tracking-tight">
                                {stats.animeWatched}
                            </b>
                            <small className="mt-1 block text-xs font-semibold text-muted-foreground">
                                {t('animeWatched')}
                            </small>
                        </div>
                        <div className="rounded-[var(--radius-panel)] border border-border bg-card p-5">
                            <b className="block text-3xl font-extrabold tracking-tight">
                                {stats.animeWatching}
                            </b>
                            <small className="mt-1 block text-xs font-semibold text-muted-foreground">
                                {t('animeWatching')}
                            </small>
                        </div>
                        <div className="rounded-[var(--radius-panel)] border border-border bg-card p-5">
                            <b className="block text-3xl font-extrabold tracking-tight">
                                {stats.animePlanned}
                            </b>
                            <small className="mt-1 block text-xs font-semibold text-muted-foreground">
                                {t('animePlanned')}
                            </small>
                        </div>
                        <div className="rounded-[var(--radius-panel)] border border-border bg-card p-5">
                            <b className="block text-3xl font-extrabold tracking-tight text-[var(--iris)]">
                                {stats.meanScore ?? '—'}
                            </b>
                            <small className="mt-1 block text-xs font-semibold text-muted-foreground">
                                {t('meanScore')}
                            </small>
                        </div>
                    </div>
                </section>

                {/* Компактная статистика игр (только при включённом IGDB) */}
                {gameStats ? (
                    <section aria-label={t('gamesStatsTitle')} className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="inline-flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-muted-foreground">
                                <Gamepad2 className="h-4 w-4 text-[var(--iris)]" aria-hidden />
                                <span>{t('gamesStatsTitle')}</span>
                            </h2>
                            <Link
                                href="/games/library"
                                className="inline-flex items-center gap-1 text-xs font-bold text-[var(--iris)] hover:underline"
                            >
                                <span>{t('allGamesLink')}</span>
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                            </Link>
                        </div>
                        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
                            <div className="rounded-[var(--radius-panel)] border border-border bg-card p-5">
                                <b className="block text-3xl font-extrabold tracking-tight">
                                    {gameStats.completed}
                                </b>
                                <small className="mt-1 block text-xs font-semibold text-muted-foreground">
                                    {t('gamesCompleted')}
                                </small>
                            </div>
                            <div className="rounded-[var(--radius-panel)] border border-border bg-card p-5">
                                <b className="block text-3xl font-extrabold tracking-tight">
                                    {gameStats.playing}
                                </b>
                                <small className="mt-1 block text-xs font-semibold text-muted-foreground">
                                    {t('gamesPlaying')}
                                </small>
                            </div>
                            <div className="rounded-[var(--radius-panel)] border border-border bg-card p-5">
                                <b className="block text-3xl font-extrabold tracking-tight">
                                    {gameStats.plan}
                                </b>
                                <small className="mt-1 block text-xs font-semibold text-muted-foreground">
                                    {t('gamesPlanned')}
                                </small>
                            </div>
                            <div className="rounded-[var(--radius-panel)] border border-border bg-card p-5">
                                <b className="block text-3xl font-extrabold tracking-tight text-[var(--iris)]">
                                    {gameStats.totalHoursPlayed > 0
                                        ? `${gameStats.totalHoursPlayed} ${locale === 'ru' ? 'ч' : 'h'}`
                                        : gameStats.meanScore ?? '—'}
                                </b>
                                <small className="mt-1 block text-xs font-semibold text-muted-foreground">
                                    {gameStats.totalHoursPlayed > 0
                                        ? gameStats.meanScore != null
                                            ? `${t('gamesHours')} · ★ ${gameStats.meanScore}`
                                            : t('gamesHours')
                                        : t('meanScore')}
                                </small>
                            </div>
                        </div>
                    </section>
                ) : null}

                {/* Моя коллекция и В планах на сезоны (как в демо) */}
                <ProfileCollectionSection />
            </div>
        </PlatformShell>
    );
}
