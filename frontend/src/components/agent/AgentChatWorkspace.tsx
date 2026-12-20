'use client';

import { buildAgentPromptReferences, resolvePromptReferences } from '@/lib/prompt-references';
import { ComposerReferences, ComposerSettings } from '@/components/workspace/ComposerControls';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useModelRegistrySync } from '@/hooks/use-model-registry-sync';
import {
  ArrowUp,
  Bot,
  Brain,
  Check,
  Chrome,
  CloudUpload,
  Eraser,
  FileText,
  Globe,
  ImagePlus,
  Layers,
  Loader2,
  Maximize,
  PanelLeft,
  RectangleHorizontal,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Square,
  Thermometer,
  X,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { AttachmentChips, ReferenceImagePicker } from '@/components/AttachmentChips';
import { GptImageAdvancedParamsControl } from '@/components/GptImageAdvancedParamsControl';
import { Banana3Controls } from '@/components/Banana3Controls';
import { ConfirmDialog } from '@/components/workspace/dialogs/ConfirmDialog';
import { Toast, type ToastData } from '@/components/workspace/Toast';
import { AgentProposalCard } from '@/components/agent/AgentProposalCard';
import { MemoizedAgentMessageBubble } from '@/components/agent/AgentMessageBubble';
import { AgentInputEditor, type AgentInputEditorHandle } from '@/components/agent/AgentInputEditor';
import { AgentVideoAttachments } from '@/components/agent/AgentVideoAttachments';
import { AgentSkillHub } from '@/components/agent/AgentSkillHub';
import { StudioEngineeringRail } from '@/components/agent/StudioEngineeringRail';
import { HitokotoLine } from '@/components/HitokotoLine';
import type { NovaSkill } from '@/lib/nova-skills';
import { AgentAssetPickerDialog, AgentTextAssetPickerDialog } from '@/components/agent/AgentAssetPickerDialog';
import { cn } from '@/lib/utils';
import { t, useI18n } from '@/lib/i18n';
import { renderReasoning, renderMarkdown } from '@/lib/render-reasoning';
import { handleMarkdownCodeCopyButtonClick } from '@/lib/markdown-code-copy';
import { generateUUID } from '@/lib/uuid';
import { prepareUploadImage, getOptimizationBadge } from '@/lib/upload-image-cache';
import { MAX_AGENT_VIDEO_SIZE } from '@/lib/video-upload';
import { useAgentChat, type PendingUpload, type AgentPhase } from '@/hooks/useAgentChat';
import type { AgentActivity } from '@/hooks/useProjectActivity';
import { MODEL_OPTIONS, type ModelId } from '@/lib/gemini-config';
import { addTextAsset, getAssetBlob, type ImageAsset, type TextAsset } from '@/lib/asset-store';
import type { OutputSize, AspectRatio } from '@/lib/job-store';
import {
  getAspectRatioOptions,
  getCustomSizeMaxSide,
  getGptImageAdvancedParamsForModel,
  getSizeOptions,
  getSupportsTemperature,
  getValidOutputSizes,
  normalizeBanana3Feature,
  normalizeBanana3UpscaleSize,
  normalizeCustomImageSize,
  normalizeModel,
  sanitizeLayoutForModel,
  supportsBanana3Features,
  supportsCustomSize,
  supportsGptImageAdvancedParams,
  supportsNativeSvgOutput,
  type Banana3Feature,
  type GptImageAdvancedParams,
  type GptImageBackground,
  type GptImageOutputFormat,
  type GptImageQuality,
  type GptImageStyle,
  PARALLEL_COUNT_VALUES,
  type ParallelCount,
} from '@/lib/model-capabilities';
import { createPortal } from 'react-dom';
import { PromptOptimizeDialog } from '@/components/PromptOptimizeDialog';
import { streamPromptOptimize, type StreamPromptOptimizeHandle } from '@/lib/prompt-optimize-client';
import { requireDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import { prepareChatContext } from '@/lib/agent-router/turn';
import { buildAgentSystemInstructions } from '@/lib/agent-chat-client';
import { AGENT_CONTEXT_TARGET_TOKENS, estimateAgentTokens, fitAgentHistoryToBudget } from '@/lib/agent-context-budget';
import { getCompleteImageModels, loadRegistry } from '@/lib/nova-models';
import { AgentImageGallery } from '@/components/agent/AgentImageGallery';
import { AgentGenerationProgress } from '@/components/agent/AgentGenerationResult';
import { CustomSizeDialog } from '@/components/CustomSizeDialog';
import { DrawPreviewPanel } from '@/components/draw-agent/DrawPreviewPanel';
import { AgentWorkbenchCard, AgentWorkbenchDialog } from '@/components/agent/AgentWorkbenchTask';
import { AgentReasoningControl, AgentTextModelControls } from '@/components/agent/AgentTextModelControls';
import type { AgentWorkbenchBinding, AgentWorkbenchUpdate } from '@/lib/agent-workbench';
import { updateAgentWorkbenchMessage } from '@/lib/agent-context-store';

import { MAX_UPLOAD_SIZE_BYTES } from '@/lib/constants';
import { loadJsonFromStorage, saveJsonToStorage } from '@/lib/settings-storage';

const MAX_AGENT_ASSET_IMPORTS = 5;
const AGENT_PARAMS_KEY = 'nova-agent-params';

interface AgentParamsSettings {
  model: ModelId;
  outputSize: OutputSize;
  aspectRatio: AspectRatio;
  temperature: number;
  gptImageQuality: GptImageQuality;
  gptImageStyle: GptImageStyle;
  gptImageBackground: GptImageBackground;
  gptImageOutputFormat?: GptImageOutputFormat;
  banana3Feature?: Banana3Feature;
  parallelCount: ParallelCount;
  customSize?: string;
}

interface AgentChatWorkspaceProps {
  onActivityChange?: (activity: AgentActivity) => void;
  activeSessionId: string;
  space?: boolean;
  spaceModeSwitch?: ReactNode;
  wideMode?: boolean;
  disabled?: boolean;
  onConfigureApiKey?: () => void;
  onToggleSidebar?: () => void;
  galleryAccess?: 'loading' | 'allowed' | 'locked' | 'disabled';
  onUnlockGallery?: () => void;
  onConfigurePlugin?: () => void;
  onOpenEditor?: (binding: AgentWorkbenchBinding) => void;
}

function phaseLabel(phase: AgentPhase): string | null {
  switch (phase) {
    case 'loading': return t('agent.statusLoading');
    case 'describing': return t('agent.statusDescribing');
    case 'routing': return t('agent.workbench.routing');
    case 'streaming': return t('agent.statusStreaming');
    case 'generating': return t('agent.statusGenerating');
    default: return null;
  }
}

export function AgentChatWorkspace({
  onActivityChange,
  activeSessionId,
  space = false,
  spaceModeSwitch,
  wideMode = false,
  disabled = false,
  onConfigureApiKey,
  onToggleSidebar,
  galleryAccess = 'disabled',
  onUnlockGallery,
  onConfigurePlugin,
  onOpenEditor,
}: AgentChatWorkspaceProps) {
  useModelRegistrySync(); // 模型注册表更新时重渲染（MODEL_OPTIONS 就地替换，引用不变）
  const { t: tr, locale } = useI18n();
  const agent = useAgentChat(activeSessionId);
  const processing = agent.messageActionsDisabled && agent.phase !== 'proposal';
  const status = processing ? 'processing' : agent.error ? 'failed' : 'completed';
  useEffect(() => {
    onActivityChange?.({ id: activeSessionId, status });
  }, [activeSessionId, onActivityChange, status]);
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  const [uploading, setUploading] = useState(false);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [textAssetPickerOpen, setTextAssetPickerOpen] = useState(false);
  const [pendingTextAsset, setPendingTextAsset] = useState<TextAsset | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [promptDraft, setPromptDraft] = useState('');
  const hasEditorContent = !!promptDraft.trim();
  const missingReferences = resolvePromptReferences(promptDraft, buildAgentPromptReferences(agent.images, uploads)).missingIds.length > 0;
  const editorRef = useRef<AgentInputEditorHandle>(null);
  const [selectedSkillId, setSelectedSkillId] = useState<string>();
  const [engineeringOpen, setEngineeringOpen] = useState(false);
  const insertPrompt = (prompt: string) => {
    editorRef.current?.setText(prompt);

    editorRef.current?.focus();
  };
  const handleUseSkill = (skill: NovaSkill) => {
    insertPrompt(skill.promptTemplate);
    setSelectedSkillId(skill.id);
  };
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false);
  const [skipConfirmOpen, setSkipConfirmOpen] = useState(false);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);

  const [toasts, setToasts] = useState<ToastData[]>([]);
  const toastIdRef = useRef(0);
  const showToast = useCallback((message: string, type: ToastData['type']) => {
    const id = `agent-toast-${++toastIdRef.current}`;
    setToasts(prev => [...prev, { id, message, type }]);
  }, []);
  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const updateTask = useCallback((messageId: string, update: AgentWorkbenchUpdate) => {
    return updateAgentWorkbenchMessage(activeSessionId, messageId, update).catch(() => {
      showToast(tr('agent.workbench.saveFailed'), 'error');
    });
  }, [activeSessionId, showToast, tr]);

  // 确认弹窗状态：删除单条 / 撤回以下所有
  const [deleteConfirmMsgId, setDeleteConfirmMsgId] = useState<string | null>(null);
  const [rollbackConfirmMsgId, setRollbackConfirmMsgId] = useState<string | null>(null);
  const [retryConfirmMsgId, setRetryConfirmMsgId] = useState<string | null>(null);

  // 主动查询冷却：触发后短暂禁用按钮，避免重复查询
  const [onCooldown, setOnCooldown] = useState(false);
  useEffect(() => {
    if (!onCooldown) return;
    const timer = window.setTimeout(() => setOnCooldown(false), 5000);
    return () => window.clearTimeout(timer);
  }, [onCooldown]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const intentRecognition = agent.intentRecognition;

  // ===== 用户参数状态（持久化到 localStorage）=====
  const savedParams = loadJsonFromStorage<AgentParamsSettings>(AGENT_PARAMS_KEY);
  const initialUserModel = normalizeModel(savedParams.model || agent.imageModel);
  const initialUserOutputSizes = getValidOutputSizes(initialUserModel);
  const initialUserOutputSize: OutputSize = savedParams.outputSize && initialUserOutputSizes.includes(savedParams.outputSize)
    ? savedParams.outputSize
    : initialUserOutputSizes[0];
  const initialUserAspectRatios = getAspectRatioOptions(initialUserModel, initialUserOutputSize).map(option => option.value);
  const initialUserAspectRatio: AspectRatio = savedParams.aspectRatio && initialUserAspectRatios.includes(savedParams.aspectRatio)
    ? savedParams.aspectRatio
    : (initialUserAspectRatios[0] || '1:1');
  const initialUserTemperature = typeof savedParams.temperature === 'number' && savedParams.temperature >= 0 && savedParams.temperature <= 2
    ? savedParams.temperature
    : 1;
  const initialUserCustomSize = supportsCustomSize(initialUserModel) && initialUserOutputSize !== 'auto'
    ? normalizeCustomImageSize(savedParams.customSize, getCustomSizeMaxSide(initialUserModel))
    : undefined;

  const [userModel, setUserModel] = useState<ModelId>(initialUserModel);
  const [userOutputSize, setUserOutputSize] = useState<OutputSize>(initialUserOutputSize);
  const [userAspectRatio, setUserAspectRatio] = useState<AspectRatio>(initialUserAspectRatio);
  const [userTemperature, setUserTemperature] = useState<number>(initialUserTemperature);
  const [userAdvancedParams, setUserAdvancedParams] = useState<GptImageAdvancedParams>(() =>
    getGptImageAdvancedParamsForModel(initialUserModel, {
      quality: savedParams.gptImageQuality,
      style: savedParams.gptImageStyle,
      background: savedParams.gptImageBackground,
    })
  );
  const [userParallelCount, setUserParallelCount] = useState<ParallelCount>(
    PARALLEL_COUNT_VALUES.includes(savedParams.parallelCount as ParallelCount) ? savedParams.parallelCount as ParallelCount : 1
  );
  const [userCustomSize, setUserCustomSize] = useState<string | undefined>(initialUserCustomSize);
  const [userOutputFormat, setUserOutputFormat] = useState<'png' | 'svg'>(savedParams.gptImageOutputFormat === 'svg' ? 'svg' : 'png');
  const [userBanana3Feature, setUserBanana3Feature] = useState<Banana3Feature>(() => normalizeBanana3Feature(savedParams.banana3Feature));
  const [customSizeDialogOpen, setCustomSizeDialogOpen] = useState(false);

  const supportsTemperature = getSupportsTemperature(userModel);
  const supportsAdvancedParams = supportsGptImageAdvancedParams(userModel);
  const activeUserOutputFormat: 'png' | 'svg' = supportsNativeSvgOutput(userModel) && userOutputFormat === 'svg' ? 'svg' : 'png';
  const userBanana3Supported = supportsBanana3Features(userModel);
  const activeUserBanana3Feature: Banana3Feature = userBanana3Supported && activeUserOutputFormat !== 'svg'
    ? normalizeBanana3Feature(userBanana3Feature)
    : 'standard';
  const isUserBanana3Upscale = userBanana3Supported && activeUserBanana3Feature === 'upscale';
  const effectiveUserOutputSize: OutputSize = isUserBanana3Upscale ? normalizeBanana3UpscaleSize(userOutputSize) : userOutputSize;
  const userSizeOptions = isUserBanana3Upscale
    ? getSizeOptions(userModel).filter(option => option.value === '2K' || option.value === '4K' || option.value === '8K')
    : getSizeOptions(userModel);

  // 参数变化时自动持久化
  useEffect(() => {
    saveJsonToStorage(AGENT_PARAMS_KEY, {
      model: userModel,
      outputSize: userOutputSize,
      aspectRatio: userAspectRatio,
      temperature: userTemperature,
      gptImageQuality: userAdvancedParams.quality,
      gptImageStyle: userAdvancedParams.style,
      gptImageBackground: userAdvancedParams.background,
      gptImageOutputFormat: activeUserOutputFormat,
      banana3Feature: activeUserBanana3Feature,
      parallelCount: userParallelCount,
      customSize: userCustomSize,
    });
  }, [userModel, userOutputSize, userAspectRatio, userTemperature, userAdvancedParams, activeUserOutputFormat, activeUserBanana3Feature, userParallelCount, userCustomSize]);

  // Popover 开关状态（用于选择后自动关闭）
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [sizePopoverOpen, setSizePopoverOpen] = useState(false);
  const [aspectPopoverOpen, setAspectPopoverOpen] = useState(false);
  const [tempPopoverOpen, setTempPopoverOpen] = useState(false);
  const [parallelPopoverOpen, setParallelPopoverOpen] = useState(false);

  const applyUserModel = useCallback((candidateModel: string) => {
    const nextModel = normalizeModel(candidateModel);
    const validSizes = getValidOutputSizes(nextModel);
    const nextOutputSize = validSizes.includes(userOutputSize) ? userOutputSize : validSizes[0];
    const validRatios = getAspectRatioOptions(nextModel, nextOutputSize).map(option => option.value);
    const nextAspectRatio = validRatios.includes(userAspectRatio) ? userAspectRatio : (validRatios[0] || '1:1');
    const nextCustomSize = supportsCustomSize(nextModel) && nextOutputSize !== 'auto'
      ? normalizeCustomImageSize(userCustomSize, getCustomSizeMaxSide(nextModel))
      : undefined;

    setUserModel(nextModel);
    setUserOutputSize(nextOutputSize);
    setUserAspectRatio(nextAspectRatio as AspectRatio);
    setUserCustomSize(nextCustomSize);
    if (!supportsNativeSvgOutput(nextModel)) setUserOutputFormat('png');
    if (!supportsBanana3Features(nextModel)) setUserBanana3Feature('standard');
    setUserAdvancedParams(prev => getGptImageAdvancedParamsForModel(nextModel, prev));
  }, [userAspectRatio, userCustomSize, userOutputSize]);

  const imageMap = useMemo(() => new Map(agent.images.map(img => [img.imgId, img])), [agent.images]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (space && agent.messages.length === 0 && !agent.streamingText) return;
    const approve = el.querySelector('[data-agent-approve]') as HTMLElement | null;
    if (approve) {
      approve.scrollIntoView({ block: 'nearest' });
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [space, agent.messages, agent.streamingText, agent.proposal, agent.phase, agent.generationDraft]);

  const busy = agent.phase !== 'idle';
  const interactionDisabled = disabled || !agent.ready;
  const canSend = !missingReferences && agent.ready && !busy && !uploading && (hasEditorContent || uploads.length > 0);

  const addPreparedUpload = useCallback((prepared: Awaited<ReturnType<typeof prepareUploadImage>> & Pick<PendingUpload, 'source'>) => {
    const uploadId = prepared.id || generateUUID();
    setUploads(prev => prev.some(u => u.id === uploadId)
      ? prev
      : [...prev, {
          id: uploadId,
          name: prepared.name,
          preview: prepared.preview,
          dataUrl: prepared.dataUrl,
          mimeType: prepared.mimeType,
          badge: getOptimizationBadge(prepared.originalSize, prepared.processedSize, prepared.cacheHit),
          source: prepared.source,
        }]);
  }, []);

  const handleCheckNow = useCallback(async () => {
    if (agent.isSyncing || onCooldown) return;
    setOnCooldown(true);
    const result = await agent.checkNow();
    switch (result) {
      case 'completed':
        showToast(tr('agent.taskDoneFetching'), 'success');
        break;
      case 'processing':
        showToast(tr('agent.taskRunning'), 'info');
        break;
      case 'queued':
        showToast(tr('agent.taskQueued'), 'info');
        break;
      case 'failed':
        showToast(tr('agent.taskFailedRetry'), 'error');
        break;
      case 'error':
        showToast(tr('agent.pollFailedRetry'), 'error');
        break;
      default:
        break;
    }
  }, [agent, onCooldown, showToast, tr]);

  const handleImportAssets = useCallback(async (selectedAssets: ImageAsset[]) => {
    if (disabled || !agent.ready) return;
    if (selectedAssets.length === 0) return;
    setUploading(true);
    try {
      for (const asset of selectedAssets.slice(0, MAX_AGENT_ASSET_IMPORTS)) {
        const blob = await getAssetBlob(asset.id);
        if (!blob) continue;
        const file = new File([blob], asset.name, { type: asset.mimeType || blob.type || 'image/png' });
        const prepared = await prepareUploadImage(file);
        addPreparedUpload({ ...prepared, source: 'asset' });
      }
    } finally {
      setUploading(false);
    }
  }, [addPreparedUpload, agent.ready, disabled]);

  const applyTextAsset = useCallback((asset: TextAsset) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.setText(asset.content);
    editor.focus();

    setPendingTextAsset(null);
  }, []);

  const handleTextAssetConfirm = useCallback((asset: TextAsset) => {
    const currentText = editorRef.current?.getText() || '';
    if (currentText.trim() && currentText.trim() !== asset.content.trim()) {
      setPendingTextAsset(asset);
      return;
    }
    applyTextAsset(asset);
  }, [applyTextAsset]);

  const handleSavePromptAsset = useCallback(async () => {
    const text = editorRef.current?.getText() || '';
    if (!text.trim()) return;
    try {
      await addTextAsset({
        content: text,
        sourceKind: 'agent',
        sourceLabel: 'Agent',
      });
      showToast(tr('agent.promptSavedToast'), 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : tr('agent.promptSaveFailedToast'), 'error');
    }
  }, [showToast, tr]);

  const handleFiles = useCallback(async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    if (disabled || !agent.ready || busy || uploading) return;
    setUploading(true);
    try {
      for (const file of Array.from(fileList)) {
        if (file.type.startsWith('video/')) {
          if (!file.size || file.size > MAX_AGENT_VIDEO_SIZE) {
            showToast(locale === 'en' ? 'Select a video file up to 100 MB.' : '请选择不超过 100 MB 的视频文件。', 'error');
            continue;
          }
          setUploads(prev => prev.some(upload => upload.kind === 'video' && upload.file.name === file.name && upload.file.size === file.size && upload.file.lastModified === file.lastModified)
            ? prev
            : [...prev, { id: generateUUID(), kind: 'video', name: file.name, preview: '', dataUrl: '', mimeType: file.type, file }]);
          continue;
        }
        if (!file.type.startsWith('image/')) continue;
        if (file.size > MAX_UPLOAD_SIZE_BYTES) continue;
        const prepared = await prepareUploadImage(file);
        const uploadId = prepared.id || generateUUID();
        setUploads(prev => prev.some(u => u.id === uploadId)
          ? prev
          : [...prev, {
              id: uploadId,
              name: prepared.name,
              preview: prepared.preview,
              dataUrl: prepared.dataUrl,
              mimeType: prepared.mimeType,
              badge: getOptimizationBadge(prepared.originalSize, prepared.processedSize, prepared.cacheHit),
            }]);
      }
    } finally {
      setUploading(false);
    }
  }, [agent.ready, busy, disabled, locale, showToast, uploading]);

  // Ctrl+V 粘贴图片
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (busy || uploading) return;
      const target = e.target as HTMLElement;
      if (!containerRef.current?.contains(target)) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/') || item.type.startsWith('video/')) {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void handleFiles(files);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [busy, uploading, handleFiles]);

  const dispatchSend = useCallback((text: string, currentUploads: PendingUpload[], imageRefs: string[]) => {
    void agent.sendMessage(text, currentUploads, imageRefs).then(messageId => {
      if (messageId) setOpenTaskId(messageId);
    });
  }, [agent]);

  const handleSend = useCallback(() => {
    if (interactionDisabled || !canSend) return;
    const editor = editorRef.current;
    if (!editor) return;
    const text = editor.getText();
    const imageRefs = editor.getImageReferences();
    const currentUploads = uploads;
    editor.clear();

    setSelectedSkillId(undefined);
    setUploads([]);
    dispatchSend(text, currentUploads, imageRefs);
  }, [canSend, dispatchSend, interactionDisabled, uploads]);

  // 提示词优化
  const [optimizeOpen, setOptimizeOpen] = useState(false);
  const [optimizeOriginalPrompt, setOptimizeOriginalPrompt] = useState('');
  const [optimizedText, setOptimizedText] = useState('');
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);
  const optimizeHandleRef = useRef<StreamPromptOptimizeHandle | null>(null);

  const handleOptimize = () => {
    const textModel = requireDefaultConfiguredTextModel('promptOptimize');
    const editor = editorRef.current;
    if (!editor || missingReferences) return;

    const text = editor.getText();
    if (!text.trim()) return;

    // 构建上下文参考：取最近 5 条有效对话，附图片描述
    const imageMap = new Map(agent.images.map(img => [img.imgId, img]));
    const recentMessages = agent.messages
      .filter(m => m.role === 'user' || m.role === 'assistant')
      .slice(-5);

    let context = '';
    if (recentMessages.length > 0) {
      const lines: string[] = [tr('agent.contextHeader')];
      for (const msg of recentMessages) {
        const roleLabel = msg.role === 'user' ? tr('agent.roleUser') : tr('agent.roleAssistant');
        let line = `${roleLabel}: ${msg.text}`;
        if (msg.imageIds && msg.imageIds.length > 0) {
          const descs: string[] = [];
          for (const imgId of msg.imageIds) {
            const img = imageMap.get(imgId);
            if (img?.description) {
              descs.push(img.description);
            }
          }
          if (descs.length > 0) {
            line += `\n  ${tr('agent.linkedImageDesc', { descs: descs.join(locale === 'zh-CN' ? '；' : '; ') })}`;
          }
        }
        lines.push(line);
      }
      context = lines.join('\n');
    }

    optimizeHandleRef.current?.abort();
    setOptimizeOriginalPrompt(text);
    setOptimizedText('');
    setOptimizeError(null);
    setOptimizing(true);
    setOptimizeOpen(true);

    const handle = streamPromptOptimize(
      { apiKey: textModel.apiKey, model: textModel.id, mode: 'agent', prompt: text, context: context || undefined },
      {
        onDelta(token) { setOptimizedText(prev => prev + token); },
        onDone() { setOptimizing(false); },
        onError(err) { setOptimizeError(err.message); setOptimizing(false); },
      },
      textModel.baseUrl,
    );
    optimizeHandleRef.current = handle;
  };

  const handleClearDraft = useCallback(() => {
    const editor = editorRef.current;
    if (editor) {
      editor.clear();

    }
    setUploads([]);
    setSelectedSkillId(undefined);
  }, []);

  const handleOptimizeCancel = useCallback(() => {
    optimizeHandleRef.current?.abort();
    optimizeHandleRef.current = null;
    setOptimizing(false);
    setOptimizedText('');
    setOptimizeError(null);
  }, []);

  const handleOptimizeAccept = useCallback(() => {
    const editor = editorRef.current;
    if (editor && optimizedText) {
      editor.setText(optimizedText);

    }
    optimizeHandleRef.current = null;
    setOptimizedText('');
    setOptimizeError(null);
  }, [optimizedText]);

  const phaseHint = agent.phase === 'describing-video'
    ? (locale === 'en' ? 'Analyzing video frames…' : '正在理解视频画面…')
    : phaseLabel(agent.phase);
  const videoAttachments = (
    <AgentVideoAttachments
      space={space}
      uploads={uploads}
      onAddFiles={files => void handleFiles(files)}
      onRemove={id => setUploads(prev => prev.filter(upload => upload.id !== id))}
      disabled={busy || uploading || interactionDisabled}
    />
  );
  const imageUploads = uploads.filter(upload => upload.kind !== 'video');

  // 生成计时器
  const [elapsedNow, setElapsedNow] = useState(() => Date.now());
  const activeGenerationStartedAt = agent.generationDraft?.startedAt ?? agent.generatingStartedAt;
  useEffect(() => {
    if (!activeGenerationStartedAt || !['generating', 'loading', 'describing'].includes(agent.phase)) return;

    const id = window.setInterval(() => setElapsedNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [agent.phase, activeGenerationStartedAt]);

  const elapsedSeconds = activeGenerationStartedAt && ['generating', 'loading', 'describing'].includes(agent.phase)
    ? Math.max(0, Math.floor((elapsedNow - activeGenerationStartedAt) / 1000))
    : 0;

  const lastMessageRole = agent.messages[agent.messages.length - 1]?.role;
  const latestMessage = agent.messages.at(-1);
  const latestDrawing = agent.messages.findLast(message => message.drawArtifact);
  const hasContextToClear = agent.messages.some(m => m.role !== 'context-divider')
    && lastMessageRole !== 'context-divider';
  const canClearContext = !agent.messageActionsDisabled && hasContextToClear;

  // 右上角「系统与上下文」预览：系统指令全文 + 当前上下文统计 + 最近消息
  const [contextView, setContextView] = useState<'current' | 'request'>('current');
  const [contextOpen, setContextOpen] = useState(false);
  const isEmpty = agent.messages.length === 0 && !agent.streamingText && !agent.streamingReasoning;
  const systemContext = contextOpen || (space && engineeringOpen) ? (() => {
    const modelCatalog = getCompleteImageModels(loadRegistry()).map(m => ({ id: m.id, name: m.name, maxOutputSize: m.maxOutputSize }));
    const active = prepareChatContext(agent.messages, agent.images);
    const catalog = active.catalog.map(img => ({ imgId: img.imgId, description: img.description, productKey: img.productKey, productName: img.productName }));
    const instructions = buildAgentSystemInstructions(catalog, modelCatalog, agent.cdpEnabled);
    const fitted = fitAgentHistoryToBudget(active.history, Math.max(0, AGENT_CONTEXT_TARGET_TOKENS - estimateAgentTokens(instructions)));
    return { instructions, tokens: fitted.estimatedTokens + estimateAgentTokens(instructions), messages: fitted.history, images: catalog.length };
  })() : null;

  const Actions = space ? ComposerSettings : Fragment;
  const reasoningControl = (
    <AgentReasoningControl
      effectiveModel={agent.effectiveTextModel}
      effort={agent.reasoningEffort}
      onEffortChange={agent.setReasoningEffort}
      disabled={busy || interactionDisabled}
    />
  );
  const textModelControls = (
    <AgentTextModelControls
      models={agent.textModels}
      modelId={agent.textModelId}
      effectiveModel={agent.effectiveTextModel}
      onModelChange={agent.setTextModelId}
      disabled={busy || interactionDisabled}
      onConfigure={onConfigureApiKey}
    />
  );

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative flex h-full min-w-0 flex-1 min-h-[400px] flex-col rounded-2xl border border-border bg-card/60 overflow-hidden',
        wideMode && 'h-full min-h-0 w-full',
        space && 'min-h-0 rounded-none border-0 bg-transparent',
        space && isEmpty && 'agent-nova-home overflow-x-hidden overflow-y-auto'
      )}
      onDragOver={e => { e.preventDefault(); setIsDragOver(true); }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={e => {
        e.preventDefault();
        setIsDragOver(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      {(!space || !isEmpty) && <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border px-4 py-2.5', space && 'shrink-0 border-border/50 py-1.5')}>
        <div className="flex shrink-0 items-center gap-2 text-sm font-medium">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="md:hidden flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-background/80 text-muted-foreground hover:bg-muted hover:text-foreground active:scale-95 transition-all -ml-1 mr-0.5"
              aria-label={tr('agent.openSessionsAria')}
              title={tr('agent.switchSessionTitle')}
            >
              <PanelLeft className="h-4 w-4 text-primary" />
            </button>
          )}
          {!space && <><Bot className="h-4 w-4 text-primary" />Agent</>}
        </div>
        {space ? <div className="mx-auto flex min-w-0 justify-center">{spaceModeSwitch}</div> : (
          <div className="flex min-w-0 items-center gap-1.5">{textModelControls}{reasoningControl}</div>
        )}
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
          <Popover open={contextOpen} onOpenChange={setContextOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                className="gap-1 text-muted-foreground"
                title={tr('agent.systemContextTitle')}
              >
                <ScrollText className="h-3.5 w-3.5" />
                {tr('agent.systemContextBtn')}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[min(36rem,calc(100vw-2rem))] p-0">
              {systemContext && <div className="max-h-[60vh] overflow-y-auto p-3 space-y-3">
                <p className="text-sm font-medium">{tr('agent.systemContextTitle')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant={contextView === 'current' ? 'default' : 'outline'} onClick={() => setContextView('current')}>{tr('agent.systemContextCurrent')}</Button>
                  <Button size="sm" variant={contextView === 'request' ? 'default' : 'outline'} onClick={() => setContextView('request')}>{tr('agent.systemContextRequest')}</Button>
                  <Button size="sm" variant="ghost" className="ml-auto" disabled={contextView === 'request' && !agent.lastRequest} onClick={() => {
                    const text = contextView === 'request' ? agent.lastRequest?.body : [systemContext.instructions, ...systemContext.messages.map(message => `${message.role}: ${message.text}`)].join('\n\n');
                    if (text) void navigator.clipboard.writeText(text).catch(() => {});
                  }}>{tr('common.copy')}</Button>
                </div>
                {contextView === 'current' ? <>
                  <p className="text-xs text-muted-foreground">{tr('agent.systemContextStats', { count: systemContext.messages.length, images: systemContext.images, tokens: systemContext.tokens })}</p>
                  <p className="text-xs font-medium">{tr('agent.systemContextPrompt')}</p>
                  <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-2 text-xs">{systemContext.instructions}</pre>
                  <p className="text-xs font-medium">{tr('agent.systemContextRecent')}</p>
                  {systemContext.messages.length === 0 && <p className="text-xs text-muted-foreground">{tr('agent.systemContextEmpty')}</p>}
                  {systemContext.messages.map(message => <div key={message.id} className="rounded-lg border p-2 text-xs">
                    <p className="mb-1 font-medium">{message.role === 'user' ? tr('agent.roleUser') : tr('agent.roleAssistant')}</p>
                    <p className="whitespace-pre-wrap break-words">{message.text}</p>
                  </div>)}
                </> : agent.lastRequest ? <>
                  <p className="break-words text-xs text-muted-foreground">{agent.lastRequest.model} · {agent.lastRequest.protocol} · ~{agent.lastRequest.tokens} tokens</p>
                  <p className="text-xs font-medium">{tr('agent.systemContextPrompt')}</p>
                  <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-2 text-xs">{agent.lastRequest.instructions}</pre>
                  <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-2 text-xs">{agent.lastRequest.body}</pre>
                </> : <p className="text-xs text-muted-foreground">{tr('agent.systemContextNoRequest')}</p>}
              </div>}
            </PopoverContent>
          </Popover>

          <Button
            variant="ghost"
            size="xs"
            className="gap-1 text-muted-foreground"
            onClick={() => agent.clearContext()}
            disabled={!canClearContext}
            title={tr('agent.clearContextTitle')}
          >
            <Eraser className="h-3.5 w-3.5" />
            {tr('agent.clearContextBtn')}
          </Button>
          <AgentImageGallery
            images={agent.images}
            sessionId={activeSessionId}
            onRedescribe={agent.redescribeImage}
          />
          <Button
            variant="ghost"
            size="xs"
            className="gap-1 text-muted-foreground"
            onClick={() => setClearDialogOpen(true)}
            disabled={agent.messages.length === 0 && agent.images.length === 0}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {tr('agent.resetSessionBtn')}
          </Button>
        </div>
      </div>}

      <div className={space && isEmpty ? 'nova-hero nova-page-enter shrink-0' : 'contents'}>
      <div
        ref={scrollRef}
        className={cn(
          'min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-4 py-4',
          space && (isEmpty ? 'flex w-full flex-none flex-col items-center gap-6 space-y-0 overflow-visible p-0' : 'agent-nova-messages min-h-0')
        )}
      >
        {space && isEmpty && <>
          <div className="nova-creation-guide">
            <h1 className="studio-greeting">{locale === 'en' ? 'What will you create today?' : '今天想要创作什么？'}</h1>
            <p className="max-w-xl text-center text-sm text-muted-foreground">{locale === 'en' ? 'Create with Agent, images or video.' : '描述你的想法，Agent、图片、视频都在这里切换。'}</p>
          </div>
          {spaceModeSwitch}
        </>}
        {!space && isEmpty && (
          <div className="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center gap-4 py-6 text-center">
            <div className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary"><Sparkles className="size-6" /></div>
            <div className="space-y-1.5">
              <p className="text-lg font-semibold tracking-tight">{tr('agent.emptyGreeting1')}</p>
              <p className="text-sm text-muted-foreground">{tr('agent.emptyGreeting2')}</p>
            </div>
            <div className="grid w-full grid-cols-1 gap-2 text-left sm:grid-cols-2">
              {(['draw', 'gif', 'reverse', 'search'] as const).map(example => (
                <button key={example} type="button" disabled={busy || interactionDisabled} onClick={() => { editorRef.current?.setText(tr(`agent.examples.${example}`)); editorRef.current?.focus(); }} className="rounded-xl border border-border bg-card px-3 py-3 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:bg-muted/50 hover:text-foreground disabled:opacity-50">
                  {tr(`agent.examples.${example}`)}
                </button>
              ))}
            </div>
            {!agent.hasApiKey && onConfigureApiKey && <Button variant="outline" size="sm" onClick={onConfigureApiKey}>{tr('agent.workbench.configureModels')}</Button>}
          </div>
        )}

        {agent.messages.map(message => (
          <div key={message.id} className="space-y-2">
          <MemoizedAgentMessageBubble
            message={message}
            imageMap={imageMap}
            sessionId={activeSessionId}
            onWithdraw={agent.withdrawTurn}
            messageActionsDisabled={agent.messageActionsDisabled}
            onReedit={agent.reeditProposal}
            reeditDisabled={agent.phase !== 'idle'}
            onCopy={() => {
              navigator.clipboard.writeText(message.text).catch(() => {});
              showToast(tr('agent.copiedClipboard'), 'success');
            }}
            onDelete={agent.messageActionsDisabled ? undefined : () => setDeleteConfirmMsgId(message.id)}
            onRollback={agent.messageActionsDisabled ? undefined : () => setRollbackConfirmMsgId(message.id)}
            onRetry={
              message.id === agent.retryableMessageId && agent.phase === 'idle' && !agent.messageActionsDisabled
                ? () => setRetryConfirmMsgId(message.id)
                : undefined
            }
            onRedescribe={agent.redescribeImage}
          />
          {message.drawArtifact && (
            <div className="ml-9 max-w-2xl overflow-hidden rounded-xl border border-border bg-card sm:ml-10">
              <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
                <span className="flex items-center gap-1.5 text-xs font-medium"><Sparkles className="h-3.5 w-3.5 text-primary" />{tr('agent.drawCardTitle')}</span>
                {!busy && message.drawArtifact === agent.drawArtifact && <Button variant="ghost" size="icon-sm" onClick={agent.clearDrawArtifact} aria-label={tr('agent.drawCardClear')} title={tr('agent.drawCardClear')}><X className="size-3.5" /></Button>}
              </div>
              <DrawPreviewPanel artifact={message.drawArtifact} liveSvg={agent.drawActive && message.id === latestDrawing?.id ? agent.liveSvg : undefined} livePixel={agent.drawActive && message.id === latestDrawing?.id ? agent.livePixel : undefined} className="rounded-none border-0" />
            </div>
          )}
          {message.drawAsk && message.id === latestMessage?.id && (
            <div className="ml-9 max-w-2xl space-y-2 rounded-xl border border-border bg-muted/30 p-3 sm:ml-10">
              {message.drawAsk.question !== message.text && <p className="text-sm font-medium">{message.drawAsk.question}</p>}
              {!!message.drawAsk.options.length && <div className="flex flex-wrap gap-2">{message.drawAsk.options.map(option => (
                <Button variant="outline" size="sm" key={option} disabled={busy} onClick={() => {
                  const artifact = agent.drawArtifact;
                  if (artifact) void agent.sendMessage(option, [], [], { draw: { mode: artifact.mode, motion: artifact.motion } });
                  else dispatchSend(option, [], []);
                }}>{option}</Button>
              ))}</div>}
              <p className="text-xs text-muted-foreground">{tr('agent.workbench.replyHint')}</p>
            </div>
          )}
          {message.workbench && <AgentWorkbenchCard task={message.workbench} onOpen={() => setOpenTaskId(message.id)} onCancel={() => updateTask(message.id, { status: 'cancelled' })} />}
          </div>
        ))}

        {agent.drawActive && agent.drawArtifact && latestDrawing?.drawArtifact !== agent.drawArtifact && (
          <DrawPreviewPanel artifact={agent.drawArtifact} liveSvg={agent.liveSvg} livePixel={agent.livePixel} className="ml-9 max-w-2xl sm:ml-10" />
        )}

        {(agent.phase === 'streaming' || agent.streamingText || agent.streamingReasoning) && (
          <div className="flex gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Bot className="h-4 w-4" />
            </div>
            <div className="flex max-w-[80%] flex-col gap-2">
              {(agent.streamingReasoning || (agent.phase === 'streaming' && !agent.streamingText)) && (
                <div className="rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  <div className="mb-1 flex items-center gap-1.5 font-medium">
                    <Brain className="h-3.5 w-3.5" />
                    {tr('agent.thinking')}
                  </div>
                  <div className="leading-relaxed opacity-90">
                    {agent.streamingReasoning
                      ? <div dangerouslySetInnerHTML={{ __html: renderReasoning(agent.streamingReasoning) }} />
                      : tr('agent.connectingModel')}
                  </div>
                </div>
              )}
              {agent.streamingText && (
                <div
                  className="md-streaming rounded-2xl rounded-tl-sm bg-muted px-3.5 py-2.5 text-sm"
                  onClick={(e) => {
                    if (!handleMarkdownCodeCopyButtonClick(e.target)) return;
                    e.preventDefault();
                  }}
                >
                  <div dangerouslySetInnerHTML={{ __html: renderMarkdown(agent.streamingText) }} />
                  <span className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 animate-pulse bg-primary/70" />
                </div>
              )}
            </div>
          </div>
        )}

        {agent.proposal && agent.phase === 'proposal' && (
          <AgentProposalCard
            // key 必须随提案变化：队列推进（取消当前提案切到下一个商品）时 phase 不变、
            // 组件实例被复用，不带 key 会把上一个商品的选中图/参数残留到下一个商品上
            key={`${agent.proposal.productKey || 'no-product'}|${agent.proposal.prompt.slice(0, 40)}`}
            proposal={agent.proposal}
            images={agent.images}
            imageModel={intentRecognition ? agent.imageModel : userModel}
            hideControls={!intentRecognition}
            failed={Boolean(agent.error)}
            externalOutputFormat={!intentRecognition ? activeUserOutputFormat : undefined}
            externalBanana3Feature={!intentRecognition ? activeUserBanana3Feature : undefined}
            onModelChange={agent.setImageModel}
            onApprove={(prompt, ids, _model, _params) => {
              if (intentRecognition) {
                void agent.approveProposal(prompt, ids, _model, _params);
              } else {
                const layout = sanitizeLayoutForModel(userModel, effectiveUserOutputSize, userAspectRatio);
                void agent.approveProposal(prompt, ids, userModel, {
                  outputSize: isUserBanana3Upscale ? normalizeBanana3UpscaleSize(layout.outputSize) : layout.outputSize,
                  customSize: isUserBanana3Upscale ? undefined : userCustomSize,
                  aspectRatio: layout.aspectRatio,
                  temperature: userTemperature,
                  gptImageQuality: userAdvancedParams.quality,
                  gptImageStyle: userAdvancedParams.style,
                  gptImageBackground: userAdvancedParams.background,
                  gptImageOutputFormat: activeUserOutputFormat,
                  banana3Feature: activeUserBanana3Feature,
                  parallelCount: userParallelCount,
                });
              }
            }}
            onCancel={agent.cancelProposal}
          />
        )}

        {agent.generationDraft && agent.phase !== 'proposal' && (
          <div className="flex gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Bot className="h-4 w-4" />
            </div>
            <div className="flex max-w-[80%] flex-col gap-2">
              <AgentGenerationProgress
                analysis={agent.generationDraft.analysis}
                reasoning={agent.generationDraft.reasoning}
                prompt={agent.generationDraft.prompt}
                parallelCount={agent.generationDraft.parallelCount}
                phase={agent.phase}
                elapsedSeconds={elapsedSeconds}
                taskId={agent.generationDraft.taskId || agent.generatingTaskId || undefined}
                isSyncing={agent.isSyncing}
                checkNowDisabled={agent.isSyncing || onCooldown}
                checkNowLabel={onCooldown ? tr('agent.checkNowWait') : tr('agent.checkNowBtn')}
                onCheckNow={() => void handleCheckNow()}
                onSkipDescribing={() => agent.skipDescribing()}
              />
            </div>
          </div>
        )}

        {phaseHint && agent.phase !== 'proposal' && !agent.generationDraft && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {phaseHint}
            {(agent.phase === 'describing' || agent.phase === 'describing-video') && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSkipConfirmOpen(true)}
                className="h-6 gap-1 px-2 text-xs"
                title={agent.phase === 'describing-video' ? (locale === 'en' ? 'Skip video analysis' : '跳过视频理解') : tr('agent.skipDescribeTitle')}
              >
                <X className="h-3 w-3" />
                {agent.phase === 'describing-video' ? (locale === 'en' ? 'Skip analysis' : '跳过理解') : tr('agent.skipDescribeBtn')}
              </Button>
            )}
            {agent.phase === 'generating' && (
              <span className="tabular-nums">{tr('agent.elapsedSeconds', { seconds: elapsedSeconds })}</span>
            )}
            {agent.phase === 'generating' && agent.generatingTaskId && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleCheckNow()}
                disabled={agent.isSyncing || onCooldown}
                className="h-6 gap-1 px-2 text-xs"
                title={onCooldown ? tr('agent.pollWaitTitle') : tr('agent.pollNowTitle')}
              >
                {agent.isSyncing
                  ? <Loader2 className="h-3 w-3 animate-spin" />
                  : <RefreshCw className="h-3 w-3" />}
                {onCooldown ? tr('agent.checkNowWait') : tr('agent.checkNowBtn')}
              </Button>
            )}
          </div>
        )}
      </div>

      {agent.error && (
        <div role="alert" className={cn('mx-4 mb-2 flex items-center justify-between gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs text-destructive', space && 'mx-auto w-[calc(100%_-_2rem)] max-w-[960px]')}>
          <span>{agent.error}</span>
          <button type="button" onClick={agent.dismissError} className="opacity-70 hover:opacity-100" aria-label={tr('common.close')}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className={cn(space ? (isEmpty ? 'flex w-full max-w-[960px] shrink-0 justify-center' : 'agent-nova-dock shrink-0') : 'border-t border-border p-3 pt-2')}>
        <div className={cn(space ? 'nova-composer studio-composer nova-blur-in agent-nova-composer w-full max-w-[960px]' : 'contents', space && isDragOver && 'ring-2 ring-primary/30')}>
        {space && <div className="nova-composer-attachments">
          <ComposerReferences count={uploads.length} previews={<div className="flex flex-wrap gap-2">
            <AttachmentChips
              files={imageUploads}
              onRemove={id => setUploads(prev => prev.filter(u => u.id !== id))}
              sourceKind="agent"
              sourceLabel={tr('agent.agentUploadSource')}
            />
            <AgentVideoAttachments space previewsOnly uploads={uploads} onAddFiles={files => void handleFiles(files)}
              onRemove={id => setUploads(prev => prev.filter(upload => upload.id !== id))} disabled={busy || uploading || interactionDisabled} />
          </div>}>
          <ReferenceImagePicker
            disabled={busy || uploading || interactionDisabled}
            onUpload={() => fileInputRef.current?.click()}
            onOpenLibrary={() => setAssetPickerOpen(true)}
          >
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
            <span>{locale === 'en' ? 'Reference image' : '参考图片'}</span>
            {imageUploads.length > 0 && <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary">{imageUploads.length}</span>}
          </ReferenceImagePicker>
          {videoAttachments}
          </ComposerReferences>
          {!agent.hasApiKey && onConfigureApiKey && <Button variant="outline" size="sm" onClick={onConfigureApiKey}>{tr('agent.workbench.configureModels')}</Button>}
        </div>}
        {!space && imageUploads.length > 0 && <div className="mb-2">
            <AttachmentChips
              files={imageUploads}
              onRemove={id => setUploads(prev => prev.filter(u => u.id !== id))}
              sourceKind="agent"
              sourceLabel={tr('agent.agentUploadSource')}
            />
        </div>}
        <div className={cn(
          space ? 'nova-composer-text' : 'flex items-center gap-2 rounded-xl border bg-background px-2 py-1.5 transition-colors',
          !space && (isDragOver ? 'border-primary ring-2 ring-primary/20' : 'border-input')
        )}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={e => { void handleFiles(e.target.files); e.target.value = ''; }}
          />
          <AgentInputEditor
            ref={editorRef}
            images={agent.images}
            disabled={interactionDisabled}
            placeholder={disabled ? tr('missingApiKey.title') : space ? (locale === 'en' ? 'Describe an idea or attach media…' : '描述创作需求，或添加参考素材…') : tr('agent.inputPlaceholder')}
            value={promptDraft}
            onChange={setPromptDraft}
            onSubmit={handleSend}
            uploads={uploads}
          />
          {agent.phase === 'routing' || agent.phase === 'streaming' || agent.phase === 'generating' || agent.phase === 'describing-video' ? (!space && (
            <Button
              variant="outline"
              size="icon-sm"
              className="shrink-0"
              onClick={() => setStopConfirmOpen(true)}
              title={tr('agent.stopBtn')}
            >
              <Square className="h-3.5 w-3.5" />
            </Button>
          )) : (
            <div className={space ? 'flex shrink-0 items-center gap-0.5 pt-0.5' : 'contents'}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                onClick={handleOptimize}
                disabled={!hasEditorContent || missingReferences || interactionDisabled || busy}
                title={tr('imageGen.optimizePromptTitle')}
              >
                <Sparkles className="h-4 w-4" />
              </Button>
              {(!space || hasEditorContent || uploads.length > 0) && <Button
                variant={space ? 'ghost' : 'outline'}
                size="icon-sm"
                className="shrink-0"
                onClick={handleClearDraft}
                disabled={!hasEditorContent && uploads.length === 0 || interactionDisabled}
                title={tr('agent.clearInputTitle')}
              >
                <X className="h-4 w-4" />
              </Button>}
              {!space && <Button
                size="icon-sm"
                className="shrink-0"
                onClick={handleSend}
                disabled={!canSend || interactionDisabled}
                title={tr('agent.sendTitle')}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>}
            </div>
          )}
        </div>

        {/* 第二行：上传、联网、意图识别 + 参数控件 */}
        {missingReferences && <p role="alert" className="px-4 pb-1 text-xs text-destructive">
          {locale === 'en' ? 'Remove or replace the missing references.' : '请删除或重新选择已移除的素材引用'}
        </p>}
        <div className={space ? 'nova-composer-toolbar studio-pill-controls' : 'mt-2 flex flex-wrap items-center gap-1.5'}>
          {space && textModelControls}
          {/* 上传图片 */}
          {!space && <><Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-1.5 text-muted-foreground"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy || uploading || interactionDisabled}
            title={tr('agent.uploadImage')}
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />}
            <span className="text-xs">{tr('agent.uploadImage')}</span>
          </Button>
          {videoAttachments}
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-1.5 text-muted-foreground"
            onClick={() => setAssetPickerOpen(true)}
            disabled={busy || uploading || interactionDisabled}
            title={tr('agent.importImageAsset')}
          >
            <ImagePlus className="h-4 w-4" />
            <span className="text-xs">{tr('agent.imageAssetsBtn')}</span>
          </Button></>}
          <Actions>
          <div className={space ? 'studio-settings-grid' : 'contents'}>
            {space && reasoningControl}
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-1.5 text-muted-foreground"
            onClick={() => setTextAssetPickerOpen(true)}
            disabled={busy || interactionDisabled}
            title={tr('agent.importPromptAsset')}
            aria-label={tr('agent.importPromptAsset')}
          >
            <FileText className="h-4 w-4" />
            <span className={cn('text-xs', space && 'hidden md:inline')}>{tr('agent.promptAssetsBtn')}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-1.5 text-muted-foreground"
            onClick={() => void handleSavePromptAsset()}
            disabled={!hasEditorContent || missingReferences || busy || interactionDisabled}
            title={tr('agent.savePromptAsset')}
            aria-label={tr('agent.savePromptAsset')}
          >
            <Save className="h-4 w-4" />
            <span className={cn('text-xs', space && 'hidden md:inline')}>{tr('agent.savePromptBtn')}</span>
          </Button>

          {agent.agentSupportsWebSearch && (
            <Button
              variant={agent.webSearchEnabled ? 'default' : 'ghost'}
              size="sm"
              className={cn(
                'shrink-0 gap-1.5',
                space && 'agent-web-search',
                agent.webSearchEnabled
                  ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                  : 'text-muted-foreground'
              )}
              onClick={() => agent.toggleWebSearch()}
              disabled={busy || interactionDisabled}
              title={agent.webSearchEnabled ? tr('agent.webSearchOnTitle') : tr('agent.webSearchOffTitle')}
              aria-label={tr('agent.webSearchBtn')}
              aria-pressed={agent.webSearchEnabled}
            >
              <Globe className="h-4 w-4" />
              <span className={cn('text-xs', space && 'hidden md:inline')}>{tr('agent.webSearchBtn')}</span>
            </Button>
          )}

          <Button
            variant={agent.cdpEnabled ? 'default' : 'ghost'}
            size="sm"
            className={cn(
              'shrink-0 gap-1.5',
              agent.cdpEnabled
                ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                : 'text-muted-foreground',
              space && agent.cdpEnabled && '!text-primary !bg-primary/10'
            )}
            onClick={() => agent.toggleCdp()}
            disabled={busy || interactionDisabled}
            title={agent.cdpEnabled ? tr('agent.cdpOnTitle') : tr('agent.cdpOffTitle')}
            aria-label={tr('agent.cdpBtn')}
            aria-pressed={agent.cdpEnabled}
          >
            <Chrome className="h-4 w-4" />
            <span className={cn('text-xs', space && 'hidden md:inline')}>{tr('agent.cdpBtn')}</span>
          </Button>

          {/* 意图识别开关 */}
          <Button
            variant="outline"
            size="xs"
            className={cn(
              'gap-1',
              intentRecognition
                ? 'border-primary/50 bg-primary/5 text-primary'
                : 'border-destructive/30 bg-destructive/5 text-destructive'
            )}
            onClick={() => agent.toggleIntentRecognition()}
            disabled={busy || interactionDisabled}
            title={intentRecognition ? tr('agent.intentOnTitle') : tr('agent.intentOffTitle')}
            aria-label={tr('agent.intentBtn')}
            aria-pressed={intentRecognition}
          >
            <Brain className="h-3 w-3" />
            <span className={cn(space && 'hidden md:inline')}>{tr('agent.intentBtn')}</span>
            <span className={cn(
              'ml-0.5 rounded-full px-1 text-[10px] font-medium',
              intentRecognition ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive'
            )}>
              {intentRecognition ? 'ON' : 'OFF'}
            </span>
          </Button>

          {/* 参数控件：意图识别关闭时显示 */}
          {!intentRecognition && (
            <>
              <span className="h-5 w-px bg-border/60" />

              {/* 模型选择 */}
              <Popover open={modelPopoverOpen} onOpenChange={setModelPopoverOpen}>
                <PopoverTrigger
                  className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'max-w-full min-w-0 gap-1')}
                  title={MODEL_OPTIONS.find(o => o.value === userModel)?.label || userModel}
                >
                  <ImagePlus className="h-3 w-3 shrink-0" />
                  <span className="min-w-0 truncate text-[11px]">
                    {MODEL_OPTIONS.find(o => o.value === userModel)?.label || userModel}
                  </span>
                </PopoverTrigger>
                <PopoverContent className="max-h-72 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto p-1" align="start">
                  {MODEL_OPTIONS.map(option => (
                    <button
                      key={option.value}
                      type="button"
                      title={option.label}
                      onClick={() => {
                        applyUserModel(option.value);
                        setModelPopoverOpen(false);
                      }}
                      className={cn(
                        'w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted',
                        userModel === option.value && 'bg-muted font-medium'
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </PopoverContent>
              </Popover>

              {/* 清晰度 */}
              <Popover open={sizePopoverOpen} onOpenChange={setSizePopoverOpen}>
                <PopoverTrigger
                  className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'gap-1')}
                >
                  <Sparkles className="h-3 w-3" />
                  <span className="text-[11px]">{(!isUserBanana3Upscale && userCustomSize) || (effectiveUserOutputSize === '512' ? '0.5K' : effectiveUserOutputSize)}</span>
                </PopoverTrigger>
                <PopoverContent className="w-36 p-1" align="start">
                  {userSizeOptions.map(option => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        const nextSize = option.value;
                        const ratios = getAspectRatioOptions(userModel, nextSize).map(a => a.value);
                        const nextRatio = ratios.includes(userAspectRatio) ? userAspectRatio : (ratios[0] || '1:1');
                        setUserOutputSize(nextSize);
                        if (nextRatio !== userAspectRatio) setUserAspectRatio(nextRatio as AspectRatio);
                        setUserCustomSize(undefined);
                        setSizePopoverOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-sm hover:bg-muted',
                        option.value === effectiveUserOutputSize && !userCustomSize && 'bg-muted font-medium'
                      )}
                    >
                      {option.label}
                      {option.value === effectiveUserOutputSize && !userCustomSize && <Check className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                  {supportsCustomSize(userModel) && !isUserBanana3Upscale && (
                    <button
                      type="button"
                      onClick={() => { setSizePopoverOpen(false); setCustomSizeDialogOpen(true); }}
                      className={cn(
                        'mt-1 flex w-full items-center gap-1.5 rounded-md border-t px-2.5 py-1.5 text-sm hover:bg-muted',
                        userCustomSize && 'bg-muted font-medium'
                      )}
                    >
                      <Maximize className="h-3.5 w-3.5" />
                      {userCustomSize ? tr('agent.customSizeWithVal', { val: userCustomSize }) : tr('agent.customOption')}
                    </button>
                  )}
                </PopoverContent>
              </Popover>

              {/* 纵横比 */}
              <Popover open={aspectPopoverOpen && !isUserBanana3Upscale} onOpenChange={(open) => setAspectPopoverOpen(isUserBanana3Upscale ? false : open)}>
                <PopoverTrigger
                  disabled={isUserBanana3Upscale}
                  title={isUserBanana3Upscale ? tr('params.upscaleLockedRatioTitle') : undefined}
                  className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'gap-1')}
                >
                  <RectangleHorizontal className="h-3 w-3" />
                  <span className="text-[11px]">{isUserBanana3Upscale ? tr('params.upscaleLockedRatio') : userAspectRatio}</span>
                </PopoverTrigger>
                <PopoverContent className="w-52 p-1" align="start">
                  <div className="grid grid-cols-2 gap-1">
                    {getAspectRatioOptions(userModel, effectiveUserOutputSize)
                      .filter(o => o.value !== 'auto')
                      .map(option => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => { setUserAspectRatio(option.value as AspectRatio); setAspectPopoverOpen(false); }}
                        className={cn(
                          'flex items-center justify-center rounded-md px-2 py-1.5 text-sm hover:bg-muted',
                          option.value === userAspectRatio && 'bg-muted font-medium'
                        )}
                      >
                        {option.value}
                      </button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>

              {/* 温度 */}
              {supportsTemperature && (
              <Popover open={tempPopoverOpen} onOpenChange={setTempPopoverOpen}>
                <PopoverTrigger
                  className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'gap-1')}
                >
                  <Thermometer className="h-3 w-3" />
                  <span className="text-[11px]">{userTemperature.toFixed(2)}</span>
                </PopoverTrigger>
                <PopoverContent className="w-56" align="start">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium">{tr('agent.temperatureLabel')}</label>
                      <span className="text-sm text-muted-foreground">{userTemperature.toFixed(2)}</span>
                    </div>
                    <Slider
                      value={[userTemperature]}
                      onValueChange={value => setUserTemperature(value[0])}
                      min={0}
                      max={2}
                      step={0.01}
                      className="w-full"
                    />
                    <div className="flex justify-between gap-2">
                      <Button variant="outline" size="xs" onClick={() => setUserTemperature(0)} className="flex-1">{tr('agent.tempExact')}</Button>
                      <Button variant="outline" size="xs" onClick={() => setUserTemperature(1)} className="flex-1">{tr('agent.tempBalanced')}</Button>
                      <Button variant="outline" size="xs" onClick={() => setUserTemperature(2)} className="flex-1">{tr('agent.tempCreative')}</Button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              )}

              {supportsAdvancedParams && (
                <GptImageAdvancedParamsControl
                  model={userModel}
                  value={userAdvancedParams}
                  onChange={next => {
                    setUserAdvancedParams(next);
                    if (userBanana3Supported) {
                      if (next.background === 'transparent' && userBanana3Feature === 'standard' && activeUserOutputFormat === 'png') {
                        setUserBanana3Feature('transparent');
                      } else if (next.background !== 'transparent' && userBanana3Feature === 'transparent') {
                        setUserBanana3Feature('standard');
                      }
                    }
                  }}
                  variant="outline"
                  size="xs"
                />
              )}

              {/* 生成数量 */}
              <Popover open={parallelPopoverOpen} onOpenChange={setParallelPopoverOpen}>
                <PopoverTrigger
                  className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'gap-1')}
                >
                  <Layers className="h-3 w-3" />
                  <span className="text-[11px]">×{userParallelCount}</span>
                </PopoverTrigger>
                <PopoverContent className="w-36 p-1" align="start">
                  {(PARALLEL_COUNT_VALUES as ParallelCount[]).map(count => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => { setUserParallelCount(count); setParallelPopoverOpen(false); }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-sm hover:bg-muted',
                        count === userParallelCount && 'bg-muted font-medium'
                      )}
                    >
                      {tr('agent.genCountImages', { count })}
                      {count === userParallelCount && <Check className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                </PopoverContent>
              </Popover>

              <Banana3Controls
                compact
                showHint={false}
                model={userModel}
                outputFormat={activeUserOutputFormat}
                banana3Feature={activeUserBanana3Feature}
                gptImageBackground={userAdvancedParams.background}
                hasReferenceImages={imageUploads.length > 0}
                onOutputFormatChange={setUserOutputFormat}
                onBanana3FeatureChange={setUserBanana3Feature}
                onBackgroundChange={(bg) => setUserAdvancedParams(prev => ({ ...prev, background: bg }))}
                onResetOutputSizeForUpscale={() => setUserOutputSize(prev => normalizeBanana3UpscaleSize(prev))}
              />
            </>
          )}
          </div>
          </Actions>
          {space && <>
            <Button type="button" variant="ghost" size="sm" className="shrink-0 gap-1.5 text-muted-foreground" aria-pressed={engineeringOpen} onClick={() => setEngineeringOpen(open => !open)} aria-label={locale === 'en' ? 'Engineering' : '工程'} title={locale === 'en' ? 'Prompt and context engineering' : '提示词工程与上下文工程'}>
              <SlidersHorizontal className="size-4" /><span className="hidden md:inline">{locale === 'en' ? 'Engineering' : '工程'}</span>
            </Button>
            {agent.phase === 'routing' || agent.phase === 'streaming' || agent.phase === 'generating' || agent.phase === 'describing-video' ? (
              <button type="button" className="nova-send ml-auto shrink-0" title={tr('agent.stopBtn')} aria-label={tr('agent.stopBtn')} onClick={() => setStopConfirmOpen(true)}><Square className="size-3.5" /></button>
            ) : (
              <button type="button" className="nova-send ml-auto shrink-0" title={tr('agent.sendTitle')} aria-label={tr('agent.sendTitle')} disabled={!canSend || interactionDisabled} onClick={handleSend}><ArrowUp className="size-4" /></button>
            )}
          </>}
        </div>
        </div>
      </div>

      {space && isEmpty && <HitokotoLine />}
      </div>

      {space && isEmpty && <AgentSkillHub onUseSkill={handleUseSkill} selectedSkillId={selectedSkillId} disabled={busy || interactionDisabled} />}

      {agent.messages.map(message => {
        const task = message.workbench;
        const open = message.id === openTaskId;
        if (!task || (!open && (!(task.intent === 'gif' || (task.intent === 'prompt-gallery' && task.action !== 'save' && task.query)) || !['pending', 'running', 'review'].includes(task.status)))) return null;
        return <AgentWorkbenchDialog
          key={message.id}
          open={open}
          task={task}
          sessionId={activeSessionId}
          onClose={() => setOpenTaskId(null)}
          onUpdate={patch => updateTask(message.id, patch)}
          onConfigureModel={onConfigureApiKey}
          onConfigurePlugin={onConfigurePlugin}
          galleryAccess={galleryAccess}
          onUnlockGallery={onUnlockGallery}
          onOpenEditor={onOpenEditor}
          showToast={showToast}
        />;
      })}

      <AgentAssetPickerDialog
        open={assetPickerOpen}
        maxSelected={MAX_AGENT_ASSET_IMPORTS}
        onOpenChange={setAssetPickerOpen}
        onConfirm={(assets) => void handleImportAssets(assets)}
      />
      <AgentTextAssetPickerDialog
        open={textAssetPickerOpen}
        onOpenChange={setTextAssetPickerOpen}
        onConfirm={handleTextAssetConfirm}
      />

      {pendingTextAsset && createPortal(
        <ConfirmDialog
          title={tr('agent.overwriteInputTitle')}
          message={tr('agent.overwriteInputMsg')}
          confirmText={tr('agent.overwriteInputBtn')}
          variant="default"
          onConfirm={() => applyTextAsset(pendingTextAsset)}
          onCancel={() => setPendingTextAsset(null)}
        />,
        document.body,
      )}

      {clearDialogOpen && createPortal(
        <ConfirmDialog
          title={tr('agent.clearChatTitle')}
          message={tr('agent.clearChatMsg')}
          confirmText={tr('agent.clearChatBtn')}
          onConfirm={() => {
            setClearDialogOpen(false);
            void agent.clearSession();
          }}
          onCancel={() => setClearDialogOpen(false)}
        />,
        document.body
      )}

      {stopConfirmOpen && createPortal(
        <ConfirmDialog
          title={tr('agent.stopTaskTitle')}
          message={agent.phase === 'generating'
            ? tr('agent.stopGeneratingMsg')
            : tr('agent.stopThinkingMsg')}
          confirmText={tr('agent.stopBtn')}
          onConfirm={() => {
            setStopConfirmOpen(false);
            agent.stopStreaming();
          }}
          onCancel={() => setStopConfirmOpen(false)}
        />,
        document.body
      )}

      {skipConfirmOpen && createPortal(
        <ConfirmDialog
          title={agent.phase === 'describing-video' ? (locale === 'en' ? 'Skip video analysis?' : '跳过视频理解？') : tr('agent.skipDescribeDialogTitle')}
          message={agent.phase === 'describing-video' ? (locale === 'en' ? 'Continue with the available analysis and chat context.' : '使用已有的画面分析结果及会话上下文继续。') : tr('agent.skipDescribeConfirmMsg')}
          confirmText={tr('agent.skipBtn')}
          onConfirm={() => {
            setSkipConfirmOpen(false);
            agent.skipDescribing();
          }}
          onCancel={() => setSkipConfirmOpen(false)}
        />,
        document.body
      )}

      {deleteConfirmMsgId && createPortal(
        <ConfirmDialog
          title={tr('agent.deleteMsgTitle')}
          message={tr('agent.deleteMsgConfirm')}
          confirmText={tr('common.delete')}
          onConfirm={() => {
            agent.deleteMessage(deleteConfirmMsgId);
            setDeleteConfirmMsgId(null);
          }}
          onCancel={() => setDeleteConfirmMsgId(null)}
        />,
        document.body
      )}

      {retryConfirmMsgId && createPortal(
        <ConfirmDialog
          title={tr('agent.retryMsgTitle')}
          message={tr('agent.retryMsgConfirm')}
          confirmText={tr('agent.retryBtn')}
          onConfirm={() => {
            void agent.retryMessage(retryConfirmMsgId).then(messageId => { if (messageId) setOpenTaskId(messageId); });
            setRetryConfirmMsgId(null);
          }}
          onCancel={() => setRetryConfirmMsgId(null)}
        />,
        document.body
      )}

      {rollbackConfirmMsgId && createPortal(
        <ConfirmDialog
          title={tr('agent.recallMsgTitle')}
          message={tr('agent.recallMsgConfirm')}
          confirmText={tr('agent.recallBtn')}
          onConfirm={() => {
            agent.rollbackMessages(rollbackConfirmMsgId);
            setRollbackConfirmMsgId(null);
          }}
          onCancel={() => setRollbackConfirmMsgId(null)}
        />,
        document.body
      )}

      {toasts.map(toast => (
        <Toast key={toast.id} toast={toast} onDismiss={dismissToast} />
      ))}

      <PromptOptimizeDialog
        open={optimizeOpen}
        onOpenChange={(open) => { if (!open) handleOptimizeCancel(); setOptimizeOpen(open); }}
        originalPrompt={optimizeOriginalPrompt}
        optimizedPrompt={optimizedText}
        loading={optimizing}
        error={optimizeError}
        onAccept={handleOptimizeAccept}
        onCancel={handleOptimizeCancel}
      />

      <CustomSizeDialog
        open={customSizeDialogOpen}
        value={userCustomSize}
        maxSide={getCustomSizeMaxSide(userModel) || 2048}
        onOpenChange={setCustomSizeDialogOpen}
        onApply={size => setUserCustomSize(size)}
      />
      {space && engineeringOpen && <StudioEngineeringRail
        onClose={() => setEngineeringOpen(false)}
        onInsertPrompt={insertPrompt}
        onClearContext={() => void agent.clearContext()}
        canClearContext={canClearContext}
        disabled={busy || interactionDisabled}
        systemContext={systemContext ?? undefined}
        lastRequest={agent.lastRequest}
      />}
    </div>
  );
}
