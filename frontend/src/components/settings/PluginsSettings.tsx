'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, ArrowRight, ChevronDown, ExternalLink, Eye, EyeOff, FolderOpen, Lock, Package, RotateCw } from 'lucide-react';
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
  resolvePluginCapabilities,
  type InstalledPlugin,
} from '@/lib/plugin-schema';

function MetaItem({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-muted-foreground/70">{label}</dt>
      <dd className={cn('mt-0.5 break-all text-[11px] text-foreground/85', mono && 'font-mono')}>{children}</dd>
    </div>
  );
}

/**
 * 设置 → 插件。
 *
 * 两级卡片：外层固定两行（名称 + 徽章 / 描述 + 徽章），点击后展开凭据等详细设置。
 */
export function PluginsSettings({ onSwitchToModelsTab }: { onSwitchToModelsTab?: () => void } = {}) {
  const { locale, t } = useI18n();
  const registry = useSyncExternalStore(
    subscribePluginRegistry,
    getPluginRegistrySnapshot,
    getPluginRegistryServerSnapshot,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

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

  const plugins = useMemo(
    () => registry.plugins.map(plugin => localizePlugin(plugin, locale)),
    [locale, registry.plugins],
  );

  return (
    <div className="space-y-4">
      <div className={cn('flex items-center gap-2', registry.providersLocked ? 'justify-between' : 'justify-end')}>
        {registry.providersLocked && (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-700 dark:text-amber-300">
            <Lock className="size-3.5 shrink-0" />
            {t('provider.lockedBadge')}
          </span>
        )}
        <Button variant="outline" onClick={() => void refresh()} disabled={refreshing} className="gap-2">
          <RotateCw className={cn('size-4', refreshing && 'animate-spin')} />
          {t('plugins.settings.reload')}
        </Button>
      </div>

      {registry.plugins.length === 0 && registry.failures.length === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center">
          <Package className="mx-auto mb-2 size-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">{t('plugins.settings.emptyTitle')}</p>
        </div>
      )}

      {plugins.length > 0 && (
        <div className="space-y-2">
          {plugins.map(plugin => (
            <PluginCard
              key={plugin.id}
              plugin={plugin}
              providersLocked={registry.providersLocked}
              expanded={expandedId === plugin.id}
              onToggle={() => setExpandedId(prev => (prev === plugin.id ? null : plugin.id))}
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
        </div>
      )}

      {registry.pluginsDir && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <FolderOpen className="size-3.5 shrink-0" />
          <code className="break-all font-mono">{registry.pluginsDir}</code>
        </p>
      )}
    </div>
  );
}

function PluginCard({
  plugin,
  providersLocked,
  expanded,
  onToggle,
  onSwitchToModelsTab,
}: {
  plugin: InstalledPlugin;
  providersLocked: boolean;
  expanded: boolean;
  onToggle: () => void;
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
  const hasProviderCapability = capabilities.includes('text') || capabilities.includes('image');
  const isBaseUrlReadOnly = Boolean(providersLocked || !isPluginBaseUrlEditable(plugin));

  // 直接以 store 为唯一数据源，不另存一份草稿：草稿要用 effect 回填，
  // 而那会在另一个标签页改凭据时打断正在输入的内容。
  const credential = useMemo(
    () => getPluginCredential(plugin),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- credentialVersion 是外部 store 的变更信号
    [plugin, credentialVersion],
  );

  const sponsor = plugin.sponsor;
  const sponsorSummary = sponsor?.summary?.trim() || '';
  const highlights = sponsor?.highlights?.filter(Boolean) || [];
  const perks = typeof sponsor?.perks === 'string' ? sponsor.perks : sponsor?.perks || null;
  const perksText = typeof perks === 'string' ? perks : perks?.description || '';
  const perksCode = typeof perks === 'object' && perks ? perks.code || '' : '';
  const perksUrl = typeof perks === 'object' && perks ? perks.url || '' : '';
  const perksTitle = typeof perks === 'object' && perks ? perks.title || '' : '';
  const sponsorLinks = [
    ...(sponsor?.links || []),
    ...(plugin.homepage ? [{ label: t('common.homepage'), url: plugin.homepage }] : []),
    ...(plugin.credential.helpUrl ? [{ label: t('plugins.settings.credentialHelp'), url: plugin.credential.helpUrl }] : []),
  ];
  const presets = plugin.provider?.presetModels ?? [];
  const presetCount = presets.length;
  const mediaLimits = (Object.keys(plugin.media || {}) as Array<'images' | 'videos' | 'audios'>)
    .filter(kind => typeof plugin.media?.[kind]?.maxCount === 'number');

  return (
    <div className="rounded-xl border border-border bg-card/60">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-muted/40"
      >
        <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
          <span className="truncate">{plugin.name}</span>
          <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground">v{plugin.version}</span>
          {sponsor?.badge && (
            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
              {sponsor.badge}
            </span>
          )}
          {capabilities.map(cap => (
            <span key={cap} className="shrink-0 whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
              {t(`plugins.capability.${cap}`)}
            </span>
          ))}
        </span>
        <ChevronDown
          className={cn('row-span-2 size-4 text-muted-foreground transition-transform duration-150', expanded && 'rotate-180')}
        />
        <span className="flex min-w-0 items-center gap-2">
          {plugin.description && (
            <span className="truncate text-xs text-muted-foreground">{plugin.description}</span>
          )}
          {hasVideo && !credential.apiKey && (
            <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-400">
              {t('plugins.settings.missingVideoKey')}
            </span>
          )}
        </span>
      </button>

      {expanded && (
        <div className="space-y-4 border-t px-3.5 py-3.5">
          <div className="grid gap-5 lg:grid-cols-2">
            {/* 左列：介绍、赞助商信息、元信息 */}
            <div className="min-w-0 space-y-3">
              <p className="text-xs leading-relaxed text-muted-foreground">{plugin.description}</p>
              {sponsorSummary && sponsorSummary !== plugin.description && (
                <p className="rounded-lg bg-primary/5 px-3 py-2 text-xs leading-relaxed text-foreground/80">
                  {sponsorSummary}
                </p>
              )}

              {highlights.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[11px] font-medium text-foreground">{t('plugins.settings.labelHighlights')}</p>
                  <ul className="space-y-1">
                    {highlights.map(item => (
                      <li key={item} className="flex gap-1.5 text-xs leading-relaxed text-muted-foreground">
                        <span className="mt-[7px] size-1 shrink-0 rounded-full bg-primary/60" aria-hidden />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {perks && (
                <div className="space-y-1 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs">
                  {perksTitle && <p className="font-medium text-foreground">{perksTitle}</p>}
                  {perksText && <p className="leading-relaxed text-muted-foreground">{perksText}</p>}
                  {perksCode && <p className="font-mono text-foreground">{perksCode}</p>}
                  {perksUrl && (
                    <a href={perksUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      {t('common.homepage')}
                      <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
              )}

              {sponsorLinks.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {[...new Map(sponsorLinks.map(link => [link.url, link])).values()].map(link => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-[11px] text-primary hover:bg-muted/40 hover:underline"
                    >
                      {link.label || link.url}
                      <ExternalLink className="size-3" />
                    </a>
                  ))}
                </div>
              )}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                <MetaItem label={t('plugins.settings.labelId')} mono>{plugin.id}</MetaItem>
                <MetaItem label={t('plugins.settings.labelVersion')}>{plugin.version}</MetaItem>
                {plugin.author && <MetaItem label={t('plugins.settings.labelAuthor')}>{plugin.author}</MetaItem>}
                {plugin.kind && <MetaItem label={t('plugins.settings.labelKind')} mono>{plugin.kind}</MetaItem>}
                <MetaItem label={t('plugins.settings.labelCapabilities')}>
                  {capabilities.map(cap => t(`plugins.capability.${cap}`)).join(' / ')}
                </MetaItem>
                {plugin.outputs.length > 0 && (
                  <MetaItem label={t('plugins.settings.labelOutputs')} mono>{plugin.outputs.join(', ')}</MetaItem>
                )}
                {plugin.credential.defaultBaseUrl && (
                  <MetaItem label={t('plugins.settings.labelDefaultUrl')} mono>{plugin.credential.defaultBaseUrl}</MetaItem>
                )}
                <MetaItem label={t('plugins.settings.labelEndpoint')}>
                  {isBaseUrlReadOnly ? t('plugins.settings.locked') : t('plugins.settings.labelEditable')}
                </MetaItem>
                {presetCount > 0 && (
                  <MetaItem label={t('plugins.settings.labelPresets')}>{presetCount}</MetaItem>
                )}
                {plugin.permissions?.hosts?.length ? (
                  <MetaItem label={t('plugins.settings.labelHosts')} mono>{plugin.permissions.hosts.join(', ')}</MetaItem>
                ) : null}
                {mediaLimits.length > 0 && (
                  <MetaItem label={t('plugins.settings.labelMedia')}>
                    {mediaLimits.map(kind => `${t(`plugins.settings.media.${kind}`)} ${plugin.media?.[kind]?.maxCount}`).join(' / ')}
                  </MetaItem>
                )}
              </dl>
            </div>

            {/* 右列：模型列表 */}
            <div className="min-w-0 space-y-1.5">
              <p className="text-[11px] font-medium text-foreground">
                {t('plugins.settings.labelModels', { count: plugin.models.length })}
              </p>
              {plugin.models.length === 0 && presetCount === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  {t('plugins.settings.noModels')}
                </p>
              ) : (
                <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-border/60 bg-muted/20 p-1.5">
                  {presets.filter(preset => !plugin.models.some(model => model.id === preset.modelId)).map(preset => <div key={preset.modelId} className="rounded-md px-2 py-1.5 text-xs">
                    <p className="font-medium">{preset.name || preset.modelId}</p>
                    <p className="break-all text-muted-foreground">{preset.modelId}</p>
                  </div>)}
                  {plugin.models.map(model => (
                    <div key={model.id} className="flex items-start justify-between gap-3 rounded-md px-2 py-1.5 text-[11px] transition-colors hover:bg-muted/50">
                      <div className="min-w-0">
                        <p className="flex min-w-0 items-baseline gap-1.5">
                          <span className="truncate font-medium text-foreground">{model.name || model.shortName || model.id}</span>
                          <span className="min-w-0 break-all font-mono text-[10px] text-muted-foreground">{model.id}</span>
                        </p>
                        {model.description && <p className="break-words text-muted-foreground">{model.description}</p>}
                      </div>
                      {model.price && (
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground/80">
                          {model.price.currency ? `${model.price.currency} ` : ''}{model.price.amount}
                          {t(model.price.unit === 'per-second' ? 'plugins.settings.pricePerSecond' : 'plugins.settings.pricePerCall')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {hasVideo && (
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
          )}

          {onSwitchToModelsTab && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onSwitchToModelsTab}
                className="gap-1"
              >
                {t(hasProviderCapability ? 'plugins.settings.goToModels' : 'plugins.settings.addInModels')}
                <ArrowRight className="size-3" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
