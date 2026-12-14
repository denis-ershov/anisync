'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Copy, KeyRound, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';

type ApiKeyScope = 'read:anime' | 'read:releases';

interface ApiKeyItem {
  id: number;
  name: string;
  keyPrefix: string;
  scopes: ApiKeyScope[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  isExpired: boolean;
}

export default function ApiKeysSettingsPage() {
  const t = useTranslations('SettingsApiKeys');
  const locale = useLocale();
  const { toast } = useToast();

  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [scopeAnime, setScopeAnime] = useState(true);
  const [scopeReleases, setScopeReleases] = useState(true);
  const [expiresOption, setExpiresOption] = useState<'never' | '30' | '90' | '365'>('never');
  const [isCreating, setIsCreating] = useState(false);

  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [origin, setOrigin] = useState('https://your-anisync-domain');

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  const loadKeys = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/user/api-keys', { cache: 'no-store' });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || t('loadError'));
      }
      const data = await response.json();
      setKeys(Array.isArray(data.keys) ? data.keys : []);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t('loadError'));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const formatDate = useCallback(
    (iso: string | null, fallback: string) => {
      if (!iso) return fallback;
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return fallback;
      return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(dt);
    },
    [locale]
  );

  const copyText = async (value: string, id: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    } catch {
      toast({
        variant: 'destructive',
        title: t('errorToast'),
        description: t('clipboardError'),
      });
    }
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    const scopes: ApiKeyScope[] = [];
    if (scopeAnime) scopes.push('read:anime');
    if (scopeReleases) scopes.push('read:releases');

    if (!name.trim() || scopes.length === 0) {
      return;
    }

    setIsCreating(true);
    try {
      const expiresInDays = expiresOption === 'never' ? null : Number(expiresOption);
      const response = await fetch('/api/user/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          scopes,
          expiresInDays,
        }),
      });

      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error || t('createError'));
      }

      if (body.key) {
        setKeys((prev) => [body.key, ...prev]);
      }
      if (typeof body.plainTextKey === 'string') {
        setRevealedKey(body.plainTextKey);
      }

      setName('');
      toast({ title: t('createdToast') });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('errorToast'),
        description: error instanceof Error ? error.message : t('createError'),
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleRevoke = async (keyId: number) => {
    setRevokingId(keyId);
    try {
      const response = await fetch(`/api/user/api-keys/${keyId}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || t('revokeError'));
      }
      setKeys((prev) => prev.filter((item) => item.id !== keyId));
      toast({ title: t('revokedToast') });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('errorToast'),
        description: error instanceof Error ? error.message : t('revokeError'),
      });
    } finally {
      setRevokingId(null);
    }
  };

  const exampleToken = '<YOUR_API_KEY>';
  const examples = useMemo(
    () => ({
      watchlist: `curl -H "Authorization: Bearer ${exampleToken}" \\\n  "${origin}/api/v1/external/watchlist?period=week"`,
      anime: `curl -H "Authorization: Bearer ${exampleToken}" \\\n  "${origin}/api/v1/external/anime?period=day&status=watching,planned"`,
      releases: `curl -H "Authorization: Bearer ${exampleToken}" \\\n  "${origin}/api/v1/external/releases?period=month&type=show"`,
    }),
    [exampleToken, origin]
  );

  const canSubmit = name.trim().length > 0 && (scopeAnime || scopeReleases) && !isCreating;

  return (
    <div className="space-y-5">
      {revealedKey && (
        <Dialog open onOpenChange={open => { if (!open) setRevealedKey(null); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader className="pr-6">
              <DialogTitle><ShieldAlert className="mr-2 inline h-5 w-5" />{t('createdTitle')}</DialogTitle>
              <DialogDescription>{t('createdWarning')}</DialogDescription>
            </DialogHeader>
            <div className="flex min-w-0 flex-col gap-3">
              <code className="block w-full break-all rounded-md border bg-background px-3 py-2.5 font-mono text-xs sm:text-sm">
                {revealedKey}
              </code>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="min-h-11 px-4"
                  onClick={() => copyText(revealedKey, 'revealed')}
                  aria-label={t('copyKey')}
                >
                  {copiedId === 'revealed' ? (
                    <>
                      <Check className="mr-2 h-4 w-4" />
                      {t('copied')}
                    </>
                  ) : (
                    <>
                      <Copy className="mr-2 h-4 w-4" />
                      {t('copyKey')}
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 px-4"
                  onClick={() => setRevealedKey(null)}
                >
                  {t('dismiss')}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <Card>
        <form onSubmit={handleCreate}>
          <CardHeader>
            <CardTitle className="text-lg">{t('createTitle')}</CardTitle>
            <CardDescription>{t('createDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="api-key-name">{t('nameLabel')}</Label>
              <Input
                id="api-key-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('namePlaceholder')}
                maxLength={80}
                className="min-h-11"
                required
              />
            </div>

            <div className="space-y-3">
              <Label>{t('scopesLabel')}</Label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label
                  htmlFor="scope-anime"
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-border bg-muted/20 p-3.5 transition-colors hover:border-[var(--iris)]/50"
                >
                  <Checkbox
                    id="scope-anime"
                    checked={scopeAnime}
                    onCheckedChange={(checked) => setScopeAnime(checked === true)}
                    className="mt-0.5"
                  />
                  <div className="space-y-0.5">
                    <span className="block text-sm font-medium leading-none">
                      {t('scopeAnime')}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t('scopeAnimeDesc')}
                    </span>
                  </div>
                </label>

                <label
                  htmlFor="scope-releases"
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-border bg-muted/20 p-3.5 transition-colors hover:border-[var(--iris)]/50"
                >
                  <Checkbox
                    id="scope-releases"
                    checked={scopeReleases}
                    onCheckedChange={(checked) => setScopeReleases(checked === true)}
                    className="mt-0.5"
                  />
                  <div className="space-y-0.5">
                    <span className="block text-sm font-medium leading-none">
                      {t('scopeReleases')}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t('scopeReleasesDesc')}
                    </span>
                  </div>
                </label>
              </div>
            </div>

            <div className="space-y-2 sm:max-w-xs">
              <Label htmlFor="api-key-expires">{t('expiresLabel')}</Label>
              <Select
                value={expiresOption}
                onValueChange={(value) =>
                  setExpiresOption(value as 'never' | '30' | '90' | '365')
                }
              >
                <SelectTrigger id="api-key-expires" className="min-h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">{t('expiresNever')}</SelectItem>
                  <SelectItem value="30">{t('expires30')}</SelectItem>
                  <SelectItem value="90">{t('expires90')}</SelectItem>
                  <SelectItem value="365">{t('expires365')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={!canSubmit} className="min-h-11 w-full sm:w-auto">
              <Plus className="mr-2 h-4 w-4" />
              {isCreating ? t('creating') : t('createButton')}
            </Button>
          </CardFooter>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('listTitle')}</CardTitle>
          <CardDescription>{t('listDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3" aria-busy="true">
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
              <p className="text-sm text-destructive">{loadError}</p>
              <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={loadKeys}>
                {t('retry')}
              </Button>
            </div>
          ) : keys.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-10 text-center">
              <KeyRound className="mb-3 h-8 w-8 text-muted-foreground/60" />
              <p className="text-sm font-medium">{t('emptyTitle')}</p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">{t('emptyDescription')}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {keys.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-4 rounded-[var(--radius-control)] border border-border bg-muted/20 p-4 transition-colors hover:border-[var(--iris)]/40 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{item.name}</span>
                      <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                        {item.keyPrefix}…
                      </code>
                      {item.isExpired && (
                        <Badge variant="destructive">{t('expiredBadge')}</Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {item.scopes.map((scope) => (
                        <Badge key={scope} variant="secondary" className="text-xs font-normal">
                          {scope === 'read:anime' ? t('scopeAnime') : t('scopeReleases')}
                        </Badge>
                      ))}
                    </div>

                    <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-3">
                      <div>
                        <dt className="inline">{t('createdAt')}: </dt>
                        <dd className="inline text-foreground/80">
                          {formatDate(item.createdAt, '—')}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline">{t('lastUsed')}: </dt>
                        <dd className="inline text-foreground/80">
                          {formatDate(item.lastUsedAt, t('neverUsed'))}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline">{t('expiresAt')}: </dt>
                        <dd className="inline text-foreground/80">
                          {formatDate(item.expiresAt, t('noExpiry'))}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="flex shrink-0 justify-end">
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={revokingId === item.id}
                          className="min-h-11 w-full text-destructive hover:bg-destructive/10 hover:text-destructive sm:w-auto"
                          aria-label={`${t('revoke')} ${item.name}`}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          {t('revoke')}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{t('revokeConfirmTitle')}</AlertDialogTitle>
                          <AlertDialogDescription>
                            {t('revokeConfirmDescription', { name: item.name })}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel className="min-h-11">{t('cancel')}</AlertDialogCancel>
                          <AlertDialogAction
                            className="min-h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            onClick={() => handleRevoke(item.id)}
                          >
                            {t('revoke')}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('usageTitle')}</CardTitle>
          <CardDescription>{t('usageDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="watchlist" className="w-full">
            <TabsList className="grid h-auto w-full grid-cols-3">
              <TabsTrigger value="watchlist" className="h-full min-h-11 whitespace-normal px-1 text-xs sm:text-sm">
                {t('tabWatchlist')}
              </TabsTrigger>
              <TabsTrigger value="anime" className="h-full min-h-11 whitespace-normal px-1 text-xs sm:text-sm">
                {t('scopeAnime')}
              </TabsTrigger>
              <TabsTrigger value="releases" className="h-full min-h-11 whitespace-normal px-1 text-xs sm:text-sm">
                {t('scopeReleases')}
              </TabsTrigger>
            </TabsList>

            {(['watchlist', 'anime', 'releases'] as const).map((tabKey) => (
              <TabsContent key={tabKey} value={tabKey} className="mt-4 space-y-2">
                <div className="relative">
                  <pre className="whitespace-pre-wrap break-all rounded-lg border bg-muted/40 p-4 pr-14 font-mono text-xs leading-relaxed">
                    <code>{examples[tabKey]}</code>
                  </pre>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-2 top-2 h-10 w-10"
                    onClick={() => copyText(examples[tabKey], `example-${tabKey}`)}
                    aria-label={t('copyExample')}
                  >
                    {copiedId === `example-${tabKey}` ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </TabsContent>
            ))}
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
