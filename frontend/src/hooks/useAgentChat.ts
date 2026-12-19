'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateUUID } from '@/lib/uuid';
import { getLocale, t } from '@/lib/i18n';
import { materializeAgentSession } from '@/lib/agent-sessions';
import { createNovaTask, getNovaTask, resolveImageTaskProvider, type ImageReference } from '@/lib/ccode-task-client';
import { fetchImageAsBlob } from '@/lib/image-downloader';
import {
  composeBanana3Prompt,
  getGptImageAdvancedParamsForModel,
  normalizeBanana3Feature,
  normalizeBanana3UpscaleSize,
  resolveAgentModel,
  resolveSubmitLayout,
  supportsBanana3Features,
  supportsNativeSvgOutput,
  type AgentModelCatalogEntry,
  type AgentResolvedLayout,
  type Banana3Feature,
  type GptImageOutputFormat,
} from '@/lib/model-capabilities';
import type { ModelId } from '@/lib/gemini-config';
import {
  MODEL_REGISTRY_UPDATED_EVENT,
  getCompleteImageModels,
  getCompleteTextModels,
  getDefaultImageModel,
  getImageModelById,
  getTextModelById,
  loadRegistry,
  saveRegistry,
  type TextModelConfig,
} from '@/lib/nova-models';
import {
  streamAgentChat,
  describeImage,
  type AgentReasoningEffort,
  type StreamAgentHandle,
  type AgentRequestSnapshot,
} from '@/lib/agent-chat-client';
import { executeAgentCdpTool, purgeCdpProductImages } from '@/lib/agent-cdp-tools';
import {
  AGENT_DEFAULT_IMAGE_MODEL_FALLBACK,
  extractProductLinks,
  normalizeProductKey,
  withAgentVideoContext,
  type AgentMessage,
  type AgentImageRecord,
  type AgentProposal,
} from '@/lib/agent-chat-config';
import {
  loadAgentSession,
  putMessage,
  putImageRecord,
  saveImageModel,
  clearAgentSession,
  getAgentSessionGeneration,
  invalidateAgentSession,
  isAgentSessionGenerationCurrent,
  storeAgentImageBytes,
  getAgentImageBase64,
  deleteMessages,
  deleteImageRecords,
  deleteAgentImageIfUnreferenced,
  deleteAgentImageBytes,
  sweepAgentOrphanBlobsOnce,
  savePendingProposal,
  loadPendingProposal,
  clearPendingProposal,
  savePendingGenerationTask,
  loadPendingGenerationTasks,
  removePendingGenerationTask,
  clearPendingGenerationTasks,
  type PendingGenerationData,
  subscribeAgentWorkbenchMessages,
  updateAgentWorkbenchMessage,
} from '@/lib/agent-context-store';
import { getDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import { understandVideo } from '@/lib/video-understanding';
import { createEmptyArtifact } from '@/lib/draw-agent/blank';
import { buildDrawSystemPrompt } from '@/lib/draw-agent/prompts';
import { getDrawToolDefs, runDrawTool } from '@/lib/draw-agent/tools';
import { extractSvg, liveSvgFromArgs } from '@/lib/draw-agent/svg-doc';
import { applyPixelOps, extractCompletePixelOps } from '@/lib/draw-agent/pixel-canvas';
import type { DrawArtifact, DrawTurnRequest, PixelDocument } from '@/lib/draw-agent/types';
import { supportsAgentNativeWebSearch } from '@/lib/nova-text-protocol';
import { routeAgentIntent } from '@/lib/agent-router';
import { buildAgentIntentContext, createAgentWorkbenchTask, prepareChatContext, sliceActiveContext } from '@/lib/agent-router/turn';
import { resolveAgentReasoningEffort } from '@/lib/agent-model-capabilities';
import { getPluginJobsSnapshot, subscribePluginJobs, primaryAsset } from '@/lib/plugin-job-store';

export type AgentPhase = 'idle' | 'loading' | 'describing' | 'describing-video' | 'routing' | 'streaming' | 'proposal' | 'generating';

export type AgentCheckResult = 'idle' | 'completed' | 'processing' | 'queued' | 'failed' | 'error';

export interface AgentGenerationDraft {
  analysis: string;
  reasoning?: string;
  prompt: string;
  parallelCount: number;
  taskId?: string;
  startedAt: number;
}

interface BasePendingUpload {
  id: string;
  name: string;
  preview: string;
  dataUrl: string;
  mimeType: string;
  badge?: string;
  source?: AgentImageRecord['source'];
}

export type PendingUpload = BasePendingUpload & (
  | { kind?: 'image' }
  | { kind: 'video'; file: File }
);

const PREVIEW_MAX_SIDE = 512;

function isStoppedError(error: unknown): boolean {
  return error instanceof Error && error.message === '已停止';
}

/** 构建当前可用的图像模型目录，供 Agent 选择模型 */
function buildModelCatalog(): AgentModelCatalogEntry[] {
  return getCompleteImageModels(loadRegistry()).map(m => ({
    id: m.id,
    name: m.name,
    maxOutputSize: m.maxOutputSize,
  }));
}

/**
 * Agent 生图模型必须落在用户注册表里，否则确认生图时会报「未找到图片模型配置」。
 * 硬编码兜底（gemini-3-pro-image-preview）不在注册表时，改用设置里的默认图像模型。
 */
function resolveValidAgentImageModel(preferred?: string | null): ModelId {
  const registry = loadRegistry();
  if (preferred && getImageModelById(registry, preferred)) return preferred as ModelId;
  const configured =
    getDefaultImageModel(registry, 'imageToImage') ||
    getDefaultImageModel(registry, 'textToImage') ||
    getCompleteImageModels(registry)[0];
  return (configured?.id || AGENT_DEFAULT_IMAGE_MODEL_FALLBACK) as ModelId;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t('agent.errors.imageLoadFailed')));
    img.src = src;
  });
}


