import { PlatformShell } from "@/components/platform-shell";
import { ProfileCollectionSection } from "@/components/profile/profile-collection-section";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { getTranslations } from "next-intl/server";
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getLocale } from 'next-intl/server';
import { UserService } from '@/lib/services/user-service';
import Link from 'next/link';
import { SyncService } from '@/lib/services/sync-service';
import { LibraryService } from '@/lib/services/library-service';

export default async function ProfilePage() {
    const t = await getTranslations('Profile');
    const locale = await getLocale();
    
    // Check if user is authenticated
    const cookieStore = await cookies();
    const token = cookieStore.get('auth-token')?.value;
    
    if (!token) {
        redirect('/login');
    }
    
    const decoded = await UserService.verifySessionToken(token);
    if (!decoded) {
        redirect('/login');
    }
    
    const user = await UserService.getUserById(decoded.userId);
    if (!user) {
        redirect('/login');
    }

    await SyncService.ensurePrimaryLibraryLoaded(decoded.userId);
    const stats = await LibraryService.getProfileStats(decoded.userId);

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
                    <Avatar className="h-[78px] w-[78px] border border-white/20">
                        <AvatarFallback className="bg-[#514580] text-2xl font-extrabold text-[#dbcbff]">
                            {user.username.charAt(0).toUpperCase()}
                        </AvatarFallback>
                    </Avatar>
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

                {/* Моя коллекция и В планах на сезоны (как в демо) */}
                <ProfileCollectionSection />
            </div>
        </PlatformShell>
    );
}
