'use client';

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { RefreshCw, ExternalLink, CheckCircle, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { UserIntegration } from "@/lib/types";
import { SyncQueuePanel } from '@/components/sync-queue-panel';
import { IntegrationServiceIcon } from '@/components/integration-service-icon';
import { IgdbIntegrationCard } from '@/components/settings/igdb-integration-card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface IntegrationService {
  name: 'shikimori' | 'myanimelist' | 'anilist';
  displayName: string;
  description: string;
}

export default function IntegrationsPage() {
  const t = useTranslations('SettingsIntegrations');
  const { toast } = useToast();
  const { user } = useAuth();
  const [integrations, setIntegrations] = useState<UserIntegration[]>([]);
  const [primaryService, setPrimaryService] = useState<string | null>(null);
  const [secondaryService, setSecondaryService] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [syncJob, setSyncJob] = useState<{
    id: number;
    status: string;
    direction?: string | null;
    error?: string | null;
    summary?: Record<string, unknown>;
    createdAt?: string;
    finishedAt?: string | null;
  } | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const integrationServices: IntegrationService[] = [
    {
      name: 'myanimelist',
      displayName: t('AvailableIntegrations.myAnimeListName'),
      description: t('AvailableIntegrations.myAnimeListDescription'),
    },
    {
      name: 'anilist',
      displayName: t('AvailableIntegrations.aniListName'),
      description: t('AvailableIntegrations.aniListDescription'),
    },
    {
      name: 'shikimori',
      displayName: t('AvailableIntegrations.shikimoriName'),
      description: t('AvailableIntegrations.shikimoriDescription'),
    }
  ];

  useEffect(() => {
    if (user) {
      fetchIntegrations();
      fetchSyncStatus();
    }
  }, [user]);

  const fetchSyncJob = useCallback(async (jobId: number) => {
    try {
      const response = await fetch(`/api/user/integrations/sync/${jobId}`, {
        cache: 'no-store',
      });

      if (!response.ok) {
        return;
      }

      const data = await response.json();
      setSyncJob(data.job);
      const active = data.job.status === 'pending' || data.job.status === 'running';
      setIsSyncing(active);

      if (data.job.status === 'completed') {
        const imported = Number(data.job.summary?.imported || 0);
        toast({
          title: t('syncStarted'),
          description: `${t('syncStartedDescription')} Imported ${imported} entries.`,
        });
      }

      if (data.job.status === 'failed') {
        toast({
          variant: "destructive",
          title: t('syncError'),
          description: data.job.error || t('syncErrorDescription'),
        });
      }
    } catch {
      // Best-effort status polling; no UI interruption needed.
    }
  }, [t, toast]);

  useEffect(() => {
    if (!syncJob || (syncJob.status !== 'pending' && syncJob.status !== 'running')) {
      return;
    }

    const intervalId = window.setInterval(() => {
      fetchSyncJob(syncJob.id);
    }, 3000);

    return () => window.clearInterval(intervalId);
  }, [syncJob, fetchSyncJob]);

  const fetchIntegrations = async () => {
    try {
      const response = await fetch('/api/user/integrations');
      if (response.ok) {
        const data = await response.json();
        setIntegrations(data.integrations);
        setPrimaryService(data.settings?.primaryService || null);
        setSecondaryService(data.settings?.secondaryService || null);
      }
    } catch (error) {
      console.error('Failed to fetch integrations:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchSyncStatus = async () => {
    try {
      const response = await fetch('/api/user/integrations/sync', {
        cache: 'no-store',
      });
      if (!response.ok) {
        return;
      }

      const data = await response.json();
      const latestJob = data.activeJob || data.jobs?.[0] || null;
      setSyncJob(latestJob);
      setIsSyncing(Boolean(latestJob && (latestJob.status === 'pending' || latestJob.status === 'running')));
    } catch {
      // Best-effort status polling; no UI interruption needed.
    }
  };

  const handleConnect = async (serviceName: string) => {
    try {
      const response = await fetch(`/api/integrations/${serviceName}/auth-url`);
      if (response.ok) {
        const data = await response.json();
        window.open(data.authUrl, '_blank');
      } else {
        throw new Error('Failed to get auth URL');
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: t('connectionError'),
        description: t('connectionErrorDescription'),
      });
    }
  };

  const handleDisconnect = async (serviceName: string) => {
    try {
      const response = await fetch(`/api/user/integrations/${serviceName}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        toast({
          title: t('disconnected'),
          description: t('disconnectedDescription'),
        });
        fetchIntegrations();
      } else {
        throw new Error('Failed to disconnect');
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: t('disconnectError'),
        description: t('disconnectErrorDescription'),
      });
    }
  };

  const handleSyncToggle = async (serviceName: string, enabled: boolean) => {
    try {
      const response = await fetch(`/api/user/integrations/${serviceName}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ automaticSync: enabled }),
      });

      if (response.ok) {
        toast({
          title: t('syncUpdated'),
          description: t('syncUpdatedDescription'),
        });
        fetchIntegrations();
      } else {
        throw new Error('Failed to update sync settings');
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: t('updateError'),
        description: t('updateErrorDescription'),
      });
    }
  };

  const handleManualSync = async () => {
    try {
      setIsSyncing(true);
      const response = await fetch('/api/user/integrations/sync', {
        method: 'POST',
      });

      if (response.ok) {
        const result = await response.json();
        setSyncJob(result.job);
        toast({
          title: t('syncStarted'),
          description: result.queued ? t('syncStartedDescription') : t('syncAlreadyRunning'),
        });
      } else {
        throw new Error('Failed to start sync');
      }
    } catch (error) {
      setIsSyncing(false);
      toast({
        variant: "destructive",
        title: t('syncError'),
        description: t('syncErrorDescription'),
      });
    }
  };

  const handleCatalogSync = async () => {
    try {
      setIsSyncing(true);
      const response = await fetch('/api/user/integrations/sync/catalog', {
        method: 'POST',
      });
      const result = await response.json().catch(() => ({}));

      if (response.ok) {
        setSyncJob(result.job);
        toast({
          title: t('catalogSyncStarted'),
          description: result.queued ? t('catalogSyncStartedDescription') : t('syncAlreadyRunning'),
        });
      } else {
        throw new Error(result.error || 'Failed to start catalog sync');
      }
    } catch (error) {
      setIsSyncing(false);
      toast({
        variant: 'destructive',
        title: t('syncError'),
        description: error instanceof Error ? error.message : t('syncErrorDescription'),
      });
    }
  };

  const handlePrimaryServiceChange = async (serviceName: string | null) => {
    try {
      const response = await fetch('/api/user/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ primaryService: serviceName || null }),
      });

      if (response.ok) {
        const data = await response.json();
        setPrimaryService(serviceName);
        if (data.settings?.secondaryService !== undefined) {
          setSecondaryService(data.settings.secondaryService || null);
        } else if (secondaryService === serviceName) {
          setSecondaryService(null);
        }
        toast({
          title: t('primaryServiceUpdated'),
          description: t('primaryServiceUpdatedDescription'),
        });
      } else {
        throw new Error('Failed to update primary service');
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: t('updateError'),
        description: t('updateErrorDescription'),
      });
    }
  };

  const handleSecondaryServiceChange = async (serviceName: string) => {
    const next = serviceName === '__none__' ? null : serviceName;
    try {
      const response = await fetch('/api/user/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ secondaryService: next }),
      });

      if (response.ok) {
        setSecondaryService(next);
        toast({
          title: t('secondaryServiceUpdated'),
          description: t('secondaryServiceUpdatedDescription'),
        });
      } else {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update secondary service');
      }
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('updateError'),
        description: error instanceof Error ? error.message : t('updateErrorDescription'),
      });
    }
  };

  const getIntegrationStatus = (serviceName: string) => {
    return integrations.find(integration => integration.serviceName === serviceName);
  };

  const connectedServices = integrationServices.filter((service) => Boolean(getIntegrationStatus(service.name)));
  const secondaryCandidates = connectedServices.filter((service) => service.name !== primaryService);
  const canCatalogSync = Boolean(primaryService) && secondaryCandidates.length > 0;

  return (
    <div className="space-y-5">
      {/* Панель 1: Приоритет источников (как в демо — 2 выпадающих списка) */}
      <section className="rounded-[var(--radius-panel)] border border-border bg-card p-6 space-y-5">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight">{t('PrimaryService.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('PrimaryService.description')}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="primary-service-select" className="text-sm font-bold">
              {t('PrimaryService.title')}
            </Label>
            <Select
              value={primaryService || ''}
              onValueChange={handlePrimaryServiceChange}
              disabled={connectedServices.length === 0}
            >
              <SelectTrigger id="primary-service-select" className="min-h-11 bg-background">
                <SelectValue placeholder="—" />
              </SelectTrigger>
              <SelectContent>
                {connectedServices.map((service) => (
                  <SelectItem key={service.name} value={service.name}>
                    {service.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="secondary-service-select" className="text-sm font-bold">
              {t('SecondaryService.title')}
            </Label>
            <Select
              value={secondaryService || '__none__'}
              onValueChange={handleSecondaryServiceChange}
              disabled={!primaryService || secondaryCandidates.length === 0}
            >
              <SelectTrigger id="secondary-service-select" className="min-h-11 bg-background">
                <SelectValue placeholder={t('SecondaryService.none')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t('SecondaryService.none')}</SelectItem>
                {secondaryCandidates.map((service) => (
                  <SelectItem key={service.name} value={service.name}>
                    {service.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Button
            className="h-auto min-h-11 max-w-full whitespace-normal py-2 font-bold"
            onClick={handleManualSync}
            disabled={integrations.length === 0 || isSyncing}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {t('SyncOptions.manualSyncButton')}
          </Button>
          <Button
            variant="secondary"
            className="h-auto min-h-11 max-w-full whitespace-normal py-2 font-bold"
            onClick={handleCatalogSync}
            disabled={!canCatalogSync || isSyncing}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {t('SyncOptions.catalogSyncButton')}
          </Button>
        </div>

        {syncJob && (
          <div className="rounded-[var(--radius-control)] border border-border bg-muted/25 p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {t('SyncOptions.lastSyncJob')} #{syncJob.id}
              </span>
              <Badge variant={syncJob.status === 'failed' ? 'destructive' : 'secondary'}>
                {syncJob.status}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {[
                syncJob.direction,
                syncJob.createdAt ? new Date(syncJob.createdAt).toLocaleString() : null,
                typeof syncJob.summary?.imported === 'number'
                  ? t('SyncOptions.importedEntries', { count: Number(syncJob.summary.imported) })
                  : null,
                typeof syncJob.summary?.pushed === 'number'
                  ? t('SyncOptions.pushedEntries', { count: Number(syncJob.summary.pushed) })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {syncJob.error && <p className="text-xs text-destructive">{syncJob.error}</p>}
          </div>
        )}
      </section>

      {/* Панель 2: Подключения (.service строки как в демо) */}
      <section className="rounded-[var(--radius-panel)] border border-border bg-card p-6 space-y-4">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight">{t('AvailableIntegrations.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
        </div>

        <div className="divide-y divide-border">
          {integrationServices.map((service) => {
            const integration = getIntegrationStatus(service.name);
            const isConnected = !!integration;

            return (
              <div
                key={service.name}
                id={service.name}
                className="scroll-mt-20 space-y-3 py-4 first:pt-1 last:pb-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <IntegrationServiceIcon service={service.name} size={36} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="text-sm font-extrabold text-foreground">
                          {service.displayName}
                        </b>
                        {primaryService === service.name && (
                          <span className="rounded-[var(--radius-label)] bg-accent px-2 py-0.5 text-[11px] font-bold text-[var(--iris)]">
                            {t('PrimaryService.isPrimary')}
                          </span>
                        )}
                        {secondaryService === service.name && (
                          <span className="rounded-[var(--radius-label)] bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                            {t('SecondaryService.isSecondary')}
                          </span>
                        )}
                      </div>
                      <small className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        {isConnected ? (
                          <>
                            <CheckCircle className="h-3.5 w-3.5 text-[var(--mint)]" />
                            <span>{integration.username}</span>
                          </>
                        ) : (
                          <span>{service.description}</span>
                        )}
                      </small>
                    </div>
                  </div>

                  {isConnected ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-10 font-bold"
                      onClick={() => handleDisconnect(service.name)}
                    >
                      <XCircle className="mr-1.5 h-4 w-4" />
                      {t('disconnect')}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      className="min-h-10 font-bold"
                      onClick={() => handleConnect(service.name)}
                    >
                      <ExternalLink className="mr-1.5 h-4 w-4" />
                      {t('AvailableIntegrations.connectButton')}
                    </Button>
                  )}
                </div>

                {isConnected && (
                  <div className="flex items-center justify-between gap-4 rounded-[var(--radius-control)] bg-muted/25 px-3.5 py-2.5">
                    <Label
                      htmlFor={`sync-${service.name}`}
                      className="cursor-pointer text-xs font-bold text-foreground sm:text-sm"
                    >
                      {t('SyncOptions.automaticSync')}
                    </Label>
                    <Switch
                      id={`sync-${service.name}`}
                      checked={integration.automaticSync}
                      onCheckedChange={(enabled) => handleSyncToggle(service.name, enabled)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Панель 3: Игры · IGDB (отдельный источник, не смешивается с синхронизацией аниме) */}
      <IgdbIntegrationCard />

      {/* Панель 4: Очередь синхронизации */}
      <div id="sync-queue" className="scroll-mt-20">
        <SyncQueuePanel />
      </div>
    </div>
  );
}
