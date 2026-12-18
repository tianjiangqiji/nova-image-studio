'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  FileArchive,
  FileText,
  Grid3X3,
  HardDrive,
  ImageIcon,
  ImagePlus,
  Loader2,
  Music,
  Pencil,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import JSZip from 'jszip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ConfirmDialog } from '@/components/workspace/dialogs/ConfirmDialog';
import { HistoryImagePreview } from '@/components/workspace/results/HistoryImagePreview';
import { useImageLazyLoad } from '@/hooks/useImageLazyLoad';
import {
  addImageAsset,
  addTextAsset,
  deleteAsset,
  formatAssetSize,
  getAssetBlob,
  getAssetFileExtension,
  getAssetThumbnailBlob,
  getSourceKindLabel,
  listAssets,
  updateImageAsset,
  type AssetItem,
  type AssetKind,
  type AssetSourceKind,
  type ImageAsset,
  type TextAsset,
} from '@/lib/asset-store';
import { generateAssetMetadata, type AssetMetadataSuggestion } from '@/lib/asset-metadata-client';
import { dispatchImageActionToast, dispatchLayoutSpecEdit, runImageAction, type ImageActionPayload } from '@/lib/image-actions';
import { loadJsonFromStorage, saveJsonToStorage } from '@/lib/settings-storage';
import { requireDefaultConfiguredTextModel } from '@/lib/model-endpoints';
import { svgBlobToPngDataUrl } from '@/lib/svg-raster';
import { prepareUploadImage } from '@/lib/upload-image-cache';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';

interface AssetsWorkspaceProps {
  wideMode?: boolean;
  active?: boolean;
  agentTask?: AgentWorkbenchBinding;
  space?: boolean;
  onUseProfile?: (asset: ImageAsset) => void;
}

const SETTINGS_KEY = 'nova-assets-settings';
const PAGE_SIZE = 48;
const PROMPT_TAG = '提示词';
const SORT_OPTIONS: Array<{ value: 'newest' | 'oldest' | 'used'; labelKey: 'assets.sortNewest' | 'assets.sortOldest' | 'assets.sortUsed' }> = [
  { value: 'newest', labelKey: 'assets.sortNewest' },
  { value: 'oldest', labelKey: 'assets.sortOldest' },
  { value: 'used', labelKey: 'assets.sortUsed' },
];
const VIEW_SIZE_OPTIONS: Array<{ value: AssetViewSize; labelKey: 'assets.viewCompact' | 'assets.viewNormal' | 'assets.viewLarge' }> = [
  { value: 'compact', labelKey: 'assets.viewCompact' },
  { value: 'normal', labelKey: 'assets.viewNormal' },
  { value: 'large', labelKey: 'assets.viewLarge' },
];
type AssetViewSize = 'compact' | 'normal' | 'large';
type AssetSettings = { sort: 'newest' | 'oldest' | 'used'; viewSize: AssetViewSize };
type LibraryFilter = '' | AssetKind | 'profile' | 'voice';

const LIBRARY_FILTERS: { value: LibraryFilter; zh: string; en: string }[] = [
  { value: '', zh: '我的素材', en: 'All assets' },
  { value: 'image', zh: '图片', en: 'Images' },
  { value: 'video', zh: '视频', en: 'Videos' },
  { value: 'audio', zh: '音频', en: 'Audio' },
  { value: 'text', zh: '提示词', en: 'Prompts' },
  { value: 'profile', zh: '数字人', en: 'Digital humans' },
  { value: 'voice', zh: '我的声音', en: 'My voices' },
];

export function loadAssetSettings(): AssetSettings {
  if (typeof window === 'undefined') return { sort: 'newest', viewSize: 'normal' };
  const saved = loadJsonFromStorage<AssetSettings>(SETTINGS_KEY);
  return {
    sort: saved.sort === 'oldest' || saved.sort === 'used' ? saved.sort : 'newest',
    viewSize: saved.viewSize === 'compact' || saved.viewSize === 'large' ? saved.viewSize : 'normal',
  };
}

function splitTags(input: string): string[] {
  return input.split(/[,\s，、]+/).map(tag => tag.trim()).filter(Boolean);
}

function isTextAsset(asset: AssetItem): asset is TextAsset {
  return asset.kind === 'text';
}

function isMediaAsset(asset: AssetItem): asset is ImageAsset {
  return asset.kind !== 'text';
}

function getMediaKind(asset: ImageAsset): Exclude<AssetKind, 'text'> {
  if (asset.kind === 'audio' || asset.mimeType.startsWith('audio/')) return 'audio';
  if (asset.kind === 'video' || asset.mimeType.startsWith('video/')) return 'video';
  return 'image';
}

function isImageAsset(asset: AssetItem): asset is ImageAsset {
  return isMediaAsset(asset) && getMediaKind(asset) === 'image';
}

function uniqueTags(assets: AssetItem[], locale: string): string[] {
  const tags = new Set<string>();
  let hasTextAsset = false;
  for (const asset of assets) {
    if (isTextAsset(asset)) {
      hasTextAsset = true;
      continue;
    }
    for (const tag of asset.tags) tags.add(tag);
  }
  const imageTags = Array.from(tags).sort((a, b) => a.localeCompare(b, locale === 'zh-CN' ? 'zh-Hans-CN' : 'en'));
  return hasTextAsset ? [PROMPT_TAG, ...imageTags.filter(tag => tag !== PROMPT_TAG)] : imageTags;
}

function makePayload(asset: ImageAsset): ImageActionPayload {
  return {
    id: asset.id,
    name: asset.name,
    assetId: asset.id,
    mimeType: asset.mimeType,
    sourceKind: asset.sourceKind,
    sourceLabel: asset.sourceLabel,
    sourceRef: asset.sourceRef || asset.id,
    prompt: asset.prompt,
    note: asset.note,
  };
}

