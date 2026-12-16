'use client';

import { addImageAsset, findImageAssetByBlob, getAssetBlob, getAssetFileExtension, touchImageAsset, type AssetSourceKind, type ImageAsset } from '@/lib/asset-store';
import { getAgentImageBytes } from '@/lib/agent-context-store';
import { getImageSrc, type RefImageData } from '@/lib/job-store';
import { getStoredBlob } from '@/lib/image-downloader';
import { getOptimizationBadge, prepareUploadImage } from '@/lib/upload-image-cache';
import { decodeSvgSourceValue, isLikelySvgMarkup } from '@/lib/svg-preview';
import { t } from '@/lib/i18n';

export interface ImageActionPayload {
  id?: string;
  name?: string;
  src?: string;
  dataUrl?: string;
  blob?: Blob;
  file?: File;
  assetId?: string;
  agentImageId?: string;
  /** Agent 图片所属会话，避免相同 imgId 在不同会话间串读。 */
  sessionId?: string;
  storedRef?: {
    jobId: string;
    imageRef: string;
    imageIndex: number;
  };
  mimeType?: string;
  sourceKind: AssetSourceKind;
  sourceLabel?: string;
  sourceRef?: string;
  prompt?: string;
  note?: string;
}

export interface ImageActionToastDetail {
  message: string;
  type: 'success' | 'error' | 'info';
}

export interface UseAsImageReferenceDetail {
  refImages: RefImageData[];
  prompt?: string;
}

const TOAST_EVENT = 'nova-image-action-toast';
const USE_AS_REFERENCE_EVENT = 'nova-use-as-i2i-reference';

export function dispatchImageActionToast(message: string, type: ImageActionToastDetail['type'] = 'info'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ImageActionToastDetail>(TOAST_EVENT, { detail: { message, type } }));
}

export function subscribeImageActionToasts(handler: (detail: ImageActionToastDetail) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => handler((event as CustomEvent<ImageActionToastDetail>).detail);
  window.addEventListener(TOAST_EVENT, listener);
  return () => window.removeEventListener(TOAST_EVENT, listener);
}

export function subscribeUseAsImageReference(handler: (detail: UseAsImageReferenceDetail) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => handler((event as CustomEvent<UseAsImageReferenceDetail>).detail);
  window.addEventListener(USE_AS_REFERENCE_EVENT, listener);
  return () => window.removeEventListener(USE_AS_REFERENCE_EVENT, listener);
}

export interface LayoutSpecEditDetail {
  /** 构图规范 JSON 文本（stringifyLayoutSpec 的产物） */
  content: string;
  /** 来源素材 id，编辑器据此回写原素材 */
  assetId?: string;
}

const LAYOUT_SPEC_EDIT_EVENT = 'nova-layout-spec-edit';

/** 素材库「编辑构图」→ 生图工作台：带着构图 JSON 打开构图编辑器继续编辑 */
export function dispatchLayoutSpecEdit(detail: LayoutSpecEditDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<LayoutSpecEditDetail>(LAYOUT_SPEC_EDIT_EVENT, { detail }));
}

export function subscribeLayoutSpecEdit(handler: (detail: LayoutSpecEditDetail) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => handler((event as CustomEvent<LayoutSpecEditDetail>).detail);
  window.addEventListener(LAYOUT_SPEC_EDIT_EVENT, listener);
  return () => window.removeEventListener(LAYOUT_SPEC_EDIT_EVENT, listener);
}

