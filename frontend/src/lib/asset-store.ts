'use client';

import { getIntlLocale, getLocale, t } from '@/lib/i18n';
import { isLikelySvgMarkup } from '@/lib/svg-preview';

export type AssetSourceKind =
  | 'text-to-image'
  | 'image-to-image'
  | 'agent'
  | 'reverse-prompt'
  | 'gif'
  | 'upload'
  | 'random'
  | 'layout'
  | 'prompt-gallery'
  | 'manual';

export type AssetKind = 'image' | 'video' | 'audio' | 'text';

export interface DigitalHumanProfile {
  style: 'sales' | 'brand' | 'knowledge';
  extraPortraits: string[];
  voice: string;
}

export interface ImageAsset {
  id: string;
  kind?: 'image' | 'video' | 'audio';
  blobKey: string;
  hash: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  tags: string[];
  note: string;
  sourceKind: AssetSourceKind;
  sourceLabel: string;
  sourceRef?: string;
  prompt?: string;
  cache?: 'job' | 'canvas' | 'input';
  digitalHuman?: DigitalHumanProfile;
  voiceTranscript?: string;
  createdAt: number;
  updatedAt: number;
  lastUsedAt?: number;
}

export interface TextAsset {
  id: string;
  kind: 'text';
  hash: string;
  content: string;
  sizeBytes: number;
  sourceKind: AssetSourceKind;
  sourceLabel: string;
  sourceRef?: string;
  createdAt: number;
  updatedAt: number;
  lastUsedAt?: number;
}

export type AssetItem = ImageAsset | TextAsset;

export interface AssetBlobRecord {
  key: string;
  hash: string;
  blob: Blob;
  thumbnailBlob?: Blob;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  createdAt: number;
}

export interface AddImageAssetInput {
  blob: Blob;
  name?: string;
  tags?: string[];
  note?: string;
  sourceKind: AssetSourceKind;
  sourceLabel?: string;
  sourceRef?: string;
  prompt?: string;
  cache?: ImageAsset['cache'];
  digitalHuman?: DigitalHumanProfile;
  voiceTranscript?: string;
}

export interface UpdateImageAssetInput {
  name?: string;
  tags?: string[];
  note?: string;
  digitalHuman?: DigitalHumanProfile;
  voiceTranscript?: string;
}

export interface AddTextAssetInput {
  content: string;
  sourceKind: AssetSourceKind;
  sourceLabel?: string;
  sourceRef?: string;
}

const DB_NAME = 'nova-assets-db';
const DB_VERSION = 1;
const ASSETS_STORE = 'assets';
const BLOBS_STORE = 'asset-blobs';
const THUMB_MAX_SIDE = 512;

function now(): number {
  return Date.now();
}

function makeId(prefix = 'asset'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function hashBlob(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer.slice(0));
    return bufferToHex(digest);
  }
  let hash = 0x811c9dc5;
  const bytes = new Uint8Array(buffer);
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `fnv32-${blob.size}-${hash.toString(16).padStart(8, '0')}`;
}

async function hashText(text: string): Promise<string> {
  const normalized = text.trim();
  const encoder = new TextEncoder();
  const buffer = encoder.encode(normalized);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer.slice(0));
    return `text-${bufferToHex(digest)}`;
  }
  let hash = 0x811c9dc5;
  for (const byte of buffer) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `text-fnv32-${buffer.length}-${hash.toString(16).padStart(8, '0')}`;
}

function isTextAsset(asset: AssetItem | null | undefined): asset is TextAsset {
  return asset?.kind === 'text';
}

function isImageAsset(asset: AssetItem | null | undefined): asset is ImageAsset {
  return Boolean(asset) && asset?.kind !== 'text';
}

export function getAssetFileExtension(mimeType: string): string {
  const normalized = mimeType.toLowerCase();
  if (normalized.startsWith('audio/')) {
    if (normalized.includes('mpeg') || normalized.includes('mp3')) return 'mp3';
    if (normalized.includes('mp4')) return 'm4a';
    return normalized.split('/')[1].split(';')[0];
  }
  if (normalized.startsWith('video/')) {
    if (normalized.includes('quicktime')) return 'mov';
    return normalized.split('/')[1].split(';')[0];
  }
  if (normalized.includes('jpeg')) return 'jpg';
  if (normalized.includes('png')) return 'png';
  if (normalized.includes('webp')) return 'webp';
  if (normalized.includes('svg')) return 'svg';
  if (normalized.includes('gif')) return 'gif';
  if (normalized.includes('avif')) return 'avif';
  return 'png';
}

