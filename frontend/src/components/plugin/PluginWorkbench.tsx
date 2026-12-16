'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUp, Film, Image as ImageIcon, ImagePlus, Loader2, Music, PackageOpen, RotateCcw, Sparkles, Upload, Video, X } from 'lucide-react';
import type { StudioMode } from '@/components/workspace/StudioModeSwitch';
import { AgentAssetPickerDialog } from '@/components/agent/AgentAssetPickerDialog';
import { PromptOptimizeDialog } from '@/components/PromptOptimizeDialog';
import { getDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import { streamPromptOptimize, type StreamPromptOptimizeHandle } from '@/lib/prompt-optimize-client';
import { getAssetBlob, type ImageAsset } from '@/lib/asset-store';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { SchemaToolbar, SchemaIcon } from '@/components/plugin/SchemaToolbar';
import { PluginTotalPrice } from '@/components/plugin/PluginPriceTag';
import { PluginEmptyState } from '@/components/plugin/PluginEmptyState';
import { PluginPicker } from '@/components/plugin/PluginPicker';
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
  isFieldVisible,
  localizePlugin,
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
import { describeRejections, formatBytes, getAcceptAttribute, getMediaConfig, selectFiles } from '@/lib/plugin-media-config';
import { compressImageToWebp } from '@/lib/image-compress';
import { startPluginJob, type PendingMedia } from '@/lib/plugin-upload-runner';
import type { PluginJob, PluginParamChip } from '@/lib/plugin-job-store';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';
import { loadWorkbenchDraft, saveWorkbenchDraft } from '@/lib/workbench-task-draft-store';

interface PluginWorkbenchProps {
  wideMode?: boolean;
  studioMode?: StudioMode;
  onSwitchStudioMode?: (mode: StudioMode) => void;
  onConfigureCredential?: () => void;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  initialJob?: PluginJob | null;
  agentTask?: AgentWorkbenchBinding;
  skillPromptDraft?: { id: number; prompt: string } | null;
  onJobStarted?: (jobId: string) => void;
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
  return plugin.uiSchema?.fields.find(field => field.type === 'textarea');
}

export function PluginWorkbench({
  wideMode = false,
  studioMode = 'video',
  onSwitchStudioMode,
  onConfigureCredential,
  showToast,
  initialJob,
  agentTask,
  skillPromptDraft,
  onJobStarted,
}: PluginWorkbenchProps) {
  const { locale, t } = useI18n();
  const registry = useSyncExternalStore(
    subscribePluginRegistry,
    getPluginRegistrySnapshot,
    getPluginRegistryServerSnapshot,
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void loadPluginRegistry().finally(() => setLoading(false));
  }, []);

  const taskKey = agentTask ? JSON.stringify([agentTask.sessionId, agentTask.task.id]) : undefined;
  const [pickedPluginId, setPickedPluginId] = useState<string>(() => taskKey && typeof window !== 'undefined' ? localStorage.getItem(`nova-plugin-choice:${taskKey}`) || '' : '');
  const plugins = useMemo(
    () => getVideoPlugins(registry.plugins).map(item => localizePlugin(item, locale)),
    [locale, registry.plugins],
  );

  // 当前插件在渲染期直接推导，不用 effect 同步：用户选过的优先，否则上次用过的，否则第一个。
  // 插件列表是异步到位的，用 effect 回填 state 会多渲染一帧并触发级联更新。
  const plugin = plugins.find(item => item.id === pickedPluginId)
    ?? plugins.find(item => item.id === agentTask?.task.parameters?.pluginId)
    ?? plugins.find(item => typeof agentTask?.task.parameters?.model === 'string' && facetsFromModel(item.uiSchema, agentTask.task.parameters.model) !== null)
    ?? plugins.find(item => item.id === getLastUsedPluginId())
    ?? plugins[0]
    ?? null;

  if (loading && plugins.length === 0) {
    return (
      <div className="nova-composer studio-composer nova-blur-in">
        <div className="flex flex-1 items-center justify-center p-10 text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" />
          {t('plugins.loadingInstalled')}
        </div>
      </div>
    );
  }

  if (!plugin) {
    return (
      <PluginEmptyState
        registry={registry}
        onRetry={() => {
          setLoading(true);
          void loadPluginRegistry(true).finally(() => setLoading(false));
        }}
      />
    );
  }

  return (
    <PluginForm
      key={plugin.id}
      plugin={plugin}
      plugins={plugins}
      wideMode={wideMode}
      studioMode={studioMode}
      onSwitchStudioMode={onSwitchStudioMode}
      onSelectPlugin={id => {
        setPickedPluginId(id);
        if (taskKey) localStorage.setItem(`nova-plugin-choice:${taskKey}`, id);
        else setLastUsedPluginId(id);
      }}
      onConfigureCredential={onConfigureCredential}
      showToast={showToast}
      initialJob={initialJob && initialJob.pluginId === plugin.id ? initialJob : null}
      agentTask={agentTask}
      skillPromptDraft={skillPromptDraft}
      onJobStarted={onJobStarted}
    />
  );
}

