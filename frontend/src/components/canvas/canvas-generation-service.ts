"use client";

/**
 * 画布生成服务：把节点生成接入【宿主任务队列】（不改后端、不改队列）。
 * 仅使用 host 的 nova-task-client（createNovaTask / getNovaTask / ackNovaTask）。
 * 视频/音频不在范围内；图生图无 mask（队列不支持）。
 */
import { ackNovaTask, createNovaTask, getNovaTask, resolveImageTaskProvider, type NovaTaskStatus, type ImageReference } from "@/lib/ccode-task-client";
import type { ModelId } from "@/lib/gemini-config";
import { fetchImageAsBlob } from "@/lib/image-downloader";
import {
  composeBanana3Prompt,
  normalizeBanana3Feature,
  normalizeBanana3UpscaleSize,
  normalizeModel,
  resolveSubmitLayout,
  supportsBanana3Features,
  supportsNativeSvgOutput,
} from "@/lib/model-capabilities";
import { compressReferenceDataUrl } from "./lib/image-utils";
import { uploadImage } from "./lib/image-storage";
import type { CanvasGenerationConfig } from "./types";
import type { ReferenceImage } from "./types-media";
import { t } from "@/lib/i18n";

export type { CanvasGenerationConfig };

export type CanvasImageTaskProgressStatus = "queued" | "processing" | "retrieving";

export type CanvasGeneratedImage = {
  storageKey?: string;
  url: string;
  width: number;
  height: number;
  mimeType: string;
  bytes: number;
  cacheStatus: "cached" | "pending";
  /** 仅用于内存匹配已有待取回节点（不随节点持久化）。 */
  sourceUrl?: string;
  remoteUrl?: string;
  cacheError?: string;
};

export type CheckExistingTaskOptions = {
  signal?: AbortSignal;
  onStatus?: (status: CanvasImageTaskProgressStatus) => void;
};

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
}

function normalizeImageTaskStatus(status: NovaTaskStatus): "queued" | "processing" | "completed" | "failed" | "expired" {
  return status === "排队中" ? "queued" : status;
}

export class CanvasApiKeyMissingError extends Error {
  constructor() {
    super(t("missingApiKey.title"));
    this.name = "CanvasApiKeyMissingError";
  }
}

const POLL_INTERVAL = 2500;
const MAX_WAIT_MS = 30 * 60 * 1000;

async function toImageReference(image: ReferenceImage): Promise<ImageReference | null> {
  if (!image.dataUrl || image.dataUrl.length < 100) return null; // 过滤空/无效 dataUrl
  // 发送前压缩，避免未压缩 PNG 把请求体顶过后端 10MB 上限导致连接重置
  const { dataUrl, mimeType } = await compressReferenceDataUrl(image.dataUrl);
  const data = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
  return { data, mimeType: mimeType || image.type || "image/png" };
}

/** 合成实际提交用模型 ID。 */
function resolveTaskModel(config: CanvasGenerationConfig): string {
  return normalizeModel(config.model);
}

function prepareCanvasRequest(model: string, prompt: string, config: CanvasGenerationConfig) {
  const outputFormat: "png" | "svg" = supportsNativeSvgOutput(model) && config.gptImageOutputFormat === "svg" ? "svg" : "png";
  const banana3Supported = supportsBanana3Features(model);
  const banana3Feature = banana3Supported && outputFormat !== "svg"
    ? normalizeBanana3Feature(config.banana3Feature)
    : "standard";
  const isUpscale = banana3Supported && banana3Feature === "upscale";
  const outputSize = isUpscale ? normalizeBanana3UpscaleSize(config.outputSize) : config.outputSize;
  const effectivePrompt = banana3Supported
    ? composeBanana3Prompt(isUpscale ? "" : prompt, banana3Feature, outputFormat)
    : prompt;
  return {
    prompt: effectivePrompt,
    outputSize,
    customSize: isUpscale ? undefined : config.customSize,
    gptImageOutputFormat: outputFormat,
    banana3Feature,
  };
}

