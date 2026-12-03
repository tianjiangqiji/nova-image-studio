'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, ArrowRight, ExternalLink, Eye, EyeOff, FolderOpen, Lock, Package, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  getCredentialVersion,
  getPluginCredential,
  getPluginRegistryServerSnapshot,
  getPluginRegistrySnapshot,
  loadPluginRegistry,
  setPluginCredential,
  subscribePluginCredentials,
  subscribePluginRegistry,
} from '@/lib/plugin-registry-client';
import {
  isPluginBaseUrlEditable,
  localizePlugin,
  pluginSupportsCapability,
  resolvePluginCapabilities,
  type InstalledPlugin,
} from '@/lib/plugin-schema';

/**
 * 设置 → 插件。
 *
 * 按插件声明的能力分组区分：
 * - 只有支持视频（video）的插件才在插件页提供视频 API Key 与基地址入口；
 * - 若插件同时支持文本/图片，或仅支持文本/图片，文本与图片密钥统一前往「模型配置」填写。
 */
export function PluginsSettings({ onSwitchToModelsTab }: { onSwitchToModelsTab?: () => void } = {}) {
  const { locale, t } = useI18n();
  const registry = useSyncExternalStore(
    subscribePluginRegistry,
    getPluginRegistrySnapshot,
    getPluginRegistryServerSnapshot,
  );
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void loadPluginRegistry();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await loadPluginRegistry(true);
    } finally {
      setRefreshing(false);
    }
  };

  const { videoPlugins, providerOnlyPlugins } = useMemo(() => {
    const video: InstalledPlugin[] = [];
    const providerOnly: InstalledPlugin[] = [];
    for (const rawPlugin of registry.plugins) {
      const plugin = localizePlugin(rawPlugin, locale);
      if (pluginSupportsCapability(plugin, 'video')) {
        video.push(plugin);
      } else {
        providerOnly.push(plugin);
      }
    }
    return { videoPlugins: video, providerOnlyPlugins: providerOnly };
  }, [locale, registry.plugins]);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-medium">{t('plugins.settings.title')}</h3>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={refreshing}
            className="h-8 rounded-xl px-2.5 text-xs"
          >
            <RotateCw className={cn('mr-1 size-3.5', refreshing && 'animate-spin')} />
            {t('plugins.settings.reload')}
          </Button>
        </div>
        {registry.providersLocked && (
          <p className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-700 dark:text-amber-300">
            <Lock className="size-3.5 shrink-0" />
            {t('plugins.settings.providersLockedNotice')}
          </p>
        )}
        {registry.pluginsDir && (
          <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
            <FolderOpen className="mt-0.5 size-3.5 shrink-0" />
            <code className="break-all font-mono">{registry.pluginsDir}</code>
          </p>
        )}
      </div>

      {registry.plugins.length === 0 && registry.failures.length === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center">
          <Package className="mx-auto mb-2 size-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">{t('plugins.settings.emptyTitle')}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t('plugins.settings.emptyDescPrefix')}
            <code className="font-mono">docs/plugins/</code>
            {t('plugins.settings.emptyDescSuffix')}
          </p>
        </div>
      )}

      {videoPlugins.length > 0 && (
        <div className="space-y-3">
          <div className="space-y-0.5">
            <h4 className="text-sm font-medium text-foreground">{t('plugins.settings.videoSectionTitle', { count: videoPlugins.length })}</h4>
            <p className="text-[11px] text-muted-foreground">
              {t('plugins.settings.videoSectionDesc')}
            </p>
          </div>
          {videoPlugins.map(plugin => (
            <PluginCard
              key={plugin.id}
              plugin={plugin}
              providersLocked={registry.providersLocked}
              onSwitchToModelsTab={onSwitchToModelsTab}
            />
          ))}
        </div>
      )}

      {providerOnlyPlugins.length > 0 && (
        <div className="space-y-3">
          <div className="space-y-0.5">
            <h4 className="text-sm font-medium text-foreground">{t('plugins.settings.providerOnlySectionTitle', { count: providerOnlyPlugins.length })}</h4>
            <p className="text-[11px] text-muted-foreground">
              {t('plugins.settings.providerOnlySectionDesc')}
            </p>
          </div>
          {providerOnlyPlugins.map(plugin => (
            <PluginCard
              key={plugin.id}
              plugin={plugin}
              providersLocked={registry.providersLocked}
              onSwitchToModelsTab={onSwitchToModelsTab}
            />
          ))}
        </div>
      )}

      {registry.failures.length > 0 && (
        <div className="space-y-2">
          <h4 className="flex items-center gap-1.5 text-sm font-medium text-destructive">
            <AlertTriangle className="size-4" />
            {t('plugins.settings.failuresTitle', { count: registry.failures.length })}
          </h4>
          {registry.failures.map(failure => (
            <div key={failure.id} className="space-y-1 rounded-xl border border-destructive/30 bg-destructive/10 p-3">
              <p className="font-mono text-xs text-foreground">{failure.id}</p>
              <p className="text-[11px] leading-relaxed text-destructive/90">{failure.error}</p>
            </div>
          ))}
          <p className="text-[11px] text-muted-foreground">
            {t('plugins.settings.failuresHint')}
          </p>
        </div>
      )}
    </div>
  );
}