function sanitizeTags(tags?: string[]): string[] {
  if (!tags) return [];
  const unique = new Set<string>();
  for (const raw of tags) {
    const tag = raw.trim();
    if (tag) unique.add(tag);
  }
  return Array.from(unique);
}

function loadImageFromObjectUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t('assets.errors.imageReadFailed')));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

/** SVG 保留原 blob 作为缩略图，避免 canvas 栅格化后丢失矢量信息。 */
function isSvgBlob(blob: Blob | null | undefined): boolean {
  return Boolean(blob && /image\/svg\+xml|\bsvg\b/i.test(blob.type));
}

/** 部分来源（剪贴板、后端裸文本）给的 Blob 没有 MIME，按内容补正成 SVG。 */
async function normalizeImageBlob(blob: Blob): Promise<Blob> {
  if (blob.type) return blob;
  if (typeof blob.slice !== 'function' || typeof blob.text !== 'function') return blob;
  try {
    const headText = await blob.slice(0, 1024).text();
    if (isLikelySvgMarkup(headText)) {
      return new Blob([blob], { type: 'image/svg+xml' });
    }
  } catch {
    // 读取失败时按原 blob 处理。
  }
  return blob;
}

async function isSvgAssetBlob(asset: ImageAsset, blob: Blob | null | undefined): Promise<boolean> {
  if (!blob) return false;
  if (/image\/svg\+xml|\bsvg\b/i.test(asset.mimeType) || isSvgBlob(blob)) return true;
  if (typeof blob.slice !== 'function' || typeof blob.text !== 'function') return false;
  try {
    return isLikelySvgMarkup(await blob.slice(0, 1024).text());
  } catch {
    return false;
  }
}

async function getImageDimensionsAndThumbnail(blob: Blob): Promise<{
  width?: number;
  height?: number;
  thumbnailBlob?: Blob;
}> {
  if (typeof document === 'undefined') return {};
  // addImageAsset 已用 normalizeImageBlob 给无 MIME 的 SVG 补正类型。
  if (isSvgBlob(blob)) return {};
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageFromObjectUrl(url);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return {};

    const scale = Math.min(1, THUMB_MAX_SIDE / Math.max(width, height));
    const thumbWidth = Math.max(1, Math.round(width * scale));
    const thumbHeight = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = thumbWidth;
    canvas.height = thumbHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { width, height };
    ctx.drawImage(img, 0, 0, thumbWidth, thumbHeight);
    const thumbnailBlob = await canvasToBlob(canvas, 'image/webp', 0.82);
    return { width, height, thumbnailBlob: thumbnailBlob || undefined };
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}

function openAssetsDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      // 备份导入等版本变更流程需要关闭连接时主动释放，避免对方被 blocked。
      db.onversionchange = () => { try { db.close(); } catch { /* ignore */ } };
      resolve(db);
    };
    req.onupgradeneeded = event => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(ASSETS_STORE)) {
        const store = db.createObjectStore(ASSETS_STORE, { keyPath: 'id' });
        store.createIndex('hash', 'hash', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(BLOBS_STORE)) {
        db.createObjectStore(BLOBS_STORE, { keyPath: 'key' });
      }
    };
  });
}

function getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise(resolve => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => resolve([]);
  });
}

function getFromStore<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | null> {
  return new Promise(resolve => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve((req.result as T) || null);
    req.onerror = () => resolve(null);
  });
}

async function putAssetAndBlob(asset: AssetItem, blobRecord: AssetBlobRecord | null): Promise<void> {
  const db = await openAssetsDB();
  if (!db) throw new Error(t('assets.errors.idbUnsupported'));
  return new Promise((resolve, reject) => {
    const tx = db.transaction([ASSETS_STORE, BLOBS_STORE], 'readwrite');
    if (blobRecord) tx.objectStore(BLOBS_STORE).put(blobRecord);
    tx.objectStore(ASSETS_STORE).put(asset);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => {
      const error = tx.error || new Error(t('assets.errors.dbWriteFailed'));
      db.close();
      reject(error);
    };
  });
}