/** 从 Blob 直接生成缩略图 dataUrl，避免全尺寸 base64 转换 */
async function makePreviewFromBlob(blob: Blob): Promise<{ dataUrl: string; width: number; height: number }> {
  if (blob.type === 'image/svg+xml') {
    const svgDataUrl = await blobToDataUrl(blob);
    return { dataUrl: svgDataUrl, width: 1024, height: 1024 };
  }
  try {
    const blobUrl = URL.createObjectURL(blob);
    const img = await loadImage(blobUrl);
    URL.revokeObjectURL(blobUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w <= PREVIEW_MAX_SIDE && h <= PREVIEW_MAX_SIDE) {
      // 小图直接转 dataUrl（尺寸小，不影响性能）
      const smallDataUrl = await blobToDataUrl(blob);
      return { dataUrl: smallDataUrl, width: w, height: h };
    }
    const scale = PREVIEW_MAX_SIDE / Math.max(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const fallback = await blobToDataUrl(blob);
      return { dataUrl: fallback, width: w, height: h };
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { dataUrl: canvas.toDataURL('image/jpeg', 0.85), width: w, height: h };
  } catch {
    const fallback = await blobToDataUrl(blob);
    return { dataUrl: fallback, width: 0, height: 0 };
  }
}

function parseImgSeq(imgId: string): number {
  const match = imgId.match(/^img_(\d+)$/);
  return match ? Number(match[1]) : 0;
}

/**
 * 按最后一个上下文分隔点切片：分隔点之前的对话和图片对模型不可见。
 * 界面仍展示全部消息，这里只影响喂给模型的上下文。
 */
async function resultImageToBlob(ref: string): Promise<Blob> {
  if (ref.startsWith('URL:')) return fetchImageAsBlob(ref.slice(4));
  if (ref.startsWith('MULTI_URL:')) return fetchImageAsBlob(ref.slice(10).split('|||')[0]);
  if (ref.startsWith('data:')) {
    const base64 = ref.split(',')[1] || '';
    const mime = ref.slice(5).split(';')[0] || 'image/png';
    return base64ToBlob(base64, mime);
  }
  return base64ToBlob(ref, 'image/png');
}

const sessionRequestSnapshots = new Map<string, AgentRequestSnapshot>();

export function useAgentChat(sessionId = 'default') {
  const sessionIdRef = useRef(sessionId);
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<AgentPhase>('idle');
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [images, setImages] = useState<AgentImageRecord[]>([]);
  const [proposal, setProposal] = useState<AgentProposal | null>(null);
  /** 当前提案之后等待展示的独立商品提案；用户确认/取消当前项后自动推进。 */
  const [, setProposalQueue] = useState<AgentProposal[]>([]);
  const proposalQueueRef = useRef<AgentProposal[]>([]);
  /** 最近一条用户消息里的商品链接（归一化键）；非空表示当前处于「批量商品轮」，任务完成后允许自动续跑 */
  const userLinksRef = useRef<string[]>([]);
  /** 批量轮内已自动续跑的次数；上限只是防失控兜底，是否继续由模型对照原始需求自己判断 */
  const autoContinueCountRef = useRef(0);
  const messagesRef = useRef<AgentMessage[]>([]);
  const imagesRef = useRef<AgentImageRecord[]>([]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { imagesRef.current = images; }, [images]);
  const phaseRef = useRef<AgentPhase>(phase);
  const [streamingText, setStreamingText] = useState('');
  const [streamingReasoning, setStreamingReasoning] = useState('');
  const [lastRequest, setLastRequest] = useState(() => sessionRequestSnapshots.get(sessionId));
  const [imageModel, setImageModelState] = useState<ModelId>(() => resolveValidAgentImageModel());
  /** 文本模型选择：空串表示跟随「设置 → 默认模型」里的 agent 任务默认值 */
  const [textModels, setTextModels] = useState<TextModelConfig[]>(() => getCompleteTextModels(loadRegistry()));
  const [textModelId, setTextModelIdState] = useState<string>(() =>
    typeof localStorage !== 'undefined' && textModels.some(model => model.id === localStorage.getItem('nova-agent-text-model'))
      ? localStorage.getItem('nova-agent-text-model') || '' : ''
  );
  const [reasoningEffort, setReasoningEffortState] = useState<AgentReasoningEffort>(() => {
    return loadRegistry().defaults.reasoningEfforts?.agent ?? 'medium';
  });
  const [error, setError] = useState<string | null>(null);
  const [generatingTaskId, setGeneratingTaskId] = useState<string | null>(null);
  const [generatingStartedAt, setGeneratingStartedAt] = useState<number | null>(null);
  const [generationDraft, setGenerationDraft] = useState<AgentGenerationDraft | null>(null);
  const [activeGenerationCount, setActiveGenerationCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(() =>
    typeof localStorage !== 'undefined' ? localStorage.getItem('nova-agent-web-search') === 'true' : false
  );
  const [cdpEnabled, setCdpEnabled] = useState(() =>
    typeof localStorage !== 'undefined' ? localStorage.getItem('nova-agent-cdp') === 'true' : false
  );
  const [intentRecognition, setIntentRecognition] = useState(() =>
    typeof localStorage !== 'undefined' ? localStorage.getItem('nova-agent-intent-recognition') !== 'false' : true
  );

  const streamHandleRef = useRef<StreamAgentHandle | null>(null);
  const mountedRef = useRef(true);
  const pollControllersRef = useRef(new Map<string, { controller: AbortController; wake: () => void }>()).current;
  const activeGenerationTasksRef = useRef(new Map<string, number>());
  const generationsToResumeRef = useRef<PendingGenerationData[]>([]);
  const generationEpochRef = useRef(0);
  const sessionGenerationRef = useRef(getAgentSessionGeneration(sessionId));
  const isSessionCurrent = useCallback((generation: number) => (
    mountedRef.current
    && sessionGenerationRef.current === generation
    && isAgentSessionGenerationCurrent(generation, sessionIdRef.current)
  ), []);
  const describeAbortRef = useRef<AbortController | null>(null);
  const routeAbortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  /** 当模型返回提案时，暂存分析文本，等生图完成后与结果合并为一条消息 */
  const pendingAnalysisRef = useRef('');
  const pendingReasoningRef = useRef('');
  /** 标记当前提案是否来自"重新编辑"（而非新消息触发），用于取消时决定是否允许撤回 */
  const isReeditRef = useRef(false);
  /** 保存当前提案引用，生图完成后若 state proposal 已被清除时仍可获取 reason 等字段 */
  const proposalRef = useRef<AgentProposal | null>(null);
  /** 镜像 imageModel state，供 runChat 回调中同步读取 */
  const imageModelRef = useRef(imageModel);
  useEffect(() => { imageModelRef.current = imageModel; }, [imageModel]);
  /** 内联绘图：Agent 自己调用绘图工具，产物直接渲染在对话里 */
  const [drawArtifact, setDrawArtifact] = useState<DrawArtifact | null>(null);
  const drawArtifactRef = useRef<DrawArtifact | null>(null);
  const [liveSvg, setLiveSvg] = useState('');
  const [livePixel, setLivePixel] = useState<PixelDocument | null>(null);
  const turnDrawRef = useRef<DrawTurnRequest | null>(null);

  const restoreDraw = useCallback((history: AgentMessage[]) => {
    const active = history.slice(history.findLastIndex(message => message.role === 'context-divider') + 1);
    const artifact = active.findLast(message => message.drawArtifact !== undefined)?.drawArtifact ?? null;
    drawArtifactRef.current = artifact;
    setDrawArtifact(artifact);
    setLiveSvg('');
    setLivePixel(null);
  }, []);

  /** 镜像文本模型与思考程度，供 runChat / 工具循环同步读取 */
  const textModelIdRef = useRef(textModelId);
  useEffect(() => { textModelIdRef.current = textModelId; }, [textModelId]);
  const reasoningEffortRef = useRef(reasoningEffort);
  useEffect(() => { reasoningEffortRef.current = reasoningEffort; }, [reasoningEffort]);

  const effectiveTextModel = useMemo(() => textModels.find(model => model.id === textModelId) || getDefaultConfiguredTextModel('agent'), [textModelId, textModels]);
  const hasApiKey = Boolean(effectiveTextModel?.apiKey && effectiveTextModel.baseUrl && effectiveTextModel.modelId);
  const effectiveReasoningEffort = effectiveTextModel
    ? resolveAgentReasoningEffort(effectiveTextModel.protocol, effectiveTextModel.modelId, reasoningEffort, effectiveTextModel.reasoningEfforts) || reasoningEffort
    : reasoningEffort;

  // 订阅模型注册表更新：设置里保存/调整模型后，若当前 agent 图像模型已失效
  // （被删除或不再完整），立即校正为可用默认值，无需刷新浏览器
  useEffect(() => {
    const onRegistryUpdated = () => {
      const resolved = resolveValidAgentImageModel(imageModelRef.current);
      if (resolved !== imageModelRef.current) {
        imageModelRef.current = resolved;
        setImageModelState(resolved);
      }
      const registry = loadRegistry();
      const effort = registry.defaults.reasoningEfforts?.agent ?? 'medium';
      reasoningEffortRef.current = effort;
      setReasoningEffortState(effort);
      const complete = getCompleteTextModels(registry);
      setTextModels(complete);
      if (textModelIdRef.current && !complete.some(model => model.id === textModelIdRef.current)) {
        textModelIdRef.current = '';
        setTextModelIdState('');
        localStorage.removeItem('nova-agent-text-model');
      }
    };
    if (!textModelIdRef.current) localStorage.removeItem('nova-agent-text-model');
    window.addEventListener(MODEL_REGISTRY_UPDATED_EVENT, onRegistryUpdated);
    return () => window.removeEventListener(MODEL_REGISTRY_UPDATED_EVENT, onRegistryUpdated);
  }, []);

  const resolveAgentTextModel = useCallback(() => {
    const configured = (textModelIdRef.current ? getTextModelById(loadRegistry(), textModelIdRef.current) : undefined) || getDefaultConfiguredTextModel('agent');
    return configured?.apiKey && configured.baseUrl && configured.modelId ? configured : undefined;
  }, []);

  const getAgentTextModelConfig = useCallback(() => {
    const configured = resolveAgentTextModel();
    if (!configured) {
      throw new Error(t('agent.errors.needTextModel'));
    }
    return configured;
  }, [resolveAgentTextModel]);

  const agentSupportsWebSearch = Boolean(effectiveTextModel && supportsAgentNativeWebSearch(effectiveTextModel.protocol));

  // ===== 流式更新批处理（rAF 节流） =====
  const streamingTextBufRef = useRef('');
  const streamingReasoningBufRef = useRef('');
  const rafIdRef = useRef<number | null>(null);

  /** 刷新流式文本到 state（每帧调用一次） */
  const flushStreamingBuffers = useCallback(() => {
    rafIdRef.current = null;
    const text = streamingTextBufRef.current;
    const reasoning = streamingReasoningBufRef.current;
    streamingTextBufRef.current = '';
    streamingReasoningBufRef.current = '';
    if (!mountedRef.current) return;
    if (text) setStreamingText(prev => prev + text);
    if (reasoning) setStreamingReasoning(prev => prev + reasoning);
  }, []);

  /** 将 token 追加到缓冲区，并调度下一帧刷新 */
  const appendStreamingToken = useCallback((type: 'text' | 'reasoning', token: string) => {
    if (!mountedRef.current) return;
    if (type === 'text') streamingTextBufRef.current += token;
    else streamingReasoningBufRef.current += token;
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(flushStreamingBuffers);
    }
  }, [flushStreamingBuffers]);

  /** 立即刷新并取消待处理的 rAF（在 onDone/onReset/清理时调用） */
  const flushAndCancelRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const text = streamingTextBufRef.current;
    const reasoning = streamingReasoningBufRef.current;
    streamingTextBufRef.current = '';
    streamingReasoningBufRef.current = '';
    if (!mountedRef.current) return;
    if (text) setStreamingText(prev => prev + text);
    if (reasoning) setStreamingReasoning(prev => prev + reasoning);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    // 启动时顺带清扫孤儿 blob（登记记录已删但字节残留），只动 Agent 命名空间
    void sweepAgentOrphanBlobsOnce();
    (async () => {
      const [session, pending, generations] = await Promise.all([
        loadAgentSession(sessionIdRef.current),
        loadPendingProposal(sessionIdRef.current),
        loadPendingGenerationTasks(sessionIdRef.current),
      ]);
      if (cancelled || !mountedRef.current) return;
      messagesRef.current = session.messages;
      imagesRef.current = session.images;
      setMessages(session.messages);
      restoreDraw(session.messages);
      setImages(session.images);
      seqRef.current = session.images.reduce((max, img) => Math.max(max, parseImgSeq(img.imgId)), 0);
      const validImageModel = resolveValidAgentImageModel(session.imageModel);
      imageModelRef.current = validImageModel;
      setImageModelState(validImageModel);

      if (pending) {
        pendingAnalysisRef.current = pending.pendingAnalysis;
        pendingReasoningRef.current = pending.pendingReasoning;
        isReeditRef.current = pending.isReedit;
        setProposal(pending.proposal);
        proposalQueueRef.current = pending.queuedProposals || [];
        setProposalQueue(pending.queuedProposals || []);
        phaseRef.current = 'proposal';
        setPhase('proposal');
      }

      const generationEpoch = generationEpochRef.current;
      for (const generation of generations) {
        activeGenerationTasksRef.current.set(generation.taskId, generationEpoch);
      }
      setActiveGenerationCount(activeGenerationTasksRef.current.size);
      generationsToResumeRef.current = generations;

      const foreground = generations.find(generation => !generation.background);
      if (foreground) {
        pendingAnalysisRef.current = foreground.pendingAnalysis;
        pendingReasoningRef.current = foreground.pendingReasoning;
        proposalRef.current = foreground.proposal;
        setGeneratingTaskId(foreground.taskId);
        setGeneratingStartedAt(foreground.startedAt);
        setGenerationDraft({
          analysis: foreground.pendingAnalysis || foreground.proposal.reason || t('agent.defaultGenDesc'),
          reasoning: foreground.pendingReasoning || undefined,
          prompt: foreground.proposal.prompt,
          parallelCount: foreground.parallelCount,
          taskId: foreground.taskId,
          startedAt: foreground.startedAt,
        });
        phaseRef.current = 'generating';
        setPhase('generating');
      }

      setReady(true);
    })();
    return () => { cancelled = true; };
  }, [restoreDraw]);

  useEffect(() => subscribeAgentWorkbenchMessages((ownerSessionId, message) => {
    if (ownerSessionId !== sessionIdRef.current || !mountedRef.current) return;
    messagesRef.current = messagesRef.current.map(current => current.id === message.id ? message : current);
    setMessages(messagesRef.current);
  }), []);

  useEffect(() => {
    if (!ready) return;
    const sync = () => {
      const jobs = getPluginJobsSnapshot();
      for (const message of messagesRef.current) {
        const task = message.workbench;
        if (task?.intent !== 'video' || !task.resourceId) continue;
        const job = jobs.find(candidate => candidate.id === task.resourceId);
        if (!job) continue;
        const status = job.status === 'completed' ? 'completed' : job.status === 'failed' ? 'failed' : 'running';
        const result = primaryAsset(job)?.url;
        if (task.status === status && task.result === result && task.error === job.error) continue;
        void updateAgentWorkbenchMessage(sessionIdRef.current, message.id, { status, result, error: job.error }).catch(() => {});
      }
    };
    sync();
    return subscribePluginJobs(sync);
  }, [ready, messages]);

  const appendMessage = useCallback(async (
    message: AgentMessage,
    sessionGeneration = sessionGenerationRef.current,
  ): Promise<boolean> => {
    if (!isSessionCurrent(sessionGeneration)) return false;
    // ref 同步追加：maybeAutoContinue 等同一 tick 内读 messagesRef 的路径，
    // 不能等到 render 后的 useEffect 才看见这条消息；useEffect 之后的整体回写与此一致，不会重复。
    messagesRef.current = [...messagesRef.current, message];
    setMessages(prev => [...prev, message]);
    await putMessage(message, sessionIdRef.current, sessionGeneration);
    return isSessionCurrent(sessionGeneration);
  }, [isSessionCurrent]);

  const registerImage = useCallback(async (
    record: AgentImageRecord,
    sessionGeneration = sessionGenerationRef.current,
  ): Promise<boolean> => {
    if (!isSessionCurrent(sessionGeneration)) return false;
    await putImageRecord(record, sessionIdRef.current, sessionGeneration);
    if (!isSessionCurrent(sessionGeneration)) {
      await deleteAgentImageIfUnreferenced(record, sessionIdRef.current, sessionGeneration);
      return false;
    }
    imagesRef.current = [...imagesRef.current, record];
    setImages(prev => [...prev, record]);
    return true;
  }, [isSessionCurrent]);

  const nextImgId = useCallback(() => {
    seqRef.current += 1;
    return `img_${seqRef.current}`;
  }, []);

  const patchImageDescription = useCallback(async (
    imgId: string,
    description: string,
    sessionGeneration: number,
  ) => {
    if (!isSessionCurrent(sessionGeneration)) return;
    const current = imagesRef.current.find(img => img.imgId === imgId);
    if (!current) return;
    const updated = { ...current, description };
    await putImageRecord(updated, sessionIdRef.current, sessionGeneration);
    if (!isSessionCurrent(sessionGeneration)) return;
    imagesRef.current = imagesRef.current.map(img => (img.imgId === imgId ? updated : img));
    setImages(prev => prev.map(img => (img.imgId === imgId ? updated : img)));
  }, [isSessionCurrent]);

  // 给一张图片建立登记：存字节 + 生成预览。视觉描述可后台补，避免挡住出图。
  const ingestImage = useCallback(async (
    source: AgentImageRecord['source'],
    blob: Blob,
    previewDataUrl: string,
    mimeType: string,
    sourceTaskId?: string,
    dims?: { width: number; height: number },
    contentHash?: string,
    describeSignal?: AbortSignal,
    options?: { deferDescribe?: boolean; name?: string },
    sessionGeneration = sessionGenerationRef.current,
  ): Promise<AgentImageRecord> => {
    if (!isSessionCurrent(sessionGeneration)) throw new Error('已停止');
    const imgId = nextImgId();
    // 上传图片（有 contentHash）已在 prepareUploadImage 时存于 nova-upload-cache，
    // 不再重复存到 nova-image-db，节省空间；生成图片无 contentHash 则照常存储。
    if (source === 'generated' || !contentHash) {
      await storeAgentImageBytes(imgId, blob, sessionIdRef.current, sessionGeneration);
      if (!isSessionCurrent(sessionGeneration)) throw new Error('已停止');
    }

    const runDescribe = async (): Promise<string> => {
      try {
        const configured = getAgentTextModelConfig();
        const description = await describeImage(
          configured.apiKey,
          configured.modelId,
          configured.protocol,
          previewDataUrl,
          describeSignal,
          configured.baseUrl,
          configured.reasoningEfforts,
        );
        if (!isSessionCurrent(sessionGeneration)) throw new Error('已停止');
        return description || t('agent.noDesc');
      } catch (error) {
        if (!isSessionCurrent(sessionGeneration)) throw error;
        if (describeSignal?.aborted) return t('agent.noDesc');
        return t('agent.descFailed');
      }
    };

    const record: AgentImageRecord = {
      imgId,
      source,
      name: options?.name,
      thumbnail: previewDataUrl,
      description: options?.deferDescribe ? t('agent.describing') : '',
      mimeType,
      contentHash,
      sourceTaskId,
      width: dims?.width && dims.width > 0 ? dims.width : undefined,
      height: dims?.height && dims.height > 0 ? dims.height : undefined,
      createdAt: Date.now(),
    };

    if (options?.deferDescribe) {
      if (!await registerImage(record, sessionGeneration)) throw new Error('已停止');
      void runDescribe().then(description => {
        void patchImageDescription(imgId, description, sessionGeneration);
      }).catch(() => undefined);
      return record;
    }

    record.description = await runDescribe();
    if (!await registerImage(record, sessionGeneration)) throw new Error('已停止');
    return record;
  }, [getAgentTextModelConfig, isSessionCurrent, nextImgId, patchImageDescription, registerImage]);

  /**
   * CDP 工具执行器：执行浏览器工具；抓图工具返回的 localUrls 逐张登记进图片目录，
   * 并把新 imgId 列表拼回给模型，使其可以在 propose_image_action 里引用。
   *
   * 优化策略：
   * 1. 只存 URL + 缩略图，不立即下载完整图（省时间和空间）
   * 2. 将抓图结果作为 assistant 消息持久化，让模型记住已抓取的图片，避免重复抓取
   * 3. 生成图时才按需下载 URL 并编码 base64
   */
  const cdpExecutor = useCallback(async (
    name: string,
    args: Record<string, unknown>,
    onProgress?: (text: string) => void,
    sessionGeneration = sessionGenerationRef.current,
  ): Promise<string> => {
    if (!isSessionCurrent(sessionGeneration)) return '';
    const result = await executeAgentCdpTool(name, args, onProgress);
    if (!isSessionCurrent(sessionGeneration)) return result.text;
    if (!result.localUrls || result.localUrls.length === 0) return result.text;

    const sourceKey = typeof result.sourceKey === 'string' ? result.sourceKey.trim() : '';
    const sourceTitle = typeof result.sourceTitle === 'string' ? result.sourceTitle.trim() : '';
    const sourceUrl = typeof result.sourceUrl === 'string' ? result.sourceUrl.trim() : '';
    const ingestedRecords: AgentImageRecord[] = [];
    const ingestedIds: string[] = [];
    const cleanup = () => Promise.all(
      ingestedRecords.map(record => deleteAgentImageIfUnreferenced(record, sessionIdRef.current, sessionGeneration)),
    );
    for (const localUrl of result.localUrls) {
      // 同一 URL 已登记过：直接复用原 imgId，不重复下载缩略图、不重复占目录
      const existing = imagesRef.current.find(image => image.remoteUrl === localUrl);
      if (existing) {
        ingestedIds.push(existing.imgId);
        continue;
      }
      try {
        const blob = await fetchImageAsBlob(localUrl);
        if (!isSessionCurrent(sessionGeneration)) {
          await cleanup();
          return result.text;
        }
        const preview = await makePreviewFromBlob(blob);
        if (!isSessionCurrent(sessionGeneration)) {
          await cleanup();
          return result.text;
        }

        const record: AgentImageRecord = {
          imgId: nextImgId(),
          source: 'uploaded',
          thumbnail: preview.dataUrl,
          description: sourceTitle ? t('agent.chatLog.cdpCapturedItemDesc', { title: sourceTitle }) : '',
          mimeType: blob.type || 'image/jpeg',
          width: preview.width,
          height: preview.height,
          remoteUrl: localUrl,
          productKey: normalizeProductKey(sourceKey || sourceUrl),
          productName: sourceTitle || undefined,
          createdAt: Date.now(),
        };
        if (!await registerImage(record, sessionGeneration)) {
          await cleanup();
          return result.text;
        }
        ingestedRecords.push(record);
        ingestedIds.push(record.imgId);
      } catch {
        if (!isSessionCurrent(sessionGeneration)) {
          await cleanup();
          return result.text;
        }
      }
    }
    let text = result.text;
    if (ingestedIds.length > 0) {
      const idSep = getLocale() === 'en' ? ', ' : '、';
      const joinedIds = ingestedIds.join(idSep);
      text += t('agent.chatLog.cdpRegisteredNotice', { ids: joinedIds });

      const persisted = await appendMessage({
        id: generateUUID(),
        role: 'assistant',
        text: t('agent.chatLog.cdpCapturedMsg', {
          product: sourceTitle ? t('agent.chatLog.cdpCapturedProductPart', { title: sourceTitle }) : '',
          count: ingestedIds.length,
          ids: joinedIds,
          source: sourceUrl ? t('agent.chatLog.cdpCapturedSourcePart', { url: sourceUrl }) : '',
        }),
        imageIds: [...ingestedIds],
        createdAt: Date.now(),
      }, sessionGeneration);
      if (!persisted) await cleanup();
    }
    return text;
  }, [appendMessage, isSessionCurrent, nextImgId, registerImage]);

  /** 重新生成已有图片的描述 */
  const redescribeImage = useCallback(async (imgId: string): Promise<string> => {
    const sessionGeneration = sessionGenerationRef.current;
    const record = images.find(img => img.imgId === imgId);
    if (!record) throw new Error(t('agent.errors.imageNotFound', { imgId }));
    const configured = getAgentTextModelConfig();
    const newDescription = await describeImage(
      configured.apiKey,
      configured.modelId,
      configured.protocol,
      record.thumbnail,
      undefined,
      configured.baseUrl,
      configured.reasoningEfforts,
    );
    const description = newDescription || t('agent.noDesc');
    if (!isSessionCurrent(sessionGeneration)) return description;
    await patchImageDescription(imgId, description, sessionGeneration);
    return description;
  }, [getAgentTextModelConfig, images, isSessionCurrent, patchImageDescription]);

  const persistStreamFailure = useCallback((
    message: string,
    sessionGeneration = sessionGenerationRef.current,
  ) => {
    if (!isSessionCurrent(sessionGeneration)) return;
    setError(message);
    void appendMessage({
      id: generateUUID(),
      role: 'system-note',
      text: t('agent.errors.requestFailedPrefix', { msg: message }),
      createdAt: Date.now(),
    }, sessionGeneration);
    phaseRef.current = 'idle';
    setPhase('idle');
  }, [appendMessage, isSessionCurrent]);

  const runChat = useCallback((history: AgentMessage[], catalog: AgentImageRecord[], requestModel?: TextModelConfig) => {
    const sessionGeneration = sessionGenerationRef.current;
    const epoch = generationEpochRef.current;
    const isStreamCurrent = () => isSessionCurrent(sessionGeneration) && generationEpochRef.current === epoch && phaseRef.current === 'streaming';
    if (!isSessionCurrent(sessionGeneration)) return;
    let configured: ReturnType<typeof getAgentTextModelConfig>;
    try {
      configured = requestModel || getAgentTextModelConfig();
    } catch (err) {
      turnDrawRef.current = null;
      persistStreamFailure(err instanceof Error ? err.message : t('agent.errors.requestFailed'), sessionGeneration);
      return;
    }
    const modelCatalog = buildModelCatalog();
    const drawTurn = turnDrawRef.current;
    if (drawTurn) {
      const current = drawArtifactRef.current;
      const sameCanvas = !drawTurn.canvas || (current?.canvas.width === drawTurn.canvas.width && current.canvas.height === drawTurn.canvas.height);
      const next = current && current.mode === drawTurn.mode && !drawTurn.newCanvas && sameCanvas
        ? { ...current, motion: drawTurn.motion, updatedAt: new Date().toISOString() }
        : createEmptyArtifact(drawTurn.mode, drawTurn.motion, drawTurn.canvas);
      drawArtifactRef.current = next;
      setDrawArtifact(next);
    }
    const drawArtifactAtStart = drawArtifactRef.current;
    const drawDraft: AgentMessage | undefined = drawTurn && drawArtifactAtStart ? {
      id: generateUUID(), role: 'assistant', text: '', drawArtifact: drawArtifactAtStart,
      createdAt: Math.max(Date.now(), (messagesRef.current.at(-1)?.createdAt ?? 0) + 1),
    } : undefined;
    if (drawDraft) void appendMessage(drawDraft, sessionGeneration);
    const drawTools = drawTurn ? getDrawToolDefs(drawTurn.mode) : undefined;
    phaseRef.current = 'streaming';
    setPhase('streaming');
    flushAndCancelRaf();
    setStreamingText('');
    setStreamingReasoning('');

    let reasoningBuf = '';
    let drawAsk: AgentMessage['drawAsk'];

    const handle = streamAgentChat(
      {
        apiKey: configured.apiKey,
        model: configured.modelId,
        protocol: configured.protocol,
        history,
        webSearch: webSearchEnabled && supportsAgentNativeWebSearch(configured.protocol),
        cdp: cdpEnabled,
        cdpExecutor: cdpEnabled
          ? (name, args, onProgress) => cdpExecutor(name, args, onProgress, sessionGeneration)
          : undefined,
        catalog: catalog.map(img => ({ imgId: img.imgId, description: img.description, productKey: img.productKey, productName: img.productName })),
        modelCatalog,
        reasoningEffort: reasoningEffortRef.current,
        reasoningEfforts: configured.reasoningEfforts,
        maxToolRounds: drawTurn ? 32 : undefined,
        extraTools: drawTools,
        disableProposalTool: Boolean(drawTurn),
        instructionsAppend: drawTurn && drawArtifactAtStart
          ? buildDrawSystemPrompt({
              mode: drawTurn.mode,
              motion: drawTurn.motion,
              canvas: drawArtifactAtStart.canvas,
              artifact: drawArtifactAtStart,
            })
          : undefined,
        executeTool: drawDraft
          ? async (call) => {
              const artifact = drawArtifactRef.current;
              if (!isStreamCurrent() || !artifact || !drawTools?.some(tool => tool.name === call.name)) {
                return t('agent.errors.toolExecFailed');
              }
              const result = runDrawTool(call.name, JSON.stringify(call.arguments ?? {}), artifact);
              if (result.artifact) {
                drawArtifactRef.current = result.artifact;
                setDrawArtifact(result.artifact);
                const updated = { ...drawDraft, drawArtifact: result.artifact };
                messagesRef.current = messagesRef.current.map(message => message.id === updated.id ? updated : message);
                setMessages(messagesRef.current);
                await putMessage(updated, sessionIdRef.current, sessionGeneration);
              }
              if (!isStreamCurrent()) return result.output;
              setLiveSvg('');
              setLivePixel(null);
              if (result.ask) drawAsk = result.ask;
              return { output: result.output, stop: result.ok && (result.finish !== undefined || Boolean(result.ask)), text: result.finish ?? result.ask?.question };
            }
          : undefined,
      },
      {
        onDelta: token => {
          if (isStreamCurrent()) appendStreamingToken('text', token);
        },
        onReasoning: token => {
          if (!isStreamCurrent()) return;
          reasoningBuf += token;
          appendStreamingToken('reasoning', token);
        },
        onRequest: snapshot => {
          if (!isStreamCurrent()) return;
          sessionRequestSnapshots.set(sessionIdRef.current, snapshot);
          setLastRequest(snapshot);
        },
        onToolActivity: text => {
          if (!isStreamCurrent()) return;
          reasoningBuf += text;
          appendStreamingToken('reasoning', text);
        },
        onToolArgsDelta: call => {
          if (!isStreamCurrent()) return;
          if (call.name === 'emit_svg' || call.name === 'edit_svg') {
            setLiveSvg(liveSvgFromArgs(call.arguments));
            return;
          }
          if (call.name === 'pixel_draw') {
            const doc = drawArtifactRef.current?.pixel;
            const ops = extractCompletePixelOps(call.arguments);
            if (!doc || ops.length === 0) return;
            const applied = applyPixelOps(doc, undefined, ops);
            setLivePixel(applied.doc);
          }
        },
        onResetAttempt: () => {
          if (!isStreamCurrent()) return;
          reasoningBuf = '';
          setLiveSvg('');
          setLivePixel(null);
          flushAndCancelRaf();
          setStreamingText('');
          setStreamingReasoning('');
        },
        onDone: (fullText, parsedProposal, parsedProposals) => {
          if (!isStreamCurrent()) return;
          streamHandleRef.current = null;
          flushAndCancelRaf();
          setStreamingText('');
          setStreamingReasoning('');
          setLiveSvg('');
          setLivePixel(null);
          turnDrawRef.current = null;
          const text = fullText.trim();
          const reasoning = reasoningBuf.trim();
          if (drawDraft && !drawAsk && drawArtifactAtStart?.mode === 'svg' && drawArtifactRef.current === drawArtifactAtStart) {
            const svg = extractSvg(text);
            if (svg) {
              const result = runDrawTool('emit_svg', JSON.stringify({ svg }), drawArtifactAtStart);
              if (result.artifact) {
                drawArtifactRef.current = result.artifact;
                setDrawArtifact(result.artifact);
              }
            }
          }
          if (parsedProposal) {
            const resolvedModel = resolveValidAgentImageModel(resolveAgentModel(
              imageModelRef.current,
              parsedProposal.requestedModelId,
              parsedProposal.requestedOutputSize,
              modelCatalog,
              {
                banana3Feature: parsedProposal.banana3Feature,
                outputFormat: parsedProposal.gptImageOutputFormat,
              },
            ));
            if (resolvedModel !== imageModelRef.current) {
              imageModelRef.current = resolvedModel;
              setImageModelState(resolvedModel);
              void saveImageModel(resolvedModel, sessionIdRef.current, sessionGeneration);
            }
            pendingAnalysisRef.current = text;
            pendingReasoningRef.current = reasoning;
            isReeditRef.current = false;
            setProposal(parsedProposal);
            const rest = (parsedProposals || []).filter(item => item !== parsedProposal);
            proposalQueueRef.current = rest;
            setProposalQueue(rest);
            phaseRef.current = 'proposal';
            setPhase('proposal');
            void savePendingProposal({
              proposal: parsedProposal,
              pendingAnalysis: text,
              pendingReasoning: reasoning,
              isReedit: false,
              queuedProposals: rest,
            }, sessionIdRef.current, sessionGeneration);
          } else {
            const message: AgentMessage = {
              id: drawDraft?.id ?? generateUUID(),
              role: 'assistant',
              text: text.length > 0
                ? text
                : (reasoning.length > 0
                  ? t('agent.errors.browserEmptyReply')
                  : t('agent.errors.emptyModelReply')),
              reasoning: reasoning.length > 0 ? reasoning : undefined,
              drawArtifact: drawTurn ? drawArtifactRef.current ?? undefined : undefined,
              drawAsk,
              createdAt: drawDraft?.createdAt ?? Date.now(),
            };
            if (drawDraft) {
              messagesRef.current = messagesRef.current.map(item => item.id === message.id ? message : item);
              setMessages(messagesRef.current);
              void putMessage(message, sessionIdRef.current, sessionGeneration);
            } else {
              void appendMessage(message, sessionGeneration);
            }
            phaseRef.current = 'idle';
            setPhase('idle');
          }
        },
        onError: err => {
          if (!isStreamCurrent()) return;
          streamHandleRef.current = null;
          flushAndCancelRaf();
          setStreamingText('');
          setStreamingReasoning('');
          setLiveSvg('');
          setLivePixel(null);
          turnDrawRef.current = null;
          persistStreamFailure(err.message || t('agent.errors.requestFailed'), sessionGeneration);
        },
      },
      configured.baseUrl,
    );
    if (isStreamCurrent()) streamHandleRef.current = handle;
  }, [appendMessage, appendStreamingToken, cdpEnabled, cdpExecutor, flushAndCancelRaf, getAgentTextModelConfig, isSessionCurrent, persistStreamFailure, webSearchEnabled]);

  const dispatchUserTurn = useCallback(async (
    userMessage: AgentMessage,
    controller: AbortController,
    sessionGeneration: number,
    draw?: DrawTurnRequest,
    originalText = userMessage.text,
  ): Promise<string | null> => {
    phaseRef.current = 'routing';
    setPhase('routing');
    const current = sliceActiveContext(messagesRef.current, imagesRef.current);
    const selectedIds = userMessage.imageIds || [];
    const selectedImages = imagesRef.current.filter(image => selectedIds.includes(image.imgId));
    const catalog = [...current.catalog, ...selectedImages.filter(image => !current.catalog.some(existing => existing.imgId === image.imgId))];
    const previousMessages = current.history.filter(message => message.id !== userMessage.id);
    const model = resolveAgentTextModel();
    const routeContext = buildAgentIntentContext(previousMessages.map(withAgentVideoContext), catalog, selectedIds, drawArtifactRef.current);
    if (userMessage.videoContext) {
      routeContext.history = [...(routeContext.history || []), {
        role: 'user',
        text: withAgentVideoContext(userMessage).text.slice(0, 6000),
      }];
    }
    try {
      const route = draw ? null : await routeAgentIntent(originalText, {
        model,
        context: routeContext,
        signal: controller.signal,
        enabled: intentRecognition,
      });
      if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) return null;
      const resumed = route?.resumeTaskId && previousMessages.find(message => message.workbench?.id === route.resumeTaskId && message.workbench?.status !== 'cancelled');
      if (resumed) {
        phaseRef.current = 'idle';
        setPhase('idle');
        return resumed.id;
      }
      const videoReversePrompt = userMessage.videoContext && selectedIds.length === 0 && route?.intent === 'reverse-prompt';
      const task = route && !videoReversePrompt && createAgentWorkbenchTask(route, generateUUID(), selectedIds, catalog.map(image => image.imgId));
      if (task) {
        if (task.intent === 'reverse-prompt' && model) {
          task.parameters = { ...task.parameters, model: model.id };
        }
        const message: AgentMessage = {
          id: generateUUID(),
          role: 'assistant',
          text: t('agent.workbench.prepared', { capability: t(`agent.workbench.${task.intent}`) }),
          imageIds: task.imageIds.length ? task.imageIds : undefined,
          workbench: task,
          createdAt: Math.max(Date.now(), userMessage.createdAt + 1),
        };
        if (!await appendMessage(message, sessionGeneration) || controller.signal.aborted) return null;
        phaseRef.current = 'idle';
        setPhase('idle');
        return message.id;
      }
      const answerToDrawing = previousMessages.at(-1)?.drawAsk && drawArtifactRef.current && route?.intent === 'chat';
      const drawRequest = draw || (route?.intent === 'draw' ? {
        mode: route.drawMode || drawArtifactRef.current?.mode || 'svg',
        motion: route.drawMotion || drawArtifactRef.current?.motion || 'static',
        canvas: route.canvas,
        newCanvas: route.newCanvas,
      } : answerToDrawing && drawArtifactRef.current ? {
        mode: drawArtifactRef.current.mode,
        motion: drawArtifactRef.current.motion,
      } : undefined);
      turnDrawRef.current = drawRequest ?? null;
      if (drawRequest && userMessage.drawRequest !== drawRequest) {
        const updated = { ...userMessage, drawRequest };
        messagesRef.current = messagesRef.current.map(message => message.id === userMessage.id ? updated : message);
        setMessages(messagesRef.current);
        await putMessage(updated, sessionIdRef.current, sessionGeneration);
      }
      if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) return null;
      const context = prepareChatContext(messagesRef.current, catalog);
      runChat(context.history, [...context.catalog, ...selectedImages.filter(image => !context.catalog.some(existing => existing.imgId === image.imgId))], model);
    } catch (error) {
      if (!controller.signal.aborted && isSessionCurrent(sessionGeneration)) {
        persistStreamFailure(error instanceof Error ? error.message : t('agent.errors.requestFailed'), sessionGeneration);
      }
    } finally {
      if (routeAbortRef.current === controller) routeAbortRef.current = null;
    }
    return null;
  }, [appendMessage, intentRecognition, isSessionCurrent, persistStreamFailure, resolveAgentTextModel, runChat]);

  const sendMessage = useCallback(async (text: string, uploads: PendingUpload[], imageReferences?: string[], options?: { draw?: DrawTurnRequest }): Promise<string | null> => {
    const sessionGeneration = sessionGenerationRef.current;
    if (!isSessionCurrent(sessionGeneration) || !ready || phaseRef.current !== 'idle') return null;
    const trimmed = text.trim();
    if (trimmed.length === 0 && uploads.length === 0) return null;
    const controller = new AbortController();
    routeAbortRef.current = controller;
    phaseRef.current = 'routing';
    setPhase('routing');
    setError(null);
    // 新的商品链接开启新一轮批量轮：重置自动续跑计数；不含链接的消息（如"继续"）不重置
    const links = extractProductLinks(trimmed);
    if (links.length > 0) {
      userLinksRef.current = links;
      autoContinueCountRef.current = 0;
    }
    // 用户发送新消息时，丢弃任何待定提案的分析文本
    pendingAnalysisRef.current = '';
    pendingReasoningRef.current = '';
    isReeditRef.current = false;
    if (mountedRef.current) {
      void clearPendingProposal(sessionIdRef.current);
    }

    const uploadedRecords: AgentImageRecord[] = [];
    const cleanupUploads = () => Promise.all(
      uploadedRecords.map(record => deleteAgentImageIfUnreferenced(record, sessionIdRef.current, sessionGeneration)),
    );
    const linkedIds: string[] = [];
    const uploadImageIds = new Map<string, string>();
    const videoUploads = uploads.filter(upload => upload.kind === 'video');
    const imageUploads = uploads.filter(upload => upload.kind !== 'video');
    if (imageUploads.length > 0) {
      const descController = new AbortController();
      describeAbortRef.current = descController;

      phaseRef.current = 'describing';
      setPhase('describing');
      try {
        for (const upload of imageUploads) {
          if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) {
            await cleanupUploads();
            return null;
          }
          const hash = upload.id;
          // 同批内重复 + 历史已登记重复，统一按内容哈希复用，不重复登记
          if (hash && uploadImageIds.has(hash)) continue;
          const existing = hash
            ? imagesRef.current.find(img => img.contentHash === hash)
            : undefined;
          if (existing) {
            uploadImageIds.set(upload.id, existing.imgId);
            if (!linkedIds.includes(existing.imgId)) linkedIds.push(existing.imgId);
            continue;
          }
          try {
            const blob = await resultImageToBlob(upload.dataUrl);
            if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) {
              await cleanupUploads();
              return null;
            }
            const preview = await makePreviewFromBlob(blob);
            if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) {
              await cleanupUploads();
              return null;
            }
            const record = await ingestImage(
              upload.source || 'uploaded',
              blob,
              preview.dataUrl,
              upload.mimeType,
              undefined,
              { width: preview.width, height: preview.height },
              hash || undefined,
              descController.signal,
              { name: upload.name },
              sessionGeneration,
            );
            uploadedRecords.push(record);
            uploadImageIds.set(upload.id, record.imgId);
            linkedIds.push(record.imgId);
          } catch (err) {
            if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) {
              await cleanupUploads();
              return null;
            }
            setError(err instanceof Error ? err.message : t('agent.errors.imageProcessFailed'));
          }
        }
      } finally {
        if (describeAbortRef.current === descController) {
          describeAbortRef.current = null;
        }
      }
    }

    if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) {
      await cleanupUploads();
      return null;
    }
    const messageText = trimmed.replace(/@图(\d+)/g, (label, index: string) => {
      const upload = imageUploads[Number(index) - 1];
      const imageId = upload && uploadImageIds.get(upload.id);
      return imageId ? `@${imageId}` : label;
    });
    const uploadedIds = linkedIds;
    const referencedIds = (imageReferences || []).filter(id => imagesRef.current.some(image => image.imgId === id));
    const allIds = [...new Set([...uploadedIds, ...referencedIds])];
    const refSuffix = referencedIds.length > 0
      ? `\n${t('agent.chatLog.refImagesTag', { refs: referencedIds.join(', ') })}`
      : '';
    const noteSuffix = uploadedIds.length > 0 ? `\n${t('agent.chatLog.uploadedImagesTag', { ids: uploadedIds.join(', ') })}` : '';
    // 多链接批量轮：显式提醒模型一次出齐所有商品提案（排队确认），避免只出一个再等续跑
    const batchSuffix = links.length > 1
      ? `\n${t('agent.chatLog.batchLinksHint', { count: links.length })}`
      : '';
    const english = getLocale() === 'en';
    const question = messageText || (videoUploads.length ? (english ? 'Describe the attached video.' : '请描述所附视频。') : '');
    const videoNames = videoUploads.length
      ? `\n${english ? 'Video attachments' : '视频附件'}: ${videoUploads.map(upload => upload.name).join(', ')}`
      : '';
    const unavailable = english ? 'No visual analysis is available. Reattach the video to analyze it.' : '暂无画面分析结果，如需分析请重新添加视频。';
    let userMessage: AgentMessage = {
      id: generateUUID(),
      role: 'user',
      text: `${question}${refSuffix}${noteSuffix}${videoNames}${batchSuffix}`.trim(),
      videoContext: videoUploads.length ? unavailable : undefined,
      imageIds: allIds.length > 0 ? allIds : undefined,
      drawRequest: options?.draw,
      createdAt: Math.max(Date.now(), (messagesRef.current.at(-1)?.createdAt ?? 0) + 1),
    };
    materializeAgentSession(sessionIdRef.current, question);
    if (!await appendMessage(userMessage, sessionGeneration)) {
      await cleanupUploads();
      return null;
    }
    if (controller.signal.aborted) return null;
    if (videoUploads.length) {
      const descController = new AbortController();
      describeAbortRef.current = descController;
      phaseRef.current = 'describing-video';
      setPhase('describing-video');
      const descriptions: string[] = [];
      try {
        for (const upload of videoUploads) {
          if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) return null;
          try {
            const visionModel = getDefaultConfiguredTextModel('imageDescribe');
            const configured = visionModel?.apiKey && visionModel.baseUrl && visionModel.modelId
              ? visionModel : getAgentTextModelConfig();
            descriptions.push(await understandVideo(upload.file, question, configured, descController.signal));
          } catch (error) {
            if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) return null;
            descriptions.push(`${upload.name}: ${unavailable}`);
            if (!descController.signal.aborted) {
              setError(`${upload.name}: ${error instanceof Error ? error.message : unavailable}`);
            }
          }
        }
      } finally {
        if (describeAbortRef.current === descController) describeAbortRef.current = null;
      }
      if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) return null;
      userMessage = { ...userMessage, videoContext: descriptions.join('\n\n') };
      messagesRef.current = messagesRef.current.map(message => message.id === userMessage.id ? userMessage : message);
      setMessages(messagesRef.current);
      await putMessage(userMessage, sessionIdRef.current, sessionGeneration);
      if (controller.signal.aborted || !isSessionCurrent(sessionGeneration)) return null;
    }
    return dispatchUserTurn(userMessage, controller, sessionGeneration, options?.draw, question);
  }, [appendMessage, dispatchUserTurn, getAgentTextModelConfig, ingestImage, isSessionCurrent, ready]);

  /** 批量轮里自动续跑的次数上限——纯粹防失控兜底，不是业务规则 */
  const AUTO_CONTINUE_LIMIT = 10;

  /**
   * 一项生成完成后自动续跑一轮。这里不做「已覆盖/剩余商品」之类的硬规则：
   * 模型看得见完整历史（原始要求、已抓的图、已出的方案、已完成的图），
   * 还有没有没做完的交给它自己判断——做完它自然会用文字回复，续跑随之停止。
   * 仅在用户消息带商品链接的批量轮里触发；普通单图请求不续跑。
   */
  const maybeAutoContinue = useCallback((): boolean => {
    if (userLinksRef.current.length === 0) return false;
    if (autoContinueCountRef.current >= AUTO_CONTINUE_LIMIT) return false;
    autoContinueCountRef.current += 1;
    const userMessage: AgentMessage = {
      id: generateUUID(),
      role: 'user',
      text: t('agent.chatLog.autoContinuePrompt'),
      createdAt: Date.now(),
    };
    appendMessage(userMessage);
    // appendMessage 已同步 messagesRef，这里直接用，不再手动拼 userMessage（否则会重复）
    const { history, catalog } = prepareChatContext(messagesRef.current, imagesRef.current);
    runChat(history, catalog);
    return true;
  }, [appendMessage, runChat]);

  const cancelProposal = useCallback(() => {
    setProposal(null);
    phaseRef.current = 'idle';
    setPhase('idle');
    // 取消时如果有待定分析，保存为一条助手消息供用户回顾
    const analysis = pendingAnalysisRef.current;
    const analysisReasoning = pendingReasoningRef.current;
    pendingAnalysisRef.current = '';
    pendingReasoningRef.current = '';
    // 二次编辑取消时不标记为可撤回，防止误操作删除已有图片
    const wasReedit = isReeditRef.current;
    isReeditRef.current = false;
    if (mountedRef.current) {
      void clearPendingProposal(sessionIdRef.current);
    }
    if (analysis) {
      appendMessage({
        id: generateUUID(),
        role: 'assistant',
        text: analysis,
        reasoning: analysisReasoning || undefined,
        createdAt: Date.now(),
      });
    }
    appendMessage({
      id: generateUUID(),
      role: 'system-note',
      text: wasReedit ? t('agent.chatLog.reeditDone') : t('agent.chatLog.proposalCancelled'),
      withdrawable: !wasReedit,
      createdAt: Date.now(),
    });
    // 队列中还有下一个商品提案时直接推进，用户不需要再说"继续"。
    // 注意：读写都在 setState updater 之外，避免 StrictMode 双调用导致消息/持久化重复。
    const [next, ...rest] = proposalQueueRef.current;
    if (next) {
      proposalQueueRef.current = rest;
      setProposalQueue(rest);
      setProposal(next);
      phaseRef.current = 'proposal';
      setPhase('proposal');
      if (mountedRef.current) {
        void savePendingProposal(
          { proposal: next, pendingAnalysis: '', pendingReasoning: '', isReedit: false, queuedProposals: rest },
          sessionIdRef.current,
        );
      }
      appendMessage({
        id: generateUUID(),
        role: 'system-note',
        text: t('agent.chatLog.switchedNextProposal', { remaining: rest.length }),
        createdAt: Date.now(),
      });
      return;
    }
    // 队列已空就到 idle 为止。取消是用户主动叫停，不再自动续跑——下一步交给用户自己说。
  }, [appendMessage]);

  const cleanupOrphanImages = useCallback((keptMessages: AgentMessage[], removedImageIds: string[]) => {
    const orphanIds = [...new Set(removedImageIds)].filter(imgId =>
      !keptMessages.some(message => message.imageIds?.includes(imgId)),
    );
    if (orphanIds.length === 0) return;
    imagesRef.current = imagesRef.current.filter(image => !orphanIds.includes(image.imgId));
    setImages(prev => prev.filter(image => !orphanIds.includes(image.imgId)));
    void deleteImageRecords(orphanIds, sessionIdRef.current);
    for (const imgId of orphanIds) void deleteAgentImageBytes(imgId, sessionIdRef.current);
  }, []);

  // 撤回最后一轮对话：持久化副作用必须在 React state updater 外，避免 StrictMode 重放。
  const withdrawTurn = useCallback((noteId: string) => {
    if (!mountedRef.current || phaseRef.current !== 'idle' || activeGenerationTasksRef.current.size > 0) return;
    const current = messagesRef.current;
    const noteIndex = current.findIndex(message => message.id === noteId);
    if (noteIndex === -1) return;
    let start = noteIndex;
    for (let i = noteIndex - 1; i >= 0; i--) {
      if (current[i].role === 'user') { start = i; break; }
    }
    const kept = current.slice(0, start);
    const removed = current.slice(start);
    messagesRef.current = kept;
    setMessages(kept);
    restoreDraw(kept);
    void deleteMessages(removed.map(message => message.id), sessionIdRef.current);
    cleanupOrphanImages(kept, removed.flatMap(message => message.imageIds || []));
  }, [cleanupOrphanImages, restoreDraw]);

  const cancelAllPolls = useCallback(() => {
    for (const { controller, wake } of pollControllersRef.values()) {
      controller.abort();
      wake();
    }
    pollControllersRef.clear();
  }, [pollControllersRef]);

  const pollTask = useCallback(async (taskId: string) => {
    const previous = pollControllersRef.get(taskId);
    previous?.controller.abort();
    previous?.wake();

    const controller = new AbortController();
    let wake = () => {};
    const pollState = { controller, wake };
    pollControllersRef.set(taskId, pollState);

    try {
      for (;;) {
        if (controller.signal.aborted || !mountedRef.current) throw new Error('已停止');
        const task = await getNovaTask(taskId);
        if (controller.signal.aborted || !mountedRef.current) throw new Error('已停止');
        if (task.status === 'completed') return task;
        if (task.status === 'failed' || task.status === 'expired') {
          throw new Error(task.error || task.warning || t('agent.errors.taskFailed'));
        }
        await new Promise<void>(resolve => {
          const onAbort = () => {
            clearTimeout(timer);
            controller.signal.removeEventListener('abort', onAbort);
            resolve();
          };
          const timer = setTimeout(() => {
            controller.signal.removeEventListener('abort', onAbort);
            resolve();
          }, 4000);
          wake = onAbort;
          pollState.wake = onAbort;
          if (controller.signal.aborted) onAbort();
          else controller.signal.addEventListener('abort', onAbort, { once: true });
        });
      }
    } finally {
      if (pollControllersRef.get(taskId)?.controller === controller) {
        pollControllersRef.delete(taskId);
      }
    }
  }, [pollControllersRef]);

  const pendingGenerationWriteRef = useRef(Promise.resolve());
  const queuePendingGenerationWrite = useCallback((write: () => Promise<void>) => {
    const next = pendingGenerationWriteRef.current.then(write, write);
    pendingGenerationWriteRef.current = next.catch(() => {});
    return next;
  }, []);

  const isGenerationTaskActive = useCallback((taskId: string, epoch: number) => (
    mountedRef.current
    && generationEpochRef.current === epoch
    && activeGenerationTasksRef.current.get(taskId) === epoch
  ), []);

  const persistPendingGeneration = useCallback((data: PendingGenerationData, epoch: number) => {
    activeGenerationTasksRef.current.set(data.taskId, epoch);
    if (mountedRef.current) setActiveGenerationCount(activeGenerationTasksRef.current.size);
    return queuePendingGenerationWrite(() => savePendingGenerationTask(data, sessionIdRef.current));
  }, [queuePendingGenerationWrite]);

  const removePendingGenerationForTask = useCallback(async (taskId: string, epoch: number) => {
    if (activeGenerationTasksRef.current.get(taskId) !== epoch) return false;
    await queuePendingGenerationWrite(() => removePendingGenerationTask(taskId, sessionIdRef.current));
    if (activeGenerationTasksRef.current.get(taskId) !== epoch) return false;
    activeGenerationTasksRef.current.delete(taskId);
    if (mountedRef.current) setActiveGenerationCount(activeGenerationTasksRef.current.size);
    return true;
  }, [queuePendingGenerationWrite]);

  const cancelPendingGenerations = useCallback(() => {
    const taskIds = [...activeGenerationTasksRef.current.keys()];
    activeGenerationTasksRef.current.clear();
    if (mountedRef.current) setActiveGenerationCount(0);
    return Promise.all(taskIds.map(taskId =>
      queuePendingGenerationWrite(() => removePendingGenerationTask(taskId, sessionIdRef.current)),
    ));
  }, [queuePendingGenerationWrite]);

  const clearAllPendingGenerations = useCallback(() => {
    activeGenerationTasksRef.current.clear();
    if (mountedRef.current) setActiveGenerationCount(0);
    return queuePendingGenerationWrite(() => clearPendingGenerationTasks(sessionIdRef.current));
  }, [queuePendingGenerationWrite]);

  const proposalDataFromGeneration = useCallback((data: PendingGenerationData): NonNullable<AgentMessage['proposalData']> => ({
    action: data.selectedImageIds.length > 0 ? 'edit' : 'generate',
    prompt: data.proposal.prompt,
    referencedImageIds: data.selectedImageIds,
    model: data.model as ModelId,
    outputSize: data.outputSize,
    customSize: data.customSize,
    aspectRatio: data.aspectRatio,
    temperature: data.temperature,
    gptImageQuality: data.gptImageQuality,
    gptImageStyle: data.gptImageStyle,
    gptImageBackground: data.gptImageBackground,
    gptImageOutputFormat: data.gptImageOutputFormat,
    banana3Feature: data.banana3Feature,
    parallelCount: data.parallelCount,
    productKey: data.proposal.productKey,
    productName: data.proposal.productName,
  }), []);

  const processGeneratedTask = useCallback(async (
    allImages: string[],
    data: PendingGenerationData,
    epoch: number,
  ): Promise<void> => {
    if (!isGenerationTaskActive(data.taskId, epoch)) throw new Error('已停止');
    const sessionGeneration = sessionGenerationRef.current;
    const background = data.background === true;
    const descController = new AbortController();
    describeAbortRef.current = descController;

    if (!background) {
      phaseRef.current = 'loading';
      setPhase('loading');
    }
    const blobs = await Promise.allSettled(allImages.map(ref => resultImageToBlob(ref)));
    if (!isGenerationTaskActive(data.taskId, epoch)) throw new Error('已停止');

    const records: AgentImageRecord[] = [];
    const errors: string[] = [];
    try {
      for (let i = 0; i < allImages.length; i++) {
        if (!isGenerationTaskActive(data.taskId, epoch)) throw new Error('已停止');
        try {
          const settled = blobs[i];
          const blob = settled && settled.status === 'fulfilled' ? settled.value : null;
          if (!blob) { errors.push(t('agent.errors.imageDownloadFailed')); continue; }
          const preview = await makePreviewFromBlob(blob);
          if (!isGenerationTaskActive(data.taskId, epoch)) throw new Error('已停止');
          const record = await ingestImage(
            'generated',
            blob,
            preview.dataUrl,
            blob.type || 'image/png',
            data.taskId,
            { width: preview.width, height: preview.height },
            undefined,
            descController.signal,
            { deferDescribe: true },
            sessionGeneration,
          );
          records.push(record);
          if (!isGenerationTaskActive(data.taskId, epoch)) throw new Error('已停止');
        } catch (err) {
          if (isStoppedError(err)) throw err;
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }

      if (records.length === 0) throw new Error(errors[0] || t('agent.errors.imageProcessFailed'));
      if (!isGenerationTaskActive(data.taskId, epoch)) throw new Error('已停止');

      const imgIds = records.map(record => record.imgId);
      const analysis = background
        ? (data.pendingAnalysis || data.proposal.reason || '')
        : (pendingAnalysisRef.current || data.pendingAnalysis || data.proposal.reason || '');
      const reasoning = background ? '' : (pendingReasoningRef.current || data.pendingReasoning);
      if (!background) {
        pendingAnalysisRef.current = '';
        pendingReasoningRef.current = '';
      }
      const isEn = getLocale() === 'en';
      const idSep = isEn ? ', ' : '、';
      const errSep = isEn ? '; ' : '；';
      const prefixAnalysis = isEn ? 'Analysis:' : '分析：';
      const prefixPrompt = isEn ? 'Refined Prompt:' : '优化提示词：';
      const prefixResult = isEn ? 'Result:' : '结果：';
      let generatedText = `${prefixAnalysis}${analysis || t('agent.defaultDoneDesc')}\n`;
      generatedText += `${prefixPrompt}${data.proposal.prompt}\n`;
      generatedText += `${prefixResult}${t('agent.chatLog.resultSummary', { ids: imgIds.join(idSep) })}`;
      if (errors.length > 0) generatedText += `\n${t('agent.chatLog.partialFailed', { errors: errors.join(errSep) })}`;

      const persisted = await appendMessage({
        id: generateUUID(),
        role: 'assistant',
        text: generatedText,
        reasoning: reasoning || undefined,
        imageIds: imgIds,
        taskId: data.taskId,
        proposalData: proposalDataFromGeneration(data),
        createdAt: Date.now(),
      }, sessionGeneration);
      if (!persisted) throw new Error('已停止');
    } catch (error) {
      if (isStoppedError(error) || !isSessionCurrent(sessionGeneration)) {
        await Promise.all(records.map(record => deleteAgentImageIfUnreferenced(record, sessionIdRef.current, sessionGeneration)));
      }
      throw error;
    } finally {
      if (describeAbortRef.current === descController) describeAbortRef.current = null;
    }

    const removed = await removePendingGenerationForTask(data.taskId, epoch);
    if (!removed || !mountedRef.current || generationEpochRef.current !== epoch) return;
    if (background) {
      if (phaseRef.current === 'idle') maybeAutoContinue();
      return;
    }

    setGeneratingTaskId(null);
    setGeneratingStartedAt(null);
    setGenerationDraft(null);
    setIsSyncing(false);
    const [next, ...rest] = proposalQueueRef.current;
    if (!next) {
      if (!maybeAutoContinue()) {
        phaseRef.current = 'idle';
        setPhase('idle');
      }
      return;
    }
    proposalQueueRef.current = rest;
    setProposalQueue(rest);
    setProposal(next);
    phaseRef.current = 'proposal';
    setPhase('proposal');
    pendingAnalysisRef.current = '';
    pendingReasoningRef.current = '';
    isReeditRef.current = false;
    void savePendingProposal(
      { proposal: next, pendingAnalysis: '', pendingReasoning: '', isReedit: false, queuedProposals: rest },
      sessionIdRef.current,
    );
    appendMessage({
      id: generateUUID(),
      role: 'system-note',
      text: t('agent.chatLog.currentDoneNextProposal', { remaining: rest.length }),
      createdAt: Date.now(),
    });
  }, [appendMessage, ingestImage, isGenerationTaskActive, isSessionCurrent, maybeAutoContinue, proposalDataFromGeneration, removePendingGenerationForTask]);

  const resumeGeneration = useCallback(async (data: PendingGenerationData, epoch: number) => {
    try {
      const task = await pollTask(data.taskId);
      if (!isGenerationTaskActive(data.taskId, epoch)) return;
      const allImages = task.result?.images;
      if (!allImages || allImages.length === 0) throw new Error(t('agent.errors.noImagesReturned'));
      await processGeneratedTask(allImages, data, epoch);
    } catch (err) {
      if (!isGenerationTaskActive(data.taskId, epoch) || isStoppedError(err)) return;
      const message = err instanceof Error ? err.message : t('agent.errors.genFailed');
      await appendMessage({
        id: generateUUID(),
        role: 'assistant',
        text: t('agent.chatLog.taskFailedLine', {
          name: data.proposal.productName || (data.background ? t('agent.chatLog.bgTaskFallback') : t('agent.chatLog.currentTaskFallback')),
          msg: message,
        }),
        taskId: data.taskId,
        proposalData: proposalDataFromGeneration(data),
        createdAt: Date.now(),
      });
      const removed = await removePendingGenerationForTask(data.taskId, epoch);
      if (!removed || !mountedRef.current || generationEpochRef.current !== epoch || data.background) return;

      const failedProposal: AgentProposal = {
        ...data.proposal,
        action: data.proposal.action ?? (data.selectedImageIds.length > 0 ? 'edit' : 'generate'),
        referencedImageIds: data.selectedImageIds,
        suggestedAspectRatio: data.proposal.suggestedAspectRatio ?? data.aspectRatio,
        requestedOutputSize: data.proposal.requestedOutputSize ?? data.outputSize,
        temperature: data.temperature,
        gptImageQuality: data.gptImageQuality,
        gptImageStyle: data.gptImageStyle,
        gptImageBackground: data.gptImageBackground,
        gptImageOutputFormat: data.gptImageOutputFormat,
        banana3Feature: data.banana3Feature,
        parallelCount: data.parallelCount,
      };
      setError(message);
      setProposal(failedProposal);
      setGeneratingTaskId(null);
      setGeneratingStartedAt(null);
      setGenerationDraft(null);
      setIsSyncing(false);
      phaseRef.current = 'proposal';
      setPhase('proposal');
    }
  }, [appendMessage, isGenerationTaskActive, pollTask, processGeneratedTask, proposalDataFromGeneration, removePendingGenerationForTask]);

  useEffect(() => {
    if (!ready || generationsToResumeRef.current.length === 0) return;
    const generations = generationsToResumeRef.current;
    generationsToResumeRef.current = [];
    const epoch = generationEpochRef.current;
    for (const generation of generations) void resumeGeneration(generation, epoch);
  }, [ready, resumeGeneration]);

  const checkNow = useCallback(async (): Promise<AgentCheckResult> => {
    if (phase !== 'generating') return 'idle';
    const taskId = generatingTaskId;
    if (!taskId) return 'idle';

    setIsSyncing(true);
    // 立即唤醒当前前台任务的轮询，让完成/失败的状态切换尽快走正常流程
    pollControllersRef.get(taskId)?.wake();

    try {
      const task = await getNovaTask(taskId);
      if (task.status === 'completed') return 'completed';
      if (task.status === 'failed' || task.status === 'expired') return 'failed';
      if (task.status === 'processing') return 'processing';
      return 'queued';
    } catch {
      return 'error';
    } finally {
      setIsSyncing(false);
    }
  }, [generatingTaskId, phase, pollControllersRef]);

  const approveProposal = useCallback(async (
    finalPrompt: string,
    selectedImageIds: string[],
    model: string,
    params: AgentResolvedLayout,
  ) => {
    if (phaseRef.current !== 'proposal') return;
    const generationEpoch = generationEpochRef.current;
    const sessionGeneration = sessionGenerationRef.current;
    const banana3Supported = supportsBanana3Features(model);
    const outputFormat: GptImageOutputFormat = supportsNativeSvgOutput(model) && params.gptImageOutputFormat === 'svg' ? 'svg' : 'png';
    const banana3Feature: Banana3Feature = banana3Supported && outputFormat !== 'svg'
      ? normalizeBanana3Feature(params.banana3Feature)
      : 'standard';
    const isBanana3Upscale = banana3Supported && banana3Feature === 'upscale';
    const effectiveOutputSize = isBanana3Upscale ? normalizeBanana3UpscaleSize(params.outputSize) : params.outputSize;
    if (outputFormat === 'svg' && !banana3Supported && selectedImageIds.length > 0) {
      setError(t('agent.errors.svgI2iBlocked'));
      return;
    }
    if (isBanana3Upscale && selectedImageIds.length === 0) {
      setError(t('agent.errors.banana3UpscaleNeedRef'));
      return;
    }
    const cleanPrompt = isBanana3Upscale ? '' : finalPrompt.trim();
    if (!isBanana3Upscale && cleanPrompt.length === 0) {
      setError(t('agent.errors.promptEmpty'));
      return;
    }
    const submissionPrompt = banana3Supported
      ? composeBanana3Prompt(cleanPrompt, banana3Feature, outputFormat)
      : cleanPrompt;
    setError(null);
    const startedAt = Date.now();
    const approvedProposal: AgentProposal = {
      action: proposal?.action ?? (selectedImageIds.length > 0 ? 'edit' : 'generate'),
      prompt: cleanPrompt,
      referencedImageIds: selectedImageIds,
      reason: proposal?.reason ?? '',
      productKey: proposal?.productKey,
      productName: proposal?.productName,
      requestedAspectRatio: proposal?.requestedAspectRatio,
      suggestedAspectRatio: proposal?.suggestedAspectRatio ?? params.aspectRatio,
      requestedOutputSize: proposal?.requestedOutputSize ?? effectiveOutputSize,
      temperature: params.temperature,
      gptImageQuality: params.gptImageQuality,
      gptImageStyle: params.gptImageStyle,
      gptImageBackground: params.gptImageBackground,
      gptImageOutputFormat: outputFormat,
      banana3Feature,
      parallelCount: params.parallelCount,
      requestedModelId: proposal?.requestedModelId,
    };
    proposalRef.current = approvedProposal;
    setProposal(null);
    void clearPendingProposal(sessionIdRef.current);
    phaseRef.current = 'generating';
    setPhase('generating');
    setGeneratingStartedAt(startedAt);
    setGenerationDraft({
      analysis: pendingAnalysisRef.current || approvedProposal.reason || t('agent.defaultGenDesc'),
      reasoning: pendingReasoningRef.current || undefined,
      prompt: cleanPrompt || (isBanana3Upscale ? `[${t('imageGen.banana3Upscale')} · ${effectiveOutputSize}]` : ''),
      parallelCount: params.parallelCount,
      startedAt,
    });

    let createdTaskId: string | null = null;
    try {
      const references: ImageReference[] = [];
      for (const imgId of selectedImageIds) {
        if (!isSessionCurrent(sessionGeneration) || generationEpochRef.current !== generationEpoch) return;
        const bytes = await getAgentImageBase64(imgId, sessionIdRef.current, sessionGeneration);
        if (!isSessionCurrent(sessionGeneration) || generationEpochRef.current !== generationEpoch) return;
        if (!bytes) {
          throw new Error(t('agent.errors.refDownloadFailed', { imgId }));
        }
        references.push({ data: bytes.data, mimeType: bytes.mimeType });
      }
      const provider = resolveImageTaskProvider(model);
      if (!isSessionCurrent(sessionGeneration) || generationEpochRef.current !== generationEpoch) return;
      const layout = resolveSubmitLayout(model, effectiveOutputSize, params.aspectRatio, submissionPrompt);
      const taskId = await createNovaTask({
        apiKey: provider.apiKey,
        baseUrl: provider.baseUrl,
        protocol: provider.protocol,
        mode: references.length > 0 ? 'image-to-image' : 'text-to-image',
        prompt: submissionPrompt,
        outputSize: layout.outputSize,
        customSize: layout.outputSize === 'auto' || isBanana3Upscale ? undefined : params.customSize,
        aspectRatio: layout.aspectRatio,
        temperature: params.temperature,
        model: provider.modelId,
        gptImageQuality: params.gptImageQuality,
        gptImageStyle: params.gptImageStyle,
        gptImageBackground: params.gptImageBackground,
        gptImageOutputFormat: outputFormat,
        banana3Feature,
        ...(provider.omitResponseFormat ? { omitResponseFormat: true } : {}),
        parallelCount: params.parallelCount,
        images: references,
      });
      createdTaskId = taskId;
      if (generationEpochRef.current !== generationEpoch) return;

      const [nextProposal, ...restQueue] = proposalQueueRef.current;
      const data: PendingGenerationData = {
        taskId,
        proposal: approvedProposal,
        pendingAnalysis: pendingAnalysisRef.current,
        pendingReasoning: pendingReasoningRef.current,
        selectedImageIds,
        model,
        outputSize: layout.outputSize,
        customSize: layout.outputSize === 'auto' || isBanana3Upscale ? undefined : params.customSize,
        aspectRatio: layout.aspectRatio,
        temperature: params.temperature,
        gptImageQuality: params.gptImageQuality,
        gptImageStyle: params.gptImageStyle,
        gptImageBackground: params.gptImageBackground,
        gptImageOutputFormat: outputFormat,
        banana3Feature,
        parallelCount: params.parallelCount,
        startedAt,
        background: Boolean(nextProposal),
      };
      await persistPendingGeneration(data, generationEpoch);
      if (!isGenerationTaskActive(taskId, generationEpoch)) return;
      setGeneratingTaskId(taskId);
      setGenerationDraft(prev => prev ? { ...prev, taskId } : prev);

      if (nextProposal) {
        proposalQueueRef.current = restQueue;
        setProposalQueue(restQueue);
        setProposal(nextProposal);
        phaseRef.current = 'proposal';
        setPhase('proposal');
        setGeneratingTaskId(null);
        setGeneratingStartedAt(null);
        setGenerationDraft(null);
        pendingAnalysisRef.current = '';
        pendingReasoningRef.current = '';
        void savePendingProposal(
          { proposal: nextProposal, pendingAnalysis: '', pendingReasoning: '', isReedit: false, queuedProposals: restQueue },
          sessionIdRef.current,
        );
        appendMessage({
          id: generateUUID(),
          role: 'system-note',
          text: restQueue.length > 0
            ? t('agent.chatLog.bgSubmittedNext', {
                name: approvedProposal.productName || t('agent.chatLog.currentProductFallback'),
                remaining: restQueue.length,
              })
            : t('agent.chatLog.bgSubmittedLast', {
                name: approvedProposal.productName || t('agent.chatLog.currentProductFallback'),
              }),
          createdAt: Date.now(),
        });
        void resumeGeneration(data, generationEpoch);
        return;
      }

      await resumeGeneration(data, generationEpoch);
    } catch (err) {
      if (createdTaskId) await removePendingGenerationForTask(createdTaskId, generationEpoch);
      if (!mountedRef.current || generationEpochRef.current !== generationEpoch || isStoppedError(err)) return;
      const message = err instanceof Error ? err.message : t('agent.errors.genFailed');
      setError(message);
      setProposal(approvedProposal);
      setGeneratingTaskId(null);
      setGeneratingStartedAt(null);
      setGenerationDraft(null);
      setIsSyncing(false);
      phaseRef.current = 'proposal';
      setPhase('proposal');
      void savePendingProposal({
        proposal: approvedProposal,
        pendingAnalysis: pendingAnalysisRef.current,
        pendingReasoning: pendingReasoningRef.current,
        isReedit: true,
      }, sessionIdRef.current);
    }
  }, [appendMessage, isGenerationTaskActive, isSessionCurrent, persistPendingGeneration, proposal, removePendingGenerationForTask, resumeGeneration]);

  const stopStreaming = useCallback(() => {
    routeAbortRef.current?.abort();
    routeAbortRef.current = null;
    turnDrawRef.current = null;
    setLiveSvg('');
    setLivePixel(null);
    generationEpochRef.current += 1;
    streamHandleRef.current?.abort();
    streamHandleRef.current = null;
    cancelAllPolls();
    flushAndCancelRaf();
    setStreamingText('');
    setStreamingReasoning('');
    setGeneratingTaskId(null);
    setGeneratingStartedAt(null);
    setGenerationDraft(null);
    setIsSyncing(false);
    phaseRef.current = 'idle';
    setPhase('idle');
    describeAbortRef.current?.abort();
    userLinksRef.current = [];
    autoContinueCountRef.current = 0;
    proposalQueueRef.current = [];
    setProposalQueue([]);
    void clearPendingProposal(sessionIdRef.current);
    void cancelPendingGenerations();
  }, [cancelAllPolls, cancelPendingGenerations, flushAndCancelRaf]);

  const skipDescribing = useCallback(() => {
    describeAbortRef.current?.abort();
    describeAbortRef.current = null;
  }, []);

  const setImageModel = useCallback((model: ModelId) => {
    if (!mountedRef.current) return;
    setImageModelState(model);
    void saveImageModel(model, sessionIdRef.current);
  }, []);

  const toggleWebSearch = useCallback(() => {
    if (!agentSupportsWebSearch) return;
    setWebSearchEnabled(prev => {
      const next = !prev;
      try { localStorage.setItem('nova-agent-web-search', String(next)); } catch { /* ignore */ }
      return next;
    });
  }, [agentSupportsWebSearch]);

  const toggleCdp = useCallback(() => {
    setCdpEnabled(prev => {
      const next = !prev;
      try { localStorage.setItem('nova-agent-cdp', String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const setTextModelId = useCallback((id: string) => {
    textModelIdRef.current = id;
    setTextModelIdState(id);
    try { localStorage.setItem('nova-agent-text-model', id); } catch { /* ignore */ }
  }, []);

  const setReasoningEffort = useCallback((effort: AgentReasoningEffort) => {
    reasoningEffortRef.current = effort;
    setReasoningEffortState(effort);
    const registry = loadRegistry();
    saveRegistry({ ...registry, defaults: { ...registry.defaults, reasoningEfforts: { ...registry.defaults.reasoningEfforts, agent: effort } } });
  }, []);

  const toggleIntentRecognition = useCallback(() => {
    setIntentRecognition(prev => {
      const next = !prev;
      try { localStorage.setItem('nova-agent-intent-recognition', String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  // 清理上下文：插入一个分隔点，分隔点之前的对话与图片对模型不再可见，但界面保留可见。
  const clearContext = useCallback(() => {
    const latest = messagesRef.current.at(-1);
    if (!mountedRef.current || phaseRef.current !== 'idle' || activeGenerationTasksRef.current.size > 0 || !latest || latest.role === 'context-divider') return;
    restoreDraw([]);
    void appendMessage({
      id: generateUUID(),
      role: 'context-divider',
      text: t('agent.chatLog.contextClearedMarker'),
      createdAt: Math.max(Date.now(), latest.createdAt + 1),
    });
    setProposal(null);
    setError(null);
    // 上下文已分隔，模型不再记得之前的链接与批量轮；批量轮状态必须同步忘掉，
    // 否则 maybeAutoContinue 会拿模型看不见的链接继续续跑。
    userLinksRef.current = [];
    autoContinueCountRef.current = 0;
    proposalQueueRef.current = [];
    setProposalQueue([]);
  }, [appendMessage, restoreDraw]);

  const clearDrawArtifact = useCallback(() => {
    if (phaseRef.current !== 'idle' || !drawArtifactRef.current) return;
    restoreDraw([]);
    void appendMessage({
      id: generateUUID(), role: 'system-note', text: t('agent.drawCardCleared'), drawArtifact: null,
      createdAt: Math.max(Date.now(), (messagesRef.current.at(-1)?.createdAt ?? 0) + 1),
    });
  }, [appendMessage, restoreDraw]);

  const clearSession = useCallback(async () => {
    routeAbortRef.current?.abort();
    routeAbortRef.current = null;
    generationEpochRef.current += 1;
    turnDrawRef.current = null;
    restoreDraw([]);
    sessionGenerationRef.current = invalidateAgentSession(sessionIdRef.current);
    const sessionGeneration = sessionGenerationRef.current;
    phaseRef.current = 'loading';
    setPhase('loading');
    streamHandleRef.current?.abort();
    streamHandleRef.current = null;
    cancelAllPolls();
    describeAbortRef.current?.abort();
    const cdpFiles = imagesRef.current
      .map(image => image.remoteUrl)
      .filter((url): url is string => typeof url === 'string' && url.includes('/api/nova/cdp/products/'));
    await clearAllPendingGenerations();
    await clearAgentSession(sessionIdRef.current, sessionGeneration);
    if (cdpFiles.length > 0) {
      await purgeCdpProductImages(cdpFiles);
    }
    if (!isSessionCurrent(sessionGeneration)) return;
    sessionRequestSnapshots.delete(sessionIdRef.current);
    setLastRequest(undefined);
    setMessages([]);
    setImages([]);
    setProposal(null);
    // 全量重开：消息/图片/批量轮的 ref 与 state 一起归零，不能等 useEffect 滞后同步
    messagesRef.current = [];
    imagesRef.current = [];
    proposalRef.current = null;
    userLinksRef.current = [];
    autoContinueCountRef.current = 0;
    proposalQueueRef.current = [];
    setProposalQueue([]);
    flushAndCancelRaf();
    setStreamingText('');
    setStreamingReasoning('');
    setGeneratingTaskId(null);
    setGeneratingStartedAt(null);
    setGenerationDraft(null);
    setIsSyncing(false);
    setError(null);
    seqRef.current = 0;
    phaseRef.current = 'idle';
    setPhase('idle');
  }, [cancelAllPolls, clearAllPendingGenerations, restoreDraw, flushAndCancelRaf, isSessionCurrent]);

  /** 根据消息中的 proposalData 重新打开提案编辑 */
  const reeditProposal = useCallback((messageId: string) => {
    // 仅在空闲时允许重建提案：生成中/提案确认中重入会顶掉当前提案与生成状态
    if (phaseRef.current !== 'idle') return;
    const message = messages.find(m => m.id === messageId);
    if (!message?.proposalData) return;
    const pd = message.proposalData;
    const advancedParams = getGptImageAdvancedParamsForModel(pd.model, {
      quality: pd.gptImageQuality,
      style: pd.gptImageStyle,
      background: pd.gptImageBackground,
    });
    // 构建 AgentProposal 重新进入 proposal 阶段
    const newProposal: AgentProposal = {
      action: pd.action,
      prompt: pd.prompt,
      referencedImageIds: pd.referencedImageIds,
      reason: t('agent.chatLog.reeditReason'),
      requestedAspectRatio: undefined,
      suggestedAspectRatio: pd.aspectRatio,
      requestedOutputSize: pd.outputSize,
      temperature: pd.temperature,
      gptImageQuality: advancedParams.quality,
      gptImageStyle: advancedParams.style,
      gptImageBackground: advancedParams.background,
      gptImageOutputFormat: pd.gptImageOutputFormat,
      banana3Feature: pd.banana3Feature,
      parallelCount: pd.parallelCount,
      // 重新编辑必须保留商品作用域，否则 scopeAgentProposal 无法过滤，
      // 参考图会混入其他商品的图（串图）
      productKey: pd.productKey,
      productName: pd.productName,
      requestedModelId: pd.model,
    };
    // 重新编辑时恢复原始生图模型
    const reeditCatalog = buildModelCatalog();
    const resolvedModel = resolveValidAgentImageModel(resolveAgentModel(
      imageModelRef.current,
      newProposal.requestedModelId,
      newProposal.requestedOutputSize,
      reeditCatalog,
      {
        banana3Feature: newProposal.banana3Feature,
        outputFormat: newProposal.gptImageOutputFormat,
      },
    ));
    if (resolvedModel !== imageModelRef.current) {
      imageModelRef.current = resolvedModel;
      setImageModelState(resolvedModel);
      if (mountedRef.current) {
                void saveImageModel(resolvedModel, sessionIdRef.current);
              }
    }
    // 清除上次待定分析，因为用户要重新编辑
    pendingAnalysisRef.current = '';
    pendingReasoningRef.current = '';
    isReeditRef.current = true;
    setProposal(newProposal);
    phaseRef.current = 'proposal';
    setPhase('proposal');
    if (mountedRef.current) {
      void savePendingProposal({
        proposal: newProposal,
        pendingAnalysis: '',
        pendingReasoning: '',
        isReedit: true,
      }, sessionIdRef.current);
    }
  }, [messages]);

  /** 删除单条消息（用户或助手），同时清理关联的图片资源 */
  const deleteMessage = useCallback((messageId: string) => {
    if (!mountedRef.current || phaseRef.current !== 'idle' || activeGenerationTasksRef.current.size > 0) return;
    const message = messagesRef.current.find(item => item.id === messageId);
    if (!message) return;
    const kept = messagesRef.current.filter(item => item.id !== messageId);
    messagesRef.current = kept;
    setMessages(kept);
    restoreDraw(kept);
    void deleteMessages([messageId], sessionIdRef.current);
    cleanupOrphanImages(kept, message.imageIds || []);
  }, [cleanupOrphanImages, restoreDraw]);

  /** 撤回：删除从指定消息开始（含）之后的所有消息，同时清理关联图片 */
  const rollbackMessages = useCallback((fromMessageId: string) => {
    if (!mountedRef.current || phaseRef.current !== 'idle' || activeGenerationTasksRef.current.size > 0) return;
    const current = messagesRef.current;
    const fromIndex = current.findIndex(message => message.id === fromMessageId);
    if (fromIndex === -1) return;
    const kept = current.slice(0, fromIndex);
    const removed = current.slice(fromIndex);
    messagesRef.current = kept;
    setMessages(kept);
    restoreDraw(kept);
    void deleteMessages(removed.map(message => message.id), sessionIdRef.current);
    cleanupOrphanImages(kept, removed.flatMap(message => message.imageIds || []));
    setProposal(null);
    void clearPendingProposal(sessionIdRef.current);
    flushAndCancelRaf();
    setStreamingText('');
    setStreamingReasoning('');
    phaseRef.current = 'idle';
    setPhase('idle');
  }, [cleanupOrphanImages, flushAndCancelRaf, restoreDraw]);

  /**
   * 最后一条用户消息的 id；不存在或其后还有别的用户消息时为 null。
   *
   * 重试**只允许**作用于它，这是刻意的限制：重试中间某轮意味着要丢弃它之后
   * 的全部对话，否则模型会看到「同一个问题两个不同答案」的历史而错乱。
   * 与其偷偷替用户删掉后面几轮，不如只在最后一轮给出重试入口 ——
   * 想改中间某轮，用现成的「撤回以下所有」把尾巴清掉再重试。
   */
  const retryableMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      if (message.role === 'user') return message.id;
      // 分隔线之后没有用户消息 → 没有可重试的一轮
      if (message.role === 'context-divider') return null;
    }
    return null;
  }, [messages]);

  /**
   * 重试最后一条用户消息：删掉它之后的助手回复，用同一条用户消息重新发起请求。
   *
   * 用户消息本身**保留**（不重新登记图片、不重算描述），只回滚模型侧产物。
   * 因此关联图片一律不清理 —— 它们仍被那条保留下来的用户消息引用。
   */
  const retryMessage = useCallback(async (messageId: string): Promise<string | null> => {
    if (phaseRef.current !== 'idle' || activeGenerationTasksRef.current.size > 0) return null;
    const index = messages.findIndex(m => m.id === messageId);
    if (index === -1) return null;
    const target = messages[index];
    if (target.role !== 'user' || messageId !== retryableMessageId) return null;

    // 丢弃这条用户消息之后的所有内容（助手回复、系统提示、提案分析）
    const toRemove = messages.slice(index + 1);
    const kept = messages.slice(0, index + 1);
    if (toRemove.length > 0) {
      messagesRef.current = kept;
      setMessages(kept);
      void deleteMessages(toRemove.map(m => m.id), sessionIdRef.current);
      // 只清理「被删除消息引用、且保留部分不再引用」的图片。
      // 用户消息还在，它引用的上传图不会被误删。
      cleanupOrphanImages(kept, toRemove.flatMap(m => m.imageIds || []));
    }

    pendingAnalysisRef.current = '';
    pendingReasoningRef.current = '';
    isReeditRef.current = false;
    setProposal(null);
    if (mountedRef.current) {
      void clearPendingProposal(sessionIdRef.current);
    }
    flushAndCancelRaf();
    setStreamingText('');
    setStreamingReasoning('');
    setError(null);

    restoreDraw(kept.slice(0, -1));
    const controller = new AbortController();
    routeAbortRef.current = controller;
    return dispatchUserTurn(target, controller, sessionGenerationRef.current, target.drawRequest);
  }, [messages, retryableMessageId, cleanupOrphanImages, flushAndCancelRaf, restoreDraw, dispatchUserTurn]);

  // 组件卸载时清理：取消 rAF + 停止轮询/流式/描述，避免卸载后仍每 4s 轮询、
  // 在卸载后继续下载/写库/setState（内存泄漏 + 卸载后写状态）。
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelAllPolls();
      streamHandleRef.current?.abort();
      describeAbortRef.current?.abort();
      routeAbortRef.current?.abort();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [cancelAllPolls]);

  return {
    ready,
    hasApiKey,
    phase,
    messages,
    images,
    proposal,
    streamingText,
    streamingReasoning,
    lastRequest,
    imageModel,
    error,
    generatingTaskId,
    generatingStartedAt,
    generationDraft,
    messageActionsDisabled: activeGenerationCount > 0 || phase !== 'idle',
    isSyncing,
    webSearchEnabled,
    agentSupportsWebSearch,
    cdpEnabled,
    intentRecognition,
    textModels,
    textModelId,
    effectiveTextModel,
    reasoningEffort: effectiveReasoningEffort,
    drawArtifact,
    drawActive: phase === 'streaming' && Boolean(messages.findLast(message => message.role === 'user')?.drawRequest),
    liveSvg,
    livePixel,
    clearDrawArtifact,
    setTextModelId,
    setReasoningEffort,
    sendMessage,
    approveProposal,
    cancelProposal,
    reeditProposal,
    withdrawTurn,
    deleteMessage,
    rollbackMessages,
    retryMessage,
    retryableMessageId,
    checkNow,
    stopStreaming,
    skipDescribing,
    setImageModel,
    toggleWebSearch,
    toggleCdp,
    toggleIntentRecognition,
    clearSession,
    clearContext,
    redescribeImage,
    dismissError: () => setError(null),
  };
}
