'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2 } from 'lucide-react';
import { PromptOptimizeDialog } from '@/components/PromptOptimizeDialog';
import { streamPromptOptimize, type StreamPromptOptimizeHandle } from '@/lib/prompt-optimize-client';
import type { RefImageData } from '@/lib/job-store';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { loadJsonFromStorage, saveJsonToStorage } from '@/lib/settings-storage';
import { GifParametersPanel, type GifUploadedRef } from '@/components/gif/GifParametersPanel';
import { GifReviewPanel } from '@/components/gif/GifReviewPanel';
import { MissingApiKeyDialog } from '@/components/MissingApiKeyDialog';
import { ConfirmDialog } from '@/components/workspace/dialogs/ConfirmDialog';
import { GenerationConfirmDialog, type GenerationConfirmation } from '@/components/workspace/dialogs/GenerationConfirmDialog';
import { HistoryImagePreview } from '@/components/workspace/results/HistoryImagePreview';
import { GifModeChoiceDialog } from '@/components/GifModeChoiceDialog';
import { GifFrameTuner } from '@/components/GifFrameTuner';
import { prepareUploadImage, getOptimizationBadge } from '@/lib/upload-image-cache';
import { extractGridCells, type ExtractedGrid } from '@/lib/gif-encoder';
import {
  DEFAULT_GPT_IMAGE_ADVANCED_PARAMS,
  getGptImageAdvancedParamsForModel,
  supportsNativeImageOutput,
  type GptImageAdvancedParams,
  type GptImageBackground,
  type GptImageQuality,
  type GptImageStyle,
} from '@/lib/model-capabilities';
import {
  GIF_DEFAULT_FRAME_DELAY_MS,
  GIF_DEFAULT_LOOP_COUNT,
  GIF_DEFAULT_FRAME_PADDING,
  GIF_MAX_FRAME_PADDING,
  GIF_MAX_REF_IMAGES,
  getDefaultGifModelId,
  getGifCompatibleModels,
  needsOverwriteConfirm,
  type GifModel,
} from '@/lib/gif-job-store';