export async function addImageAsset(input: AddImageAssetInput): Promise<ImageAsset> {
  const sourceBlob = await normalizeImageBlob(input.blob);
  const mimeType = sourceBlob.type || 'image/png';
  const kind = mimeType.startsWith('audio/') ? 'audio' : mimeType.startsWith('video/') ? 'video' : 'image';
  const hash = await hashBlob(sourceBlob);
  const key = hash;
  const createdAt = now();
  const db = await openAssetsDB();
  if (!db) {
    throw new Error(t('assets.errors.idbUnsupported'));
  }

  let existingBlob: AssetBlobRecord | null = null;
  let existingAssets: AssetItem[] = [];
  existingBlob = await getFromStore<AssetBlobRecord>(db, BLOBS_STORE, key);
  existingAssets = await getAllFromStore<AssetItem>(db, ASSETS_STORE);
  db.close();

  const sameSourceAsset = existingAssets.filter(isImageAsset).find(asset =>
    asset.hash === hash &&
    asset.cache === input.cache &&
    asset.sourceKind === input.sourceKind &&
    asset.sourceRef &&
    asset.sourceRef === input.sourceRef
  );
  if (sameSourceAsset) {
    const updated: ImageAsset = {
      ...sameSourceAsset,
      lastUsedAt: createdAt,
      updatedAt: createdAt,
      tags: sanitizeTags([...sameSourceAsset.tags, ...(input.tags || [])]),
      note: input.note || sameSourceAsset.note,
      digitalHuman: input.digitalHuman ?? sameSourceAsset.digitalHuman,
      voiceTranscript: input.voiceTranscript ?? sameSourceAsset.voiceTranscript,
    };
    await putAssetAndBlob(updated, null);
    return updated;
  }

  const dimensions: { width?: number; height?: number; thumbnailBlob?: Blob } = existingBlob
    ? { width: existingBlob.width, height: existingBlob.height }
    : kind === 'image' ? await getImageDimensionsAndThumbnail(sourceBlob) : {};
  const blobRecord: AssetBlobRecord | null = existingBlob
    ? null
    : {
      key,
      hash,
      blob: sourceBlob,
      thumbnailBlob: dimensions.thumbnailBlob,
      mimeType,
      sizeBytes: sourceBlob.size,
      width: dimensions.width,
      height: dimensions.height,
      createdAt,
    };

  const asset: ImageAsset = {
    id: makeId(),
    kind,
    blobKey: key,
    hash,
    name: input.name?.trim() || t('assets.errors.defaultNamePrefix', { time: new Date(createdAt).toLocaleString(getIntlLocale(getLocale())) }),
    mimeType,
    sizeBytes: sourceBlob.size,
    width: dimensions.width,
    height: dimensions.height,
    tags: sanitizeTags(input.tags),
    note: input.note?.trim() || '',
    sourceKind: input.sourceKind,
    sourceLabel: input.sourceLabel || getSourceKindLabel(input.sourceKind),
    sourceRef: input.sourceRef,
    prompt: input.prompt,
    cache: input.cache,
    digitalHuman: input.digitalHuman,
    voiceTranscript: input.voiceTranscript,
    createdAt,
    updatedAt: createdAt,
    lastUsedAt: createdAt,
  };
  await putAssetAndBlob(asset, blobRecord);
  return asset;
}