interface PluginFormProps {
  plugin: VideoInstalledPlugin;
  plugins: VideoInstalledPlugin[];
  wideMode: boolean;
  studioMode?: StudioMode;
  onSwitchStudioMode?: (mode: StudioMode) => void;
  onSelectPlugin: (id: string) => void;
  onConfigureCredential?: () => void;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  initialJob: PluginJob | null;
  agentTask?: AgentWorkbenchBinding;
  skillPromptDraft?: { id: number; prompt: string } | null;
  onJobStarted?: (jobId: string) => void;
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
  studioMode = 'video',
  onSwitchStudioMode,
  onSelectPlugin,
  onConfigureCredential,
  showToast,
  initialJob,
  agentTask,
  skillPromptDraft,
  onJobStarted,
}: PluginFormProps) {
  const { locale, t } = useI18n();
  const schema = plugin.uiSchema;

  const [parallelCount, setParallelCount] = useState(1);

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
  const mediaCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const [key, items] of Object.entries(media)) counts[key] = items.length;
    return counts;
  }, [media]);

  const cost = model ? estimateCost(plugin, model, fields) : null;
  const check = checkSubmittable(schema, facets, fields, mediaCounts, locale);
  const promptField = findPromptField(plugin);

  // 「重用参数」把历史任务同步进表单。用 React 官方推荐的「渲染期按 prop 变化调整 state」
  // 写法，而不是 effect —— 避免多渲染一帧再级联更新。
  const [appliedJobId, setAppliedJobId] = useState<string | null>(initialJob?.id ?? null);
  if (initialJob && initialJob.id !== appliedJobId) {
    const nextFacets = coerceFacets(schema, { ...facets, ...facetsFromModel(schema, initialJob.model), ...initialJob.facets });
    setAppliedJobId(initialJob.id);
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
        const allowed = resolvedMediaFields(schema, next, fields);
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

  const handleFieldChange = useCallback((key: string, value: string | number | boolean) => {
    setFields(prev => {
      const next = { ...prev, [key]: value };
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
    setCompressingSlot(config.compress ? slot : null);
    try {
      const picked: PendingMedia[] = [];
      for (const original of selection.accepted) {
        let file = original;
        if (config.compress) {
          const { file: compressed } = await compressImageToWebp(original, { maxBytes: config.maxBytes });
          file = compressed;
        }
        picked.push({
          id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          slot,
          kind,
          file,
          previewUrl: URL.createObjectURL(file),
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

  const handleSubmit = useCallback(() => {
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
    const scope = buildScope(facets, fields);
    for (const field of schema.fields) {
      if (field.type === 'media') continue;
      if (!isFieldVisible(field, scope)) continue;
      const value = fields[field.key];
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed !== '') submitFields[field.key] = trimmed;
        continue;
      }
      if (value !== undefined) submitFields[field.key] = value;
    }

    const modelInfo = findModel(plugin, model);
    const job: PluginJob = {
      id: `plugin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      status: 'uploading',
      pluginId: plugin.id,
      pluginName: plugin.name,
      pluginVersion: plugin.version,
      model,
      modelLabel: modelInfo?.shortName || modelInfo?.name || model,
      prompt: promptField ? String(submitFields[promptField.key] ?? '') : '',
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
      prompt: job.prompt,
      referenceCount: items.length,
      estimatedCost: cost === null ? null : `${job.currency} ${(cost * parallelCount).toFixed(2)}`,
      warning: agentTask?.task.resourceId ? t('generationConfirm.retryWarning') : undefined,
    };
    const submit = () => {
      if (agentTask) {
        submitLock.current = true;
        setSubmitting(true);
      }
      const submittedJob = { ...job, createdAt: new Date().toISOString() };
      startPluginJob({
        job: submittedJob,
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
      onJobStarted?.(submittedJob.id);
      agentTask?.onUpdate({ status: 'running', resourceId: submittedJob.id, error: undefined, result: undefined });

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
  }, [agentTask, check, compressingSlot, cost, credential, draftReady, facets, fields, media, mediaFields, model, onConfigureCredential, onJobStarted, parallelCount, plugin, promptField, schema, showToast, t]);

  const body = bodyEntries(schema);
  const activePromptField = promptField;
  const promptMaxLength = activePromptField?.maxLength || 0;
  const promptValue = activePromptField ? String(fields[activePromptField.key] ?? '') : '';
  const visibleMediaFields = mediaFields.filter(entry => body.includes(entry.field.key));
  const promptTextareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [isDragOver, setIsDragOver] = useState(false);
  const [assetPickerSlot, setAssetPickerSlot] = useState<{ key: string; maxCount: number } | null>(null);
  const [optimizeOpen, setOptimizeOpen] = useState(false);
  const [optimizedText, setOptimizedText] = useState('');
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);
  const optimizeHandleRef = useRef<StreamPromptOptimizeHandle | null>(null);

  useEffect(() => () => {
    optimizeHandleRef.current?.abort();
  }, []);

  const handleOptimize = useCallback(() => {
    if (!activePromptField) return;
    const textModel = getDefaultConfiguredTextModel('promptOptimize');
    if (!textModel?.apiKey || !textModel.baseUrl || !textModel.modelId) {
      showToast?.(t('errors.configureDefaultTextModel'), 'error');
      onConfigureCredential?.();
      return;
    }
    const currentPrompt = String(fields[activePromptField.key] ?? '').trim();
    if (!currentPrompt) return;

    optimizeHandleRef.current?.abort();
    setOptimizedText('');
    setOptimizeError(null);
    setOptimizing(true);
    setOptimizeOpen(true);

    const handle = streamPromptOptimize(
      { apiKey: textModel.apiKey, model: textModel.id, mode: 'video', prompt: currentPrompt },
      {
        onDelta(token) { setOptimizedText(prev => prev + token); },
        onDone() { setOptimizing(false); },
        onError(err) { setOptimizeError(err.message); setOptimizing(false); },
      },
      textModel.baseUrl,
    );
    optimizeHandleRef.current = handle;
  }, [activePromptField, fields, onConfigureCredential, showToast, t]);

  const handleOptimizeCancel = useCallback(() => {
    optimizeHandleRef.current?.abort();
    optimizeHandleRef.current = null;
    setOptimizing(false);
    setOptimizedText('');
    setOptimizeError(null);
  }, []);

  const handleOptimizeAccept = useCallback(() => {
    if (activePromptField && optimizedText) {
      const next = promptMaxLength > 0 ? optimizedText.slice(0, promptMaxLength) : optimizedText;
      handleFieldChange(activePromptField.key, next);
    }
    optimizeHandleRef.current = null;
    setOptimizedText('');
    setOptimizeError(null);
  }, [activePromptField, handleFieldChange, optimizedText, promptMaxLength]);

  const handleImportAssetsForSlot = async (assets: ImageAsset[]) => {
    if (!assetPickerSlot || assets.length === 0) return;
    const { key, maxCount } = assetPickerSlot;
    setAssetPickerSlot(null);
    const files: File[] = [];
    for (const asset of assets) {
      try {
        const blob = await getAssetBlob(asset.id);
        if (!blob) continue;
        files.push(new File([blob], asset.name || `${asset.id}.png`, { type: asset.mimeType || blob.type || 'image/png' }));
      } catch {
        // Ignore single broken blob
      }
    }
    if (files.length > 0) {
      await handleFilesPick(key, 'images', maxCount, files);
    }
  };

  useEffect(() => {
    if (!skillPromptDraft || !activePromptField) return;
    handleFieldChange(
      activePromptField.key,
      promptMaxLength > 0 ? skillPromptDraft.prompt.slice(0, promptMaxLength) : skillPromptDraft.prompt,
    );
    promptTextareaRef.current?.focus();
    promptTextareaRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skillPromptDraft]);

  const handleComposerDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    const dropped = Array.from(event.dataTransfer.files || []);
    if (dropped.length === 0) return;
    const kindToMime: Record<MediaKind, string> = { images: 'image/', videos: 'video/', audios: 'audio/' };
    for (const entry of visibleMediaFields) {
      const kind = (entry.field.kind || 'images') as MediaKind;
      const matched = dropped.filter(file => file.type.startsWith(kindToMime[kind]));
      if (matched.length > 0) {
        void handleFilesPick(entry.field.key, kind, entry.maxCount, matched);
      }
    }
  };

  const hasAnyMedia = visibleMediaFields.some(entry => (media[entry.field.key]?.length ?? 0) > 0);
  const submitDisabled = !draftReady || submitting || agentTask?.task.status === 'running' || !check.ok || Boolean(compressingSlot);

  return (
    <div className="w-full space-y-2">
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

      <div
        onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleComposerDrop}
        className={cn('nova-composer studio-composer nova-blur-in', isDragOver && 'ring-2 ring-primary/40')}
      >
        {!credential.apiKey && (
          <button
            type="button"
            onClick={onConfigureCredential}
            className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-700 transition-colors hover:bg-amber-500/15 dark:text-amber-400"
          >
            <PackageOpen className="size-3.5 shrink-0" />
            <span>
              {t('plugins.missingCredentialBanner', { label: plugin.credential.label })}
            </span>
          </button>
        )}

        {visibleMediaFields.length > 0 && (
          <div className="nova-composer-attachments">
            {visibleMediaFields.map(entry => {
              const kind = (entry.field.kind || 'images') as MediaKind;
              const items = media[entry.field.key] || [];
              const busy = compressingSlot === entry.field.key;
              const Icon = kind === 'videos' ? Video : kind === 'audios' ? Music : ImageIcon;
              const label = entry.field.label || entry.field.key;
              return (
                <div key={entry.field.key} className="inline-flex items-center">
                  <input
                    ref={el => { mediaInputRefs.current[entry.field.key] = el; }}
                    type="file"
                    accept={getAcceptAttribute(kind)}
                    multiple={entry.maxCount > 1}
                    className="hidden"
                    onChange={event => {
                      const picked = Array.from(event.target.files ?? []);
                      if (picked.length > 0) void handleFilesPick(entry.field.key, kind, entry.maxCount, picked);
                      event.target.value = '';
                    }}
                  />
                  {kind === 'images' ? (
                    <div
                      className={cn(
                        'studio-split-attach',
                        (busy || items.length >= entry.maxCount) && 'opacity-45 pointer-events-none',
                      )}
                      title={entry.field.hint || label}
                    >
                      <div className="studio-split-attach-base">
                        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Icon className="size-3.5" />}
                        <span>{label}</span>
                        <span className={cn(
                          'rounded-full px-1.5 py-0.5 text-[10px] tabular-nums',
                          items.length > 0 ? 'bg-primary/15 font-semibold text-primary' : 'bg-foreground/[0.06] text-muted-foreground',
                        )}>
                          {items.length}/{entry.maxCount}
                        </span>
                      </div>
                      <div className="studio-split-attach-actions">
                        <button
                          type="button"
                          onClick={() => mediaInputRefs.current[entry.field.key]?.click()}
                          disabled={busy || items.length >= entry.maxCount}
                          title="本地上传参考图"
                        >
                          <Upload className="size-3" />
                          <span>上传</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAssetPickerSlot({ key: entry.field.key, maxCount: entry.maxCount })}
                          disabled={busy || items.length >= entry.maxCount}
                          title="从素材库导入"
                        >
                          <ImagePlus className="size-3" />
                          <span>素材库</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="studio-attach-pill"
                      disabled={busy || items.length >= entry.maxCount}
                      onClick={() => mediaInputRefs.current[entry.field.key]?.click()}
                      title={entry.field.hint || label}
                    >
                      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Icon className="size-3.5" />}
                      <span>{label}</span>
                      <span className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] tabular-nums',
                        items.length > 0 ? 'bg-primary/15 font-semibold text-primary' : 'bg-foreground/[0.06] text-muted-foreground',
                      )}>
                        {items.length}/{entry.maxCount}
                      </span>
                    </button>
                  )}
                </div>
              );
            })}

            {hasAnyMedia && (
              <div className="flex w-full flex-wrap items-center gap-2 pt-1.5">
                {visibleMediaFields.flatMap(entry => {
                  const kind = (entry.field.kind || 'images') as MediaKind;
                  const items = media[entry.field.key] || [];
                  return items.map((item, index) => (
                    kind === 'images' ? (
                      <div key={item.id} className="group relative size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-black">
                        <img src={item.previewUrl} alt={item.file.name} className="size-full object-cover" />
                        <button
                          type="button"
                          onClick={() => handleRemoveMedia(entry.field.key, index)}
                          aria-label={t('plugins.mediaField.removeFileAria', { name: item.file.name })}
                          className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-opacity hover:bg-destructive group-hover:opacity-100"
                        >
                          <X className="size-2.5" />
                        </button>
                      </div>
                    ) : (
                      <div key={item.id} className="flex max-w-full items-center gap-1.5 rounded-full border border-border/70 bg-muted/60 px-2.5 py-1 text-xs">
                        {kind === 'videos' ? <Film className="size-3 text-blue-400" /> : <Music className="size-3 text-emerald-400" />}
                        <span className="max-w-[9rem] truncate font-mono text-[11px]">{item.file.name}</span>
                        <span className="shrink-0 text-[10px] text-muted-foreground">{formatBytes(item.file.size)}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveMedia(entry.field.key, index)}
                          aria-label={t('plugins.mediaField.removeFileAria', { name: item.file.name })}
                          className="ml-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-destructive"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    )
                  ));
                })}
              </div>
            )}
          </div>
        )}

        {activePromptField && (
          <div className="nova-composer-text">
            <Textarea
              ref={promptTextareaRef}
              value={promptValue}
              onChange={event => {
                const raw = event.target.value;
                handleFieldChange(activePromptField.key, promptMaxLength > 0 ? raw.slice(0, promptMaxLength) : raw);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.shiftKey || event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (!submitDisabled) handleSubmit();
                }
              }}
              placeholder={activePromptField.placeholder || t('plugins.startGenerate')}
              rows={3}
              className="min-h-[68px] max-h-44 flex-1 resize-none border-0 bg-transparent px-0 py-1 text-[15px] leading-[26px] placeholder:text-placeholder focus-visible:border-0 focus-visible:ring-0"
            />
            <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="rounded-lg text-muted-foreground hover:text-foreground"
                onClick={handleOptimize}
                disabled={!promptValue.trim() || optimizing}
                title={t('imageGen.optimizePromptTitle')}
              >
                <Sparkles className="h-4 w-4" />
              </Button>
              {promptValue.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="rounded-lg text-muted-foreground hover:text-foreground"
                  onClick={() => handleFieldChange(activePromptField.key, '')}
                  title={t('plugins.clearField')}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        )}

        {body.some(key => {
          const field = findField(schema, key);
          return field && field.key !== activePromptField?.key && (field.type === 'text' || field.type === 'textarea' || field.type === 'switch') && isFieldVisible(field, buildScope(facets, fields));
        }) && (
          <div className="space-y-2 px-4 pb-2">
            {body.map(key => {
              const field = findField(schema, key);
              if (!field || field.key === activePromptField?.key || field.type === 'media') return null;
              if (field.type !== 'text' && field.type !== 'textarea' && field.type !== 'switch') return null;
              if (!isFieldVisible(field, buildScope(facets, fields))) return null;
              if (field.type === 'switch') {
                return (
                  <SwitchFieldControl
                    key={field.key}
                    field={field}
                    value={fields[field.key] === true}
                    onChange={value => handleFieldChange(field.key, value)}
                  />
                );
              }
              return (
                <TextFieldControl
                  key={field.key}
                  field={field}
                  value={String(fields[field.key] ?? '')}
                  stretch={false}
                  onChange={value => handleFieldChange(field.key, value)}
                />
              );
            })}
          </div>
        )}

        <div className="nova-composer-toolbar studio-pill-controls">
          <PluginPicker plugins={plugins} activeId={plugin.id} onSelect={onSelectPlugin} />
          <SchemaToolbar
            plugin={plugin}
            facets={facets}
            fields={fields}
            model={model}
            onFacetChange={handleFacetChange}
            onFieldChange={handleFieldChange}
            parallelCount={parallelCount}
            onParallelChange={setParallelCount}
          />
          {model && cost !== null && (
            <div className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground sm:flex">
              <PluginTotalPrice plugin={plugin} modelId={model} cost={cost} parallelCount={parallelCount} />
            </div>
          )}
          <button
            type="button"
            className="nova-send ml-auto shrink-0"
            disabled={submitDisabled}
            onClick={handleSubmit}
            title={check.reason ?? t('plugins.startGenerate')}
          >
            {compressingSlot ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <PromptOptimizeDialog
        open={optimizeOpen}
        onOpenChange={(open) => { if (!open) handleOptimizeCancel(); setOptimizeOpen(open); }}
        originalPrompt={promptValue}
        optimizedPrompt={optimizedText}
        loading={optimizing}
        error={optimizeError}
        onAccept={handleOptimizeAccept}
        onCancel={handleOptimizeCancel}
      />

      <AgentAssetPickerDialog
        open={Boolean(assetPickerSlot)}
        maxSelected={assetPickerSlot ? Math.max(1, assetPickerSlot.maxCount - (media[assetPickerSlot.key]?.length ?? 0)) : 1}
        onOpenChange={(open) => { if (!open) setAssetPickerSlot(null); }}
        onConfirm={(assets) => void handleImportAssetsForSlot(assets)}
      />
    </div>
  );
}

/** 布尔开关字段。提交时始终带上 true/false，不因为是 false 就被丢弃。 */
function SwitchFieldControl({
  field,
  value,
  onChange,
}: {
  field: PluginField;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/50 bg-muted/20 px-3.5 py-2.5">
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
}: {
  field: PluginField;
  value: string;
  stretch: boolean;
  onChange: (value: string) => void;
}) {
  const { locale, t } = useI18n();
  const maxLength = field.maxLength || 0;
  const separator = locale === 'zh-CN' ? '，' : ', ';

  return (
    <div className={cn('space-y-2', stretch && 'xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:space-y-0 xl:gap-2')}>
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <SchemaIcon name={field.icon} className="size-3.5 text-primary" />
          {field.label || field.key}
          {field.required && <span className="text-destructive">*</span>}
        </label>
        <div className="flex items-center gap-2">
          {maxLength > 0 && (
            <span className="font-mono text-[11px] text-muted-foreground">
              {value.length}/{maxLength}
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
      </div>

      <Textarea
        value={value}
        onChange={event => onChange(maxLength > 0 ? event.target.value.slice(0, maxLength) : event.target.value)}
        placeholder={field.placeholder}
        rows={field.rows || (field.type === 'textarea' ? 9 : 2)}
        className={cn(
          'resize-y rounded-2xl border-border bg-muted/20 p-3.5 text-xs leading-relaxed focus-visible:ring-primary sm:text-sm',
          field.type === 'textarea' && 'min-h-[180px] sm:min-h-[220px]',
          stretch && 'xl:min-h-[140px] xl:flex-1 xl:resize-none',
        )}
      />

      {field.presets && field.presets.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {field.presets.map((preset, index) => (
            <button
              key={index}
              type="button"
              onClick={() => {
                const next = value ? `${value}${separator}${preset}` : preset;
                onChange(maxLength > 0 ? next.slice(0, maxLength) : next);
              }}
              className="inline-flex items-center rounded-xl border border-border/40 bg-muted/50 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              + {preset.split(/[，,]/)[0]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
