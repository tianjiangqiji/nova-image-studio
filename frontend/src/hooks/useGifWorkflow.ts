'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@/lib/i18n';
import { clearScopedGifSubscription, isDiscardedWorkbenchScope, setScopedGifSubscription, trackWorkbenchWrite } from '@/lib/agent-workbench-lifecycle';
import { createNovaTask, getNovaTask, ackNovaTask, resolveImageTaskProvider, type ImageReference } from '@/lib/ccode-task-client';
import { novaTaskSocket } from '@/lib/ccode-task-socket';
import { resolveImagePayloadToBlob } from '@/lib/image-actions';
import { buildNativeGifPrompt, DEFAULT_NATIVE_GIF_FRAME_COUNT, DEFAULT_NATIVE_GIF_FRAME_DURATION_MS, getNativeGifParamsError, inspectNativeGif, normalizeNativeGifParams } from '@/lib/native-gif';
import { generateUUID } from '@/lib/uuid';
import {
  downloadAndStoreImages,
  resolveStoredImageRef,
  revokeBlobUrls,
  makeStoredBlobRef,
  deleteStoredBlobs,
  storeImageBlob,
  getStoredBlob,
} from '@/lib/image-downloader';
import type { RefImageData } from '@/lib/job-store';
import {
  GIF_GRID_ASPECT_RATIO,
  GIF_GRID_CUSTOM_SIZE,
  GIF_GRID_OUTPUT_SIZE,
  loadActiveGifJob,
  loadGifTemplate,
  saveActiveGifJob,
  type ActiveGifJob,
  type GifStatus,
} from '@/lib/gif-job-store';
import { buildGifPrompt } from '@/lib/gif-prompt';
import { encodeGifFromGrid, encodeFramesToGif, triggerGifDownload } from '@/lib/gif-encoder';
import {
  getGptImageAdvancedParamsForModel,
  supportsNativeImageOutput,
  type GptImageBackground,
  type GptImageQuality,
  type GptImageStyle,
} from '@/lib/model-capabilities';

export interface SubmitInput {
  nativeGif?: boolean;
  gifFrameCount?: number;
  gifFrameDurationMs?: number;
  prompt: string;
  loop: boolean;
  closedLoop: boolean;
  model: string;
  gptImageQuality: GptImageQuality;
  gptImageStyle: GptImageStyle;
  gptImageBackground: GptImageBackground;
  refImages: RefImageData[];
  frameDelayMs: number;
  loopCount: number;
  framePadding: number;
}

export interface UseGifWorkflowResult {
  job: ActiveGifJob | null;
  gridImageUrl: string | null;
  gifBlob: Blob | null;
  gifReady: boolean;
  startedAt: number | null;
  isApiKeyMissing: boolean;
  isSyncing: boolean;
  submitGrid: (input: SubmitInput) => Promise<void>;
  encodeGif: (params: GifEncodeParams) => Promise<void>;
  encodeTunedGif: (frames: ImageData[], params: GifEncodeParams) => void;
  downloadGif: () => void;
  resetJob: () => Promise<void>;
  refreshFromServer: (onStatus?: (message: string) => void) => Promise<void>;
  updateJobStatus: (status: GifStatus) => void;
}

export interface GifEncodeParams {
  loop: boolean;
  frameDelayMs: number;
  loopCount: number;
  framePadding: number;
}

function buildImageReferences(template: { data: string; mimeType: string }, refs: RefImageData[]): ImageReference[] {
  const result: ImageReference[] = [{ data: template.data, mimeType: template.mimeType || 'image/png' }];
  for (const ref of refs) {
    const base64 = ref.dataUrl.includes(',') ? ref.dataUrl.split(',')[1] : ref.dataUrl;
    result.push({ data: base64, mimeType: ref.mimeType || 'image/png' });
  }
  return result;
}

function nowIso(): string {
  return new Date().toISOString();
}

