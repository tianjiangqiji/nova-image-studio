'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, ChevronUp, ExternalLink, Eye, EyeOff, HelpCircle, Lock, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { AGENT_REASONING_EFFORTS, EFFORT_KEYS, getAgentReasoningEfforts } from '@/lib/agent-model-capabilities';
import { getBuiltinImagePresetOptions, resolveDerivedImagePreset, type BuiltinImagePresetId } from '@/lib/nova-models';
import { FetchedModelsDialog } from '@/components/FetchedModelsDialog';
import { fetchUpstreamModels } from '@/lib/provider-models-client';
import {
  getPluginRegistryServerSnapshot,
  getPluginRegistrySnapshot,
  loadPluginRegistry,
  subscribePluginRegistry,
} from '@/lib/plugin-registry-client';
import {
  findMatchingPluginForUrl,
  getModelProviderPlugins,
  isPluginBaseUrlEditable,
  localizePlugin,
  pluginSupportsCapability,
  resolvePluginCapabilities,
  type InstalledPlugin,
} from '@/lib/plugin-schema';
import {
  TEXT_PROTOCOL_OPTIONS,
  addManualProviderModel,
  applyFetchedModelSelection,
  createProviderDraftFromPlugin,
  getProviderKindOptions,
  guessTextProtocol,
  isCompleteProvider,
  listProtocolForKind,
  normalizeProviderBaseUrl,
  providerModelRowId,
  setProviderModelUse,
  type ModelUse,
  type ProviderConfig,
  type ProviderKind,
} from '@/lib/provider-registry';
import type { TextProviderProtocol } from '@/lib/nova-text-protocol';
import { useI18n } from '@/lib/i18n';

interface ProviderSettingsPanelProps {
  providers: ProviderConfig[];
  selectedProviderId: string;
  providersLocked?: boolean;
  onChange: (providers: ProviderConfig[] | ((prev: ProviderConfig[]) => ProviderConfig[])) => void;
  onSelect: (id: string) => void;
  /** 内置供应商卡片区是否展开（由设置弹层控制并记忆） */
  builtinExpanded?: boolean;
  onCollapseBuiltin?: () => void;
}

