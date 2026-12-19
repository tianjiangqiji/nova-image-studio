'use client';

import { PromptReferenceEditor } from '@/components/PromptReferenceEditor';
import { readMediaDuration } from '@/components/canvas/lib/media-storage';
import { nanoid } from 'nanoid';
import { ComposerReferences } from '@/components/workspace/ComposerControls';
import { buildVideoPromptReferences, resolvePromptReferences, limitPromptLength, type PromptReference } from '@/lib/prompt-references';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowUp, KeyRound, ListPlus, Loader2, PackageOpen, RotateCcw, Settings2, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { HitokotoLine } from '@/components/HitokotoLine';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { SchemaToolbar, SchemaIcon } from '@/components/plugin/SchemaToolbar';
import { SchemaMediaField, SchemaMediaPreview } from '@/components/plugin/SchemaMediaField';
import { PluginTotalPrice } from '@/components/plugin/PluginPriceTag';
import { PluginEmptyState } from '@/components/plugin/PluginEmptyState';
import { PluginPicker } from '@/components/plugin/PluginPicker';
import { PluginSpacePreview } from '@/components/plugin/PluginSpacePreview';
import { AgentAssetPickerDialog } from '@/components/agent/AgentAssetPickerDialog';
import { AgentSkillHub } from '@/components/agent/AgentSkillHub';
import { getAssetBlob, type ImageAsset } from '@/lib/asset-store';
import { GenerationConfirmDialog, type GenerationConfirmation } from '@/components/workspace/dialogs/GenerationConfirmDialog';
import {
  getPluginCredential,
  getCredentialVersion,
  getLastUsedPluginId,
  getPluginRegistryServerSnapshot,
  getPluginRegistrySnapshot,
  loadPluginRegistry,
  setLastUsedPluginId,
  subscribePluginCredentials,
  subscribePluginRegistry,
} from '@/lib/plugin-registry-client';
import {
  buildScope,
  bodyEntries,
  checkSubmittable,
  coerceFacets,
  coerceFieldValues,
  defaultFacets,
  defaultFieldValues,
  estimateCost,
  facetsFromModel,
  findField,
  findModel,
  getVideoPlugins,
  isAdvancedField,
  isFieldVisible,
  localizePlugin,
  resolveField,
  resolveModel,
  resolvedMediaFields,
  summarizeSchemaParams,
  type FacetValues,
  type FieldValues,
  type InstalledPlugin,
  type MediaKind,
  type PluginField,
  type VideoInstalledPlugin,
} from '@/lib/plugin-schema';
import { describeRejections, getMediaConfig, selectFiles } from '@/lib/plugin-media-config';
import { compressImageToWebp } from '@/lib/image-compress';
import { startPluginJob, type PendingMedia } from '@/lib/plugin-upload-runner';
import { getPluginJobsServerSnapshot, getPluginJobsSnapshot, subscribePluginJobs, type PluginJob, type PluginParamChip } from '@/lib/plugin-job-store';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';
import { loadWorkbenchDraft, saveWorkbenchDraft } from '@/lib/workbench-task-draft-store';

interface PluginWorkbenchProps {
  wideMode?: boolean;
  onConfigureCredential?: () => void;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  initialJob?: PluginJob | null;
  agentTask?: AgentWorkbenchBinding;
  space?: boolean;
  spaceModeSwitch?: ReactNode;
  spaceJobId?: string | null;
  onSpaceJobChange?: (id: string | null) => void;
}

/** 截断到上限，并回收被丢弃项的本地预览地址（切档位会缩小名额） */
function truncatePending(items: PendingMedia[], max: number): PendingMedia[] {
  if (items.length <= max) return items;
  for (const dropped of items.slice(max)) URL.revokeObjectURL(dropped.previewUrl);
  return items.slice(0, max);
}

/** 提交时冻结一份「标签 + 取值」快照，插件卸载后历史记录依然可读 */
function buildParamSummary(
  plugin: InstalledPlugin,
  facets: FacetValues,
  fields: FieldValues,
): PluginParamChip[] {
  return summarizeSchemaParams(plugin, facets, fields);
}

/** 主提示词字段：第一个 textarea。用于历史卡片的正文与搜索。 */
function findPromptField(plugin: InstalledPlugin): PluginField | undefined {
  return plugin.uiSchema?.fields.find(field => field.type === 'textarea' && !field.advanced);
}

