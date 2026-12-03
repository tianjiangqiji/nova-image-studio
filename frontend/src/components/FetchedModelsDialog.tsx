'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, Trash2 } from 'lucide-react';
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
import type { PluginModelRule } from '@/lib/plugin-schema';
import {
  buildFetchedModelSyncPlan,
  type ModelUse,
  type ProviderModelEntry,
} from '@/lib/provider-registry';
import { useI18n } from '@/lib/i18n';

function matchesModelFilter(
  entry: ProviderModelEntry,
  prefix: string,
  activePrefix: string,
  normalizedQuery: string,
): boolean {
  if (activePrefix !== 'all' && prefix !== activePrefix) return false;
  if (!normalizedQuery) return true;
  return (
    entry.modelId.toLowerCase().includes(normalizedQuery)
    || entry.name.toLowerCase().includes(normalizedQuery)
    || prefix.includes(normalizedQuery)
  );
}

interface FetchedModelsDialogProps {
  open: boolean;
  providerName: string;
  fetchedIds: string[];
  existingModels: ProviderModelEntry[];
  modelRules?: PluginModelRule[];
  onClose: () => void;
  onConfirm: (selectedNewIds: string[], removeRowIds: string[]) => void;
}

export function FetchedModelsDialog({
  open,
  providerName,
  fetchedIds,
  existingModels,
  modelRules,
  onClose,
  onConfirm,
}: FetchedModelsDialogProps) {
  const { locale, t } = useI18n();
  const useLabels: Record<ModelUse, string> = {
    text: t('plugins.capability.text'),
    image: t('plugins.capability.image'),
    video: t('plugins.capability.video'),
    audio: t('plugins.capability.audio'),
  };
  const [search, setSearch] = useState('');
  const [activePrefix, setActivePrefix] = useState<string>('all');
  const [selectedNewIds, setSelectedNewIds] = useState<Set<string>>(() => new Set());
  const [removeRowIds, setRemoveRowIds] = useState<Set<string>>(() => new Set());
  const [syncedExpanded, setSyncedExpanded] = useState(true);

  const plan = useMemo(
    () => buildFetchedModelSyncPlan(existingModels, fetchedIds, modelRules),
    [existingModels, fetchedIds, modelRules],
  );

  const prefixes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of [...plan.removed, ...plan.added, ...plan.synced]) {
      if (!item.prefix) continue;
      counts.set(item.prefix, (counts.get(item.prefix) || 0) + 1);
    }
    return [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }))
      .map(([prefix, count]) => ({ prefix, count }));
  }, [plan]);

  const normalizedQuery = search.trim().toLowerCase();

  const visibleRemoved = useMemo(
    () => plan.removed.filter((item) => matchesModelFilter(item.entry, item.prefix, activePrefix, normalizedQuery)),
    [plan.removed, activePrefix, normalizedQuery],
  );
  const visibleAdded = useMemo(
    () => plan.added.filter((item) => matchesModelFilter(item.entry, item.prefix, activePrefix, normalizedQuery)),
    [plan.added, activePrefix, normalizedQuery],
  );
  const visibleSynced = useMemo(
    () => plan.synced.filter((item) => matchesModelFilter(item.entry, item.prefix, activePrefix, normalizedQuery)),
    [plan.synced, activePrefix, normalizedQuery],
  );

  const toggleNewModel = (modelId: string) => {
    setSelectedNewIds((prev) => {
      const next = new Set(prev);
      if (next.has(modelId)) next.delete(modelId);
      else next.add(modelId);
      return next;
    });
  };

  const toggleRemoveRow = (rowId: string) => {
    setRemoveRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const allVisibleNewSelected = visibleAdded.length > 0
    && visibleAdded.every((item) => selectedNewIds.has(item.entry.modelId));

  const toggleSelectAllVisibleNew = () => {
    setSelectedNewIds((prev) => {
      const next = new Set(prev);
      if (allVisibleNewSelected) {
        for (const item of visibleAdded) next.delete(item.entry.modelId);
      } else {
        for (const item of visibleAdded) next.add(item.entry.modelId);
      }
      return next;
    });
  };

  const allVisibleRemovedSelected = visibleRemoved.length > 0
    && visibleRemoved.every((item) => removeRowIds.has(item.rowId));

  const toggleSelectAllVisibleRemoved = () => {
    setRemoveRowIds((prev) => {
      const next = new Set(prev);
      if (allVisibleRemovedSelected) {
        for (const item of visibleRemoved) next.delete(item.rowId);
      } else {
        for (const item of visibleRemoved) next.add(item.rowId);
      }
      return next;
    });
  };

  const totalModelsCount = plan.removed.length + plan.added.length + plan.synced.length;
  const hasPendingChanges = selectedNewIds.size > 0 || removeRowIds.size > 0;

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogContent
        className="flex max-h-[100dvh] flex-col overflow-hidden p-0 pt-0 gap-0 sm:max-h-[88vh] sm:max-w-[min(56rem,calc(100vw-2rem))] z-[60]"
        overlayClassName="bg-black/35"
      >
        <DialogHeader className="shrink-0 border-b p-4 pb-3 pr-10">
          <DialogTitle>{t('fetchedModels.title', { providerName: providerName || t('provider.unnamedProvider') })}</DialogTitle>
          <DialogDescription>
            {t('fetchedModels.description', { count: fetchedIds.length })}
          </DialogDescription>
        </DialogHeader>

        <div className="shrink-0 space-y-2.5 border-b bg-muted/20 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('fetchedModels.searchPlaceholder')}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="rounded bg-amber-500/10 px-2 py-0.5 text-amber-700 dark:text-amber-300">
                {t('fetchedModels.badgeRemoved', { count: plan.removed.length })}
              </span>
              <span className="rounded bg-primary/10 px-2 py-0.5 text-primary">
                {t('fetchedModels.badgeAdded', { count: plan.added.length })}
              </span>
              <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground">
                {t('fetchedModels.badgeSynced', { count: plan.synced.length })}
              </span>
            </div>
          </div>

          {prefixes.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setActivePrefix('all')}
                className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                  activePrefix === 'all'
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                }`}
              >
                {t('fetchedModels.allPrefixes', { count: totalModelsCount })}
              </button>
              {prefixes.map(({ prefix, count }) => (
                <button
                  key={prefix}
                  type="button"
                  onClick={() => setActivePrefix((prev) => (prev === prefix ? 'all' : prefix))}
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                    activePrefix === prefix
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {prefix} ({count})
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
          {/* 1. 已添加但云端已被删除的模型 */}
          <section className="rounded-lg border overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-amber-500/10 px-3 py-2">
              <div className="flex items-center gap-2 text-xs">
                <Trash2 className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
                <span className="font-medium text-foreground">{t('fetchedModels.sectionRemoved')}</span>
                <span className="rounded bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {visibleRemoved.length}{visibleRemoved.length !== plan.removed.length ? ` / ${plan.removed.length}` : ''}
                </span>
                <span className="hidden sm:inline text-[11px] text-muted-foreground">
                  {t('fetchedModels.sectionRemovedHint')}
                </span>
              </div>
              {visibleRemoved.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={toggleSelectAllVisibleRemoved}
                >
                  {allVisibleRemovedSelected ? t('fetchedModels.unselectAllRemoved') : t('fetchedModels.selectAllRemoved')}
                </Button>
              )}
            </div>
            {visibleRemoved.length === 0 ? (
              <div className="px-3 py-3 text-xs text-muted-foreground">
                {plan.removed.length === 0 ? t('fetchedModels.emptyRemoved') : t('fetchedModels.emptyFiltered')}
              </div>
            ) : (
              <div className="divide-y max-h-56 overflow-y-auto">
                {visibleRemoved.map(({ rowId, prefix, entry }) => {
                  const markedForRemoval = removeRowIds.has(rowId);
                  return (
                    <label
                      key={rowId}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs transition-colors ${
                        markedForRemoval ? 'bg-destructive/5' : 'hover:bg-muted/40'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={markedForRemoval}
                          onChange={() => toggleRemoveRow(rowId)}
                          className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-destructive"
                        />
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {prefix}
                        </span>
                        <span className="truncate font-mono font-medium text-foreground">{entry.modelId}</span>
                        {entry.name && entry.name !== entry.modelId && (
                          <span className="truncate text-muted-foreground">({entry.name})</span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {entry.uses.map((use) => (
                          <span key={use} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {useLabels[use]}
                          </span>
                        ))}
                        <span className={`text-[11px] ${markedForRemoval ? 'text-destructive font-medium' : 'text-amber-700 dark:text-amber-300'}`}>
                          {markedForRemoval ? t('fetchedModels.willRemove') : t('fetchedModels.keep')}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2. 新获取的模型 */}
          <section className="rounded-lg border overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-primary/5 px-3 py-2">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-medium text-foreground">{t('fetchedModels.sectionAdded')}</span>
                <span className="rounded bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {visibleAdded.length}{visibleAdded.length !== plan.added.length ? ` / ${plan.added.length}` : ''}
                </span>
                {selectedNewIds.size > 0 && (
                  <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                    {t('fetchedModels.selectedCount', { count: selectedNewIds.size })}
                  </span>
                )}
              </div>
              {plan.added.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {visibleAdded.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={toggleSelectAllVisibleNew}
                    >
                      {allVisibleNewSelected
                        ? t('fetchedModels.unselectAllNew', { count: visibleAdded.length })
                        : t('fetchedModels.selectAllNew', { count: visibleAdded.length })}
                    </Button>
                  )}
                  {selectedNewIds.size > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setSelectedNewIds(new Set())}
                    >
                      {t('fetchedModels.clearSelected')}
                    </Button>
                  )}
                </div>
              )}
            </div>
            {visibleAdded.length === 0 ? (
              <div className="px-3 py-3 text-xs text-muted-foreground">
                {plan.added.length === 0 ? t('fetchedModels.emptyAdded') : t('fetchedModels.emptyFilteredAdded')}
              </div>
            ) : (
              <div className="divide-y max-h-72 overflow-y-auto">
                {visibleAdded.map(({ prefix, entry }) => {
                  const checked = selectedNewIds.has(entry.modelId);
                  return (
                    <label
                      key={entry.modelId}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs transition-colors ${
                        checked ? 'bg-primary/5' : 'hover:bg-muted/40'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleNewModel(entry.modelId)}
                          className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                        />
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {prefix}
                        </span>
                        <span className="truncate font-mono font-medium text-foreground">{entry.modelId}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {entry.uses.map((use) => (
                          <span key={use} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {useLabels[use]}
                          </span>
                        ))}
                        {entry.textProtocol && (
                          <span className="hidden sm:inline rounded bg-muted/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {entry.textProtocol}
                          </span>
                        )}
                        {entry.imageProtocol && (
                          <span className="hidden sm:inline rounded bg-muted/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {entry.imageProtocol}
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. 已添加且云端也能获取的模型 */}
          <section className="rounded-lg border overflow-hidden">
            <button
              type="button"
              onClick={() => setSyncedExpanded((prev) => !prev)}
              aria-expanded={syncedExpanded}
              className="flex w-full items-center justify-between gap-2 bg-muted/40 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/60"
            >
              <div className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="font-medium text-foreground">{t('fetchedModels.sectionSynced')}</span>
                <span className="rounded bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {visibleSynced.length}{visibleSynced.length !== plan.synced.length ? ` / ${plan.synced.length}` : ''}
                </span>
              </div>
              <ChevronDown
                className={`h-4 w-4 text-muted-foreground transition-transform duration-150 ${
                  syncedExpanded ? '' : '-rotate-90'
                }`}
              />
            </button>
            {syncedExpanded && (
              visibleSynced.length === 0 ? (
                <div className="border-t px-3 py-3 text-xs text-muted-foreground">
                  {plan.synced.length === 0 ? t('fetchedModels.emptySynced') : t('fetchedModels.emptyFiltered')}
                </div>
              ) : (
                <div className="divide-y border-t max-h-56 overflow-y-auto">
                  {visibleSynced.map(({ rowId, prefix, entry }) => (
                    <div
                      key={rowId}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-muted-foreground"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                          {prefix}
                        </span>
                        <span className="truncate font-mono text-foreground">{entry.modelId}</span>
                        {entry.name && entry.name !== entry.modelId && (
                          <span className="truncate">({entry.name})</span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {entry.uses.map((use) => (
                          <span key={use} className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                            {useLabels[use]}
                          </span>
                        ))}
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400">{t('fetchedModels.alreadyExists')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </section>
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="text-xs text-muted-foreground">
            {hasPendingChanges
              ? [
                  selectedNewIds.size > 0 ? t('fetchedModels.pendingAdd', { count: selectedNewIds.size }) : '',
                  removeRowIds.size > 0 ? t('fetchedModels.pendingRemove', { count: removeRowIds.size }) : '',
                ]
                  .filter(Boolean)
                  .join(locale === 'en' ? ', ' : '，')
              : t('fetchedModels.noPending')}
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="default" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              size="default"
              disabled={!hasPendingChanges}
              onClick={() => onConfirm([...selectedNewIds], [...removeRowIds])}
            >
              {t('fetchedModels.confirmSync')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