function getZipEntryName(asset: ImageAsset): string {
  const safeName = (asset.name || asset.id).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 80) || asset.id;
  const ext = getAssetFileExtension(asset.mimeType);
  return safeName.toLowerCase().endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`;
}

async function prepareAssetMetadataImage(asset: ImageAsset, blob: Blob): Promise<string> {
  // 视觉模型不接受 image/svg+xml，先把 SVG 光栅化成 1K PNG 再送模型。
  // 位图素材仍走原来的 prepareUploadImage，避免改变缓存与压缩行为。
  const svgPng = await svgBlobToPngDataUrl(blob, 1024);
  if (svgPng) return svgPng;
  const prepared = await prepareUploadImage(new File([blob], getZipEntryName(asset), { type: asset.mimeType || blob.type || 'image/png' }));
  return prepared.dataUrl;
}

function getTextEntryName(asset: TextAsset): string {
  const content = asset.content.trim().split(/\s+/).join('-').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
  return `${content || asset.id}.txt`;
}

function matchesAsset(asset: AssetItem, query: string, tag: string, source: string, kind: LibraryFilter): boolean {
  if (kind === 'profile' && (!isMediaAsset(asset) || !asset.digitalHuman)) return false;
  if (kind === 'voice' && (!isMediaAsset(asset) || getMediaKind(asset) !== 'audio' || (asset.voiceTranscript === undefined && !asset.tags.some(tag => tag === '声音样本' || tag === 'Voice sample')))) return false;
  if (kind && kind !== 'profile' && kind !== 'voice' && (isTextAsset(asset) ? 'text' : getMediaKind(asset)) !== kind) return false;
  if (tag === PROMPT_TAG && !isTextAsset(asset)) return false;
  if (tag && tag !== PROMPT_TAG && (!isMediaAsset(asset) || !asset.tags.includes(tag))) return false;
  if (source && asset.sourceKind !== source) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (isTextAsset(asset)) {
    return [
      asset.content,
      asset.sourceLabel,
      asset.sourceRef || '',
    ].some(value => value.toLowerCase().includes(q));
  }
  return [
    asset.name,
    asset.note,
    asset.sourceLabel,
    asset.sourceRef || '',
    asset.prompt || '',
    asset.voiceTranscript || '',
    asset.tags.join(' '),
  ].some(value => value.toLowerCase().includes(q));
}

function useDebouncedValue(value: string, delay: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function StorageEstimate({ totalBytes }: { totalBytes: number }) {
  const { t: tr } = useI18n();
  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (navigator.storage?.estimate) {
      void navigator.storage.estimate().then(value => {
        if (!cancelled) setEstimate({ usage: value.usage, quota: value.quota });
      });
    }
    return () => { cancelled = true; };
  }, [totalBytes]);

  const usage = estimate?.usage;
  const quota = estimate?.quota;
  const lowSpace = typeof usage === 'number' && typeof quota === 'number' && quota > 0
    && (usage / quota >= 0.9 || quota - usage <= 250 * 1024 * 1024);
  const browserUsage = usage && quota
    ? tr('assets.browserUsage', {
        usage: (usage / 1024 / 1024).toFixed(0),
        quota: (quota / 1024 / 1024).toFixed(0),
      })
    : '';

  return (
    <span className={cn('inline-flex items-center gap-1 text-xs', lowSpace ? 'text-warning' : 'text-muted-foreground')}>
      <HardDrive className="h-3.5 w-3.5" />
      {tr('assets.storageSummary', { size: formatAssetSize(totalBytes) })}{browserUsage}
      {lowSpace && <span className="font-medium">{tr('assets.lowSpaceWarning')}</span>}
    </span>
  );
}

function AssetThumbnail({
  asset,
  viewSize,
  onPreview,
  space,
}: {
  asset: ImageAsset;
  viewSize: AssetViewSize;
  onPreview: () => void;
  space: boolean;
}) {
  const lazyLoad = useImageLazyLoad<HTMLButtonElement>({ rootMargin: '300px' });
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const kind = getMediaKind(asset);

  useEffect(() => {
    if (!lazyLoad.isVisible) return;
    let cancelled = false;
    let objectUrl: string | null = null;

    if (kind === 'audio') return;
    const loader = kind === 'image' ? getAssetThumbnailBlob(asset) : getAssetBlob(asset.id);
    void loader.then(blob => {
      if (!blob || cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setThumbUrl(objectUrl);
    });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset, kind, lazyLoad.isVisible]);

  const { elementRef, isLoaded, handleImageLoad } = lazyLoad;

  return (
    <button
      ref={elementRef}
      type="button"
      onClick={onPreview}
      aria-label={asset.name}
      className={cn('relative block w-full overflow-hidden bg-muted', space && viewSize !== 'large' ? 'nova-media-preview aspect-[16/10]' : 'aspect-square')}
    >
      {kind === 'audio' ? (
        <div className="grid h-full w-full place-items-center bg-gradient-to-br from-primary/15 to-transparent text-primary"><Music className="size-9" strokeWidth={1.5} /></div>
      ) : thumbUrl && kind === 'video' ? (
        <video src={thumbUrl} muted playsInline preload="metadata" className="h-full w-full object-cover" />
      ) : thumbUrl ? (
        <img
          src={thumbUrl}
          alt={asset.name}
          className="h-full w-full object-cover transition-opacity"
          loading="lazy"
          onLoad={handleImageLoad}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted-foreground">
          {kind === 'video' ? <Video className="size-7 opacity-50" /> : <ImageIcon className={cn('opacity-50', viewSize === 'compact' ? 'h-5 w-5' : 'h-7 w-7')} />}
        </div>
      )}
      {kind === 'image' && !isLoaded && thumbUrl && (
        <div className="absolute inset-0 animate-pulse bg-gradient-to-r from-muted via-muted/50 to-muted" />
      )}
    </button>
  );
}

function AssetMediaPreview({ asset }: { asset: AssetItem }) {
  const { t, locale } = useI18n();
  const [url, setUrl] = useState<string | null | undefined>();
  useEffect(() => {
    if (isTextAsset(asset)) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    void getAssetBlob(asset.id).then(blob => {
      if (cancelled) return;
      objectUrl = blob ? URL.createObjectURL(blob) : null;
      setUrl(objectUrl);
    }).catch(() => {
      if (!cancelled) setUrl(null);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset]);
  if (isTextAsset(asset)) return <p className="max-h-[65vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-muted/50 p-4 text-sm leading-relaxed">{asset.content}</p>;
  return (
    <div className="grid min-h-36 place-items-center gap-4 rounded-xl bg-muted/30 p-4">
      {url ? getMediaKind(asset) === 'audio' ? (
        <div className="grid w-full justify-items-center gap-4">
          <Music className="size-12 text-muted-foreground" />
          <audio src={url} controls className="w-full max-w-md" />
          {asset.voiceTranscript && <p className="max-h-40 overflow-auto whitespace-pre-wrap text-sm text-muted-foreground">{asset.voiceTranscript}</p>}
        </div>
      ) : <video src={url} controls playsInline className="max-h-[65vh] w-full rounded-lg" /> : url === null ? (
        <p role="alert" className="text-sm text-muted-foreground">{t('assets.errors.cannotReadBlob')}</p>
      ) : (
        <span className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{locale === 'en' ? 'Loading preview…' : '正在加载预览…'}</span>
      )}
      {asset.note && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{asset.note}</p>}
      {asset.tags.length > 0 && <div className="flex flex-wrap gap-1">{asset.tags.map(tag => <Badge key={tag} variant="outline">{tag}</Badge>)}</div>}
      <span className="text-xs text-muted-foreground">{t('assets.storageSummary', { size: formatAssetSize(asset.sizeBytes) })}</span>
    </div>
  );
}

export function AssetsWorkspace({ wideMode = false, active = true, agentTask, space = false, onUseProfile }: AssetsWorkspaceProps) {
  const { t: tr, locale } = useI18n();
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const appliedTaskIds = useRef(new Set<string>());
  const debouncedQuery = useDebouncedValue(query, 180);
  const [selectedTag, setSelectedTag] = useState('');
  const [selectedSource, setSelectedSource] = useState('');
  const [kindFilter, setKindFilter] = useState<LibraryFilter>('');
  const libraryFilter = space ? kindFilter : '';
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [sort, setSort] = useState<'newest' | 'oldest' | 'used'>(() => loadAssetSettings().sort);
  const [viewSize, setViewSize] = useState<AssetViewSize>(() => loadAssetSettings().viewSize);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [previewImages, setPreviewImages] = useState<string[]>([]);
  const [previewPayloads, setPreviewPayloads] = useState<ImageActionPayload[]>([]);
  const [previewAsset, setPreviewAsset] = useState<AssetItem | null>(null);
  const [editingAsset, setEditingAsset] = useState<ImageAsset | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssetItem | null>(null);
  const [deleteSelectedOpen, setDeleteSelectedOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [selectedAssetIds, setSelectedAssetIds] = useState<Set<string>>(new Set());
  const [packing, setPacking] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [sourcePopoverOpen, setSourcePopoverOpen] = useState(false);
  const [sortPopoverOpen, setSortPopoverOpen] = useState(false);
  const [metadataGenerating, setMetadataGenerating] = useState(false);
  const [metadataSuggestion, setMetadataSuggestion] = useState<AssetMetadataSuggestion | null>(null);
  const [editName, setEditName] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editNote, setEditNote] = useState('');
  const [textDialogOpen, setTextDialogOpen] = useState(false);
  const [textContent, setTextContent] = useState('');
  const fullObjectUrlsRef = useRef<string[]>([]);
  const previewRequest = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const tagDragRef = useRef({ pointerId: -1, startX: 0, scrollLeft: 0, dragged: false });

  const revokeFullObjectUrls = useCallback(() => {
    previewRequest.current++;
    for (const url of fullObjectUrlsRef.current) URL.revokeObjectURL(url);
    fullObjectUrlsRef.current = [];
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    const nextAssets = await listAssets();
    setAssets(nextAssets);
    setLoading(false);
  }, []);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!agentTask || appliedTaskIds.current.has(agentTask.task.id)) return;
    appliedTaskIds.current.add(agentTask.task.id);
    setQuery(agentTask.task.query || '');
    const content = agentTask.task.parameters?.content;
    if (agentTask.task.action === 'save' && typeof content === 'string' && agentTask.task.status !== 'completed') {
      setTextContent(content);
      setTextDialogOpen(true);
    }
    if (agentTask.task.status === 'pending') agentTask.onUpdate({ status: 'review' });
  }, [agentTask]);
  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);

  useEffect(() => {
    saveJsonToStorage(SETTINGS_KEY, { sort, viewSize });
  }, [sort, viewSize]);

  const filteredAssets = useMemo(() => {
    const filtered = assets.filter(asset => matchesAsset(asset, debouncedQuery, selectedTag, selectedSource, libraryFilter));
    if (sort === 'oldest') {
      return filtered.sort((a, b) => a.createdAt - b.createdAt);
    }
    if (sort === 'used') {
      return filtered.sort((a, b) => (b.lastUsedAt || b.updatedAt || b.createdAt) - (a.lastUsedAt || a.updatedAt || a.createdAt));
    }
    return filtered.sort((a, b) => b.createdAt - a.createdAt);
  }, [assets, debouncedQuery, selectedSource, selectedTag, sort, libraryFilter]);

  const visibleAssets = useMemo(() => filteredAssets.slice(0, visibleCount), [filteredAssets, visibleCount]);
  useEffect(() => {
    if (!active) return;
    setPreviewIndex(null);
    revokeFullObjectUrls();
    setPreviewImages([]);
    setPreviewAsset(null);
    setPreviewPayloads([]);
  }, [active, revokeFullObjectUrls, visibleAssets]);

  useEffect(() => {
    if (!active) {
      revokeFullObjectUrls();
      setPreviewImages([]);
      setPreviewIndex(null);
      setPreviewAsset(null);
      setPreviewPayloads([]);
    }
  }, [active, revokeFullObjectUrls]);

  useEffect(() => () => revokeFullObjectUrls(), [revokeFullObjectUrls]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [debouncedQuery, selectedSource, selectedTag, sort, libraryFilter]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const allTags = useMemo(() => uniqueTags(assets, locale), [assets, locale]);
  const sources = useMemo<AssetSourceKind[]>(() => Array.from(new Set(assets.map(asset => asset.sourceKind))).sort(), [assets]);
  const totalBytes = useMemo(() => {
    const seen = new Set<string>();
    let total = 0;
    for (const asset of assets) {
      if (isMediaAsset(asset)) {
        if (seen.has(asset.blobKey)) continue;
        seen.add(asset.blobKey);
      }
      total += asset.sizeBytes || 0;
    }
    return total;
  }, [assets]);
  const selectedCount = selectedAssetIds.size;
  const allVisibleSelected = visibleAssets.length > 0 && visibleAssets.every(asset => selectedAssetIds.has(asset.id));
  const selectedSourceLabel = selectedSource ? getSourceKindLabel(selectedSource as AssetSourceKind) : tr('assets.allSources');
  const sortOption = SORT_OPTIONS.find(option => option.value === sort);
  const sortLabel = sortOption ? tr(sortOption.labelKey) : tr('assets.sortNewest');

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setSelectedAssetIds(prev => {
      const validIds = new Set(assets.map(asset => asset.id));
      const next = new Set(Array.from(prev).filter(id => validIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [assets]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const openPreview = useCallback(async (asset: AssetItem) => {
    revokeFullObjectUrls();
    setPreviewIndex(null);
    setPreviewImages([]);
    setPreviewPayloads([]);
    if (!isImageAsset(asset)) {
      setPreviewAsset(asset);
      return;
    }
    setPreviewAsset(null);
    const request = previewRequest.current;
    const imageAssets = visibleAssets.filter(isImageAsset);
    const entries = await Promise.all(imageAssets.map(async item => ({ item, blob: await getAssetBlob(item.id).catch(() => null) })));
    if (request !== previewRequest.current) return;
    const available = entries.flatMap(entry => entry.blob ? [{ item: entry.item, blob: entry.blob }] : []);
    const index = available.findIndex(entry => entry.item.id === asset.id);
    if (index < 0) {
      dispatchImageActionToast(tr('assets.errors.cannotReadBlob'), 'error');
      return;
    }
    const urls = available.map(entry => URL.createObjectURL(entry.blob));
    fullObjectUrlsRef.current = urls;
    setPreviewImages(urls);
    setPreviewPayloads(available.map(entry => makePayload(entry.item)));
    setPreviewIndex(index);
  }, [revokeFullObjectUrls, visibleAssets, tr]);

  const closePreview = useCallback(() => {
    setPreviewIndex(null);
    revokeFullObjectUrls();
    setPreviewImages([]);
    setPreviewPayloads([]);
    setPreviewAsset(null);
  }, [revokeFullObjectUrls]);

  const handleImportFiles = useCallback(async (files?: FileList | File[]) => {
    const localImages = files ? Array.from(files).filter(file => space ? /^(image|video|audio)\//.test(file.type) : file.type.startsWith('image/')) : undefined;
    const sessionImages = files ? [] : agentTask?.images || [];
    if (!localImages?.length && !sessionImages.length) {
      dispatchImageActionToast(tr('assets.toastSelectImage'), 'error');
      return;
    }
    setImporting(true);
    agentTask?.onUpdate({ status: 'running', error: undefined });
    try {
      const images = localImages ?? await Promise.all(sessionImages.map(async image => {
        const response = await fetch(image.dataUrl);
        if (!response.ok) throw new Error(tr('assets.errors.cannotReadBlob'));
        return new File([await response.blob()], image.name, { type: image.mimeType });
      }));
      const importedIds: string[] = [];
      for (const file of images) {
        const asset = await addImageAsset({
          blob: file,
          name: file.name,
          sourceKind: files ? 'manual' : 'agent',
          sourceLabel: files ? tr('assets.manualImportLabel') : 'Agent',
          sourceRef: files ? file.name : `${agentTask?.sessionId}:${file.name}`,
        });
        importedIds.push(asset.id);
      }
      agentTask?.onUpdate({ status: 'completed', ...(importedIds.length === 1 ? { resourceId: importedIds[0] } : { result: JSON.stringify(importedIds) }) });
      await reload();
      dispatchImageActionToast(space && files
        ? (locale === 'en' ? `Imported ${importedIds.length} assets` : `已导入 ${importedIds.length} 个素材`)
        : tr('assets.toastImportedImages', { count: importedIds.length }), 'success');
    } catch (error) {
      agentTask?.onUpdate({ status: 'failed', error: error instanceof Error ? error.message : tr('assets.toastImportFailed') });
      dispatchImageActionToast(error instanceof Error ? error.message : tr('assets.toastImportFailed'), 'error');
    } finally {
      setImporting(false);
    }
  }, [agentTask, locale, reload, space, tr]);

  const saveTextAsset = useCallback(async () => {
    try {
      const asset = await addTextAsset({
        content: textContent,
        sourceKind: agentTask ? 'agent' : 'manual',
        sourceLabel: agentTask ? 'Agent' : tr('assets.manualImportLabel'),
      });
      agentTask?.onUpdate({ status: 'completed', resourceId: asset.id, result: asset.content });
      setTextContent('');
      setTextDialogOpen(false);
      await reload();
      dispatchImageActionToast(tr('assets.toastPromptSaved'), 'success');
    } catch (error) {
      agentTask?.onUpdate({ status: 'failed', error: error instanceof Error ? error.message : tr('assets.toastPromptSaveFailed') });
      dispatchImageActionToast(error instanceof Error ? error.message : tr('assets.toastPromptSaveFailed'), 'error');
    }
  }, [agentTask, reload, textContent, tr]);

  const openEdit = useCallback((asset: ImageAsset) => {
    setEditingAsset(asset);
    setEditName(asset.name);
    setEditTags(asset.tags.join(' '));
    setEditNote(asset.note);
    setMetadataSuggestion(null);
  }, []);

  const saveEdit = useCallback(async () => {
    if (!editingAsset || metadataGenerating) return;
    try {
      await updateImageAsset(editingAsset.id, {
        name: editName,
        tags: splitTags(editTags),
        note: editNote,
      });
      setEditingAsset(null);
      await reload();
      dispatchImageActionToast(tr('assets.toastUpdated'), 'success');
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : tr('assets.toastUpdateFailed'), 'error');
    }
  }, [editName, editNote, editTags, editingAsset, metadataGenerating, reload, tr]);

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await deleteAsset(deleteTarget.id);
      setDeleteTarget(null);
      await reload();
      dispatchImageActionToast(tr('assets.toastDeleted'), 'success');
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : tr('assets.toastDeleteFailed'), 'error');
    }
  }, [deleteTarget, reload, tr]);

  const confirmDeleteSelected = useCallback(async () => {
    if (selectedAssetIds.size === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    try {
      const idsToDelete = new Set(selectedAssetIds);
      let deletedCount = 0;
      for (const asset of assets) {
        if (!idsToDelete.has(asset.id)) continue;
        await deleteAsset(asset.id);
        deletedCount++;
      }
      setDeleteSelectedOpen(false);
      setSelectedAssetIds(prev => {
        const next = new Set(prev);
        for (const id of idsToDelete) next.delete(id);
        return next;
      });
      await reload();
      dispatchImageActionToast(tr('assets.toastDeletedSelected', { count: deletedCount }), 'success');
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : tr('assets.toastDeleteSelectedFailed'), 'error');
    } finally {
      setBulkDeleting(false);
    }
  }, [assets, bulkDeleting, reload, selectedAssetIds, tr]);

  const toggleAssetSelection = useCallback((assetId: string) => {
    setSelectedAssetIds(prev => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  }, []);

  const toggleSelectVisible = useCallback(() => {
    setSelectedAssetIds(prev => {
      if (visibleAssets.length === 0) return prev;
      const next = new Set(prev);
      const shouldClear = visibleAssets.every(asset => next.has(asset.id));
      for (const asset of visibleAssets) {
        if (shouldClear) next.delete(asset.id);
        else next.add(asset.id);
      }
      return next;
    });
  }, [visibleAssets]);

  const downloadSelectedAssets = useCallback(async () => {
    if (selectedAssetIds.size === 0 || packing) return;
    setPacking(true);
    try {
      const zip = new JSZip();
      let readme = tr('assets.exportHeader');
      let count = 0;
      const noneLabel = `(${tr('common.none')})`;
      for (const asset of assets.filter(item => selectedAssetIds.has(item.id))) {
        if (isTextAsset(asset)) {
          zip.file(getTextEntryName(asset), asset.content);
          count++;
          continue;
        }
        const blob = await getAssetBlob(asset.id);
        if (!blob) continue;
        const fileName = getZipEntryName(asset);
        zip.file(fileName, blob);
        readme += `${fileName}\n`;
        readme += tr('assets.exportItemName', { name: asset.name });
        readme += tr('assets.exportItemSource', { source: asset.sourceLabel });
        readme += tr('assets.exportItemTags', { tags: asset.tags.join(locale === 'zh-CN' ? '、' : ', ') || noneLabel });
        readme += tr('assets.exportItemNote', { note: asset.note || noneLabel });
        count++;
      }
      if (count === 0) throw new Error(tr('assets.errors.noExportable'));
      zip.file('README.txt', readme);
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const link = document.createElement('a');
      link.href = url;
      link.download = `nova-assets-${Date.now()}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      dispatchImageActionToast(tr('assets.toastPacked', { count }), 'success');
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : tr('assets.toastPackFailed'), 'error');
    } finally {
      setPacking(false);
    }
  }, [assets, locale, packing, selectedAssetIds, tr]);

  const generateEditMetadata = useCallback(async () => {
    if (!editingAsset || getMediaKind(editingAsset) !== 'image' || metadataGenerating) return;
    let textModel;
    try {
      textModel = requireDefaultConfiguredTextModel('imageDescribe');
    } catch {
      dispatchImageActionToast(tr('assets.toastNeedDescribeModel'), 'error');
      return;
    }
    setMetadataGenerating(true);
    setMetadataSuggestion(null);
    try {
      const blob = await getAssetBlob(editingAsset.id);
      if (!blob) throw new Error(tr('assets.errors.cannotReadBlob'));
      const imageDataUrl = await prepareAssetMetadataImage(editingAsset, blob);
      const suggestion = await generateAssetMetadata({
        apiKey: textModel.apiKey,
        baseUrl: textModel.baseUrl,
        model: textModel.id,
        imageDataUrl,
        currentName: editName,
        currentTags: splitTags(editTags),
        currentNote: editNote,
      });
      setMetadataSuggestion(suggestion);
    } catch (error) {
      dispatchImageActionToast(error instanceof Error ? error.message : tr('assets.toastGenerateMetaFailed'), 'error');
    } finally {
      setMetadataGenerating(false);
    }
  }, [editName, editNote, editTags, editingAsset, metadataGenerating, tr]);

  const applyMetadataSuggestion = useCallback(() => {
    if (!metadataSuggestion || metadataGenerating) return;
    setEditName(metadataSuggestion.name);
    setEditTags(metadataSuggestion.tags.join(' '));
    setEditNote(metadataSuggestion.note);
    setMetadataSuggestion(null);
  }, [metadataGenerating, metadataSuggestion]);

  return (
    <section className={space ? 'nova-library-page nova-page-enter min-w-0' : cn('min-w-0 space-y-4 overflow-hidden', wideMode && 'xl:flex xl:h-full xl:min-h-0 xl:flex-col')}>
      {space && (
        <div className="nova-library-tabs">
          {LIBRARY_FILTERS.map(filter => (
            <button key={filter.value} type="button" aria-pressed={kindFilter === filter.value} onClick={() => { setKindFilter(filter.value); setSelectedTag(''); }}>
              {locale === 'en' ? filter.en : filter.zh}
            </button>
          ))}
          <div className="ml-auto flex shrink-0 items-center gap-2"><StorageEstimate totalBytes={totalBytes} /></div>
        </div>
      )}
      <div className={cn('flex flex-wrap items-start justify-between gap-3', space && 'nova-library-toolbar')}>
        <div className="space-y-1">
          {!space && <h3 className="text-base font-medium text-foreground">{tr('assets.title')}</h3>}
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-xs text-muted-foreground">{tr('assets.summaryCount', { total: assets.length, filtered: filteredAssets.length })}</p>
            {!space && <StorageEstimate totalBytes={totalBytes} />}
          </div>
        </div>
        <div className={cn('flex flex-wrap items-center gap-2', space && 'nova-library-actions')}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDeleteSelectedOpen(true)}
            disabled={selectedCount === 0 || bulkDeleting}
            className="gap-1.5 text-muted-foreground hover:text-destructive"
          >
            {bulkDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            {selectedCount > 0 ? tr('assets.deleteCount', { count: selectedCount }) : tr('common.delete')}
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => void downloadSelectedAssets()}
            disabled={selectedCount === 0 || packing}
            className="gap-1.5"
          >
            {packing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileArchive className="h-3.5 w-3.5" />}
            {selectedCount > 0 ? tr('assets.zipCount', { count: selectedCount }) : tr('assets.zipAll')}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept={space ? 'image/*,video/*,audio/*' : 'image/*'}
            multiple
            className="hidden"
            onChange={event => {
              if (event.target.files) void handleImportFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={importing} className="gap-1.5">
            {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {space ? (locale === 'en' ? 'Import media' : '导入素材') : tr('assets.importImageBtn')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setTextDialogOpen(true)} className="gap-1.5">
            <FileText className="h-3.5 w-3.5" />
            {tr('assets.newPromptBtn')}
          </Button>
        </div>
      </div>

      {agentTask?.task.action === 'save' && agentTask.images.length > 0 && agentTask.task.status !== 'completed' && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/30 p-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {agentTask.images.map(image => <img key={image.id} src={image.dataUrl} alt={image.name} className="size-12 rounded-md border border-border object-cover" />)}
          </div>
          <Button size="sm" onClick={() => void handleImportFiles()} disabled={importing || agentTask.task.status === 'running'}>
            {importing ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
            {tr('agent.workbench.saveAttachments', { count: agentTask.images.length })}
          </Button>
        </div>
      )}

      <div className={cn('min-w-0 space-y-3 overflow-hidden rounded-xl border border-border bg-card p-3', space && 'mb-4 rounded-2xl')}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder={tr('assets.searchPlaceholder')}
              className="pl-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                title={tr('canvas.clearSearch')}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Popover open={sourcePopoverOpen} onOpenChange={setSourcePopoverOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="justify-between gap-2">
                {tr('assets.sourcePrefix', { label: selectedSourceLabel })}
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-48 p-2">
              <div className="space-y-1">
                {[{ value: '', label: tr('assets.allSources') }, ...sources.map(source => ({ value: source, label: getSourceKindLabel(source) }))].map(option => (
                  <button
                    key={option.value || 'all'}
                    type="button"
                    onClick={() => {
                      setSelectedSource(option.value);
                      setSourcePopoverOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                      selectedSource === option.value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                    )}
                  >
                    {option.label}
                    {selectedSource === option.value && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <Popover open={sortPopoverOpen} onOpenChange={setSortPopoverOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="justify-between gap-2">
                {tr('assets.sortPrefix', { label: sortLabel })}
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-48 p-2">
              <div className="space-y-1">
                {SORT_OPTIONS.map(option => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setSort(option.value);
                      setSortPopoverOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                      sort === option.value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                    )}
                  >
                    {tr(option.labelKey)}
                    {sort === option.value && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <div className="flex h-7 items-center rounded-lg border border-border bg-background p-0.5">
            {VIEW_SIZE_OPTIONS.map(option => (
              <button
                key={option.value}
                type="button"
                onClick={() => setViewSize(option.value)}
                className={cn(
                  'flex h-6 min-w-7 items-center justify-center rounded-md px-2 text-xs transition-colors',
                  viewSize === option.value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
                title={tr('assets.viewAreaTitle', { label: tr(option.labelKey) })}
              >
                <Grid3X3 className="mr-1 h-3 w-3" />
                {tr(option.labelKey)}
              </button>
            ))}
          </div>
        </div>

        {allTags.length > 0 && (
          <div
            className="flex gap-1.5 overflow-x-auto touch-pan-x select-none overscroll-x-contain [&::-webkit-scrollbar]:hidden"
            style={{ scrollbarWidth: 'none' }}
            onPointerDown={event => {
              const el = event.currentTarget;
              if (!el || (event.pointerType === 'mouse' && event.button !== 0) || el.scrollWidth <= el.clientWidth) return;
              tagDragRef.current = { pointerId: event.pointerId, startX: event.clientX, scrollLeft: el.scrollLeft, dragged: false };
            }}
            onPointerMove={event => {
              const el = event.currentTarget;
              const state = tagDragRef.current;
              if (state.pointerId !== event.pointerId) return;
              const deltaX = event.clientX - state.startX;
              if (Math.abs(deltaX) > 4) state.dragged = true;
              if (state.dragged) { el.scrollLeft = state.scrollLeft - deltaX; event.preventDefault(); }
            }}
            onPointerUp={() => {
              tagDragRef.current.pointerId = -1;
            }}
            onPointerLeave={() => {
              tagDragRef.current.pointerId = -1;
              tagDragRef.current.dragged = false;
            }}
            onClickCapture={event => {
              if (!tagDragRef.current.dragged) return;
              event.preventDefault();
              event.stopPropagation();
              tagDragRef.current.dragged = false;
            }}
          >
            <button
              type="button"
              onClick={() => setSelectedTag('')}
              className={cn('inline-flex min-h-7 shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 text-xs leading-tight transition-colors', !selectedTag ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted')}
            >
              {tr('assets.allTags')}
            </button>
            {allTags.map(tag => (
              <button
                key={tag}
                type="button"
                onClick={() => setSelectedTag(tag)}
                className={cn('inline-flex min-h-7 shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 text-xs leading-tight transition-colors', selectedTag === tag ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted')}
              >
                {tag === PROMPT_TAG ? tr('assets.promptTag') : tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {visibleAssets.length > 0 && (
        <div className={cn('flex flex-wrap items-center justify-between gap-2', space && 'mb-4')}>
          <Button variant="outline" size="sm" onClick={toggleSelectVisible} className="gap-1.5">
            <Check className="h-3.5 w-3.5" />
            {allVisibleSelected ? tr('assets.deselectPage') : tr('assets.selectPage')}
          </Button>
          <span className="text-xs text-muted-foreground">
            {tr('assets.selectedCount', { count: selectedCount })}
          </span>
        </div>
      )}

      {loading ? (
        <div className="flex min-h-60 items-center justify-center text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : visibleAssets.length === 0 ? (
        <div className="flex min-h-72 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card/40 p-8 text-center text-muted-foreground">
          <ImageIcon className="h-8 w-8 opacity-60" />
          <p className="text-sm">{assets.length === 0 ? tr('assets.emptyTitle') : tr('assets.noMatchTitle')}</p>
          <p className="text-xs">{tr('assets.emptyHint')}</p>
        </div>
      ) : (
        <div className={cn(
          'grid items-start gap-3',
          space && 'nova-library-content gap-4',
          viewSize === 'compact' && 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-6',
          viewSize === 'normal' && 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4',
          viewSize === 'large' && 'grid-cols-2 sm:grid-cols-1 lg:grid-cols-2',
          !space && wideMode && viewSize === 'compact' && 'xl:min-h-0 xl:flex-1 xl:auto-rows-max xl:items-start xl:overflow-y-auto xl:pr-1 2xl:grid-cols-8',
          !space && wideMode && viewSize === 'normal' && 'xl:min-h-0 xl:flex-1 xl:auto-rows-max xl:items-start xl:overflow-y-auto xl:pr-1 2xl:grid-cols-5',
          !space && wideMode && viewSize === 'large' && 'xl:min-h-0 xl:flex-1 xl:auto-rows-max xl:items-start xl:overflow-y-auto xl:pr-1 2xl:grid-cols-3'
        )}>
          {visibleAssets.map((asset) => {
            const selected = selectedAssetIds.has(asset.id);
            if (isTextAsset(asset)) {
              return (
                <div
                  key={asset.id}
                  className={cn(
                    'relative flex min-h-36 flex-col overflow-hidden rounded-lg border bg-card p-3 transition-colors hover:border-muted-foreground/40',
                    space && 'nova-media-card rounded-[14px]',
                    selected ? 'border-primary ring-1 ring-primary/30' : 'border-border'
                  )}
                >
                  <label className="absolute left-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded bg-black/55 text-white shadow-sm">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => { toggleAssetSelection(asset.id); if (!selected && agentTask?.task.action !== 'save') agentTask?.onUpdate({ status: 'completed', resourceId: asset.id, result: asset.content }); }}
                      className="h-3.5 w-3.5 cursor-pointer accent-primary"
                      title={tr('assets.selectAssetTitle')}
                    />
                  </label>
                  <button type="button" onClick={() => void openPreview(asset)} className={cn(
                    'text-left',
                    'min-h-0 whitespace-pre-wrap leading-relaxed text-foreground',
                    viewSize === 'compact' ? 'line-clamp-5 pl-6 text-xs' : 'line-clamp-8 pl-7 text-sm'
                  )}>
                    {asset.content}
                  </button>
                  <div className="mt-auto flex justify-end gap-1 pt-2">
                    {asset.sourceKind === 'layout' && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => {
                          dispatchLayoutSpecEdit({ content: asset.content, assetId: asset.id });
                        }}
                        title={tr('assets.editLayoutTitle')}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => {
                        void navigator.clipboard?.writeText(asset.content);
                        dispatchImageActionToast(tr('assets.toastPromptCopied'), 'success');
                      }}
                      title={tr('assets.copyPromptTitle')}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon-xs" onClick={() => setDeleteTarget(asset)} title={tr('common.delete')} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
              );
            }
            const payload = makePayload(asset);
            const kind = getMediaKind(asset);
            return (
              <div
                key={asset.id}
                className={cn(
                  'relative overflow-hidden rounded-lg border bg-card transition-colors hover:border-muted-foreground/40',
                  space && 'nova-media-card rounded-[14px]',
                  viewSize === 'large' && 'sm:flex sm:min-h-44',
                  selected ? 'border-primary ring-1 ring-primary/30' : 'border-border'
                )}
              >
                <label className="absolute left-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded bg-black/55 text-white shadow-sm">
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => { toggleAssetSelection(asset.id); if (!selected && agentTask?.task.action !== 'save') agentTask?.onUpdate({ status: 'completed', resourceId: asset.id, result: asset.name }); }}
                    className="h-3.5 w-3.5 cursor-pointer accent-primary"
                    title={tr('assets.selectAssetTitle')}
                  />
                </label>
                <div className={cn('relative', viewSize === 'large' && 'sm:w-40 sm:shrink-0 2xl:w-44')}>
                  <AssetThumbnail asset={asset} viewSize={viewSize} space={space} onPreview={() => void openPreview(asset)} />
                  {space && kind !== 'image' && <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/60 px-2 py-1 text-[11px] text-white">{locale === 'en' ? (kind === 'audio' ? 'Audio' : 'Video') : (kind === 'audio' ? '音频' : '视频')}</span>}
                </div>
                <div className={cn(
                  'flex flex-col p-2',
                  viewSize === 'compact' && 'p-1.5',
                  viewSize === 'normal' && 'min-h-24',
                  viewSize === 'large' && 'min-h-20 sm:min-h-44 sm:min-w-0 sm:flex-1'
                )}>
                  <div className="flex items-start justify-between gap-2">
                    <div className={cn('min-w-0', viewSize === 'large' && 'flex-1')}>
                      <p className={cn('truncate font-medium text-foreground', viewSize === 'compact' ? 'text-xs' : 'text-sm')} title={asset.name}>{asset.name}</p>
                      {viewSize !== 'compact' && (
                        <p className="truncate text-[11px] text-muted-foreground">{asset.sourceLabel} · {formatAssetSize(asset.sizeBytes)}</p>
                      )}
                    </div>
                    <button type="button" onClick={() => openEdit(asset)} className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" title={tr('common.edit')}>
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {viewSize === 'normal' && (
                    <div className="mt-2 flex h-4 flex-wrap gap-1 overflow-hidden">
                      {asset.tags.slice(0, 3).map(tag => <Badge key={tag} variant="outline" className="h-4 px-1.5 text-[10px]">{tag}</Badge>)}
                    </div>
                  )}
                  {viewSize === 'large' && (
                    <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-hidden">
                      <div className="flex min-h-5 flex-wrap gap-1 overflow-hidden">
                        {asset.tags.length > 0
                          ? asset.tags.slice(0, 6).map(tag => <Badge key={tag} variant="outline" className="h-5 px-1.5 text-[10px]">{tag}</Badge>)
                          : <span className="text-[11px] text-muted-foreground">{tr('canvas.noTags')}</span>}
                      </div>
                      <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                        {asset.note || asset.prompt || tr('agent.pickerNoNote')}
                      </p>
                    </div>
                  )}
                  <div className={cn(
                    'flex justify-end gap-1',
                    viewSize === 'compact' ? 'pt-1' : 'mt-auto pt-2'
                  )}>
                    {kind === 'image' && <Button variant="ghost" size="icon-xs" onClick={() => void runImageAction('copy', payload)} title={tr('assets.copyImageTitle')}><Copy className="h-3.5 w-3.5" /></Button>}
                    <Button variant="ghost" size="icon-xs" onClick={() => {
                      if (kind === 'image') {
                        void runImageAction('download', payload);
                        return;
                      }
                      void getAssetBlob(asset.id).then(blob => {
                        if (!blob) return;
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = getZipEntryName(asset);
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                      });
                    }} title={tr('common.download')}><Download className="h-3.5 w-3.5" /></Button>
                    {kind === 'image' && <Button variant="ghost" size="icon-xs" onClick={() => void runImageAction('use-as-reference', payload)} title={tr('assets.useAsRefTitle')}><Wand2 className="h-3.5 w-3.5" /></Button>}
                    {asset.digitalHuman && onUseProfile && <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => onUseProfile(asset)}>{locale === 'en' ? 'Use' : '去使用'}</Button>}
                    <Button variant="ghost" size="icon-xs" onClick={() => setDeleteTarget(asset)} title={tr('common.delete')} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {visibleCount < filteredAssets.length && (
        <div className={cn('flex justify-center', space && 'mt-5')}>
          <Button variant="outline" onClick={() => setVisibleCount(count => count + PAGE_SIZE)}>
            {tr('assets.loadMore')}
          </Button>
        </div>
      )}

      {previewIndex !== null && previewImages[previewIndex] && createPortal(
        <HistoryImagePreview
          images={previewImages}
          alt={tr('assets.assetImageAlt')}
          initialIndex={previewIndex}
          onClose={closePreview}
          actionPayloads={previewPayloads}
          showAddToAssets={false}
        />,
        document.body,
      )}

      <Dialog open={!!previewAsset} onOpenChange={open => { if (!open) closePreview(); }}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader><DialogTitle>{previewAsset && (isTextAsset(previewAsset) ? tr('assets.promptAssetFallback') : previewAsset.name)}</DialogTitle></DialogHeader>
          {previewAsset && <AssetMediaPreview key={previewAsset.id} asset={previewAsset} />}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!editingAsset}
        onOpenChange={open => {
          if (!open && !metadataGenerating) {
            setEditingAsset(null);
            setMetadataSuggestion(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ImagePlus className="h-4 w-4" />
              {tr('assets.editDialogTitle')}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">{tr('assets.fieldName')}</label>
              <Input value={editName} onChange={event => setEditName(event.target.value)} disabled={metadataGenerating} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">{tr('assets.fieldTags')}</label>
              <Input value={editTags} onChange={event => setEditTags(event.target.value)} placeholder={tr('assets.tagsPlaceholder')} disabled={metadataGenerating} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">{tr('assets.fieldNote')}</label>
              <Textarea value={editNote} onChange={event => setEditNote(event.target.value)} rows={4} disabled={metadataGenerating} />
            </div>
            {editingAsset && (
              <p className="text-xs text-muted-foreground">
                {tr('assets.editMetaSummary', {
                  source: editingAsset.sourceLabel,
                  dims: editingAsset.width && editingAsset.height ? `${editingAsset.width}×${editingAsset.height} · ` : '',
                  size: formatAssetSize(editingAsset.sizeBytes),
                })}
              </p>
            )}
            {editingAsset && getMediaKind(editingAsset) === 'image' && <div className="rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-foreground">{tr('assets.aiMetaTitle')}</p>
                  <p className="text-[11px] text-muted-foreground">{tr('assets.aiMetaHint')}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => void generateEditMetadata()}
                  disabled={metadataGenerating}
                >
                  {metadataGenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {metadataGenerating ? tr('assets.generatingSuggestion') : tr('assets.generateSuggestion')}
                </Button>
              </div>
              {metadataSuggestion && (
                <div className="mt-3 space-y-2 border-t border-border pt-3">
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-muted-foreground">{tr('assets.suggestedName')}</p>
                    <p className="rounded-md bg-background px-2 py-1 text-sm">{metadataSuggestion.name}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-muted-foreground">{tr('assets.suggestedTags')}</p>
                    <div className="flex flex-wrap gap-1 rounded-md bg-background p-2">
                      {metadataSuggestion.tags.map(tag => (
                        <Badge key={tag} variant="outline">{tag}</Badge>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-muted-foreground">{tr('assets.suggestedNote')}</p>
                    <p className="whitespace-pre-wrap rounded-md bg-background px-2 py-1 text-sm leading-relaxed">{metadataSuggestion.note}</p>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setMetadataSuggestion(null)} disabled={metadataGenerating}>{tr('assets.discardSuggestion')}</Button>
                    <Button size="sm" onClick={applyMetadataSuggestion} disabled={metadataGenerating}>{tr('assets.applySuggestion')}</Button>
                  </div>
                </div>
              )}
            </div>}
            <div className="flex justify-end gap-2 border-t pt-3">
              <Button
                variant="outline"
                onClick={() => {
                  setEditingAsset(null);
                  setMetadataSuggestion(null);
                }}
                disabled={metadataGenerating}
              >
                {tr('common.cancel')}
              </Button>
              <Button onClick={() => void saveEdit()} disabled={metadataGenerating}>
                {tr('common.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={textDialogOpen} onOpenChange={setTextDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              {tr('assets.newPromptDialogTitle')}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Textarea
              value={textContent}
              onChange={event => setTextContent(event.target.value)}
              rows={8}
              placeholder={tr('assets.newPromptPlaceholder')}
            />
            <div className="flex justify-end gap-2 border-t pt-3">
              <Button
                variant="outline"
                onClick={() => {
                  setTextDialogOpen(false);
                  setTextContent('');
                }}
              >
                {tr('common.cancel')}
              </Button>
              <Button onClick={() => void saveTextAsset()} disabled={!textContent.trim()}>
                {tr('common.save')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {deleteTarget && createPortal(
        <ConfirmDialog
          title={tr('assets.deleteConfirmTitle')}
          message={tr('assets.deleteConfirmMsg', {
            name: isTextAsset(deleteTarget)
              ? (deleteTarget.content.slice(0, 30) || tr('assets.promptAssetFallback'))
              : deleteTarget.name,
          })}
          confirmText={tr('common.delete')}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleteTarget(null)}
        />,
        document.body,
      )}

      {deleteSelectedOpen && createPortal(
        <ConfirmDialog
          title={tr('assets.deleteSelectedTitle')}
          message={tr('assets.deleteSelectedMsg', { count: selectedCount })}
          confirmText={tr('common.delete')}
          onConfirm={() => void confirmDeleteSelected()}
          onCancel={() => setDeleteSelectedOpen(false)}
        />,
        document.body,
      )}
    </section>
  );
}