export function PluginWorkbench({
  wideMode = false,
  onConfigureCredential,
  showToast,
  initialJob,
  agentTask,
  space = false,
  spaceModeSwitch,
  spaceJobId,
  onSpaceJobChange,
}: PluginWorkbenchProps) {
  const { locale, t } = useI18n();
  const registry = useSyncExternalStore(
    subscribePluginRegistry,
    getPluginRegistrySnapshot,
    getPluginRegistryServerSnapshot,
  );
  const [loading, setLoading] = useState(true);
  const jobs = useSyncExternalStore(subscribePluginJobs, space ? getPluginJobsSnapshot : getPluginJobsServerSnapshot, getPluginJobsServerSnapshot);
  const selectedSpaceJob = space && spaceJobId ? jobs.find(job => job.id === spaceJobId) : undefined;
  const [reuse, setReuse] = useState<{ job: PluginJob | null; revision: number }>({ job: initialJob ?? null, revision: 0 });
  const [observedInitialJobId, setObservedInitialJobId] = useState(initialJob?.id ?? null);

  useEffect(() => {
    void loadPluginRegistry().finally(() => setLoading(false));
  }, []);

  const taskKey = agentTask ? JSON.stringify([agentTask.sessionId, agentTask.task.id]) : undefined;
  const [pickedPluginId, setPickedPluginId] = useState<string>(() => taskKey && typeof window !== 'undefined' ? localStorage.getItem(`nova-plugin-choice:${taskKey}`) || '' : initialJob?.pluginId ?? '');
  const plugins = useMemo(
    () => getVideoPlugins(registry.plugins).map(item => localizePlugin(item, locale)),
    [locale, registry.plugins],
  );
  if ((initialJob?.id ?? null) !== observedInitialJobId) {
    setObservedInitialJobId(initialJob?.id ?? null);
    if (initialJob) {
      setPickedPluginId(initialJob.pluginId);
      setReuse(previous => ({ ...previous, job: initialJob }));
    }
  }

  // 当前插件在渲染期直接推导，不用 effect 同步：用户选过的优先，否则上次用过的，否则第一个。
  // 插件列表是异步到位的，用 effect 回填 state 会多渲染一帧并触发级联更新。
  const plugin = plugins.find(item => item.id === pickedPluginId)
    ?? plugins.find(item => item.id === agentTask?.task.parameters?.pluginId)
    ?? plugins.find(item => typeof agentTask?.task.parameters?.model === 'string' && facetsFromModel(item.uiSchema, agentTask.task.parameters.model) !== null)
    ?? plugins.find(item => item.id === getLastUsedPluginId())
    ?? plugins[0]
    ?? null;
  const videoTitle = locale === 'zh-CN' ? '今天想要创作什么视频？' : 'What video would you like to create?';
  const content = loading && plugins.length === 0 ? (
    <div className="flex items-center justify-center rounded-2xl border border-border bg-card p-12 text-sm text-muted-foreground">
      <Loader2 className="mr-2 size-4 animate-spin" />
      {t('plugins.loadingInstalled')}
    </div>
  ) : !plugin ? (
    <PluginEmptyState registry={registry} />
  ) : (
    <PluginForm
      key={`${plugin.id}:${reuse.revision}`}
      plugin={plugin}
      plugins={plugins}
      wideMode={wideMode}
      space={space}
      spaceModeSwitch={spaceModeSwitch}
      videoTitle={videoTitle}
      onSpaceJobChange={onSpaceJobChange}
      onSelectPlugin={id => {
        setPickedPluginId(id);
        if (id !== plugin.id) setReuse(previous => ({ ...previous, job: null }));
        if (taskKey) localStorage.setItem(`nova-plugin-choice:${taskKey}`, id);
        else setLastUsedPluginId(id);
      }}
      onConfigureCredential={onConfigureCredential}
      showToast={showToast}
      initialJob={reuse.job?.pluginId === plugin.id ? reuse.job : null}
      agentTask={agentTask}
    />
  );

  return (
    <div className={!space
        ? 'contents'
        : selectedSpaceJob
        ? 'flex h-full min-h-0 flex-1 flex-col overflow-hidden'
        : 'agent-nova-home min-h-0 flex-1 overflow-y-auto p-0'}>
      {selectedSpaceJob && (
        <>
          <div className="flex shrink-0 justify-center border-b border-border/50 py-1.5">{spaceModeSwitch}</div>
          <PluginSpacePreview
            key={selectedSpaceJob.id}
            job={selectedSpaceJob}
            onCreated={onSpaceJobChange}
            showToast={showToast}
            onBack={() => onSpaceJobChange?.(null)}
            onReuse={!selectedSpaceJob.digitalHuman && plugins.some(item => item.id === selectedSpaceJob.pluginId) ? () => {
              setPickedPluginId(selectedSpaceJob.pluginId);
              setLastUsedPluginId(selectedSpaceJob.pluginId);
              setReuse(previous => ({ job: selectedSpaceJob, revision: previous.revision + 1 }));
              onSpaceJobChange?.(null);
            } : undefined}
          />
        </>
      )}
      <div hidden={Boolean(selectedSpaceJob)} className={selectedSpaceJob ? 'hidden' : 'contents'}>
        {space && !plugin ? <section className="nova-hero nova-page-enter">
          <h1 className="studio-greeting">{videoTitle}</h1>
          {spaceModeSwitch}
          {content}
          {!loading && onConfigureCredential && (
            <Button type="button" onClick={onConfigureCredential} className="gap-2">
              <Settings2 className="size-4" />
              {locale === 'zh-CN' ? '打开插件设置' : 'Open plugin settings'}
            </Button>
          )}
        </section> : content}
      </div>
    </div>
  );
}

interface PluginFormProps {
  plugin: VideoInstalledPlugin;
  plugins: VideoInstalledPlugin[];
  wideMode: boolean;
  onSelectPlugin: (id: string) => void;
  onConfigureCredential?: () => void;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  initialJob: PluginJob | null;
  agentTask?: AgentWorkbenchBinding;
  space: boolean;
  spaceModeSwitch?: ReactNode;
  videoTitle: string;
  onSpaceJobChange?: (id: string | null) => void;
}

/**
 * 单个插件的表单。整棵表单由 ui.schema 驱动：facet 决定模型，字段决定载荷，
 * 素材槽的数量与名额随 facet 变化。这里没有任何具体上游的知识。
 *
 * key={plugin.id} 让切换插件时整个组件重建——不同插件的字段集合完全不同，
 * 尝试在同一份 state 里迁移只会留下上一份 schema 的残留值。
 */
