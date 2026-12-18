'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle,
  ExternalLink,
  Gamepad2,
  KeyRound,
  Loader2,
  Plug,
  XCircle,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import type { IgdbConnectionStatusDto } from '@/lib/games/types';
import { Link } from '@/navigation';

export function IgdbIntegrationCard() {
  const games = useTranslations('Games');
  const t = useTranslations('Games.integration');
  const { toast } = useToast();
  const { user, checkAuth } = useAuth();

  const [status, setStatus] = useState<IgdbConnectionStatusDto | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [editingKeys, setEditingKeys] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/user/igdb', { cache: 'no-store' });
      setDisabled(response.status === 404);
      if (response.ok) {
        const data = await response.json();
        setStatus(data.igdb ?? null);
      }
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void loadStatus();
    }
  }, [user, loadStatus]);

  const handleConnectCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!clientId.trim() || !clientSecret.trim()) {
      setErrorMessage(t('fillBothFields'));
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/user/igdb', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          useServerCredentials: false,
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || t('connectError'));
      }

      setStatus(data.igdb);
      setClientId('');
      setClientSecret('');
      setEditingKeys(false);
      await checkAuth();
      toast({
        title: t('connectedToastTitle'),
        description: t('connectedToastDescription'),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : t('connectError');
      setErrorMessage(message);
      toast({
        variant: 'destructive',
        title: t('connectErrorTitle'),
        description: message,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConnectServer = async () => {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const response = await fetch('/api/user/igdb', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useServerCredentials: true }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || t('connectError'));
      }

      setStatus(data.igdb);
      setEditingKeys(false);
      await checkAuth();
      toast({
        title: t('connectedToastTitle'),
        description: t('connectedToastDescription'),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : t('connectError');
      setErrorMessage(message);
      toast({
        variant: 'destructive',
        title: t('connectErrorTitle'),
        description: message,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/user/igdb', { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || t('disconnectError'));
      }

      setStatus(data.igdb);
      setEditingKeys(false);
      await checkAuth();
      toast({
        title: t('disconnectedToastTitle'),
        description: t('disconnectedToastDescription'),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('disconnectError'),
        description: err instanceof Error ? err.message : t('disconnectError'),
      });
    } finally {
      setDisconnecting(false);
    }
  };

  const isConnected = Boolean(status?.enabled);
  if (disabled) return null;
  if (!status) return loading ? <Loader2 className="size-5 animate-spin" /> : (
    <Button variant="outline" onClick={() => void loadStatus()}>{games('retrySettings')}</Button>
  );

  if (status.serverCredentialsAvailable) {
    return (
      <section id="igdb" className="space-y-4 rounded-[var(--radius-panel)] border border-border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-bold">
            <Gamepad2 className="size-5 text-[var(--iris)]" />
            {games('sharedTitle')}
          </h2>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            {submitting || disconnecting ? <Loader2 className="size-4 animate-spin" /> : games('toggle')}
            <Switch aria-label={games('sharedTitle')} checked={isConnected}
              disabled={loading || submitting || disconnecting}
              onCheckedChange={(enabled) => void (enabled ? handleConnectServer() : handleDisconnect())} />
          </label>
        </div>
        <p className="text-sm text-muted-foreground">{games('sharedInfo')}</p>
        {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
        {isConnected && <Button asChild><Link href="/games/catalog">{t('openGames')}</Link></Button>}
      </section>
    );
  }
  if (!isConnected && !status.hasCustomCredentials) {
    return (
      <section id="igdb" className="space-y-2 rounded-[var(--radius-panel)] border border-border bg-card p-5">
        <h2 className="font-bold">{games('sharedTitle')}</h2>
        <p className="text-sm text-muted-foreground">{games('serverMissing')}</p>
      </section>
    );
  }
  const showForm = !isConnected || editingKeys;

  return (
    <section id="igdb" className="rounded-[var(--radius-panel)] border border-border bg-card p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-accent text-[var(--iris)]">
            <Gamepad2 className="h-5 w-5" aria-hidden />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold tracking-tight">{t('title')}</h2>
              {loading ? null : isConnected ? (
                <Badge className="gap-1 bg-[var(--mint)]/15 text-[var(--mint)] hover:bg-[var(--mint)]/20">
                  <CheckCircle className="h-3.5 w-3.5" />
                  {t('statusConnected')}
                </Badge>
              ) : (
                <Badge variant="secondary">{t('statusDisconnected')}</Badge>
              )}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
          </div>
        </div>

        {isConnected ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" className="min-h-10 font-bold">
              <Link href="/games/catalog">
                <Gamepad2 className="mr-1.5 h-4 w-4" />
                {t('openGames')}
              </Link>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-10 font-bold"
              onClick={() => setEditingKeys((prev) => !prev)}
            >
              <KeyRound className="mr-1.5 h-4 w-4" />
              {editingKeys ? t('cancelEdit') : t('updateKeys')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-10 font-bold text-destructive hover:text-destructive"
              onClick={handleDisconnect}
              disabled={disconnecting}
            >
              {disconnecting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <XCircle className="mr-1.5 h-4 w-4" />
              )}
              {t('disconnect')}
            </Button>
          </div>
        ) : null}
      </div>

      {isConnected && status?.verifiedAt ? (
        <div className="rounded-[var(--radius-control)] border border-border bg-muted/25 px-4 py-3 text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
          <span>
            {status.useServerCredentials ? t('modeServer') : t('modeCustom')}
          </span>
          <span>
            {t('verifiedAt', {
              date: new Date(status.verifiedAt).toLocaleString(),
            })}
          </span>
        </div>
      ) : null}

      {showForm ? (
        <div className="space-y-4">
          <div className="rounded-[var(--radius-control)] border border-border bg-muted/25 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            {t('twitchHintPrefix')}{' '}
            <a
              href="https://dev.twitch.tv/console/apps"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold text-[var(--iris)] hover:underline"
            >
              Twitch Developer Console
              <ExternalLink className="h-3 w-3" />
            </a>
            . {t('twitchHintSuffix')}
          </div>



          <form onSubmit={handleConnectCustom} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="igdb-client-id" className="text-sm font-bold">
                  Client ID
                </Label>
                <Input
                  id="igdb-client-id"
                  type="text"
                  autoComplete="off"
                  placeholder={t('clientIdPlaceholder')}
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className="min-h-11 bg-background"
                  disabled={submitting}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="igdb-client-secret" className="text-sm font-bold">
                  Client Secret
                </Label>
                <Input
                  id="igdb-client-secret"
                  type="password"
                  autoComplete="new-password"
                  placeholder="••••••••••••••••"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  className="min-h-11 bg-background"
                  disabled={submitting}
                />
              </div>
            </div>

            {errorMessage ? (
              <p className="text-xs font-semibold text-destructive">{errorMessage}</p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="submit"
                className="min-h-11 font-bold"
                disabled={submitting || !clientId.trim() || !clientSecret.trim()}
              >
                {submitting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Plug className="mr-2 h-4 w-4" />
                )}
                {isConnected ? t('verifyAndUpdate') : t('verifyAndConnect')}
              </Button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