export function ProviderSettingsPanel({
  providers,
  selectedProviderId,
  providersLocked = false,
  onChange,
  onSelect,
  builtinExpanded = false,
  onCollapseBuiltin,
}: ProviderSettingsPanelProps) {
  const { locale, t } = useI18n();
  const [showApiKey, setShowApiKey] = useState(false);
  const [manualModelId, setManualModelId] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchDialogData, setFetchDialogData] = useState<{
    providerId: string;
    fetchedIds: string[];
  } | null>(null);
  const [providerToDelete, setProviderToDelete] = useState<ProviderConfig | null>(null);
  const builtinScrollRef = useRef<HTMLDivElement>(null);
  const dragScrollRef = useRef({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
    suppressClick: false,
  });
  const apiKeyInputRef = useRef<HTMLInputElement>(null);

  const pluginRegistry = useSyncExternalStore(
    subscribePluginRegistry,
    getPluginRegistrySnapshot,
    getPluginRegistryServerSnapshot,
  );
  useEffect(() => {
    void loadPluginRegistry();
  }, []);

  const locked = Boolean(providersLocked || pluginRegistry.providersLocked);
  const providerPlugins = useMemo(
    () => getModelProviderPlugins(pluginRegistry.plugins).map(p => localizePlugin(p, locale)),
    [locale, pluginRegistry.plugins],
  );
  const providerKindOptions = useMemo(() => getProviderKindOptions(locale), [locale]);

  const selected = providers.find((provider) => provider.id === selectedProviderId) || null;
  const linkedPlugin = useMemo(() => {
    if (!selected) return null;
    return (
      (selected.pluginId ? providerPlugins.find((p) => p.id === selected.pluginId) : null) ||
      findMatchingPluginForUrl(providerPlugins, selected.baseUrl, ['text', 'image'])
    );
  }, [providerPlugins, selected]);

  const isExternalWhileLocked = Boolean(locked && selected && !linkedPlugin);
  const isBaseUrlReadOnly = Boolean(
    locked || (linkedPlugin && !isPluginBaseUrlEditable(linkedPlugin)),
  );

  const updateSelected = (patch: Partial<ProviderConfig> | ((current: ProviderConfig) => ProviderConfig)) => {
    if (!selected) return;
    const id = selected.id;
    onChange((prev) => prev.map((provider) => {
      if (provider.id !== id) return provider;
      return typeof patch === 'function' ? patch(provider) : { ...provider, ...patch };
    }));
  };


  const handleUsePluginProvider = (plugin: InstalledPlugin) => {
    // 内置供应商不允许重复添加：已存在该插件的供应商时直接选中它。
    const existing = providers.find(p => p.pluginId === plugin.id) ?? providers.find(p => !p.pluginId && normalizeProviderBaseUrl(p.baseUrl) === normalizeProviderBaseUrl(plugin.credential.defaultBaseUrl));
    if (existing) {
      onSelect(existing.id);
      requestAnimationFrame(() => apiKeyInputRef.current?.focus());
      return;
    }
    const draft = createProviderDraftFromPlugin(plugin);
    onChange((prev) => [...prev, draft]);
    onSelect(draft.id);
    requestAnimationFrame(() => apiKeyInputRef.current?.focus());
  };

  const handleDelete = (id: string) => {
    onChange((prev) => {
      const next = prev.filter((provider) => provider.id !== id);
      if (selectedProviderId === id) onSelect(next[0]?.id || '');
      return next;
    });
  };

  const handleFetch = async () => {
    if (!selected) return;
    const hasBaseUrl = Boolean(selected.baseUrl.trim());
    const hasApiKey = Boolean(selected.apiKey.trim());
    if (!hasBaseUrl && !hasApiKey) {
      setFetchError(t('provider.fetchMissingCreds'));
      return;
    }
    if (!hasBaseUrl) {
      setFetchError(t('provider.fetchMissingBaseUrl'));
      return;
    }
    if (!hasApiKey) {
      setFetchError(t('provider.fetchMissingApiKey'));
      return;
    }
    setFetching(true);
    setFetchError(null);
    try {
      const protocol = linkedPlugin?.provider?.listProtocol || listProtocolForKind(selected.kind);
      const ids = await fetchUpstreamModels({
        baseUrl: selected.baseUrl,
        apiKey: selected.apiKey,
        protocol,
      });
      setFetchDialogData({ providerId: selected.id, fetchedIds: ids });
    } catch (error) {
      setFetchError(error instanceof Error ? error.message : t('provider.fetchFailed'));
    } finally {
      setFetching(false);
    }
  };

  const handleAddManual = () => {
    if (!selected) return;
    const rules = linkedPlugin?.provider?.modelRules;
    updateSelected((current) => addManualProviderModel(current, manualModelId, rules));
    setManualModelId('');
  };

  return (
    <div className="space-y-4">
      {providerPlugins.length > 0 && builtinExpanded && (
        <div className="space-y-2 rounded-xl border border-border bg-card/60 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">{t('provider.builtinProviders')}</p>
            {onCollapseBuiltin && (
              <Button variant="ghost" size="icon-sm" onClick={onCollapseBuiltin} title={t('provider.collapseBuiltin')} aria-label={t('provider.collapseBuiltin')}>
                <ChevronUp className="w-4 h-4" />
              </Button>
            )}
          </div>
            <div
              ref={builtinScrollRef}
              onPointerDown={(event) => {
                if (event.button !== 0 || !builtinScrollRef.current) return;
                dragScrollRef.current = {
                  active: true,
                  startX: event.clientX,
                  scrollLeft: builtinScrollRef.current.scrollLeft,
                  moved: false,
                  suppressClick: false,
                };
              }}
              onPointerMove={(event) => {
                const state = dragScrollRef.current;
                const container = builtinScrollRef.current;
                if (!state.active || !container) return;
                const deltaX = event.clientX - state.startX;
                if (!state.moved && Math.abs(deltaX) > 4) {
                  state.moved = true;
                  container.setPointerCapture(event.pointerId);
                }
                if (state.moved) {
                  container.scrollLeft = state.scrollLeft - deltaX;
                }
              }}
              onPointerUp={(event) => {
                const state = dragScrollRef.current;
                const container = builtinScrollRef.current;
                if (!state.active) return;
                state.active = false;
                if (container && container.hasPointerCapture(event.pointerId)) {
                  container.releasePointerCapture(event.pointerId);
                }
                if (state.moved) {
                  state.suppressClick = true;
                  requestAnimationFrame(() => {
                    dragScrollRef.current.suppressClick = false;
                  });
                }
              }}
              onPointerCancel={(event) => {
                const container = builtinScrollRef.current;
                dragScrollRef.current.active = false;
                if (container && container.hasPointerCapture(event.pointerId)) {
                  container.releasePointerCapture(event.pointerId);
                }
              }}
              onClickCapture={(event) => {
                if (dragScrollRef.current.suppressClick) {
                  event.preventDefault();
                  event.stopPropagation();
                  dragScrollRef.current.suppressClick = false;
                }
              }}
              className="flex gap-2.5 overflow-x-auto pb-1.5 select-none cursor-grab active:cursor-grabbing"
            >
              {providerPlugins.map((plugin) => {
                const caps = resolvePluginCapabilities(plugin);
                const configuredCount = providers.filter(
                  (p) => p.pluginId === plugin.id || (!p.pluginId && normalizeProviderBaseUrl(p.baseUrl) === normalizeProviderBaseUrl(plugin.credential.defaultBaseUrl)),
                ).length;
                return (
                  <button
                    key={plugin.id}
                    type="button"
                    onClick={() => handleUsePluginProvider(plugin)}
                    className="group w-56 shrink-0 flex flex-col items-start gap-1.5 rounded-lg border bg-background p-2.5 text-left transition-colors hover:border-primary/60 hover:bg-primary/5"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="font-medium text-sm text-foreground truncate">{plugin.name}</span>
                      {plugin.sponsor?.badge && (
                        <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          {plugin.sponsor.badge}
                        </span>
                      )}
                    </div>
                    {plugin.description && (
                      <p className="text-[11px] text-muted-foreground line-clamp-2">{plugin.description}</p>
                    )}
                    <div className="mt-auto flex w-full flex-wrap items-center justify-between gap-1 pt-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {caps.map((cap) => (
                          <span
                            key={cap}
                            className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                          >
                            {t(`plugins.capability.${cap}`)}
                          </span>
                        ))}
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-[11px] text-primary group-hover:underline">
                        {configuredCount > 0 ? t('provider.selectOrAddKey') : t('provider.quickConnect')}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[220px_minmax(0,1fr)]">
        <div className="space-y-2">
          {providers.filter(provider => Boolean(provider.pluginId) || provider.id === selectedProviderId).map((provider) => {
            const isSelected = selectedProviderId === provider.id;
            return (
              <div
                key={provider.id}
                className={`group flex items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                  isSelected ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect(provider.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="font-medium truncate">{provider.name || t('provider.unnamedProvider')}</div>
                  <div className="text-xs text-muted-foreground">
                    {isCompleteProvider(provider) ? t('provider.modelCount', { count: provider.models.length }) : t('provider.incomplete')}
                  </div>
                </button>
                <button
                  type="button"
                  title={t('provider.deleteProvider')}
                  aria-label={t('provider.deleteProvider')}
                  onClick={(e) => {
                    e.stopPropagation();
                    setProviderToDelete(provider);
                  }}
                  className="ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>

        {selected && (
          <div className="min-w-0 space-y-4">
            {isExternalWhileLocked && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  {t('provider.externalLockedWarning')}
                </div>
              </div>
            )}

            {linkedPlugin?.sponsor && (
              <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{linkedPlugin.name}</span>
                    {linkedPlugin.sponsor.badge && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        {linkedPlugin.sponsor.badge}
                      </span>
                    )}
                    {pluginSupportsCapability(linkedPlugin, 'video') && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {t('provider.videoKeyHint')}
                      </span>
                    )}
                  </div>
                  {linkedPlugin.sponsor.links && linkedPlugin.sponsor.links.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {linkedPlugin.sponsor.links.map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                        >
                          {link.label}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
                {linkedPlugin.sponsor.summary && (
                  <p className="text-muted-foreground leading-relaxed">{linkedPlugin.sponsor.summary}</p>
                )}
                {linkedPlugin.sponsor.highlights && linkedPlugin.sponsor.highlights.length > 0 && (
                  <ul className="space-y-0.5 text-[11px] text-muted-foreground list-disc list-inside">
                    {linkedPlugin.sponsor.highlights.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
                {linkedPlugin.sponsor.perks && (
                  <div className="flex flex-wrap items-center gap-2 rounded-md bg-background/80 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                    {typeof linkedPlugin.sponsor.perks === 'string' ? (
                      <span>{linkedPlugin.sponsor.perks}</span>
                    ) : (
                      <>
                        {linkedPlugin.sponsor.perks.title && (
                          <span className="font-medium text-foreground">{linkedPlugin.sponsor.perks.title}:</span>
                        )}
                        {linkedPlugin.sponsor.perks.description && (
                          <span>{linkedPlugin.sponsor.perks.description}</span>
                        )}
                        {linkedPlugin.sponsor.perks.code && (
                          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                            {linkedPlugin.sponsor.perks.code}
                          </code>
                        )}
                        {linkedPlugin.sponsor.perks.url && (
                          <a
                            href={linkedPlugin.sponsor.perks.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            {t('common.openLink')}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-xs text-muted-foreground">{t('provider.providerName')}</label>
                <Input value={selected.name} onChange={(event) => updateSelected({ name: event.target.value })} />
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <label className="text-xs text-muted-foreground">{t('provider.providerKind')}</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                        title={t('provider.providerKindHelpTitle')}
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-64 p-3 text-xs leading-relaxed text-muted-foreground shadow-md" align="start">
                      {t('provider.providerKindHelpDesc')}
                    </PopoverContent>
                  </Popover>
                </div>
                <Select
                  value={selected.kind}
                  onValueChange={(value) => updateSelected({ kind: value as ProviderKind })}
                  options={providerKindOptions}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-muted-foreground">{t('provider.baseUrl')}</label>
                  {isBaseUrlReadOnly && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Lock className="w-3 h-3" />
                      {t('provider.locked')}
                    </span>
                  )}
                </div>
                <Input
                  value={selected.baseUrl}
                  readOnly={isBaseUrlReadOnly}
                  disabled={isBaseUrlReadOnly}
                  placeholder="https://api.example.com/v1"
                  onChange={(event) => updateSelected({ baseUrl: event.target.value })}
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs text-muted-foreground">{t('provider.apiKey')}</label>
                <div className="relative">
                  <Input
                    ref={apiKeyInputRef}
                    type={showApiKey ? 'text' : 'password'}
                    value={selected.apiKey}
                    placeholder={linkedPlugin ? t('provider.apiKeyPluginPlaceholder', { name: linkedPlugin.name }) : ''}
                    onChange={(event) => updateSelected({ apiKey: event.target.value })}
                    className="pr-8"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center w-6 h-6 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    tabIndex={-1}
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="default" className="h-8 gap-2" onClick={handleFetch} disabled={fetching}>
                <RefreshCw className={`w-4 h-4 ${fetching ? 'animate-spin' : ''}`} />
                {fetching ? t('provider.fetchingModels') : t('provider.fetchModels')}
              </Button>
              <Input
                className="h-8 max-w-xs"
                value={manualModelId}
                placeholder={t('provider.manualModelPlaceholder')}
                onChange={(event) => setManualModelId(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleAddManual();
                  }
                }}
              />
              <Button variant="outline" size="default" className="h-8" onClick={handleAddManual}>{t('common.add')}</Button>
            </div>

            {fetchError && (
              <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{fetchError}</div>
            )}

            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium whitespace-nowrap">{t('provider.colModelId')}</th>
                    <th className="px-3 py-2 text-left font-medium whitespace-nowrap">{t('provider.colAlias')}</th>
                    <th className="px-3 py-2 text-center font-medium whitespace-nowrap">{t('provider.colType')}</th>
                    <th className="px-3 py-2 text-left font-medium whitespace-nowrap">{t('provider.colProtocol')}</th>
                    <th className="sticky right-0 z-10 w-16 border-l bg-muted px-3 py-2 whitespace-nowrap" />
                  </tr>
                </thead>
                <tbody>
                  {selected.models.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-xs text-muted-foreground">
                        {t('provider.emptyModels')}
                      </td>
                    </tr>
                  )}
                  {selected.models.map((entry) => {
                    const rowId = providerModelRowId(entry);
                    const isImage = entry.uses.includes('image');
                    const isText = entry.uses.includes('text');
                    const isNonTextOrImage = !isImage && !isText;
                    const effectiveImageKind = entry.imageProtocol === 'google' ? 'google' : selected.kind;
                    return (
                    <tr key={rowId} className="border-t">
                      <td className="px-3 py-2 min-w-44 whitespace-nowrap">
                        <div className="font-medium">{entry.modelId}</div>
                        {entry.manual && <div className="text-[11px] text-muted-foreground">{t('provider.manualAdded')}</div>}
                      </td>
                      <td className="px-3 py-2 min-w-40">
                        <Input
                          value={entry.name}
                          placeholder={entry.modelId}
                          onChange={(event) => {
                            const name = event.target.value;
                            updateSelected((current) => ({
                              ...current,
                              models: current.models.map((item) => (
                                providerModelRowId(item) === rowId ? { ...item, name } : item
                              )),
                            }));
                          }}
                        />
                      </td>
                      <td className="px-3 py-2 min-w-28 text-center whitespace-nowrap">
                        {isNonTextOrImage ? (
                          <span className="inline-flex rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                            {entry.uses.includes('video') ? t('plugins.capability.video') : t('plugins.capability.audio')}
                          </span>
                        ) : (
                          <div className="inline-flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateSelected((current) => setProviderModelUse(current, rowId, 'text'))}
                              className={`text-xs select-none transition-colors ${
                                !isImage ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {t('plugins.capability.text')}
                            </button>
                            <Switch
                              checked={isImage}
                              onCheckedChange={(checked) => {
                                const nextUse: ModelUse = checked ? 'image' : 'text';
                                updateSelected((current) => setProviderModelUse(current, rowId, nextUse));
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => updateSelected((current) => setProviderModelUse(current, rowId, 'image'))}
                              className={`text-xs select-none transition-colors ${
                                isImage ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {t('plugins.capability.image')}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 min-w-56 whitespace-nowrap">
                        {isNonTextOrImage ? (
                          <span className="text-xs text-muted-foreground">
                            {entry.uses.includes('video')
                              ? t('provider.videoModelHint')
                              : t('provider.audioModelHint')}
                          </span>
                        ) : isImage ? (
                          <Select
                            value={resolveDerivedImagePreset(effectiveImageKind, entry.modelId, entry.builtinPreset)}
                            onValueChange={(value) => {
                              const nextPreset = value as BuiltinImagePresetId;
                              updateSelected((current) => ({
                                ...current,
                                models: current.models.map((item) => (
                                  providerModelRowId(item) === rowId
                                    ? {
                                        ...item,
                                        builtinPreset: nextPreset,
                                        imageProtocol:
                                          nextPreset === 'antigravity-gemini-image'
                                            ? 'openai'
                                            : nextPreset.startsWith('gemini-') && item.imageProtocol === 'google'
                                              ? 'google'
                                              : undefined,
                                      }
                                    : item
                                )),
                              }));
                            }}
                            options={getBuiltinImagePresetOptions()}
                          />
                        ) : (
                          <Select
                            value={entry.textProtocol || guessTextProtocol(selected.kind, entry.modelId)}
                            onValueChange={(value) => {
                              updateSelected((current) => ({
                                ...current,
                                models: current.models.map((item) => (
                                  providerModelRowId(item) === rowId ? { ...item, textProtocol: value as TextProviderProtocol } : item
                                )),
                              }));
                            }}
                            options={TEXT_PROTOCOL_OPTIONS}
                          />
                        )}
                      </td>
                      <td className="sticky right-0 z-10 border-l bg-background px-3 py-2 text-right whitespace-nowrap">
                        {isText && (
                          <Popover>
                            <PopoverTrigger aria-label={`${entry.name} · ${t('agent.reasoningSettings')}`} title={t('agent.reasoningSettings')} className="mr-2 inline-flex size-8 items-center justify-center rounded-md hover:bg-muted">
                              <Settings2 className="size-4" aria-hidden />
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-[min(20rem,calc(100vw-2rem))] space-y-3 p-4">
                              <p className="font-medium">{t('agent.reasoningSettings')}</p>
                              <fieldset className="space-y-2">
                                <legend className="text-xs font-medium">{t('agent.reasoningEffortTitle')}</legend>
                                {AGENT_REASONING_EFFORTS.map(effort => (
                                  <label key={effort} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
                                    <input
                                      type="checkbox"
                                      className="size-4 accent-primary"
                                      checked={getAgentReasoningEfforts(entry.textProtocol || guessTextProtocol(selected.kind, entry.modelId), entry.modelId, entry.reasoningEfforts).includes(effort)}
                                      onChange={event => {
                                        const checked = event.target.checked;
                                        updateSelected(current => ({
                                          ...current,
                                          models: current.models.map(item => providerModelRowId(item) === rowId ? {
                                            ...item,
                                            reasoningEfforts: AGENT_REASONING_EFFORTS.filter(option => option === effort ? checked : getAgentReasoningEfforts(item.textProtocol || guessTextProtocol(current.kind, item.modelId), item.modelId, item.reasoningEfforts).includes(option)),
                                          } : item),
                                        }));
                                      }}
                                    />
                                    {t(EFFORT_KEYS[effort])}
                                  </label>
                                ))}
                              </fieldset>
                            </PopoverContent>
                          </Popover>
                        )}
                        {isImage && (
                          <Popover>
                            <PopoverTrigger
                              aria-label={`${entry.name} · ${t('provider.imageModelSettings')}`}
                              title={t('provider.imageModelSettings')}
                              className={`mr-2 inline-flex size-8 items-center justify-center rounded-md hover:bg-muted ${
                                entry.omitResponseFormat ? 'text-primary' : ''
                              }`}
                            >
                              <Settings2 className="size-4" aria-hidden />
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] space-y-3 p-4 text-left whitespace-normal">
                              <p className="font-medium">{t('provider.imageModelSettings')}</p>
                              <div className="flex items-start justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="text-sm font-medium">{t('provider.omitResponseFormat')}</div>
                                  <p className="text-xs leading-relaxed text-muted-foreground">
                                    {t('provider.omitResponseFormatDesc')}
                                  </p>
                                </div>
                                <Switch
                                  aria-label={t('provider.omitResponseFormat')}
                                  checked={Boolean(entry.omitResponseFormat)}
                                  onCheckedChange={(checked) => {
                                    updateSelected((current) => ({
                                      ...current,
                                      models: current.models.map((item) => (
                                        providerModelRowId(item) === rowId
                                          ? { ...item, omitResponseFormat: checked || undefined }
                                          : item
                                      )),
                                    }));
                                  }}
                                />
                              </div>
                            </PopoverContent>
                          </Popover>
                        )}
                        <button
                          type="button"
                          className="whitespace-nowrap text-xs text-destructive hover:underline"
                          onClick={() => updateSelected((current) => ({
                            ...current,
                            models: current.models.filter((item) => providerModelRowId(item) !== rowId),
                          }))}
                        >
                          {t('common.delete')}
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <Dialog open={Boolean(providerToDelete)} onOpenChange={(open) => { if (!open) setProviderToDelete(null); }}>
        <DialogContent className="sm:max-w-md z-[60]" overlayClassName="bg-black/30">
          <DialogHeader>
            <DialogTitle>{t('provider.deleteDialogTitle')}</DialogTitle>
            <DialogDescription>
              {t('provider.deleteDialogDesc', {
                name: providerToDelete?.name || t('provider.unnamedProvider'),
                count: providerToDelete?.models.length || 0,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex justify-end gap-2">
            <Button variant="outline" size="default" onClick={() => setProviderToDelete(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              size="default"
              onClick={() => {
                if (providerToDelete) {
                  handleDelete(providerToDelete.id);
                  setProviderToDelete(null);
                }
              }}
            >
              {t('provider.confirmDelete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {(() => {
        if (!fetchDialogData) return null;
        const targetProvider = providers.find((p) => p.id === fetchDialogData.providerId) || null;
        if (!targetProvider) return null;
        const targetPlugin =
          (targetProvider.pluginId ? providerPlugins.find((p) => p.id === targetProvider.pluginId) : null) ||
          findMatchingPluginForUrl(providerPlugins, targetProvider.baseUrl, ['text', 'image']);
        return (
          <FetchedModelsDialog
            open
            providerName={targetProvider.name}
            fetchedIds={fetchDialogData.fetchedIds}
            existingModels={targetProvider.models}
            modelRules={targetPlugin?.provider?.modelRules}
            onClose={() => setFetchDialogData(null)}
            onConfirm={(selectedNewIds, removeRowIds) => {
              const rules = targetPlugin?.provider?.modelRules;
              onChange((prev) =>
                prev.map((provider) =>
                  provider.id === targetProvider.id
                    ? {
                        ...provider,
                        models: applyFetchedModelSelection(
                          provider.models,
                          selectedNewIds,
                          removeRowIds,
                          rules,
                        ),
                      }
                    : provider,
                ),
              );
              setFetchDialogData(null);
            }}
          />
        );
      })()}
    </div>
  );
}