function PluginForm({
  plugin,
  plugins,
  wideMode,
  onSelectPlugin,
  onConfigureCredential,
  showToast,
  initialJob,
  agentTask,
  space,
  spaceModeSwitch,
  videoTitle,
  onSpaceJobChange,
}: PluginFormProps) {
  const { locale, t } = useI18n();
  const schema = plugin.uiSchema;

  const [parallelCount, setParallelCount] = useState(initialJob?.parallelCount ?? 1);

  const [facets, setFacets] = useState<FacetValues>(() => {
    const requestedModel = agentTask?.task.parameters?.model;
    const fromJob = initialJob ? facetsFromModel(schema, initialJob.model) : typeof requestedModel === 'string' ? facetsFromModel(schema, requestedModel) : null;
    const requestedFacets = Object.fromEntries(Object.entries(agentTask?.task.parameters ?? {}).filter(([, value]) => typeof value === 'string' || typeof value === 'number')) as FacetValues;
    return coerceFacets(schema, { ...defaultFacets(schema), ...fromJob, ...requestedFacets, ...initialJob?.facets });
  });
  const [fields, setFields] = useState<FieldValues>(() => {
    const base = defaultFieldValues(schema, facets);
    const promptField = findPromptField(plugin);
    return coerceFieldValues(schema, facets, { ...base, ...agentTask?.task.parameters, ...(agentTask && promptField ? { [promptField.key]: agentTask.task.prompt } : {}), ...initialJob?.fields });
  });
  /** 素材字段 key → 已选中但尚未上传的文件 */
  const [media, setMedia] = useState<Record<string, PendingMedia[]>>({});
  const [assetPickerSlot, setAssetPickerSlot] = useState<string | null>(null);
  const [selectedSkillId, setSelectedSkillId] = useState<string>();
  const draftKey = agentTask ? `plugin:${JSON.stringify([agentTask.sessionId, agentTask.task.id, plugin.id])}` : undefined;
  const [draftReady, setDraftReady] = useState(!draftKey);
  const [seedAppliedCount, setSeedAppliedCount] = useState(0);
  const [draftSaveError, setDraftSaveError] = useState(false);
  /** 正在做本地压缩的素材字段（压缩是纯本地操作，与上传无关） */
  const [compressingSlot, setCompressingSlot] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [pending, setPending] = useState<{ summary: GenerationConfirmation; submit: () => void } | null>(null);
  const pendingRef = useRef(false);
  const previousTaskStatus = useRef(agentTask?.task.status);
  useEffect(() => {
    if (previousTaskStatus.current === 'running' && agentTask?.task.status !== 'running') {
      submitLock.current = false;
      queueMicrotask(() => setSubmitting(false));
    }
    previousTaskStatus.current = agentTask?.task.status;
  }, [agentTask?.task.status]);

  useEffect(() => {
    if (!draftKey) return;
    let cancelled = false;
    void loadWorkbenchDraft<{ facets: FacetValues; fields: FieldValues; parallelCount: number; media: Record<string, Omit<PendingMedia, 'previewUrl'>[]>; seedApplied?: boolean; seedAppliedCount?: number }>(draftKey).then(draft => {
      if (cancelled) return;
      if (draft) {
        const nextFacets = coerceFacets(schema, draft.facets);
        setFacets(nextFacets);
        setFields(coerceFieldValues(schema, nextFacets, draft.fields));
        setParallelCount(draft.parallelCount);
        setMedia(Object.fromEntries(Object.entries(draft.media).map(([slot, items]) => [slot, items.map(item => ({ ...item, previewUrl: URL.createObjectURL(item.file) }))])));
        setSeedAppliedCount(draft.seedAppliedCount ?? (draft.seedApplied !== false ? agentTask?.images.length ?? 0 : 0));
      }
      setDraftReady(true);
    });
    return () => { cancelled = true; };
  }, [draftKey, schema, agentTask?.images.length]);

  useEffect(() => {
    if (!draftKey || !draftReady) return;
    const storedMedia = Object.fromEntries(Object.entries(media).map(([slot, items]) => [slot, items.map(item => ({ id: item.id, slot: item.slot, kind: item.kind, file: item.file }))]));
    let cancelled = false;
    void saveWorkbenchDraft(draftKey, { facets, fields, parallelCount, media: storedMedia, seedAppliedCount, seedApplied: seedAppliedCount >= (agentTask?.images.length ?? 0) }).then(() => { if (!cancelled) setDraftSaveError(false); }, () => { if (!cancelled) setDraftSaveError(true); });
    return () => { cancelled = true; };
  }, [draftKey, draftReady, facets, fields, parallelCount, media, seedAppliedCount, agentTask?.images.length]);

  // 凭据变化（用户在设置里刚填了 key）要让按钮立刻可用
  const credentialVersion = useSyncExternalStore(
    subscribePluginCredentials,
    getCredentialVersion,
    () => 0,
  );
  const credential = useMemo(
    () => getPluginCredential(plugin),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- credentialVersion 是外部 store 的变更信号
    [plugin, credentialVersion],
  );

  const model = resolveModel(schema, facets);
  const mediaFields = resolvedMediaFields(schema, facets, fields);
  const assetPickerField = mediaFields.find(entry => entry.field.key === assetPickerSlot);
  const mediaCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [key, items] of Object.entries(media)) counts[key] = items.length;
    return counts;
  }, [media]);

  const cost = model ? estimateCost(plugin, model, fields, facets) : null;
  const scope = buildScope(facets, fields, mediaCounts);
  const promptDefinition = findPromptField(plugin);
  const promptField = promptDefinition && resolveField(promptDefinition, scope);
  const promptReferences = buildVideoPromptReferences(mediaFields.flatMap(entry => media[entry.field.key] ?? []));
  const promptDraft = promptField ? String(fields[promptField.key] ?? '') : '';
  const resolvedPrompt = resolvePromptReferences(promptDraft, promptReferences);
  const resolvedFields = { ...fields };
  if (promptField) resolvedFields[promptField.key] = resolvedPrompt.text;
  let missingReference = resolvedPrompt.missingIds.length > 0;
  for (const field of schema.fields) {
    const shots = fields[field.key];
    if (!Array.isArray(shots) || !isFieldVisible(field, scope)) continue;
    resolvedFields[field.key] = shots.map(shot => {
      const resolved = resolvePromptReferences(shot.prompt, promptReferences);
      if (resolved.missingIds.length) missingReference = true;
      return { ...shot, prompt: resolved.text };
    });
  }
  const mediaError = mediaFields.map(({ field }) => {
    const items = media[field.key] ?? [];
    const label = field.label || field.key;
    const { durationLimit: limit, extensions, maxBytes } = field;
    if (extensions && items.some(item => !extensions.includes(item.file.name.slice(item.file.name.lastIndexOf('.') + 1).toLowerCase()))) {
      return `${label} · ${extensions.join(' / ')}`;
    }
    if (maxBytes && items.some(item => item.file.size > maxBytes)) return `${label} ≤ ${maxBytes / 1048576} MB`;
    if (!limit) return null;
    const durations = items.flatMap(item => item.duration === undefined ? [] : [item.duration]);
    if (durations.some(value => value < limit.minSeconds || value > limit.maxSeconds)) return `${label} · ${limit.minSeconds}–${limit.maxSeconds}s`;
    if (limit.maxTotalSeconds && durations.reduce((total, value) => total + value, 0) > limit.maxTotalSeconds) {
      return `${label} · ${locale === 'en' ? 'Total' : '合计'} ≤ ${limit.maxTotalSeconds}s`;
    }
    return null;
  }).find(Boolean);
  const check = missingReference
    ? { ok: false, reason: locale === 'en' ? 'Remove or replace the missing references.' : '请删除或重新选择已移除的素材引用' }
    : mediaError ? { ok: false, reason: mediaError }
    : checkSubmittable(schema, facets, resolvedFields, mediaCounts, locale);

  // 「重用参数」把历史任务同步进表单。用 React 官方推荐的「渲染期按 prop 变化调整 state」
  // 写法，而不是 effect —— 避免多渲染一帧再级联更新。
  const [appliedJobId, setAppliedJobId] = useState<string | null>(initialJob?.id ?? null);
  if (initialJob && initialJob.id !== appliedJobId) {
    const nextFacets = coerceFacets(schema, { ...facets, ...facetsFromModel(schema, initialJob.model), ...initialJob.facets });
    setAppliedJobId(initialJob.id);
    setParallelCount(initialJob.parallelCount ?? 1);
    setFacets(nextFacets);
    setFields(coerceFieldValues(schema, nextFacets, {
      ...defaultFieldValues(schema, nextFacets),
      ...initialJob.fields,
    }));
  }

  /** facet 变化时收敛后续 facet 与字段值，并裁掉新组合放不下的素材 */
  const handleFacetChange = useCallback((key: string, value: string | number) => {
    setFacets(prev => {
      const next = coerceFacets(schema, { ...prev, [key]: value });
      setFields(current => coerceFieldValues(schema, next, current));
      // 切到能力更弱的档位会失去某些素材槽并收紧名额，提前裁剪避免提交超限载荷
      setMedia(currentMedia => {
        const allowed = resolvedMediaFields(schema, next, coerceFieldValues(schema, next, fields));
        const nextMedia: Record<string, PendingMedia[]> = {};
        for (const [slot, items] of Object.entries(currentMedia)) {
          const target = allowed.find(entry => entry.field.key === slot);
          if (!target) {
            for (const dropped of items) URL.revokeObjectURL(dropped.previewUrl);
            continue;
          }
          nextMedia[slot] = truncatePending(items, target.maxCount);
        }
        return nextMedia;
      });
      return next;
    });
  }, [fields, schema]);

  const handleFieldChange = useCallback((key: string, value: FieldValues[string]) => {
    setFields(prev => {
      const next = coerceFieldValues(schema, facets, { ...prev, [key]: value });
      // 字段也能出现在 showIf 里（如 mode 决定素材槽），所以同样要裁剪素材
      setMedia(currentMedia => {
        const allowed = resolvedMediaFields(schema, facets, next);
        const nextMedia: Record<string, PendingMedia[]> = {};
        for (const [slot, items] of Object.entries(currentMedia)) {
          const target = allowed.find(entry => entry.field.key === slot);
          if (!target) {
            nextMedia[slot] = items; // 只是暂时隐藏（如切回原模式仍要用），不回收
            continue;
          }
          nextMedia[slot] = truncatePending(items, target.maxCount);
        }
        return nextMedia;
      });
      return next;
    });
  }, [facets, schema]);

  /**
   * 选中一批素材。只做本地处理：类型/体积/名额分流 → 图片压成 WebP → 生成本地预览。
   * 不发任何网络请求；真正的上传推迟到点击提交之后，由 plugin-upload-runner 执行。
   *
   * 压缩仍留在这一步：它是纯本地操作，没有滥用面，且用户能立刻看到压缩后的真实体积
   * 与失败原因，而不是等提交后才在进度条里报错。
   */
  const handleFilesPick = useCallback(async (
    slot: string,
    kind: MediaKind,
    maxCount: number,
    files: File[],
  ) => {
    if (files.length === 0) return 0;
    const remaining = maxCount - (media[slot]?.length || 0);
    const selection = selectFiles(kind, files, remaining);
    const rejectionNote = describeRejections(kind, selection);
    if (rejectionNote) showToast?.(rejectionNote, 'error');
    if (selection.accepted.length === 0) return 0;

    const config = getMediaConfig(kind);
    setCompressingSlot(slot);
    try {
      const picked: PendingMedia[] = [];
      for (const original of selection.accepted) {
        let file = original;
        if (config.compress) {
          const { file: compressed } = await compressImageToWebp(original, { maxBytes: config.maxBytes });
          file = compressed;
        }
        const previewUrl = URL.createObjectURL(file);
        picked.push({
          id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          slot,
          kind,
          file,
          previewUrl,
          duration: kind === 'images' ? undefined : await readMediaDuration(previewUrl, kind),
        });
      }
      setMedia(prev => ({
        ...prev,
        [slot]: truncatePending([...(prev[slot] || []), ...picked], maxCount),
      }));
      return picked.length;
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : t('plugins.processMediaFailed'), 'error');
      return 0;
    } finally {
      setCompressingSlot(null);
    }
  }, [media, showToast, t]);

  async function handleImportAssets(assets: ImageAsset[], slot: string, maxCount: number) {
    setAssetPickerSlot(null);
    setCompressingSlot(slot);
    try {
      const files: File[] = [];
      for (const asset of assets) {
        const blob = await getAssetBlob(asset.id);
        if (!blob) continue;
        files.push(new File([blob], asset.name, { type: asset.mimeType || blob.type }));
      }
      await handleFilesPick(slot, 'images', maxCount, files);
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : t('plugins.processMediaFailed'), 'error');
    } finally {
      setCompressingSlot(null);
    }
  }

  const agentImagesApplied = useRef(false);
  useEffect(() => {
    if (!agentTask || !draftReady || seedAppliedCount >= agentTask.images.length || agentImagesApplied.current) return;
    const slots = mediaFields.filter(entry => (entry.field.kind || 'images') === 'images' && entry.maxCount > (media[entry.field.key]?.length ?? 0));
    if (!slots.length) return;
    agentImagesApplied.current = true;
    queueMicrotask(() => setCompressingSlot(slots[0].field.key));
    void (async () => {
      let applied = seedAppliedCount;
      for (const slot of slots) {
        const capacity = slot.maxCount - (media[slot.field.key]?.length ?? 0);
        const images = agentTask.images.slice(applied, applied + capacity);
        if (!images.length) break;
        const files = await Promise.all(images.map(async image => {
          const blob = await (await fetch(image.dataUrl)).blob();
          return new File([blob], image.name, { type: image.mimeType });
        }));
        const count = await handleFilesPick(slot.field.key, 'images', slot.maxCount, files);
        applied += count;
        setSeedAppliedCount(applied);
        if (count !== files.length) return;
      }
      agentImagesApplied.current = false;
    })().catch(error => {
      setCompressingSlot(null);
      showToast?.(error instanceof Error ? error.message : t('plugins.processMediaFailed'), 'error');
    });
  }, [agentTask, draftReady, seedAppliedCount, handleFilesPick, mediaFields, media, showToast, t]);

  /** 移除单个素材并回收它的本地预览地址 */
  const handleRemoveMedia = useCallback((slot: string, index: number) => {
    setMedia(prev => {
      const items = prev[slot] || [];
      const target = items[index];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return { ...prev, [slot]: items.filter((_, i) => i !== index) };
    });
  }, []);

  // 卸载时统一回收未提交素材的 objectURL。提交后素材交给 runner，预览地址在提交处一并释放，
  // 进度面板展示的是文件名而非缩略图，不依赖这些 URL。
  const allPendingRef = useRef<PendingMedia[]>([]);
  useEffect(() => {
    allPendingRef.current = Object.values(media).flat();
  }, [media]);
  useEffect(() => () => {
    for (const item of allPendingRef.current) URL.revokeObjectURL(item.previewUrl);
  }, []);

  const handleSubmit = () => {
    if (pendingRef.current || submitLock.current || !draftReady || compressingSlot || agentTask?.task.status === 'running') return;
    if (!model) return;
    if (!credential.apiKey) {
      showToast?.(t('plugins.missingCredentialToast', { label: plugin.credential.label }), 'error');
      onConfigureCredential?.();
      return;
    }
    if (!check.ok) {
      if (check.reason) showToast?.(check.reason, 'error');
      return;
    }

    // 只提交当前可见素材槽里的文件：切档位后隐藏的槽位残留不该被带上去
    const visibleSlots = new Set(mediaFields.map(entry => entry.field.key));
    const items = Object.entries(media)
      .filter(([slot]) => visibleSlots.has(slot))
      .flatMap(([, list]) => list);

    const submitFields: FieldValues = {};
    for (const field of schema.fields) {
      if (field.type === 'media' || field.key === schema.upgrade?.idField) continue;
      if (!isFieldVisible(field, scope)) continue;
      const value = resolvedFields[field.key];
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed !== '') submitFields[field.key] = trimmed;
        continue;
      }
      if (value !== undefined) submitFields[field.key] = value;
    }

    const modelInfo = findModel(plugin, model);
    const scenes = schema.fields.find(field => field.type === 'scenes' && submitFields[field.key]);
    const shots = scenes && submitFields[scenes.key];
    const job: PluginJob = {
      id: `plugin_${nanoid()}`,
      status: 'uploading',
      pluginId: plugin.id,
      pluginName: plugin.name,
      pluginVersion: plugin.version,
      model,
      modelLabel: modelInfo?.shortName || modelInfo?.name || model,
      prompt: String((promptField && submitFields[promptField.key]) || (Array.isArray(shots) && shots[0]?.prompt) || ''),
      facets,
      fields: submitFields,
      paramSummary: buildParamSummary(plugin, facets, fields),
      estimatedCost: cost,
      currency: modelInfo?.price?.currency || 'CNY',
      createdAt: new Date().toISOString(),
    };

    const summary: GenerationConfirmation = {
      title: t('generationConfirm.videoTitle'),
      provider: plugin.name,
      model: job.modelLabel === model ? model : `${job.modelLabel} (${model})`,
      count: parallelCount,
      parameters: job.paramSummary,
      prompt: [promptField && submitFields[promptField.key], ...schema.fields.flatMap(field => {
        const value = submitFields[field.key];
        if (!Array.isArray(value)) return [];
        return value.map((shot, index) => `${field.label} ${index + 1} · ${shot.time}s · ${shot.prompt}`);
      })].filter(Boolean).join('\n'),
      referenceCount: items.length,
      estimatedCost: cost === null ? null : `${job.currency} ${(cost * parallelCount).toFixed(2)}`,
      warning: agentTask?.task.resourceId ? t('generationConfirm.retryWarning') : undefined,
    };
    const submit = () => {
      if (agentTask) {
        submitLock.current = true;
        setSubmitting(true);
      }
      startPluginJob({
        job: { ...job, createdAt: new Date().toISOString() },
        items,
        parallelCount,
        buildPayload: () => ({
          pluginId: plugin.id,
          apiKey: credential.apiKey,
          baseUrl: credential.baseUrl,
          model,
          facets,
          fields: submitFields,
        }),
      });
      agentTask?.onUpdate({ status: 'running', resourceId: job.id, error: undefined, result: undefined });
      if (space) onSpaceJobChange?.(job.id);

      // 素材已交给 runner，清空表单并回收本地预览地址。
      for (const item of items) URL.revokeObjectURL(item.previewUrl);
      setMedia({});
      showToast?.(
        items.length > 0
          ? t('plugins.taskCreatedUploading', { count: items.length })
          : t('plugins.taskSubmittedGenerating'),
        'success',
      );
    };
    pendingRef.current = true;
    setPending({ summary, submit });
  };

  const body = bodyEntries(schema);
  const attachments = mediaFields.filter(entry => body.includes(entry.field.key));
  const mediaInputs = attachments.map(entry => (
                <SchemaMediaField
                  key={entry.field.key}
                  field={entry.field}
                  maxCount={entry.maxCount}
                  required={entry.required}
                  items={media[entry.field.key] || []}
                  busy={compressingSlot === entry.field.key}
                  compact={space}
                  onImport={space && (entry.field.kind || 'images') === 'images' ? () => setAssetPickerSlot(entry.field.key) : undefined}
                  onPick={files => void handleFilesPick(
                    entry.field.key,
                    (entry.field.kind || 'images') as MediaKind,
                    entry.maxCount,
                    files,
                  )}
                  onRemove={index => handleRemoveMedia(entry.field.key, index)}
                />
              ));
  const guide = attachments.some(entry => entry.field.style === 'frame')
    ? (locale === 'zh-CN' ? '参考帧 · 用图片控制画面，描述镜头如何运动。' : 'Use reference frames and describe the camera movement.')
    : attachments.length === 3 && attachments.every(entry => !entry.required) && new Set(attachments.map(entry => entry.field.kind)).size === 3
      ? (locale === 'zh-CN' ? '全能参考 · 支持纯文本或结合图片、视频、音频生成。' : 'Describe a scene or add images, video, and audio as references.')
      : (locale === 'zh-CN' ? '描述画面、动作和镜头，选择模型开始创作。' : 'Describe the scene, action, and camera movement.');
  const submitDisabled = !draftReady || submitting || agentTask?.task.status === 'running' || !check.ok || Boolean(compressingSlot);
  const toolbar = (
    <SchemaToolbar
      plugin={plugin}
      facets={facets}
      fields={fields}
      model={model}
      onFacetChange={handleFacetChange}
      onFieldChange={handleFieldChange}
      references={promptReferences}
      parallelCount={parallelCount}
      onParallelChange={setParallelCount}
      compact={space}
      adaptive={space}
      className={space ? 'contents' : undefined}
    />
  );

  return (
    <div className={space ? 'contents' : cn('flex flex-col gap-4', wideMode && 'xl:min-h-full')}>
      {pending && (
        <GenerationConfirmDialog
          summary={pending.summary}
          onCancel={() => {
            pendingRef.current = false;
            setPending(null);
          }}
          onConfirm={() => {
            if (!pendingRef.current) return;
            pendingRef.current = false;
            setPending(null);
            pending.submit();
          }}
        />
      )}
      {draftSaveError && <p role="alert">{t('agent.workbench.saveFailed')}</p>}
      <section className={space ? 'nova-hero nova-page-enter' : 'contents'}>
      {space && <>
        <div className="nova-creation-guide">
          <h1 className="studio-greeting">{videoTitle}</h1>
          <p className="max-w-xl text-center text-sm text-muted-foreground">{guide}</p>
        </div>
        {spaceModeSwitch}
      </>}
      <div
        className={cn(
          space ? 'nova-composer studio-composer nova-blur-in min-w-0' : 'space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5',
          // 宽屏下卡片撑满高度，主提示词吃掉剩余空间，和右侧历史卡片上下对齐
          wideMode && !space && 'xl:flex xl:min-h-full xl:flex-1 xl:flex-col xl:gap-4 xl:space-y-0',
        )}
      >
        {!space && <PluginPicker plugins={plugins} activeId={plugin.id} onSelect={onSelectPlugin} />}
        {!space && toolbar}

        {!space && !credential.apiKey && (
          <button
            type="button"
            onClick={onConfigureCredential}
            className="flex w-full items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-700 transition-colors hover:bg-amber-500/15 dark:text-amber-400"
          >
            <PackageOpen className="size-3.5 shrink-0" />
            <span>
              {t('plugins.missingCredentialBanner', { label: plugin.credential.label })}
            </span>
          </button>
        )}

        {/* 素材区：显示哪些槽、每槽几个名额，全部由 schema + 当前 facet 求出 */}
        {attachments.length > 0 && (
          <div className={space ? 'nova-composer-attachments w-full max-w-none' : 'space-y-3 rounded-2xl border border-border/50 bg-muted/30 p-3.5'}>
            {space ? (
              <ComposerReferences count={promptReferences.length} previews={
                <div className="flex flex-wrap gap-2">
                  {attachments.map(entry => media[entry.field.key]?.length ? (
                    <SchemaMediaPreview key={entry.field.key} field={entry.field} items={media[entry.field.key]}
                      onRemove={index => handleRemoveMedia(entry.field.key, index)} />
                  ) : null)}
                </div>
              }>{mediaInputs}</ComposerReferences>
            ) : mediaInputs}
          </div>
        )}

        {/* 文本与开关字段。宽屏下主提示词吃掉剩余高度 */}
        {body.map(key => {
          const definition = findField(schema, key);
          if (!definition || definition.type === 'media' || isAdvancedField(definition) || key === schema.upgrade?.idField) return null;
          const field = resolveField(definition, scope);
          if (field.type !== 'text' && field.type !== 'textarea' && field.type !== 'switch') return null;
          if (!isFieldVisible(field, buildScope(facets, fields))) return null;
          if (field.type === 'switch') {
            return (
              <SwitchFieldControl
                key={field.key}
                field={field}
                value={fields[field.key] === true}
                onChange={value => handleFieldChange(field.key, value)}
                space={space}
              />
            );
          }
          const isPrompt = promptField?.key === field.key;
          return (
            <TextFieldControl
              key={field.key}
              field={field}
              value={String(fields[field.key] ?? '')}
              stretch={isPrompt && wideMode && !space}
              space={space}
              isPrompt={isPrompt}
              references={isPrompt ? promptReferences : []}
              onSubmit={isPrompt && !submitDisabled ? handleSubmit : undefined}
              onChange={value => handleFieldChange(field.key, value)}
            />
          );
        })}

        {/* 提交栏 */}
        {!check.ok && (missingReference || mediaError || schema.fields.some(field => isAdvancedField(field) && check.reason?.includes(field.label || field.key))) &&
          <p role="alert" className="px-4 pb-1 text-xs text-destructive">{check.reason}</p>}
        <div className={space ? 'nova-composer-toolbar studio-pill-controls min-w-0' : 'flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-3'}>
          {space && <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <PluginPicker compact plugins={plugins} activeId={plugin.id} onSelect={onSelectPlugin}
              className="max-sm:shrink-0 max-sm:px-2 max-sm:[&_.truncate_.truncate]:sr-only" />
            {toolbar}
            {!credential.apiKey && <button type="button" onClick={onConfigureCredential}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-medium text-primary"
              title={t('plugins.missingCredentialBanner', { label: plugin.credential.label })}>
              <KeyRound className="size-3.5" /><span className="max-sm:sr-only">{locale === 'zh-CN' ? '配置密钥' : 'Set API key'}</span>
            </button>}
          </div>}
          {/* 插件没申报价格时整行不出现，留一个「预估计费：」空标签更像故障 */}
          {model && cost !== null ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{t('plugins.estimatedCost')}</span>
              <PluginTotalPrice plugin={plugin} modelId={model} cost={cost} parallelCount={parallelCount} />
            </div>
          ) : !space ? (
            <span />
          ) : null}

          {space ? (
            <button type="button" className="nova-send ml-auto shrink-0" disabled={submitDisabled}
              onClick={handleSubmit} title={check.reason ?? t('plugins.startGenerate')} aria-label={t('plugins.startGenerate')}>
              {compressingSlot ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
            </button>
          ) : (
          <Button
            type="button"
            variant="default"
            size="default"
            disabled={submitDisabled}
            onClick={handleSubmit}
            title={check.reason ?? undefined}
            className="h-10 rounded-xl px-6 text-xs font-bold shadow-md shadow-primary/20 transition-all hover:scale-[1.01] sm:text-sm"
          >
            {compressingSlot ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                {t('plugins.processingMedia')}
              </>
            ) : (
              <>
                <Sparkles className="mr-2 size-4" />
                {t('plugins.startGenerate')}{parallelCount > 1 ? ` ×${parallelCount}` : ''}
              </>
            )}
          </Button>
          )}
        </div>

        <p className={cn('text-[11px] text-muted-foreground/80', space && 'hidden')}>
          {t('plugins.currentCombo')}{buildParamSummary(plugin, facets, fields).map(chip => chip.value).join(' · ')}
          {model && <span className="ml-1 font-mono opacity-70">({model})</span>}
        </p>
      </div>
      {space && <HitokotoLine />}
      </section>
      {space && assetPickerField && (
        <AgentAssetPickerDialog
          open
          maxSelected={Math.max(1, assetPickerField.maxCount - (media[assetPickerField.field.key]?.length ?? 0))}
          onOpenChange={open => { if (!open) setAssetPickerSlot(null); }}
          onConfirm={assets => void handleImportAssets(assets, assetPickerField.field.key, assetPickerField.maxCount)}
        />
      )}
      {space && promptField && body.includes(promptField.key) && isFieldVisible(promptField, buildScope(facets, fields)) && (
        <AgentSkillHub
          mediaFilter="video"
          selectedSkillId={selectedSkillId}
          onUseSkill={skill => {
            setSelectedSkillId(skill.id);
            setFields(previous => ({
              ...previous,
              [promptField.key]: promptField.maxLength ? skill.promptTemplate.slice(0, promptField.maxLength) : skill.promptTemplate,
            }));
          }}
        />
      )}
    </div>
  );
}