export async function addTextAsset(input: AddTextAssetInput): Promise<TextAsset> {
  const content = input.content.trim();
  if (!content) throw new Error(t('assets.errors.promptEmpty'));
  const hash = await hashText(content);
  const createdAt = now();
  const db = await openAssetsDB();
  if (!db) {
    throw new Error(t('assets.errors.idbUnsupported'));
  }

  const assets = await getAllFromStore<AssetItem>(db, ASSETS_STORE);
  db.close();
  const existing = assets.find(asset => isTextAsset(asset) && asset.hash === hash);
  if (existing && isTextAsset(existing)) {
    const updated: TextAsset = {
      ...existing,
      lastUsedAt: createdAt,
      updatedAt: createdAt,
    };
    await putAssetAndBlob(updated, null);
    return updated;
  }

  const asset: TextAsset = {
    id: makeId('text-asset'),
    kind: 'text',
    hash,
    content,
    sizeBytes: new TextEncoder().encode(content).byteLength,
    sourceKind: input.sourceKind,
    sourceLabel: input.sourceLabel || getSourceKindLabel(input.sourceKind),
    sourceRef: input.sourceRef,
    createdAt,
    updatedAt: createdAt,
    lastUsedAt: createdAt,
  };
  await putAssetAndBlob(asset, null);
  return asset;
}

/** 更新文本素材内容（重算 hash/体积），用于构图规范编辑后回写原素材 */
export async function updateTextAssetContent(assetId: string, content: string): Promise<TextAsset> {
  const trimmed = content.trim();
  if (!trimmed) throw new Error(t('assets.errors.promptEmpty'));
  const current = await getTextAsset(assetId);
  if (!current) throw new Error(t('assets.errors.notFound'));
  const hash = await hashText(trimmed);
  const db = await openAssetsDB();
  if (!db) throw new Error(t('assets.errors.idbUnsupported'));
  const assets = await getAllFromStore<AssetItem>(db, ASSETS_STORE);
  db.close();
  const clash = assets.find(asset => isTextAsset(asset) && asset.id !== assetId && asset.hash === hash);
  if (clash) throw new Error(t('assets.errors.duplicateContent'));
  const updated: TextAsset = {
    ...current,
    hash,
    content: trimmed,
    sizeBytes: new TextEncoder().encode(trimmed).byteLength,
    updatedAt: now(),
  };
  await putAssetAndBlob(updated, null);
  return updated;
}



export async function findImageAssetByBlob(blob: Blob): Promise<ImageAsset | null> {
  const hash = await hashBlob(blob);
  const db = await openAssetsDB();
  if (!db) return null;
  const assets = await getAllFromStore<AssetItem>(db, ASSETS_STORE);
  db.close();
  return assets.filter(isImageAsset).find(asset => !asset.cache && asset.hash === hash) || null;
}