function PluginCard({
  plugin,
  providersLocked,
  onSwitchToModelsTab,
}: {
  plugin: InstalledPlugin;
  providersLocked: boolean;
  onSwitchToModelsTab?: () => void;
}) {
  const { t } = useI18n();
  const credentialVersion = useSyncExternalStore(
    subscribePluginCredentials,
    getCredentialVersion,
    () => 0,
  );
  const [showKey, setShowKey] = useState(false);
  const capabilities = useMemo(() => resolvePluginCapabilities(plugin), [plugin]);
  const hasVideo = capabilities.includes('video');
  const hasTextOrImage = capabilities.includes('text') || capabilities.includes('image');
  const isBaseUrlReadOnly = Boolean(providersLocked || !isPluginBaseUrlEditable(plugin));

  // 直接以 store 为唯一数据源，不另存一份草稿：草稿要用 effect 回填，
  // 而那会在另一个标签页改凭据时打断正在输入的内容。
  const credential = useMemo(
    () => getPluginCredential(plugin),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- credentialVersion 是外部 store 的变更信号
    [plugin, credentialVersion],
  );

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card/60 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
            {hasVideo && (
              <span
                className={cn(
                  'inline-flex size-2 rounded-full',
                  credential.apiKey ? 'bg-emerald-500' : 'bg-amber-500',
                )}
                aria-hidden
              />
            )}
            {plugin.name}
            <span className="font-mono text-[11px] font-normal text-muted-foreground">v{plugin.version}</span>
            {plugin.sponsor?.badge && (
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                {plugin.sponsor.badge}
              </span>
            )}
            {capabilities.map(cap => (
              <span key={cap} className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                {t(`plugins.capability.${cap}`)}
              </span>
            ))}
            {hasVideo && !credential.apiKey && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-400">
                {t('plugins.settings.missingVideoKey')}
              </span>
            )}
          </p>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {plugin.sponsor?.summary || plugin.description}
          </p>
          <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground/80">
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono">{plugin.id}</span>
            {hasVideo && <span>{t('plugins.settings.videoModelCount', { count: plugin.models.length })}</span>}
            {plugin.author && <span>· {plugin.author}</span>}
            {plugin.homepage && (
              <a
                href={plugin.homepage}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 text-primary hover:underline"
              >
                {t('common.homepage')}
                <ExternalLink className="size-3" />
              </a>
            )}
          </p>
        </div>
      </div>

      {hasVideo ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-foreground">{plugin.credential.label}</span>
              <span className="relative block">
                <Input
                  type={showKey ? 'text' : 'password'}
                  value={credential.apiKey}
                  placeholder={t('plugins.settings.videoKeyPlaceholder')}
                  autoComplete="off"
                  onChange={event => setPluginCredential(plugin.id, { apiKey: event.target.value })}
                  className="h-8 rounded-xl pr-8 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(prev => !prev)}
                  aria-label={showKey ? t('plugins.settings.hideKey') : t('plugins.settings.showKey')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </span>
            </label>

            <label className="space-y-1">
              <span className="flex items-center justify-between gap-2 text-[11px] font-medium text-foreground">
                <span>{t('plugins.settings.videoBaseUrl')}</span>
                {isBaseUrlReadOnly && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-normal text-muted-foreground">
                    <Lock className="size-3" />
                    {t('plugins.settings.locked')}
                  </span>
                )}
              </span>
              <Input
                type="text"
                value={credential.baseUrl}
                readOnly={isBaseUrlReadOnly}
                disabled={isBaseUrlReadOnly}
                placeholder={plugin.credential.defaultBaseUrl || 'https://...'}
                onChange={event => setPluginCredential(plugin.id, { baseUrl: event.target.value })}
                className="h-8 rounded-xl text-xs"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] leading-relaxed text-muted-foreground">
            <span>
              {t('plugins.settings.credentialNote')}
              {hasTextOrImage && t('plugins.settings.credentialTextImageNote')}
            </span>
            {hasTextOrImage && onSwitchToModelsTab && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onSwitchToModelsTab}
                className="h-7 rounded-lg px-2 text-[11px] gap-1 shrink-0"
              >
                {t('plugins.settings.goToModels')}
                <ArrowRight className="size-3" />
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
          <div className="space-y-0.5">
            <p className="text-foreground font-medium">{t('plugins.settings.providerOnlyNoteTitle')}</p>
            <p>
              {t('plugins.settings.providerOnlyDefaultUrl')}
              <code className="ml-1 font-mono text-foreground">{plugin.credential.defaultBaseUrl || t('plugins.settings.notSet')}</code>
              {t('plugins.settings.providerOnlySuffix')}
            </p>
          </div>
          {onSwitchToModelsTab && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSwitchToModelsTab}
              className="h-7 rounded-lg px-2.5 text-[11px] gap-1 shrink-0"
            >
              {t('plugins.settings.addInModels')}
              <ArrowRight className="size-3" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