/** 布尔开关字段。提交时始终带上 true/false，不因为是 false 就被丢弃。 */
function SwitchFieldControl({
  field,
  value,
  onChange,
  space,
}: {
  field: PluginField;
  value: boolean;
  onChange: (value: boolean) => void;
  space: boolean;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-3 rounded-2xl border border-border/50 bg-muted/20 px-3.5 py-2.5', space && 'mx-4 my-1')}>
      <div className="min-w-0 space-y-0.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <SchemaIcon name={field.icon} className="size-3.5 text-primary" />
          {field.label || field.key}
        </span>
        {field.hint && (
          <span className="block text-[11px] leading-relaxed text-muted-foreground">{field.hint}</span>
        )}
      </div>
      <Switch checked={value} onCheckedChange={onChange} />
    </div>
  );
}

/** 文本 / 多行文本字段。多行字段可带一排预设短语，点一下追加到末尾。 */
function TextFieldControl({
  field,
  value,
  stretch,
  onChange,
  space,
  isPrompt,
  references,
  onSubmit,
}: {
  field: PluginField;
  value: string;
  stretch: boolean;
  onChange: (value: string) => void;
  space: boolean;
  isPrompt: boolean;
  references: PromptReference[];
  onSubmit?: () => void;
}) {
  const { locale, t } = useI18n();
  const maxLength = field.maxLength || 0;
  const separator = locale === 'zh-CN' ? '，' : ', ';
  const compactPrompt = space && isPrompt;
  const length = resolvePromptReferences(value, references).text.length;
  const presets = field.presets?.map(preset => (
    <button
      key={preset}
      type="button"
      onClick={() => {
        const next = value ? `${value}${separator}${preset}` : preset;
        onChange(maxLength > 0 ? limitPromptLength(next, references, maxLength) : next);
      }}
      className={compactPrompt
        ? 'w-full rounded-lg px-3 py-2 text-left text-xs leading-relaxed hover:bg-muted'
        : 'inline-flex items-center rounded-xl border border-border/40 bg-muted/50 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'}
    >
      {compactPrompt ? preset : `+ ${preset.split(/[，,]/)[0]}`}
    </button>
  ));

  return (
    <div className={compactPrompt ? 'contents' : cn('space-y-2', space && 'px-4 py-2', stretch && 'xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:space-y-0 xl:gap-2')}>
      {!compactPrompt && <div className="flex items-center justify-between">
        <label className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <SchemaIcon name={field.icon} className="size-3.5 text-primary" />
          {field.label || field.key}
          {field.required && <span className="text-destructive">*</span>}
        </label>
        <div className="flex items-center gap-2">
          {maxLength > 0 && (
            <span className="font-mono text-[11px] text-muted-foreground">
              {length}/{maxLength}
            </span>
          )}
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="size-3" />
              {t('plugins.clearField')}
            </button>
          )}
        </div>
      </div>}

      <div className={compactPrompt ? 'nova-composer-text' : 'contents'}>
      <PromptReferenceEditor
        value={value}
        references={references}
        onChange={onChange}
        onSubmit={onSubmit}
        submitShortcut="shift-enter"
        ariaLabel={field.label || field.key}
        maxLength={maxLength || undefined}
        placeholder={field.placeholder || (compactPrompt ? field.label : undefined)}
        className={cn(
          compactPrompt
            ? 'min-h-[68px] max-h-44 overflow-y-auto border-0 bg-transparent px-0 py-1 text-[15px] leading-[26px] placeholder:text-placeholder focus-visible:border-0 focus-visible:ring-0'
            : 'min-h-16 max-h-96 overflow-y-auto rounded-2xl border border-border bg-muted/20 p-3.5 text-xs leading-relaxed focus-visible:ring-primary sm:text-sm',
          !space && field.type === 'textarea' && 'min-h-[180px] sm:min-h-[220px]',
          stretch && 'xl:min-h-[140px] xl:flex-1 xl:resize-none',
        )}
      />
      {compactPrompt && <div className="flex shrink-0 items-center gap-1 text-muted-foreground">
        {value.length > 0 && <>
          {maxLength > 0 && <span className="hidden text-[11px] tabular-nums sm:inline">{length}/{maxLength}</span>}
          <button type="button" className="nova-icon-btn" aria-label={t('plugins.clearField')} onClick={() => onChange('')}><X className="size-4" /></button>
        </>}
        {!!presets?.length && <Popover>
          <PopoverTrigger className="nova-icon-btn" aria-label={locale === 'zh-CN' ? '提示词预设' : 'Prompt presets'} title={locale === 'zh-CN' ? '提示词预设' : 'Prompt presets'}>
            <ListPlus className="size-4" />
          </PopoverTrigger>
          <PopoverContent align="end" className="max-h-72 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto p-1">{presets}</PopoverContent>
        </Popover>}
      </div>}
      </div>

      {!compactPrompt && !!presets?.length && <div className="flex flex-wrap gap-1.5">{presets}</div>}
    </div>
  );
}