function makeId(prefix = 'ref'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function stripImageRef(ref: string): string {
  if (ref.startsWith('URL:') || ref.startsWith('MULTI_URL:') || ref.startsWith('IDB:') || ref.startsWith('blob:')) {
    return getImageSrc(ref) || ref;
  }
  if (ref.startsWith('data:') || /^https?:\/\//i.test(ref) || ref.startsWith('/')) return ref;
  // 生成结果有时直接把 SVG 源码存进 image ref。裸 base64 位图通常远大于此阈值，
  // 限制长度避免为了识别而对整张位图做 atob。
  if (isLikelySvgMarkup(ref)) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ref)}`;
  }
  if (ref.length <= 256 * 1024) {
    const svg = decodeSvgSourceValue(ref);
    if (svg) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  return `data:image/png;base64,${ref}`;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIndex = dataUrl.indexOf(',');
  const header = commaIndex >= 0 ? dataUrl.slice(0, commaIndex) : dataUrl;
  const body = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : '';
  const mimeMatch = header.match(/^data:([^;,]+)/i);
  const mimeType = mimeMatch?.[1] || 'image/png';
  if (/;base64/i.test(header)) {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mimeType });
  }
  // 文本型 data URL（如 svgToDataUrl 生成的百分号编码 SVG）走 UTF-8 文本而非 base64。
  const text = (() => {
    try {
      return decodeURIComponent(body);
    } catch {
      return body;
    }
  })();
  return new Blob([new TextEncoder().encode(text)], { type: mimeType });
}

/** 无 MIME 但内容其实是 SVG 的 Blob 补正类型，避免下载/入库被当成 PNG。 */
async function normalizeResolvedBlob(blob: Blob): Promise<Blob> {
  if (blob.type) return blob;
  if (blob.size > 256 * 1024) return blob;
  const markup = decodeSvgSourceValue(await blob.text().catch(() => ''));
  if (!markup || !isLikelySvgMarkup(markup)) return blob;
  return new Blob([markup], { type: 'image/svg+xml' });
}

import { MAX_UPLOAD_SIZE_BYTES as MAX_REFERENCE_UPLOAD_SIZE_BYTES } from '@/lib/constants';

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t('errors.imageReadFailed')));
    img.src = src;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

async function getClipboardImageBlob(blob: Blob): Promise<Blob> {
  const mimeType = blob.type || 'image/png';
  const clipboardItem = ClipboardItem as unknown as { supports?: (type: string) => boolean };
  const supportsType = typeof clipboardItem.supports === 'function'
    ? clipboardItem.supports(mimeType)
    : mimeType === 'image/png';
  if (supportsType) return blob;
  if (!mimeType.startsWith('image/')) {
    throw new Error(t('errors.imageNotCopyableFormat'));
  }
  if (typeof document === 'undefined') {
    throw new Error(t('errors.clipboardImageUnsupported'));
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(url);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error(t('errors.imageDimsFailed'));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(t('errors.browserCopyImageUnsupported'));
    ctx.drawImage(img, 0, 0);
    const pngBlob = await canvasToPngBlob(canvas);
    if (!pngBlob) throw new Error(t('errors.imageConvertPngFailed'));
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function touchAssetSilently(assetId?: string): void {
  if (!assetId) return;
  void touchImageAsset(assetId).catch(() => {});
}

async function resolveStoredRefToBlob(payload: ImageActionPayload): Promise<Blob | null> {
  const ref = payload.storedRef;
  if (!ref) return null;
  if (ref.imageRef.startsWith('IDB:')) {
    const key = ref.imageRef.substring(4);
    const separatorIndex = key.lastIndexOf('-');
    if (separatorIndex > 0) {
      const jobId = key.substring(0, separatorIndex);
      const imageIndex = Number(key.substring(separatorIndex + 1));
      if (Number.isInteger(imageIndex)) {
        return getStoredBlob(jobId, imageIndex);
      }
    }
  }
  if (ref.imageRef.startsWith('blob:')) {
    const stored = await getStoredBlob(ref.jobId, ref.imageIndex);
    if (stored) return stored;
  }
  const src = stripImageRef(ref.imageRef);
  if (src.startsWith('data:')) return dataUrlToBlob(src);
  if (src) {
    const response = await fetch(src);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.blob();
  }
  return null;
}

async function resolveImagePayloadToBlobRaw(payload: ImageActionPayload): Promise<Blob> {
  if (payload.blob) return payload.blob;
  if (payload.file) return payload.file;
  if (payload.assetId) {
    const blob = await getAssetBlob(payload.assetId);
    if (blob) return blob;
  }
  if (payload.agentImageId) {
    const blob = await getAgentImageBytes(payload.agentImageId, payload.sessionId);
    if (blob) return blob;
  }
  const stored = await resolveStoredRefToBlob(payload);
  if (stored) return stored;
  if (payload.dataUrl) return dataUrlToBlob(payload.dataUrl);
  if (payload.src) {
    if (payload.src.startsWith('data:')) return dataUrlToBlob(payload.src);
    const src = stripImageRef(payload.src);
    if (src.startsWith('data:')) return dataUrlToBlob(src);
    const response = await fetch(src);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.blob();
  }
  throw new Error(t('errors.cannotReadImage'));
}

/** 对外入口：解析后统一补正 SVG 的 MIME，保证下载名/素材库/参考图走矢量路径。 */
export async function resolveImagePayloadToBlob(payload: ImageActionPayload): Promise<Blob> {
  const blob = await resolveImagePayloadToBlobRaw(payload);
  return normalizeResolvedBlob(blob);
}

function getDownloadName(payload: ImageActionPayload, blob: Blob): string {
  const rawName = payload.name?.trim() || payload.id || payload.assetId || payload.agentImageId || `nova-image-${Date.now()}`;
  const baseName = rawName.replace(/\.(?:png|jpe?g|webp|gif|svg|avif)$/i, '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 80) || 'nova-image';
  const ext = getAssetFileExtension(blob.type || payload.mimeType || 'image/png');
  return baseName.toLowerCase().endsWith(`.${ext}`) ? baseName : `${baseName}.${ext}`;
}

export async function downloadImagePayload(payload: ImageActionPayload): Promise<void> {
  const blob = await resolveImagePayloadToBlob(payload);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = getDownloadName(payload, blob);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  touchAssetSilently(payload.assetId);
}

export async function copyImagePayload(payload: ImageActionPayload): Promise<void> {
  const blob = await resolveImagePayloadToBlob(payload);
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error(t('errors.browserCopyImageUnsupported'));
  }
  const clipboardBlob = await getClipboardImageBlob(blob);
  await navigator.clipboard.write([new ClipboardItem({ [clipboardBlob.type || 'image/png']: clipboardBlob })]);
  touchAssetSilently(payload.assetId);
}

export async function addImagePayloadToAssets(payload: ImageActionPayload): Promise<{ asset: ImageAsset; alreadyExists: boolean }> {
  const blob = await resolveImagePayloadToBlob(payload);
  const existingAsset = await findImageAssetByBlob(blob);
  if (existingAsset) {
    await touchImageAsset(existingAsset.id);
    return { asset: existingAsset, alreadyExists: true };
  }
  const asset = await addImageAsset({
    blob,
    name: payload.name,
    sourceKind: payload.sourceKind,
    sourceLabel: payload.sourceLabel,
    sourceRef: payload.sourceRef || payload.id || payload.assetId || payload.agentImageId,
    prompt: payload.prompt,
    note: payload.note,
  });
  return { asset, alreadyExists: false };
}

export async function imagePayloadToRefData(
  payload: ImageActionPayload,
  overrides?: { id?: string; badge?: string },
): Promise<RefImageData> {
  const blob = await resolveImagePayloadToBlob(payload);
  const fileName = payload.name || payload.id || t('errors.refAssetFallbackName');
  const file = blob instanceof File
    ? blob
    : new File([blob], fileName, { type: blob.type || payload.mimeType || 'image/png' });
  const optimized = await prepareUploadImage(file);
  if (optimized.processedSize > MAX_REFERENCE_UPLOAD_SIZE_BYTES) {
    throw new Error(t('errors.refOverLimit', { name: fileName }));
  }
  return {
    id: overrides?.id || makeId('asset-ref'),
    name: optimized.name || fileName,
    dataUrl: optimized.dataUrl,
    mimeType: optimized.mimeType,
    badge: overrides?.badge || getOptimizationBadge(optimized.originalSize, optimized.processedSize, optimized.cacheHit),
  };
}

export async function applyImagePayloadAsReference(payload: ImageActionPayload): Promise<void> {
  const refImage = await imagePayloadToRefData(payload);
  touchAssetSilently(payload.assetId);
  window.dispatchEvent(new CustomEvent<UseAsImageReferenceDetail>(USE_AS_REFERENCE_EVENT, {
    detail: { refImages: [refImage] },
  }));
}

/**
 * 将标注后的图片（dataURL）连同构造好的提示词一起作为图生图参考发送到生图工作台。
 * 用于画笔标注编辑器：用户在图片上圈选区域并输入需求后，调用此函数跳转工作台。
 */
export async function applyAnnotatedImageAsReference(
  dataUrl: string,
  prompt: string,
  options?: { name?: string; badge?: string },
): Promise<void> {
  const file = new File(
    [dataUrlToBlob(dataUrl)],
    options?.name || t('errors.annotatedImageFilename'),
    { type: 'image/png' },
  );
  const optimized = await prepareUploadImage(file);
  if (optimized.processedSize > MAX_REFERENCE_UPLOAD_SIZE_BYTES) {
    throw new Error(t('errors.annotatedOverLimit'));
  }
  const refImage: RefImageData = {
    id: makeId('anno-ref'),
    name: optimized.name || options?.name || t('errors.annotatedImageName'),
    dataUrl: optimized.dataUrl,
    mimeType: optimized.mimeType,
    badge: options?.badge || t('errors.annotatedBadge'),
  };
  window.dispatchEvent(new CustomEvent<UseAsImageReferenceDetail>(USE_AS_REFERENCE_EVENT, {
    detail: { refImages: [refImage], prompt },
  }));
}

export async function runImageAction(
  action: 'download' | 'copy' | 'add-to-assets' | 'use-as-reference',
  payload: ImageActionPayload,
): Promise<void> {
  try {
    if (action === 'download') {
      await downloadImagePayload(payload);
      dispatchImageActionToast(t('errors.toastImageDownloaded'), 'success');
      return;
    }
    if (action === 'copy') {
      await copyImagePayload(payload);
      dispatchImageActionToast(t('errors.toastImageCopied'), 'success');
      return;
    }
    if (action === 'add-to-assets') {
      const result = await addImagePayloadToAssets(payload);
      dispatchImageActionToast(
        result.alreadyExists ? t('errors.toastAssetAlreadyExists') : t('errors.toastAssetAdded'),
        result.alreadyExists ? 'info' : 'success',
      );
      return;
    }
    await applyImagePayloadAsReference(payload);
    dispatchImageActionToast(t('errors.toastAddedAsReference'), 'success');
  } catch (error) {
    const message = error instanceof Error ? error.message : t('errors.imageActionFailed');
    dispatchImageActionToast(message.includes('Failed to fetch') ? t('errors.imageCorsSaveCopyBlocked') : message, 'error');
  }
}
