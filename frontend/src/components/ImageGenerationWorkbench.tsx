'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useModelRegistrySync } from '@/hooks/use-model-registry-sync';
import { createPortal } from 'react-dom';
import { ArrowUp, CloudUpload, FileText, ImagePlus, Info, LayoutTemplate, Loader2, Save, Sparkles, X, Zap } from 'lucide-react';
import { AttachmentChips, ReferenceImagePicker } from './AttachmentChips';
import { Button } from '@/components/ui/button';
import { PromptReferenceEditor } from '@/components/PromptReferenceEditor';
import { ComposerAction, ComposerReferences } from '@/components/workspace/ComposerControls';
import { buildImagePromptReferences, promptReferenceTokens, resolvePromptReferences, restorePromptReferences, type PromptReference } from '@/lib/prompt-references';
import { MissingApiKeyDialog } from '@/components/MissingApiKeyDialog';
import { QuickPromptDialog } from '@/components/QuickPromptDialog';
import { PromptOptimizeDialog } from '@/components/PromptOptimizeDialog';
import { AgentAssetPickerDialog, AgentTextAssetPickerDialog } from '@/components/agent/AgentAssetPickerDialog';
import { GenerationParamsBar, type GenerationParamsValue } from '@/components/GenerationParamsBar';
import { Banana3Controls } from '@/components/Banana3Controls';
import { LayoutSpecDialog } from '@/components/layout/LayoutSpecDialog';
import { ConfirmDialog } from '@/components/workspace/dialogs/ConfirmDialog';
import { streamPromptOptimize, type StreamPromptOptimizeHandle } from '@/lib/prompt-optimize-client';
import { loadJsonFromStorage, saveJsonToStorage } from '@/lib/settings-storage';
import { requireDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import { composePromptWithLayout, isLayoutSpecEmpty, parseLayoutSpec, renderLayoutReferenceImage, stringifyLayoutSpec, stripLayoutSection, type LayoutSpec } from '@/lib/layout-spec';
import { addTextAsset, getAssetBlob, type ImageAsset, type TextAsset } from '@/lib/asset-store';
import { MODEL_IMAGE_LIMITS, MODEL_OPTIONS, type ModelId } from '@/lib/gemini-config';
import {
  DEFAULT_GPT_IMAGE_ADVANCED_PARAMS,
  detectClosestAspectRatio,
  findReferenceCapableModel,
  getAspectRatioOptions,
  getCustomSizeMaxSide,
  getGptImageAdvancedParamsForModel,
  getModelMaxRefImages,
  normalizeCustomImageSize,
  normalizeModel,
  normalizeBanana3Feature,
  normalizeBanana3UpscaleSize,
  sanitizeLayoutForModel,
  supportsBanana3Features,
  supportsCustomSize,
  supportsReferenceImages,
  supportsGptImageMarkup,
  supportsNativeSvgOutput,
  type Banana3Feature,
  type GptImageOutputFormat,
  type GptImageAdvancedParams,
  type GptImageBackground,
  type GptImageQuality,
  type GptImageStyle,
  PARALLEL_COUNT_VALUES,
  type ParallelCount,
} from '@/lib/model-capabilities';
import { prepareUploadImage, getOptimizationBadge } from '@/lib/upload-image-cache';
import { MAX_UPLOAD_SIZE_BYTES } from '@/lib/constants';
import { dispatchImageActionToast } from '@/lib/image-actions';
import type { AspectRatio, OutputSize, RefImageData, GptImageMarkup } from '@/lib/job-store';
import { ImageAnnotationEditor } from '@/components/canvas/components/image-annotation-editor';
import type { ImageFormSettings } from '@/lib/form-settings';
import type { ImageToImageSubmitInput, TextToImageSubmitInput } from '@/lib/workspace-task-service';
import { cn } from '@/lib/utils';
import { t as translate, useI18n } from '@/lib/i18n';

const WORKBENCH_SETTINGS_KEY = 'nova-image-generation-settings';
const T2I_SETTINGS_KEY = 'nova-t2i-settings';
const I2I_SETTINGS_KEY = 'nova-i2i-settings';
const MAX_ASSET_IMPORTS = 5;

type WorkbenchMode = 'text-to-image' | 'image-to-image';
type WorkbenchSettings = ImageFormSettings;

interface UploadedFile {
  id: string;
  name: string;
  preview: string;
  dataUrl: string;
  mimeType: string;
  badge?: string;
}

/**
 * 构图 JSON 实时渲染出的线框参考图（data URL）→ File。
 * 参考图只是预览方块的本地成像，不走模型、不落素材库。
 */
function layoutSketchDataUrlToPngFile(dataUrl: string): File {
  const base64 = dataUrl.split(',')[1] ?? '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], translate('imageGen.layoutRefFilename'), { type: 'image/png' });
}

interface ImageGenerationWorkbenchProps {
  wideMode?: boolean;
  space?: boolean;
  onSubmitText: (data: TextToImageSubmitInput) => void;
  onSubmitImage: (data: ImageToImageSubmitInput) => void;
  disabled?: boolean;
  onDraftConsumed?: () => void;
  onConfigureApiKey?: () => void;
  initialData?: {
    referencePrompt?: string;
    prompt?: string;
    outputSize?: OutputSize;
    customSize?: string;
    aspectRatio?: AspectRatio;
    temperature?: number;
    model?: ModelId;
    gptImageQuality?: GptImageQuality;
    gptImageStyle?: GptImageStyle;
    gptImageBackground?: GptImageBackground;
    gptImageOutputFormat?: GptImageOutputFormat;
    banana3Feature?: Banana3Feature;
    parallelCount?: ParallelCount;
    refImages?: RefImageData[];
    gptImageMarkup?: GptImageMarkup;
    /** 重试/恢复带回的构图规范 */
    layoutSpec?: LayoutSpec | null;
  };
  referenceDraft?: {
    id: number;
    refImages: RefImageData[];
    prompt?: string;
  } | null;
  /** 素材库「编辑构图」带入的构图规范草稿：解析后进构图弹窗继续编辑 */
  layoutDraft?: {
    id: number;
    content: string;
    assetId?: string;
  } | null;
  onLayoutDraftConsumed?: () => void;
}

function hasStoredSettings(settings: Partial<WorkbenchSettings>): boolean {
  return Object.keys(settings).length > 0;
}

function getSettingsFallback(preferImageSettings: boolean): Partial<WorkbenchSettings> {
  const saved = loadJsonFromStorage<WorkbenchSettings>(WORKBENCH_SETTINGS_KEY);
  if (hasStoredSettings(saved)) return saved;

  const primary = loadJsonFromStorage<WorkbenchSettings>(preferImageSettings ? I2I_SETTINGS_KEY : T2I_SETTINGS_KEY);
  if (hasStoredSettings(primary)) return primary;

  return loadJsonFromStorage<WorkbenchSettings>(preferImageSettings ? T2I_SETTINGS_KEY : I2I_SETTINGS_KEY);
}

export function ImageGenerationWorkbench({
  space = false,
  onSubmitText,
  onSubmitImage,
  disabled = false,
  onDraftConsumed,
  onConfigureApiKey,
  initialData,
  referenceDraft,
  layoutDraft,
  onLayoutDraftConsumed,
}: ImageGenerationWorkbenchProps) {
  useModelRegistrySync(); // 模型注册表更新时重渲染（MODEL_OPTIONS 就地替换，引用不变）
  const { t, locale } = useI18n();
  const [promptDraft, setPrompt] = useState('');
  const [pendingFiles, setPendingFiles] = useState<UploadedFile[]>([]);
  const [gptImageMarkup, setGptImageMarkup] = useState<GptImageMarkup | undefined>();
  const [markupEditorOpen, setMarkupEditorOpen] = useState(false);
  const optimizeReferencesRef = useRef<PromptReference[]>([]);
  const textareaRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const [model, setModel] = useState<ModelId>('gemini-3-pro-image-preview');
  const [outputSize, setOutputSize] = useState<OutputSize>('1K');
  const [customSize, setCustomSize] = useState<string | undefined>(undefined);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('1:1');
  const [temperature, setTemperature] = useState<number>(1);
  const [gptImageAdvancedParams, setGptImageAdvancedParams] = useState<GptImageAdvancedParams>(DEFAULT_GPT_IMAGE_ADVANCED_PARAMS);
  const [parallelCount, setParallelCount] = useState<ParallelCount>(1);
  const [settingsReady, setSettingsReady] = useState(false);
  const [outputFormat, setOutputFormat] = useState<'png' | 'svg'>('png');
  const [banana3Feature, setBanana3Feature] = useState<Banana3Feature>('standard');

  const [isDragOver, setIsDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [missingApiKeyDialogOpen, setMissingApiKeyDialogOpen] = useState(false);
  const [quickPromptOpen, setQuickPromptOpen] = useState(false);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [textAssetPickerOpen, setTextAssetPickerOpen] = useState(false);
  const [pendingTextAsset, setPendingTextAsset] = useState<TextAsset | null>(null);

  const [optimizeOpen, setOptimizeOpen] = useState(false);
  const [optimizedText, setOptimizedText] = useState('');
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);
  const optimizeHandleRef = useRef<StreamPromptOptimizeHandle | null>(null);

  const [layoutSpec, setLayoutSpec] = useState<LayoutSpec | null>(null);
  const [layoutDialogOpen, setLayoutDialogOpen] = useState(false);
  // 从素材库带进来的构图素材 id：构图弹窗「存入素材库」时回写原素材
  const [layoutSourceAssetId, setLayoutSourceAssetId] = useState('');
  // 已自动生成过参考图的构图签名，避免同一份构图重复渲染
  const layoutReferenceSignatureRef = useRef('');

  const modelLimit = MODEL_IMAGE_LIMITS[model] || { max: getModelMaxRefImages(model), description: t('imageGen.defaultRefLimitDesc') };
  const maxImages = modelLimit.max;
  const refsSupported = maxImages > 0;
  const promptReferences = useMemo(() => buildImagePromptReferences(pendingFiles), [pendingFiles]);
  const resolvedPrompt = resolvePromptReferences(promptDraft, promptReferences);
  const prompt = resolvedPrompt.text;
  const aspectRatioOptions = useMemo(() => getAspectRatioOptions(model, outputSize), [model, outputSize]);
  const currentMode: WorkbenchMode = pendingFiles.length > 0 ? 'image-to-image' : 'text-to-image';
  const autoLayoutLocked = outputSize === 'auto';
  const nativeOutputSupported = supportsNativeSvgOutput(model);
  const activeOutputFormat = nativeOutputSupported ? outputFormat : 'png';
  const banana3Supported = supportsBanana3Features(model);
  const activeBanana3Feature: Banana3Feature = banana3Supported && activeOutputFormat !== 'svg' ? normalizeBanana3Feature(banana3Feature) : 'standard';
  const isBanana3Upscale = banana3Supported && activeBanana3Feature === 'upscale';
  const effectiveOutputSize: OutputSize = isBanana3Upscale ? normalizeBanana3UpscaleSize(outputSize) : outputSize;
  const svgReferencesUnsupported = activeOutputFormat === 'svg' && !banana3Supported && pendingFiles.length > 0;
  const markupSupported = supportsGptImageMarkup(model) && activeOutputFormat === 'png';
  const activeMarkup = markupSupported && gptImageMarkup?.referenceId === pendingFiles[0]?.id
    ? gptImageMarkup : undefined;
  // 删除/更换首图或切换到不支持的模型后，不得把旧标注套到其他参考图。
  if (gptImageMarkup && (!markupSupported || gptImageMarkup.referenceId !== pendingFiles[0]?.id)) {
    setGptImageMarkup(undefined);
  }
  if (markupEditorOpen && (!markupSupported || !pendingFiles[0])) {
    setMarkupEditorOpen(false);
  }
  const disabledMessage = t('imageGen.disabledMessage');

  const handleParamsChange = useCallback((patch: Partial<GenerationParamsValue>) => {
    const nextModel = patch.model ?? model;
    if (patch.model !== undefined) {
      setModel(patch.model);
      if (!supportsReferenceImages(patch.model)) {
        setPendingFiles((prev) => {
          if (prev.length > 0) {
            setUploadError(translate('imageGen.clearedRefsUnsupported'));
            return [];
          }
          return prev;
        });
      }
    }
    if (patch.outputSize !== undefined) setOutputSize(patch.outputSize);
    if ('customSize' in patch) setCustomSize(patch.customSize);
    if (patch.aspectRatio !== undefined) setAspectRatio(patch.aspectRatio);
    if (patch.temperature !== undefined) setTemperature(patch.temperature);
    if (patch.parallelCount !== undefined) setParallelCount(patch.parallelCount);
    if (patch.banana3Feature !== undefined) setBanana3Feature(patch.banana3Feature);
    if (patch.gptImageAdvancedParams !== undefined) {
      setGptImageAdvancedParams(patch.gptImageAdvancedParams);
      if (supportsBanana3Features(nextModel)) {
        if (patch.gptImageAdvancedParams.background === 'transparent' && banana3Feature === 'standard' && activeOutputFormat === 'png') {
          setBanana3Feature('transparent');
        } else if (patch.gptImageAdvancedParams.background !== 'transparent' && banana3Feature === 'transparent') {
          setBanana3Feature('standard');
        }
      }
    }
  }, [activeOutputFormat, banana3Feature, model]);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      const useInitial = Boolean(initialData);
      const saved = getSettingsFallback(Boolean(initialData?.refImages?.length));
      const nextModel = normalizeModel(useInitial && initialData?.model ? initialData.model : saved.model);
      const candidateOutputSize: OutputSize = useInitial && initialData?.outputSize
        ? initialData.outputSize
        : (saved.outputSize || '1K');
      const candidateAspectRatio: AspectRatio = useInitial && initialData?.aspectRatio
        ? initialData.aspectRatio
        : (saved.aspectRatio || '1:1');
      const sanitized = sanitizeLayoutForModel(nextModel, candidateOutputSize, candidateAspectRatio);
      const nextOutputSize = sanitized.outputSize;
      const nextAspectRatio = sanitized.aspectRatio;
      const nextCustomSize = supportsCustomSize(nextModel) && nextOutputSize !== 'auto'
        ? normalizeCustomImageSize(useInitial ? initialData?.customSize : saved.customSize, getCustomSizeMaxSide(nextModel))
        : undefined;
      const nextTemperature = useInitial && typeof initialData?.temperature === 'number' && initialData.temperature >= 0 && initialData.temperature <= 2
        ? initialData.temperature
        : (typeof saved.temperature === 'number' && saved.temperature >= 0 && saved.temperature <= 2 ? saved.temperature : 1);
      const nextAdvancedParams = getGptImageAdvancedParamsForModel(nextModel, {
        quality: useInitial ? initialData?.gptImageQuality : saved.gptImageQuality,
        style: useInitial ? initialData?.gptImageStyle : saved.gptImageStyle,
        background: useInitial ? initialData?.gptImageBackground : saved.gptImageBackground,
      });
      const nextParallelCount: ParallelCount = useInitial && initialData?.parallelCount && PARALLEL_COUNT_VALUES.includes(initialData.parallelCount)
        ? initialData.parallelCount
        : (saved.parallelCount && PARALLEL_COUNT_VALUES.includes(saved.parallelCount) ? saved.parallelCount : 1);

      const nextOutputFormat = (useInitial ? initialData?.gptImageOutputFormat : saved.gptImageOutputFormat) === 'svg' ? 'svg' : 'png';
      const nextBanana3Feature: Banana3Feature = nextOutputFormat === 'svg'
        ? 'standard'
        : normalizeBanana3Feature(useInitial ? initialData?.banana3Feature : saved.banana3Feature);

      setModel(nextModel);
      setOutputSize(supportsBanana3Features(nextModel) && nextBanana3Feature === 'upscale' ? normalizeBanana3UpscaleSize(nextOutputSize) : nextOutputSize);
      setCustomSize(nextCustomSize);
      setAspectRatio(nextAspectRatio);
      setTemperature(nextTemperature);
      setGptImageAdvancedParams(nextAdvancedParams);
      setParallelCount(nextParallelCount);
      setOutputFormat(nextOutputFormat);
      setBanana3Feature(nextBanana3Feature);
      if (useInitial) {
        // 任务里存的提示词已含构图段落，恢复时剥掉，避免再次提交时重复拼接
        const restoredPrompt = initialData?.layoutSpec ? stripLayoutSection(initialData.prompt || '') : (initialData?.prompt || '');
        setPrompt(initialData?.referencePrompt ?? restorePromptReferences(restoredPrompt, buildImagePromptReferences(initialData?.refImages || [])));
        setLayoutSpec(initialData?.layoutSpec || null);
        setGptImageMarkup(initialData?.gptImageMarkup);
        setPendingFiles((initialData?.refImages || []).map(img => ({
          id: img.id,
          name: img.name,
          preview: img.dataUrl,
          dataUrl: img.dataUrl,
          mimeType: img.mimeType,
          badge: img.badge || translate('imageGen.restoredBadge'),
        })));
      }

      setSettingsReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, [initialData]);

  useEffect(() => {
    if (!settingsReady) return;
    saveJsonToStorage(WORKBENCH_SETTINGS_KEY, {
      gptImageOutputFormat: activeOutputFormat,
      banana3Feature: activeBanana3Feature,
      model,
      outputSize,
      customSize,
      aspectRatio,
      temperature,
      gptImageQuality: gptImageAdvancedParams.quality,
      gptImageStyle: gptImageAdvancedParams.style,
      gptImageBackground: gptImageAdvancedParams.background,
      parallelCount,
    });
  }, [model, outputSize, customSize, aspectRatio, temperature, gptImageAdvancedParams, parallelCount, settingsReady, activeOutputFormat, activeBanana3Feature]);

  const handleOptimize = useCallback(() => {
    const textModel = requireDefaultConfiguredTextModel('promptOptimize');
    if (!prompt.trim() || resolvedPrompt.missingIds.length) return;
    optimizeReferencesRef.current = promptReferences;

    optimizeHandleRef.current?.abort();
    setOptimizedText('');
    setOptimizeError(null);
    setOptimizing(true);
    setOptimizeOpen(true);

    const images = pendingFiles.map(f => ({ dataUrl: f.dataUrl, mimeType: f.mimeType }));
    const handle = streamPromptOptimize(
      { apiKey: textModel.apiKey, model: textModel.id, mode: currentMode, prompt: prompt.trim(), ...(images.length > 0 ? { images } : {}) },
      {
        onDelta(token) { setOptimizedText(prev => prev + token); },
        onDone() { setOptimizing(false); },
        onError(err) { setOptimizeError(err.message); setOptimizing(false); },
      },
      textModel.baseUrl,
    );
    optimizeHandleRef.current = handle;
  }, [currentMode, pendingFiles, prompt, promptReferences, resolvedPrompt.missingIds.length]);

  const handleOptimizeCancel = useCallback(() => {
    optimizeHandleRef.current?.abort();
    optimizeHandleRef.current = null;
    setOptimizing(false);
    setOptimizedText('');
    setOptimizeError(null);
  }, []);

  const handleOptimizeAccept = useCallback(() => {
    if (optimizedText) setPrompt(restorePromptReferences(optimizedText, optimizeReferencesRef.current));
    optimizeHandleRef.current = null;
    setOptimizedText('');
    setOptimizeError(null);
  }, [optimizedText]);

  const consumedDraftRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!referenceDraft) return;
    if (consumedDraftRef.current === referenceDraft.id) return;
    consumedDraftRef.current = referenceDraft.id;
    queueMicrotask(() => {
      if (referenceDraft.prompt) setPrompt(referenceDraft.prompt);
      if (!referenceDraft.refImages.length) {
        textareaRef.current?.focus();
        onDraftConsumed?.();
        return;
      }

      let activeModel = model;
      let activeMax = maxImages;
      if (!supportsReferenceImages(activeModel) || activeMax <= 0) {
        const switched = findReferenceCapableModel(activeModel);
        if (!switched) {
          setUploadError(translate('imageGen.noRefCapableModel'));
          onDraftConsumed?.();
          return;
        }
        activeModel = switched;
        activeMax = getModelMaxRefImages(switched);
        setModel(switched);
        const sanitized = sanitizeLayoutForModel(switched, outputSize, aspectRatio);
        setOutputSize(sanitized.outputSize);
        setAspectRatio(sanitized.aspectRatio);
        if (sanitized.outputSize === 'auto' || !supportsCustomSize(switched)) {
          setCustomSize(undefined);
        }
        setGptImageAdvancedParams(getGptImageAdvancedParamsForModel(switched, gptImageAdvancedParams));
        const label = MODEL_OPTIONS.find((o) => o.value === switched)?.label || switched;
        dispatchImageActionToast(translate('imageGen.switchedToRefModel', { label }), 'info');
      }

      setPendingFiles((prev) => {
        const existingIds = new Set(prev.map((file) => file.id));
        const remainingSlots = Math.max(0, activeMax - prev.length);
        if (remainingSlots <= 0) {
          setUploadError(translate('imageGen.maxRefsExceeded', {
            model: MODEL_OPTIONS.find((o) => o.value === activeModel)?.label || activeModel,
            max: activeMax,
          }));
          return prev;
        }
        const incoming: UploadedFile[] = referenceDraft.refImages
          .filter((img) => !existingIds.has(img.id))
          .slice(0, remainingSlots)
          .map((img) => ({
            id: img.id,
            name: img.name,
            preview: img.dataUrl,
            dataUrl: img.dataUrl,
            mimeType: img.mimeType,
            badge: img.badge || translate('imageGen.refBadge'),
          }));
        if (incoming.length < referenceDraft.refImages.length) {
          setUploadError(translate('imageGen.maxRefsPartial', {
            model: MODEL_OPTIONS.find((o) => o.value === activeModel)?.label || activeModel,
            max: activeMax,
          }));
        } else {
          setUploadError(null);
        }
        return incoming.length > 0 ? [...prev, ...incoming] : prev;
      });
      onDraftConsumed?.();
    });
  }, [aspectRatio, gptImageAdvancedParams, maxImages, model, onDraftConsumed, outputSize, referenceDraft]);

  const consumedLayoutDraftRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!layoutDraft?.content) return;
    if (consumedLayoutDraftRef.current === layoutDraft.id) return;
    consumedLayoutDraftRef.current = layoutDraft.id;
    // 与 initialData 同一范式：微任务内落状态，避免 effect 同步 setState 级联渲染
    queueMicrotask(() => {
      const parsed = parseLayoutSpec(layoutDraft.content);
      if (!parsed) {
        dispatchImageActionToast(translate('imageGen.invalidLayoutSpec'), 'error');
        onLayoutDraftConsumed?.();
        return;
      }
      setLayoutSpec(parsed);
      setLayoutSourceAssetId(layoutDraft.assetId || '');
      setLayoutDialogOpen(true);
      onLayoutDraftConsumed?.();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- layoutDraft.id is the stable identity; content is consumed via ref guard
  }, [layoutDraft?.id, onLayoutDraftConsumed]);

  const detectImageAspectRatio = useCallback(async (dataUrl: string): Promise<AspectRatio | null> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(detectClosestAspectRatio(img.width, img.height, aspectRatioOptions));
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }, [aspectRatioOptions]);

  const processFiles = useCallback(async (fileList: FileList | File[]) => {
    if (maxImages <= 0) {
      setUploadError(translate('imageGen.modelNoRefsSwitch'));
      return;
    }
    const filesToProcess = Array.from(fileList).filter(f => f.type.startsWith('image/'));
    if (filesToProcess.length === 0) {
      setUploadError(translate('imageGen.selectImageFile'));
      return;
    }
    if (pendingFiles.length + filesToProcess.length > maxImages) {
      setUploadError(`${MODEL_OPTIONS.find(o => o.value === model)?.label} ${modelLimit.description}`);
      return;
    }

    setLoading(true);
    setUploadError(null);

    try {
      const newFiles: UploadedFile[] = [];
      let firstDetectedRatio: AspectRatio | null = null;

      for (const file of filesToProcess) {
        const optimized = await prepareUploadImage(file);
        if (optimized.processedSize > MAX_UPLOAD_SIZE_BYTES) {
          setUploadError(translate('imageGen.fileTooLarge', { name: file.name }));
          continue;
        }

        if (!autoLayoutLocked && newFiles.length === 0 && pendingFiles.length === 0) {
          firstDetectedRatio = await detectImageAspectRatio(optimized.preview);
        }

        newFiles.push({
          id: optimized.id,
          name: optimized.name,
          preview: optimized.preview,
          dataUrl: optimized.dataUrl,
          mimeType: optimized.mimeType,
          badge: getOptimizationBadge(optimized.originalSize, optimized.processedSize, optimized.cacheHit),
        });
      }

      setPendingFiles(prev => {
        const existingIds = new Set(prev.map(f => f.id));
        const uniqueNew = newFiles.filter(f => !existingIds.has(f.id));
        return uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
      });

      if (firstDetectedRatio && pendingFiles.length === 0) {
        setAspectRatio(firstDetectedRatio);
      }
    } catch {
      setUploadError(translate('imageGen.fileReadFailed'));
    } finally {
      setLoading(false);
    }
  }, [autoLayoutLocked, detectImageAspectRatio, maxImages, model, modelLimit.description, pendingFiles.length]);

  const handleImportAssets = useCallback(async (selectedAssets: ImageAsset[]) => {
    if (selectedAssets.length === 0) return;
    if (maxImages <= 0) {
      setUploadError(translate('imageGen.modelNoRefsSwitch'));
      return;
    }

    const remainingSlots = Math.max(0, maxImages - pendingFiles.length);
    if (remainingSlots <= 0) {
      setUploadError(translate('imageGen.maxRefsExceeded', {
        model: MODEL_OPTIONS.find(o => o.value === model)?.label || model,
        max: maxImages,
      }));
      return;
    }

    setLoading(true);
    setUploadError(null);

    try {
      const importedFiles: UploadedFile[] = [];
      let firstDetectedRatio: AspectRatio | null = null;

      for (const asset of selectedAssets.slice(0, Math.min(remainingSlots, MAX_ASSET_IMPORTS))) {
        const blob = await getAssetBlob(asset.id);
        if (!blob) continue;

        const file = new File([blob], asset.name, { type: asset.mimeType || blob.type || 'image/png' });
        const optimized = await prepareUploadImage(file);

        if (optimized.processedSize > MAX_UPLOAD_SIZE_BYTES) {
          setUploadError(translate('imageGen.fileTooLarge', { name: asset.name }));
          continue;
        }

        if (!autoLayoutLocked && importedFiles.length === 0 && pendingFiles.length === 0) {
          firstDetectedRatio = await detectImageAspectRatio(optimized.preview);
        }

        importedFiles.push({
          id: optimized.id,
          name: optimized.name,
          preview: optimized.preview,
          dataUrl: optimized.dataUrl,
          mimeType: optimized.mimeType,
          badge: translate('imageGen.assetLibBadge'),
        });
      }

      setPendingFiles(prev => {
        const existingIds = new Set(prev.map(f => f.id));
        const uniqueImported = importedFiles.filter(f => !existingIds.has(f.id));
        return uniqueImported.length > 0 ? [...prev, ...uniqueImported] : prev;
      });

      if (firstDetectedRatio && pendingFiles.length === 0) {
        setAspectRatio(firstDetectedRatio);
      }

      if (selectedAssets.length > remainingSlots) {
        setUploadError(translate('imageGen.maxRefsImportPartial', {
          model: MODEL_OPTIONS.find(o => o.value === model)?.label || model,
          max: maxImages,
        }));
      }
    } catch {
      setUploadError(translate('imageGen.assetImportFailed'));
    } finally {
      setLoading(false);
    }
  }, [autoLayoutLocked, detectImageAspectRatio, maxImages, model, pendingFiles.length]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (!disabled && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
    }
  }, [disabled, processFiles]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled) setIsDragOver(true);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void processFiles(e.target.files);
      e.target.value = '';
    }
  };

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (disabled || loading || maxImages <= 0) return;
      const target = e.target as HTMLElement;
      if (!formRef.current?.contains(target)) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void processFiles(imageFiles);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [disabled, loading, maxImages, processFiles]);

  const handleRemovePending = useCallback((id: string) => {
    setPendingFiles(prev => prev.filter(f => f.id !== id));
  }, []);

  const applyTextAsset = useCallback((asset: TextAsset) => {
    setPrompt(restorePromptReferences(asset.content, promptReferences));
    setPendingTextAsset(null);
  }, [promptReferences]);

  const handleTextAssetConfirm = useCallback((asset: TextAsset) => {
    if (prompt.trim() && prompt.trim() !== asset.content.trim()) {
      setPendingTextAsset(asset);
      return;
    }
    applyTextAsset(asset);
  }, [applyTextAsset, prompt]);

  const handleSavePromptAsset = useCallback(async () => {
    if (resolvedPrompt.missingIds.length) return;
    const content = composePromptWithLayout(prompt, layoutSpec);
    if (!content.trim()) return;
    try {
      await addTextAsset({
        content,
        sourceKind: currentMode,
        sourceLabel: translate('imageGen.workbenchSourceLabel'),
      });
      dispatchImageActionToast(translate('imageGen.promptAssetSaved'), 'success');
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : translate('imageGen.promptAssetSaveFailed'), 'error');
    }
  }, [currentMode, layoutSpec, prompt, resolvedPrompt.missingIds.length]);

  const handleSubmit = () => {
    const finalPrompt = isBanana3Upscale ? '' : composePromptWithLayout(prompt, layoutSpec);
    if (disabled || loading || svgReferencesUnsupported || (!isBanana3Upscale && resolvedPrompt.missingIds.length)) return;
    if (isBanana3Upscale) {
      if (pendingFiles.length === 0) return;
    } else if (!finalPrompt.trim()) {
      return;
    }

    const modelWithBilling = model;
    const carriedLayoutSpec = !isBanana3Upscale && layoutSpec && !isLayoutSpecEmpty(layoutSpec) ? layoutSpec : undefined;
    if (pendingFiles.length > 0) {
      onSubmitImage({
        prompt: finalPrompt,
        referencePrompt: !isBanana3Upscale && promptReferenceTokens(promptDraft).length ? promptDraft : undefined,
        files: pendingFiles,
        gptImageMarkup: activeMarkup,
        outputSize: effectiveOutputSize,
        customSize: isBanana3Upscale ? undefined : customSize,
        aspectRatio,
        temperature,
        model: modelWithBilling,
        gptImageQuality: gptImageAdvancedParams.quality,
        gptImageStyle: gptImageAdvancedParams.style,
        gptImageBackground: gptImageAdvancedParams.background,
        parallelCount,
        layoutSpec: carriedLayoutSpec,
        gptImageOutputFormat: activeOutputFormat,
        banana3Feature: activeBanana3Feature,
      });
    } else {
      onSubmitText({
        prompts: [finalPrompt],
        outputSize: effectiveOutputSize,
        customSize,
        aspectRatio,
        temperature,
        model: modelWithBilling,
        gptImageQuality: gptImageAdvancedParams.quality,
        gptImageStyle: gptImageAdvancedParams.style,
        gptImageBackground: gptImageAdvancedParams.background,
        parallelCount,
        layoutSpec: carriedLayoutSpec,
        gptImageOutputFormat: activeOutputFormat,
        banana3Feature: activeBanana3Feature,
      });
    }

    setPendingFiles([]);
    setGptImageMarkup(undefined);
    if (!isBanana3Upscale) setPrompt('');
    setUploadError(null);
    setLayoutSpec(null);
    onDraftConsumed?.();
  };

  const handleClearDraft = () => {
    setPrompt('');
    setPendingFiles([]);
    setUploadError(null);
    setLayoutSpec(null);
    onDraftConsumed?.();
  };

  // 构图 JSON → 预览同款线框方块图，作为图生图参考图（本地渲染，不调模型、不落素材库）
  const applyLayoutReference = useCallback(
    async (spec: LayoutSpec) => {
      const dataUrl = renderLayoutReferenceImage(spec);
      if (!dataUrl) {
        dispatchImageActionToast(translate('imageGen.cannotRenderRefInEnv'), 'error');
        return;
      }

      // 参考图必须落在支持编辑的模型上：与 referenceDraft 消费同一套切换逻辑
      let activeModel = model;
      let activeMax = getModelMaxRefImages(model);
      if (!supportsReferenceImages(activeModel) || activeMax <= 0) {
        const switched = findReferenceCapableModel(model);
        if (!switched) {
          setUploadError(translate('imageGen.noRefCapableModel'));
          return;
        }
        activeModel = switched;
        activeMax = getModelMaxRefImages(switched);
        setModel(switched);
        const sanitized = sanitizeLayoutForModel(switched, outputSize, aspectRatio);
        setOutputSize(sanitized.outputSize);
        setAspectRatio(sanitized.aspectRatio);
        setGptImageAdvancedParams(getGptImageAdvancedParamsForModel(switched, gptImageAdvancedParams));
        dispatchImageActionToast(translate('imageGen.switchedToRefModel', {
          label: MODEL_OPTIONS.find((o) => o.value === switched)?.label || switched,
        }), 'info');
      }

      setUploadError(null);
      try {
        const optimized = await prepareUploadImage(layoutSketchDataUrlToPngFile(dataUrl));
        const layoutRefBadge = translate('imageGen.layoutRefBadge');
        const incoming: UploadedFile = {
          id: optimized.id,
          name: translate('imageGen.layoutRefFilename'),
          preview: optimized.preview,
          dataUrl: optimized.dataUrl,
          mimeType: optimized.mimeType,
          badge: layoutRefBadge,
        };
        setPendingFiles(prev => {
          // 构图变化只换图不堆叠：先移除旧的构图参考图条目
          const withoutPrev = prev.filter(file => file.badge !== '构图参考图' && file.badge !== 'Layout Ref');
          return [incoming, ...withoutPrev].slice(0, activeMax);
        });
      } catch {
        dispatchImageActionToast(translate('imageGen.renderRefFailed'), 'error');
      }
    },
    [aspectRatio, gptImageAdvancedParams, model, outputSize],
  );

  // 构图确认后自动加入参考图，无需手动点击；同一份构图只生成一次
  useEffect(() => {
    if (!layoutSpec || isLayoutSpecEmpty(layoutSpec)) {
      layoutReferenceSignatureRef.current = '';
      return;
    }
    const signature = stringifyLayoutSpec(layoutSpec);
    if (layoutReferenceSignatureRef.current === signature) return;
    layoutReferenceSignatureRef.current = signature;
    queueMicrotask(() => {
      void applyLayoutReference(layoutSpec);
    });
  }, [applyLayoutReference, layoutSpec]);

  // 退出构图模式：清掉构图与其自动生成的参考图
  const handleExitLayoutMode = useCallback(() => {
    setLayoutSpec(null);
    setLayoutSourceAssetId('');
    setPendingFiles(prev => prev.filter(file => file.badge !== '构图参考图' && file.badge !== 'Layout Ref'));
    dispatchImageActionToast(translate('imageGen.exitedLayoutMode'), 'info');
  }, []);

  const hasLayout = !isLayoutSpecEmpty(layoutSpec);
  const canSubmit = (isBanana3Upscale ? pendingFiles.length > 0 : !resolvedPrompt.missingIds.length && (prompt.trim().length > 0 || hasLayout)) && !disabled && !loading && !svgReferencesUnsupported;
  const previews = (
    pendingFiles.length > 0 && (
              <div className={space ? undefined : 'px-4 pb-2'}>
                <AttachmentChips
                  files={pendingFiles}
                  onRemove={handleRemovePending}
                  sourceKind="upload"
                  sourceLabel={t('imageGen.refImageSourceLabel')}
                  prompt={prompt}
                  showDownload={false}
                  showCopy
                  showUseAsReference={false}
                />
                {markupSupported && (
                  <div className="mt-2 space-y-2 rounded-lg border border-border p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" variant="outline" size="xs" disabled={loading} onClick={() => setMarkupEditorOpen(true)}>
                        {activeMarkup ? t('imageGen.reAnnotateRef1') : t('imageGen.annotateRef1')}
                      </Button>
                      {activeMarkup && <Button type="button" variant="ghost" size="xs" onClick={() => setGptImageMarkup(undefined)}>{t('imageGen.clearAnnotation')}</Button>}
                      <span className="text-xs text-muted-foreground">{t('imageGen.markupHint')}</span>
                    </div>
                    {activeMarkup && (
                      <div className="relative inline-block overflow-hidden rounded-md border border-border">
                        <img src={pendingFiles[0].dataUrl} alt={t('imageGen.markupRefAlt')} className="max-h-32 max-w-full object-contain" />
                        <img src={activeMarkup.dataUrl} alt={t('imageGen.markupLayerAlt')} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
  );
  const outputControls = (
    <Banana3Controls
      model={model}
      outputFormat={activeOutputFormat}
      banana3Feature={activeBanana3Feature}
      gptImageBackground={gptImageAdvancedParams.background}
      hasReferenceImages={pendingFiles.length > 0}
      onOutputFormatChange={setOutputFormat}
      onBanana3FeatureChange={setBanana3Feature}
      onBackgroundChange={(bg) => setGptImageAdvancedParams((prev) => ({ ...prev, background: bg }))}
      onResetOutputSizeForUpscale={() => setOutputSize((prev) => normalizeBanana3UpscaleSize(prev))}
    />
  );
  const canClear = prompt.trim().length > 0 || pendingFiles.length > 0 || hasLayout;

  return (
    <div ref={formRef} className={space ? 'w-full max-w-[960px]' : 'space-y-4'}>
      <div
        className={space ? cn('nova-composer studio-composer', isDragOver && 'ring-2 ring-primary/40') : 'bg-muted/50 border border-border rounded-xl shadow-md'}
        onDrop={space ? handleDrop : undefined}
        onDragOver={space ? (refsSupported ? handleDragOver : (event) => event.preventDefault()) : undefined}
        onDragLeave={space ? (event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) setIsDragOver(false);
        } : undefined}
      >
        {disabled ? (
          <div className={cn('flex flex-col items-center justify-center px-4 text-center', space ? 'gap-3 py-6' : 'min-h-40 gap-4 py-8')}>
            <div className={cn('flex items-center justify-center rounded-full bg-primary/10 text-primary', space ? 'size-10' : 'h-11 w-11')}>
              <Info className="h-5 w-5" />
            </div>
            <div className="max-w-md">
              <p className={cn('font-medium text-foreground', space ? 'text-sm' : 'text-base')}>{t('imageGen.missingKeyTitle')}</p>
              <p className={cn('text-muted-foreground', space ? 'mt-1 text-xs' : 'mt-2 text-sm')}>{disabledMessage}</p>
            </div>
            <Button size={space ? 'xs' : 'default'} className={space ? 'rounded-full' : undefined} onClick={space && onConfigureApiKey ? onConfigureApiKey : () => setMissingApiKeyDialogOpen(true)}>{t('imageGen.configure')}</Button>
          </div>
        ) : (
          <>
            {space ? (refsSupported && (
              <div className="nova-composer-attachments">
                <input ref={fileInputRef} type="file" accept="image/*" multiple hidden onChange={handleFileSelect} />
                <ComposerReferences count={pendingFiles.length} previews={previews}>
                <ReferenceImagePicker
                  disabled={loading || pendingFiles.length >= maxImages}
                  onUpload={() => fileInputRef.current?.click()}
                  onOpenLibrary={() => setAssetPickerOpen(true)}
                >
                  {loading ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
                  {locale === 'en' ? 'Reference' : '参考图片'} {pendingFiles.length}/{maxImages}
                </ReferenceImagePicker>
                </ComposerReferences>
              </div>
            )) : <div className="p-4 pb-2">
              <div className="flex gap-3">
                <div
                  onDrop={refsSupported ? handleDrop : undefined}
                  onDragOver={refsSupported ? handleDragOver : (e) => e.preventDefault()}
                  onDragLeave={() => setIsDragOver(false)}
                  className={cn(
                    'relative flex-[3] overflow-hidden rounded-xl border-2 border-dashed px-6 py-8 text-center transition-all',
                    !refsSupported
                      ? 'cursor-not-allowed border-border/60 bg-muted/30 opacity-60'
                      : isDragOver
                        ? 'border-primary bg-primary/20'
                        : 'cursor-pointer border-primary/30 bg-primary/5 hover:border-primary/50 hover:bg-primary/10',
                  )}
                >
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleFileSelect}
                    disabled={loading || !refsSupported}
                    className="absolute inset-0 h-full w-full cursor-pointer overflow-hidden opacity-0 disabled:cursor-not-allowed"
                    style={{ fontSize: 0 }}
                  />
                  <CloudUpload className={cn('mx-auto mb-1 h-6 w-6', isDragOver && refsSupported ? 'text-primary' : 'text-muted-foreground')} />
                  <p className="text-sm font-medium">
                    {!refsSupported
                      ? t('imageGen.refUnsupported')
                      : loading
                        ? t('imageGen.reading')
                        : isDragOver
                          ? t('imageGen.dropImagesHere')
                          : t('imageGen.refImagesOptional')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {refsSupported ? t('imageGen.refImagesHintSupported') : t('imageGen.refImagesHintUnsupported')}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t('imageGen.refImagesCount', { current: pendingFiles.length, max: maxImages })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAssetPickerOpen(true)}
                  disabled={loading || !refsSupported || pendingFiles.length >= maxImages}
                  title={refsSupported ? t('imageGen.importFromAssetsTitle') : t('imageGen.refUnsupported')}
                  className="flex flex-1 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-primary/30 bg-primary/5 px-3 py-4 text-center transition-all hover:border-primary/50 hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ImagePlus className="h-6 w-6 text-muted-foreground" />
                  <span className="text-sm font-medium">{t('imageGen.assetsTitle')}</span>
                  <span className="text-xs text-muted-foreground">{refsSupported ? t('imageGen.importFromAssetsDesc') : t('imageGen.assetsUnsupportedDesc')}</span>
                </button>
              </div>
            </div>}

            {!space && previews}

            <div className={space ? 'nova-composer-text' : 'contents'}>
              <PromptReferenceEditor
                ref={textareaRef}
                value={promptDraft}
                references={promptReferences}
                onChange={setPrompt}
                onSubmit={handleSubmit}
                submitShortcut="shift-enter"
                disabled={isBanana3Upscale}
                placeholder={isBanana3Upscale
                  ? t('imageGen.banana3UpscalePlaceholder')
                  : (pendingFiles.length > 0 ? t('imageGen.placeholderI2i') : t('imageGen.placeholderT2i'))}
                className={cn(
                  'resize-none rounded-none border-0 bg-transparent placeholder:text-placeholder focus-visible:border-0 focus-visible:ring-0',
                  space ? 'min-h-[68px] max-h-44 overflow-y-auto px-0 py-1 text-[15px] leading-[26px]' : 'min-h-24 max-h-[200px] overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4',
                  isBanana3Upscale && 'cursor-not-allowed opacity-60',
                )}
              />
            </div>
            {!isBanana3Upscale && resolvedPrompt.missingIds.length > 0 && <p role="alert" className="px-4 pb-1 text-xs text-destructive">
              {locale === 'en' ? 'Remove or replace the missing references.' : '请删除或重新选择已移除的素材引用'}
            </p>}

            <div className={space ? 'nova-composer-toolbar studio-pill-controls' : 'contents'}>
              <div className={space ? 'contents' : 'space-y-1.5 px-3 pt-2 pb-2 sm:px-4'}>
                <GenerationParamsBar
                  value={{ model, outputSize: effectiveOutputSize, customSize, aspectRatio, temperature, parallelCount, gptImageAdvancedParams, banana3Feature: activeBanana3Feature }}
                  onChange={handleParamsChange}
              >
                {space && <>
                {outputControls}
                <div className="studio-settings-grid border-t border-border pt-4">
                  <ComposerAction onClick={() => setQuickPromptOpen(true)} disabled={isBanana3Upscale} title={t('imageGen.quickPromptTitle')}><Zap /></ComposerAction>
                  <ComposerAction onClick={() => setTextAssetPickerOpen(true)} disabled={isBanana3Upscale} title={t('imageGen.importTextAssetTitle')}><FileText /></ComposerAction>
                  <ComposerAction onClick={() => void handleSavePromptAsset()} disabled={!!resolvedPrompt.missingIds.length || (!prompt.trim() && !hasLayout)} title={t('imageGen.savePromptAssetTitle')}><Save /></ComposerAction>
                  <ComposerAction onClick={handleOptimize} disabled={!prompt.trim() || isBanana3Upscale || !!resolvedPrompt.missingIds.length} title={t('imageGen.optimizePromptTitle')}><Sparkles /></ComposerAction>
                  <ComposerAction onClick={() => setLayoutDialogOpen(true)} aria-pressed={hasLayout} title={t('imageGen.layoutModeTitle')}><LayoutTemplate /></ComposerAction>
                  {hasLayout && <ComposerAction onClick={handleExitLayoutMode} title={t('imageGen.exitLayoutModeTitle')}><X /></ComposerAction>}
                  <ComposerAction onClick={handleClearDraft} disabled={!canClear} title={t('imageGen.clearDraftTitle')}><X /></ComposerAction>
                </div>
                </>}
              </GenerationParamsBar>
              {!space && outputControls}
              </div>
              <div role="group" aria-label={t('imageGen.toolbarAriaLabel')} className={space ? 'contents' : 'flex w-full flex-wrap items-center justify-end gap-2 px-3 pb-2 sm:px-4'}>
                {!space && <>
                <Button variant="ghost" size="icon" disabled={isBanana3Upscale} onClick={() => setQuickPromptOpen(true)} title={t('imageGen.quickPromptTitle')}>
                  <Zap className="w-4 h-4" />
                </Button>
                <Button variant="ghost" size="icon" disabled={isBanana3Upscale} onClick={() => setTextAssetPickerOpen(true)} title={t('imageGen.importTextAssetTitle')}>
                  <FileText className="w-4 h-4" />
                </Button>
                <Button variant="ghost" size="icon" onClick={() => void handleSavePromptAsset()} disabled={!prompt.trim() && !hasLayout} title={t('imageGen.savePromptAssetTitle')}>
                  <Save className="w-4 h-4" />
                </Button>
                <div
                  className={cn(
                    'flex items-center rounded-md',
                    hasLayout ? 'bg-primary text-primary-foreground' : 'bg-transparent',
                  )}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn('gap-1.5', hasLayout && 'text-primary-foreground hover:bg-primary/85 hover:text-primary-foreground')}
                    onClick={() => setLayoutDialogOpen(true)}
                    title={hasLayout ? t('imageGen.layoutModeActiveTitle', { count: layoutSpec?.objects.length ?? 0 }) : t('imageGen.layoutModeTitle')}
                  >
                    <LayoutTemplate className="w-4 h-4" />
                    <span className="text-xs">{t('imageGen.layoutShortLabel')}</span>
                  </Button>
                  {hasLayout && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="mr-0.5 text-primary-foreground hover:bg-primary/85 hover:text-primary-foreground"
                      onClick={handleExitLayoutMode}
                      title={t('imageGen.exitLayoutModeTitle')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
                  <Button variant="ghost" size="icon" onClick={handleOptimize} disabled={!prompt.trim() || isBanana3Upscale} title={t('imageGen.optimizePromptTitle')}>
                    <Sparkles className="w-4 h-4" />
                  </Button>
                  <Button variant="outline" size="icon" onClick={handleClearDraft} disabled={!canClear} title={t('imageGen.clearDraftTitle')}>
                    <X className="w-5 h-5" />
                  </Button>
                </>}
                <Button className={space ? 'nova-send ml-auto' : undefined} onClick={handleSubmit} disabled={!canSubmit} size="icon" title={currentMode === 'image-to-image' ? t('imageGen.submitAsI2iTitle') : t('imageGen.submitAsT2iTitle')}>
                  {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ArrowUp className="w-5 h-5" />}
                </Button>
              </div>
            </div>
            {svgReferencesUnsupported && (
              <p role="alert" className="px-3 pb-3 text-xs text-destructive sm:px-4">
                {t('imageGen.svgI2iBlockedNotice')}
              </p>
            )}
          </>
        )}
      </div>

      {uploadError && <p className="text-sm text-destructive">{uploadError}</p>}
      <MissingApiKeyDialog
        open={missingApiKeyDialogOpen}
        onOpenChange={setMissingApiKeyDialogOpen}
        onConfigure={() => onConfigureApiKey?.()}
      />
      <QuickPromptDialog
        open={quickPromptOpen}
        onOpenChange={setQuickPromptOpen}
        currentMode={currentMode}
        currentPrompt={prompt}
        onSelect={setPrompt}
      />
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
      <AgentAssetPickerDialog
        open={assetPickerOpen}
        maxSelected={Math.min(MAX_ASSET_IMPORTS, Math.max(1, maxImages - pendingFiles.length))}
        onOpenChange={setAssetPickerOpen}
        onConfirm={(assets) => void handleImportAssets(assets)}
      />
      <AgentTextAssetPickerDialog
        open={textAssetPickerOpen}
        onOpenChange={setTextAssetPickerOpen}
        onConfirm={handleTextAssetConfirm}
      />
      <LayoutSpecDialog
        open={layoutDialogOpen}
        onOpenChange={setLayoutDialogOpen}
        initialSpec={layoutSpec}
        defaultAspectRatio={aspectRatio}
        backgroundImageUrl={pendingFiles[0]?.dataUrl}
        initialAssetId={layoutSourceAssetId}
        onConfirm={setLayoutSpec}
      />
      {markupEditorOpen && markupSupported && pendingFiles[0] && createPortal(
        <ImageAnnotationEditor
          key={pendingFiles[0].id}
          src={pendingFiles[0].dataUrl}
          title={t('imageGen.markupEditorTitle')}
          outputMode="markup"
          initialPrompt={prompt}
          onClose={() => setMarkupEditorOpen(false)}
          onSubmit={(dataUrl, editPrompt, originalPng) => {
            const first = pendingFiles[0];
            if (!first || !originalPng) return;
            setPendingFiles(files => files.map(file => file.id === first.id
              ? { ...file, dataUrl: originalPng, preview: originalPng, mimeType: 'image/png', name: file.name.replace(/\.[^.]+$/, '') + '.png' }
              : file));
            setGptImageMarkup({ referenceId: first.id, dataUrl });
            setPrompt(restorePromptReferences(editPrompt, promptReferences));
            setMarkupEditorOpen(false);
          }}
        />,
        document.body,
      )}
      {pendingTextAsset && createPortal(
        <ConfirmDialog
          title={t('imageGen.overwritePromptTitle')}
          message={t('imageGen.overwritePromptMessage')}
          confirmText={t('imageGen.overwriteConfirm')}
          variant="default"
          onConfirm={() => applyTextAsset(pendingTextAsset)}
          onCancel={() => setPendingTextAsset(null)}
        />,
        document.body,
      )}
    </div>
  );
}