export async function listAssets(kind?: AssetKind, options?: { cache?: ImageAsset['cache']; includeCache?: boolean }): Promise<AssetItem[]> {
  const db = await openAssetsDB();
  if (!db) return [];
  const assets = await getAllFromStore<AssetItem>(db, ASSETS_STORE);
  db.close();
  return assets
    .filter(asset => {
      if (isImageAsset(asset) && (options?.cache ? asset.cache !== options.cache : !options?.includeCache && asset.cache)) return false;
      if (!kind) return true;
      if (kind === 'text') return isTextAsset(asset);
      return isImageAsset(asset) && (
        asset.kind === 'audio' || asset.mimeType.startsWith('audio/') ? 'audio' :
        asset.kind === 'video' || asset.mimeType.startsWith('video/') ? 'video' : 'image'
      ) === kind;
    })
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function listImageAssets(): Promise<ImageAsset[]> {
  const assets = await listAssets('image');
  return assets.filter(isImageAsset);
}

export async function listTextAssets(): Promise<TextAsset[]> {
  const assets = await listAssets('text');
  return assets.filter(isTextAsset);
}

export async function getImageAsset(assetId: string): Promise<ImageAsset | null> {
  const db = await openAssetsDB();
  if (!db) return null;
  const asset = await getFromStore<AssetItem>(db, ASSETS_STORE, assetId);
  db.close();
  return isImageAsset(asset) ? asset : null;
}

export async function getTextAsset(assetId: string): Promise<TextAsset | null> {
  const db = await openAssetsDB();
  if (!db) return null;
  const asset = await getFromStore<AssetItem>(db, ASSETS_STORE, assetId);
  db.close();
  return isTextAsset(asset) ? asset : null;
}

export async function getAssetBlob(assetId: string): Promise<Blob | null> {
  const asset = await getImageAsset(assetId);
  if (!asset) return null;
  const db = await openAssetsDB();
  if (!db) return null;
  const record = await getFromStore<AssetBlobRecord>(db, BLOBS_STORE, asset.blobKey);
  db.close();
  return record?.blob || null;
}

export async function getAssetThumbnailBlob(asset: ImageAsset): Promise<Blob | null> {
  const db = await openAssetsDB();
  if (!db) return null;
  const record = await getFromStore<AssetBlobRecord>(db, BLOBS_STORE, asset.blobKey);
  db.close();
  // SVG 缩略图直接复用原文件：浏览器画 <img> 时依然按路径渲染，卡片也是矢量。
  if (await isSvgAssetBlob(asset, record?.blob)) return record?.blob || null;
  return record?.thumbnailBlob || record?.blob || null;
}

export async function updateImageAsset(assetId: string, input: UpdateImageAssetInput): Promise<void> {
  const current = await getImageAsset(assetId);
  if (!current) throw new Error(t('assets.errors.notFound'));
  const updated: ImageAsset = {
    ...current,
    name: input.name?.trim() || current.name,
    tags: input.tags ? sanitizeTags(input.tags) : current.tags,
    note: typeof input.note === 'string' ? input.note : current.note,
    digitalHuman: input.digitalHuman ?? current.digitalHuman,
    voiceTranscript: input.voiceTranscript ?? current.voiceTranscript,
    updatedAt: now(),
  };
  await putAssetAndBlob(updated, null);
}

export async function touchImageAsset(assetId: string): Promise<void> {
  const current = await getImageAsset(assetId);
  if (!current) return;
  await putAssetAndBlob({ ...current, lastUsedAt: now(), updatedAt: now() }, null);
}

export async function touchAsset(assetId: string): Promise<void> {
  const db = await openAssetsDB();
  if (!db) return;
  const asset = await getFromStore<AssetItem>(db, ASSETS_STORE, assetId);
  db.close();
  if (!asset) return;
  await putAssetAndBlob({ ...asset, lastUsedAt: now(), updatedAt: now() }, null);
}

export async function deleteAsset(assetId: string): Promise<void> {
  const db = await openAssetsDB();
  if (!db) throw new Error(t('assets.errors.idbUnsupported'));
  const asset = await getFromStore<AssetItem>(db, ASSETS_STORE, assetId);
  if (!asset) {
    db.close();
    throw new Error(t('assets.errors.notFound'));
  }
  const assets = await getAllFromStore<AssetItem>(db, ASSETS_STORE);
  const shouldDeleteBlob = isImageAsset(asset) && assets.filter(item => isImageAsset(item) && item.id !== assetId && item.blobKey === asset.blobKey).length === 0;
  return new Promise((resolve, reject) => {
    const tx = db.transaction([ASSETS_STORE, BLOBS_STORE], 'readwrite');
    tx.objectStore(ASSETS_STORE).delete(assetId);
    if (isImageAsset(asset) && shouldDeleteBlob) tx.objectStore(BLOBS_STORE).delete(asset.blobKey);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => {
      const error = tx.error || new Error(t('assets.errors.deleteFailed'));
      db.close();
      reject(error);
    };
  });
}

export async function deleteImageAsset(assetId: string): Promise<void> {
  await deleteAsset(assetId);
}

export function getSourceKindLabel(kind: AssetSourceKind): string {
  switch (kind) {
    case 'text-to-image': return t('assets.sourceKinds.text-to-image');
    case 'image-to-image': return t('assets.sourceKinds.image-to-image');
    case 'agent': return t('assets.sourceKinds.agent');
    case 'reverse-prompt': return t('assets.sourceKinds.reverse-prompt');
    case 'gif': return t('assets.sourceKinds.gif');
    case 'upload': return t('assets.sourceKinds.upload');
    case 'random': return t('assets.sourceKinds.random');
    case 'layout': return t('assets.sourceKinds.layout');
    case 'prompt-gallery': return t('assets.sourceKinds.prompt-gallery');
    case 'manual': return t('assets.sourceKinds.manual');
    default: return t('assets.sourceKinds.default');
  }
}

export function formatAssetSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return t('assets.errors.unknownSize');
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / 1024 / 1024).toFixed(2)} MB`;
}