const pendingGifSubmissions = new Map<string, Promise<string>>();
const pendingGifEncodes = new Set<string>();
const finalizingGifTasks = new Set<string>();

export function useGifWorkflow(scope?: string): UseGifWorkflowResult {
  const [job, setJobState] = useState<ActiveGifJob | null>(null);
  const [gridImageUrl, setGridImageUrl] = useState<string | null>(null);
  const [gifBlob, setGifBlob] = useState<Blob | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [isApiKeyMissing, setIsApiKeyMissing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const jobRef = useRef<ActiveGifJob | null>(null);
  const subscriptionRef = useRef<(() => void) | null>(null);
  const resolvedBlobUrlsRef = useRef<string[]>([]);
  const mountedRef = useRef(false);
  const [restoreVersion, setRestoreVersion] = useState(0);

  const persistJob = useCallback((next: ActiveGifJob | null) => {
    if (isDiscardedWorkbenchScope(scope)) return;
    jobRef.current = next;
    if (mountedRef.current) setJobState(next);
    saveActiveGifJob(next, scope);
    if (!mountedRef.current && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('nova-gif-job-updated', { detail: scope }));
  }, [scope]);

  const updateJob = useCallback((updater: (prev: ActiveGifJob) => ActiveGifJob) => {
    const current = jobRef.current;
    if (!current) return;
    if (loadActiveGifJob(scope)?.id !== current.id) return;
    const next = updater(current);
    persistJob(next);
  }, [persistJob, scope]);

  const clearSubscription = useCallback(() => {
    if (scope) {
      clearScopedGifSubscription(scope);
    }
    if (subscriptionRef.current) {
      try { subscriptionRef.current(); } catch { /* ignore */ }
      subscriptionRef.current = null;
    }
  }, [scope]);

  const revokeResolvedUrls = useCallback(() => {
    if (resolvedBlobUrlsRef.current.length > 0) {
      revokeBlobUrls(resolvedBlobUrlsRef.current);
      resolvedBlobUrlsRef.current = [];
    }
  }, []);

  const loadGridImageUrl = useCallback(async (target: ActiveGifJob): Promise<string | null> => {
    const ref = target.gridImageRef;
    if (!ref) return null;
    if (ref.startsWith('URL:')) return ref.substring(4);
    if (ref.startsWith('IDB:') || ref.startsWith('blob:')) {
      const resolved = await resolveStoredImageRef(target.id, ref, 0);
      if (resolved.blobUrl) {
        resolvedBlobUrlsRef.current.push(resolved.blobUrl);
      }
      return resolved.image && resolved.image !== ref ? resolved.image : null;
    }
    return ref;
  }, []);

  const restoreNativeResult = useCallback(async (target: ActiveGifJob, url: string) => {
    const blob = await resolveImagePayloadToBlob({ src: url, sourceKind: 'gif' });
    const info = await inspectNativeGif(blob);
    if (jobRef.current?.id !== target.id) return;
    setGifBlob(info.frameCount ? blob : null);
    updateJob(prev => ({ ...prev, resultMimeType: info.mimeType, resultFrameCount: info.frameCount, warning: info.warning }));
  }, [updateJob]);

  const finalizeGrid = useCallback(async (
    target: ActiveGifJob,
    images: string[],
    serverTaskId: string,
  ): Promise<void> => {
    if (finalizingGifTasks.has(target.id) || jobRef.current?.id !== target.id || loadActiveGifJob(scope)?.id !== target.id) return;
    finalizingGifTasks.add(target.id);
    const finishWrite = trackWorkbenchWrite(scope);
    try {
      const first = images[0];
      if (!first) {
        persistJob({
          ...target,
          status: 'failed',
          error: t('gif.errors.emptyResult'),
          updatedAt: nowIso(),
        });
        return;
      }

      let nextRef = first;
      let immediateBlobUrl: string | null = null;
      if (first.startsWith('URL:')) {
        try {
          const result = await downloadAndStoreImages(target.id, [first]);
          if (isDiscardedWorkbenchScope(scope)) {
            revokeBlobUrls(result.blobUrls);
            await deleteStoredBlobs(target.id, 2);
            return;
          }
          // 优先使用 downloadAndStoreImages 返回的 blobUrl，避免 IndexedDB 时序竞争
          if (result.successCount > 0 && result.blobUrls[0]) {
            immediateBlobUrl = result.blobUrls[0];
            nextRef = makeStoredBlobRef(target.id, 0);
          }
        } catch {
          // 下载失败：保留 URL: 引用，仍可走 HTTP 渲染
        }
      }

      const completed: ActiveGifJob = {
        ...target,
        status: target.nativeGif ? 'done' : 'review_grid',
        gridImageRef: nextRef,
        error: undefined,
        updatedAt: nowIso(),
      };
      if (jobRef.current?.id !== target.id || loadActiveGifJob(scope)?.id !== target.id) {
        if (immediateBlobUrl) URL.revokeObjectURL(immediateBlobUrl);
        return;
      }
      persistJob(completed);

      // Only shorten retention after the original bytes were cached locally.
      if (immediateBlobUrl) {
        try { await ackNovaTask(serverTaskId); } catch { /* ignore */ }
      }

      if (jobRef.current?.id !== target.id || loadActiveGifJob(scope)?.id !== target.id) {
        if (immediateBlobUrl) URL.revokeObjectURL(immediateBlobUrl);
        return;
      }

      revokeResolvedUrls();
      if (immediateBlobUrl) {
        resolvedBlobUrlsRef.current.push(immediateBlobUrl);
        setGridImageUrl(immediateBlobUrl);
        if (target.nativeGif) await restoreNativeResult(completed, immediateBlobUrl);
      } else {
        const url = await loadGridImageUrl(completed);
        setGridImageUrl(url);
        if (target.nativeGif && url) await restoreNativeResult(completed, url);
      }
    } catch (error) {
      if (jobRef.current?.id === target.id) updateJob(prev => ({ ...prev, status: 'failed', error: t('gif.errors.readResultFailed', { msg: error instanceof Error ? error.message : String(error) }), updatedAt: nowIso() }));
    } finally {
      if (isDiscardedWorkbenchScope(scope)) await deleteStoredBlobs(target.id, 2);
      finalizingGifTasks.delete(target.id);
      finishWrite();
    }
  }, [persistJob, revokeResolvedUrls, loadGridImageUrl, restoreNativeResult, updateJob, scope]);

  const subscribeServerTask = useCallback((taskId: string) => {
    clearSubscription();
    const unsubscribe = novaTaskSocket.subscribeTask(taskId, task => {
      const current = jobRef.current;
      if (!current || current.serverTaskId !== taskId || loadActiveGifJob(scope)?.id !== current.id) return;
      if (task.status === 'completed') {
        const images = task.result?.images || [];
        void finalizeGrid(current, images, taskId);
        clearSubscription();
        return;
      }
      if (task.status === 'failed' || task.status === 'expired') {
        persistJob({
          ...current,
          status: 'failed',
          error: task.error || task.warning || (task.status === 'expired' ? t('gif.errors.taskExpired') : t('gif.errors.backendFailed')),
          updatedAt: nowIso(),
        });
        clearSubscription();
        return;
      }
      if (task.status === 'processing' || task.status === 'queued' || task.status === '排队中') {
        if (current.status !== 'generating_grid') {
          persistJob({ ...current, status: 'generating_grid', updatedAt: nowIso() });
        }
      }
    });
    subscriptionRef.current = unsubscribe;
    if (scope) setScopedGifSubscription(scope, unsubscribe);
  }, [clearSubscription, finalizeGrid, persistJob, scope]);

  useEffect(() => {
    let cancelled = false;
    mountedRef.current = true;
    queueMicrotask(() => {
      if (cancelled) return;
      const initial = loadActiveGifJob(scope);
      if (scope) clearSubscription();
      if (!initial) {
        setIsApiKeyMissing(false);
        return;
      }
      jobRef.current = initial;
      setJobState(initial);
      if (initial.status === 'generating_grid' && !initial.serverTaskId) {
        const pending = pendingGifSubmissions.get(initial.id);
        if (!pending) {
          persistJob({ ...initial, status: 'failed', error: t('gif.errors.submissionInterrupted'), updatedAt: nowIso() });
        }
      }
      if (initial.status === 'generating_gif' && !pendingGifEncodes.has(initial.id)) {
        void getStoredBlob(initial.id, 1).then(blob => {
          if (cancelled || jobRef.current?.id !== initial.id) return;
          if (blob) setGifBlob(blob);
          updateJob(prev => ({ ...prev, status: blob ? 'done' : 'review_grid', updatedAt: nowIso() }));
        });
      }
      if (!initial.nativeGif && initial.status === 'done') {
        void getStoredBlob(initial.id, 1).then(blob => {
          if (cancelled || jobRef.current?.id !== initial.id) return;
          if (blob) setGifBlob(blob);
          else updateJob(prev => ({ ...prev, status: 'review_grid', updatedAt: nowIso() }));
        });
      }

      if (initial.gridImageRef) {
        void loadGridImageUrl(initial).then(async url => {
          if (jobRef.current?.id !== initial.id) return;
          setGridImageUrl(url);
          if (initial.nativeGif && url) await restoreNativeResult(initial, url);
        }).catch(() => {
          if (jobRef.current?.id === initial.id) updateJob(prev => ({ ...prev, warning: t('gif.errors.localLoadWarning') }));
        });
      }

      if (initial.status === 'generating_grid' && initial.serverTaskId) {
        const serverTaskId = initial.serverTaskId;
        setStartedAt(Date.parse(initial.createdAt) || Date.now());
        getNovaTask(serverTaskId)
          .then(task => {
            if (cancelled) return;
            const current = jobRef.current;
            if (!current || current.serverTaskId !== serverTaskId) return;
            if (task.status === 'completed') {
              void finalizeGrid(current, task.result?.images || [], serverTaskId);
            } else if (task.status === 'failed' || task.status === 'expired') {
              persistJob({
                ...current,
                status: 'failed',
                error: task.error || (task.status === 'expired' ? t('gif.errors.taskExpired') : t('gif.errors.backendFailed')),
                updatedAt: nowIso(),
              });
            } else {
              subscribeServerTask(serverTaskId);
            }
          })
          .catch(() => { if (!cancelled && loadActiveGifJob(scope)?.id === initial.id) subscribeServerTask(serverTaskId); });
      }

      setIsApiKeyMissing(false);
    });
    return () => { cancelled = true; mountedRef.current = false; if (!scope) clearSubscription(); revokeResolvedUrls(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, restoreVersion]);

  useEffect(() => {
    const refresh = (event: Event) => {
      if ((event as CustomEvent<string | undefined>).detail === scope) setRestoreVersion(value => value + 1);
    };
    window.addEventListener('nova-gif-job-updated', refresh);
    return () => window.removeEventListener('nova-gif-job-updated', refresh);
  }, [scope]);

  useEffect(() => {
    return () => {
      if (!scope) clearSubscription();
      revokeResolvedUrls();
    };
  }, [clearSubscription, revokeResolvedUrls, scope]);

  const cleanupJobAssets = useCallback(async (target: ActiveGifJob | null) => {
    if (!target) return;
    try {
      await deleteStoredBlobs(target.id, 2);
    } catch {
      // ignore cleanup error
    }
  }, []);

  const submitGrid = useCallback(async (input: SubmitInput) => {
    if (isDiscardedWorkbenchScope(scope)) return;
    let provider;
    try {
      provider = resolveImageTaskProvider(input.model);
    } catch {
      setIsApiKeyMissing(true);
      throw new Error(t('gif.errors.needGifModel'));
    }
    if (!provider.apiKey || !provider.baseUrl) {
      setIsApiKeyMissing(true);
      throw new Error(t('gif.errors.needGifModel'));
    }
    setIsApiKeyMissing(false);

    const nativeGif = supportsNativeImageOutput(input.model) && input.nativeGif !== false;
    const frameCount = input.gifFrameCount ?? DEFAULT_NATIVE_GIF_FRAME_COUNT;
    const frameDurationMs = input.gifFrameDurationMs ?? DEFAULT_NATIVE_GIF_FRAME_DURATION_MS;
    if (nativeGif) {
      const paramsError = getNativeGifParamsError(frameCount, frameDurationMs);
      if (paramsError) throw new Error(paramsError);
    }
    const nativeParams = nativeGif ? normalizeNativeGifParams(frameCount, frameDurationMs) : {};

    const previousJob = jobRef.current;
    clearSubscription();
    revokeResolvedUrls();
    setGridImageUrl(null);
    setGifBlob(null);

    const refsForSubmit = nativeGif ? [] : input.refImages.slice(0, 6);
    const advancedParams = getGptImageAdvancedParamsForModel(input.model, {
      quality: input.gptImageQuality,
      style: input.gptImageStyle,
      background: input.gptImageBackground,
    });
    const finalPrompt = nativeGif ? buildNativeGifPrompt(input) : buildGifPrompt({
      userPrompt: input.prompt,
      refImageCount: refsForSubmit.length,
      loop: input.loop,
      closedLoop: input.closedLoop,
    });

    const next: ActiveGifJob = {
      id: generateUUID(),
      status: 'generating_grid',
      prompt: input.prompt,
      loop: input.loop,
      closedLoop: input.closedLoop,
      model: input.model,
      nativeGif,
      ...nativeParams,
      gptImageQuality: advancedParams.quality,
      gptImageStyle: advancedParams.style,
      gptImageBackground: advancedParams.background,
      refImages: refsForSubmit,
      frameDelayMs: input.frameDelayMs,
      loopCount: input.loopCount,
      framePadding: input.framePadding,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    persistJob(next);
    setStartedAt(Date.now());

    void cleanupJobAssets(previousJob);

    try {
      const submission = (async () => {
        const template = nativeGif ? null : await loadGifTemplate();
        if (isDiscardedWorkbenchScope(scope)) throw new Error('GIF task discarded');
        return createNovaTask({
          apiKey: provider.apiKey,
          baseUrl: provider.baseUrl,
          protocol: provider.protocol,
          mode: nativeGif ? 'text-to-image' : 'image-to-image',
          prompt: finalPrompt,
          outputSize: nativeGif ? 'auto' : GIF_GRID_OUTPUT_SIZE,
          customSize: nativeGif ? undefined : GIF_GRID_CUSTOM_SIZE,
          aspectRatio: nativeGif ? 'auto' : GIF_GRID_ASPECT_RATIO,
          gptImageOutputFormat: nativeGif ? 'gif' : 'png',
          ...nativeParams,
          temperature: 1,
          model: provider.modelId,
          gptImageQuality: advancedParams.quality,
          gptImageStyle: advancedParams.style,
          gptImageBackground: advancedParams.background,
          ...(provider.omitResponseFormat ? { omitResponseFormat: true } : {}),
          parallelCount: 1,
          images: template ? buildImageReferences(template, refsForSubmit) : [],
        });
      })();
      pendingGifSubmissions.set(next.id, submission);
      const serverTaskId = await submission;
      pendingGifSubmissions.delete(next.id);
      if (loadActiveGifJob(scope)?.id !== next.id) return;

      const withTaskId: ActiveGifJob = { ...next, serverTaskId, updatedAt: nowIso() };
      persistJob(withTaskId);
      if (mountedRef.current || scope) subscribeServerTask(serverTaskId);
    } catch (error) {
      pendingGifSubmissions.delete(next.id);
      if (loadActiveGifJob(scope)?.id !== next.id) return;
      const message = error instanceof Error ? error.message : String(error);
      persistJob({
        ...next,
        status: 'failed',
        error: message,
        updatedAt: nowIso(),
      });
      throw error;
    }
  }, [cleanupJobAssets, clearSubscription, persistJob, revokeResolvedUrls, subscribeServerTask, scope]);

  const encodeGif = useCallback(async (params: GifEncodeParams) => {
    const current = jobRef.current;
    if (!current || current.nativeGif || current.status !== 'review_grid') return;
    let imageUrl = gridImageUrl;
    if (!imageUrl) {
      imageUrl = await loadGridImageUrl(current);
      if (imageUrl) setGridImageUrl(imageUrl);
    }
    if (!imageUrl) {
      if (loadActiveGifJob(scope)?.id !== current.id) return;
      updateJob(prev => ({ ...prev, status: 'failed', error: t('gif.errors.cannotReadGrid'), updatedAt: nowIso() }));
      return;
    }
    if (loadActiveGifJob(scope)?.id !== current.id) return;

    pendingGifEncodes.add(current.id);
    const finishWrite = trackWorkbenchWrite(scope);
    // 更新 job 中的 GIF 参数
    updateJob(prev => ({
      ...prev,
      status: 'generating_gif',
      error: undefined,
      loop: params.loop,
      frameDelayMs: params.frameDelayMs,
      loopCount: params.loopCount,
      framePadding: params.framePadding,
      updatedAt: nowIso(),
    }));

    try {
      const repeat = params.loop ? Math.max(0, Math.floor(params.loopCount)) : -1;
      const blob = await encodeGifFromGrid(imageUrl, {
        frameDelayMs: params.frameDelayMs,
        repeat,
        framePaddingPercent: params.framePadding,
      });
      await storeImageBlob(current.id, 1, blob);
      if (isDiscardedWorkbenchScope(scope)) { await deleteStoredBlobs(current.id, 2); return; }
      if (loadActiveGifJob(scope)?.id !== current.id) return;
      setGifBlob(blob);
      triggerGifDownload(blob, `gif-${current.id}.gif`);
      updateJob(prev => ({ ...prev, status: 'done', updatedAt: nowIso() }));
    } catch (error) {
      if (loadActiveGifJob(scope)?.id !== current.id) return;
      const message = error instanceof Error ? error.message : String(error);
      updateJob(prev => ({ ...prev, status: 'failed', error: message, updatedAt: nowIso() }));
    } finally {
      if (isDiscardedWorkbenchScope(scope)) await deleteStoredBlobs(current.id, 2);
      pendingGifEncodes.delete(current.id);
      finishWrite();
    }
  }, [gridImageUrl, loadGridImageUrl, updateJob, scope]);

  const encodeTunedGif = useCallback((frames: ImageData[], params: GifEncodeParams) => {
    const current = jobRef.current;
    if (!current || current.nativeGif) return;
    updateJob(prev => ({
      ...prev,
      status: 'generating_gif',
      error: undefined,
      loop: params.loop,
      frameDelayMs: params.frameDelayMs,
      loopCount: params.loopCount,
      framePadding: params.framePadding,
      updatedAt: nowIso(),
    }));
    try {
      const repeat = params.loop ? Math.max(0, Math.floor(params.loopCount)) : -1;
      const blob = encodeFramesToGif(frames, {
        frameDelayMs: params.frameDelayMs,
        repeat,
      });
      pendingGifEncodes.add(current.id);
      const finishWrite = trackWorkbenchWrite(scope);
      void storeImageBlob(current.id, 1, blob).then(async () => {
        if (isDiscardedWorkbenchScope(scope)) { await deleteStoredBlobs(current.id, 2); return; }
        if (loadActiveGifJob(scope)?.id !== current.id) return;
        setGifBlob(blob);
        triggerGifDownload(blob, `gif-${current.id}.gif`);
        updateJob(prev => ({ ...prev, status: 'done', updatedAt: nowIso() }));
      }).catch(error => {
        if (loadActiveGifJob(scope)?.id !== current.id) return;
        const message = error instanceof Error ? error.message : String(error);
        updateJob(prev => ({ ...prev, status: 'failed', error: message, updatedAt: nowIso() }));
      }).finally(async () => {
        if (isDiscardedWorkbenchScope(scope)) await deleteStoredBlobs(current.id, 2);
        pendingGifEncodes.delete(current.id);
        finishWrite();
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      updateJob(prev => ({ ...prev, status: 'failed', error: message, updatedAt: nowIso() }));
    }
  }, [updateJob, scope]);

  const downloadGif = useCallback(() => {
    const current = jobRef.current;
    if (!gifBlob || !current) return;
    triggerGifDownload(gifBlob, `gif-${current.id}.gif`);
  }, [gifBlob]);

  const updateJobStatus = useCallback((status: GifStatus) => {
    updateJob(prev => ({ ...prev, status, updatedAt: nowIso() }));
  }, [updateJob]);

  const resetJob = useCallback(async () => {
    const previous = jobRef.current;
    clearSubscription();
    revokeResolvedUrls();
    setGridImageUrl(null);
    setGifBlob(null);
    setStartedAt(null);
    persistJob(null);
    await cleanupJobAssets(previous);
  }, [cleanupJobAssets, clearSubscription, persistJob, revokeResolvedUrls]);

  const refreshFromServer = useCallback(async (onStatus?: (message: string) => void) => {
    const current = jobRef.current;
    if (!current?.serverTaskId || isSyncing) return;
    setIsSyncing(true);
    onStatus?.(t('gif.errors.pollQuerying'));
    try {
      const task = await getNovaTask(current.serverTaskId);
      if (loadActiveGifJob(scope)?.id !== current.id) return;
      if (task.status === 'completed') {
        onStatus?.(t('gif.errors.pollDownloading'));
        await finalizeGrid(current, task.result?.images || [], current.serverTaskId);
      } else if (task.status === 'failed' || task.status === 'expired') {
        const errorMsg = task.error || (task.status === 'expired' ? t('gif.errors.taskExpired') : t('gif.errors.backendFailed'));
        persistJob({
          ...current,
          status: 'failed',
          error: errorMsg,
          updatedAt: nowIso(),
        });
        onStatus?.(t('gif.errors.pollFailed', { msg: errorMsg }));
      } else if (task.status === 'processing') {
        persistJob({ ...current, status: 'generating_grid', updatedAt: nowIso() });
        onStatus?.(t('gif.errors.pollProcessing'));
      } else if (task.status === 'queued' || task.status === '排队中') {
        persistJob({ ...current, status: 'generating_grid', updatedAt: nowIso() });
        onStatus?.(t('gif.errors.pollQueued'));
      }
    } catch (error) {
      if (loadActiveGifJob(scope)?.id !== current.id) return;
      const message = error instanceof Error ? error.message : String(error);
      persistJob({
        ...current,
        status: 'failed',
        error: message,
        updatedAt: nowIso(),
      });
      onStatus?.(t('gif.errors.pollError', { msg: message }));
    } finally {
      setIsSyncing(false);
    }
  }, [finalizeGrid, isSyncing, persistJob, scope]);

  const gifReady: boolean = !!job && job.status === 'done';

  return {
    job,
    gridImageUrl,
    gifBlob,
    gifReady,
    startedAt,
    isApiKeyMissing,
    isSyncing,
    submitGrid,
    encodeGif,
    encodeTunedGif,
    downloadGif,
    resetJob,
    refreshFromServer,
    updateJobStatus,
  };
}

export type { GifStatus };