/** 提交单个节点的生成任务（count=1），返回 taskId。 */
export async function submitNodeGeneration(args: {
  prompt: string;
  referenceImages: ReferenceImage[];
  config: CanvasGenerationConfig;
}): Promise<string> {
  const taskModel = resolveTaskModel(args.config);
  const provider = resolveImageTaskProvider(taskModel);
  const apiKey = provider.apiKey;
  if (!apiKey) throw new CanvasApiKeyMissingError();

  const imageRefs = (await Promise.all(args.referenceImages.map(toImageReference))).filter((ref): ref is ImageReference => ref !== null);
  const prepared = prepareCanvasRequest(taskModel, args.prompt, args.config);
  const layout = resolveSubmitLayout(taskModel as ModelId, prepared.outputSize, args.config.aspectRatio, prepared.prompt);
  const taskId = await createNovaTask({
    apiKey,
    baseUrl: provider.baseUrl,
    protocol: provider.protocol,
    mode: imageRefs.length > 0 ? "image-to-image" : "text-to-image",
    prompt: prepared.prompt,
    outputSize: layout.outputSize,
    customSize: layout.outputSize === "auto" ? undefined : prepared.customSize,
    aspectRatio: layout.aspectRatio,
    temperature: args.config.temperature,
    model: provider.modelId,
    gptImageQuality: args.config.gptImageQuality,
    gptImageStyle: args.config.gptImageStyle,
    gptImageBackground: args.config.gptImageBackground,
    gptImageOutputFormat: prepared.gptImageOutputFormat,
    banana3Feature: prepared.banana3Feature,
    ...(provider.omitResponseFormat ? { omitResponseFormat: true } : {}),
    parallelCount: 1,
    images: imageRefs,
  });
  return taskId;
}

/** 轮询单个任务直到终态；通过 onStatus 回调实时通知调用方（不会透传未归一化的排队中/completed/failed/expired）。 */
export async function pollNodeTask(
  taskId: string,
  onStatus: (status: CanvasImageTaskProgressStatus) => void,
  signal?: AbortSignal,
): Promise<CanvasGeneratedImage[]> {
  const deadline = Date.now() + MAX_WAIT_MS;
  for (;;) {
    throwIfAborted(signal);
    const task = await getNovaTask(taskId);
    throwIfAborted(signal);
    const status = normalizeImageTaskStatus(task.status);
    if (status === "queued" || status === "processing") {
      onStatus(status);
    } else if (status === "completed") {
      const images = task.result?.images || [];
      if (images.length === 0) {
        throw new Error(task.error || t("canvas.emptyResultError"));
      }
      onStatus("retrieving");
      const stored = await Promise.all(images.map((image) => storeResultImage(image, 3)));
      throwIfAborted(signal);
      if (stored.every((item) => item.cacheStatus === "cached")) void ackNovaTask(taskId);
      return stored;
    } else {
      throw new Error(task.error || (status === "expired" ? t("workspace.taskExpired") : t("canvas.genFailed")));
    }
    if (Date.now() > deadline) throw new Error(t("canvas.genTimeout"));
    await delay(POLL_INTERVAL, signal);
  }
}

/** 检查已有任务的当前状态（用于刷新页面后恢复进行中的任务）。 */
export async function checkExistingTask(
  taskId: string,
  maxDownloadRetries = 3,
  options?: CheckExistingTaskOptions,
): Promise<{ status: "queued" | "processing" | "completed" | "failed" | "expired"; images?: CanvasGeneratedImage[]; error?: string }> {
  throwIfAborted(options?.signal);
  const task = await getNovaTask(taskId);
  throwIfAborted(options?.signal);
  const status = normalizeImageTaskStatus(task.status);
  if (status === "completed") {
    const images = task.result?.images || [];
    if (images.length === 0) {
      return { status: "completed", images: [], error: task.error || t("canvas.emptyResultError") };
    }
    options?.onStatus?.("retrieving");
    const stored = await Promise.all(images.map((image) => storeResultImage(image, maxDownloadRetries)));
    throwIfAborted(options?.signal);
    if (stored.every((item) => item.cacheStatus === "cached")) void ackNovaTask(taskId);
    return { status: "completed", images: stored };
  }
  if (status === "failed" || status === "expired") {
    return { status, error: task.error || (status === "expired" ? t("workspace.taskExpired") : t("canvas.genFailed")) };
  }
  return { status };
}