import { MAX_UPLOAD_SIZE_BYTES } from '@/lib/constants';
import { useGifWorkflow } from '@/hooks/useGifWorkflow';
import { MODEL_REGISTRY_UPDATED_EVENT } from '@/lib/nova-models';
import { resolveImageTaskProvider } from '@/lib/ccode-task-client';
import { DEFAULT_NATIVE_GIF_FRAME_COUNT, DEFAULT_NATIVE_GIF_FRAME_DURATION_MS, getNativeGifParamsError, normalizeNativeGifParams } from '@/lib/native-gif';
import type { ImageActionPayload } from '@/lib/image-actions';
import { getDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';
import { loadWorkbenchDraft, saveWorkbenchDraft } from '@/lib/workbench-task-draft-store';

interface GifGenerationWorkspaceProps {
  wideMode?: boolean;
  hasApiKey: boolean;
  onConfigureApiKey: () => void;
  onError: (message: string) => void;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  agentTask?: AgentWorkbenchBinding;
}

const SETTINGS_KEY = 'nova-gif-settings';

interface PersistedSettings {
  nativeGif: boolean;
  gifFrameCount: number;
  gifFrameDurationMs: number;
  model: GifModel;
  loop: boolean;
  frameDelayMs: number;
  loopCount: number;
  closedLoop: boolean;
  framePadding: number;
  gptImageQuality: GptImageQuality;
  gptImageStyle: GptImageStyle;
  gptImageBackground: GptImageBackground;
}

export function GifGenerationWorkspace({ wideMode = false, hasApiKey, onConfigureApiKey, onError, showToast, agentTask }: GifGenerationWorkspaceProps) {
  const { t } = useI18n();
  const scope = agentTask ? JSON.stringify([agentTask.sessionId, agentTask.task.id]) : undefined;
  const workflow = useGifWorkflow(scope);
  const [gifModelOptions, setGifModelOptions] = useState(getGifCompatibleModels);
  useEffect(() => {
    const refreshModels = () => setGifModelOptions(getGifCompatibleModels());
    window.addEventListener(MODEL_REGISTRY_UPDATED_EVENT, refreshModels);
    return () => window.removeEventListener(MODEL_REGISTRY_UPDATED_EVENT, refreshModels);
  }, []);

  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<GifModel>(getDefaultGifModelId);
  const [nativeGif, setNativeGif] = useState(true);
  const [gifFrameCount, setGifFrameCount] = useState(DEFAULT_NATIVE_GIF_FRAME_COUNT);
  const [gifFrameDurationMs, setGifFrameDurationMs] = useState(DEFAULT_NATIVE_GIF_FRAME_DURATION_MS);
  const nativeGifActive = supportsNativeImageOutput(model) && nativeGif;
  const [gptImageAdvancedParams, setGptImageAdvancedParams] = useState<GptImageAdvancedParams>(DEFAULT_GPT_IMAGE_ADVANCED_PARAMS);
  const [loop, setLoop] = useState(true);
  const [closedLoop, setClosedLoop] = useState(false);
  const [frameDelayMs, setFrameDelayMs] = useState<number>(GIF_DEFAULT_FRAME_DELAY_MS);
  const [loopCount, setLoopCount] = useState<number>(GIF_DEFAULT_LOOP_COUNT);
  const [framePadding, setFramePadding] = useState<number>(GIF_DEFAULT_FRAME_PADDING);
  const [refFiles, setRefFiles] = useState<GifUploadedRef[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const agentUpdateRef = useRef(agentTask?.onUpdate);
  useEffect(() => { agentUpdateRef.current = agentTask?.onUpdate; }, [agentTask?.onUpdate]);
  const initializedAgentRef = useRef(false);
  const [initialAgentTask] = useState(agentTask);
  const [agentReady, setAgentReady] = useState(false);
  const [draftSaveError, setDraftSaveError] = useState(false);
  const agentStatus = agentTask?.task.status;
  const agentResourceId = agentTask?.task.resourceId;
  const agentError = agentTask?.task.error;

  useEffect(() => {
    if (!initialAgentTask || initializedAgentRef.current || !settingsReady) return;
    initializedAgentRef.current = true;
    let cancelled = false;
    void loadWorkbenchDraft<PersistedSettings & { prompt?: string; refs?: GifUploadedRef[] }>(`${SETTINGS_KEY}:${scope}`).then(saved => {
      if (cancelled) return;
      const draft = saved ?? loadJsonFromStorage<PersistedSettings & { prompt?: string; refs?: GifUploadedRef[] }>(`${SETTINGS_KEY}:${scope}`);
      const params = initialAgentTask.task.parameters;
      const options = getGifCompatibleModels();
      const requestedModel = draft.model ?? params?.model;
      setPrompt(draft.prompt ?? initialAgentTask.task.prompt);
      setRefFiles(draft.refs ?? initialAgentTask.images.map(image => ({ ...image, preview: image.dataUrl })));
      if (typeof requestedModel === 'string' && options.some(option => option.value === requestedModel)) setModel(requestedModel);
      if (typeof (draft.nativeGif ?? params?.nativeGif) === 'boolean') setNativeGif((draft.nativeGif ?? params?.nativeGif) as boolean);
      else if (initialAgentTask.images.length) setNativeGif(false);
      if (typeof (draft.loop ?? params?.loop) === 'boolean') setLoop((draft.loop ?? params?.loop) as boolean);
      if (typeof (draft.closedLoop ?? params?.closedLoop) === 'boolean') setClosedLoop((draft.closedLoop ?? params?.closedLoop) as boolean);
      if (typeof (draft.frameDelayMs ?? params?.frameDelayMs) === 'number') setFrameDelayMs((draft.frameDelayMs ?? params?.frameDelayMs) as number);
      if (typeof (draft.loopCount ?? params?.loopCount) === 'number') setLoopCount((draft.loopCount ?? params?.loopCount) as number);
      if (typeof (draft.framePadding ?? params?.framePadding) === 'number') setFramePadding((draft.framePadding ?? params?.framePadding) as number);
      const nativeParams = normalizeNativeGifParams(draft.gifFrameCount ?? params?.gifFrameCount as number, draft.gifFrameDurationMs ?? params?.gifFrameDurationMs as number);
      if (draft.gifFrameCount !== undefined || params?.gifFrameCount !== undefined) setGifFrameCount(nativeParams.gifFrameCount);
      if (draft.gifFrameDurationMs !== undefined || params?.gifFrameDurationMs !== undefined) setGifFrameDurationMs(nativeParams.gifFrameDurationMs);
      const selectedModel = typeof requestedModel === 'string' && options.some(option => option.value === requestedModel) ? requestedModel : getDefaultGifModelId();
      setGptImageAdvancedParams(getGptImageAdvancedParamsForModel(selectedModel, {
        quality: (draft.gptImageQuality ?? params?.gptImageQuality) as GptImageQuality,
        style: (draft.gptImageStyle ?? params?.gptImageStyle) as GptImageStyle,
        background: (draft.gptImageBackground ?? params?.gptImageBackground) as GptImageBackground,
      }));
      setAgentReady(true);
    });
    return () => { cancelled = true; initializedAgentRef.current = false; };
  }, [initialAgentTask, scope, settingsReady]);

  useEffect(() => {
    if (!scope || !agentReady) return;
    let cancelled = false;
    void saveWorkbenchDraft(`${SETTINGS_KEY}:${scope}`, { prompt, refs: refFiles, model, nativeGif, loop, closedLoop, frameDelayMs, loopCount, framePadding, gifFrameCount, gifFrameDurationMs, gptImageQuality: gptImageAdvancedParams.quality, gptImageStyle: gptImageAdvancedParams.style, gptImageBackground: gptImageAdvancedParams.background }).then(() => { if (!cancelled) setDraftSaveError(false); }, () => { if (!cancelled) setDraftSaveError(true); });
    return () => { cancelled = true; };
  }, [scope, agentReady, prompt, refFiles, model, nativeGif, loop, closedLoop, frameDelayMs, loopCount, framePadding, gifFrameCount, gifFrameDurationMs, gptImageAdvancedParams]);

  useEffect(() => {
    if (!scope || !workflow.job) return;
    const job = workflow.job;
    const status = job.status === 'done' ? workflow.gifBlob ? 'completed' : job.warning ? 'review' : 'running' : job.status === 'failed' ? 'failed' : job.status === 'review_grid' ? 'review' : 'running';
    if (agentStatus !== status || agentResourceId !== job.id || agentError !== job.error) {
      agentUpdateRef.current?.({ status, resourceId: job.id, error: job.error });
    }
  }, [scope, agentStatus, agentResourceId, agentError, workflow.job, workflow.gifBlob]);

  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [pending, setPending] = useState<{ summary: GenerationConfirmation; input: typeof submitInput; provider: ReturnType<typeof resolveImageTaskProvider> } | null>(null);
  const pendingRef = useRef(false);
  const submitLock = useRef(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [missingKeyOpen, setMissingKeyOpen] = useState(false);
  const [modeChoiceOpen, setModeChoiceOpen] = useState(false);
  const [extractedGrid, setExtractedGrid] = useState<ExtractedGrid | null>(null);
  const [tunerOpen, setTunerOpen] = useState(false);
  const [extracting, setExtracting] = useState(false);

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [refreshCooldownEnd, setRefreshCooldownEnd] = useState(0);
  const [refreshCooldownActive, setRefreshCooldownActive] = useState(false);
  const dropRef = useRef<HTMLDivElement>(null);

  // 提示词优化
  const [optimizeOpen, setOptimizeOpen] = useState(false);
  const [optimizedText, setOptimizedText] = useState('');
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);
  const optimizeHandleRef = useRef<StreamPromptOptimizeHandle | null>(null);

  const handleOptimize = useCallback(() => {
    const textModel = getDefaultConfiguredTextModel('promptOptimize');
    if (!textModel?.apiKey || !textModel.baseUrl || !textModel.modelId || !prompt.trim()) return;

    optimizeHandleRef.current?.abort();
    setOptimizedText('');
    setOptimizeError(null);
    setOptimizing(true);
    setOptimizeOpen(true);

    const images = nativeGifActive ? [] : refFiles.map(f => ({ dataUrl: f.dataUrl, mimeType: f.mimeType }));
    const handle = streamPromptOptimize(
      { apiKey: textModel.apiKey, model: textModel.id, mode: nativeGifActive ? 'native-gif' : 'gif', prompt: prompt.trim(), images },
      {
        onDelta(token) { setOptimizedText(prev => prev + token); },
        onDone() { setOptimizing(false); },
        onError(err) { setOptimizeError(err.message); setOptimizing(false); },
      },
      textModel.baseUrl,
    );
    optimizeHandleRef.current = handle;
  }, [prompt, refFiles, nativeGifActive]);

  const handleOptimizeCancel = useCallback(() => {
    optimizeHandleRef.current?.abort();
    optimizeHandleRef.current = null;
    setOptimizing(false);
    setOptimizedText('');
    setOptimizeError(null);
  }, []);

  const handleOptimizeAccept = useCallback(() => {
    if (optimizedText) setPrompt(optimizedText);
    optimizeHandleRef.current = null;
    setOptimizedText('');
    setOptimizeError(null);
  }, [optimizedText]);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      const saved = loadJsonFromStorage<PersistedSettings>(SETTINGS_KEY);
      const defaultModel = getDefaultGifModelId();
      const savedModel = saved.model && getGifCompatibleModels().some((option) => option.value === saved.model)
        ? saved.model
        : defaultModel;
      setModel(savedModel);
      setGptImageAdvancedParams(getGptImageAdvancedParamsForModel(savedModel, {
        quality: saved.gptImageQuality,
        style: saved.gptImageStyle,
        background: saved.gptImageBackground,
      }));
      if (typeof saved.loop === 'boolean') {
        setLoop(saved.loop);
      }
      if (typeof saved.closedLoop === 'boolean') {
        setClosedLoop(saved.closedLoop);
      }
      if (typeof saved.frameDelayMs === 'number' && saved.frameDelayMs >= 50 && saved.frameDelayMs <= 1000) {
        setFrameDelayMs(saved.frameDelayMs);
      }
      if (typeof saved.loopCount === 'number' && saved.loopCount >= 0 && saved.loopCount <= 999) {
        setLoopCount(saved.loopCount);
      }
      if (typeof saved.framePadding === 'number' && saved.framePadding >= 0 && saved.framePadding <= GIF_MAX_FRAME_PADDING) {
        setFramePadding(saved.framePadding);
      }
      setNativeGif(saved.nativeGif !== false);
      const nativeParams = normalizeNativeGifParams(saved.gifFrameCount, saved.gifFrameDurationMs);
      setGifFrameCount(nativeParams.gifFrameCount);
      setGifFrameDurationMs(nativeParams.gifFrameDurationMs);
      setSettingsReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!settingsReady || (scope && !agentReady) || gifModelOptions.some(option => option.value === model)) return;
    const fallbackModel = getDefaultGifModelId();
    if (fallbackModel === model) return;
    queueMicrotask(() => {
      setModel(fallbackModel);
      setGptImageAdvancedParams(previous => getGptImageAdvancedParamsForModel(fallbackModel, previous));
    });
  }, [agentReady, gifModelOptions, model, scope, settingsReady]);

  useEffect(() => {
    if (!settingsReady || scope) return;
    saveJsonToStorage(SETTINGS_KEY, {
      nativeGif,
      gifFrameCount,
      gifFrameDurationMs,
      model,
      loop,
      closedLoop,
      frameDelayMs,
      loopCount,
      framePadding,
      gptImageQuality: gptImageAdvancedParams.quality,
      gptImageStyle: gptImageAdvancedParams.style,
      gptImageBackground: gptImageAdvancedParams.background,
    });
  }, [model, loop, closedLoop, frameDelayMs, loopCount, framePadding, gptImageAdvancedParams, settingsReady, nativeGif, gifFrameCount, gifFrameDurationMs, scope]);

  useEffect(() => {
    if (!workflow.startedAt || (workflow.job?.status !== 'generating_grid' && workflow.job?.status !== 'generating_gif')) {
      return;
    }

    const updateElapsed = () => {
      setElapsedSeconds(Math.floor((Date.now() - (workflow.startedAt || Date.now())) / 1000));
    };

    queueMicrotask(updateElapsed);
    const timer = setInterval(updateElapsed, 1000);
    return () => clearInterval(timer);
  }, [workflow.startedAt, workflow.job?.status]);

  useEffect(() => {
    if (!refreshCooldownEnd) return;
    const delay = Math.max(0, refreshCooldownEnd - Date.now());
    const timer = window.setTimeout(() => setRefreshCooldownActive(false), delay);
    return () => window.clearTimeout(timer);
  }, [refreshCooldownEnd]);

  const status = workflow.job?.status || 'idle';
  const generating = status === 'generating_grid' || status === 'generating_gif';

  const processFiles = useCallback(async (fileList: FileList | File[]) => {
    if (nativeGifActive) return;
    const files = Array.from(fileList).filter(file => file.type.startsWith('image/'));
    if (files.length === 0) {
      setUploadError(t('gif.errors.selectImage' as never) || t('reversePrompt.errors.selectImage'));
      return;
    }
    if (refFiles.length + files.length > GIF_MAX_REF_IMAGES) {
      setUploadError(t('gif.errors.maxRefLimit', { max: GIF_MAX_REF_IMAGES }));
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const accepted: GifUploadedRef[] = [];
      for (const file of files) {
        const optimized = await prepareUploadImage(file);
        if (optimized.processedSize > MAX_UPLOAD_SIZE_BYTES) {
          setUploadError(t('reversePrompt.errors.fileTooLarge', { name: file.name }));
          continue;
        }
        accepted.push({
          id: optimized.id,
          name: optimized.name,
          dataUrl: optimized.dataUrl,
          mimeType: optimized.mimeType,
          preview: optimized.preview,
          badge: getOptimizationBadge(optimized.originalSize, optimized.processedSize, optimized.cacheHit),
        });
      }
      setRefFiles(prev => {
        const existingIds = new Set(prev.map(f => f.id));
        const uniqueNew = accepted.filter(f => !existingIds.has(f.id));
        return uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
      });
    } catch {
      setUploadError(t('reversePrompt.errors.fileReadFailed'));
    } finally {
      setUploading(false);
    }
  }, [refFiles.length, nativeGifActive, t]);

  const handleDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDragOver(false);
    if (hasApiKey && event.dataTransfer.files.length > 0) {
      void processFiles(event.dataTransfer.files);
    }
  }, [hasApiKey, processFiles]);

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      void processFiles(event.target.files);
      event.target.value = '';
    }
  };

  const handleRemoveRef = useCallback((id: string) => {
    setRefFiles(prev => prev.filter(file => file.id !== id));
  }, []);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (!hasApiKey || uploading || nativeGifActive) return;
      const target = event.target as HTMLElement;
      // 只处理粘贴目标在本表单容器内的事件，避免与其他全局粘贴处理器冲突
      if (!dropRef.current?.contains(target)) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      const images: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) images.push(file);
        }
      }
      if (images.length > 0) {
        event.preventDefault();
        void processFiles(images);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [hasApiKey, uploading, processFiles, nativeGifActive]);

  const handleModelChange = useCallback((value: GifModel) => {
    setModel(value);
    setGptImageAdvancedParams(prev => getGptImageAdvancedParamsForModel(value, prev));
  }, []);

  const submitInput = useMemo(() => ({
    nativeGif: nativeGifActive,
    gifFrameCount,
    gifFrameDurationMs,
    prompt,
    loop,
    closedLoop,
    model,
    gptImageQuality: gptImageAdvancedParams.quality,
    gptImageStyle: gptImageAdvancedParams.style,
    gptImageBackground: gptImageAdvancedParams.background,
    refImages: nativeGifActive ? [] : refFiles.map<RefImageData>(file => ({
      id: file.id,
      name: file.name,
      dataUrl: file.dataUrl,
      mimeType: file.mimeType,
    })),
    frameDelayMs,
    loopCount,
    framePadding,
  }), [prompt, loop, closedLoop, model, gptImageAdvancedParams, refFiles, frameDelayMs, loopCount, framePadding, nativeGifActive, gifFrameCount, gifFrameDurationMs]);

  const performSubmit = useCallback(async (input: typeof submitInput, provider: ReturnType<typeof resolveImageTaskProvider>) => {
    try {
      const current = resolveImageTaskProvider(input.model);
      if (current.modelId !== provider.modelId || current.protocol !== provider.protocol || current.baseUrl !== provider.baseUrl || current.apiKey !== provider.apiKey) {
        if (showToast) showToast(t('generationConfirm.providerChanged'), 'error');
        else onError(t('generationConfirm.providerChanged'));
        return;
      }
      await workflow.submitGrid(input);
    } catch (error) {
      const message = error instanceof Error ? error.message : t('gif.errors.submitFailed');
      if (message === t('gif.errors.needGifModel') || message === '请先配置 API 密钥' || message === t('missingApiKey.title')) {
        setMissingKeyOpen(true);
      } else {
        onError(message);
      }
    } finally {
      submitLock.current = false;
    }
  }, [onError, showToast, t, workflow]);

  const handleSubmitClick = useCallback(() => {
    if (pendingRef.current || submitLock.current || !settingsReady || (scope && !agentReady) || generating || uploading || !hasApiKey || !prompt.trim()) return;
    if (nativeGifActive && getNativeGifParamsError(gifFrameCount, gifFrameDurationMs)) return;
    const option = gifModelOptions.find(item => item.value === model);
    if (!option) return;
    let provider;
    try {
      provider = resolveImageTaskProvider(model);
    } catch {
      setMissingKeyOpen(true);
      return;
    }
    if (!provider.apiKey || !provider.baseUrl) {
      setMissingKeyOpen(true);
      return;
    }
    pendingRef.current = true;
    setPending({
      input: submitInput,
      provider,
      summary: {
        title: t('generationConfirm.gifTitle'),
        provider: option.provider,
        model: provider.modelId,
        count: 1,
        prompt,
        referenceCount: submitInput.refImages.length,
        estimatedCost: null,
        parameters: [
          { label: t('generationConfirm.mode'), value: t(nativeGifActive ? 'generationConfirm.nativeGif' : 'generationConfirm.gridGif') },
          ...(nativeGifActive ? [
            { label: t('gif.frameCountLabel'), value: String(gifFrameCount) },
            { label: t('gif.frameDurationLabel'), value: `${gifFrameDurationMs} ms` },
          ] : []),
          { label: t('gif.closedLoopBtn'), value: t(closedLoop ? 'common.enabled' : 'common.disabled') },
          { label: t('generationConfirm.quality'), value: gptImageAdvancedParams.quality },
        ],
        warning: needsOverwriteConfirm(workflow.job) ? t('gif.overwriteMsg') : undefined,
      },
    });
  }, [agentReady, closedLoop, generating, gifFrameCount, gifFrameDurationMs, gifModelOptions, gptImageAdvancedParams.quality, hasApiKey, model, nativeGifActive, prompt, scope, settingsReady, submitInput, t, uploading, workflow.job]);

  const handleResetClick = useCallback(() => {
    if (!workflow.job) return;
    setResetOpen(true);
  }, [workflow.job]);

  const handleEncodeGif = useCallback(() => {
    setModeChoiceOpen(true);
  }, []);

  const handleAutoGenerate = useCallback(() => {
    setModeChoiceOpen(false);
    void workflow.encodeGif({
      loop,
      frameDelayMs,
      loopCount,
      framePadding,
    });
  }, [workflow, loop, frameDelayMs, loopCount, framePadding]);

  const handleTuneGenerate = useCallback(async () => {
    setModeChoiceOpen(false);
    if (!workflow.gridImageUrl) {
      onError(t('gif.errors.cannotReadGrid'));
      return;
    }
    setExtracting(true);
    try {
      const grid = await extractGridCells(workflow.gridImageUrl);
      setExtractedGrid(grid);
      setTunerOpen(true);
    } catch (error) {
      onError(error instanceof Error ? error.message : t('gif.errors.extractFailed'));
    } finally {
      setExtracting(false);
    }
  }, [workflow.gridImageUrl, onError, t]);

  const handleTunerGenerate = useCallback((frames: ImageData[]) => {
    workflow.encodeTunedGif(frames, { loop, frameDelayMs, loopCount, framePadding });
  }, [workflow, loop, frameDelayMs, loopCount, framePadding]);

  const handleTunerClose = useCallback(() => {
    setTunerOpen(false);
    setExtractedGrid(null);
  }, []);

  const handleBackToReview = useCallback(() => {
    if (workflow.job) {
      // 将状态改回 review_grid，允许用户重新生成 GIF
      workflow.updateJobStatus?.('review_grid');
    }
  }, [workflow]);

  const nativeParamsValid = !nativeGifActive || !getNativeGifParamsError(gifFrameCount, gifFrameDurationMs);
  const canSubmit = settingsReady && (!scope || agentReady) && prompt.trim().length > 0 && !generating && !uploading && hasApiKey && gifModelOptions.some(option => option.value === model) && nativeParamsValid;
  const refImageCount = refFiles.length;
  const maxedOut = refImageCount >= GIF_MAX_REF_IMAGES;

  const handleClearClick = useCallback(() => {
    setPrompt('');
    setRefFiles([]);
    setUploadError(null);
  }, []);

  const gridActionPayload = useMemo<ImageActionPayload | undefined>(() => {
    if (!workflow.job || !workflow.gridImageUrl) return undefined;
    return {
      id: `${workflow.job.id}-grid`,
      name: `${workflow.job.nativeGif ? 'gif-native' : 'gif-grid'}-${workflow.job.id}`,
      src: workflow.gridImageUrl,
      storedRef: workflow.job.gridImageRef
        ? { jobId: workflow.job.id, imageRef: workflow.job.gridImageRef, imageIndex: 0 }
        : undefined,
      sourceKind: 'gif',
      sourceLabel: workflow.job.nativeGif ? t('gif.nativeResultTitle') : t('gif.nativeGridResultLabel'),
      sourceRef: workflow.job.id,
      prompt: workflow.job.prompt,
    };
  }, [t, workflow.gridImageUrl, workflow.job]);

  return (
    <div ref={dropRef} className="space-y-4">
      {draftSaveError && <p role="alert">{t('agent.workbench.saveFailed')}</p>}
      <div className={cn(
        'grid grid-cols-1 gap-4 md:grid-cols-2 md:auto-rows-fr',
        wideMode && 'xl:mx-auto xl:max-w-[1500px] xl:grid-cols-[minmax(420px,0.85fr)_minmax(0,1.15fr)]'
      )}>
        <GifParametersPanel
          prompt={prompt}
          onPromptChange={setPrompt}
          model={model}
          nativeGif={nativeGifActive}
          onNativeGifChange={setNativeGif}
          gifFrameCount={gifFrameCount}
          onGifFrameCountChange={setGifFrameCount}
          gifFrameDurationMs={gifFrameDurationMs}
          onGifFrameDurationMsChange={setGifFrameDurationMs}
          modelOptions={gifModelOptions}
          modelPopoverOpen={modelPopoverOpen}
          onModelPopoverOpenChange={setModelPopoverOpen}
          onModelChange={handleModelChange}
          gptImageAdvancedParams={gptImageAdvancedParams}
          onGptImageAdvancedParamsChange={value => {
            setGptImageAdvancedParams(getGptImageAdvancedParamsForModel(model, value));
          }}
          closedLoop={closedLoop}
          onClosedLoopToggle={setClosedLoop}
          refFiles={refFiles}
          onRemoveRef={handleRemoveRef}
          maxedOut={maxedOut}
          isDragOver={isDragOver}
          uploading={uploading}
          uploadError={uploadError}
          onDrop={handleDrop}
          onDragOver={event => { event.preventDefault(); if (hasApiKey) setIsDragOver(true); }}
          onDragLeave={() => setIsDragOver(false)}
          onFileSelect={handleFileSelect}
          disabled={!hasApiKey}
          generating={generating}
          canSubmit={canSubmit}
          onSubmit={handleSubmitClick}
          onConfigureApiKey={() => setMissingKeyOpen(true)}
          onOptimize={handleOptimize}
          onClear={handleClearClick}
        />
        <GifReviewPanel
          nativeGif={nativeGifActive}
          status={status}
          job={workflow.job}
          gridImageUrl={workflow.gridImageUrl}
          gifBlob={workflow.gifBlob}
          elapsedSeconds={elapsedSeconds}
          gifReady={workflow.gifReady}
          loop={loop}
          onLoopToggle={setLoop}
          frameDelayMs={frameDelayMs}
          onFrameDelayChange={setFrameDelayMs}
          loopCount={loopCount}
          onLoopCountChange={setLoopCount}
          framePadding={framePadding}
          onFramePaddingChange={setFramePadding}
          onOpenPreview={() => setPreviewOpen(true)}
          onEncodeGif={handleEncodeGif}
          onDownloadAgain={() => workflow.downloadGif()}
          onRetryRegenerate={handleSubmitClick}
          onReset={handleResetClick}
          onRefreshFromServer={() => {
            setRefreshCooldownActive(true);
            setRefreshCooldownEnd(Date.now() + 5000);
            void workflow.refreshFromServer((msg) => {
            const type = (msg.includes('失败') || msg.includes('错误') || /\b(failed|error)\b/i.test(msg)) ? 'error' as const : 'info' as const;
            if (showToast) showToast(msg, type);
            else onError(msg);
            });
          }}
          isSyncing={workflow.isSyncing}
          refreshCooldownActive={refreshCooldownActive}
          onBackToReview={handleBackToReview}
          gridActionPayload={gridActionPayload}
        />
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">
        {nativeGifActive
          ? t('gif.footerNativeDesc')
          : t('gif.footerGridDesc')}
      </p>

      {previewOpen && workflow.gridImageUrl && createPortal(
        <HistoryImagePreview
          images={[workflow.gridImageUrl]}
          alt={workflow.job?.nativeGif ? t('gif.nativeResultAlt') : t('gif.gridAlt')}
          onClose={() => setPreviewOpen(false)}
          actionPayloads={gridActionPayload ? [gridActionPayload] : undefined}
        />,
        document.body,
      )}

      {pending && (
        <GenerationConfirmDialog
          summary={pending.summary}
          onCancel={() => {
            pendingRef.current = false;
            setPending(null);
          }}
          onConfirm={() => {
            if (!pendingRef.current || submitLock.current) return;
            pendingRef.current = false;
            submitLock.current = true;
            setPending(null);
            void performSubmit(pending.input, pending.provider);
          }}
        />
      )}

      {resetOpen && createPortal(
        <ConfirmDialog
          title={t('gif.resetWorkflowTitle')}
          message={t('gif.resetWorkflowMsg')}
          confirmText={t('common.clear')}
          onConfirm={() => {
            setResetOpen(false);
            void workflow.resetJob();
            if (scope) agentUpdateRef.current?.({ status: 'pending', resourceId: undefined, result: undefined, error: undefined });
          }}
          onCancel={() => setResetOpen(false)}
        />,
        document.body,
      )}

      <MissingApiKeyDialog
        open={missingKeyOpen}
        onOpenChange={setMissingKeyOpen}
        onConfigure={onConfigureApiKey}
      />

      {modeChoiceOpen && createPortal(
        <GifModeChoiceDialog
          onAuto={handleAutoGenerate}
          onTune={() => void handleTuneGenerate()}
          onCancel={() => setModeChoiceOpen(false)}
        />,
        document.body,
      )}

      {extracting && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
            <span className="text-sm">{t('gif.extractingFrames')}</span>
          </div>
        </div>,
        document.body,
      )}

      {tunerOpen && extractedGrid && createPortal(
        <GifFrameTuner
          cells={extractedGrid.cells}
          cellWidth={extractedGrid.cellWidth}
          cellHeight={extractedGrid.cellHeight}
          onGenerate={handleTunerGenerate}
          onClose={handleTunerClose}
        />,
        document.body,
      )}

      <PromptOptimizeDialog
        open={optimizeOpen}
        onOpenChange={(open) => { if (!open) handleOptimizeCancel(); setOptimizeOpen(open); }}
        originalPrompt={prompt}
        optimizedPrompt={optimizedText}
        loading={optimizing}
        error={optimizeError}
        onAccept={handleOptimizeAccept}
        onCancel={handleOptimizeCancel}
      />
    </div>
  );
}