/**
 * 提交一次生成任务到宿主队列并等待结果（兼容旧调用：一次任务按 config.count 返回多张图）。
 * @deprecated 新逻辑使用 submitNodeGeneration + pollNodeTask 逐节点提交。
 */
export async function generateCanvasImages(args: {
  prompt: string;
  referenceImages: ReferenceImage[];
  config: CanvasGenerationConfig;
  onStatus?: (status: CanvasImageTaskProgressStatus) => void;
  signal?: AbortSignal;
}): Promise<CanvasGeneratedImage[]> {
  const taskModel = resolveTaskModel(args.config);
  const provider = resolveImageTaskProvider(taskModel);
  const apiKey = provider.apiKey;
  if (!apiKey) throw new CanvasApiKeyMissingError();

  const imageRefs = (await Promise.all(args.referenceImages.map(toImageReference))).filter((ref): ref is ImageReference => ref !== null);
  const prepared = prepareCanvasRequest(taskModel, args.prompt, args.config);
  const layout = resolveSubmitLayout(taskModel as ModelId, prepared.outputSize, args.config.aspectRatio, prepared.prompt);
  const taskId = await createNovaTask({
    apiKey,
    baseUrl: provider.baseUrl,
    protocol: provider.protocol,
    mode: imageRefs.length > 0 ? "image-to-image" : "text-to-image",
    prompt: prepared.prompt,
    outputSize: layout.outputSize,
    customSize: layout.outputSize === "auto" ? undefined : prepared.customSize,
    aspectRatio: layout.aspectRatio,
    temperature: args.config.temperature,
    model: provider.modelId,
    gptImageQuality: args.config.gptImageQuality,
    gptImageStyle: args.config.gptImageStyle,
    gptImageBackground: args.config.gptImageBackground,
    gptImageOutputFormat: prepared.gptImageOutputFormat,
    banana3Feature: prepared.banana3Feature,
    ...(provider.omitResponseFormat ? { omitResponseFormat: true } : {}),
    parallelCount: args.config.count,
    images: imageRefs,
  });

  const images = await pollNodeTask(taskId, (s) => args.onStatus?.(s), args.signal);
  return images;
}

/** 结果可能是 data URL 或 `URL:/api/nova/images/...`；统一下载为 blob 存入本地 IndexedDB。 */
async function storeResultImage(image: string, maxDownloadRetries = 3): Promise<CanvasGeneratedImage> {
  const realUrl = image.startsWith("URL:") ? image.slice(4) : image;
  if (!realUrl) throw new Error(t("canvas.genResultUrlEmpty"));
  try {
    const blob = await fetchImageAsBlob(realUrl, maxDownloadRetries);
    const stored = await uploadImage(blob);
    return {
      storageKey: stored.storageKey,
      url: stored.url,
      width: stored.width,
      height: stored.height,
      mimeType: stored.mimeType,
      bytes: stored.bytes,
      cacheStatus: "cached",
      sourceUrl: realUrl,
    };
  } catch (error) {
    return {
      url: realUrl,
      sourceUrl: realUrl,
      remoteUrl: realUrl,
      width: 1024,
      height: 1024,
      mimeType: "image/png",
      bytes: 0,
      cacheStatus: "pending",
      cacheError: error instanceof Error ? error.message : String(error),
    };
  }
}

function delay(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort);
    }
  });
}
